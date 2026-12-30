// Vector ground near the camera: every mapped line, point and area of a tile as triangles lying on
// the drawn terrain. Each shape is cut to the two triangles of each terrain cell it crosses,
// so every vertex lies in the plane of the ground triangle under it and edges stay sharp at eye height.
// Pure: `triangulate(contour, holes)` (THREE.ShapeUtils.triangulateShape) and `toRGBA` are passed in.
import {TILE_FT} from "./geo.mjs";
import {roadWidth} from "./style.mjs";

/** Clip a ring (array of [x, y]) to a convex counter-clockwise polygon. Sutherland-Hodgman. */
export function clipRing(ring, convex) {
  let out = ring;
  for (let e = 0; e < convex.length && out.length; e++) {
    const [ax, ay] = convex[e], [bx, by] = convex[(e + 1) % convex.length];
    const side = p => (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax);
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const p = input[k], q = input[(k + 1) % input.length];
      const sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return out.length >= 3 ? out : [];
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}

function inside(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const pts = flat => {
  const r = [];
  for (let k = 0; k < flat.length; k += 2) r.push([flat[k] / 10, flat[k + 1] / 10]);
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
  return r;
};

/** Even-odd rings (flat, tenths) as polygons [outer, ...holes] in feet. */
export function polygons(rings) {
  const rs = rings.map(pts).filter(r => r.length >= 3);
  if (rs.length < 2) return rs.map(r => [r]);
  const depth = rs.map((r, i) => rs.reduce((d, o, j) => d + (j !== i && inside(r[0][0], r[0][1], o) ? 1 : 0), 0));
  const outers = rs.map((r, i) => (depth[i] % 2 ? null : [r])).filter(Boolean);
  rs.forEach((r, i) => {
    if (depth[i] % 2 === 0) return;
    const host = outers.find(o => inside(r[0][0], r[0][1], o[0]));
    if (host) host.push(r);
  });
  return outers;
}

function octagon(x, y, r) {
  const o = [];
  for (let k = 0; k < 8; k++) o.push([x + r * Math.cos((k * Math.PI) / 4), y + r * Math.sin((k * Math.PI) / 4)]);
  return o;
}

/** A line (flat tenths) as quads and round-ish joins of width w feet. */
export function ribbon(flat, w) {
  const p = pts(flat), out = [], h = w / 2;
  for (let k = 1; k < p.length; k++) {
    const [x0, y0] = p[k - 1], [x1, y1] = p[k];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) continue;
    const nx = (-(y1 - y0) / len) * h, ny = ((x1 - x0) / len) * h;
    out.push([[[x0 + nx, y0 + ny], [x0 - nx, y0 - ny], [x1 - nx, y1 - ny], [x1 + nx, y1 + ny]]]);
    if (k < p.length - 1 && w > 1.5) out.push([octagon(x1, y1, h)]);
  }
  return out;
}

const asLines = g => (typeof g[0] === "number" ? [g] : g);

/** The polygons (in feet) one style pass draws for one feature. */
export function shapesOf(pass, f, tile) {
  const w = pass.width || 1;
  switch (pass.kind) {
    case "fill":
      return polygons(asLines(f.g));
    case "outline":
      return asLines(f.g).flatMap(r => ribbon([...r, r[0], r[1]], w));
    case "line":
      return asLines(f.g).flatMap(l => ribbon(l, w));
    case "road":
      return asLines(f.g).flatMap(l => ribbon(l, roadWidth(f.tags)));
    case "dot":
      return [[octagon(f.g[0] / 10, f.g[1] / 10, pass.radius)]];
    case "ring":
      return [[octagon(f.g[0] / 10, f.g[1] / 10, pass.radius + w / 2), octagon(f.g[0] / 10, f.g[1] / 10, Math.max(0.1, pass.radius - w / 2)).reverse()]];
    case "lot": {
      const out = [], lo = [tile[0] * TILE_FT * 10, tile[1] * TILE_FT * 10];
      const hi = [lo[0] + TILE_FT * 10, lo[1] + TILE_FT * 10];
      for (const poly of f[3])
        for (const r of poly)
          for (let k = 0, m = r.length - 2; k < r.length; m = k, k += 2) {
            const ax = r[m], ay = r[m + 1], bx = r[k], by = r[k + 1];
            if ((ax === bx && (ax <= lo[0] || ax >= hi[0])) || (ay === by && (ay <= lo[1] || ay >= hi[1]))) continue;
            out.push(...ribbon([ax, ay, bx, by], w));
          }
      return out;
    }
  }
  return [];
}

/**
 * Triangles for one tile. `items` is the tile's bucket, `parcels` the walk tile's parcel parts.
 * Returns {position, color, passes, kerbs}: flat arrays (three.js y up, z = -north), the passes drawn,
 * and kerb faces for passes with `raise` (illustrated sidewalks).
 */
export function drapeTile(i, j, items, parcels, style, ground, triangulate, toRGBA) {
  const step = ground.step;
  const x0 = i * TILE_FT, y0 = j * TILE_FT, n = Math.round(TILE_FT / step);
  const position = [], color = [], kerbs = [], passes = [];
  const byLayer = new Map();
  for (const it of items || []) {
    if (!byLayer.has(it.layer)) byLayer.set(it.layer, []);
    byLayer.get(it.layer).push(it.f);
  }
  style.passes.forEach((pass, order) => {
    let feats = pass.layer === "massgis:parcels" ? parcels || [] : byLayer.get(pass.layer) || [];
    if (pass.filter) feats = feats.filter(pass.filter);
    if (!feats.length) return;
    const rgba = toRGBA(pass.color);
    const lift = 0.04 + order * 0.004 + (pass.raise || 0);
    let tris = 0;
    for (const f of feats) {
      for (const poly of shapesOf(pass, f, [i, j])) {
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (const [x, y] of poly[0]) {
          bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
        }
        const c0 = Math.max(0, Math.floor((bx0 - x0) / step)), c1 = Math.min(n - 1, Math.floor((bx1 - x0) / step));
        const r0 = Math.max(0, Math.floor((by0 - y0) / step)), r1 = Math.min(n - 1, Math.floor((by1 - y0) / step));
        for (let c = c0; c <= c1; c++)
          for (let r = r0; r <= r1; r++) {
            const ax = x0 + c * step, ay = y0 + r * step, bx = ax + step, by = ay + step;
            const triangles = ground.diagonal === "nw-se"
              ? [[[ax, ay], [bx, ay], [ax, by]], [[bx, ay], [bx, by], [ax, by]]]
              : [[[ax, ay], [bx, ay], [bx, by]], [[ax, ay], [bx, by], [ax, by]]];
            for (const tri of triangles) {
              const outer = clipRing(poly[0], tri);
              if (!outer.length || Math.abs(ringArea(outer)) < 1e-4) continue;
              const holes = poly.slice(1).map(h => clipRing(h, tri)).filter(h => h.length && Math.abs(ringArea(h)) > 1e-4);
              const all = outer.concat(...holes);
              for (const t of triangulate(outer.map(p => ({x: p[0], y: p[1]})), holes.map(h => h.map(p => ({x: p[0], y: p[1]}))))) {
                for (const v of t) {
                  const [x, y] = all[v];
                  position.push(x, ground.surface(x, y) + lift, -y);
                  color.push(...rgba);
                }
                tris++;
              }
            }
          }
        if (pass.raise) {
          for (const ring of poly)
            for (let k = 0; k < ring.length; k++) {
              const [ax, ay] = ring[k], [bx, by] = ring[(k + 1) % ring.length];
              const mx = (ax + bx) / 2, my = (ay + by) / 2;
              if (mx < x0 || mx >= x0 + TILE_FT || my < y0 || my >= y0 + TILE_FT) continue;
              const len = Math.hypot(bx - ax, by - ay), parts = Math.max(1, Math.ceil(len / 20));
              for (let s = 0; s < parts; s++) {
                const t0 = s / parts, t1 = (s + 1) / parts;
                const p = [ax + (bx - ax) * t0, ay + (by - ay) * t0], q = [ax + (bx - ax) * t1, ay + (by - ay) * t1];
                const zp = ground.surface(p[0], p[1]), zq = ground.surface(q[0], q[1]);
                kerbs.push(p[0], zp, -p[1], q[0], zq, -q[1], q[0], zq + lift, -q[1],
                  p[0], zp, -p[1], q[0], zq + lift, -q[1], p[0], zp + lift, -p[1]);
              }
            }
        }
      }
    }
    passes.push({layer: pass.layer, n: feats.length, triangles: tris, source: pass.source, illustration: pass.illustration});
  });
  return {position, color, passes, kerbs};
}
