// Pure helpers for the Medford Walk: terrain, tiles, the address bar and point lookups.
// No DOM and no three.js, so Node tests can load them directly.

export const TILE_FT = 1000;
export const EYE_FT = 5.5;
export const SLAB_FT = 1.5;

/** A terrain sampler over data/medford/layers/terrain.json. Heights in feet NAVD88. */
export function terrain(json) {
  const g = json.grid;
  const rows = json.values.length, cols = json.values[0].length;
  const v = new Float32Array(rows * cols);
  json.values.forEach((row, r) => row.forEach((x, c) => (v[r * cols + c] = x / 10)));
  const at = (c, r) => v[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
  /** Ground height at a point in local feet, bilinear between grid posts, clamped at the edge. */
  function height(x, y) {
    const fc = (x - g.west) / g.step, fr = (g.north - y) / g.step;
    const c = Math.floor(fc), r = Math.floor(fr), tc = fc - c, tr = fr - r;
    const a = at(c, r), b = at(c + 1, r), d = at(c, r + 1), e = at(c + 1, r + 1);
    return a * (1 - tc) * (1 - tr) + b * tc * (1 - tr) + d * (1 - tc) * tr + e * tc * tr;
  }
  /**
   * Height of the drawn ground mesh at a point. Cells use the declared diagonal, or the upstream
   * south-west to north-east default, as groundMesh builds them. Overlays and the walker use this,
   * so they sit exactly on the drawn surface.
   */
  function surface(x, y) {
    if (g.diagonal === "nw-se") {
      const fc = Math.max(0, Math.min(cols - 1.0000001, (x - g.west) / g.step));
      const fr = Math.max(0, Math.min(rows - 1.0000001, (g.north - y) / g.step));
      const c = Math.floor(fc), r = Math.floor(fr), u = fc - c, w = fr - r;
      const a = at(c,r), b = at(c+1,r), d = at(c,r+1), e = at(c+1,r+1);
      return u >= w ? a + u*(b-a) + w*(e-b) : a + w*(d-a) + u*(e-d);
    }
    const fc = (x - g.west) / g.step, fs = (y - g.north) / g.step;
    const c = Math.floor(fc), s = Math.floor(fs);
    const u = fc - c, w = fs - s;
    const r = -s; // the post row of the cell's south edge, counted south from the north edge
    const za = at(c, r), zb = at(c + 1, r), zc = at(c, r - 1), zd = at(c + 1, r - 1);
    return u >= w ? za + u * (zb - za) + w * (zd - zb) : za + w * (zc - za) + u * (zd - zc);
  }
  const bounds = {west: g.west, north: g.north, east: g.west + (cols - 1) * g.step, south: g.north - (rows - 1) * g.step};
  surface.grid = g;
  return {height, surface, diagonal: g.diagonal, step: g.step, west: g.west, north: g.north, bounds, min: json.min_ft, max: json.max_ft};
}

export const tileOf = (x, y) => [Math.floor(x / TILE_FT), Math.floor(y / TILE_FT)];
export const tileKey = (i, j) => i + "_" + j;

/** Tiles whose square comes within r feet of (x, y), nearest first. */
export function tilesNear(x, y, r) {
  const out = [];
  const [i0, j0] = tileOf(x - r, y - r), [i1, j1] = tileOf(x + r, y + r);
  for (let i = i0; i <= i1; i++)
    for (let j = j0; j <= j1; j++) {
      const dx = Math.max(i * TILE_FT - x, 0, x - (i + 1) * TILE_FT);
      const dy = Math.max(j * TILE_FT - y, 0, y - (j + 1) * TILE_FT);
      const d = Math.hypot(dx, dy);
      if (d <= r) out.push({i, j, key: tileKey(i, j), d});
    }
  return out.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
}

const MODES = ["illustrated", "geometry"];

/** View state from location.search and location.hash. Hash: #east,north,heading in local feet and degrees. */
/** A spot to face from the nearest street, from the parcel map's and atlas's "Open in the Walk" links:
 * #to=x,y in local feet. Returns {x, y} or null. */
export function readTarget(hash) {
  const m = /^#?to=(-?[\d.]+),(-?[\d.]+)$/.exec(String(hash || ""));
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? {x, y} : null;
}

export function readState(search, hash, places, start = {place: "medford-square", heading_deg: 0}) {
  const q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const mode = MODES.includes(q.get("mode")) ? q.get("mode") : "illustrated";
  const city = q.get("city") !== "0";
  const parts = String(hash || "").replace(/^#/, "").split(",").map(Number);
  const first = places.find(p => p.key === start.place) || places[0];
  let view = {x: first.point[0] / 10, y: first.point[1] / 10, heading: start.heading_deg || 0, place: first.key};
  const named = places.find(p => "#" + p.key === hash);
  const target = readTarget(hash);
  if (named) view = {x: named.point[0] / 10, y: named.point[1] / 10, heading: 0, place: named.key};
  // Load around the spot; the start moves to the nearest street once the streets are in.
  else if (target) view = {x: target.x, y: target.y, heading: 0, place: null};
  else if (parts.length >= 2 && parts.slice(0, 2).every(Number.isFinite)) {
    view = {x: parts[0], y: parts[1], heading: Number.isFinite(parts[2]) ? ((parts[2] % 360) + 360) % 360 : 0, place: null};
  }
  return {mode, city, ...view};
}

/** The address for a view: query keeps the mode and the City switch, the hash keeps position and heading. */
export function writeState(s) {
  const q = new URLSearchParams();
  if (s.mode !== "illustrated") q.set("mode", s.mode);
  if (!s.city) q.set("city", "0");
  // --- light.mjs: keep a chosen light look in the link ---
  if (s.light && s.light !== "springAfterRain") q.set("light", s.light);
  // --- end light.mjs ---
  // --- movement.mjs [gauntlet feel r4]: keep the pace and the Rooftops view in the link ---
  if (s.pace && s.pace !== 1) q.set("pace", s.pace);
  if (s.view === "roof") q.set("view", "roof");
  // --- end movement.mjs ---
  const qs = q.toString();
  const h = ((Math.round(s.heading) % 360) + 360) % 360;
  return (qs ? "?" + qs : "") + "#" + s.x.toFixed(1) + "," + s.y.toFixed(1) + "," + h;
}

/** Even-odd point in rings given as flat [x0, y0, x1, y1, ...] lists. */
export function inRings(x, y, rings) {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** Parcels of a walk tile that hold a point in tenths of a foot. A parcel cut at tile edges is one entry. */
export function parcelsAt(tile, x10, y10) {
  return tile.p.filter(p => p[3].some(poly => inRings(x10, y10, poly)));
}

/** source_row -> height in feet from data/medford/city/heights.csv. Rows with no height are left out. */
export function parseHeights(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(",");
  const row = head.indexOf("source_row"), h = head.indexOf("height_ft"), id = head.indexOf("struct_id");
  const out = new Map();
  for (let n = 1; n < lines.length; n++) {
    const f = lines[n].split(",");
    if (f[h] !== "" && Number(f[h]) > 0) out.set(Number(f[row]), {ft: Number(f[h]), struct: f[id]});
  }
  return out;
}

/** The City tree inventory as plain records, without the free-text fields. */
export function treeRecords(json) {
  const F = json.fields, S = json.strings;
  const col = name => F.indexOf(name);
  const [id, e, n, cn, dbh] = ["OBJECTID", "east", "north", "Common_Name", "Diameter_at_Breast_Height"].map(col);
  return json.trees.map(t => {
    const name = t[cn] == null ? "" : S[t[cn]];
    const kind = /^vacant site/i.test(name) ? "vacant" : /^stump/i.test(name) ? "stump" : "tree";
    // Diameter at breast height in inches as the City records it; 0 when not recorded.
    return {id: t[id], x: t[e] / 10, y: t[n] / 10, name, kind, dbh: dbh >= 0 && t[dbh] > 0 ? t[dbh] : 0};
  });
}

/** Bucket features into walk tiles by bounding box. Each feature is {g: rings or lines in tenths, ...}. */
export function bucket(features, into, layer) {
  for (const f of features) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const lines = typeof f.g[0] === "number" ? [f.g] : f.g;
    for (const l of lines)
      for (let k = 0; k < l.length; k += 2) {
        if (l[k] < x0) x0 = l[k];
        if (l[k] > x1) x1 = l[k];
        if (l[k + 1] < y0) y0 = l[k + 1];
        if (l[k + 1] > y1) y1 = l[k + 1];
      }
    const [i0, j0] = tileOf(x0 / 10, y0 / 10), [i1, j1] = tileOf(x1 / 10, y1 / 10);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = tileKey(i, j);
        if (!into.has(k)) into.set(k, []);
        into.get(k).push({layer, f});
      }
  }
  return into;
}

/** Index of the building a triangle belongs to, from the first triangle of each building. */
export function rangeIndex(starts, tri) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= tri) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Median and 95th percentile of a list of frame times in milliseconds. */
export function frameStats(times) {
  if (!times.length) return {frames: 0, median: null, p95: null};
  const s = [...times].sort((a, b) => a - b);
  const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {frames: s.length, median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2)};
}

