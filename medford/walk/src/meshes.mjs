// three.js objects for the Medford Walk. THREE is passed in, so Node tests can build a scene
// without a browser. Every object says what it shows: userData.source names its record source,
// and userData.illustration is set on anything drawn as illustration. Geometry mode builds none.
import {SLAB_FT, TILE_FT} from "./geo.mjs";

const PAD_FT = 0.35; // integration r3: an Illustrated no-height marker stands this far above the ground at each corner

function hash(n) {
  n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  n ^= n >>> 13;
  return Math.imul(n, 0xc2b2ae35) >>> 0;
}

/** Signed area of a flat ring in any unit; positive when counter-clockwise. */
function area(r) {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}

/** The box a structure is drawn as, in feet: base, top and whether its height is mapped. */
export function boxOf(b, heights, ground) {
  let lo = Infinity, hi = -Infinity, sx = 0, sy = 0, n = 0;
  for (const poly of b[5]) {
    const r = poly[0];
    for (let k = 0; k < r.length; k += 2) {
      const z = ground(r[k] / 10, r[k + 1] / 10);
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
      sx += r[k];
      sy += r[k + 1];
      n++;
    }
  }
  const h = heights ? heights.get(b[0]) : undefined;
  const base = lo - 0.3;
  if (!h) return {base, top: hi + SLAB_FT, height: null};
  const top = Math.max(ground(sx / n / 10, sy / n / 10) + h.ft, base + 2);
  return {base, top, height: h.ft};
}

/**
 * One merged mesh for the structures of a walk tile. Returns {mesh, windows, starts, records}:
 * starts[k] is the first triangle of record k, for picking; windows is the illustrated window
 * overlay or null.
 */
