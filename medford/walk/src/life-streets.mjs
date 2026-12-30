// Street life plan: where the illustrated street furniture, parked cars and moving traffic go.
// Pure: no three.js, no DOM, so Node tests can load it.
//
// Every position is in local feet on the Medford grid. What is a record and what is illustration:
//   signals   one intersection per cluster of mapped OpenStreetMap traffic signals (record position);
//             the mast arms, heads, their placement on each approach and the phase cycle are illustration.
//   lamps     street lamps and utility poles: illustration. Medford maps no street lights.
//   names     street-name blades at junctions of differently named OpenStreetMap streets: the names are
//             OpenStreetMap records, the blades and their corners are illustration.
//   parked    parked cars along the kerb, kept clear of City driveways, mapped crossings, signals and
//             MBTA stops: illustration.
//   edges     the driven street graph the moving cars and people follow: OpenStreetMap centerlines,
//             widths as mapped or a class default (illustration).
//   stops     MBTA bus stop points (record, approximate); the pole and flag drawn there are illustration.
import {roadWidth} from "./style.mjs";

export const LIFE_ILLUSTRATIONS = {
  signals: "signal mast arms, heads and phases at mapped OpenStreetMap signals",
  lamps: "street lamps, utility poles and wires, and their light at dusk (Medford maps none)",
  names: "street-name blades (names from OpenStreetMap)",
  vehicles: "parked and moving vehicles and their lights",
  people: "people on the sidewalks",
  stops: "bus stop poles at MBTA stop points",
  transit: "buses and trains on MBTA shapes, signed with the route of the shape (not live positions, not the timetable)",
  fittings: "hydrants, litter bins and bus stop benches",
  track: "rail track along the MBTA line shapes (approximate)",
  kerbside: "kerbside bins, benches, bike racks, newspaper boxes, parking meters and sign posts on shop, office and civic frontage",
};

const NO_TRAFFIC = /^(proposed|construction|raceway|track|busway)$/;
const SERVICE_SKIP = /^(parking_aisle|driveway|drive-through|emergency_access)$/;
const RANK = {motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1, living_street: 0, service: -1};

// A parked car's body seen from above: half its length and half its width, in feet (illustration; the
// largest of the car and truck shapes), and how close the walker comes before the car is left out.
export const BODY_HALF = [8.5, 3.6], BODY_CLEAR = 1.5;
/** Feet from (x, y) to the body of car c (centre c.x, c.y, heading c.h in radians, half length and width `half`); 0 inside. */
export function bodyGap(c, x, y, half = BODY_HALF) {
  const s = Math.sin(c.h), k = Math.cos(c.h), dx = x - c.x, dy = y - c.y;
  const along = Math.abs(dx * s + dy * k) - half[0], across = Math.abs(dx * k - dy * s) - half[1];
  return Math.hypot(Math.max(0, along), Math.max(0, across));
}

// Medford 16fa114d: this is illustrative crowd capacity, not a footfall record.
// Opposite directions on the same physical sidewalk share the limit.
export function sidewalkRoom(people, edge, physicalSide) {
  let here = 0;
  for (const p of people) if (p.e === edge && p.side * p.dir === physicalSide) here++;
  return here < Math.max(2, Math.floor(edge.len / 60));
}

// Medford 179100f4: a pedestrian's offset follows a nearby chord at a bend.
// Keep the reusable scratch object and leave short/degenerate lines to along().
export function walkChord(edge, distance, offset, direction, out = {}) {
  const width = Math.min(14, Math.max(5, Math.abs(offset) * 0.7));
  const a = along(edge, distance - width, out), x = a.x, y = a.y;
  const b = along(edge, distance + width, out), dx = b.x - x, dy = b.y - y, span = Math.hypot(dx, dy);
  if (span <= 1) return null;
  out.dx = (dx / span) * direction;
  out.dy = (dy / span) * direction;
  return out;
}

