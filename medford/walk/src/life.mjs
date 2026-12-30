// Street life and transit. MBTA station markers (records, approximate) once for the town. In
// illustrated mode, everything else is labelled illustration and vanishes in Geometry mode:
//   per tile    signal mast arms and heads at mapped OpenStreetMap signals (viewer/furniture.js), street
//               lamps and utility poles with wires, street-name blades, bus stop poles at MBTA stop points
//   near camera parked cars along the kerbs (clear of City driveways, crossings, signals, stops and
//               structures), and kerbside bins, benches, bike racks, newspaper boxes, meters and sign posts
//               along the frontage of structures whose assessor record is a shop or office
//   moving      cars that follow the street graph and stop for the illustrated signal phases, people on
//               the sidewalks, buses on MBTA route shapes that pause at their stops, and trains on the
//               MBTA lines that pause at stations. None of it is a live position.
//   live        with Live vehicles on (live.mjs), the illustrated buses and trains are not drawn; buses and
//               trains are drawn where the MBTA reports them instead, named and labelled as live positions
//               (userData.live), never as illustration.
// The plan (where things go) is pure, in life-streets.mjs; the furniture meshes are in life-props.mjs;
// the actors are viewer/vehicles.js and viewer/fleet-detail.mjs.
//
// Interface: createLife(ctx) -> {tile(t), frame(dt, now), mode()}; public: stats(), setCarDetail(mode), carState(),
// parkedAround(x, y, r), setLive(on), liveUpdate(vehicles), liveHold(), livePose(id), liveDrawn(), audible(x, y, range)
import {createActor, poseActor} from "../../../viewer/vehicles.js";
import {createNPC, npcSpeed} from "../../../viewer/street-people.mjs";
import {busGeometry, railGeometry} from "../../../viewer/fleet-detail.mjs";
import {loadCars, pick} from "./cars.mjs";
import {inRings, tileKey, tileOf, tilesNear} from "./geo.mjs";
import {BODY_CLEAR, LIFE_ILLUSTRATIONS, along, bodyGap, byTile, driveGraph, drivewayIndex, frontage, furniturePlan, hash, kerbsidePlan, measure,
  lampPlanner, nearestEdge, onRoad, polygonIndex, signalPhase, signalPlan, stallPlan, clearance, trailAxle, busLane, sidewalkRoom, walkChord} from "./life-streets.mjs";
import {MAX_AGE_MS, retarget, stepVehicle} from "./vehicles.mjs";
import {TRACK, createHider, fittingMeshes, stationSigns, label, lampMeshes, nameMeshes, setNight, signalMeshes, stopMeshes, trackMeshes, vehicleLights, vertexLambert} from "./life-props.mjs";

const FT = 3.28084;
// Fleet dimensions follow viewer/walk-trains.js (Railwayback fleet records); the Orange Line cars are
// approximate. Illustration: no live position.
const CONSISTS = {
  Orange: {cars: 6, length: 19.8 * FT, width: 3.05 * FT, body: "#C4C8CC", stripe: "#ED8B00", tall: 1},
  "Green-E": {cars: 2, length: 21.95 * FT, width: 2.64 * FT, body: "#F2F2F0", stripe: "#00843D", tall: 1.12, pantograph: true},
  "CR-Lowell": {cars: 5, length: 25.91 * FT, width: 3.05 * FT, body: "#C4C8CC", stripe: "#80276C", tall: 1.33,
    lead: {length: 21.64 * FT, body: "#80276C", stripe: "#FFD100", tall: 1.36}},
};

const ROAD_Z = 0.05, WALK_Z = 0.42;
// The bus model's axles (feet along it from its centre, front toward +z), hub height and tyre radius
// (viewer/fleet-detail.mjs), and how near the camera its turning wheels are drawn.
const BUS_LANE_CAR_FT = 3.6;
const BUS_FRONT_AXLE = 13.25, BUS_REAR_AXLE = -12.2, BUS_HUB_Y = 1.68, BUS_WHEEL_R = 1.67, WHEELS_SHOWN_FT = 400;

/** The kerb nearest a point: {x, y} set back from the street edge, {u, v} toward the street, rank. */
// The kerb nearest an MBTA stop point, on the stop's side of the street: {x, y} a point 2.2 ft in from
// the kerb, (u, v) the unit vector toward the street. Where the City maps sidewalks the kerb is the first
// sidewalk point out from the centreline, since the drawn road reaches that kerb (life-streets.mjs
// kerbOffset does the same for lamps); the class half width alone put poles and benches in the roadway
// where a street is drawn wider than its class, as on Main Street in Medford Square. No sidewalk within
// STOP_KERB_FT of the centreline: the class half width, as before.
const STOP_KERB_FT = 60;
function kerbAt(g, x, y, walks = null) {
  const hit = nearestEdge(g, x, y, 80, e => e.rank >= 0);
  if (!hit) return {x, y, u: 1, v: 0, rank: -1};
  let u = hit.x - x, v = hit.y - y;
  const d = Math.hypot(u, v);
  if (d < 0.5) {
    // On the centreline: take the right-hand side of the street.
    const p = along(hit.e, hit.s);
    u = -p.dy;
    v = p.dx;
  } else {
    u /= d;
    v /= d;
  }
  let back = hit.e.width / 2 + 2.2, walk = false;
  if (walks) {
    for (let off = 3; off <= STOP_KERB_FT; off += 1)
      if (walks.hit(hit.x - u * off, hit.y - v * off, 0)) {
        back = walks.hit(hit.x - u * (off + 2.2), hit.y - v * (off + 2.2), 0) ? off + 2.2 : off + 0.5;
        walk = true;
        break;
      }
  }
  return {x: hit.x - u * back, y: hit.y - v * back, u, v, rank: hit.e.rank, walk};
}

// Foreground traffic (illustration): cars kept within `within` ft of the walker, arriving from `min` to
// `spawn` ft away on a main street; [desktop, phone].
const NEAR_TRAFFIC = {within: 220, min: 140, spawn: 320, cars: [6, 4]};
// People kept within `within` ft of the walker, arriving at least `min` ft away; [desktop, phone].
// Detailed car models (cars.mjs) are 75,000 to 110,000 triangles each, about a hundred times a simple car:
// they are drawn only within `ft` of the walker, at most `moving` driving and `parked` per model type at
// once; farther cars stay simple. [desktop, phone].
const DETAIL = {ft: [170, 100], moving: [8, 3], parked: [24, 8]};
// Car detail "auto": while detailed cars are drawn, frames are timed in windows of `windowMs`; after
// `strikes` windows in a row whose median frame is over `ms` (under about 35 fps), the detailed cars are
// switched off for the rest of the visit. A gap over `ignore` ms (a hidden tab, a stall) is not counted.
// Switching them back on would only make the frames fast again and flip back and forth.
export const SLOW_FRAMES = {ms: 28, windowMs: 4000, strikes: 3, ignore: 1000};
/** Median of a list of numbers (pure, for tests). */
export function median(list) {
  if (!list.length) return 0;
  const a = [...list].sort((x, y) => x - y), h = a.length >> 1;
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}
/** One window's verdict for the auto rule: {strikes, slow} after a window with median `ms`. */
export function slowStep(strikes, ms, rule = SLOW_FRAMES) {
  const next = ms > rule.ms ? strikes + 1 : 0;
  return {strikes: next, slow: next >= rule.strikes};
}
const NEAR_PEOPLE = {within: 200, min: 70, people: [14, 7]};
// Light menu looks (light.mjs look()) at dusk or night, when lamps and vehicle lights are lit.
const DUSK_LOOKS = new Set(["blueHourEmber"]);
let lit = false, fgTries = 0, fgMade = 0, hiddenNow = 0, laneSeen = 0;