export function buildingMeshes(THREE, tile, heights, ground, style, opts = {}) {
  const pos = [], col = [], starts = [], records = [];
  const win = [], winUv = [], edges = [];
  const EDGE_FT = 0.8;
  const c = new THREE.Color();
  const illustrated = style.name === "illustrated";
  let tris = 0;
  const push = (x, z, y) => pos.push(x, z, -y);
  const color = (hex, n) => {
    c.set(hex);
    for (let k = 0; k < n; k++) col.push(c.r, c.g, c.b);
  };
  for (const b of tile.b) {
    const box = boxOf(b, heights, ground);
    if (opts.foundationBase) box.base = opts.foundationBase(b, box.base);
    starts.push(tris);
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const poly of b[5])
      for (let k = 0; k < poly[0].length; k += 2) {
        bx0 = Math.min(bx0, poly[0][k] / 10); bx1 = Math.max(bx1, poly[0][k] / 10);
        by0 = Math.min(by0, poly[0][k + 1] / 10); by1 = Math.max(by1, poly[0][k + 1] / 10);
      }
    records.push({row: b[0], struct: b[1], imageryDate: b[2], imagery: b[3], type: b[4], ...box,
      bbox: [bx0, by0, bx1, by1], rings: b[5]});
    const mapped = box.height !== null;
    const bs = style.building;
    const wall = !mapped ? bs.slab : illustrated ? bs.walls[hash(b[0]) % bs.walls.length] : bs.wall;
    const roof = !mapped ? bs.slabRoof : bs.roof;
    // --- integration r3: Illustrated seats a structure with no height on the ground ---
    // Its marker follows the terrain at each corner (PAD_FT up, a neutral tone from style.mjs) instead
    // of a flat white slab 1.5 ft above the highest corner. No height is invented; Geometry is unchanged.
    const seat = illustrated && !mapped;
    const topAt = (x, y) => (seat ? ground(x, y) + PAD_FT : box.top);
    const baseAt = (x, y) => (seat ? ground(x, y) - 0.3 : box.base);
    // --- end integration r3 ---
    for (const poly of b[5]) {
      for (const r of poly) {
        // Illustrated: a darker band at the top of each wall marks the roof edge. It adds no height.
        const band = illustrated && mapped && box.top - box.base > 4 ? EDGE_FT : 0;
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const x0 = r[j] / 10, y0 = r[j + 1] / 10, x1 = r[i] / 10, y1 = r[i + 1] / 10;
          const mid = box.top - band, t0 = topAt(x0, y0) - band, t1 = topAt(x1, y1) - band, b0 = baseAt(x0, y0), b1 = baseAt(x1, y1);
          push(x0, b0, y0); push(x1, b1, y1); push(x1, t1, y1);
          push(x0, b0, y0); push(x1, t1, y1); push(x0, t0, y0);
          color(wall, 6);
          tris += 2;
          if (band) {
            push(x0, mid, y0); push(x1, mid, y1); push(x1, box.top, y1);
            push(x0, mid, y0); push(x1, box.top, y1); push(x0, box.top, y0);
            color(bs.edge, 6);
            tris += 2;
          }
          if (!mapped) edges.push(x0, topAt(x0, y0) + 0.05, -y0, x1, topAt(x1, y1) + 0.05, -y1);
        }
      }
      const outer = [], holes = [];
      poly.forEach((r, n) => {
        const pts = [];
        for (let k = 0; k < r.length; k += 2) pts.push(new THREE.Vector2(r[k] / 10, r[k + 1] / 10));
        n ? holes.push(pts) : outer.push(...pts);
      });
      const all = outer.concat(...holes);
      for (const t of THREE.ShapeUtils.triangulateShape(outer, holes)) {
        for (const v of t) push(all[v].x, topAt(all[v].x, all[v].y), all[v].y);
        color(roof, 3);
        tris++;
      }
      // Window rhythm, illustrated: one textured strip per outer wall of a mapped structure 8 ft or taller.
      // Rows follow the recorded height (one per 10.5 ft, at least one); bays are about 9 ft wide.
      if (illustrated && mapped && box.height >= 8) {
        const r = poly[0];
        const sign = area(r) > 0 ? 1 : -1; // outward of the ring
        const z0 = box.top - box.height + 0.6, z1 = box.top - EDGE_FT - 0.2;
        const rows = Math.max(1, Math.round(box.height / 10.5));
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const x0 = r[j] / 10, y0 = r[j + 1] / 10, x1 = r[i] / 10, y1 = r[i + 1] / 10;
          const len = Math.hypot(x1 - x0, y1 - y0);
          if (len < 6 || z1 - z0 < 5) continue;
          const nx = (sign * (y1 - y0)) / len * 0.2, ny = (-sign * (x1 - x0)) / len * 0.2;
          const a = [x0 + nx, y0 + ny], d = [x1 + nx, y1 + ny];
          const u = Math.max(1, Math.round(len / 9));
          win.push(a[0], z0, -a[1], d[0], z0, -d[1], d[0], z1, -d[1], a[0], z0, -a[1], d[0], z1, -d[1], a[0], z1, -a[1]);
          winUv.push(0, 0, u, 0, u, rows, 0, 0, u, rows, 0, rows);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, opts.material || new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}));
  mesh.name = "structures " + tile.tile.join("_");
  mesh.userData = {source: "MassGIS", heights: heights ? "City" : null, kind: "structures", starts, records};
  if (illustrated) mesh.userData.illustration = "wall colours and roof edge band" +
    (edges.length ? "; a structure with no recorded height drawn as a low neutral pad on the ground (no height invented)" : "");
  // Structures with no height: a dark outline on the low marker, so they read as outlines, not buildings.
  let outlines = null;
  if (edges.length) {
    const eg = new THREE.BufferGeometry();
    eg.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
    outlines = new THREE.LineSegments(eg, opts.edgeMaterial || new THREE.LineBasicMaterial({color: style.building.slabEdge}));
    outlines.name = "height not mapped " + tile.tile.join("_");
    outlines.userData = {source: "MassGIS", kind: "no-height outline"};
    outlines.raycast = () => {};
  }
  let windows = null;
  if (win.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(win, 3));
    wg.setAttribute("uv", new THREE.Float32BufferAttribute(winUv, 2));
    windows = new THREE.Mesh(wg, opts.windowMaterial || new THREE.MeshBasicMaterial({color: 0x34404e}));
    windows.name = "window rhythm " + tile.tile.join("_");
    windows.userData = {illustration: "window rhythm", kind: "windows"};
    windows.raycast = () => {};
  }
  return {mesh, windows, outlines, starts, records};
}

/** The ground of a tile: the terrain posts inside it, with the tile's painted texture. */
export function groundMesh(THREE, i, j, ground, step, texture, style, diagonal = "sw-ne") {
  const n = Math.round(TILE_FT / step);
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= n; r++)
    for (let q = 0; q <= n; q++) {
      const x = i * TILE_FT + q * step, y = j * TILE_FT + r * step;
      pos.push(x, ground(x, y), -y);
      uv.push(q / n, r / n);
    }
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) {
      const a = r * (n + 1) + q, b = a + 1, c = a + n + 1, d = c + 1;
      if (diagonal === "nw-se") idx.push(a, b, c, b, d, c);
      else idx.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial(texture ? {map: texture} : {color: style.ground}));
  m.name = "ground " + i + "_" + j;
  m.userData = {source: "USGS", kind: "ground", tile: [i, j]};
  if (style.groundIllustration) m.userData.illustration = "ground and surface colours";
  return m;
}