/** A small deterministic hash in [0, 1). */
export function hash(...v) {
  let n = 2166136261;
  for (const x of v) n = Math.imul(n ^ (Math.round(x * 10) | 0), 16777619) ^ (n >>> 13);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

const lines = g => (typeof g[0] === "number" ? [g] : g);
const cls = tags => String(tags.highway || "").replace(/_link$/, "");

/** Measured polyline in feet: {pts, cum, len}. */
export function measure(pts) {
  const cum = new Float64Array(pts.length / 2);
  for (let k = 1; k < cum.length; k++) cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
  return {pts, cum, len: cum[cum.length - 1] || 0};
}

/** Point, unit direction and segment index at distance s along a measured line. */
export function along(m, s, out = {x: 0, y: 0, dx: 1, dy: 0}) {
  const {pts, cum} = m;
  const n = cum.length;
  s = Math.max(0, Math.min(m.len, s));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / seg;
  const ax = pts[2 * lo], ay = pts[2 * lo + 1], bx = pts[2 * hi], by = pts[2 * hi + 1];
  out.x = ax + (bx - ax) * t;
  out.y = ay + (by - ay) * t;
  out.dx = (bx - ax) / seg;
  out.dy = (by - ay) / seg;
  return out;
}

/**
 * A bus's axles through a turn. The front axle runs on the line at s; the rear axle is pulled after
 * it at the wheelbase, so on a corner of the route the body swings round in a curve and the rear cuts
 * the corner, as a real bus does, rather than pivoting on the polyline's vertex. `rear` is the last
 * rear axle point (null to start); a rear that is not about a wheelbase behind (a new bus, a jump
 * along the route) is placed on the line a straight wheelbase back. Returns {front, rear, heading,
 * steer}: heading radians clockwise from north, steer the front wheels' angle from the body's.
 */
export function trailAxle(line, s, rear, base) {
  const f = along(line, s, {});
  const front = {x: f.x, y: f.y};
  let rx, ry;
  const gap = rear ? Math.hypot(f.x - rear.x, f.y - rear.y) : 0;
  if (rear && gap > base * 0.7 && gap < base * 1.3) {
    rx = f.x - ((f.x - rear.x) / gap) * base;
    ry = f.y - ((f.y - rear.y) / gap) * base;
  } else {
    // Straight back along the line until a wheelbase away.
    let b = s - base;
    const q = {};
    for (let k = 0; k < 4; k++) {
      along(line, b, q);
      const c = Math.hypot(q.x - f.x, q.y - f.y);
      if (Math.abs(c - base) < 0.05 || b <= 0) break;
      b -= base - c;
    }
    along(line, b, q);
    const c = Math.hypot(q.x - f.x, q.y - f.y);
    // Short of the line's start: continue its first segment straight back.
    if (c < base * 0.99) [rx, ry] = [f.x - q.dx * base, f.y - q.dy * base];
    else [rx, ry] = [q.x, q.y];
  }
  const heading = Math.atan2(f.x - rx, f.y - ry);
  let steer = Math.atan2(f.dx, f.dy) - heading;
  steer = Math.atan2(Math.sin(steer), Math.cos(steer));
  return {front, rear: {x: rx, y: ry}, heading, steer};
}

/**
 * Where buses run. `lines` are measured route lines a bus drives along, its body `offset` feet to the
 * right of the line and `half` feet either side of that. Returns hit(x, y, r): true when a body of
 * half-width r centred at (x, y) would overlap that lane anywhere along a line, so a parked car is not
 * left standing where a bus will drive through it.
 */
export function busLane(lines, offset = 5.5, half = 4.25) {
  const g = grid(200), segs = [];
  for (const m of lines)
    for (let k = 1; k < m.cum.length; k++) {
      const ax = m.pts[2 * k - 2], ay = m.pts[2 * k - 1], bx = m.pts[2 * k], by = m.pts[2 * k + 1];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.01) continue;
      const sg = {ax, ay, ux: (bx - ax) / L, uy: (by - ay) / L, L};
      segs.push(sg);
      g.add(sg, Math.min(ax, bx) - 20, Math.min(ay, by) - 20, Math.max(ax, bx) + 20, Math.max(ay, by) + 20);
    }
  return (x, y, r) => {
    let hit = false;
    g.near(x, y, 0, sg => {
      if (hit) return;
      const dx = x - sg.ax, dy = y - sg.ay;
      const t = dx * sg.ux + dy * sg.uy;
      if (t < -r || t > sg.L + r) return;
      // Right of travel: positive.
      const right = dx * sg.uy - dy * sg.ux;
      if (Math.abs(right - offset) < half + r) hit = true;
    });
    return hit;
  };
}

/** A uniform grid of items by their bounding box, for nearby queries. */
export function grid(cell = 250) {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  return {
    add(item, x0, y0, x1 = x0, y1 = y0) {
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
        for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
          const k = key(i, j);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(item);
        }
    },
    near(x, y, r, fn) {
      const seen = new Set();
      for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
        for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++)
          for (const it of cells.get(key(i, j)) || []) {
            if (seen.has(it)) continue;
            seen.add(it);
            fn(it);
          }
    },
  };
}

function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i] / 10, yi = r[i + 1] / 10, xj = r[j] / 10, yj = r[j + 1] / 10;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * The driven street graph from OpenStreetMap street features, split where streets share a vertex.
 * Edges {id, name, cls, rank, width, oneway (1 along, -1 against, 0 both), a, b, ...measure}; nodes {x, y, edges}.
 */
export function driveGraph(streets) {
  const ways = [];
  for (const f of streets) {
    if (f.kind !== "line" || !f.tags) continue;
    const t = f.tags, c = cls(t), width = roadWidth(t);
    if (!(width > 0) || NO_TRAFFIC.test(t.highway) || RANK[c] === undefined) continue;
    if (c === "service" && SERVICE_SKIP.test(t.service || "")) continue;
    if (t.area === "yes") continue;
    const oneway = t.oneway === "yes" || t.oneway === "1" || t.junction === "roundabout" ? 1 : t.oneway === "-1" ? -1 : 0;
    for (const line of lines(f.g)) if (line.length >= 4) ways.push({t, c, width, oneway, line});
  }
  const uses = new Map();
  for (const {line} of ways)
    for (let k = 0; k < line.length; k += 2) {
      const key = line[k] + "," + line[k + 1];
      uses.set(key, (uses.get(key) || 0) + (k === 0 || k === line.length - 2 ? 2 : 1));
    }
  const nodes = [], ids = new Map(), edges = [];
  const node = (x, y) => {
    const key = x + "," + y;
    if (!ids.has(key)) {
      ids.set(key, nodes.length);
      nodes.push({x: x / 10, y: y / 10, edges: []});
    }
    return ids.get(key);
  };
  for (const w of ways) {
    let start = 0;
    for (let k = 2; k < w.line.length; k += 2) {
      const last = k === w.line.length - 2;
      if (!last && uses.get(w.line[k] + "," + w.line[k + 1]) < 2) continue;
      const piece = w.line.slice(start, k + 2);
      start = k;
      const pts = new Float64Array(piece.length);
      for (let i = 0; i < piece.length; i++) pts[i] = piece[i] / 10;
      const m = measure(pts);
      if (m.len < 1) continue;
      const e = {id: edges.length, name: w.t.name || "", cls: w.c, rank: RANK[w.c], width: w.width, oneway: w.oneway,
        lanes: parseInt(w.t.lanes) || 0, a: node(piece[0], piece[1]), b: node(piece[piece.length - 2], piece[piece.length - 1]), ...m};
      edges.push(e);
      nodes[e.a].edges.push(e.id);
      nodes[e.b].edges.push(e.id);
    }
  }
  const index = grid(250);
  for (const e of edges) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < e.pts.length; k += 2) {
      x0 = Math.min(x0, e.pts[k]); x1 = Math.max(x1, e.pts[k]);
      y0 = Math.min(y0, e.pts[k + 1]); y1 = Math.max(y1, e.pts[k + 1]);
    }
    index.add(e, x0, y0, x1, y1);
  }
  return {nodes, edges, index};
}