/**
 * Whether a walker of radius r at (x, y) in feet touches a structure. `structures` are records with
 * `bbox` [x0, y0, x1, y1] in feet and `rings` as polygons of flat rings in tenths of a foot.
 */
export function blocked(x, y, r, structures) {
  const x10 = x * 10, y10 = y * 10, r10 = r * 10;
  for (const s of structures) {
    const b = s.bbox;
    if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
    for (const poly of s.rings) {
      if (inRings(x10, y10, poly)) return s;
      for (const ring of poly)
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const ax = ring[j], ay = ring[j + 1], dx = ring[i] - ax, dy = ring[i + 1] - ay;
          const t = Math.max(0, Math.min(1, ((x10 - ax) * dx + (y10 - ay) * dy) / (dx * dx + dy * dy || 1)));
          if (Math.hypot(ax + t * dx - x10, ay + t * dy - y10) < r10) return s;
        }
    }
  }
  return null;
}

/** Move from (x, y) by (dx, dy), sliding along a structure instead of entering it. */
export function step(x, y, dx, dy, r, structures) {
  if (blocked(x, y, r, structures)) return [x + dx, y + dy]; // already inside one: let the walker out
  if (!blocked(x + dx, y + dy, r, structures)) return [x + dx, y + dy];
  if (!blocked(x + dx, y, r, structures)) return [x + dx, y];
  if (!blocked(x, y + dy, r, structures)) return [x, y + dy];
  return [x, y];
}