/** Simple canopy markers for City tree records that are trees. Illustration only. */
export function treeMarkers(THREE, trees, ground) {
  const live = trees.filter(t => t.kind === "tree");
  if (!live.length) return null;
  const group = new THREE.Group();
  group.name = "tree canopies";
  group.userData = {illustration: "tree canopies", source: "City"};
  const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({color: 0x5f7f45, flatShading: true}), live.length);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.7, 1, 6),
    new THREE.MeshLambertMaterial({color: 0x6b5643}), live.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  live.forEach((t, k) => {
    const z = ground(t.x, t.y);
    const r = 7 + (hash(t.id) % 5);
    m.compose(p.set(t.x, z + 9 + r * 0.8, -t.y), q, s.set(r, r * 0.85, r));
    canopy.setMatrixAt(k, m);
    m.compose(p.set(t.x, z + 5, -t.y), q, s.set(1, 10, 1));
    trunk.setMatrixAt(k, m);
  });
  for (const x of [canopy, trunk]) {
    x.userData = {illustration: "tree canopies"};
    x.raycast = () => {};
    group.add(x);
  }
  return group;
}

/** A tall marker at each station point. The point is the MBTA feed's, so the marker is approximate. */
export function stationMarkers(THREE, stations, ground) {
  const group = new THREE.Group();
  group.name = "stations";
  group.userData = {source: "MBTA", approximate: true};
  const mat = new THREE.MeshLambertMaterial({color: 0x6d2f94});
  for (const st of stations) {
    const z = ground(st.point[0], st.point[1]);
    const post = new THREE.Mesh(new THREE.BoxGeometry(1, 14, 1), mat);
    post.position.set(st.point[0], z + 7, -st.point[1]);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 0.6), mat);
    sign.position.set(st.point[0], z + 14, -st.point[1]);
    for (const x of [post, sign]) {
      x.userData = {source: "MBTA", kind: "station", station: st, approximate: true};
      group.add(x);
    }
  }
  return group;
}

/** Simple posts at mapped OpenStreetMap traffic signals. Illustration: the post and head are drawn, not mapped. */
export function signalPosts(THREE, points, ground) {
  if (!points.length) return null;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.3, 1, 6),
    new THREE.MeshLambertMaterial({color: 0x3d4043}), points.length);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 3.2, 1.1),
    new THREE.MeshLambertMaterial({color: 0x2b2d2f}), points.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  points.forEach(([x, y], k) => {
    const z = ground(x, y);
    m.compose(p.set(x, z + 7, -y), q, s.set(1, 14, 1));
    pole.setMatrixAt(k, m);
    m.compose(p.set(x, z + 12.5, -y), q, s.set(1, 1, 1));
    head.setMatrixAt(k, m);
  });
  const group = new THREE.Group();
  group.name = "signal posts";
  group.userData = {illustration: "signal posts", source: "OSM"};
  for (const x of [pole, head]) {
    x.userData = {illustration: "signal posts"};
    x.raycast = () => {};
    group.add(x);
  }
  return group;
}

/** A sky dome that follows the camera. Illustration only. */
export function skyDome(THREE) {
  const g = new THREE.SphereGeometry(3800, 24, 12);
  const col = [];
  const top = new THREE.Color(0x5f8fc0), mid = new THREE.Color(0xbcd3e2), c = new THREE.Color();
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const t = Math.max(0, p.getY(k) / 3800);
    c.copy(mid).lerp(top, Math.pow(t, 0.6));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false}));
  m.name = "sky";
  m.renderOrder = -1;
  m.userData = {illustration: "sky"};
  m.raycast = () => {};
  return m;
}

/** Every visible object under root that is marked as illustration, as [name, label]. A hidden object draws nothing. */
export function illustrationsIn(root) {
  const out = [];
  root.traverseVisible(o => {
    if (o.userData && o.userData.illustration) out.push([o.name, o.userData.illustration]);
  });
  return out;
}

/**
 * The vector ground of a tile from drape.drapeTile(): one mesh drawn over the terrain in pass order,
 * plus kerb faces when a pass is raised. In illustrated mode both are labelled.
 */
export function overlayMeshes(THREE, d, style, tile) {
  const out = [];
  if (d.position.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(d.position, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(d.color, 4));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4}));
    m.name = "mapped ground " + tile.join("_");
    m.renderOrder = 1;
    m.userData = {kind: "overlay", sources: [...new Set(d.passes.map(p => p.source))], passes: d.passes};
    if (style.name === "illustrated") m.userData.illustration = "ground and surface colours";
    m.raycast = () => {};
    out.push(m);
  }
  if (d.kerbs.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(d.kerbs, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0xb9b4aa, side: THREE.DoubleSide}));
    m.name = "kerbs " + tile.join("_");
    m.userData = {illustration: "kerb height"};
    m.raycast = () => {};
    out.push(m);
  }
  return out;
}