/** Unit direction leaving node `n` along edge `e`, measured over the first `reach` feet. */
export function leaving(g, e, n, reach = 40) {
  const p = along(e, e.a === n ? Math.min(reach, e.len) : Math.max(0, e.len - reach));
  const o = g.nodes[n];
  const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 1;
  return [dx / d, dy / d];
}

/** Nearest point on any edge within r feet: {e, s, x, y, d} or null. */
export function nearestEdge(g, x, y, r = 40, accept = () => true) {
  let best = null;
  g.index.near(x, y, r, e => {
    if (!accept(e)) return;
    const {pts, cum} = e;
    for (let k = 2; k < pts.length; k += 2) {
      const ax = pts[k - 2], ay = pts[k - 1], dx = pts[k] - ax, dy = pts[k + 1] - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px - x, py - y);
      if (d <= r && (!best || d < best.d)) best = {e, s: cum[k / 2 - 1] + t * Math.sqrt(L2), x: px, y: py, d};
    }
  });
  return best;
}

/** Clusters of points within `r` feet of each other (single link). */
function clusters(points, r) {
  const out = [], used = new Uint8Array(points.length);
  for (let i = 0; i < points.length; i++) {
    if (used[i]) continue;
    const c = [i];
    used[i] = 1;
    for (let k = 0; k < c.length; k++)
      for (let j = 0; j < points.length; j++)
        if (!used[j] && Math.hypot(points[j][0] - points[c[k]][0], points[j][1] - points[c[k]][1]) <= r) {
          used[j] = 1;
          c.push(j);
        }
    out.push(c.map(i => points[i]));
  }
  return out;
}

const JOIN = 40; // feet: junction nodes this close are one intersection
const ARM = 34; // feet: the longest mast arm drawn

/** Mapped signal points grouped by the junction (graph node of three or more legs) within 75 ft of each;
 * points with no junction near are mid-block signals, clustered within 110 ft (node -1). */
