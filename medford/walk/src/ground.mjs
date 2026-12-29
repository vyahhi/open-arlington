// Ground and street section.
//
// Far field, both modes: each 1,000 ft tile is a terrain mesh with a painted texture (paint.mjs).
// Geometry mode, near field: tiles within 320 ft (200 ft at phone size) also drape every mapped line
// and area as vector shapes in source colours (drape.mjs). These are records only.
// Illustrated mode, near field: a street section block around the camera, built with the shared
// Cambridge pieces (viewer/ground.js Batch and curb, viewer/finishes.js materials,
// viewer/terrain.js drape): asphalt roads, raised sidewalks, driveways, paths, lawns, water, lane paint
// and stone kerbs. It is rebuilt a slice at a time when the walker moves a stride from its centre.
// Every block mesh carries userData.illustration; geometry mode builds no block.
//
// Interface: createGround(ctx) -> {tile(t), frame(dt), mode(), streets(), stats()}
import {Batch, curb} from "../../../viewer/ground.js";
import {drapeGroundSteps} from "../../../viewer/terrain.js";
import {createSurfaces, KIND} from "./surfaces.mjs";
import {drapeTile} from "./drape.mjs";
import {paintTile} from "./paint.mjs";
import {groundMesh, overlayMeshes} from "./meshes.mjs";
import {tileKey, tilesNear} from "./geo.mjs";
import {cutterIndex, edgeGrid, offRoadSteps, ringArea} from "./streets.mjs";

const STRIDE = 155; // ft the walker may move before the block is rebuilt, as in viewer/walk-visibility.mjs
// ft the water lies below the surrounding ground behind its stone bank (illustration). The lidar
// terrain already drops to the water; this is the last step, kept well above the far raster (SINK).
const WATER_FT = 0.3;
// Swimming pools: the water's depth below the deck and the deck's width around a mapped pool (illustration).
const POOL_FT = 0.5, DECK_FT = 10;
const SINK = 0.6;
const DROP = 0.14; // [ground r4] ft a dropped kerb's flare starts above the road (a lip at a driveway)   // ft the far raster ground sits below the street section, so the block always covers it

// A dropped kerb: viewer/ground.js curb() profile (granite, rounded arris) with its top at `top` ft
// instead of the full kerb height, for driveway aprons.
const kerbTop = {r: 0.765, g: 0.741, b: 0.698}, kerbSide = {r: 0.616, g: 0.592, b: 0.557};
function lowKerb(batch, line, top) {
  const [a, b, c, d] = line.map(v => v / 10), len = Math.hypot(c - a, d - b);
  if (len < 0.3) return;
  const nx = (-(d - b) / len) * 0.26, ny = ((c - a) / len) * 0.26;
  const row = (x, y) => [[x - nx, y - ny, -0.05], [x - nx, y - ny, top - 0.05], [x - nx * 0.84, y - ny * 0.84, top],
    [x + nx * 0.84, y + ny * 0.84, top], [x + nx, y + ny, top - 0.05], [x + nx, y + ny, -0.05]];
  const p = row(a, b), q = row(c, d);
  for (let j = 0; j < 5; j++) batch.quad(p[j], q[j], q[j + 1], p[j + 1], j === 0 || j === 4 ? kerbSide : kerbTop, 0, len);
}

/**
 * A band `w` tenths wide just outside a footprint ring (flat tenths): one quad an edge, mitred at the
 * corners. Returns {quads, outer} with `outer` the closed outside line, for a kerb.
 */
export function skirt(ring, w) {
  let r = ring;
  const n0 = r.length;
  if (n0 > 4 && r[0] === r[n0 - 2] && r[1] === r[n0 - 1]) r = r.slice(0, n0 - 2);
  const n = r.length / 2;
  if (n < 3) return {quads: [], outer: []};
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1];
  }
  const s = area > 0 ? 1 : -1; // outward normal of edge (dx, dy) is s * (dy, -dx)
  const normal = i => {
    const j = (i + 1) % n, dx = r[2 * j] - r[2 * i], dy = r[2 * j + 1] - r[2 * i + 1], l = Math.hypot(dx, dy) || 1;
    return [(s * dy) / l, (-s * dx) / l];
  };
  const out = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = normal((i + n - 1) % n), [bx, by] = normal(i);
    const k = w / Math.max(0.35, 1 + ax * bx + ay * by);
    out.push(Math.round(r[2 * i] + (ax + bx) * k), Math.round(r[2 * i + 1] + (ay + by) * k));
  }
  const quads = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    quads.push([[r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1], out[2 * j], out[2 * j + 1], out[2 * i], out[2 * i + 1]]]);
  }
  return {quads, outer: [...out, out[0], out[1]]};
}