export function createLife(ctx) {
  const {THREE, data} = ctx;
  const ground = (x, y) => data.terrain.surface(x, y);
  // A car's turn and lean on the road: heading h (radians from north) with its nose and side tipped to
  // the ground under its ends and sides, so a car on a hill sits on all four wheels. Writes into q.
  const slopeF = new THREE.Vector3(), slopeR = new THREE.Vector3(), slopeU = new THREE.Vector3(), slopeB = new THREE.Matrix4();
  // The nose and side tip with the road but no steeper than a street (1 in 8): a kerb under one wheel
  // does not stand the car on its side.
  const onSlope = (q, x, y, h, half = 5, side = 2.6) => {
    const s = Math.sin(h), c = Math.cos(h);
    const tip = v => Math.max(-0.125, Math.min(0.125, v));
    const rise = tip((ground(x + s * half, y + c * half) - ground(x - s * half, y - c * half)) / (2 * half)) * 2 * half;
    const lean = tip((ground(x + c * side, y - s * side) - ground(x - c * side, y + s * side)) / (2 * side)) * 2 * side;
    slopeF.set(s, rise / (2 * half), -c).normalize();
    slopeR.set(c, lean / (2 * side), s);
    slopeU.crossVectors(slopeR, slopeF).normalize();
    slopeR.crossVectors(slopeF, slopeU).normalize();
    return q.setFromRotationMatrix(slopeB.makeBasis(slopeR, slopeU, slopeF.negate()));
  };
  let stations = null, plan = null;
  const signalSets = new Map(); // tile key -> [signal {set, s}]
  const near = new THREE.Group();
  near.name = "street life";
  ctx.world.add(near);
  let parkedAt = null, parkedMeshes = null;
  const cars = [], people = [], buses = [], trains = [];
  let clock = 0, blobs = null;
  // Detailed car models (cars.mjs). Until they load, or if they fail, the simple vehicles.js cars stay.
  // carDetail: "auto" (detailed until frames run slow), "detailed" or "simple" (setCarDetail).
  // Nothing is fetched until the page calls setCarDetail, so tests and Geometry-only use load no models.
  let fleet = null, loading = false, carDetail = "auto", autoOff = false, slowStrikes = 0, started = false;
  const timed = [];
  let timedMs = 0, lastNow = 0;
  const fineOn = () => !!fleet && (carDetail === "detailed" || (carDetail === "auto" && !autoOff));
  function resetParked() {
    if (parkedMeshes) for (const s of parkedMeshes) for (const m of s.meshes) near.remove(m);
    parkedMeshes = null;
    parkedAt = null;
  }
  function wantCars() {
    // Only in a browser page, and only when they will be drawn: the models are fetched beside the page.
    if (fleet || loading || typeof document === "undefined" || carDetail === "simple" || (carDetail === "auto" && autoOff)) return;
    loading = true;
    loadCars(THREE).then(f => {
      fleet = f;
      resetParked();
    }, e => console.warn("Medford Walk: detailed cars did not load; using the simple ones.", e));
  }
  function applyCarDetail() {
    if (!fineOn()) for (const c of cars) unDetail(c);
    resetParked();
    wantCars();
  }
  function setCarDetail(mode) {
    if (!["auto", "detailed", "simple"].includes(mode) || (started && mode === carDetail)) return carState();
    started = true;
    carDetail = mode;
    autoOff = false;
    slowStrikes = 0;
    timed.length = 0;
    timedMs = 0;
    applyCarDetail();
    return carState();
  }
  function carState() {
    return {mode: carDetail, drawing: fineOn() ? "detailed" : "simple", autoOff, loaded: !!fleet};
  }
  // Auto: time frames only while detailed cars are on screen.
  // `now` is the frame's own timestamp: the shell caps dt at 0.1 s, which would hide a slow machine.
  function timeFrame(now) {
    const ms = now - lastNow;
    lastNow = now;
    if (carDetail !== "auto" || autoOff || !fineOn() || !(ms > 0) || ms > SLOW_FRAMES.ignore) return;
    timed.push(ms);
    timedMs += ms;
    if (timedMs < SLOW_FRAMES.windowMs) return;
    const verdict = slowStep(slowStrikes, median(timed));
    timed.length = 0;
    timedMs = 0;
    slowStrikes = verdict.strikes;
    if (!verdict.slow) return;
    autoOff = true;
    applyCarDetail();
    ctx.emit("cars", carState());
  }

  // ---------- the plan ----------

  function features(layer) {
    const set = new Set();
    for (const list of data.items.values()) for (const it of list) if (it.layer === layer) set.add(it.f);
    return [...set];
  }

  function makePlan() {
    const layers = data.layers;
    const g = driveGraph(layers["osm:streets"] || []);
    // Furniture keeps clear of the line Walk follows (data.nav), so the walker never passes through a post.
    // [integration r4] Nor does a signal post, lamp or fitting stand in a painted crossing (ground's full-width
    // crosswalks, out to a foot past each kerb end and a foot and a half either side of the paint).
    const xings = (data.streets && data.streets.crossings) || [], xcell = new Map();
    for (const r of xings) {
      const reach = r.half + 10;
      for (let i = Math.floor((r.x - reach) / 1000); i <= Math.floor((r.x + reach) / 1000); i++)
        for (let j = Math.floor((r.y - reach) / 1000); j <= Math.floor((r.y + reach) / 1000); j++) {
          const k = i + "," + j;
          if (!xcell.has(k)) xcell.set(k, []);
          xcell.get(k).push(r);
        }
    }
    const inCrossing = (x, y) => (xcell.get(Math.floor(x / 100) + "," + Math.floor(y / 100)) || []).some(r => {
      const dx = x * 10 - r.x, dy = y * 10 - r.y;
      return Math.abs(dx * r.ux + dy * r.uy) < r.half + 10 && Math.abs(-dx * r.uy + dy * r.ux) < r.wide;
    });
    const clear = (x, y) => (!data.nav || !data.nav.nearest(x, y, {maxDist: 4})) && !inCrossing(x, y);
    const walks = layers["city:sidewalks"] ? polygonIndex(layers["city:sidewalks"]) : null;
    const signals = signalPlan(g, (layers["osm:signals"] || []).filter(f => f.kind === "point").map(f => [f.g[0] / 10, f.g[1] / 10]), {clear, walks});
    const drives = layers["city:driveways"] ? drivewayIndex(layers["city:driveways"]) : null;
    const stops = features("mbta:stops").map(f => f.stop);
    const avoid = [
      ...(layers["osm:crossings"] || []).filter(f => f.kind === "point").map(f => [f.g[0] / 10, f.g[1] / 10, 14]),
      ...stops.map(s => [s.point[0], s.point[1], 40]),
    ];
    const f = furniturePlan(g, {avoid, drives, signals, walks, clear, lamps: false});
    // Lamps are planned a tile at a time, when the tile is built.
    // A lamp may stand beside a bus stop pole, just not on it.
    const lamper = lampPlanner(g, {avoid: avoid.map(([x, y, r]) => [x, y, Math.min(r, 14)]), drives, walks, clear});
    const key = (x, y) => tileKey(...tileOf(x, y));
    // Signal centres near each node, so a car can find the intersection it is approaching.
    const signalOf = new Map();
    for (const s of signals)
      g.nodes.forEach((n, i) => {
        if (Math.hypot(n.x - s.x, n.y - s.y) < 75) signalOf.set(i, s);
      });
    // Cars in the stalls the City paints come first; a kerbside car planned on top of one gives way.
    const ticks = [];
    for (const f of layers["city:asphalt-paint"] || [])
      if (f.p && f.p.Type === "ROAD") for (const l of f.g) if (l.length === 4) ticks.push([l[0] / 10, l[1] / 10, l[2] / 10, l[3] / 10]);
    const stalls = stallPlan(g, ticks);
    const stallAt = clearance(stalls.map(p => [p.x, p.y, 14]));
    const busLines = features("mbta:bus").map(b => ({route: b.route, toward: b.toward, ...measure(Float64Array.from(b.g, v => v / 10))})).filter(m => m.len > 200);
    // No car parks in a bus's lane: the drawn buses, illustrated and live, run 5.5 ft right of the
    // route line, and a live one cannot wait (BUS_LANE_CAR_FT: a parked car's half-width, with room).
    const inLane = busLane(busLines, 5.5, 4.25);
    let busLaneCleared = 0;
    const parked = [];
    const cells = new Map();
    for (const p of [...stalls, ...f.parked.filter(p => !stallAt(p.x, p.y))]) {
      if (inLane(p.x, p.y, BUS_LANE_CAR_FT)) {
        busLaneCleared++;
        continue;
      }
      const k = Math.floor(p.x / 200) + "," + Math.floor(p.y / 200);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(p);
      parked.push(p);
    }
    const railLines = features("mbta:rail").map(r => ({route: r.route, name: r.name, ...measure(Float64Array.from(r.g, v => v / 10))})).filter(m => m.len > 400);
    for (const l of busLines) l.stops = stops.filter(s => s.routes.includes(l.route)).map(s => projectOn(l, s.point)).filter(p => p && p.d < 60).map(p => p.s).sort((a, b) => a - b);
    // One track bed for each line: a shape that runs along another already kept (the same line the other
    // way) is the same track.
    const tracks = [];
    for (const l of railLines) {
      const q = {};
      let on = 0, n = 0;
      for (let s = 0; s <= l.len; s += 100, n++) {
        along(l, s, q);
        if (tracks.some(t => t.route === l.route && (() => {
          const hit = projectOn(t, [q.x, q.y]);
          return hit && hit.d < 12;
        })())) on++;
      }
      if (!n || on / n < 0.8) {
        tracks.push(l);
        continue;
      }
      // Runs on a kept track: take that track's own line, the right way round, so the trains of both
      // directions run on the one bed (each on its own side of it).
      const mine = tracks.filter(t => t.route === l.route);
      const t = mine.find(t => projectOn(t, [l.pts[0], l.pts[1]]).d < 40) || mine.find(t => projectOn(t, [l.pts[l.pts.length - 2], l.pts[l.pts.length - 1]]).d < 40);
      if (!t) continue;
      const head = Math.hypot(l.pts[0] - t.pts[0], l.pts[1] - t.pts[1]), tail = Math.hypot(l.pts[0] - t.pts[t.pts.length - 2], l.pts[1] - t.pts[t.pts.length - 1]);
      const src = t.pts, flip = tail < head, pts = new Float64Array(src.length);
      for (let k = 0; k < src.length; k += 2) {
        const from = flip ? src.length - 2 - k : k;
        pts[k] = src[from];
        pts[k + 1] = src[from + 1];
      }
      Object.assign(l, measure(pts));
    }
    for (const l of railLines) l.stops = data.stations.filter(s => s.routes.includes(l.route)).map(s => projectOn(l, s.point)).filter(p => p && p.d < 300).map(p => p.s).sort((a, b) => a - b);
    // Bus stop poles at the kerb nearest each MBTA stop point, and a bench beside those on main streets.
    const placed = stops.map(st => {
      const k = kerbAt(g, st.point[0], st.point[1], walks);
      // A stop point near a corner can put the pole in the cross street: slide it along the kerb, away
      // from the corner, to the nearest spot off every carriageway (on the City sidewalk where mapped).
      const ok = (x, y) => !onRoad(g, x, y, -1) && (!walks || walks.hit(x, y, 0.5));
      if (k.rank >= 0 && !ok(k.x, k.y)) {
        for (let d = 4; d <= 48; d += 4) {
          const spot = [d, -d].map(s => [k.x + k.v * s, k.y - k.u * s]).find(([x, y]) => ok(x, y));
          if (spot) {
            [k.x, k.y] = spot;
            break;
          }
        }
      }
      return {...st, ...k};
    });
    const fittings = [...f.fittings];
    for (const st of placed) {
      if (!(st.rank >= 2)) continue;
      // Beside the pole, on the City sidewalk: both ends of the seat off every carriageway (a corner pole
      // has a cross street close by), off driveways and clear of crossings. No good spot, no bench.
      const crossings = avoid.filter(c => c[2] === 14);
      const fits = (x, y) => {
        const ends = [[x + st.v * 3.5, y - st.u * 3.5], [x - st.v * 3.5, y + st.u * 3.5], [x, y]];
        return ends.every(([ex, ey]) => !onRoad(g, ex, ey, -1.5) && (!walks || walks.hit(ex, ey, 0)) && clear(ex, ey))
          && !(drives && drives.hit(x, y, 1)) && !crossings.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < 16);
      };
      let bx, by;
      for (const [back, side] of [[3.2, 7], [3.2, -7], [4.5, 7], [4.5, -7], [3.2, 12], [3.2, -12], [4.5, 12], [4.5, -12]]) {
        const x = st.x - st.u * back + st.v * side, y = st.y - st.v * back - st.u * side;
        if (fits(x, y)) {
          bx = x;
          by = y;
          break;
        }
      }
      if (bx === undefined) continue;
      // The seat faces the street: viewer/furniture.js puts the backrest on the left of the detail vector,
      // and (u, v) points from the kerb to the street, so the vector runs with the street on its right.
      fittings.push({kind: "bench", x: bx, y: by, detail: [-st.v * 6, st.u * 6]});
    }
    // Kerbside furniture keeps clear of crossings, stops, signal posts, hydrants, bins and poles.
    const kerbAvoid = [...avoid.map(([x, y, r]) => [x, y, Math.min(r, 16)]), ...fittings.map(o => [o.x, o.y, 7]),
      ...placed.map(o => [o.x, o.y, 10]),
      ...signals.flatMap(sg => sg.approaches.map(a => [a.post[0], a.post[1], 9]))];
    return {
      g, signals, signalOf, stops, walks, drives, clear, kerbAvoid, sidewalk: new Map(), shops: new Map(), taken: new Set(),
      signalsByTile: byTile(signals, key), lamper, namesByTile: byTile(f.names, key),
      stopsByTile: byTile(placed, key), fittingsByTile: byTile(fittings, key),
      parked, parkedCells: cells, busLines, railLines, tracks,
      counts: {signals: signals.length, lamps: 0, parked: parked.length, busLaneCleared, stalls: stalls.length, names: f.names.length, kerbside: 0},
    };
  }

  function projectOn(m, [x, y]) {
    let best = null;
    for (let k = 1; k < m.cum.length; k++) {
      const ax = m.pts[2 * k - 2], ay = m.pts[2 * k - 1], dx = m.pts[2 * k] - ax, dy = m.pts[2 * k + 1] - ay;
      const L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
      if (!best || d < best.d) best = {d, s: m.cum[k - 1] + t * Math.sqrt(L2)};
    }
    return best;
  }

  const ensure = () => plan || (ctx.ready() || data.layers["osm:streets"] ? (plan = makePlan()) : null);
  const illustrated = () => ctx.state && ctx.state.mode === "illustrated";

  // ---------- per tile furniture ----------

  let worstBuild = 0;
  function tile(t) {
    if (!illustrated() || !ensure()) return null;
    const t0 = performance.now();
    try {
      return tileGroup(t);
    } finally {
      worstBuild = Math.max(worstBuild, performance.now() - t0);
    }
  }
  // Runs of rail centreline points, 8 ft apart, within a tile (and a step beyond, so tiles join).
  function trackRuns(i, j) {
    const x0 = i * 1000 - 8, y0 = j * 1000 - 8, x1 = (i + 1) * 1000 + 8, y1 = (j + 1) * 1000 + 8, runs = [], q = {};
    plan.tracks.forEach((l, k) => {
      let run = null;
      for (let s = 0; s <= l.len + 7.9; s += 8) {
        along(l, Math.min(s, l.len), q);
        if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) {
          if (!run) {
            runs.push((run = []));
            run.bias = k * 0.04; // beds of neighbouring lines that overlap do not flicker
          }
          run.push([q.x, q.y]);
        } else run = null;
      }
    });
    return runs;
  }
  function lampsIn(i, j) {
    return plan.lamper.box(i * 1000, j * 1000, (i + 1) * 1000, (j + 1) * 1000).filter(standing);
  }
  // A lamp or utility pole whose post would stand inside a mapped structure (a building built out to the
  // back of a narrow sidewalk) is left out, and wires never run to it: otherwise the post is hidden in the
  // wall, the lamp arm comes out of the facade and the wires end in mid-air. Buildings build before street
  // life in each tile, so the records there are loaded; a lamp with no records near is kept.
  function standing(l) {
    if (l.inside === undefined) {
      const b = ctx.get("buildings"), recs = b && b.near ? b.near(l.x, l.y, 12) : [];
      if (!recs.length) return true;
      l.inside = [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([dx, dy]) => {
        const x = l.x + dx, y = l.y + dy;
        return recs.some(r => r.rings && r.bbox && x >= r.bbox[0] - 1 && x <= r.bbox[2] + 1 && y >= r.bbox[1] - 1 && y <= r.bbox[3] + 1 &&
          r.rings.some(poly => inRings(x * 10, y * 10, poly)));
      });
    }
    return !l.inside;
  }
  // A signal post that would stand inside a mapped structure (the City sidewalk runs under a building's
  // front at a corner) slides toward the junction until it is out on the sidewalk; its arm and head move
  // with it. With no such spot within 20 ft that head is left out, so no arm comes out of a wall.
  function signalClear(s) {
    // The walls the walker is kept out of (movement.mjs); the lamp check's records miss some buildings.
    const mv = ctx.get("movement");
    const free = (x, y) => [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].every(([dx, dy]) =>
      mv && mv.inside ? !mv.inside(x + dx, y + dy) : standing({x: x + dx, y: y + dy}));
    const keep = [];
    for (const a of s.approaches) {
      if (free(a.post[0], a.post[1])) {
        keep.push(a);
        continue;
      }
      const dx = s.x - a.post[0], dy = s.y - a.post[1], L = Math.hypot(dx, dy) || 1;
      for (let d = 1.5; d <= 20; d += 1.5) {
        const x = a.post[0] + (dx / L) * d, y = a.post[1] + (dy / L) * d;
        if (onRoad(plan.g, x, y, -1) || !free(x, y)) continue;
        keep.push({...a, post: [x, y], head: [a.head[0] + (dx / L) * d, a.head[1] + (dy / L) * d]});
        break;
      }
    }
    const out = {...s, approaches: keep};
    out.key = keep.map(a => a.post.map(v => v.toFixed(1)).join(",")).join(";");
    return out;
  }
  // The walls arrive a little after the street furniture of a tile: recheck each signal every 2 s for its
  // first 30 s, and redraw it if a post turns out to stand in a wall.
  const signalChecks = [];
  let signalCheckWait = 2;
  function recheckSignals(dt) {
    if ((signalCheckWait -= dt) > 0 || !signalChecks.length) return;
    signalCheckWait = 2;
    for (let i = signalChecks.length - 1; i >= 0; i--) {
      const c = signalChecks[i];
      if (++c.n > 15 || !c.tile.parent) {
        signalChecks.splice(i, 1);
        continue;
      }
      const s = signalClear(c.s0);
      if (s.key === c.key) continue;
      c.tile.remove(c.m.group);
      const sets = signalSets.get(c.tileKey) || [];
      const at = sets.indexOf(c.m);
      c.key = s.key;
      if (!s.approaches.length) {
        if (at >= 0) sets.splice(at, 1);
        continue;
      }
      c.m = signalMeshes(THREE, s, ground, ctx.phone());
      c.tile.add(c.m.group);
      if (at >= 0) sets[at] = c.m;
      else sets.push(c.m);
      signalSets.set(c.tileKey, sets);
    }
  }
  function tileGroup(t) {
    const group = new THREE.Group();
    group.name = "street furniture " + t.key;
    const phone = ctx.phone();
    const sets = [];
    for (const s0 of plan.signalsByTile.get(t.key) || []) {
      const s = signalClear(s0);
      const c = {s0, key: s.key, tile: group, tileKey: t.key, n: 0, m: {group: new THREE.Group(), set() {}}};
      signalChecks.push(c);
      if (!s.approaches.length) continue;
      c.m = signalMeshes(THREE, s, ground, phone);
      group.add(c.m.group);
      sets.push(c.m);
    }
    if (sets.length) signalSets.set(t.key, sets);
    const lampList = lampsIn(t.i, t.j);
    plan.counts.lamps += lampList.length;
    const lamps = lampMeshes(THREE, lampList, ground, phone, (x0, y0, x1, y1) => plan.lamper.box(x0, y0, x1, y1).filter(standing));
    if (lamps) group.add(lamps);
    const names = nameMeshes(THREE, plan.namesByTile.get(t.key) || [], ground);
    if (names) group.add(names);
    const stops = stopMeshes(THREE, plan.stopsByTile.get(t.key) || [], ground);
    if (stops) group.add(stops);
    const fittings = fittingMeshes(THREE, plan.fittingsByTile.get(t.key) || [], ground, phone);
    if (fittings) group.add(fittings);
    hider.register("tile " + t.key, fittings);
    const track = trackMeshes(THREE, trackRuns(t.i, t.j), ground, phone);
    if (track) group.add(track);
    return group.children.length ? group : null;
  }
  ctx.on("untile", key => {
    signalSets.delete(key);
    hider.drop("tile " + key);
    dropFronts(key);
  });
  // Fittings the walker stands in are hidden until the walker moves on.
  const hider = createHider(THREE);

  // ---------- kerbside furniture along shop and office frontage ----------
  // Built per tile once the buildings piece has that tile's records: the assessor use class says which
  // structures are shops or offices (fronts.mjs); the frontage they face gets the kerbside furniture.
  const fronts = new Map(); // tile key -> {tries, group, slots}
  function dropFronts(key) {
    const f = fronts.get(key);
    if (!f) return;
    hider.drop("front " + key);
    if (f.group) {
      near.remove(f.group);
      f.group.traverse(o => o.geometry && o.geometry.dispose());
    }
    if (plan) for (const s of f.slots || []) plan.taken.delete(s);
    fronts.delete(key);
  }
  function buildFronts(x, y) {
    const buildings = ctx.get("buildings");
    if (!buildings || !buildings.near) return;
    for (const t of tilesNear(x, y, ctx.phone() ? 700 : 1100)) {
      let f = fronts.get(t.key);
      if (f && (f.group || f.slots || f.tries > 12)) continue;
      if (!f) fronts.set(t.key, (f = {tries: 0}));
      const cx = (t.i + 0.5) * 1000, cy = (t.j + 0.5) * 1000;
      const recs = buildings.near(cx, cy, 0).filter(r => r.bbox && tileKey(...tileOf((r.bbox[0] + r.bbox[2]) / 2, (r.bbox[1] + r.bbox[3]) / 2)) === t.key);
      if (!recs.length) {
        f.tries++;
        continue;
      }
      const shopRecs = recs.filter(r => r.front && (r.front.cls === "shop" || r.front.cls === "office" || r.front.cls === "civic") && r.front.main !== false);
      const sides = frontage(plan.g, shopRecs.flatMap(r => r.rings.map(poly => poly[0].map(v => v / 10))));
      for (const [k, v] of sides) {
        if (!plan.shops.has(k)) plan.shops.set(k, {e: v.e, side: v.side, spans: []});
        plan.shops.get(k).spans.push(...v.spans);
      }
      f.slots = [];
      // Kerbside pieces keep clear of the lamps in and beside this tile too.
      const lampsNear = plan.lamper.box(t.i * 1000 - 40, t.j * 1000 - 40, (t.i + 1) * 1000 + 40, (t.j + 1) * 1000 + 40);
      const items = kerbsidePlan(plan.g, [...sides.values()], {avoid: [...plan.kerbAvoid, ...lampsNear.map(o => [o.x, o.y, 3.5])], drives: plan.drives, walks: plan.walks,
        clear: plan.clear, taken: plan.taken, added: f.slots});
      for (const it of items) {
        if (it.kind === "bench") it.detail = [Math.cos(it.axis) * 6, Math.sin(it.axis) * 6];
        else if (it.kind === "bin") it.detail = it.seed % 3 !== 0;
        else if (it.kind === "rack") it.detail = it.seed % 2 === 0;
      }
      plan.counts.kerbside += items.length;
      f.group = fittingMeshes(THREE, items, ground, ctx.phone(), LIFE_ILLUSTRATIONS.kerbside);
      if (f.group) {
        f.group.name = "kerbside furniture " + t.key;
        near.add(f.group);
        hider.register("front " + t.key, f.group);
      }
      return; // one tile a call, nearest first: no frame builds more than one
    }
  }

  // ---------- parked cars near the camera ----------

  // The vehicle models are built with panels seen from both sides (as viewer/vehicles.js draws them).
  let parkedMat = null;
  function parkedMaterial() {
    if (!parkedMat) parkedMat = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide});
    return parkedMat;
  }
  const carShapes = [];
  function carShape(k) {
    if (!carShapes[k]) {
      const kind = k % 7 === 6 ? "truck" : "car";
      const a = createActor(kind, 4000 + k);
      carShapes[k] = {geometry: a.children[0].geometry, kind};
    }
    return carShapes[k];
  }

  // A parked set: {truck, cap, meshes, set(i, matrix, paint), count(n)}. With the detailed models, one set per
  // model type plus one box truck; otherwise one per simple vehicles.js variant.
  function simpleSet(k, cap) {
    const mesh = new THREE.InstancedMesh(carShape(k).geometry, parkedMaterial(), cap);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    return {truck: carShape(k).kind === "truck", cap, meshes: [mesh], set: (i, matrix) => mesh.setMatrixAt(i, matrix),
      count(n) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }};
  }
  function buildParked(x, y) {
    const r = ctx.phone() ? 330 : 560, variants = ctx.phone() ? 6 : 12;
    if (!parkedMeshes) {
      parkedMeshes = Array.from({length: variants}, (_, k) => simpleSet(k, 160));
      if (fineOn()) parkedMeshes.push(...fleet.parked(DETAIL.parked[ctx.phone() ? 1 : 0]).map(s => ({...s, truck: false, fine: true, cap: DETAIL.parked[ctx.phone() ? 1 : 0]})));
      for (const s of parkedMeshes) for (const mesh of s.meshes) {
        mesh.name ||= "parked cars";
        mesh.userData.illustration = LIFE_ILLUSTRATIONS.vehicles;
        near.add(mesh);
      }
    }
    const trucks = parkedMeshes.filter(s => s.truck), autos = parkedMeshes.filter(s => !s.truck && !s.fine), fine = parkedMeshes.filter(s => s.fine);
    const reach = DETAIL.ft[ctx.phone() ? 1 : 0];
    const counts = parkedMeshes.map(() => 0);
    parkedClose.length = 0;
    parkedDrawn.length = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let i = Math.floor((x - r) / 200); i <= Math.floor((x + r) / 200); i++)
      for (let j = Math.floor((y - r) / 200); j <= Math.floor((y + r) / 200); j++)
        for (const c of plan.parkedCells.get(i + "," + j) || []) {
          const d = Math.hypot(c.x - x, c.y - y);
          // Never park on the walker.
          if (d > r || bodyGap(c, x, y) < BODY_CLEAR) continue;
          // Only a hit is kept: a miss may mean the records there are not loaded yet.
          if (!c.blocked && blockedByStructure(c)) c.blocked = true;
          if (c.blocked) continue;
          // The set is rebuilt every 2 s: never fill a stall round a rider or car that is in it now
          // (a cyclist waiting at a light in the kerb lane would end up inside the parked body).
          if (occupied(c)) continue;
          // One in seven is a box truck. A box truck is longer than a car: both its ends must be on the
          // carriageway, off the sidewalk.
          let set = c.seed % 7 === 6 && trucks.length ? trucks[0] : autos[c.seed % autos.length];
          if (set.truck) {
            if (c.truck === undefined) {
              const ends = [-13, 13].map(d => [c.x + Math.sin(c.h) * d, c.y + Math.cos(c.h) * d]);
              c.truck = ends.every(([ex, ey]) => onRoad(plan.g, ex, ey, 0) && !(plan.walks && plan.walks.hit(ex, ey, 0)));
            }
            if (!c.truck) set = autos[c.seed % autos.length];
          }
          // Near the walker a car is one of the detailed models, while there is room in its set.
          if (!set.truck && fine.length && d < reach) {
            const f = fine[pick(c.seed).type];
            if (counts[parkedMeshes.indexOf(f)] < f.cap) set = f;
          }
          const k = parkedMeshes.indexOf(set);
          if (counts[k] >= set.cap) continue;
          if (d < 90) parkedClose.push(c);
          parkedDrawn.push({x: c.x, y: c.y, h: c.h, half: set.truck ? 13 : 8, angled: !!c.angled});
          onSlope(q, c.x, c.y, c.h);
          const lift = set.fine ? fleet.liftFt : 0; // fine sets exist only while fineOn()
          set.set(counts[k]++, m.compose(p.set(c.x, ground(c.x, c.y) + ROAD_Z + lift, -c.y), q, one), pick(c.seed).paint);
        }
    parkedMeshes.forEach((set, k) => set.count(counts[k]));
    parkedAt = [x, y];
    parkedTime = clock;
  }
  let parkedTime = 0;
  // Is a moving vehicle in a stall, or about to reach it? (Sized for a box truck, the longest parked body.)
  function occupied(q) {
    for (const v of cars) {
      if (!v.at || Math.abs(v.at.x - q.x) > 40 || Math.abs(v.at.y - q.y) > 40) continue;
      const h = v.shown ?? 0, s = Math.sin(h), k = Math.cos(h), w = v.bike ? 1.2 : v.len > 20 ? 4.2 : 3.6;
      // Its body and the road it covers in the next 2 s: a stall that fills just ahead of a rider is
      // too close for it to stop or swing out.
      const ahead = v.len / 2 + 4 + v.v * 2;
      for (let d = -v.len / 2; d <= ahead + 0.01; d += 3)
        if (bodyGap(q, v.at.x + s * d, v.at.y + k * d, [13.5, 3.6]) < w) return true;
    }
    return false;
  }
  // Parked cars within 90 ft of where the set was built: when the walker comes within BODY_CLEAR ft of
  // one's body, the set is rebuilt without it (a car seen from inside breaks up on screen). Walking past
  // on the sidewalk, or along the street beside it, keeps it in view.
  const parkedClose = [];
  // Every parked car drawn now, for traffic to steer round: [{x, y, h, half}] (half: half its length).
  const parkedDrawn = [];
  const parkedTooClose = (x, y) => parkedClose.some(c => bodyGap(c, x, y) < BODY_CLEAR);
  // The parked cars drawn within r ft of (x, y), for movement.mjs to walk round: [{x, y, h}].
  const parkedAround = (x, y, r = 30) => parkedClose.filter(c => Math.hypot(c.x - x, c.y - y) < r);

  // A parked car whose body would stand inside a mapped structure is left out. Undefined until the
  // buildings piece has the records there.
  function blockedByStructure(c) {
    const b = ctx.get("buildings");
    if (!b || !b.near) return undefined;
    const recs = b.near(c.x, c.y, 30);
    if (!recs.length) return undefined;
    const sx = Math.sin(c.h), sy = Math.cos(c.h);
    for (const [a, w] of [[0, 0], [7.5, 0], [-7.5, 0], [6.5, 3], [6.5, -3], [-6.5, 3], [-6.5, -3]]) {
      const x = c.x + sx * a + sy * w, y = c.y + sy * a - sx * w;
      for (const r of recs) {
        if (!r.rings || !r.bbox || x < r.bbox[0] - 1 || x > r.bbox[2] + 1 || y < r.bbox[1] - 1 || y > r.bbox[3] + 1) continue;
        if (r.rings.some(poly => inRings(x * 10, y * 10, poly))) return true;
      }
    }
    return false;
  }

  // ---------- moving actors ----------

  function blobShadows() {
    if (blobs) return blobs;
    const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
    let map = null;
    if (canvas) {
      canvas.width = canvas.height = 64;
      const c = canvas.getContext("2d"), grad = c.createRadialGradient(32, 32, 4, 32, 32, 32);
      grad.addColorStop(0, "rgba(0,0,0,0.55)");
      grad.addColorStop(0.6, "rgba(0,0,0,0.32)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = grad;
      c.fillRect(0, 0, 64, 64);
      map = new THREE.CanvasTexture(canvas);
    }
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    // [integration r2] room for the people's foot shade too (Cambridge's avenue-life keeps soft contact
    // under feet when phones drop cast shadows; the light piece found people without any).
    blobs = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({map, transparent: true, depthWrite: false, color: 0xffffff}), 160);
    blobs.name = "contact shadows";
    blobs.frustumCulled = false;
    blobs.renderOrder = 1;
    blobs.userData.illustration = LIFE_ILLUSTRATIONS.vehicles;
    blobs.raycast = () => {};
    blobs.count = 0;
    near.add(blobs);
    return blobs;
  }

  // A spawn point on an accepted edge within r of (x, y). At the first fill most go where the camera
  // looks, so the street in view is busy; later arrivals come in out of sight (behind, or far ahead).
  // `pick(e)` may return a span [s0, s1] the point must lie in, or null to refuse the edge.
  function spawnEdge(x, y, r, min, accept, first = true, pick = null) {
    const list = [];
    plan.g.index.near(x, y, r, e => accept(e) && list.push(e));
    const f = ctx.camera.getWorldDirection(new THREE.Vector3()), fl = Math.hypot(f.x, f.z) || 1;
    for (let tries = 0; tries < 28 && list.length; tries++) {
      const e = list[Math.floor(Math.random() * list.length)];
      const span = pick ? pick(e) : [0, e.len];
      if (!span) continue;
      const s = span[0] + Math.random() * (span[1] - span[0]), p = along(e, s);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > r || d < min) continue;
      const look = ((p.x - x) * f.x - (p.y - y) * f.z) / fl / (d || 1);
      if (first ? tries < 18 && look < 0.6 : tries < 20 && look > 0.35 && d < r * 0.7) continue;
      return {e, s};
    }
    return null;
  }

  function nextEdge(e, n, accept, from) {
    const node = plan.g.nodes[n];
    const options = node.edges.map(id => plan.g.edges[id]).filter(o => o !== e && accept(o, n));
    if (!options.length) return null;
    // Prefer going straight on and staying on a street of the same name.
    let best = null, bestScore = -Infinity;
    for (const o of options) {
      const p = along(o, o.a === n ? Math.min(30, o.len) : Math.max(0, o.len - 30));
      const dx = p.x - node.x, dy = p.y - node.y, dl = Math.hypot(dx, dy) || 1;
      const straight = (dx * from[0] + dy * from[1]) / dl;
      const score = straight * 1.2 + (o.name && o.name === e.name ? 0.8 : 0) + o.rank * 0.15 + Math.random() * 1.6;
      if (score > bestScore) {
        bestScore = score;
        best = o;
      }
    }
    return best;
  }

  const drivable = (o, n) => o.rank >= 1 && (o.oneway === 0 || (o.oneway === 1 ? o.a === n : o.b === n));
  const walkable = o => o.rank >= 0 && o.rank <= 4;
  // Whether the sidewalk line on one side of an edge is a sidewalk: clear of every carriageway and, with
  // the City layers, on a City sidewalk outline.
  // Returns the distance beyond the kerb (feet) of the line that best follows the City sidewalk there,
  // or 0 when that side has none. Without the City layers, 3.6 ft where it is off every carriageway.
  function sidewalkOn(e, side) {
    const key = e.id * 2 + (side > 0 ? 1 : 0);
    if (plan.sidewalk.has(key)) return plan.sidewalk.get(key);
    let best = 0, bestGood = 2;
    const p = {};
    // OpenStreetMap widths run wide, so on many streets the City's sidewalk lies inside the nominal
    // carriageway: there the City outline alone decides (negative: inside the nominal kerb).
    // A sidewalk set back behind a wide grass strip (beside a park, along a parkway) lies further out.
    const tries = plan.walks ? [3.6, 2.6, 5, 6.5, 8.5, -2, -4.5, -7, -9.5, -12, 11, 14, 17.5, 21, 25] : [3.6];
    for (const extra of tries) {
      if (e.width / 2 + extra < 9) continue;
      let good = 0;
      for (let k = 1; k <= 5; k++) {
        along(e, (e.len * k) / 6, p);
        const off = side * (e.width / 2 + extra), x = p.x + p.dy * off, y = p.y - p.dx * off;
        const walk = !plan.walks || plan.walks.hit(x, y, 0.8);
        if (walk && (extra < 0 || !onRoad(plan.g, x, y, -0.8))) good++;
      }
      if (good > bestGood) {
        bestGood = good;
        best = extra;
      }
      if (good === 5) break;
    }
    plan.sidewalk.set(key, best);
    return best;
  }
  // The sidewalk line along one 15 ft stretch of an edge, in feet beyond the nominal kerb, or null where
  // the City maps none there. sidewalkOn picks one line for the whole street; a City sidewalk that swings
  // back behind a grass strip partway along the block (beside a park) needs the line stretch by stretch,
  // or people carry on along the kerb, on the grass. Nearest the kerb first. Cached per stretch.
  const STRETCH = 15, HERE = [3.6, 2.6, 5, 1.5, 6.5, 8.5, -2, -4.5, -7, -9.5, -12, 11, 14, 17.5, 21, 25, 30];
  function sidewalkHere(e, side, param) {
    if (!plan.walks) return null;
    const k = Math.floor(param / STRETCH);
    const key = e.id * 2 + (side > 0 ? 1 : 0) + "|" + k;
    if (plan.sidewalk.has(key)) return plan.sidewalk.get(key);
    const p = {}, mid = Math.min(e.len, (k + 0.5) * STRETCH);
    let found = null;
    for (const extra of HERE) {
      if (e.width / 2 + extra < 9) continue;
      let good = 0;
      for (const d of [-5, 0, 5]) {
        along(e, Math.max(0, Math.min(e.len, mid + d)), p);
        const off = side * (e.width / 2 + extra), x = p.x + p.dy * off, y = p.y - p.dx * off;
        if (plan.walks.hit(x, y, 0.6) && (extra < 0 || !onRoad(plan.g, x, y, -0.8))) good++;
      }
      if (good >= 2) {
        found = extra;
        break;
      }
    }
    plan.sidewalk.set(key, found);
    return found;
  }
  // Where a person should walk across the sidewalk now: the lane of the stretch they are on.
  function laneHere(a) {
    const e = a.e, param = a.dir > 0 ? a.s : e.len - a.s;
    const extra = sidewalkHere(e, a.side * a.dir, param);
    return extra === null ? null : a.side * Math.max(8, e.width / 2 + extra + a.j);
  }
  // How far into an edge a person keeps from a junction end: past the kerb of the widest cross street.
  function cornerTrim(e, n) {
    const node = plan.g.nodes[n];
    if (node.edges.length < 3) return 0;
    let w = 0;
    for (const id of node.edges) if (id !== e.id) w = Math.max(w, plan.g.edges[id].width);
    return Math.min(e.len * 0.35, w / 2 + 2);
  }

  // The City curb on each side of a stretch of street (feet from the centreline, to the right and to the left
  // of the direction of travel), worked out once per 15 ft stretch: the first sidewalk point out from the
  // centreline. Where the City maps no sidewalk, the street's illustrated half width.
  const kerbs = new Map();
  function kerbsHere(e, param, dir, p) {
    const k = Math.floor(param / 15), key = e.id * 2 + (dir > 0 ? 1 : 0) + "|" + k;
    let v = kerbs.get(key);
    if (v) return v;
    if (kerbs.size > 4000) kerbs.clear();
    const tx = p.dx * dir, ty = p.dy * dir;
    const side = sign => {
      if (!plan.walks) return e.width / 2;
      for (let off = Math.max(5, e.width * 0.22); off <= e.width / 2 + 2; off += 1)
        if (plan.walks.hit(p.x + ty * sign * off, p.y - tx * sign * off, 0)) return off;
      return e.width / 2;
    };
    v = [side(1), side(-1)];
    kerbs.set(key, v);
    return v;
  }
  // A car or rider keeps its body this far inside the curb (half a car's width and a little).
  const KERB_KEEP = {car: 4.4, truck: 4.8, bike: 1.8};

  // An agent travels edge e in direction dir (1: a to b), at distance s from its entry end.
  function place(a, out) {
    const e = a.e, param = a.dir > 0 ? a.s : e.len - a.s;
    const p = along(e, param, a.tmp || (a.tmp = {}));
    let tx = p.dx * a.dir, ty = p.dy * a.dir;
    let off = a.off + (a.dodge || 0);
    // Medford 179100f4: people round a bend using the nearby chord instead
    // of jumping sideways when the road centerline changes direction.
    if (a.trim && Math.abs(off) > 4) {
      const chord = walkChord(e, param, off, a.dir, a.tmp0 || (a.tmp0 = {}));
      if (chord) {
        tx = chord.dx;
        ty = chord.dy;
      }
    }
    const keep = KERB_KEEP[a.kind];
    if (keep && !a.blend) {
      const [right, left] = kerbsHere(e, param, a.dir, p);
      off = Math.max(-(left - keep), Math.min(right - keep, off));
    }
    out.x = p.x + ty * off;
    out.y = p.y - tx * off;
    out.heading = Math.atan2(tx, ty);
    return out;
  }

  // A person (a.trim) turns or crosses at the corner, short of the junction centre, and then walks across
  // to the next sidewalk (a.blend shrinks at walking pace); a car follows the centreline through.
  function advance(a, step, accept) {
    a.s += step;
    for (let guard = 0; guard < 4; guard++) {
      const n = a.dir > 0 ? a.e.b : a.e.a;
      const end = a.e.len - (a.trim ? cornerTrim(a.e, n) : 0);
      if (a.s <= end) break;
      const before = place(a, {});
      if (a.blend) {
        before.x += a.blend[0];
        before.y += a.blend[1];
      }
      const from = [Math.sin(before.heading), Math.cos(before.heading)];
      const next = nextEdge(a.e, n, accept, from);
      a.s -= end;
      if (next) {
        a.e = next;
        a.dir = next.a === n ? 1 : -1;
        if (a.trim) a.s += cornerTrim(next, n);
      } else {
        a.dir = -a.dir; // a dead end: turn back, a person on the same sidewalk
        if (a.side) a.side = -a.side;
        if (a.trim) a.s += a.e.len - end;
      }
      if (a.lane) a.off = a.lane(a.e);
      const after = place(a, {});
      a.blend = [before.x - after.x, before.y - after.y];
    }
  }

  function laneFor(e) {
    if (e.oneway) return Math.min(4, e.width / 6);
    return Math.max(2.8, Math.min(6.5, e.width / 4 - (e.width >= 22 && e.width < 30 ? 0.8 : 0)));
  }

  // A rider keeps to the right edge of the street.
  const bikeLane = e => Math.max(2, e.width / 2 - 2.8) * (e.oneway ? 0.9 : 1);

  // `foreground`: a car for the street in view, out of sight now (behind the walker or well up the street) and
  // headed toward the walker, so traffic keeps passing through the foreground.
  let carUid = 0;
  function addCar(x, y, min, bike = false, foreground = false) {
    const r = foreground ? NEAR_TRAFFIC.spawn : ctx.phone() ? 440 : 620;
    let at = null, dir = Math.random() < 0.5 ? 1 : -1;
    for (let tries = 0; tries < (foreground ? 8 : 1) && !at; tries++) {
      at = spawnEdge(x, y, r, min, e => e.rank >= (foreground ? 2 : 1) && e.len > 30 && (!bike || e.rank <= 4), min < 100);
      if (!at) break;
      // Never on top of a car or bus already there.
      {
        const p = along(at.e, at.s);
        // (A car added this frame has no drawn place yet: where it stands on its street.)
        if (cars.some(c => { const q = c.at || place(c, {}); return Math.hypot(q.x - p.x, q.y - p.y) < 30; }) || buses.some(b => b.at && Math.hypot(b.at[0] - p.x, b.at[1] - p.y) < 40)) {
          at = null;
          continue;
        }
      }
      if (!foreground) break;
      // The way along the edge that closes on the walker, not on top of a car already there.
      const p0 = along(at.e, Math.max(0, at.s - 10)), p1 = along(at.e, Math.min(at.e.len, at.s + 10)), p = along(at.e, at.s);
      dir = Math.hypot(p1.x - x, p1.y - y) < Math.hypot(p0.x - x, p0.y - y) ? 1 : -1;
      if ((at.e.oneway && at.e.oneway !== dir) || cars.some(c => c.at && Math.hypot(c.at.x - p.x, c.at.y - p.y) < 30)
        || busesAt.some(b => Math.hypot(b[0] - p.x, b[1] - p.y) < 45)) at = null;
    }
    if (foreground) fgTries++;
    // No car appears on top of a bus, or on top of (or right behind) a car or rider already there.
    if (at) {
      const p = along(at.e, at.s);
      if (busesAt.some(b => Math.hypot(b[0] - p.x, b[1] - p.y) < 45) ||
        cars.some(c => c.at && Math.hypot(c.at.x - p.x, c.at.y - p.y) < 30)) at = null;
    }
    if (!at) return;
    if (foreground) fgMade++;
    const e = at.e;
    if (e.oneway) dir = e.oneway;
    const id = Math.floor(Math.random() * 1e6);
    const kind = bike ? "bike" : Math.random() < 0.08 ? "truck" : "car";
    // A cyclist is a rigged street person on a bicycle (viewer/street-people.mjs).
    const npc = bike ? createNPC("bike", id) : null;
    const actor = dress(npc ? npc.object : createActor(kind, id), kind);
    const vmax = bike ? 14 + Math.random() * 5 : (e.rank >= 3 ? 34 : e.rank >= 2 ? 30 : 24) * (0.85 + Math.random() * 0.3);
    const lane = bike ? bikeLane : laneFor;
    cars.push({actor, npc, e, dir, s: dir > 0 ? at.s : e.len - at.s, off: lane(e), lane, v: vmax * 0.7, vmax, kind, blend: null,
      uid: ++carUid,
      len: kind === "truck" ? 25 : bike ? 6 : 15.5, bike, id, model: null, travelled: 0});
  }
  function dress(actor, kind) {
    if (kind !== "bike") actor.add(vehicleLights(THREE, kind === "truck" ? 25 : 15.5, kind === "truck" ? 8 : 6.4, kind === "truck" ? 3 : 2.4));
    actor.traverse(o => {
      o.castShadow = false;
      o.userData.illustration = LIFE_ILLUSTRATIONS.vehicles;
      o.raycast = () => {};
    });
    near.add(actor);
    return actor;
  }
  // A car near the walker swaps its simple body for a detailed model, and back when it drives off.
  let detailed = 0;
  function detail(c, d) {
    if (c.kind !== "car" || !fineOn()) return;
    const reach = DETAIL.ft[ctx.phone() ? 1 : 0];
    if (!c.model && d < reach && detailed < DETAIL.moving[ctx.phone() ? 1 : 0]) {
      c.model = fleet.moving(c.id);
      dress(c.model.object, "car");
      detailed++;
    } else if (c.model && d > reach + 40) unDetail(c);
  }
  function unDetail(c) {
    if (!c.model) return;
    near.remove(c.model.object);
    c.model.object.traverse(o => o.geometry && !o.userData.keep && o.geometry.dispose());
    c.model = null;
    detailed--;
  }

  // Most people are where the shops are: a share of arrivals goes to the frontage the buildings piece
  // marked (plan.shops), on the shop side; the rest on any sidewalk.
  function addPerson(x, y, min, first, reach = 0) {
    let dir = Math.random() < 0.5 ? 1 : -1, side = Math.random() < 0.5 ? 1 : -1;
    const r = reach || (ctx.phone() ? 280 : 380);
    const trimmed = e => {
      const t0 = cornerTrim(e, e.a) + 2, t1 = e.len - cornerTrim(e, e.b) - 2;
      return t1 > t0 ? [t0, t1] : null;
    };
    let at = null;
    if (plan.shops.size && Math.random() < 0.7) {
      at = spawnEdge(x, y, r, min, e => walkable(e) && e.len > 20 && (plan.shops.has(e.id * 2) || plan.shops.has(e.id * 2 + 1)), first, e => {
        const k = plan.shops.has(e.id * 2 + 1) && (Math.random() < 0.5 || !plan.shops.has(e.id * 2)) ? e.id * 2 + 1 : e.id * 2;
        const phys = k % 2 ? 1 : -1;
        if (!sidewalkOn(e, phys)) return null;
        side = phys * dir;
        const sp = plan.shops.get(k).spans[Math.floor(Math.random() * plan.shops.get(k).spans.length)], t = trimmed(e);
        const a0 = Math.max(sp[0], t ? t[0] : 0), a1 = Math.min(sp[1], t ? t[1] : e.len);
        return a1 > a0 ? [a0, a1] : null;
      });
    }
    if (!at) {
      dir = Math.random() < 0.5 ? 1 : -1;
      side = Math.random() < 0.5 ? 1 : -1;
      at = spawnEdge(x, y, r, min, e => walkable(e) && e.len > 20 && sidewalkOn(e, side * dir), first, trimmed);
    }
    if (!at) return;
    const e = at.e;
    if (!sidewalkRoom(people, e, side * dir)) return;
    // About one in ten is out for a jog and one in fifty uses a wheelchair; ages are drawn in
    // viewer/street-people.mjs, and each keeps a pace that suits them (slower for older people).
    const roll = Math.random(), kind = roll < 0.1 ? "run" : roll < 0.12 ? "wheelchair" : "walk";
    const a = {e, dir, side, s: dir > 0 ? at.s : e.len - at.s, v: kind === "run" ? 9 : 4, phase: Math.random(), blend: null, trim: true, kind};
    // Each person keeps a line of their own across the sidewalk, so a block does not walk in single file.
    a.j = (Math.random() - 0.5) * 2.6;
    a.lane = o => a.side * Math.max(8, o.width / 2 + (sidewalkOn(o, a.side * a.dir) || 3.6) + a.j);
    a.accept = (o, n) => walkable(o) && sidewalkOn(o, a.side * (o.a === n ? 1 : -1)) !== 0;
    a.off = laneHere(a) ?? a.lane(e);
    const p = place(a, {});
    // Not on top of someone else: people spread along the block rather than in a clump.
    for (const o of people) if (o.at && Math.hypot(o.at.x - p.x, o.at.y - p.y) < 16) return;
    if (onRoad(plan.g, p.x, p.y, 0.5) && !(plan.walks && plan.walks.hit(p.x, p.y, 0.5))) return;
    const movement = ctx.get("movement");
    if (movement && movement.inside && movement.inside(p.x, p.y)) return;
    a.npc = createNPC(a.kind, Math.floor(Math.random() * 1e6));
    a.v = npcSpeed(a.npc);
    a.actor = a.npc.object;
    a.actor.traverse(o => {
      o.castShadow = !ctx.phone();
      o.userData.illustration = LIFE_ILLUSTRATIONS.people;
      o.raycast = () => {};
    });
    near.add(a.actor);
    people.push(a);
  }

  function drop(list, i) {
    const a = list[i];
    if (a.model) unDetail(a);
    if (a.npc) a.npc.dispose();
    else if (a.actor) {
      near.remove(a.actor);
      a.actor.traverse(o => o.geometry && !o.userData.keep && o.geometry.dispose());
    }
    if (a.meshes) for (const m of a.meshes) near.remove(m);
    list.splice(i, 1);
  }

  function signalStop(car, ahead) {
    // Distance to the stop line of a red or yellow signal at the end of this edge, or Infinity.
    const n = car.dir > 0 ? car.e.b : car.e.a, s = plan.signalOf.get(n);
    if (!s) return Infinity;
    const node = plan.g.nodes[n];
    const p = place(car, {});
    const dx = p.x - s.x, dy = p.y - s.y, dl = Math.hypot(dx, dy) || 1;
    let best = null, dot = -2;
    for (const ap of s.approaches) {
      const d = (dx * ap.d[0] + dy * ap.d[1]) / dl;
      if (d > dot) {
        dot = d;
        best = ap;
      }
    }
    if (!best) return Infinity;
    const phase = signalPhase(best.group, clock, (s.x * 7.3 + s.y * 3.1) % 56);
    const toNode = car.e.len - car.s;
    const line = toNode - Math.max(2, best.stop - Math.hypot(node.x - s.x, node.y - s.y)) - car.len / 2;
    if (phase === "green" || line < -1) return Infinity;
    if (phase === "yellow" && line < car.v * 1.1) return Infinity; // too close to stop: go through
    return line < ahead ? line : Infinity;
  }

  // A car (pose a, length la) about to run into another (pose b, length lb) that is not simply ahead in
  // its lane: one crossing a junction or turning in across its front. Returns the clear distance ahead,
  // or Infinity when b is not in a's way. A car coming the other way keeps to its own lane and is not.
  // Headings more than ~155° apart are oncoming, each in its own lane; anything less can cross.
  const ONCOMING = -0.9;
  function carConflict(a, la, b, lb, va = 0) {
    const hx = Math.sin(a.heading), hy = Math.cos(a.heading), dx = b.x - a.x, dy = b.y - a.y;
    const fwd = dx * hx + dy * hy, side = Math.abs(dx * hy - dy * hx);
    const c = Math.cos(b.heading - a.heading);
    if (c < ONCOMING || fwd <= 0) return Infinity;
    // The other body's reach across and along this car's path.
    const s = Math.abs(Math.sin(b.heading - a.heading)), across = 3.2 * Math.abs(c) + (lb / 2) * s, depth = (lb / 2) * Math.abs(c) + 3.2 * s;
    // Looking far enough ahead to stop from this speed at a comfortable 15 ft/s².
    if (side > 3.2 + across + 1.5 || fwd > la / 2 + depth + 12 + (va * va) / 30) return Infinity;
    return fwd - la / 2 - depth - 2;
  }

  // When, within two seconds, two cars held to their headings and speeds first come close enough to
  // touch: their centres nearer than their half-lengths' mean plus a car's width. Infinity if not.
  function carsMeet(a, va, la, b, vb, lb) {
    const ax = Math.sin(a.heading) * va, ay = Math.cos(a.heading) * va, bx = Math.sin(b.heading) * vb, by = Math.cos(b.heading) * vb;
    const near = (la + lb) / 4 + 6.4;
    for (let t = 0; t <= 2; t += 0.2)
      if (Math.hypot(b.x + bx * t - a.x - ax * t, b.y + by * t - a.y - ay * t) < near) return t;
    return Infinity;
  }

  // How far car a (pose pa) may go before car b (pose pb) is in its way: b ahead of it, in its path now
  // (carConflict) or where the two will meet (carsMeet). Infinity when b is not in a's way.
  function carWay(pa, a, pb, b) {
    const hx = Math.sin(pa.heading), hy = Math.cos(pa.heading);
    if ((pb.x - pa.x) * hx + (pb.y - pa.y) * hy <= 0) return Infinity;
    const t = carsMeet(pa, a.v, a.len, pb, b.v, b.len);
    return Math.min(carConflict(pa, a.len, pb, b.len, a.v), t < Infinity ? a.v * t - 3 : Infinity);
  }

  // Whether a car of length len centred at (x, y) overlaps a bus body [x, y, heading].
  function overlapsBus(b, x, y, len) {
    const dx = x - b[0], dy = y - b[1], hx = Math.sin(b[2]), hy = Math.cos(b[2]);
    return Math.abs(dx * hx + dy * hy) < 20 + len / 2 && Math.abs(dx * hy - dy * hx) < 4.25 + 3.4;
  }

  const BUS_LEN = 40, busesAt = [];
  function driveCars(dt) {
    const cam = ctx.camera.position, x = cam.x, y = -cam.z;
    // Where each car is drawn: on its lane, plus what is left of the swing through the last junction.
    const pos = cars.map(c => {
      const q = place(c, {});
      if (c.blend) {
        q.x += c.blend[0];
        q.y += c.blend[1];
      }
      return q;
    });
    busesAt.length = 0;
    for (const b of buses) if (b.at) busesAt.push(b.at);
    if (liveOn) for (const o of liveNow.values()) if (o.kind === "bus" && o.at) busesAt.push(o.at);
    // The live buses drawn, which cannot wait for a car (overlapsBus).
    const liveBoxes = [];
    if (liveOn) for (const o of liveNow.values()) if (o.kind === "bus" && o.at) liveBoxes.push(o.at);
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      let waitFor = 0;
      // Follow the car ahead on the same street and side, and give way to one crossing or turning into
      // the path just ahead (carConflict; of two that block each other, the later one waits).
      let gap = Infinity;
      for (let j = 0; j < cars.length; j++) {
        if (i === j) continue;
        const o = cars[j];
        const dx = pos[j].x - pos[i].x, dy = pos[j].y - pos[i].y;
        const fwd = dx * Math.sin(pos[i].heading) + dy * Math.cos(pos[i].heading);
        const side = Math.abs(dx * Math.cos(pos[i].heading) - dy * Math.sin(pos[i].heading));
        // Cars pass riders who keep to the edge.
        // On a bend the car ahead is off to one side of this car's heading: allow for that further out.
        const width = o.bike !== c.bike ? 2.6 : Math.max(5.8, 4.5 + Math.min(90, Math.max(0, fwd)) * 0.15);
        if (fwd > 0 && side < width && Math.cos(pos[j].heading - pos[i].heading) > 0.5) gap = Math.min(gap, fwd - (c.len + o.len) / 2);
        // A car and a rider going the same way along a street pass each other; crossing, turning across or
        // merging at a junction (on different streets), they give way to each other as two cars do.
        else if (Math.cos(pos[j].heading - pos[i].heading) > ONCOMING
          && (o.bike === c.bike || o.e !== c.e || Math.cos(pos[j].heading - pos[i].heading) < 0.5)) {
          // Crossing or turning in: is the other in the way ahead, or will the two meet in the next two
          // seconds, each held to its course? Of two in each other's way the later one waits; a car
          // standing in the way is always waited for, except that of two left blocking each other for
          // over 4 s the earlier one goes on.
          const g = carWay(pos[i], c, pos[j], o);
          if (g < Infinity) {
            const mutual = carWay(pos[j], o, pos[i], c) < Infinity;
            const standing = o.v < 0.5 && g < 6;
            const stuck = mutual && o.waitFor === c.uid && (c.stall || 0) > 4 && (o.stall || 0) > 4 && c.uid < o.uid;
            if (!stuck && (!mutual || c.uid > o.uid || standing)) {
              if (g < gap) waitFor = o.uid;
              gap = Math.min(gap, g);
            }
          }
        }
        // On the same stretch of street, measure along it.
        if (o.e === c.e && o.dir === c.dir && o.bike === c.bike && o.s > c.s) gap = Math.min(gap, o.s - c.s - (c.len + o.len) / 2);
      }
      c.waitFor = waitFor;
      c.stall = waitFor && c.v < 0.5 ? (c.stall || 0) + dt : 0;
      // Buses ahead on the same side, the illustrated ones and the live MBTA ones: a car queues behind
      // the bus (40 ft long) as it would behind a car.
      for (const at of busesAt) {
        const dx = at[0] - pos[i].x, dy = at[1] - pos[i].y;
        const fwd = dx * Math.sin(pos[i].heading) + dy * Math.cos(pos[i].heading);
        const side = Math.abs(dx * Math.cos(pos[i].heading) - dy * Math.sin(pos[i].heading));
        if (fwd > 0 && side < (c.bike ? 6.5 : 7) && Math.cos(at[2] - pos[i].heading) > 0.5) gap = Math.min(gap, fwd - (c.len + BUS_LEN) / 2 - 4);
      }
      // The walker is an obstacle too. A driver eases over to pass the walker at a distance where the
      // street is wide enough, and otherwise stops well short, so no car pulls up into the walker's view.
      {
        const dx = x - pos[i].x, dy = y - pos[i].y;
        const fwd = dx * Math.sin(pos[i].heading) + dy * Math.cos(pos[i].heading);
        const lat = dx * Math.cos(pos[i].heading) - dy * Math.sin(pos[i].heading); // walker right of the car: > 0
        let want = 0;
        if (fwd > -c.len && fwd < 140 && !c.bike) {
          const base = lat + (c.dodge || 0), room = Math.max(0, c.e.width / 2 - 4);
          // Keep 9 ft between the car's middle and the walker, on whichever side has the room.
          if (Math.abs(base) < 9) {
            // Shifts that leave the walker 9 ft to the car's right or to its left; a driver eases over a
            // few feet at most, within the street.
            const can = d => Math.abs(d) <= 5.5 && Math.abs(c.off + d) <= room;
            want = [base - 9, base + 9].filter(can).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
            if (want === undefined) {
              want = 0;
              if (fwd > 0) gap = Math.min(gap, fwd - c.len / 2 - 34);
            }
          }
        }
        // Someone crossing in front: stop short of them.
        for (const b of people) {
          if (!b.inRoad || !b.at) continue;
          const bx = b.at.x - pos[i].x, by = b.at.y - pos[i].y;
          if (Math.abs(bx) > 90 || Math.abs(by) > 90) continue;
          const bf = bx * Math.sin(pos[i].heading) + by * Math.cos(pos[i].heading);
          const bl = Math.abs(bx * Math.cos(pos[i].heading) - by * Math.sin(pos[i].heading));
          // Only someone ahead of the front bumper: a person beside the car waits for it to pass.
          if (bf > c.len / 2 && bf < 90 && bl < (c.bike ? 1.2 : 3.6) + 3) gap = Math.min(gap, bf - c.len / 2 - 5);
        }
        // A parked car ahead in the vehicle's path: ease out round it, or stop behind it if the street
        // has no room. A rider keeps 1.5 ft from its side, a car 2 ft.
        const halfW = c.bike ? 1.2 : c.len > 20 ? 4.2 : 3.6;
        let edge = null;
        for (const q of parkedDrawn) {
          const qx = q.x - pos[i].x, qy = q.y - pos[i].y;
          if (qx * qx + qy * qy > 90 * 90) continue;
          const qf = qx * Math.sin(pos[i].heading) + qy * Math.cos(pos[i].heading);
          if (qf < -(q.half + c.len / 2) || qf > 70) continue;
          // Across the street's line (a lot, a driveway) or nosed into an angled stall at the kerb: clear of the lane.
          if (q.angled || Math.abs(Math.cos(q.h - pos[i].heading)) < 0.7) continue;
          const ql = qx * Math.cos(pos[i].heading) - qy * Math.sin(pos[i].heading) + (c.dodge || 0);
          const clear = 3.3 + halfW + (c.bike ? 1.5 : 2);
          if (Math.abs(ql) >= clear) continue;
          // Pass on the side away from the car: left of a car at the right kerb, right of one at the left.
          const shift = ql >= 0 ? ql - clear : ql + clear;
          const room = Math.max(0, c.e.width / 2 - halfW - 1);
          // place() keeps the body inside the curb: a shift the curb cuts short does not clear the car.
          if (!edge) {
            const param = c.dir > 0 ? c.s : c.e.len - c.s, keep = KERB_KEEP[c.kind] || 0;
            const [right, left] = kerbsHere(c.e, param, c.dir, along(c.e, param, {}));
            edge = [-(left - keep), right - keep];
          }
          const reach = Math.max(edge[0], Math.min(edge[1], c.off + shift)) - c.off;
          if (Math.abs(shift) <= 8 && Math.abs(c.off + shift) <= room && Math.abs(reach - shift) < 0.3) {
            if (Math.abs(shift) > Math.abs(want)) want = shift;
          } else if (qf > 0) gap = Math.min(gap, qf - q.half - c.len / 2 - 3);
        }
        c.dodge = (c.dodge || 0) + (want - (c.dodge || 0)) * Math.min(1, dt * 1.6);
        // Still too close in passing: hold back.
        if (fwd > 0 && Math.abs(lat) < 6.5) gap = Math.min(gap, fwd - c.len / 2 - 34);
      }
      const stop = signalStop(c, 160);
      const room = Math.min(gap - 6, stop);
      const target = room < Infinity ? Math.max(0, Math.min(c.vmax, Math.sqrt(Math.max(0, 2 * 9 * room)))) : c.vmax;
      // A comfortable 20 ft/s² braking; hard braking (45) when the way ahead is nearly gone.
      c.v += Math.max(-(room < 12 ? 45 : 20) * dt, Math.min(7 * dt, target - c.v));
      if (c.v < 0.05 && target < 0.05) c.v = 0;
      advance(c, c.v * dt, drivable);
      const p = place(c, {});
      if (c.blend) {
        const k = Math.exp(-dt * 2.2);
        c.blend[0] *= k;
        c.blend[1] *= k;
        p.x += c.blend[0];
        p.y += c.blend[1];
        if (Math.hypot(...c.blend) < 0.05) c.blend = null;
      }
      c.shown = c.shown === undefined ? p.heading : c.shown + wrap(p.heading - c.shown) * Math.min(1, dt * 5);
      c.wheel = (c.wheel || 0) + (c.v * dt) / (c.bike ? 16 : 7);
      const dc = Math.hypot(p.x - x, p.y - y);
      detail(c, dc);
      c.travelled += c.v * dt;
      if (c.model) c.model.pose(p.x, p.y, c.shown, ground(p.x, p.y) + ROAD_Z, c.travelled, onSlope(c.model.tilt, p.x, p.y, c.shown));
      // viewer/vehicles.js turns a bicycle's wheels, cranks and the rider's legs backwards as its phase
      // grows (the foot at the bottom of the stroke moves toward the front wheel), so a bike counts down.
      else if (c.npc) {
        const steer = wrap(p.heading - c.shown); // easing round a corner: the bars turn into it, the rider leans
        c.npc.place(p.x, p.y, c.shown, ground(p.x, p.y) + ROAD_Z)
          .update(dt, {speed: c.v, steer: clamp(-steer * 2, -0.4, 0.4), lean: clamp(steer * 0.8, -0.25, 0.25), look: ctx.camera.position});
      } else poseActor(c.actor, {x: p.x, y: p.y, heading: c.shown, elevation: ground(p.x, p.y) + ROAD_Z}, c.bike ? -c.wheel : c.wheel);
      // A car the walker is about to stand inside (the walker walks the street line) is not drawn through
      // the camera: hidden within BODY_CLEAR ft of its body, shown again a foot further off. Beside it, or
      // in front of or behind it in a queue, it stays in view.
      const body = c.model ? c.model.object : c.actor;
      const reach = bodyGap({x: p.x, y: p.y, h: c.shown}, x, y, [c.len / 2, c.bike ? 1.2 : c.len > 20 ? 4.2 : 3.6]);
      c.shownNear = c.shownNear ? reach > BODY_CLEAR : reach > BODY_CLEAR + 1;
      body.visible = c.shownNear;
      if (c.model) c.actor.visible = false;
      // A live bus follows the MBTA's report and cannot wait: an illustrated car it would drive
      // through (one that pulled out beside it, or that it came up behind) is not drawn meanwhile.
      if (body.visible && liveBoxes.some(b => overlapsBus(b, p.x, p.y, c.len))) body.visible = false;
      c.at = p;
    }
    for (let i = cars.length - 1; i >= 0; i--) if (Math.hypot(cars[i].at.x - x, cars[i].at.y - y) > (ctx.phone() ? 560 : 780)) drop(cars, i);
  }

  // Keep the drawn foot position while reversing on the same sidewalk, just
  // as advance() blends a turn onto a new edge. An immediate offset reset
  // otherwise jumps sideways; retaining its old sign can swap sidewalks.
  function turnPerson(a, from) {
    a.dir = -a.dir;
    a.side = -a.side;
    a.s = a.e.len - a.s;
    a.off = a.lane(a.e);
    const next = place(a, {});
    a.blend = [from.x - next.x, from.y - next.y];
  }

  function walkPeople(dt) {
    const cam = ctx.camera.position, x = cam.x, y = -cam.z;
    const movement = ctx.get("movement");
    for (let i = people.length - 1; i >= 0; i--) {
      const a = people[i];
      // About to step off the kerb with a car coming or in the way: wait on the sidewalk.
      let hold = false;
      // Already crossing: stop rather than step into a car.
      if (a.blend && a.at && a.move) {
        const ax = a.at.x + a.move[0] * 3, ay = a.at.y + a.move[1] * 3;
        if (a.inRoad || onRoad(plan.g, ax, ay, 0.5)) hold = cars.some(c => {
          if (!c.at || Math.abs(c.at.x - ax) > 80 || Math.abs(c.at.y - ay) > 80) return false;
          const h = c.shown ?? c.at.heading, w = c.bike ? 1.2 : c.len > 20 ? 4.2 : 3.6;
          if (bodyGap({x: c.at.x, y: c.at.y, h}, ax, ay, [c.len / 2, w]) < (a.inRoad ? 1.5 : 3)) return true;
          if (a.inRoad) return false;
          const dx = ax - c.at.x, dy = ay - c.at.y;
          const fwd = dx * Math.sin(h) + dy * Math.cos(h), lat = Math.abs(dx * Math.cos(h) - dy * Math.sin(h));
          return c.v > 1 && fwd > 0 && fwd < c.len / 2 + c.v * 2.5 + 6 && lat < w + 3;
        });
      }
      a.waiting = hold;
      if (!hold) advance(a, a.v * dt, a.accept);
      // Follow the City sidewalk where it swings toward or away from the kerb, at an easy walking angle.
      // Kept off a shop front: `pull` ft in from the sidewalk line where a wall stands too close.
      let lane = laneHere(a);
      if (lane === null && a.pull) lane = a.off;
      if (lane !== null && a.pull) lane -= Math.sign(lane) * a.pull;
      if (!hold && lane !== null && lane !== a.off) {
        const most = a.v * 0.7 * dt;
        a.off += Math.max(-most, Math.min(most, lane - a.off));
      }
      const p = place(a, {});
      if (a.blend && !hold) {
        // Close the gap to the new sidewalk at walking pace: across a crosswalk, round a corner.
        const m = Math.hypot(...a.blend), k = m > 0 ? Math.max(0, m - a.v * 1.1 * dt) / m : 0;
        a.blend[0] *= k;
        a.blend[1] *= k;
        p.x += a.blend[0];
        p.y += a.blend[1];
        if (m * k < 0.05) a.blend = null;
      }
      a.check = (a.check || 0) - dt;
      if (a.check <= 0) {
        a.check = 0.6;
        // A wall within 2.5 ft on the building side (the glass of a shop front): step in toward the kerb.
        a.check = 0.25;
        if (movement && movement.inside && !a.inRoad) {
          const s = Math.sign(a.off) || 1, ox = Math.cos(p.heading) * s, oy = -Math.sin(p.heading) * s;
          const near = movement.inside(p.x + ox * 2.5, p.y + oy * 2.5) || movement.inside(p.x, p.y);
          // Never into the traffic lane: someone standing there is taken off the street (below).
          const kx = p.x - ox * 2.5, ky = p.y - oy * 2.5;
          const lane = onRoad(plan.g, kx, ky, 0.8) && !(plan.walks && plan.walks.hit(kx, ky, 1));
          if (near && !lane) a.pull = Math.min(6, (a.pull || 0) + 1.5);
          else if (lane && a.pull) a.pull = Math.max(0, a.pull - 1.5);
          else if (a.pull && !movement.inside(p.x + ox * 4, p.y + oy * 4)) a.pull = Math.max(0, a.pull - 0.5);
        }
        // Walking into a building, or off the sidewalk into the traffic lane: turn back on the same sidewalk.
        const fx = p.x + Math.sin(p.heading) * 3, fy = p.y + Math.cos(p.heading) * 3;
        const lane = (x, y) => onRoad(plan.g, x, y, 0.8) && !(plan.walks && plan.walks.hit(x, y, 1));
        const inLane = !a.blend && lane(p.x, p.y);
        if ((movement && movement.inside && movement.inside(p.x + Math.sin(p.heading) * 2, p.y + Math.cos(p.heading) * 2)) ||
            (!a.blend && !inLane && lane(fx, fy))) {
          turnPerson(a, p);
        }
        // Standing in the traffic lane and not crossing: out of the walker's sight, this person goes. In
        // sight (popping out of view is worse), they head back the way they came, off the street.
        if (inLane) {
          laneSeen++;
          if (Math.hypot(p.x - x, p.y - y) > 150) {
            drop(people, i);
            continue;
          }
          if (!a.backed) {
            a.backed = true;
            turnPerson(a, p);
          }
        } else a.backed = false;
      }
      // People keep out of each other: someone closing on a slower walker ahead steps aside to pass, and
      // two meeting head-on each keep right.
      let want = 0, slow = Infinity;
      const hx = Math.sin(p.heading), hy = Math.cos(p.heading);
      for (const b of people) {
        if (b === a || !b.at) continue;
        const dx = b.at.x - p.x, dy = b.at.y - p.y;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) continue;
        const fwd = dx * hx + dy * hy, lat = dx * hy - dy * hx; // b to a's right: lat > 0
        if (fwd < -1 || fwd > 6 || Math.abs(lat) > 3.2) continue;
        const same = Math.cos(b.at.heading - p.heading) > 0;
        // Passing is on the building side (away from the kerb), or not at all: then follow.
        const wall = Math.sign(a.off) || 1;
        if (same) {
          if (lat * wall <= 0.3) want = wall * 2.4;
          else if (fwd < 3.5) slow = Math.min(slow, b.v * 0.9);
        } else want = 1.2;
      }
      a.dodge = (a.dodge || 0) + (want - (a.dodge || 0)) * Math.min(1, dt * 2.5);
      if (slow < Infinity) a.s -= Math.max(0, a.v - slow) * dt;
      if (a.at) {
        const mx = p.x - a.at.x, my = p.y - a.at.y, ml = Math.hypot(mx, my);
        if (ml > 0.01) a.move = [mx / ml, my / ml];
      }
      // Out in the carriageway, crossing: traffic stops for this person (driveCars).
      a.inRoad = !!a.blend && onRoad(plan.g, p.x, p.y, 0.5);
      a.at = p;
      a.shown = a.shown === undefined ? p.heading : a.shown + wrap(p.heading - a.shown) * Math.min(1, dt * 4);
      if (!hold) a.phase += (a.v * dt) / 5.3;
      const d = Math.hypot(p.x - x, p.y - y);
      // The skeleton poses on the GPU; far people on a phone update at a lower rate.
      a.lag = (a.lag || 0) + dt;
      if (d < 160 || !ctx.phone() || a.lag > 0.12) {
        a.npc.place(p.x, p.y, a.shown, ground(p.x, p.y) + WALK_Z).update(a.lag, {speed: a.v, look: ctx.camera.position});
        a.lag = 0;
      }
      if (d > (ctx.phone() ? 330 : 440)) drop(people, i);
    }
  }

  // Buses and trains run along MBTA shapes: lines in feet with stop distances.
  let busShape = null, busWheel = null;
  const railShapes = new Map();
  function railShape(route, variant) {
    const key = route + variant;
    if (!railShapes.has(key)) {
      const g = railGeometry(CONSISTS[route], variant, route);
      railShapes.set(key, g);
    }
    return railShapes.get(key);
  }

  function addLiner(list, lines, x, y, r, make, speed) {
    const candidates = lines.filter(l => !list.some(o => o.line === l)).map(l => ({l, p: projectOn(l, [x, y])})).filter(c => c.p.d < r);
    if (!candidates.length) return false;
    let {l, p} = candidates[Math.floor(Math.random() * candidates.length)];
    // Start upstream, out of sight, so it arrives.
    let s = Math.max(0, p.s - r * 0.9 - Math.random() * 300), v = speed;
    if (!list.started) {
      // The first one of a visit starts where the camera looks, if any line passes in view, slowing.
      const f = ctx.camera.getWorldDirection(new THREE.Vector3()), fl = Math.hypot(f.x, f.z) || 1, q = {};
      let best = null;
      for (const c of candidates)
        for (let ds = -900; ds <= 900; ds += 30) {
          const at = c.p.s + ds;
          if (at < 0 || at > c.l.len - 600) continue;
          along(c.l, at, q);
          const d = Math.hypot(q.x - x, q.y - y);
          if (d < 150 || d > Math.min(r, 900)) continue;
          // Heading away from the walker, so it never drives through the camera.
          if ((q.x - x) * q.dx + (q.y - y) * q.dy < 0.3 * d) continue;
          const look = ((q.x - x) * f.x - (q.y - y) * f.z) / fl / d;
          const score = look - d / 2500;
          if (look > 0.8 && (!best || score > best.score)) best = {score, l: c.l, at};
        }
      if (best) {
        l = best.l;
        s = best.at;
        v = speed * 0.45;
      } else s = Math.max(0, p.s - 60 - Math.random() * 260);
    }
    list.started = true;
    if (l.len - s < 600) return false;
    const o = {line: l, s, v, vmax: speed, dwell: 0, served: new Set(), meshes: make(l)};
    for (const m of o.meshes) near.add(m);
    list.push(o);
    return true;
  }

  function runLiner(o, dt, length, offset, accel) {
    const next = o.line.stops.find(s => s > o.s - length / 2 + 1 && !o.served.has(s));
    let target = o.block < Infinity ? Math.min(o.vmax, Math.sqrt(2 * accel * Math.max(0, o.block))) : o.vmax;
    if (o.dwell > 0) {
      o.dwell -= dt;
      target = 0;
      if (o.dwell <= 0) o.served.add(o.dwell_at);
    } else if (next !== undefined) {
      const room = next + length / 2 - o.s - length / 2;
      if (room < 60 * o.vmax / 25) target = Math.min(target, Math.sqrt(Math.max(0, 2 * accel * Math.max(0, room))));
      if (room < 1.5 && o.v < 2) {
        o.dwell = o.kind === "train" ? 22 : 7;
        o.dwell_at = next;
      }
    }
    o.v += Math.max(-accel * 2 * dt, Math.min(accel * dt, target - o.v));
    o.s += Math.max(0, o.v) * dt;
  }

  // A bus in its lane: the front axle on the line, the rear trailing it (trailAxle), the body set
  // `offset` feet to the right of its own heading, so a corner is a curve and the lane shift does not
  // jump at the vertex. `o` keeps
  // the rear axle and wheel phase between frames. Returns [x, y, heading] of the body's centre.
  function poseBus(o, mesh, line, s, offset, lift) {
    const a = trailAxle(line, s + BUS_FRONT_AXLE, o.rear, BUS_FRONT_AXLE - BUS_REAR_AXLE);
    const moved = o.rear ? Math.hypot(a.rear.x - o.rear.x, a.rear.y - o.rear.y) : 0;
    o.rear = a.rear;
    const hx = Math.sin(a.heading), hy = Math.cos(a.heading);
    const x = a.rear.x - hx * BUS_REAR_AXLE + hy * offset, y = a.rear.y - hy * BUS_REAR_AXLE - hx * offset;
    mesh.position.set(x, ground(x, y) + lift, -y);
    mesh.rotation.y = -a.heading + Math.PI;
    // The wheels roll with the distance driven, at most a wheel turn a frame so a jump along the
    // route does not spin them; drawn only near the camera.
    o.roll = ((o.roll || 0) + Math.min(moved, 10) / BUS_WHEEL_R) % (Math.PI * 2);
    const wheels = mesh.userData.wheels, cam = ctx.camera.position;
    if (wheels) {
      const near = Math.hypot(x - cam.x, y + cam.z) < WHEELS_SHOWN_FT;
      for (const w of wheels) {
        w.visible = near;
        w.rotation.x = o.roll;
      }
    }
    return [x, y, a.heading];
  }

  // The distance s' < s along a line whose point lies `dist` feet in a straight line from the point at s.
  function chordBack(line, s, dist) {
    const a = along(line, s, {}), q = {};
    let b = s - dist;
    for (let k = 0; k < 4; k++) {
      along(line, Math.max(0, b), q);
      const c = Math.hypot(q.x - a.x, q.y - a.y);
      if (Math.abs(c - dist) < 0.05) break;
      b -= dist - c;
    }
    return b;
  }

  // A rail car between its front (sf) and rear (sb) on the line, `offset` feet to the right of travel.
  function poseBetween(mesh, line, sf, sb, offset, lift) {
    const a = along(line, Math.max(0, sb), {}), b = along(line, Math.min(line.len, sf), {});
    let dx = b.x - a.x, dy = b.y - a.y;
    if (sb < 0) {
      // Not yet on the line: continue the first segment straight back.
      dx = b.dx;
      dy = b.dy;
    }
    const d = Math.hypot(dx, dy) || 1, tx = dx / d, ty = dy / d;
    const mx = sb < 0 ? b.x - (tx * (sf - sb)) / 2 : (a.x + b.x) / 2, my = sb < 0 ? b.y - (ty * (sf - sb)) / 2 : (a.y + b.y) / 2;
    const x = mx + ty * offset, y = my - tx * offset;
    mesh.position.set(x, ground(x, y) + lift, -y);
    mesh.rotation.y = -Math.atan2(tx, ty) + Math.PI;
  }

  function moveBuses(dt) {
    for (let i = buses.length - 1; i >= 0; i--) {
      const b = buses[i];
      // Like a car, a bus waits for the walker in its path.
      b.block = Infinity;
      if (b.at) {
        const cam = ctx.camera.position, dx = cam.x - b.at[0], dy = -cam.z - b.at[1];
        const fwd = dx * Math.sin(b.at[2]) + dy * Math.cos(b.at[2]), side = Math.abs(dx * Math.cos(b.at[2]) - dy * Math.sin(b.at[2]));
        if (fwd > 0 && side < 10) b.block = fwd - 20 - 18;
        // ... and behind a car ahead on its side of the street, or a rider ahead in its path (a bus is
        // 4.25 ft either side of its middle, a rider 1.2 ft).
        for (const c of cars) {
          if (!c.at) continue;
          const ex = c.at.x - b.at[0], ey = c.at.y - b.at[1];
          const ahead = ex * Math.sin(b.at[2]) + ey * Math.cos(b.at[2]), off = Math.abs(ex * Math.cos(b.at[2]) - ey * Math.sin(b.at[2]));
          if (ahead > 0 && off < (c.bike ? 5.5 : 7) && Math.cos(c.at.heading - b.at[2]) > 0.5) b.block = Math.min(b.block, ahead - (BUS_LEN + c.len) / 2 - 4);
        }
      }
      runLiner(b, dt, 40, 0, 4);
      const [x, y, h] = poseBus(b, b.meshes[0], b.line, b.s, 5.5, ROAD_Z);
      b.at = [x, y, h];
      const cam = ctx.camera.position;
      if (b.s >= b.line.len - 1 || Math.hypot(x - cam.x, y + cam.z) > 1500) drop(buses, i);
    }
  }

  // Each car hangs between its two ends on the line, and the next car's front end is a coupler's
  // length behind this one's rear end, measured straight: on a curve the cars stay coupled.
  function hang(meshes, line, front, track) {
    const spec = CONSISTS[line.route], gap = 3;
    let s = front;
    meshes.forEach((m, k) => {
      const L = k === 0 && spec.lead ? spec.lead.length : spec.length;
      const back = chordBack(line, s, L);
      poseBetween(m, line, s, back, track, TRACK.railTop);
      s = chordBack(line, back, gap);
    });
  }

  function moveTrains(dt) {
    for (let i = trains.length - 1; i >= 0; i--) {
      const t = trains[i];
      const spec = CONSISTS[t.line.route], gap = 3;
      const lengths = t.meshes.map((m, k) => (k === 0 && spec.lead ? spec.lead.length : spec.length));
      const total = lengths.reduce((a, b) => a + b + gap, 0);
      runLiner(t, dt, total, 0, 2.6);
      hang(t.meshes, t.line, t.s, t.track);
      const cam = ctx.camera.position, head = along(t.line, t.s), tail = along(t.line, Math.max(0, t.s - total));
      const far = Math.min(Math.hypot(head.x - cam.x, head.y + cam.z), Math.hypot(tail.x - cam.x, tail.y + cam.z));
      if (t.s - total >= t.line.len - 1 || far > 2900) drop(trains, i);
    }
  }

  // Each bus carries the route of the MBTA shape it follows, and at the front where that shape leads: both
  // are schedule feed records. The bus itself, its position and its timing are illustration.
  const busSigns = new Map();
  let signPanels = null;
  function litSign(text) {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const g = c.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#101312";
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = "#ffb84a";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "700 68px 'Helvetica Neue', Arial, sans-serif";
    const k = Math.min(1, 480 / Math.max(1, g.measureText(text).width));
    g.translate(256, 51);
    g.scale(k, Math.min(1, k * 1.5));
    g.fillText(text, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return new THREE.MeshBasicMaterial({map: t});
  }
  function signPanel(geometry, material, x, y, z, turn, name, live) {
    const panel = new THREE.Mesh(geometry, material);
    panel.position.set(x, y, z);
    panel.rotation.y = turn;
    panel.userData = live ? {live, keep: true} : {illustration: LIFE_ILLUSTRATIONS.transit, keep: true};
    panel.name = name;
    panel.raycast = () => {};
    return panel;
  }
  function busSign(line) {
    const key = line.route + "|" + (line.toward || "");
    if (!busSigns.has(key)) {
      const head = line.toward ? line.route + "  " + line.toward.replace(/ Station$/, "").toUpperCase() : String(line.route);
      const sign = {head: litSign(head), number: litSign(String(line.route))};
      busSigns.set(key, sign.head && sign.number ? sign : null);
    }
    return busSigns.get(key);
  }
  // A train's end sign carries the line's name from the schedule feed. The feed shapes here give a
  // direction number and no terminus, so no destination is shown.
  const railSigns = new Map();
  let railPanel = null;
  function railSign(line) {
    if (!railSigns.has(line.route)) railSigns.set(line.route, line.name ? litSign(line.name.toUpperCase()) : null);
    return railSigns.get(line.route);
  }
  // `live` (a live vehicle's {id, route, headsign}) makes a live position: named and labelled as one,
  // signed with the feed's route and trip headsign, never labelled illustration.
  // A wheel face in the bus model's frame (axle along x): a light rim, a dark hub and five dark lug
  // nuts off centre, so its turning shows. One geometry shared by every bus.
  function wheelFace(T) {
    const parts = [[1.06, 0.07, 0, 0, 0xb9c0c4], [0.42, 0.11, 0, 0, 0x3a3f44]];
    for (let k = 0; k < 5; k++) parts.push([0.13, 0.11, 0.66 * Math.cos((k * 2 * Math.PI) / 5), 0.66 * Math.sin((k * 2 * Math.PI) / 5), 0x2b2f33]);
    parts.push([0.09, 0.12, 0, 0.25, 0xe8eaeb]);
    const xyz = [], nrm = [], rgb = [], c = new T.Color();
    for (const [r, t, y, z, hex] of parts) {
      const g = new T.CylinderGeometry(r, r, t, r > 0.5 ? 24 : 8).rotateZ(Math.PI / 2).translate(0, y, z).toNonIndexed();
      xyz.push(...g.attributes.position.array);
      nrm.push(...g.attributes.normal.array);
      c.setHex(hex);
      for (let i = 0; i < g.attributes.position.count; i++) rgb.push(c.r, c.g, c.b);
      g.dispose();
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(nrm, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
    g.computeBoundingSphere();
    return g;
  }

  function makeBus(line, live = null) {
    if (!busShape) busShape = busGeometry();
    const mesh = new THREE.Mesh(busShape, vertexLambert(THREE));
    mesh.userData = live ? {live, keep: true} : {illustration: LIFE_ILLUSTRATIONS.transit, keep: true};
    mesh.name = live ? "MBTA bus (live position)" : "MBTA bus (illustration)";
    // Both answer a tap: a live bus's card offers Ride along (ride-panel.mjs); an illustrated one's says
    // it cannot be ridden and how to see the live ones (userData.transit).
    if (!live) mesh.userData.transit = "bus";
    // Wheel faces that turn: a rim with lugs over each of the model's four wheels, rolled by poseBus.
    if (!busWheel) busWheel = wheelFace(THREE);
    mesh.userData.wheels = [];
    for (const side of [-1, 1])
      for (const z of [BUS_FRONT_AXLE, BUS_REAR_AXLE]) {
        const w = new THREE.Mesh(busWheel, vertexLambert(THREE));
        w.position.set(side * 4.5, BUS_HUB_Y, z);
        // A tap on a wheel is a tap on the bus (ui.mjs walks up to it).
        w.userData = {keep: true};
        w.name = "bus wheel";
        mesh.add(w);
        mesh.userData.wheels.push(w);
      }
    const sign = live ? liveBusSign(live) : line && line.route && busSign(line);
    if (sign) {
      // Panels in the bus model's own frame (front toward +z): over the windscreen, on the door side
      // and on the rear sign box.
      if (!signPanels) signPanels = {head: new THREE.PlaneGeometry(6.4, 1.2), side: new THREE.PlaneGeometry(2.7, 0.95), rear: new THREE.PlaneGeometry(2.6, 1.05)};
      const route = live ? live.route : line.route;
      const name = live ? "live bus sign (" + sign.text + ")" : "bus route sign (route " + route + ")";
      mesh.add(signPanel(signPanels.head, sign.head, 0, 8.52, 20.0, 0, name, live),
        signPanel(signPanels.side, sign.number, -4.47, 8.08, 11.34, -Math.PI / 2, name, live),
        signPanel(signPanels.rear, sign.number, 0, 7.76, -19.95, Math.PI, name, live));
      mesh.userData.route = route;
    }
    return [mesh];
  }

  // Live signs: route and the trip's headsign as the feed gives them (the route alone without one),
  // painted as canvas text, so markup in a headsign is only characters. Headsigns are open-ended, so
  // the textures are cached by text, at most LIVE_SIGNS of them; the least recently used one that no
  // drawn vehicle shows is disposed.
  const LIVE_SIGNS = 48, liveSigns = new Map();
  function liveTexture(text) {
    let m = liveSigns.get(text);
    if (m !== undefined) {
      liveSigns.delete(text);
      liveSigns.set(text, m);
      return m;
    }
    m = litSign(text);
    liveSigns.set(text, m);
    if (liveSigns.size > LIVE_SIGNS) {
      const used = new Set();
      for (const o of liveNow.values()) for (const t of o.texts) used.add(t);
      // The newest few are kept too: a sign being made may still be fetching its second texture.
      for (const key of [...liveSigns.keys()].slice(0, -8)) {
        if (liveSigns.size <= LIVE_SIGNS) break;
        if (used.has(key)) continue;
        const old = liveSigns.get(key);
        liveSigns.delete(key);
        if (old) {
          if (old.map) old.map.dispose();
          old.dispose();
        }
      }
    }
    return m;
  }
  function liveBusSign(live) {
    const text = live.headsign ? live.route + "  " + live.headsign.toUpperCase() : String(live.route);
    const head = liveTexture(text), number = liveTexture(String(live.route));
    return head && number ? {head, number, text, texts: [text, String(live.route)]} : null;
  }

  function makeTrain(line, live = null) {
    const spec = CONSISTS[line.route];
    const liveText = live && line.name ? (line.name + (live.headsign ? "  " + live.headsign : "")).toUpperCase() : "";
    const n = ctx.phone() ? Math.min(spec.cars, 3) : spec.cars;
    const meshes = [];
    for (let k = 0; k < n + (spec.lead ? 1 : 0); k++) {
      const variant = spec.lead ? (k === 0 ? "loco" : "car") : k === 0 ? "head" : k === n - 1 ? "tail" : "car";
      const mesh = new THREE.Mesh(railShape(line.route, variant), vertexLambert(THREE));
      mesh.userData = live ? {live, keep: true} : {illustration: LIFE_ILLUSTRATIONS.transit, keep: true};
      mesh.name = line.route + (live ? " train (live position)" : " train (illustration)");
      mesh.castShadow = !ctx.phone();
      if (!live) mesh.userData.transit = "train";
      // The sign box on each cab end (viewer/fleet-detail.mjs railGeometry: a 3.73 by 0.68 ft recess).
      const sign = live ? liveText && liveTexture(liveText) : railSign(line), tram = !!spec.pantograph;
      const half = (variant === "loco" ? spec.lead.length : spec.length) / 2, top = variant === "loco" ? 14.1 : tram ? 10.55 : 11.93;
      const ends = variant === "loco" || variant === "head" ? [1] : variant === "tail" ? [-1] : [];
      if (sign) for (const e of ends) {
        if (!railPanel) railPanel = new THREE.PlaneGeometry(3.6, 0.62);
        mesh.add(signPanel(railPanel, sign, 0, top - 1.13, e * (half + 0.012), e > 0 ? 0 : Math.PI,
          live ? "live train sign (" + liveText + ")" : "train line sign (" + line.name + ")", live));
      }
      meshes.push(mesh);
    }
    if (live) meshes.texts = liveText ? [liveText] : [];
    return meshes;
  }

  function updateBlobs() {
    const b = blobShadows(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3();
    let n = 0;
    for (const c of cars) {
      if (!c.at || n >= 120) continue;
      q.setFromAxisAngle(up, -c.shown);
      b.setMatrixAt(n++, m.compose(p.set(c.at.x, ground(c.at.x, c.at.y) + ROAD_Z + 0.03, -c.at.y), q, sc.set(c.bike ? 2.2 : 7.6, 1, c.len + 2.5)));
    }
    for (const o of buses) {
      if (!o.at || n >= 120) continue;
      q.setFromAxisAngle(up, -o.at[2]);
      b.setMatrixAt(n++, m.compose(p.set(o.at[0], ground(o.at[0], o.at[1]) + ROAD_Z + 0.03, -o.at[1]), q, sc.set(10.5, 1, 43)));
    }
    for (const o of liveNow.values()) {
      if (o.kind !== "bus" || !o.at || n >= 120) continue;
      q.setFromAxisAngle(up, -o.at[2]);
      b.setMatrixAt(n++, m.compose(p.set(o.at[0], ground(o.at[0], o.at[1]) + ROAD_Z + 0.03, -o.at[1]), q, sc.set(10.5, 1, 43)));
    }
    // [integration r2] Soft contact under each person's feet, on the sidewalk they walk on.
    for (const a of people) {
      if (!a.at || n >= 160) continue;
      q.setFromAxisAngle(up, -(a.shown || 0));
      b.setMatrixAt(n++, m.compose(p.set(a.at.x, ground(a.at.x, a.at.y) + WALK_Z + 0.02, -a.at.y), q, sc.set(2.1, 1, 2.1)));
    }
    b.count = n;
    b.instanceMatrix.needsUpdate = true;
  }

  // ---------- live vehicles ----------
  // Positions from live.mjs: each {row, shape, s}, the row read by vehicles.mjs readVehicles and
  // snapped to a shape of its route and direction. A bus runs on that shape. A train runs on the
  // drawn track: the point is projected again onto this module's rail line of the same route that
  // runs the same way, and the consist hangs behind it. Movement follows vehicles.mjs retarget and
  // stepVehicle: toward the latest report and never past it. Nothing is drawn that was not reported.
  const liveGroup = new THREE.Group();
  liveGroup.name = "live vehicles";
  ctx.world.add(liveGroup);
  const liveNow = new Map(); // id -> {id, kind, row, meshes, texts, v, line, track, at}
  let liveOn = false, livePending = null;

  function dropLive(id) {
    const o = liveNow.get(id);
    if (!o) return;
    for (const m of o.meshes) liveGroup.remove(m);
    liveNow.delete(id);
  }
  function clearLive() {
    for (const id of [...liveNow.keys()]) dropLive(id);
    livePending = null;
  }
  function setLive(on) {
    liveOn = !!on;
    clearLive();
    // Switching on removes the illustrated buses and trains at once; switching off lets them return.
    while (buses.length) drop(buses, 0);
    while (trains.length) drop(trains, 0);
    liners = 0;
  }
  // The rail line of this module (the drawn track) for a snapped train: same route, running the same
  // way as the reported shape at that point, nearest first.
  function trackFor(item) {
    const q = along(item.shape, item.s, {});
    let best = null;
    for (const l of plan.railLines) {
      if (l.route !== item.row.route) continue;
      const hit = projectOn(l, [q.x, q.y]);
      if (!hit) continue;
      const t = along(l, hit.s, {}), same = t.dx * q.dx + t.dy * q.dy > 0;
      const score = hit.d + (same ? 0 : 1e6);
      if (!best || score < best.score) best = {score, line: l, s: hit.s};
    }
    return best;
  }
  function liveUpdate(list) {
    if (!liveOn) return;
    if (!illustrated() || !ensure()) return void (livePending = list);
    livePending = null;
    const seen = new Set();
    for (const item of list) {
      const {row} = item, rail = !!CONSISTS[row.route];
      let fix;
      if (rail) {
        const t = trackFor(item);
        if (!t) continue;
        fix = {shape: t.line, s: t.s, status: row.status};
      } else fix = {shape: item.shape, s: item.s, status: row.status};
      seen.add(row.id);
      let o = liveNow.get(row.id);
      const tag = {id: row.id, route: row.route, headsign: row.headsign, updated: row.updated};
      const look = row.route + "|" + row.headsign + "|" + (rail ? fix.shape.route : "");
      if (o && o.look !== look) {
        dropLive(row.id);
        o = null;
      }
      if (!o) {
        const meshes = rail ? makeTrain(fix.shape, tag) : makeBus(null, tag);
        const texts = rail ? meshes.texts : (() => {
          const sign = liveBusSign(tag);
          return sign ? sign.texts : [];
        })();
        o = {id: row.id, kind: rail ? "rail" : "bus", meshes, texts, look, v: null};
        for (const m of meshes) liveGroup.add(m);
        liveNow.set(row.id, o);
      }
      for (const m of o.meshes) m.userData.live = tag;
      o.row = row;
      o.item = item;
      o.v = retarget(o.v, fix);
    }
    for (const id of [...liveNow.keys()]) if (!seen.has(id)) dropLive(id);
    poseLive();
  }
  /** After a failed request: every drawn vehicle stands where it is. */
  function liveHold() {
    for (const o of liveNow.values()) if (o.v) o.v = {...o.v, target: o.v.s, speed: 0};
  }
  function poseLive() {
    for (const o of liveNow.values()) {
      if (o.kind === "bus") o.at = poseBus(o, o.meshes[0], o.v.shape, o.v.s, 5.5, ROAD_Z);
      else hang(o.meshes, o.v.shape, o.v.s, TRACK.spacing / 2);
    }
  }
  function moveLive(dt) {
    if (!liveOn) return;
    if (livePending) liveUpdate(livePending);
    // A report older than the age limit is removed, also while the MBTA cannot be reached.
    const now = Date.now();
    for (const o of [...liveNow.values()]) if (now - o.row.updated > MAX_AGE_MS) dropLive(o.id);
    // A live bus holds back behind a car or rider stopped ahead of it on its side, then catches up to its report
    // (it never passes the report).
    for (const o of liveNow.values()) if (!(o.kind === "bus" && carAhead(o.at))) o.v = stepVehicle(o.v, dt);
    poseLive();
  }
  function carAhead(at) {
    if (!at) return false;
    for (const c of cars) {
      if (!c.at) continue;
      const ex = c.at.x - at[0], ey = c.at.y - at[1];
      const ahead = ex * Math.sin(at[2]) + ey * Math.cos(at[2]), off = Math.abs(ex * Math.cos(at[2]) - ey * Math.sin(at[2]));
      if (ahead > 0 && ahead < (BUS_LEN + c.len) / 2 + 6 && off < (c.bike ? 5.5 : 7) && Math.cos(c.at.heading - at[2]) > 0.5) return true;
    }
    return false;
  }

  // For ride along (ride-panel.mjs): where a drawn live vehicle is now, as drawn, so a ride never runs
  // ahead of the report. Null when it is not drawn. x, y a bus's centre or a train's head (on its
  // track), z the vehicle's base, heading radians clockwise from north; row the latest report; item
  // the report snapped to its route shape (live.mjs), whose `s` is the report's distance along it.
  function livePose(id) {
    const o = liveOn && illustrated() ? liveNow.get(id) : null;
    if (!o || !o.v || !o.meshes.length) return null;
    let x, y, heading;
    if (o.kind === "bus") {
      if (!o.at) return null;
      [x, y, heading] = o.at;
    } else {
      const q = along(o.v.shape, o.v.s, {}), off = TRACK.spacing / 2;
      x = q.x + q.dy * off;
      y = q.y - q.dx * off;
      heading = Math.atan2(q.dx, q.dy);
    }
    const base = o.meshes[0].position.y - (o.kind === "bus" ? ROAD_Z : TRACK.railTop);
    return {id, kind: o.kind, x, y, z: base, heading, row: o.row, item: o.item, status: o.v.status, line: o.v.shape};
  }
  /**
   * Where the pole of an MBTA bus stop stands (at the kerb, on the City sidewalk where one is mapped):
   * {x, y, u, v}, (u, v) the unit vector toward the street. Null for an unknown stop. The Departures board
   * stands the walker here rather than at the schedule feed's stop point, which can fall inside a building.
   */
  function stopAt(id) {
    if (!ensure()) return null;
    if (!plan.stopIndex) plan.stopIndex = new Map([...plan.stopsByTile.values()].flat().map(st => [st.id, st]));
    const st = plan.stopIndex.get(id);
    return st ? {x: st.x, y: st.y, u: st.u, v: st.v} : null;
  }
  /** The drawn live vehicles, for the board's Ride buttons: [{id, route, trip, headsign, kind}]. */
  const liveDrawn = () => liveOn && illustrated() ? [...liveNow.values()].map(o => ({id: o.id, route: o.row.route, trip: o.row.trip || "",
    headsign: o.row.headsign, kind: o.kind})) : [];

  // For the sound effects (sound.mjs): what is drawn and moving within `range` ft of (x, y), read only.
  // Road vehicles {id, x, y, yaw, speed, bus}, trains {id, x, y, heading, speed, underground} at the middle
  // of the consist, and people {id, x, y, speed}; speeds in ft/s, headings radians clockwise from north.
  // Riders make no engine sound and are left out. Every rail line the Medford Walk draws (the Orange Line
  // from Wellington to Oak Grove, the Green Line extension and the Lowell Line) runs on the surface or in
  // an open cut, so no train is underground. Nothing in Geometry, and no illustrated life while the
  // Street life switch hides it; live vehicles are drawn without it and stay audible.
  const soundIds = new WeakMap();
  let soundNext = 0;
  const sid = o => {
    if (!soundIds.has(o)) soundIds.set(o, ++soundNext);
    return soundIds.get(o);
  };
  function consistMiddle(line, front, track) {
    const spec = CONSISTS[line.route], cars = spec ? spec.cars : 1, length = spec ? spec.length + 3 : 60;
    const q = along(line, Math.max(0, front - (cars * length) / 2), {});
    return {x: q.x + q.dy * track, y: q.y - q.dx * track, heading: Math.atan2(q.dx, q.dy)};
  }
  function audible(x, y, range) {
    const out = {vehicles: [], trains: [], people: []};
    if (!illustrated() || !plan) return out;
    const close = (px, py) => Math.hypot(px - x, py - y) < range;
    // Seen in the scene: the Street life switch hides a parent group, not `near` itself.
    let shown = true;
    for (let o = near; o; o = o.parent) if (!o.visible) shown = false;
    if (shown) {
      for (const c of cars)
        if (c.at && !c.bike && close(c.at.x, c.at.y)) out.vehicles.push({id: sid(c), x: c.at.x, y: c.at.y, yaw: c.at.heading, speed: Math.max(0, c.v), bus: false});
      for (const b of buses)
        if (b.at && close(b.at[0], b.at[1])) out.vehicles.push({id: sid(b), x: b.at[0], y: b.at[1], yaw: b.at[2], speed: Math.max(0, b.v), bus: true});
      for (const t of trains) {
        const m = consistMiddle(t.line, t.s, t.track || 0);
        if (close(m.x, m.y)) out.trains.push({id: sid(t), ...m, speed: Math.max(0, t.v), underground: false});
      }
      for (const a of people) if (a.at && close(a.at.x, a.at.y)) out.people.push({id: sid(a), x: a.at.x, y: a.at.y, speed: a.v});
    }
    if (liveOn && liveGroup.visible)
      for (const o of liveNow.values()) {
        if (!o.v) continue;
        const speed = o.v.status === "STOPPED_AT" || o.v.s === o.v.target ? 0 : o.v.speed;
        if (o.kind === "bus") {
          if (o.at && close(o.at[0], o.at[1])) out.vehicles.push({id: "live " + o.id, x: o.at[0], y: o.at[1], yaw: o.at[2], speed, bus: true});
        } else {
          const m = consistMiddle(o.v.shape, o.v.s, TRACK.spacing / 2);
          if (close(m.x, m.y)) out.trains.push({id: "live " + o.id, ...m, speed, underground: false});
        }
      }
    return out;
  }

  let spawnTimer = 0, liners = 0, frontsTimer = 0;
  const riders = () => cars.reduce((n, c) => n + (c.bike ? 1 : 0), 0);
  function frame(dt, now = performance.now()) {
    timeFrame(now);
    const start = performance.now();
    try {
      step(dt);
    } finally {
      lastFrame = performance.now() - start;
      if (plan) worstFrame = Math.max(worstFrame, lastFrame);
    }
  }
  let worstFrame = 0, lastFrame = 0;
  function step(dt) {
    if (!stations && ctx.ready() && data.stations.length) {
      stations = stationSigns(THREE, data.stations, data.terrain.surface);
      ctx.world.add(stations);
    }
    if (!illustrated() || !ctx.ready() || !ensure()) return;
    clock += dt;
    // The Light menu's dusk look lights the lamps and vehicle lights (asked of the light module).
    const light = ctx.get("light");
    const dusk = !!(light && light.look && DUSK_LOOKS.has(light.look()));
    if (dusk !== lit) setNight((lit = dusk));
    const cx = ctx.camera.position.x, cy = -ctx.camera.position.z;
    recheckSignals(dt);
    for (const sets of signalSets.values()) for (const s of sets) s.set(clock, cx, cy);
    hiddenNow = hider.update(cx, cy);
    const cam = ctx.camera.position, x = cam.x, y = -cam.z;
    // Rebuilt every 70 ft, and every 2 s while standing, as structure records arrive.
    if (!parkedAt || Math.hypot(x - parkedAt[0], y - parkedAt[1]) > 70 || clock - parkedTime > 2 || parkedTooClose(x, y)) buildParked(x, y);
    frontsTimer -= dt;
    if (frontsTimer <= 0) {
      frontsTimer = 0.25;
      const f0 = performance.now();
      buildFronts(x, y);
      worstBuild = Math.max(worstBuild, performance.now() - f0);
    }
    const phone = ctx.phone();
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnTimer = 0.25;
      const first = cars.length === 0 && people.length === 0;
      // At the start fill the street at once; later, new arrivals appear out of the near view.
      const want = phone ? [10, 16] : [22, 34];
      for (let k = 0; k < (first ? want[0] : 1) && cars.length < want[0]; k++) addCar(x, y, first ? 80 : 260, riders() < (phone ? 1 : 3));
      // The street in view keeps its own traffic: a few cars always within reach of the walker.
      const close = cars.reduce((n, c) => n + (c.at && Math.hypot(c.at.x - x, c.at.y - y) < NEAR_TRAFFIC.within ? 1 : 0), 0);
      for (let k = 0; k < (first ? 8 : 3) && close + k < NEAR_TRAFFIC.cars[phone ? 1 : 0] && cars.length < want[0] + NEAR_TRAFFIC.cars[0]; k++) addCar(x, y, first ? 60 : NEAR_TRAFFIC.min, false, true);
      for (let k = 0; k < (first ? want[1] : 2) && people.length < want[1]; k++) addPerson(x, y, first ? 15 : 120, first);
      // The sidewalks in view keep their people too: arrivals just out of the near view, on the shop
      // frontage first.
      const around = people.reduce((n, a) => n + (a.at && Math.hypot(a.at.x - x, a.at.y - y) < NEAR_PEOPLE.within ? 1 : 0), 0);
      if (around < NEAR_PEOPLE.people[phone ? 1 : 0] && people.length < want[1] + NEAR_PEOPLE.people[0]) addPerson(x, y, NEAR_PEOPLE.min, false, NEAR_PEOPLE.within);
      liners -= 0.25;
      // With Live vehicles on, no illustrated bus or train is spawned: a vehicle in view is never a mix.
      if (liners <= 0 && !liveOn) {
        liners = 4 + Math.random() * 6;
        if (buses.length < (phone ? 1 : 3)) addLiner(buses, plan.busLines, x, y, 700, makeBus, 26);
        if (trains.length < (phone ? 1 : 2)) {
          const made = addLiner(trains, plan.railLines, x, y, 2000, makeTrain, 44);
          if (made) {
            trains.at(-1).kind = "train";
            trains.at(-1).track = TRACK.spacing / 2; // right-hand running
          }
        }
      }
    }
    const t0 = performance.now();
    driveCars(dt);
    const t1 = performance.now();
    walkPeople(dt);
    const t2 = performance.now();
    moveBuses(dt);
    moveTrains(dt);
    moveLive(dt);
    updateBlobs();
    const t3 = performance.now();
    timing.push([t1 - t0, t2 - t1, t3 - t2]);
    if (timing.length > 300) timing.splice(0, 100);
  }
  const timing = [];

  function clearFronts() {
    for (const key of [...fronts.keys()]) dropFronts(key);
  }

  function clearDynamic() {
    while (cars.length) drop(cars, 0);
    while (people.length) drop(people, 0);
    while (buses.length) drop(buses, 0);
    while (trains.length) drop(trains, 0);
    if (parkedMeshes) for (const set of parkedMeshes) set.count(0);
    parkedAt = null;
    if (blobs) blobs.count = 0;
  }

  ctx.on("layers", () => {
    if (stations) ctx.world.remove(stations);
    stations = null;
    clearFronts();
    plan = null;
    signalSets.clear();
    signalChecks.length = 0;
    clearDynamic();
    // The live vehicles were placed on the old plan's lines: place the last report again on the new one.
    const last = [...liveNow.values()].map(o => o.item).filter(Boolean);
    clearLive();
    if (liveOn && last.length) livePending = last;
  });

  return {
    tile,
    frame,
    setCarDetail,
    carState,
    parkedAround,
    mode() {
      signalSets.clear();
      signalChecks.length = 0;
      clearDynamic();
      clearFronts();
      clearLive();
      near.visible = illustrated();
      liveGroup.visible = illustrated();
    },
    setLive,
    liveUpdate,
    liveHold,
    livePose,
    liveDrawn,
    audible,
    stopAt,
    stats:() => ({fg: [fgTries, fgMade], hidden: hiddenNow, laneSeen, ms: timing.length ? [0, 1, 2].map(k => +(timing.reduce((a, t) => a + t[k], 0) / timing.length).toFixed(2)) : null,
      live: {on: liveOn, buses: [...liveNow.values()].filter(o => o.kind === "bus").length, trains: [...liveNow.values()].filter(o => o.kind === "rail").length,
        ids: [...liveNow.keys()]},
      plan: plan && plan.counts, cars: cars.length, people: people.length, buses: buses.length, busRoutes: buses.map(b => b.line.route), trains: trains.length,
      parked: parkedMeshes ? parkedMeshes.reduce((a, set) => a + set.meshes[0].count, 0) : 0, carDetail: carState(), detailedCars: fleet ? {moving: detailed, parked: parkedMeshes ? parkedMeshes.filter(s => s.fine).reduce((a, s) => a + s.meshes[0].count, 0) : 0} : false, worstBuild: +worstBuild.toFixed(1), worstFrame: +worstFrame.toFixed(1), lastFrame: +lastFrame.toFixed(1)}),
    // For probes and tests: the planned furniture within r feet of (x, y).
    near: (x, y, r) => plan ? {
      lamps: plan.lamper.box(x - r, y - r, x + r, y + r),
      signals: plan.signals.filter(s => Math.hypot(s.x - x, s.y - y) < r),
      cars: cars.filter(c => c.at && Math.hypot(c.at.x - x, c.at.y - y) < r).map(c => ({x: Math.round(c.at.x), y: Math.round(c.at.y), v: Math.round(c.v), kind: c.kind,
        h: +(c.shown ?? 0).toFixed(3), fx: +c.at.x.toFixed(1), fy: +c.at.y.toFixed(1)})),
      parked: parkedDrawn.filter(q => Math.hypot(q.x - x, q.y - y) < r),
      buses: [...buses, ...(liveOn ? [...liveNow.values()].filter(o => o.kind === "bus") : [])].filter(b => b.at && Math.hypot(b.at[0] - x, b.at[1] - y) < r)
        .map(b => ({x: Math.round(b.at[0]), y: Math.round(b.at[1]), heading: +b.at[2].toFixed(3), live: !!b.row})),
      people: people.filter(a => a.at && Math.hypot(a.at.x - x, a.at.y - y) < r).length,
      walkers: people.filter(a => a.at && Math.hypot(a.at.x - x, a.at.y - y) < r).map(a => ({id:sid(a),x: +a.at.x.toFixed(1), y: +a.at.y.toFixed(1), road: !!a.inRoad, wait: !!a.waiting, blend: !!a.blend, pull: a.pull || 0, off: +a.off.toFixed(1), e: a.e.id,s:a.s,len:a.e.len,dir:a.dir,side:a.side,v:a.v})),
      stalls: plan.parked.filter(p => p.stall && Math.hypot(p.x - x, p.y - y) < r).map(p => [Math.round(p.x), Math.round(p.y)]),
      edges: (() => {
        const list = [];
        plan.g.index.near(x, y, r, e => list.push(e));
        return list.map(e => ({id: e.id, name: e.name, rank: e.rank, width: e.width, oneway: e.oneway, len: Math.round(e.len),
          a: [Math.round(plan.g.nodes[e.a].x), Math.round(plan.g.nodes[e.a].y)], b: [Math.round(plan.g.nodes[e.b].x), Math.round(plan.g.nodes[e.b].y)]}));
      })(),
    } : null,
  };
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export {label};