function junctionGroups(g, points) {
  const groups = [], lone = [];
  for (const p of points) {
    let best = -1, bd = 75;
    g.nodes.forEach((n, i) => {
      if (n.edges.length < 3 || Math.abs(n.x - p[0]) > bd || Math.abs(n.y - p[1]) > bd) return;
      const d = Math.hypot(n.x - p[0], n.y - p[1]);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best < 0) {
      lone.push(p);
      continue;
    }
    const n = g.nodes[best];
    const same = groups.find(q => Math.hypot(g.nodes[q.node].x - n.x, g.nodes[q.node].y - n.y) <= JOIN);
    if (same) {
      same.pts.push(p);
      // The busiest node stands for the junction.
      if (n.edges.length > g.nodes[same.node].edges.length) same.node = best;
    } else groups.push({node: best, pts: [p]});
  }
  for (const pts of clusters(lone, 110)) groups.push({node: -1, pts});
  return groups;
}

/**
 * Signalised intersections from mapped OpenStreetMap signal points (feet). Each has its centre, the
 * mapped points, and one approach for each street leg that carries traffic toward it:
 * {d: outward unit vector, half: half width, name, cross: the street it meets, group: 0 or 1,
 *  post: [x, y], head: [x, y]}. The approach placement is illustration.
 */
export function signalPlan(g, points, {clear = () => true, walks = null} = {}) {
  const out = [];
  for (const {pts, node} of junctionGroups(g, points)) {
    let C, centre = null;
    const raw = [];
    if (node >= 0) {
      // Each mapped signal belongs to the junction nearest it; a junction drawn as several close nodes
      // (a divided street, a doubled way) is one intersection.
      centre = {i: node};
      C = g.nodes[node];
      g.nodes.forEach((n, i) => {
        if (Math.abs(n.x - C.x) > JOIN || Math.abs(n.y - C.y) > JOIN || Math.hypot(n.x - C.x, n.y - C.y) > JOIN) return;
        for (const id of n.edges) {
          const e = g.edges[id];
          const o = g.nodes[e.a === i ? e.b : e.a];
          // Skip short links inside the junction itself.
          if (Math.hypot(o.x - C.x, o.y - C.y) <= JOIN) continue;
          const [dx, dy] = leaving(g, e, i, 60);
          // Traffic must be able to drive toward the centre along this leg.
          const toward = e.oneway === 0 || (e.oneway === 1 ? e.b === i : e.a === i);
          raw.push({d: [dx, dy], e, toward});
        }
      });
    } else {
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const hit = nearestEdge(g, cx, cy, 60);
      if (!hit) continue;
      C = {x: hit.x, y: hit.y};
      const p = along(hit.e, hit.s);
      for (const s of [1, -1]) raw.push({d: [p.dx * s, p.dy * s], e: hit.e,
        toward: hit.e.oneway === 0 || hit.e.oneway === (s === 1 ? -1 : 1)});
    }
    // Merge legs that point the same way (a divided street, a doubled way).
    const legs = [];
    for (const r of raw) {
      const same = legs.find(l => l.d[0] * r.d[0] + l.d[1] * r.d[1] > Math.cos(Math.PI / 6));
      if (same) {
        same.toward = same.toward || r.toward;
        if (r.e.rank > same.e.rank || (r.e.rank === same.e.rank && r.e.width > same.e.width)) same.e = r.e;
        continue;
      }
      legs.push({...r});
    }
    if (legs.length < 2) continue;
    const axis = legs.reduce((a, l) => (l.e.rank > a.e.rank || (l.e.rank === a.e.rank && l.e.width > a.e.width) ? l : a), legs[0]).d;
    for (const l of legs) l.group = Math.abs(l.d[0] * axis[0] + l.d[1] * axis[1]) > Math.cos(Math.PI / 4) ? 0 : 1;
    const crossHalf = group => Math.max(14, ...legs.filter(l => l.group !== group).map(l => l.e.width / 2));
    const approaches = [];
    for (const l of legs) {
      if (!l.toward) continue;
      const half = l.e.width / 2, t = [-l.d[0], -l.d[1]], r = [t[1], -t[0]];
      const ahead = crossHalf(l.group) + 7;
      const cross = legs.filter(o => o !== l && o.e.name && o.e.name !== l.e.name)
        .sort((a, b) => Math.abs(a.d[0] * l.d[0] + a.d[1] * l.d[1]) - Math.abs(b.d[0] * l.d[0] + b.d[1] * l.d[1]))[0];
      const twoWay = l.e.oneway === 0;
      // The post stands behind the kerb: step it out until it is off every carriageway and clear of the
      // line the walker follows.
      // A wide mapped street or a square may put that corner far off: then search along the leg and across
      // it, nearest first, for a spot on a City sidewalk (where the City maps them).
      let post = null;
      search: for (const back of [0, 8, -8, 16, -16, 26]) {
        for (const out of [4, 5.5, 7, 9, 11, 14, 0, -4, -8, -12, -16]) {
          if (back !== 0 && out > 9) continue;
          const p = [C.x + t[0] * (ahead + back) + r[0] * (half + out), C.y + t[1] * (ahead + back) + r[1] * (half + out)];
          if (Math.hypot(p[0] - C.x, p[1] - C.y) > 85 || onRoad(g, p[0], p[1], -1) || !clear(p[0], p[1])) continue;
          if (walks && (out <= 0 || back !== 0) && !walks.hit(p[0], p[1], 0.5)) continue;
          post = p;
          break search;
        }
      }
      if (!post) {
        // Last, the nearest spot off every carriageway within 45 ft of that corner, on a City sidewalk where
        // the City maps one there.
        const T = [C.x + t[0] * ahead + r[0] * (half + 4), C.y + t[1] * ahead + r[1] * (half + 4)];
        let bd = Infinity;
        for (let dx = -45; dx <= 45; dx += 4.5)
          for (let dy = -45; dy <= 45; dy += 4.5) {
            const d = Math.hypot(dx, dy), x = T[0] + dx, y = T[1] + dy;
            if (d > 45 || d >= bd || Math.hypot(x - C.x, y - C.y) > 85 || onRoad(g, x, y, -1) || !clear(x, y) || (walks && !walks.hit(x, y, 0.5))) continue;
            // Still on the approach's own side of the junction.
            if ((x - C.x) * r[0] + (y - C.y) * r[1] < 0) continue;
            bd = d;
            post = [x, y];
          }
      }
      if (!post) continue;
      // The mast arm reaches square across the approach from its post toward the middle of the lanes it
      // controls, and no further than a real arm (ARM ft): it never spans the street to the far kerb.
      const lane = twoWay ? half * 0.45 : 0;
      const across = (post[0] - C.x) * r[0] + (post[1] - C.y) * r[1];
      const reach = Math.sign(across - lane) * Math.min(Math.abs(across - lane), ARM);
      approaches.push({
        d: l.d, half, name: l.e.name, cross: cross ? cross.e.name : "", group: l.group,
        post,
        head: [post[0] - r[0] * reach, post[1] - r[1] * reach],
        stop: crossHalf(l.group) + 4,
      });
      // On a main street a second head stands on a post at the near corner, before the crosswalk, facing
      // the same traffic (and anyone walking up that street): a post head only, no arm.
      if (l.e.rank < 2) continue;
      near: for (const back of [0, 6, -6, 12]) {
        for (const out of [4, 5.5, 7, 9, 0, -4, -8, -12]) {
          const p = [C.x - t[0] * (ahead + back) + r[0] * (half + out), C.y - t[1] * (ahead + back) + r[1] * (half + out)];
          if (Math.hypot(p[0] - C.x, p[1] - C.y) > 85 || onRoad(g, p[0], p[1], -1) || !clear(p[0], p[1])) continue;
          if (walks && (out <= 0 || back !== 0) && !walks.hit(p[0], p[1], 0.5)) continue;
          if (approaches.some(a => Math.hypot(a.post[0] - p[0], a.post[1] - p[1]) < 14)) continue;
          approaches.push({d: l.d, half, name: l.e.name, cross: cross ? cross.e.name : "", group: l.group,
            post: p, head: [p[0], p[1]], stop: crossHalf(l.group) + 4, nearSide: true});
          break near;
        }
      }
    }
    if (approaches.length) out.push({x: C.x, y: C.y, node: centre ? centre.i : -1, points: pts, approaches});
  }
  return out;
}

/** The phase of a signal group at time t seconds: "green", "yellow" or "red". Illustration. */
export function signalPhase(group, t, offset = 0) {
  const cycle = 56, s = (((t + offset) % cycle) + cycle) % cycle;
  const a = s < 24 ? "green" : s < 28 ? "yellow" : "red";
  const b = s >= 29 && s < 51 ? "green" : s >= 51 && s < 55 ? "yellow" : "red";
  return group === 0 ? a : b;
}

/** True when (x, y) lies inside the illustrated carriageway of any street of the graph. */
export function onRoad(g, x, y, margin = 0.3) {
  let hit = false;
  g.index.near(x, y, 30, e => {
    if (hit) return;
    const {pts} = e, h = e.width / 2 - margin;
    for (let k = 2; k < pts.length && !hit; k += 2) {
      const ax = pts[k - 2], ay = pts[k - 1], dx = pts[k] - ax, dy = pts[k + 1] - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      if (Math.hypot(ax + t * dx - x, ay + t * dy - y) < h) hit = true;
    }
  });
  return hit;
}

/** A lookup of City polygons (driveways, sidewalks; flat tenths rings) by point. */
export const polygonIndex = features => drivewayIndex(features);

/** A lookup of City driveway polygons (flat tenths rings) by point. */
export function drivewayIndex(features) {
  const idx = grid(100);
  for (const f of features || []) {
    if (f.kind === "line" || f.kind === "point") continue;
    for (const r of lines(f.g)) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < r.length; k += 2) {
        x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]);
        y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]);
      }
      idx.add({r, x0: x0 / 10, y0: y0 / 10, x1: x1 / 10, y1: y1 / 10}, x0 / 10, y0 / 10, x1 / 10, y1 / 10);
    }
  }
  return {
    /** True when (x, y) lies within `pad` feet of a driveway's box and inside it or near it. */
    hit(x, y, pad = 0) {
      let found = false;
      idx.near(x, y, pad + 1, d => {
        if (found || x < d.x0 - pad || x > d.x1 + pad || y < d.y0 - pad || y > d.y1 + pad) return;
        if (pad === 0 ? inRing(x, y, d.r) : inRing(x, y, d.r) || [[pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => inRing(x + a, y + b, d.r)))
          found = true;
      });
      return found;
    },
  };
}