const boxes = new WeakMap();
function near(items, x, y, r, draw) {
  if (!items.length) return;
  let b = boxes.get(items);
  if (!b) {
    b = new Float32Array(4 * items.length);
    items.forEach((it, i) => {
      const ring = Array.isArray(it[0]) ? it[0] : it;
      let l = Infinity, rr = -Infinity, s = Infinity, n = -Infinity;
      for (let j = 0; j < ring.length; j += 2) {
        l = Math.min(l, ring[j]); rr = Math.max(rr, ring[j]);
        s = Math.min(s, ring[j + 1]); n = Math.max(n, ring[j + 1]);
      }
      b.set([l, rr, s, n], 4 * i);
    });
    boxes.set(items, b);
  }
  const a = x * 10, c = y * 10, r2 = r * r * 100;
  for (let i = 0; i < items.length; i++) {
    const j = 4 * i, dx = Math.max(0, b[j] - a, a - b[j + 1]), dy = Math.max(0, b[j + 2] - c, c - b[j + 3]);
    if (dx * dx + dy * dy <= r2) draw(items[i], i);
  }
}

export function createGround(ctx) {
  const {THREE, data} = ctx;
  const maxAniso = ctx.renderer.capabilities.getMaxAnisotropy();
  let mats = null;
  let block = null, job = null, blockStats = null;
  const toRGBA = (() => {
    const c = new THREE.Color();
    return hex => {
      c.set(hex.slice(0, 7));
      return [c.r, c.g, c.b, hex.length > 7 ? parseInt(hex.slice(7, 9), 16) / 255 : 1];
    };
  })();
  const v2 = r => r.map(p => new THREE.Vector2(p.x, p.y));
  const triangulate = (contour, holes) => THREE.ShapeUtils.triangulateShape(v2(contour), holes.map(v2));
  const RES = {1: [256, 128], 2: [1024, 512], 3: [256, 128]};

  // Beyond the street section block the painted ground takes the block's own average tones (turf,
  // asphalt, concrete), and leaves out the parcel lines the block does not draw, so the ground does not
  // change colour where the block ends.
  const FAR = {"osm:parks": "#668748", "city:parks-rec": "#668748", "city:open-space": "#62834a", "city:cemeteries": "#6b8a4e",
    "city:recreation": "#6f8d50", "osm:streets": "#5b5d61", "city:driveways": "#5b5d61", "city:sidewalks": "#b7b1a4",
    "osm:sidewalks": "#b7b1a4", "osm:paths": "#8f8a80", "osm:crossings-line": "#dcd8cc"};
  let far = null;
  const farStyle = st => {
    if (far && far.from === st) return far.style;
    const style = {...st, ground: "#6a8a4c", passes: st.passes.filter(p => p.kind !== "lot").map(p => (FAR[p.layer] ? {...p, color: FAR[p.layer]} : p))};
    far = {from: st, style};
    return style;
  };

  /** The ground of one tile: painted terrain, and in geometry mode near the camera the vector shapes. */
  function tile(t) {
    const st = ctx.style(), illustrated = st.name === "illustrated";
    const res = RES[t.level][ctx.phone() ? 1 : 0];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = res;
    const paintStyle = t.level === 3 ? {...st, passes: []} : illustrated ? farStyle(st) : st;
    const drawn = paintTile(canvas.getContext("2d"), res, t.i, t.j, t.items, t.data.p, paintStyle);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    const group = new THREE.Group();
    const height = illustrated ? (x, y) => data.terrain.height(x, y) - SINK : data.terrain.height;
    const ground = groundMesh(THREE, t.i, t.j, height, data.terrain.step, tex, st);
    ground.userData.painted = drawn;
    ground.userData.parcels = t.data.p;
    ground.receiveShadow = true;
    group.add(ground);
    footprints.set(t.key, t.data.b.map(b => {
      const rings = b[5].flat(1);
      let l = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
      for (const ring of rings)
        for (let k = 0; k < ring.length; k += 2) {
          l = Math.min(l, ring[k] / 10); e = Math.max(e, ring[k] / 10);
          s = Math.min(s, ring[k + 1] / 10); n = Math.max(n, ring[k + 1] / 10);
        }
      return [[l, s, e, n], rings];
    }));
    parcels.set(t.key, t.data.p);
    group.userData.dispose = () => {
      footprints.delete(t.key);
      parcels.delete(t.key);
    };
    if (t.level === 3) {
      const d = drapeTile(t.i, t.j, t.items, t.data.p, st, data.terrain, triangulate, toRGBA);
      for (const m of overlayMeshes(THREE, d, st, [t.i, t.j])) group.add(m);
      ground.userData.painted = d.passes;
    }
    return group;
  }

  // ---------- the street section block (illustrated mode) ----------

  // Footprint rings of loaded tiles, for the contact shade along walls, and the parts of parcels whose
  // assessed use is commercial or industrial (data/medford/walk/ground/parcel-ground.json), paved as lots.
  const footprints = new Map(), parcels = new Map();
  let pavedLots = new Set();
  fetch("../../data/medford/walk/ground/parcel-ground.json").then(r => (r.ok ? r.json() : {paved: []}))
    .then(d => (pavedLots = new Set(d.paved))).catch(() => {}).finally(() => (lotsLoaded = true));
  function walls(x, y, r) {
    const out = [];
    for (const list of footprints.values())
      for (const [box, rings] of list)
        if (box[0] < x + r && box[2] > x - r && box[1] < y + r && box[3] > y - r) out.push(...rings);
    return out;
  }

  let waitSince = null, lotsLoaded = false;
  const blockRadius = () => (ctx.phone() ? 420 : 640);
  function missing(x, y) {
    if (!known) known = new Set(data.manifest.tiles.map(t => tileKey(...t.tile)));
    return tilesNear(x, y, blockRadius()).filter(w => known.has(w.key) && !footprints.has(w.key));
  }
  let known = null;
  ctx.on("tile", key => {
    if (!block || !block.partial || block.stale) return;
    if (tilesNear(block.x, block.y, blockRadius()).some(w => w.key === key)) block.stale = true;
  });

  function surfaces() {
    if (mats) return mats;
    mats = createSurfaces(THREE, {pixels: ctx.phone() ? 512 : 1024, anisotropy: Math.min(8, maxAniso)});
    return mats;
  }

  function* build(x, y) {
    const s = data.streets, sf = surfaces(), m = sf.mats, r = blockRadius();
    // The street section works out its finish the first time a block asks; one piece a frame.
    for (const k of ["walkKinds", "curbs", "bands", "lanes", "markings", "ramps"]) {
      void s[k];
      yield;
    }
    const grass = new Batch(m.grass), road = new Batch(m.pave), walk = new Batch(m.walk), solid = new Batch(m.curb);
    const waters = new Batch(m.water), bank = new THREE.Color(0x8d877c);
    const poolWater = new Batch(m.pool), coping = new THREE.Color(0xe4ded0);
    walk.alignSlabs = true;
    walk.types = [];
    solid.ink = true;
    solid.relief = true;
    const white = new THREE.Color(0xffffff), tactile = new THREE.Color(0xc0705a);
    const paints = [new THREE.Color(0xeee9d9), new THREE.Color(0xf2c23e)];
    let n = 0;
    const lay = function* (items, batch, h, color = white, kinds = null, kind = 0) {
      const list = [];
      near(items, x, y, r, (p, i) => list.push(i));
      for (const i of list) {
        batch.kind = kinds ? kinds[i] : kind;
        batch.plane(items[i], h, typeof color === "function" ? color(i) : color);
        if (++n % 300 === 0 || ctx.get("pace").due()) yield; // light builder: yield when the slice is spent
      }
    };
    const nearOf = items => {
      const l = [];
      near(items, x, y, r, (p, i) => l.push(items[i]));
      return l;
    };
    // Water lies in a channel WATER_FT below the street with a stone bank along every mapped shore
    // (the outline is a record; the depth, bank and coping are illustration). The floor and the
    // ground around it are cut back from the water's triangles so nothing covers the channel.
    const wet = nearOf(s.water), wetTris = [];
    // Outdoor swimming pools (OpenStreetMap outlines) sit in a basin with pale coping and a concrete
    // deck around them; the depth, coping and deck width are illustration.
    const pools = nearOf(s.pools || []), poolTris = [], decks = [];
    for (const poly of [...wet, ...pools]) {
      const tris = pools.includes(poly) ? poolTris : wetTris;
      const ring = poly[0], pts = [];
      for (let k = 0; k < ring.length; k += 2) pts.push({x: ring[k], y: ring[k + 1]});
      const holes = poly.slice(1).map(h => {
        const q = [];
        for (let k = 0; k < h.length; k += 2) q.push({x: h[k], y: h[k + 1]});
        return q;
      });
      const all = [...pts, ...holes.flat()];
      for (const [i, j, k] of triangulate(pts, holes)) tris.push([[all[i].x, all[i].y, all[j].x, all[j].y, all[k].x, all[k].y]]);
    }
    yield;
    const roads = s.fitRoads ? s.fitRoads(x, y, r) : s.roads;
    const pads = nearOf(s.paintPads || []);
    yield;
    const cutters = yield* cutterIndex([...roads, ...pads, ...wetTris, ...poolTris]);
    // A slightly lower continuous lawn closes the gaps between the mapped pieces and the yards. It is
    // laid in 100 ft squares cut back from the carriageway and the water: the terrain drape samples
    // the lawn and the road at different points, and over a crowned or sloping street the lawn would
    // otherwise rise through the asphalt in patches.
    const a = r + 160, floor = -0.27, S = 1000, squares = [];
    for (let X = Math.floor((x - a) / 100) * S; X < (x + a) * 10; X += S)
      for (let Y = Math.floor((y - a) / 100) * S; Y < (y + a) * 10; Y += S) squares.push([[X, Y, X + S, Y, X + S, Y + S, X, Y + S]]);
    for (const {poly} of yield* offRoadSteps(squares, cutters, 500, 3000)) grass.plane(poly, floor, white);
    yield;
    const waterways = function* () {
      const shore = wet.length ? edgeGrid(wet) : null;
      for (const tri of wetTris) {
        waters.plane(tri, -WATER_FT, white);
        if (++n % 300 === 0 || ctx.get("pace").due()) yield; // light builder
      }
      yield;
      for (const poly of wet)
        for (const ring of poly) {
          const ccw = ringArea(ring) > 0 === (ring === poly[0]);
          for (let k = 0; k < ring.length; k += 2) {
            const ax = ring[k], ay = ring[k + 1], bx = ring[(k + 2) % ring.length], by = ring[(k + 3) % ring.length];
            const len = Math.hypot(bx - ax, by - ay);
            if (++n % 100 === 0 || ctx.get("pace").due()) yield; // light builder
            if (len < 3) continue;
            // Shore beyond the block is left to the next block.
            if (Math.abs(ax / 10 - x) > a || Math.abs(ay / 10 - y) > a) continue;
            // Outward (land side) normal; an edge with water on both sides is a seam between outlines.
            const nx = ((ccw ? 1 : -1) * (by - ay)) / len, ny = ((ccw ? -1 : 1) * (bx - ax)) / len;
            if (shore.within((ax + bx) / 2 + nx * 15, (ay + by) / 2 + ny * 15) >= 0) continue;
            const a0 = ax / 10, b0 = ay / 10, c0 = bx / 10, d0 = by / 10;
            solid.quad([a0, b0, -WATER_FT - 0.4], [c0, d0, -WATER_FT - 0.4], [c0, d0, 0.05], [a0, b0, 0.05], bank);
            curb(solid, [ax, ay, bx, by]);
          }
        }
      yield;
      for (const tri of poolTris) poolWater.plane(tri, -POOL_FT, white);
      for (const poly of pools) {
        const ring = poly[0], ccw = ringArea(ring) > 0, N = ring.length / 2, D = DECK_FT * 10;
        const out = [];
        for (let k = 0; k < N; k++) {
          const ax = ring[2 * k], ay = ring[2 * k + 1], bx = ring[(2 * k + 2) % ring.length], by = ring[(2 * k + 3) % ring.length];
          const len = Math.hypot(bx - ax, by - ay) || 1;
          out.push([((ccw ? 1 : -1) * (by - ay)) / len, ((ccw ? -1 : 1) * (bx - ax)) / len]);
        }
        for (let k = 0; k < N; k++) {
          const ax = ring[2 * k], ay = ring[2 * k + 1], bx = ring[(2 * k + 2) % ring.length], by = ring[(2 * k + 3) % ring.length];
          if (Math.hypot(bx - ax, by - ay) < 1) continue;
          const [nx, ny] = out[k], [px, py] = out[(k + N - 1) % N];
          decks.push([[ax, ay, bx, by, bx + nx * D, by + ny * D, ax + nx * D, ay + ny * D]]);
          // The corner between this side and the one before it.
          decks.push([[ax, ay, ax + px * D, ay + py * D, ax + (px + nx) * D, ay + (py + ny) * D, ax + nx * D, ay + ny * D]]);
          const a0 = ax / 10, b0 = ay / 10, c0 = bx / 10, d0 = by / 10;
          solid.quad([a0, b0, -POOL_FT - 0.5], [c0, d0, -POOL_FT - 0.5], [c0, d0, 0.42], [a0, b0, 0.42], coping);
        }
        if (++n % 20 === 0 || ctx.get("pace").due()) yield; // light builder
      }
    };
    // Parcels: commercial and industrial lots paved, other private parcels (yards) a lawn level with the
    // sidewalk instead of the lower ground plane. Rights of way, rail and water are left to the streets.
    const lots = [], yards = [];
    for (const list of parcels.values())
      for (const p of list) {
        if (pavedLots.has(p[0]) && p[2] !== "WATER") lots.push(...p[3]);
        else if (/^(FEE|TAX)$/.test(p[2])) yards.push(...p[3]);
      }
    // Parcel and park outlines that overrun the fitted carriageway are cut back to it, so no lawn
    // sits on a travel lane (the outlines are records; the cut follows the illustrated road edge).
    // With its holes, so a park with a hole in it (the Fells) is cut back from the roads it crosses too.
    const toTriangles = (ring, holes = []) => {
      const flat = r => {
        const q = [];
        for (let k = 0; k < r.length; k += 2) q.push({x: r[k], y: r[k + 1]});
        return q;
      };
      const pts = flat(ring), hs = holes.map(flat), all = [...pts, ...hs.flat()];
      return triangulate(pts, hs).map(([i, j, k]) => [all[i].x, all[i].y, all[j].x, all[j].y, all[k].x, all[k].y]);
    };
    const trim = function* (items) {
      const src = nearOf(items);
      yield;
      return {src, cut: yield* offRoadSteps(src, cutters, 500, 4000, toTriangles)};
    };
    const yardCut = yield* trim(yards), lotCut = yield* trim(lots), lawnCut = yield* trim(s.lawns);
    // Each yard a slightly different green (mowing, shade, care), so lot lines read on the lawn.
    const greens = [0xffffff, 0xf1f6e4, 0xe6eed8, 0xfaf4e2, 0xdfe8d0, 0xf6f0dc].map(c => new THREE.Color(c));
    const yardTint = p => greens[(p[0][0] * 7 + p[0][1] * 13 >>> 0) % greens.length];
    yield* lay(yardCut.cut.map(c => c.poly), grass, 0.29, i => yardTint(yardCut.src[yardCut.cut[i].from]));
    yield* lay(lotCut.cut.map(c => c.poly), road, 0.3);
    yield* lay(lawnCut.cut.map(c => c.poly), grass, 0.31);
    yield* waterways();
    yield;
    yield* lay(roads, road, 0);
    yield* lay(s.paintPads || [], road, 0);
    yield* lay(s.drives, road, 0.33);
    yield* lay(s.gravel || [], walk, 0.335, white, null, KIND.loose);
    yield* lay(s.plazas || [], walk, 0.36, white, null, KIND.concrete);
    yield* lay(decks, walk, 0.37, white, null, KIND.concrete);
    // Infields and other mapped sand as tan earth; hard courts as asphalt (illustration of mapped outlines).
    yield* lay(s.sand || [], walk, 0.355, white, null, KIND.infield);
    yield* lay(s.courts || [], walk, 0.365, white, null, KIND.asphalt);
    yield* lay(s.footpaths, walk, 0.365, white, s.pathKinds);
    yield* lay(s.walks, walk, 0.39, white, s.walkKinds);
    // The walk carried across driveway aprons, and detectable warning panels at mapped crossings.
    yield* lay(s.aprons || [], walk, 0.39, white, null, KIND.concrete);
    // [ground r4] Driveway flares: the apron's kerb-side strip slopes from the dropped kerb up to the walk.
    near(s.apronSlopes || [], x, y, r, poly => {
      const ring = poly[0], d = poly.d, h = k => DROP + (0.39 - DROP) * (d[k] / 30);
      walk.kind = KIND.concrete;
      const base = [];
      for (let k = 0; k < ring.length; k += 2) base.push(walk.point(ring[k] / 10, ring[k + 1] / 10, h(k / 2), white));
      for (let k = 1; k + 1 < base.length; k++) walk.ix.push(base[0], base[k], base[k + 1]);
      // Each end closed down to the flare where it meets the level walk beside it.
      for (let k = 0; k < base.length; k++) {
        const m = (k + 1) % base.length, ha = h(k), hb = h(m);
        if (Math.abs(ha - hb) < 0.05) continue;
        const ax = ring[2 * k] / 10, ay = ring[2 * k + 1] / 10, bx = ring[2 * m] / 10, by = ring[2 * m + 1] / 10;
        walk.quad([ax, ay, ha], [bx, by, hb], [bx, by, 0.39], [ax, ay, 0.39], white);
      }
    });
    yield* lay(s.bands || [], walk, 0.4, white, null, KIND.brick);
    yield* lay(s.ramps || [], walk, 0.405, tactile, null, KIND.brick);
    // Separate survey polygons leave hairline gaps; a recessed dark bedding strip keeps the lawn from
    // shining through, as viewer/ground.js does. The outlines themselves are not moved.
    const bed = new THREE.Color(0x796f61);
    near(s.walks, x, y, Math.min(r, 300), poly => {
      const ring = poly[0];
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const a0 = ring[i] / 10, b0 = ring[i + 1] / 10, c0 = ring[j] / 10, d0 = ring[j + 1] / 10;
        const len = Math.hypot(c0 - a0, d0 - b0);
        if (len < 0.3) continue;
        const u = (0.069 * (b0 - d0)) / len, v = (0.069 * (c0 - a0)) / len;
        solid.quad([a0 - u, b0 - v, 0.354], [c0 - u, d0 - v, 0.354], [c0 + u, d0 + v, 0.354], [a0 + u, b0 + v, 0.354], bed);
      }
    });
    // Around buildings: on paved lots a 4 ft concrete apron with a kerb (cars stop short of the walls);
    // in yards a 2 ft mulch bed along the foundation. Both illustration.
    const lotGrid = lots.length ? edgeGrid(lots) : null, driveGrid = s.driveGrid, mulch = new THREE.Color(0x8a6a50);
    const paved = (px, py) => (lotGrid && lotGrid.within(px, py) >= 0) || (driveGrid && driveGrid.within(px, py) >= 0);
    const aprons = [];
    for (const ring of walls(x, y, Math.min(r, 320))) {
      if (ring.length < 6) continue;
      if (Math.hypot(ring[0] / 10 - x, ring[1] / 10 - y) > Math.min(r, 320)) continue;
      const {quads, outer} = skirt(ring, 40);
      const m = quads.length;
      let run = null;
      for (let i = 0; i < m; i++) {
        // Paved beside this wall (a lot or a driveway 6 ft out): a concrete apron and kerb; else a mulch bed.
        const q = quads[i][0], mx = (q[4] + q[6]) / 2, my = (q[5] + q[7]) / 2, ix = (q[0] + q[2]) / 2, iy = (q[1] + q[3]) / 2;
        const onLot = paved(ix + (mx - ix) * 1.5, iy + (my - iy) * 1.5);
        walk.kind = onLot ? KIND.concrete : KIND.earth;
        walk.plane(onLot ? quads[i] : [[q[0], q[1], q[2], q[3], (q[2] + q[4]) >> 1, (q[3] + q[5]) >> 1, (q[0] + q[6]) >> 1, (q[1] + q[7]) >> 1]],
          onLot ? 0.39 : 0.3, onLot ? white : mulch);
        if (onLot) {
          if (!run) run = [q[6], q[7]];
          run.push(q[4], q[5]);
        } else if (run) aprons.push(run), (run = null);
      }
      if (run) aprons.push(run);
      if (++n % 200 === 0 || ctx.get("pace").due()) yield; // light builder
    }
    yield;
    // [ground r4] Frontage: where a City sidewalk's back edge faces a paved lot and a building stands
    // within 16 ft beyond it, the walk is carried to the wall (concrete, illustration), so a shop front
    // has no strip of lot asphalt between its door and the walk.
    if (lotGrid) {
      const wallGrid = edgeGrid(walls(x, y, Math.min(r, 320)).filter(w => w.length >= 6).map(w => [w]));
      const front = [];
      near(s.walks, x, y, Math.min(r, 320), poly => front.push(poly));
      for (const poly of front) {
        const ring = poly[0], sgn = ringArea(ring) > 0 ? 1 : -1;
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length, ax = ring[i], ay = ring[i + 1], bx = ring[j], by = ring[j + 1];
          const len = Math.hypot(bx - ax, by - ay);
          if (len < 30) continue;
          const nx = (sgn * (by - ay)) / len, ny = (-sgn * (bx - ax)) / len; // outward
          const parts = Math.ceil(len / 100);
          for (let k = 0; k < parts; k++) {
            const t0 = k / parts, t1 = (k + 1) / parts, tm = (t0 + t1) / 2;
            const mx = ax + (bx - ax) * tm, my = ay + (by - ay) * tm;
            if (!(lotGrid.within(mx + nx * 20, my + ny * 20) >= 0)) continue;
            const d = wallGrid.ray(mx + nx * 2, my + ny * 2, nx, ny, 160);
            if (!(d < 160) || d < 10) continue;
            const e = d + 12, px = ax + (bx - ax) * t0, py = ay + (by - ay) * t0, qx = ax + (bx - ax) * t1, qy = ay + (by - ay) * t1;
            walk.kind = KIND.concrete;
            walk.plane([[px, py, qx, qy, qx + nx * e, qy + ny * e, px + nx * e, py + ny * e].map(Math.round)], 0.385, white);
          }
        }
        if (++n % 100 === 0 || ctx.get("pace").due()) yield; // light builder
      }
    }
    // [integration r1] Tree pits are drawn once, by green.mjs (mulch in a granite edge at every tree it
    // draws); s.wells stays in the street section for tests and other readers but is not laid here.
    walk.kind = 0;
    solid.paint = true;
    const tint = s.markingPaint;
    // [ground r4] Paint 0.07 ft up: road and paint are draped on the terrain lattice with different
    // triangles, which disagree by a few millimetres on a slope; at 0.025 ft the asphalt cut notches
    // into the paint (the jog in the Medford Square centre line).
    yield* lay(s.markings, solid, 0.07, tint ? i => paints[tint[i]] : paints[0]);
    solid.paint = false;
    const kerbs = [];
    near(s.curbs, x, y, r, l => kerbs.push(l));
    for (let i = 0; i < kerbs.length; i++) {
      curb(solid, kerbs[i]);
      if (i % 64 === 63 || ctx.get("pace").due()) yield; // light builder
    }
    near(s.apronKerbs || [], x, y, r, l => lowKerb(solid, l, DROP + 0.04)); // [ground r4] a real drop
    for (const l of aprons) curb(solid, l);
    const g = new THREE.Group();
    g.name = "street section";
    grass.mount(g, "Lawns and parks");
    yield; // light builder: one mount a step
    road.mount(g, "Roads and driveways");
    yield; // light builder
    walk.mount(g, "Sidewalks and paths");
    yield; // light builder
    solid.mount(g, "Kerbs, paint and water");
    waters.mount(g, "Water");
    poolWater.mount(g, "Swimming pools");
    const label = {
      "Lawns and parks": "lawn texture on mapped parks and open space; yards on private parcels and unmapped ground drawn as lawn",
      "Roads and driveways": "asphalt texture; " + s.illustration.roads + "; asphalt under City paint; commercial and industrial lots paved by assessed use",
      "Sidewalks and paths": "paving texture" + (s.illustration.walks ? "; " + s.illustration.walks : "") + "; " + s.illustration.footpaths +
        (s.illustration.finish ? "; " + s.illustration.finish : ""),
      "Kerbs, paint and water": (s.illustration.curbs ? s.illustration.curbs + " and kerb height; " : "") + s.illustration.markings +
        (s.illustration.centreLines ? "; centre line colour " + s.illustration.centreLines : "") +
        (s.illustration.crossings ? "; " + s.illustration.crossings : "") + (s.illustration.lanes ? "; " + s.illustration.lanes : "") + "; dropped kerbs at driveway aprons; stone banks and coping along mapped water",
      "Water": "water colour, ripple and sky reflection; mapped water outlines (City and OpenStreetMap) laid in a channel " + WATER_FT + " ft below the street",
      "Swimming pools": "pool colour, coping and a " + DECK_FT + " ft concrete deck; outdoor pool outlines from OpenStreetMap",
    };
    for (const mesh of g.children) {
      mesh.userData = {illustration: label[mesh.name], kind: "street section"};
      mesh.raycast = () => {}; // picking reaches the records underneath
    }
    yield;
    yield* drapeGroundSteps(g, data.viewerTerrain, x, y);
    const publish = yield* sf.prepare(g, walls(x, y, 330), kerbs, x, y);
    g.userData.publish = publish;
    // --- light builder: upload the new block's buffers a frame at a time before the swap ---
    yield* ctx.get("pace").upload(g);
    // --- end light builder ---
    return g;
  }

  function drop() {
    if (block) {
      ctx.world.remove(block.group);
      block.group.traverse(o => o.geometry && o.geometry.dispose());
      block = null;
    }
    job = null;
  }

  /** Builds and swaps the block; spends at most a few milliseconds a frame. */
  function frame() {
    if (ctx.state.mode !== "illustrated" || !data.streets || !ctx.ready()) return;
    if (mats) mats.tick(performance.now() / 1000);
    const x = ctx.camera.position.x, y = -ctx.camera.position.z;
    if (!job && (!block || block.stale || Math.hypot(x - block.x, y - block.y) > STRIDE)) {
      // Wait a moment for the tiles under the block (walls for the contact shade, lots and yards),
      // then build with what there is and build again once the rest arrive.
      const gaps = missing(x, y);
      waitSince ??= performance.now();
      if ((gaps.length || !lotsLoaded) && performance.now() - waitSince < 4000) return;
      waitSince = null;
      job = {x, y, it: build(x, y), t0: performance.now(), work: 0, partial: gaps.length > 0};
    }
    if (!job) return;
    const t = performance.now();
    // --- light builder: pace.mjs gives the slice (what the frame has left) and times each step ---
    {
      const r = ctx.get("pace").run(job.it);
      if (!r.done) {
        job.work += performance.now() - t;
        return;
      }
      // --- end light builder ---
      const old = block;
      block = {x: job.x, y: job.y, group: r.value, partial: job.partial};
      ctx.world.add(r.value);
      if (r.value.userData.publish) r.value.userData.publish();
      if (old) {
        ctx.world.remove(old.group);
        old.group.traverse(o => o.geometry && o.geometry.dispose());
      }
      job.work += performance.now() - t;
      blockStats = {x: job.x, y: job.y, wallMs: Math.round(performance.now() - job.t0), workMs: Math.round(job.work),
        meshes: r.value.children.length, triangles: r.value.children.reduce((a, m) => a + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0)};
      ctx.emit("block", blockStats);
      job = null;
      return;
    }
    job.work += performance.now() - t;
  }

  return {
    tile,
    frame,
    mode: drop,
    streets: drop,
    stats: () => ({block: blockStats, building: !!job}),
    /** True when the drawn street section reaches the walker, so no plain painted road shows round them. */
    here: () => {
      if (ctx.state.mode !== "illustrated") return true;
      const s = ctx.get("movement").position();
      return !!block && Math.hypot(s.x - block.x, s.y - block.y) <= STRIDE + 45;
    },
    /** True once the street section around the camera is drawn (always true in geometry mode). */
    settled: () => ctx.state.mode !== "illustrated" || (!!block && !job && !block.stale),
  };
}