/** Points to keep clear of, by a radius each: [[x, y, r], ...] in feet. */
export function clearance(list) {
  const idx = grid(100);
  for (const p of list) idx.add(p, p[0] - p[2], p[1] - p[2], p[0] + p[2], p[1] + p[2]);
  return (x, y) => {
    let hit = false;
    idx.near(x, y, 1, p => (hit = hit || Math.hypot(p[0] - x, p[1] - y) < p[2]));
    return hit;
  };
}

const LAMP_CLASSES = new Set(["primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "trunk"]);
const PARK_CLASSES = new Set(["secondary", "tertiary", "unclassified", "residential", "living_street"]);

/** The kerb on one side of a street (feet from the centreline along the unit normal nx, ny): where the City
 * maps sidewalks, the first sidewalk point out from the centreline, since the drawn road surface reaches
 * that kerb; else the street's illustrated half width. */
function kerbOffset(walks, e, x, y, nx, ny) {
  if (!walks) return e.width / 2;
  let off = Math.max(5, e.width * 0.22);
  for (; off <= e.width / 2 + 16; off += 2) if (walks.hit(x + nx * off, y + ny * off, 0)) break;
  if (off > e.width / 2 + 16) return e.width / 2;
  if (walks.hit(x + nx * (off - 1), y + ny * (off - 1), 0)) off -= 1;
  return off;
}

/**
 * Street lamps [{x, y, u, v, kind, edge}] (u, v the unit vector from the pole toward the street), planned
 * one street at a time on demand: edge(e) for one way, box(x0, y0, x1, y1) for the lamps standing in a box.
 * Main streets get davit lamps on both sides, staggered; side streets wooden utility poles on one side.
 */
export function lampPlanner(g, {avoid = [], drives = null, walks = null, clear: walkClear = () => true} = {}) {
  const clear = clearance(avoid);
  const p = {x: 0, y: 0, dx: 1, dy: 0};
  const junctionClear = (e, n) => {
    const node = g.nodes[n];
    if (node.edges.length < 3) return node.edges.length === 1 ? 6 : 0;
    return Math.max(14, ...node.edges.map(id => g.edges[id].width / 2)) + 12;
  };
  const kerbOff = (e, x, y, nx, ny) => kerbOffset(walks, e, x, y, nx, ny);
  // Lamps are spaced along each side of a street: a pole goes in wherever no pole on the same side stands
  // within the spacing, so a street split into several short ways (a square, a run of junctions) keeps one
  // even line of poles across the splits.
  const lampGrid = new Map();
  const sideTaken = (x, y, u, v, r) => {
    const i = Math.floor(x / 100), j = Math.floor(y / 100);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const l of lampGrid.get(a + "," + b) || [])
          if (Math.hypot(l.x - x, l.y - y) < (l.u * u + l.v * v > 0.3 ? r : 24)) return true;
    return false;
  };
  const lampsAlong = (e, major, lamps) => {
    const spacing = major ? 82 : 110;
    const ends = (e, n) => Math.min(junctionClear(e, n), walks ? 12 : Infinity);
    const s0 = ends(e, e.a), s1 = e.len - ends(e, e.b);
    if (s1 <= s0) return;
    // A main street lights both sides; a side street one side.
    const sides = major ? [1, -1] : [hash(e.id, 7) < 0.5 ? 1 : -1];
    for (const side of sides) {
      for (let s = s0; s <= s1; s += 9) {
        along(e, s, p);
        const nx = p.dy * side, ny = -p.dx * side; // to the right of the line when side = 1
        if (sideTaken(p.x + nx * e.width / 2, p.y + ny * e.width / 2, -nx, -ny, spacing)) continue;
        const kerb = kerbOff(e, p.x, p.y, nx, ny);
        const off = kerb + (major ? 2.2 : 2.6);
        const x = p.x + nx * off, y = p.y + ny * off;
        if (clear(x, y) || (drives && drives.hit(x, y, 2)) || !walkClear(x, y)) continue;
        // Off every other carriageway, unless the City maps a sidewalk right there.
        if (walks ? !walks.hit(x, y, 0.3) && onRoad(g, x, y, -1) : onRoad(g, x, y, -1)) continue;
        if (sideTaken(x, y, -nx, -ny, spacing)) continue;
        const lamp = {x, y, u: -nx, v: -ny, kind: major ? "davit" : "utility", edge: e.id};
        lamps.push(lamp);
        const key = Math.floor(x / 100) + "," + Math.floor(y / 100);
        if (!lampGrid.has(key)) lampGrid.set(key, []);
        lampGrid.get(key).push(lamp);
      }
    }
  };
  const cache = new Map();
  const edge = e => {
    if (!cache.has(e.id)) {
      const out = [];
      if (LAMP_CLASSES.has(e.cls) && e.len > 30) lampsAlong(e, e.rank >= 3, out);
      cache.set(e.id, out);
    }
    return cache.get(e.id);
  };
  return {
    edge,
    box(x0, y0, x1, y1) {
      const out = [];
      g.index.near((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 60, e => {
        for (const l of edge(e)) if (l.x >= x0 && l.x < x1 && l.y >= y0 && l.y < y1) out.push(l);
      });
      return out;
    },
  };
}

/**
 * Static street furniture along the graph: lamps [{x, y, u, v, kind}] (u, v the unit vector from the
 * pole toward the street), parked cars [{x, y, h (heading, radians clockwise from north), seed}] and name
 * blades [{x, y, names: [a, b], angle}]. `avoid` lists [x, y, r] points to keep clear (crossings,
 * signals, stops); `drives` is a drivewayIndex.
 */
export function furniturePlan(g, {avoid = [], drives = null, signals = [], walks = null, clear: walkClear = () => true, lamps: withLamps = true} = {}) {
  const parked = [], names = [];
  const lamper = withLamps ? lampPlanner(g, {avoid, drives, walks, clear: walkClear}) : null;
  const lamps = [];
  const clear = clearance(avoid);
  const signalAt = clearance(signals.map(s => [s.x, s.y, 120]));
  const p = {x: 0, y: 0, dx: 1, dy: 0};
  const junctionClear = (e, n) => {
    const node = g.nodes[n];
    if (node.edges.length < 3) return node.edges.length === 1 ? 6 : 0;
    return Math.max(14, ...node.edges.map(id => g.edges[id].width / 2)) + 12;
  };
  for (const e of g.edges) {
    const major = e.rank >= 3;
    // Lamps: davit lamps on both sides of a main street, wooden utility poles on one side of a side street.
    if (lamper) lamps.push(...lamper.edge(e));
    // Parked cars along the kerb.
    if (PARK_CLASSES.has(e.cls) && e.width >= 22 && e.len > 40) {
      const both = e.width >= 30 && !e.oneway;
      // On a one-way street park on the right; on a two-way street on one side or, when wide, both.
      const sides = both ? [1, -1] : e.oneway ? [e.oneway] : [hash(e.id, 11) < 0.5 ? 1 : -1];
      const s0 = junctionClear(e, e.a) + 12, s1 = e.len - junctionClear(e, e.b) - 12;
      for (const side of sides) {
        const busy = e.rank >= 2 ? 0.62 : 0.48;
        for (let s = s0 + 11; s < s1 - 9; s += 21.5) {
          if (hash(e.id, s, side) > busy) continue;
          along(e, s, p);
          const nx = p.dy * side, ny = -p.dx * side;
          // Against the kerb the lamps and poles use: where the City maps a sidewalk, its edge, else the
          // street's illustrated half width. A street narrower than its class width keeps its cars off the
          // sidewalk, and the poles standing just past that kerb.
          const kerb = kerbOffset(walks, e, p.x, p.y, nx, ny);
          const off = kerb - 3.9;
          if (off < 7) continue;
          const x = p.x + nx * off, y = p.y + ny * off;
          if (clear(x, y) || signalAt(x, y)) continue;
          if (walks && walks.hit(x, y, 3.2)) continue;
          // Keep the kerb in front of a City driveway clear.
          const kx = p.x + nx * (kerb + 1.5), ky = p.y + ny * (kerb + 1.5);
          if (drives && (drives.hit(kx, ky, 6) || drives.hit(x, y, 4))) continue;
          // The kerb must not be another carriageway (a median of a divided street).
          if (onRoad(g, kx + nx * 2, ky + ny * 2, -0.5)) continue;
          // Park facing the direction of travel on that side.
          const dir = side === 1 ? 1 : -1;
          const h = Math.atan2(p.dx * dir, p.dy * dir) + (hash(e.id, s, 5) - 0.5) * 0.03;
          parked.push({x, y, h, seed: Math.floor(hash(e.id, s, side, 9) * 1e6)});
        }
      }
    }
  }
  // Name blades at junctions where differently named streets meet.
  g.nodes.forEach((n, i) => {
    if (n.edges.length < 3) return;
    const named = [...new Set(n.edges.map(id => g.edges[id]).filter(e => e.name && e.rank >= 0).map(e => e.name))];
    if (named.length < 2 || signalAt(n.x, n.y)) return;
    const es = n.edges.map(id => g.edges[id]);
    const a = es.find(e => e.name === named[0]), b = es.find(e => e.name === named[1]);
    const [ax, ay] = leaving(g, a, i), [bx, by] = leaving(g, b, i);
    // The corner between the two streets, out past both kerbs.
    let cx = ax + bx, cy = ay + by;
    const cl = Math.hypot(cx, cy);
    if (cl < 0.2) {
      cx = -ay;
      cy = ax;
    } else {
      cx /= cl;
      cy /= cl;
    }
    const off = Math.max(a.width, b.width) / 2 + 5;
    const sin = Math.abs(ax * by - ay * bx) || 1;
    const k0 = Math.min(off / Math.max(0.5, sin), off * 1.8);
    // Out past the kerb of a flared or skewed corner when the first spot is still carriageway.
    let x = 0, y = 0, ok = false;
    for (const k of [k0, k0 * 1.25, k0 * 1.55]) {
      x = n.x + cx * k;
      y = n.y + cy * k;
      if (!onRoad(g, x, y, -1)) {
        ok = true;
        break;
      }
    }
    if (!ok || clear(x, y) || (drives && drives.hit(x, y, 1)) || !walkClear(x, y)) return;
    names.push({x, y, names: [named[0], named[1]], dirs: [[ax, ay], [bx, by]]});
  });
  // Hydrants: one a block side near its start and one every 330 ft after, at the kerb (illustration).
  // Litter bins at the corners of signalised junctions (illustration).
  const fittings = [];
  for (const e of g.edges) {
    if (e.rank < 1 || e.rank > 4 || e.len < 60) continue;
    const s0 = junctionClear(e, e.a) + 6, s1 = e.len - junctionClear(e, e.b) - 6;
    const side = hash(e.id, 21) < 0.5 ? 1 : -1;
    for (let s = s0 + 4 * hash(e.id, 23); s < s1; s += 330) {
      along(e, s, p);
      const nx = p.dy * side, ny = -p.dx * side, off = e.width / 2 + 1.6;
      const x = p.x + nx * off, y = p.y + ny * off;
      if (clear(x, y) || (drives && drives.hit(x, y, 3)) || onRoad(g, x, y, -0.8) || (walks && !walks.hit(x, y, 2.5)) || !walkClear(x, y)) continue;
      fittings.push({kind: "hydrant", x, y, axis: Math.atan2(-ny, -nx)});
    }
  }
  for (const sg of signals)
    for (const a of sg.approaches) {
      const t = [-a.d[0], -a.d[1]];
      const x = a.post[0] - t[0] * 5 + t[1] * 1.5, y = a.post[1] - t[1] * 5 - t[0] * 1.5;
      if (onRoad(g, x, y, -0.8) || (drives && drives.hit(x, y, 1)) || (walks && !walks.hit(x, y, 2.5)) || !walkClear(x, y)) continue;
      fittings.push({kind: "bin", x, y, axis: Math.atan2(a.d[1], a.d[0])});
    }
  return {lamps, parked, names, fittings};
}

/**
 * Parked cars in the parking stalls the City paints. `ticks` are the City's short road-paint lines
 * ([x0, y0, x1, y1] feet): a stall line runs square to the kerb, about 7 ft long, and the stalls of a
 * block side are the gaps between consecutive lines. A car (illustration) stands in most stalls, facing
 * the traffic on its side. Returns [{x, y, h, seed}] like furniturePlan's parked list.
 */
export function stallPlan(g, ticks, {fill = 0.85} = {}) {
  const marks = [], angled = [];
  const p = {x: 0, y: 0, dx: 1, dy: 0};
  for (const [x0, y0, x1, y1] of ticks) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 5.5 || len > 22) continue;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const hit = nearestEdge(g, mx, my, 70, e => e.rank >= 1);
    if (!hit) continue;
    along(hit.e, hit.s, p);
    const lat = (mx - p.x) * p.dy - (my - p.y) * p.dx; // right of the edge's a-to-b direction: > 0
    if (Math.abs(lat) < 8) continue;
    const cos = Math.abs(((x1 - x0) * p.dx + (y1 - y0) * p.dy) / len);
    // Square to the street, and out at the kerb side of it, not a lane line down the middle: a parallel
    // stall's end mark.
    if (len <= 9.5 && cos <= 0.35) {
      marks.push({x: mx, y: my, dx: p.dx, dy: p.dy, e: hit.e, side: Math.sign(lat)});
      continue;
    }
    // A long line at an angle to the street, out at the kerb: the side of an angled stall.
    if (len >= 12 && cos > 0.3 && cos < 0.95) {
      // Pointing in toward the kerb, the way a car noses into the stall.
      let ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      if ((ux * p.dy - uy * p.dx) * Math.sign(lat) < 0) {
        ux = -ux;
        uy = -uy;
      }
      angled.push({x: mx, y: my, ux, uy, dx: p.dx, dy: p.dy});
    }
  }
  // A stall is the gap between a line and the next one along the kerb (the edge it falls on may change
  // between them).
  const idx = grid(60);
  for (const m of marks) idx.add(m, m.x, m.y, m.x, m.y);
  const out = [];
  for (const m of marks) {
    let next = null, best = Infinity;
    idx.near(m.x, m.y, 28, o => {
      if (o === m) return;
      const fwd = (o.x - m.x) * m.dx + (o.y - m.y) * m.dy, off = Math.abs((o.x - m.x) * m.dy - (o.y - m.y) * m.dx);
      if (fwd >= 16 && fwd <= 27 && off < 4 && Math.abs(o.dx * m.dx + o.dy * m.dy) > 0.9 && fwd < best) {
        best = fwd;
        next = o;
      }
    });
    if (!next || hash(Math.round(m.x), Math.round(m.y), 31) > fill) continue;
    const x = (m.x + next.x) / 2, y = (m.y + next.y) / 2, e = m.e;
    // A line the City drew twice makes one stall.
    if (out.some(o => Math.abs(o.x - x) < 6 && Math.abs(o.y - y) < 6)) continue;
    // Facing the way traffic runs on that side (on the right of a one-way street, its own way).
    const dir = e.oneway ? e.oneway : m.side > 0 ? 1 : -1;
    out.push({x, y, h: Math.atan2(m.dx * dir, m.dy * dir) + (hash(x, y, 5) - 0.5) * 0.03, seed: Math.floor(hash(x, y, 9) * 1e6), stall: true});
  }
  // An angled stall is the gap between two of its side lines, about a car's width apart along the kerb
  // and drawn the same way. The car sits between them, nose to the kerb, along the lines.
  const aidx = grid(60);
  for (const m of angled) aidx.add(m, m.x, m.y, m.x, m.y);
  for (const m of angled) {
    let next = null, best = Infinity;
    aidx.near(m.x, m.y, 20, o => {
      if (o === m) return;
      const fwd = (o.x - m.x) * m.dx + (o.y - m.y) * m.dy, off = Math.abs((o.x - m.x) * m.dy - (o.y - m.y) * m.dx);
      if (fwd >= 7 && fwd <= 16 && off < 4 && o.ux * m.ux + o.uy * m.uy > 0.95 && fwd < best) {
        best = fwd;
        next = o;
      }
    });
    if (!next || hash(Math.round(m.x), Math.round(m.y), 31) > fill) continue;
    // The car's middle a little toward the kerb from the lines' middles: its nose near the line ends.
    const x = (m.x + next.x) / 2 + m.ux * 0.8, y = (m.y + next.y) / 2 + m.uy * 0.8;
    if (out.some(o => Math.abs(o.x - x) < 5 && Math.abs(o.y - y) < 5)) continue;
    out.push({x, y, h: Math.atan2(m.ux, m.uy) + (hash(x, y, 5) - 0.5) * 0.04, seed: Math.floor(hash(x, y, 9) * 1e6), stall: true, angled: true});
  }
  return out;
}

/**
 * Shop frontage: the street sides that shop and office structures face. `outlines` are rings of
 * [x, y, x, y, ...] in feet, one or more per structure. A block side (an edge of the street graph,
 * one side) with any 20 ft of such an outline within 35 ft of its kerb is shop frontage. Returns a Map from
 * edge id * 2 + (side > 0) to {e, side, spans: [[s0, s1], ...]}. Illustration input: the use class
 * comes from the assessor record; the frontage it implies is drawn, not recorded.
 */
export function frontage(g, outlines, out = new Map()) {
  const p = {x: 0, y: 0, dx: 1, dy: 0};
  for (const r of outlines)
    for (let k = 0; k + 3 < r.length; k += 2) {
      const ax = r[k], ay = r[k + 1], bx = r[k + 2], by = r[k + 3], L = Math.hypot(bx - ax, by - ay);
      for (let t = 10; t < L; t += 20) {
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        const hit = nearestEdge(g, x, y, 75, e => e.rank >= 1 && e.rank <= 4);
        if (!hit || Math.hypot(hit.x - x, hit.y - y) - hit.e.width / 2 > 35) continue;
        along(hit.e, hit.s, p);
        const side = p.dy * (x - hit.x) - p.dx * (y - hit.y) >= 0 ? 1 : -1;
        const key = hit.e.id * 2 + (side > 0 ? 1 : 0);
        if (!out.has(key)) out.set(key, {e: hit.e, side, spans: []});
        // A shop on a block marks that whole block side: the street outside a shop is a shopping street.
        if (!out.get(key).spans.length) out.get(key).spans.push([0, hit.e.len]);
      }
    }
  return out;
}

const KERBSIDE = ["bin", "meter", "rack", "newsbox", "bench", "meter", "sign", "rack", "meter", "bin", "newsbox", "bench"];

/**
 * Kerbside furniture along shop frontage, one piece every 26 ft or so in the strip behind the kerb:
 * bins, benches, bike racks, newspaper boxes, parking meters and sign posts (illustration). `taken`
 * is a Set of slot keys already filled, so neighbouring tiles never place the same slot twice.
 */
export function kerbsidePlan(g, sides, {avoid = [], drives = null, walks = null, clear: walkClear = () => true, taken = new Set(), added = []} = {}) {
  const items = [], clear = clearance(avoid), p = {x: 0, y: 0, dx: 1, dy: 0};
  const STEP = 26;
  for (const {e, side, spans} of sides) {
    const nodeClear = n => {
      const node = g.nodes[n];
      if (node.edges.length < 3) return 4;
      // Where the City maps the sidewalks the corner is found from them (crossings are kept clear anyway).
      return Math.min(walks ? 14 : Infinity, Math.max(14, ...node.edges.map(id => g.edges[id].width / 2)) + 8);
    };
    const lo = nodeClear(e.a), hi = e.len - nodeClear(e.b);
    for (const [a, b] of spans)
      for (let k = Math.ceil(Math.max(a, lo) / STEP); k * STEP <= Math.min(b, hi); k++) {
        const slot = e.id + ":" + side + ":" + k;
        if (taken.has(slot)) continue;
        taken.add(slot);
        added.push(slot);
        const kind = KERBSIDE[Math.floor(hash(e.id, k, side, 31) * KERBSIDE.length)];
        // Every slot a little off the grid, so a block does not read as a fence.
        along(e, k * STEP + (hash(e.id, k, 33) - 0.5) * 8, p);
        const nx = p.dy * side, ny = -p.dx * side;
        // The mapped width and the City kerb differ by a few feet: take the first spot behind the
        // drawn carriageway that is on the City sidewalk.
        const lead = kind === "meter" || kind === "sign" ? 1.4 : 2.3;
        const kerb = kerbOffset(walks, e, p.x, p.y, nx, ny);
        let x = 0, y = 0, found = false;
        for (const extra of [0, 1.5, 3, 4.5, 6.5, 9, 12]) {
          const off = kerb + lead + extra;
          x = p.x + nx * off;
          y = p.y + ny * off;
          if (walks ? !walks.hit(x, y, 0.5) || (!walks.hit(x, y, 0) && onRoad(g, x, y, -0.8)) : onRoad(g, x, y, -0.8)) continue;
          found = true;
          break;
        }
        if (!found || clear(x, y) || (drives && drives.hit(x, y, 2)) || !walkClear(x, y)) continue;
        // axis: the direction along the kerb; benches and boxes face the walk, away from the street.
        items.push({kind, x, y, axis: Math.atan2(p.dy, p.dx), u: -nx, v: -ny, seed: Math.floor(hash(e.id, k, side, 35) * 1e6)});
      }
  }
  return items;
}

/** Bucket items with {x, y} by 1,000 ft tile key. */
export function byTile(items, key) {
  const out = new Map();
  for (const it of items) {
    const k = key(it.x, it.y);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(it);
  }
  return out;
}

/** Shorten a street name for a blade: "Salem Street" -> "Salem St". */
export function bladeName(name) {
  return String(name)
    .replace(/\bStreet$/, "St").replace(/\bAvenue$/, "Ave").replace(/\bRoad$/, "Rd").replace(/\bPlace$/, "Pl")
    .replace(/\bParkway$/, "Pkwy").replace(/\bSquare$/, "Sq").replace(/\bTerrace$/, "Ter").replace(/\bCourt$/, "Ct")
    .replace(/\bBoulevard$/, "Blvd").replace(/\bHighway$/, "Hwy").replace(/\bDrive$/, "Dr").replace(/\bLane$/, "Ln");
}
