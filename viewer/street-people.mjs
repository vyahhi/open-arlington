// Street people for the Medford Walk: walkers, joggers, cyclists and people standing about.
// Original illustration. No person is traced, and nothing here counts or places real people.
//
// Each person is one THREE.SkinnedMesh on a small skeleton (one draw call, bicycle included):
// hips, spine, chest, neck, head, two-bone arms and legs, feet, and on a bicycle two wheels, a
// steering fork, a crank and two pedals. The gait is procedural. Feet are planted by two-bone IK, so
// they do not slide at any speed; walking blends into running with speed; the head turns toward a
// target (the walker's camera) when it comes close, and glances about otherwise.
//
// Geometry is in feet. place() takes the same east/north/heading as poseActor in viewer/vehicles.js
// (heading in radians clockwise from north, north is three.js -Z), so a person drops in for an actor.
//
//   const p = createNPC("walk", seed);      // "walk" | "run" | "bike" | "stand"
//   scene.add(p.object);
//   // every frame:
//   p.place(east, north, heading, ground).update(dt, {speed, look: camera.position});
//   p.dispose();                            // when it leaves
import * as THREE from "three";

const TAU = 2 * Math.PI;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const frac = x => x - Math.floor(x);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export const NPC_KINDS = ["walk", "run", "bike", "stand", "wheelchair"];
// Typical speeds in ft/s, for callers that spawn people: [min, max]. npcSpeed() adjusts for age.
export const NPC_SPEED = {walk: [3.6, 5.0], run: [8, 11], bike: [12, 19], stand: [0, 0], wheelchair: [3, 4.2]};
const AGE_SPEED = {
  walk: {child: [3.6, 4.6], teen: [4, 5.2], adult: [3.8, 5], older: [2.8, 3.8]},
  run: {teen: [9, 12], adult: [8, 11], older: [6.5, 8.5]},
  bike: {teen: [12, 17], adult: [12, 19], older: [10, 14]},
};
/** A cruising speed in ft/s that suits this person (age, a cane). */
export function npcSpeed(npc, random = Math.random) {
  if (npc.kind === "stand") return 0;
  const r = npc.o.cane ? [2.4, 3.2] : (AGE_SPEED[npc.kind] || {})[npc.me.age] || NPC_SPEED[npc.kind];
  return r[0] + random() * (r[1] - r[0]);
}

function rng(seed) {
  let n = 2027;
  for (const c of String(seed)) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return () => {
    n = (Math.imul(n ^ (n >>> 16), 0x45d9f3b) + 0x17b77) | 0;
    return (n >>> 0) / 4294967296;
  };
}
const pick = (random, list) => list[Math.floor(random() * list.length)];

// Bone indices. The model is authored facing +Z with up +Y; a pivot turns it to face three.js -Z,
// the forward of viewer/vehicles.js. So in authoring space +X is the person's left.
const B = {base: 0, hips: 1, spine: 2, chest: 3, neck: 4, head: 5, armL: 6, foreL: 7, armR: 8, foreR: 9,
  thighL: 10, shinL: 11, footL: 12, thighR: 13, shinR: 14, footR: 15, wheelR: 16, fork: 17, wheelF: 18,
  crank: 19, pedalL: 20, pedalR: 21};
const SIDES = [-1, 1]; // -1: authoring -X (the person's right), +1: +X (the person's left)
const LIMB = {
  [-1]: {arm: B.armR, fore: B.foreR, thigh: B.thighR, shin: B.shinR, foot: B.footR, off: 0},
  [1]: {arm: B.armL, fore: B.foreL, thigh: B.thighL, shin: B.shinL, foot: B.footL, off: 0.5},
};

const SKIN = [0xf4d5bd, 0xeac0a0, 0xd9a882, 0xc28a62, 0xa06c48, 0x7d4f33, 0x5e3a26, 0x463022];
const HAIR = [0x17120f, 0x2b1d14, 0x4a2f1d, 0x6e4526, 0x9a6a3a, 0xc7a064, 0xe0cc9a, 0x8c8782, 0xd9d6d0, 0x7b2f1b];
const COATS = [0x2d3b4e, 0x5b2b2b, 0x3c553d, 0x7a6a55, 0x1d262e, 0x93412e, 0x5d6b78, 0xc4ad82, 0x41364a, 0x2a4d5e,
  0xd7d2c6, 0x6f5a3c, 0x8a8f94, 0x1f3d63];
const TOPS = [0xc94f3d, 0x3d6f8f, 0xe3b54a, 0x6c8e4a, 0xe9e5dc, 0x8a5a8c, 0x2e2e33, 0xd98c6a, 0x5aa0a8];
const TROUSERS = [0x29344a, 0x3b4c69, 0x202024, 0x58504a, 0x6c7074, 0x43382e, 0x7c6a52, 0x31453a];
const SPORT = [0xff5a3c, 0x2fa6d9, 0xf2c14e, 0x7ac74f, 0xe84a8a, 0xf3f3ef, 0x3a3f8f, 0x15b8a6];
const SHOES = [0x2a2a2e, 0x6b4a33, 0xe8e6df, 0x7d2a2a, 0x3a3f4a, 0x9c7b56];
const ACCENT = [0xc8402e, 0xe2b33c, 0x2e6f8e, 0x6a8f3a, 0xe8e2d4, 0x7a3d8a, 0xd76a2c, 0x2f3a4a];
const FRAMES = [0xc24432, 0x2e6768, 0xe19d36, 0x697d89, 0x456991, 0x2b2b30, 0xe8e6df, 0x6b8f3f, 0x8b2d4f];
const steel = 0x8a9092, dark = 0x202327, tyre = 0x1c1d21, eye = 0x15161a;

// Who a person is: age ("child" | "teen" | "adult" | "older") and body ("f" | "m"). Drawn at random
// unless a preset gives them. The shares are a rough Medford mix: about 1 in 6 under 18 and 1 in 7
// 65 or over (US Census ACS), half women. Children are drawn only walking or standing.
function who(random, kind, P) {
  const body = P.body || (random() < 0.5 ? "f" : "m");
  let age = P.age;
  if (!age) {
    const r = random();
    age = kind === "run" ? (r < 0.08 ? "teen" : r < 0.9 ? "adult" : "older")
      : kind === "bike" ? (r < 0.1 ? "teen" : r < 0.93 ? "adult" : "older")
      : r < 0.08 && kind !== "wheelchair" ? "child" : r < 0.16 ? "teen" : r < 0.84 ? "adult" : "older";
  }
  return {age, body};
}

function measure(random, kind, id) {
  const {age, body} = id, f = body === "f";
  const mean = (random() + random() + random()) / 3;
  let H = f ? 4.95 + mean * 1.15 : 5.3 + mean * 1.2; // about 5'0"-6'1" and 5'4"-6'6"
  if (age === "child") H = 3.5 + random() * 1.1;
  else if (age === "teen") H = (f ? 4.9 : 5.0) + mean * 1.1;
  else if (age === "older") H *= 0.97;
  if (id.height) H = id.height;
  const child = age === "child", s = H / 5.75;
  const w = id.build ?? (child ? 0.9 + random() * 0.15 : 0.86 + random() * 0.34);
  const legs = (child ? 0.9 : 1) * (0.97 + random() * 0.06);
  const me = {H, s, w, age, body, l1: 1.42 * s * legs, l2: 1.38 * s * legs, ankle: 0.26 * s, ua: 1.02 * s, fa: 0.9 * s};
  // A child's head is large for its height.
  me.hs = s * (child ? 1.32 - 0.25 * (H - 3.5) : age === "teen" ? 1.04 : 1);
  me.hipX = 0.27 * s * Math.sqrt(w) * (f ? 1.06 : 0.97);
  me.shX = 0.6 * s * (0.9 + 0.1 * w) * (f ? 0.92 : 1.04);
  me.hipY = me.ankle + me.l1 + me.l2;
  const trunk = child ? (H - me.hipY - 0.85 * me.hs) / (1.82 * s) : 1;
  me.spineY = me.hipY + 0.35 * s * trunk;
  me.chestY = me.hipY + 0.9 * s * trunk;
  me.shY = me.chestY + 0.72 * s * trunk;
  me.neckY = me.chestY + 0.8 * s * trunk;
  me.headY = me.neckY + 0.2 * me.hs;
  me.leg = me.l1 + me.l2;
  me.reach = me.fa + 0.15 * s; // elbow to the middle of the hand
  if (kind === "run") me.w = Math.min(me.w, 1.02);
  return me;
}

const GREY = [0x8c8782, 0xa9a49e, 0xc9c5bf, 0xe3e0da];
function outfit(random, kind, id, look = {}) {
  const f = id.body === "f", age = id.age;
  const o = {skin: pick(random, SKIN), hair: age === "older" && random() < 0.75 ? pick(random, GREY) : pick(random, HAIR), accent: pick(random, ACCENT)};
  o.hairStyle = f ? pick(random, ["long", "long", "bun", "pony", "curly", "short", "crop"]) : pick(random, ["short", "short", "crop", "crop", "curly", "bald", "long"]);
  if (age === "older" && !f && random() < 0.35) o.hairStyle = "bald";
  if (age === "child" && o.hairStyle === "bald") o.hairStyle = "short";
  o.beard = !f && (age === "adult" || age === "older") && random() < 0.3;
  o.glasses = age === "older" ? random() < 0.6 : age !== "child" && random() < 0.2;
  o.shoe = pick(random, SHOES);
  o.sole = random() < 0.6 ? 0xe9e7e0 : 0x3a3532;
  if (kind === "run") {
    o.top = pick(random, SPORT);
    o.sleeves = random() < 0.55 ? "long" : "short";
    o.legs = random() < 0.5 ? "shorts" : "tights";
    o.bottom = random() < 0.6 ? 0x22242a : pick(random, [0x3a3f8f, 0x2d3b4e, 0x5a5a60]);
    o.shoe = pick(random, SPORT);
    o.sole = 0xf1f0ea;
    o.hat = pick(random, ["none", "none", "band", "cap"]);
    o.pack = "none";
    o.coat = false;
    o.dress = false;
  } else {
    o.coat = random() < (kind === "bike" ? 0.15 : age === "older" ? 0.65 : 0.45);
    o.top = o.coat ? pick(random, COATS) : pick(random, random() < 0.6 ? COATS : TOPS);
    o.dress = f && !o.coat && kind === "walk" || kind === "stand" ? f && !o.coat && random() < 0.25 : false;
    o.sleeves = random() < 0.88 ? "long" : "short";
    o.legs = o.dress ? "tights" : random() < 0.06 ? "shorts" : "trousers";
    o.bottom = o.dress ? pick(random, [0x1d1d22, 0x3a2e2a, o.skin]) : pick(random, TROUSERS);
    if (o.dress) o.dressColor = pick(random, [...TOPS, ...COATS]);
    o.hat = kind === "bike" ? (random() < 0.78 ? "helmet" : "beanie") : pick(random, ["none", "none", "none", "beanie", "cap"]);
    o.pack = kind === "bike" ? (random() < 0.45 ? "backpack" : "none") : pick(random, age === "child" || age === "teen" ? ["backpack", "backpack", "none"] : ["none", "none", "backpack", "bag"]);
    o.scarf = kind !== "bike" && random() < 0.25;
    o.hood = !o.coat && !o.dress && (age === "teen" || age === "adult") && random() < 0.15;
    o.phone = age !== "child" && ((kind === "stand" && random() < 0.5) || (kind === "walk" && random() < 0.08));
    o.cane = kind === "walk" && age === "older" && random() < 0.35;
  }
  o.helmet = pick(random, [0xe8e6df, 0x2b2b30, 0xc24432, 0x2fa6d9, 0xf2c14e, 0x6b8f3f]);
  Object.assign(o, look);
  if (o.headwear === "hijab" || o.headwear === "wrap") o.hat = look.hat || "none";
  if (o.cane) o.phone = false;
  return o;
}

// One indexed, vertex-coloured, skinned buffer built from three.js primitives in authoring space.
class Mesher {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.si = [];
    this.sw = [];
    this.idx = [];
    this.colors = new Map();
  }
  add(geo, matrix, hex, skin) {
    if (matrix) geo.applyMatrix4(matrix);
    if (!this.colors.has(hex)) this.colors.set(hex, new THREE.Color(hex));
    const c = this.colors.get(hex), p = geo.attributes.position, n = geo.attributes.normal, base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      this.pos.push(x, y, z);
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
      const w = typeof skin === "function" ? skin(x, y, z) : [[skin, 1]];
      for (let k = 0; k < 4; k++) {
        this.si.push(w[k] ? w[k][0] : 0);
        this.sw.push(w[k] ? w[k][1] : 0);
      }
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    geo.dispose();
  }
  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    return g;
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _up = V(0, 1, 0);
function seg(m, a, b, r0, r1, hex, skin, radial = 8) {
  const d = b.clone().sub(a), len = d.length();
  if (len < 1e-4) return;
  _m.compose(a.clone().addScaledVector(d, 0.5), _q.setFromUnitVectors(_up, d.normalize()), _s.set(1, 1, 1));
  m.add(new THREE.CylinderGeometry(r1, r0, len, radial, 1, false), _m, hex, skin);
}
function ball(m, c, rx, ry, rz, hex, skin, opts = {}) {
  const {w = 10, h = 7, theta = Math.PI, tilt = 0, yaw = 0} = opts;
  _m.compose(c, _q.setFromEuler(new THREE.Euler(tilt, yaw, 0, "YXZ")), _s.set(rx, ry, rz));
  m.add(new THREE.SphereGeometry(1, w, h, 0, TAU, 0, theta), _m, hex, skin);
}
function box(m, c, sx, sy, sz, hex, skin, rot) {
  _m.compose(c, _q.setFromEuler(rot || new THREE.Euler()), _s.set(1, 1, 1));
  m.add(new THREE.BoxGeometry(sx, sy, sz), _m, hex, skin);
}
function lathe(m, pts, hex, skin, sx, sz, segs = 14, c = V()) {
  const geo = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-3), y)), segs);
  _m.compose(c, _q.identity(), _s.set(sx, 1, sz));
  m.add(geo, _m, hex, skin);
}
function ring(m, c, R, r, hex, skin, rot, arc = TAU, radial = 6, tubular = 24, sx = 1, sy = 1) {
  _m.compose(c, _q.setFromEuler(rot || new THREE.Euler()), _s.set(sx, sy, 1));
  m.add(new THREE.TorusGeometry(R, r, radial, tubular, arc), _m, hex, skin);
}

// The torso bends at the waist and the chest: vertices share the hips, spine and chest bones by height.
function torsoSkin(me) {
  const s = me.s, a0 = me.hipY + 0.1 * s, a1 = me.spineY + 0.2 * s, b0 = me.chestY - 0.18 * s, b1 = me.chestY + 0.16 * s;
  return (x, y) => {
    if (y <= a0) return [[B.hips, 1]];
    if (y < a1) {
      const t = smooth(a0, a1, y);
      return [[B.hips, 1 - t], [B.spine, t]];
    }
    if (y <= b0) return [[B.spine, 1]];
    if (y < b1) {
      const t = smooth(b0, b1, y);
      return [[B.spine, 1 - t], [B.chest, t]];
    }
    return [[B.chest, 1]];
  };
}

function buildPerson(m, me, o, kind) {
  const s = me.s, w = me.w, sx = s * w, sz = s * 0.64 * (0.93 + 0.07 * w);
  const torso = torsoSkin(me), hipY = me.hipY, shY = me.shY;
  const top = o.dress ? o.dressColor : o.top;
  // Pelvis and the top of the trousers.
  const waist = hipY + 0.17 * s;
  lathe(m, [[0, hipY - 0.36 * s], [0.25, hipY - 0.35 * s], [0.41, hipY - 0.18 * s], [0.46, hipY + 0.03 * s], [0.445, waist]],
    o.dress ? o.dressColor : o.bottom, torso, sx, sz);
  // Body: waist, chest, shoulders, neck opening.
  lathe(m, [[0.445, waist], [0.41, hipY + 0.42 * s], [0.45, hipY + 0.8 * s], [0.5, hipY + 1.12 * s], [0.56, shY - 0.1 * s],
    [0.52, shY + 0.02 * s], [0.36, shY + 0.1 * s], [0.18, shY + 0.15 * s]], top, torso, sx, sz);
  if (o.coat) {
    lathe(m, [[0.53, hipY - 0.62 * s], [0.5, hipY - 0.3 * s], [0.485, hipY], [0.47, waist + 0.05 * s]], top, B.hips, sx, sz * 1.06);
    box(m, V(0, hipY + 0.35 * s, 0.47 * sz), 0.035 * s, 1.85 * s, 0.03 * s, darker(top), torso);
    seg(m, V(0, shY + 0.02 * s, 0), V(0, shY + 0.17 * s, 0), 0.26 * s, 0.2 * s, top, B.chest, 10);
  } else if (!o.dress && kind !== "run") {
    // A belt, squashed onto the oval waist.
    ring(m, V(0, waist - 0.02 * s, 0), 0.45, 0.03, dark, B.hips, new THREE.Euler(Math.PI / 2, 0, 0), TAU, 4, 18, sx, sz);
  }
  if (o.dress) lathe(m, [[0.6, hipY - 1.0 * s], [0.53, hipY - 0.55 * s], [0.47, hipY - 0.15 * s], [0.445, waist]], o.dressColor, B.hips, sx, sz * 1.1);
  if (kind === "run") box(m, V(0, hipY + 0.6 * s, 0.31 * s), 0.5 * s, 0.42 * s, 0.02 * s, 0xf3f3ef, torso); // race bib
  if (o.scarf) {
    ring(m, V(0, shY + 0.07 * s, 0.01), 0.21 * s, 0.075 * s, o.accent, B.chest, new THREE.Euler(Math.PI / 2, 0, 0), TAU, 6, 14);
    box(m, V(0.07 * s, shY - 0.22 * s, 0.33 * s), 0.13 * s, 0.42 * s, 0.05 * s, o.accent, B.chest, new THREE.Euler(-0.12, 0, 0.05));
  }

  // Neck and head (hs: the head's own scale, larger for a child).
  const hs = me.hs;
  seg(m, V(0, shY + 0.02 * s, 0), V(0, me.headY + 0.12 * hs, 0.01), 0.15 * s, 0.135 * s, o.skin, B.neck, 8);
  const hc = V(0, me.headY + 0.31 * hs, 0.02 * hs), H = B.head;
  ball(m, hc, 0.265 * hs, 0.33 * hs, 0.3 * hs, o.skin, H, {w: 12, h: 9});
  ball(m, hc.clone().add(V(0, -0.15 * hs, 0.06 * hs)), 0.2 * hs, 0.17 * hs, 0.21 * hs, o.skin, H);
  ball(m, hc.clone().add(V(0, -0.02 * hs, 0.3 * hs)), 0.045 * hs, 0.08 * hs, 0.07 * hs, darker(o.skin, 0.93), H, {w: 6, h: 5});
  for (const x of [-1, 1]) {
    ball(m, hc.clone().add(V(x * 0.1 * hs, 0.05 * hs, 0.265 * hs)), 0.04 * hs, 0.045 * hs, 0.03 * hs, eye, H, {w: 6, h: 4});
    box(m, hc.clone().add(V(x * 0.1 * hs, 0.125 * hs, 0.27 * hs)), 0.11 * hs, 0.025 * hs, 0.03 * hs, darker(o.hair, 0.9), H);
    ball(m, hc.clone().add(V(x * 0.262 * hs, 0, -0.01 * hs)), 0.05 * hs, 0.09 * hs, 0.065 * hs, o.skin, H, {w: 6, h: 5});
  }
  box(m, hc.clone().add(V(0, -0.18 * hs, 0.275 * hs)), 0.1 * hs, 0.018 * hs, 0.02 * hs, mix(o.skin, 0x8a3e38, 0.45), H);
  hair(m, me, o, hc);
  if (o.beard) ball(m, hc.clone().add(V(0, -0.15 * hs, 0.07 * hs)), 0.215 * hs, 0.19 * hs, 0.225 * hs, o.hair, H,
    {w: 10, h: 6, theta: Math.PI * 0.55, tilt: Math.PI * 0.62});
  if (o.glasses) {
    const frame = o.glassesColor ?? pick(rng(o.hair + 7), [0x1d1d20, 0x6b4a33, 0x8a8f94, 0x7a2e3a]);
    for (const x of [-1, 1]) ring(m, hc.clone().add(V(x * 0.1 * hs, 0.05 * hs, 0.31 * hs)), 0.07 * hs, 0.012 * hs, frame, H, null, TAU, 4, 14);
    box(m, hc.clone().add(V(0, 0.06 * hs, 0.315 * hs)), 0.07 * hs, 0.015 * hs, 0.015 * hs, frame, H);
    for (const x of [-1, 1]) box(m, hc.clone().add(V(x * 0.17 * hs, 0.06 * hs, 0.17 * hs)), 0.015 * hs, 0.015 * hs, 0.28 * hs, frame, H);
  }
  hat(m, me, o, hc);
  headwear(m, me, o, hc);

  // Arms: the sleeve to the wrist, or skin below the elbow.
  for (const side of SIDES) {
    const L = LIMB[side], sh = V(side * me.shX, shY, 0), el = sh.clone().add(V(0, -me.ua, 0)), wr = el.clone().add(V(0, -me.fa, 0));
    const sleeve = o.sleeves === "long" ? top : o.skin;
    ball(m, V(side * me.shX * 0.95, shY - 0.07 * s, 0), 0.18 * s * Math.sqrt(w), 0.17 * s, 0.17 * s, top, L.arm);
    if (o.sleeves === "long") seg(m, sh, el, 0.165 * s * Math.sqrt(w), 0.135 * s, top, L.arm);
    else {
      const cut = sh.clone().add(V(0, -0.45 * me.ua, 0));
      seg(m, sh, cut, 0.175 * s * Math.sqrt(w), 0.16 * s, top, L.arm);
      seg(m, cut, el, 0.145 * s, 0.13 * s, o.skin, L.arm);
    }
    ball(m, el, 0.13 * s, 0.13 * s, 0.13 * s, sleeve, L.fore, {w: 8, h: 6});
    seg(m, el, wr, 0.125 * s, 0.095 * s, sleeve, L.fore);
    if (o.coat) seg(m, wr.clone().add(V(0, 0.12 * s, 0)), wr.clone().add(V(0, -0.02 * s, 0)), 0.115 * s, 0.115 * s, darker(top), L.fore);
    ball(m, wr.clone().add(V(0, -0.16 * s, 0.01 * s)), 0.08 * s, 0.17 * s, 0.115 * s, o.skin, L.fore, {w: 8, h: 6});
    ball(m, wr.clone().add(V(-side * 0.055 * s, -0.08 * s, 0.07 * s)), 0.04 * s, 0.08 * s, 0.04 * s, o.skin, L.fore, {w: 6, h: 4});
    if (o.phone && side === -1) box(m, wr.clone().add(V(0, -0.2 * s, 0.11 * s)), 0.16 * s, 0.3 * s, 0.03 * s, 0x1b1c20, L.fore);
  }

  // Legs.
  for (const side of SIDES) {
    const L = LIMB[side], hp = V(side * me.hipX, hipY, 0), kn = hp.clone().add(V(0, -me.l1, 0)), an = V(side * me.hipX, me.ankle, 0);
    const thighC = o.legs === "tights" || o.legs === "trousers" ? o.bottom : o.bottom;
    const shinC = o.legs === "shorts" ? o.skin : o.bottom;
    ball(m, hp, 0.25 * s * Math.sqrt(w), 0.24 * s, 0.24 * s, o.dress ? o.bottom : thighC, L.thigh);
    if (o.legs === "shorts") {
      const cut = hp.clone().add(V(0, -me.l1 * 0.5, 0));
      seg(m, hp, cut, 0.255 * s * Math.sqrt(w), 0.215 * s, thighC, L.thigh);
      seg(m, cut, kn, 0.205 * s, 0.17 * s, o.skin, L.thigh);
    } else seg(m, hp, kn, 0.245 * s * Math.sqrt(w), 0.175 * s, thighC, L.thigh);
    ball(m, kn, 0.17 * s, 0.17 * s, 0.17 * s, shinC, L.shin, {w: 8, h: 6});
    seg(m, kn, an, 0.165 * s, o.legs === "trousers" ? 0.135 * s : 0.11 * s, shinC, L.shin);
    // Shoe: upper, toe and sole.
    const F = L.foot;
    ball(m, an.clone().add(V(0, 0.02 * s, 0)), 0.11 * s, 0.1 * s, 0.11 * s, o.legs === "trousers" ? o.bottom : o.shoe, F, {w: 8, h: 5});
    ball(m, V(side * me.hipX, 0.13 * s, 0.16 * s), 0.155 * s, 0.135 * s, 0.4 * s, o.shoe, F, {w: 10, h: 6});
    // The sole follows the oval of the upper with a thin rim; a box here showed square corners past the shoe.
    ball(m, V(side * me.hipX, 0.035 * s, 0.155 * s), 0.15 * s, 0.035 * s, 0.39 * s, o.sole, F, {w: 12, h: 4});
  }

  if (o.hood) ball(m, V(0, me.shY + 0.08 * s, -0.24 * s), 0.3 * s * w, 0.17 * s, 0.17 * s, top, B.chest, {w: 10, h: 6});
  if (o.vest) {
    const vz = sz * 1.05;
    lathe(m, [[0.46, hipY + 0.12 * s], [0.43, hipY + 0.42 * s], [0.47, hipY + 0.8 * s], [0.52, hipY + 1.12 * s], [0.57, me.shY - 0.1 * s],
      [0.5, me.shY + 0.03 * s]], o.vest, torso, sx * 1.05, vz, 14);
    for (const y of [hipY + 0.35 * s, hipY + 0.75 * s])
      ring(m, V(0, y, 0), 0.47, 0.025, 0xd5d9dc, torso, new THREE.Euler(Math.PI / 2, 0, 0), TAU, 3, 20, sx * 1.1, vz * 1.04);
  }
  if (o.cane) {
    // In the hand on the person's left (+X); it swings with the arm.
    const hand = V(me.shX, me.shY - me.ua - me.fa - 0.16 * s, 0.03 * s);
    seg(m, hand.clone().add(V(0, 0.05 * s, 0)), V(me.shX + 0.04 * s, 0.02, 0.32 * s), 0.035 * s, 0.03 * s, o.caneColor ?? 0x4a3527, B.foreL, 6);
    seg(m, hand.clone().add(V(0, 0.07 * s, -0.12 * s)), hand.clone().add(V(0, 0.07 * s, 0.14 * s)), 0.04 * s, 0.04 * s, o.caneColor ?? 0x4a3527, B.foreL, 6);
  }

  // Bags.
  if (o.pack === "backpack") {
    const color = pick(rng(o.top), [dark, 0x3a4a5c, 0x5b4636, o.accent, 0x2f4f3f]);
    box(m, V(0, me.chestY + 0.32 * s, -0.43 * s * w), 0.6 * s * w, 0.78 * s, 0.26 * s, color, B.chest);
    ball(m, V(0, me.chestY + 0.72 * s, -0.43 * s * w), 0.3 * s * w, 0.08 * s, 0.13 * s, color, B.chest, {w: 8, h: 5});
    box(m, V(0, me.chestY + 0.05 * s, -0.58 * s * w), 0.42 * s * w, 0.3 * s, 0.08 * s, darker(color), B.chest);
    for (const x of [-1, 1]) {
      seg(m, V(x * 0.24 * s * w, shY + 0.07 * s, -0.3 * s), V(x * 0.24 * s * w, shY + 0.07 * s, 0.22 * s), 0.04 * s, 0.04 * s, dark, B.chest, 5);
      seg(m, V(x * 0.24 * s * w, shY + 0.02 * s, 0.27 * s), V(x * 0.25 * s * w, me.chestY - 0.05 * s, 0.31 * s), 0.035 * s, 0.035 * s, dark, B.chest, 5);
    }
  } else if (o.pack === "bag") {
    const color = pick(rng(o.shoe + o.top), [0x6b4a33, 0x2b2b30, 0x8c6a4a, o.accent]);
    box(m, V(0.58 * s * w, hipY + 0.02 * s, 0.03 * s), 0.14 * s, 0.52 * s, 0.62 * s, color, B.spine);
    seg(m, V(-0.32 * s * w, shY + 0.06 * s, 0), V(0.54 * s * w, hipY + 0.3 * s, 0.02 * s), 0.035 * s, 0.035 * s, darker(color), B.chest, 4);
  }
}

function hair(m, me, o, hc) {
  const s = me.hs, H = B.head, c = o.hair;
  if (o.hairStyle === "bald" || o.headwear === "hijab") return;
  const cap = (scale, theta, tilt, lift = 0.02) =>
    ball(m, hc.clone().add(V(0, lift * s, -0.02 * s)), 0.282 * s * scale, 0.35 * s * scale, 0.32 * s * scale, c, H, {w: 12, h: 7, theta, tilt});
  if (o.headwear === "wrap") return cap(1.03, Math.PI * 0.48, -0.42);
  if (o.hairStyle === "crop") cap(1.03, Math.PI * 0.48, -0.42);
  else cap(1.07, Math.PI * 0.52, -0.5);
  if (o.hairStyle === "long") {
    ball(m, hc.clone().add(V(0, -0.24 * s, -0.13 * s)), 0.3 * s, 0.44 * s, 0.18 * s, c, H, {w: 10, h: 7});
    for (const x of [-1, 1]) ball(m, hc.clone().add(V(x * 0.24 * s, -0.12 * s, -0.04 * s)), 0.07 * s, 0.3 * s, 0.17 * s, c, H, {w: 6, h: 6});
  } else if (o.hairStyle === "bun") {
    ball(m, hc.clone().add(V(0, 0.3 * s, -0.2 * s)), 0.13 * s, 0.12 * s, 0.13 * s, c, H, {w: 8, h: 6});
  } else if (o.hairStyle === "pony") {
    seg(m, hc.clone().add(V(0, 0.12 * s, -0.3 * s)), hc.clone().add(V(0, -0.38 * s, -0.42 * s)), 0.1 * s, 0.05 * s, c, H, 6);
  } else if (o.hairStyle === "curly") {
    ball(m, hc.clone().add(V(0, 0.1 * s, -0.06 * s)), 0.37 * s, 0.37 * s, 0.37 * s, c, H, {w: 12, h: 8, theta: Math.PI * 0.6, tilt: -0.7});
  }
}

function hat(m, me, o, hc) {
  const s = me.hs, H = B.head;
  if (o.hat === "beanie") {
    ball(m, hc.clone().add(V(0, 0.06 * s, -0.02 * s)), 0.305 * s, 0.37 * s, 0.335 * s, o.accent, H, {w: 12, h: 6, theta: Math.PI * 0.44, tilt: -0.28});
    ball(m, hc.clone().add(V(0, 0.42 * s, -0.08 * s)), 0.08 * s, 0.08 * s, 0.08 * s, mix(o.accent, 0xffffff, 0.4), H, {w: 6, h: 5});
  } else if (o.hat === "cap") {
    const color = o.accent;
    ball(m, hc.clone().add(V(0, 0.05 * s, -0.01 * s)), 0.3 * s, 0.34 * s, 0.33 * s, color, H, {w: 12, h: 6, theta: Math.PI * 0.42, tilt: -0.12});
    box(m, hc.clone().add(V(0, 0.18 * s, 0.36 * s)), 0.33 * s, 0.025 * s, 0.24 * s, darker(color), H, new THREE.Euler(0.12, 0, 0));
  } else if (o.hat === "band") {
    ring(m, hc.clone().add(V(0, 0.13 * s, -0.01 * s)), 0.3 * s, 0.035 * s, o.accent, H, new THREE.Euler(Math.PI / 2 + 0.2, 0, 0), TAU, 4, 18);
  } else if (o.hat === "helmet") {
    const c = o.helmet;
    ball(m, hc.clone().add(V(0, 0.07 * s, -0.04 * s)), 0.34 * s, 0.39 * s, 0.39 * s, c, H, {w: 14, h: 7, theta: Math.PI * 0.5, tilt: -0.3});
    for (const x of [-0.12, 0, 0.12]) box(m, hc.clone().add(V(x * s, 0.4 * s, -0.04 * s)), 0.05 * s, 0.05 * s, 0.42 * s, dark, H);
    box(m, hc.clone().add(V(0, 0.2 * s, -0.42 * s)), 0.18 * s, 0.05 * s, 0.03 * s, 0xc8302a, H);
    for (const x of [-1, 1]) seg(m, hc.clone().add(V(x * 0.26 * s, 0.05 * s, 0)), hc.clone().add(V(x * 0.15 * s, -0.25 * s, 0.07 * s)), 0.015 * s, 0.015 * s, dark, H, 4);
  }
}

// A hijab covers the hair, ears and neck and leaves the face open; a headwrap is a tall wrapped cloth.
function headwear(m, me, o, hc) {
  const s = me.hs, H = B.head, c = o.headwearColor ?? o.accent;
  if (o.headwear === "hijab") {
    ball(m, hc.clone().add(V(0, 0.0, -0.02 * s)), 0.31 * s, 0.38 * s, 0.35 * s, c, H, {w: 16, h: 10, theta: Math.PI * 0.7, tilt: -1.45});
    lathe(m, [[0.62, me.shY - 0.12 * me.s], [0.52, me.shY + 0.02 * me.s], [0.3, me.shY + 0.14 * me.s], [0.2, me.headY + 0.05 * s]], c, B.chest,
      me.s * me.w, me.s * 0.68, 14);
  } else if (o.headwear === "wrap") {
    ball(m, hc.clone().add(V(0, 0.1 * s, -0.05 * s)), 0.31 * s, 0.38 * s, 0.35 * s, c, H, {w: 12, h: 7, theta: Math.PI * 0.5, tilt: -0.45});
    ball(m, hc.clone().add(V(0, 0.38 * s, -0.1 * s)), 0.27 * s, 0.28 * s, 0.3 * s, c, H, {w: 10, h: 7, tilt: -0.35});
    ball(m, hc.clone().add(V(0, 0.36 * s, 0.17 * s)), 0.11 * s, 0.09 * s, 0.09 * s, darker(c, 0.85), H, {w: 8, h: 5});
  }
}

function darker(hex, k = 0.72) {
  const c = new THREE.Color(hex);
  return c.multiplyScalar(k).getHex();
}
function mix(a, b, t) {
  return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
}

// The bicycle, in authoring space, plus where the rider sits and reaches.
const BIKE = {R: 1.07, hub: 1.81, bb: V(0, 0.95, 0), crank: 0.56, pedalX: 0.38, headTop: V(0, 2.72, 1.22), headBot: V(0, 2.3, 1.36)};
const SEAT_DIR = V(0, Math.sin(1.27), -Math.cos(1.27));
function bikeFit(me, style) {
  const s = me.s, bb = BIKE.bb, L = me.leg;
  const hipsAt = u => bb.clone().addScaledVector(SEAT_DIR, u).add(V(0, 0.27 * s, 0.05));
  const ankleLow = V(BIKE.pedalX, bb.y - BIKE.crank + 0.24 * s, -0.13 * s);
  let lo = 1.2, hi = 3.4;
  for (let i = 0; i < 30; i++) {
    const u = (lo + hi) / 2, h = hipsAt(u).add(V(me.hipX, 0, 0));
    if (h.distanceTo(ankleLow) > 0.93 * L) hi = u;
    else lo = u;
  }
  const saddle = bb.clone().addScaledVector(SEAT_DIR, lo), hips = hipsAt(lo);
  const fork = V(0, 2.51, 1.29);
  const grip = style === "road" ? V(0.66, 3.0 + 0.1 * (s - 1), 1.5) : V(0.72, 3.28 + 0.15 * (s - 1), 1.18);
  // Lean the torso until the hands reach the grips with the elbows a little bent.
  const want = 0.9 * (me.ua + me.reach);
  let a = 0.02, b = 1.35;
  for (let i = 0; i < 30; i++) {
    const lean = (a + b) / 2, sh = shoulderAt(me, hips, lean, 1);
    if (sh.distanceTo(grip) > want) a = lean;
    else b = lean;
  }
  return {saddle, hips, lean: (a + b) / 2, grip: grip.sub(fork), fork};
}
function shoulderAt(me, hips, lean, side) {
  const s = me.s, q1 = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.55 * lean), q2 = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), lean);
  const chest = hips.clone().add(V(0, 0.35 * s, 0).applyQuaternion(q1)).add(V(0, 0.55 * s, 0).applyQuaternion(q2));
  return chest.add(V(side * me.shX, me.shY - me.chestY, 0).applyQuaternion(q2));
}

function buildBike(m, me, o, random, fit, style) {
  const {R, hub, bb, crank, pedalX, headTop, headBot} = BIKE;
  const frame = pick(random, FRAMES), step = style === "city" && random() < 0.45;
  const fenders = style === "city" && random() < 0.7, basket = style === "city" && random() < 0.35, rack = style === "city" && random() < 0.5;
  const rearHub = V(0, R, -hub), frontHub = V(0, R, hub), seatTop = bb.clone().addScaledVector(SEAT_DIR, 1.72);
  // Wheels: tyre, rim, hub and spokes turn with their bones.
  for (const [bone, c] of [[B.wheelR, rearHub], [B.wheelF, frontHub]]) {
    ring(m, c, R - 0.06, 0.07, tyre, bone, new THREE.Euler(0, Math.PI / 2, 0), TAU, 6, 28);
    ring(m, c, R - 0.15, 0.03, steel, bone, new THREE.Euler(0, Math.PI / 2, 0), TAU, 4, 28);
    seg(m, c.clone().add(V(-0.17, 0, 0)), c.clone().add(V(0.17, 0, 0)), 0.07, 0.07, steel, bone, 8);
    for (let i = 0; i < 9; i++) box(m, c, 0.018, 2 * (R - 0.16), 0.018, 0xb9bec0, bone, new THREE.Euler((i * Math.PI) / 9, 0, 0));
  }
  // Frame.
  const t = 0.075, F = B.base;
  seg(m, bb, seatTop, t, t, frame, F);
  seg(m, bb, headBot.clone().add(V(0, 0.05, -0.02)), t * 1.15, t * 1.1, frame, F);
  if (step) {
    seg(m, bb.clone().add(V(0, 0.18, 0.05)), V(0, 1.55, 0.75), t, t, frame, F);
    seg(m, V(0, 1.55, 0.75), headBot.clone().add(V(0, 0.18, -0.04)), t, t, frame, F);
  } else seg(m, seatTop.clone().add(V(0, -0.05, 0)), headTop.clone().add(V(0, -0.08, 0.02)), t, t, frame, F);
  seg(m, headBot, headTop, 0.095, 0.095, frame, F);
  for (const x of [-1, 1]) {
    seg(m, bb.clone().add(V(x * 0.1, 0, 0)), rearHub.clone().add(V(x * 0.15, 0, 0)), 0.045, 0.04, frame, F, 6);
    seg(m, seatTop.clone().add(V(x * 0.06, -0.04, 0)), rearHub.clone().add(V(x * 0.15, 0, 0)), 0.04, 0.035, frame, F, 6);
  }
  seg(m, bb.clone().add(V(-0.25, 0.33, 0.02)), rearHub.clone().add(V(-0.25, 0.1, 0)), 0.018, 0.018, 0x3b3d40, F, 4);
  seg(m, bb.clone().add(V(-0.25, -0.33, 0.02)), rearHub.clone().add(V(-0.25, -0.1, 0)), 0.018, 0.018, 0x3b3d40, F, 4);
  // Seatpost and saddle at the rider's height.
  seg(m, seatTop, fit.saddle, 0.05, 0.05, steel, F, 6);
  const saddleColor = style === "road" ? dark : pick(random, [dark, 0x6b4a33]);
  ball(m, fit.saddle.clone().add(V(0, 0.05, 0.08)), 0.18, 0.06, 0.42, saddleColor, F, {w: 8, h: 5});
  ball(m, fit.saddle.clone().add(V(0, 0.05, -0.12)), 0.28, 0.07, 0.22, saddleColor, F, {w: 8, h: 5});
  // Fork, stem and bars turn on the fork bone.
  const K = B.fork, fork = fit.fork;
  for (const x of [-1, 1]) seg(m, headBot.clone().add(V(x * 0.08, 0, 0)), frontHub.clone().add(V(x * 0.15, 0, 0)), 0.05, 0.035, frame, K, 6);
  const grip = fit.grip.clone().add(fork), stemTop = V(0, grip.y - 0.06, lerp(headTop.z, grip.z, 0.5));
  seg(m, headTop, stemTop, 0.06, 0.06, steel, K, 6);
  seg(m, V(-grip.x, grip.y, grip.z), V(grip.x, grip.y, grip.z), 0.04, 0.04, steel, K, 6);
  seg(m, stemTop, V(0, grip.y, grip.z), 0.05, 0.05, steel, K, 6);
  for (const x of [-1, 1]) seg(m, V(x * (grip.x - 0.2), grip.y, grip.z), V(x * (grip.x + 0.04), grip.y, grip.z), 0.06, 0.06, dark, K, 6);
  box(m, V(0, headBot.y + 0.12, headBot.z + 0.12), 0.17, 0.14, 0.12, 0xfff1c9, K);
  if (basket) box(m, V(0, headTop.y + 0.05, headTop.z + 0.5), 0.95, 0.58, 0.72, 0xa9844e, K);
  if (fenders) {
    ring(m, rearHub, R + 0.06, 0.05, frame, F, new THREE.Euler(0, Math.PI / 2, 0.55), Math.PI * 0.72, 4, 16);
    ring(m, frontHub, R + 0.06, 0.05, frame, K, new THREE.Euler(0, Math.PI / 2, 1.85), Math.PI * 0.62, 4, 16);
  }
  if (rack) {
    box(m, V(0, 2.28, -1.72), 0.48, 0.05, 1.15, steel, F);
    for (const x of [-1, 1]) seg(m, V(x * 0.22, 2.26, -1.25), rearHub.clone().add(V(x * 0.17, 0, 0.05)), 0.025, 0.025, steel, F, 4);
    if (random() < 0.6) box(m, V(0.35, 1.95, -1.75), 0.24, 0.75, 0.95, pick(random, [0x2b2b30, 0x5b4636, 0xc8402e, 0x2e6f8e]), F);
  }
  box(m, V(0, seatTop.y - 0.12, -0.6), 0.12, 0.1, 0.06, 0xd4382c, F);
  // Chainring and cranks turn on the crank bone; pedals stay level on their own bones.
  _m.compose(bb.clone().add(V(-0.25, 0, 0)), _q.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), _s.set(1, 1, 1));
  m.add(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 18), _m, 0x55595c, B.crank);
  seg(m, bb.clone().add(V(-0.3, 0, 0)), bb.clone().add(V(0.3, 0, 0)), 0.06, 0.06, steel, B.crank, 6);
  seg(m, bb.clone().add(V(pedalX - 0.06, 0, 0)), bb.clone().add(V(pedalX - 0.06, -crank, 0)), 0.04, 0.035, steel, B.crank, 5);
  seg(m, bb.clone().add(V(-pedalX + 0.06, 0, 0)), bb.clone().add(V(-pedalX + 0.06, crank, 0)), 0.04, 0.035, steel, B.crank, 5);
  box(m, bb.clone().add(V(pedalX + 0.06, -crank, 0)), 0.3, 0.06, 0.24, dark, B.pedalR);
  box(m, bb.clone().add(V(-pedalX - 0.06, crank, 0)), 0.3, 0.06, 0.24, dark, B.pedalL);
}

// How a person moves, by age and body: stride, step height, heel-to-toe roll, stance width, knee
// bend, stoop, arm swing and hip motion, as multipliers or offsets on the adult gait.
function gaitStyle(me, o) {
  const g = {stride: 1, lift: 1, heel: 1, width: 1, bend: 0, stoop: 0, arm: 1, sway: 1, hip: 1};
  if (me.age === "older") Object.assign(g, {stride: 0.78, lift: 0.62, heel: 0.55, width: 1.22, bend: 0.045, stoop: 0.13, arm: 0.5});
  if (me.age === "child") Object.assign(g, {stride: 0.97, lift: 1.3, arm: 1.25, sway: 1.2});
  if (me.age === "teen") Object.assign(g, {arm: 1.1});
  if (me.body === "f") Object.assign(g, {sway: g.sway * 1.15, hip: 1.4});
  if (o.cane) Object.assign(g, {stride: g.stride * 0.9, stoop: g.stoop + 0.04});
  if (o.walkStyle) Object.assign(g, o.walkStyle);
  return g;
}

// A manual wheelchair: two large push wheels on one bone, two front casters on another.
const CHAIR = {R: 1.0, axle: V(0, 1.0, -0.15), track: 0.95, seat: 1.6, caster: V(0, 0.25, 1.2), rim: 0.9};
function chairFit(me) {
  const s = me.s;
  return {
    hips: V(0, CHAIR.seat + 0.27 * s, -0.08),
    foot: V(0, 0.33 + me.ankle, 1.28),
    bones: {wheelR: CHAIR.axle.clone(), fork: V(0, 0.62, 1.12), wheelF: CHAIR.caster.clone()},
  };
}
function buildChair(m, random, o) {
  const frame = o.chairColor ?? pick(random, [0x2b2f36, 0x2e5f9a, 0xa8322a, 0x6b6f75, 0x3d6b4a]);
  const {R, axle, track, seat, caster, rim} = CHAIR, F = B.base, W = B.wheelR, C = B.wheelF;
  for (const x of [-1, 1]) {
    const c = axle.clone().add(V(x * track, 0, 0)), rot = new THREE.Euler(0, Math.PI / 2, 0);
    ring(m, c, R - 0.06, 0.06, tyre, W, rot, TAU, 6, 28);
    ring(m, c, R - 0.13, 0.03, steel, W, rot, TAU, 4, 28);
    ring(m, c.clone().add(V(x * 0.09, 0, 0)), rim, 0.025, 0xc9cdd0, W, rot, TAU, 4, 28);
    for (let i = 0; i < 9; i++) box(m, c, 0.015, 2 * (R - 0.14), 0.015, 0xb9bec0, W, new THREE.Euler((i * Math.PI) / 9, 0, 0));
    seg(m, c.clone().add(V(-x * 0.1, 0, 0)), c.clone().add(V(x * 0.12, 0, 0)), 0.06, 0.06, steel, W, 8);
    const cc = caster.clone().add(V(x * 0.62, 0, 0));
    ring(m, cc, 0.2, 0.05, tyre, C, rot, TAU, 5, 16);
    seg(m, cc.clone().add(V(-0.05, 0, 0)), cc.clone().add(V(0.05, 0, 0)), 0.05, 0.05, steel, C, 6);
    // Frame: side rail, caster post, back post with handle, footrest hanger.
    seg(m, V(x * 0.66, seat - 0.08, -0.62), V(x * 0.66, seat - 0.08, 0.75), 0.04, 0.04, frame, F, 6);
    seg(m, V(x * 0.66, seat - 0.08, 0.7), V(x * 0.62, 0.55, 1.12), 0.04, 0.04, frame, F, 6);
    seg(m, V(x * 0.62, 0.55, 1.12), cc.clone().add(V(0, 0.05, -0.02)), 0.03, 0.03, steel, F, 5);
    seg(m, V(x * 0.66, axle.y, -0.2), V(x * 0.66, seat + 1.25, -0.75), 0.04, 0.04, frame, F, 6);
    seg(m, V(x * 0.66, seat + 1.25, -0.75), V(x * 0.66, seat + 1.27, -1.0), 0.05, 0.05, dark, F, 6);
    seg(m, V(x * 0.66, seat - 0.1, 0.72), V(x * 0.45, 0.4, 1.3), 0.035, 0.035, frame, F, 6);
    box(m, V(x * 0.7, seat + 0.35, -0.05), 0.04, 0.55, 1.0, darker(frame, 0.8), F);
  }
  box(m, V(0, seat - 0.04, 0.02), 1.3, 0.09, 1.35, 0x26282c, F);
  box(m, V(0, seat + 0.62, -0.73), 1.28, 1.05, 0.08, 0x26282c, F, new THREE.Euler(-0.12, 0, 0));
  box(m, V(0, 0.36, 1.38), 1.05, 0.05, 0.42, frame, F);
}

// Rest positions (authoring space, standing) of every bone; locals are differences from the parent.
function skeleton(me, bike) {
  const spec = [
    ["base", null, V()],
    ["hips", B.base, V(0, me.hipY, 0)],
    ["spine", B.hips, V(0, me.spineY, 0)],
    ["chest", B.spine, V(0, me.chestY, 0)],
    ["neck", B.chest, V(0, me.neckY, 0)],
    ["head", B.neck, V(0, me.headY, 0)],
    ["armL", B.chest, V(me.shX, me.shY, 0)],
    ["foreL", B.armL, V(me.shX, me.shY - me.ua, 0)],
    ["armR", B.chest, V(-me.shX, me.shY, 0)],
    ["foreR", B.armR, V(-me.shX, me.shY - me.ua, 0)],
    ["thighL", B.hips, V(me.hipX, me.hipY, 0)],
    ["shinL", B.thighL, V(me.hipX, me.hipY - me.l1, 0)],
    ["footL", B.shinL, V(me.hipX, me.ankle, 0)],
    ["thighR", B.hips, V(-me.hipX, me.hipY, 0)],
    ["shinR", B.thighR, V(-me.hipX, me.hipY - me.l1, 0)],
    ["footR", B.shinR, V(-me.hipX, me.ankle, 0)],
  ];
  if (bike && bike.bones) {
    const b = bike.bones;
    spec.push(["wheelR", B.base, b.wheelR], ["fork", B.base, b.fork], ["wheelF", B.fork, b.wheelF], ["crank", B.base, b.fork.clone()],
      ["pedalL", B.crank, b.fork.clone()], ["pedalR", B.crank, b.fork.clone()]);
  } else if (bike) {
    const {R, hub, bb, crank, pedalX} = BIKE;
    spec.push(["wheelR", B.base, V(0, R, -hub)], ["fork", B.base, bike.fork.clone()], ["wheelF", B.fork, V(0, R, hub)],
      ["crank", B.base, bb.clone()], ["pedalL", B.crank, bb.clone().add(V(-pedalX - 0.06, crank, 0))],
      ["pedalR", B.crank, bb.clone().add(V(pedalX + 0.06, -crank, 0))]);
  }
  const bones = [], rest = [];
  for (const [name, parent, at] of spec) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(parent === null ? at : at.clone().sub(rest[parent]));
    if (parent !== null) bones[parent].add(bone);
    bones.push(bone);
    rest.push(at);
  }
  return bones;
}

let material = null, users = 0;
function sharedMaterial() {
  if (!material) {
    material = new THREE.MeshLambertMaterial({vertexColors: true});
    material.name = "Street people";
    material.userData.shared = true;
  }
  users++;
  return material;
}

// Scratch objects for the pose, shared by every person (the update is synchronous).
const T = {
  qH: new THREE.Quaternion(), qS: new THREE.Quaternion(), qC: new THREE.Quaternion(), qA: new THREE.Quaternion(),
  qB: new THREE.Quaternion(), qI: new THREE.Quaternion(), e: new THREE.Euler(), a: V(), b: V(), c: V(), d: V(), k: V(),
  pole: V(), hip: V(), sh: V(), tgt: V(), look: V(),
};
const DOWNV = V(0, -1, 0), XAXIS = V(1, 0, 0);

// Two-bone IK in the space of `parentQ`: root joint at S, end target T, lengths l1 and l2, bend toward
// `pole`. Writes the two bones' local quaternions and returns the second bone's world quaternion in `out`.
function twoBone(upper, lower, parentQ, S, target, l1, l2, pole, out) {
  const d = T.d.copy(target).sub(S);
  let L = d.length();
  if (L < 1e-5) d.set(0, -1, 0), L = 1e-5;
  d.divideScalar(L);
  L = clamp(L, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995);
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = T.pole.copy(pole).addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1).addScaledVector(d, -d.z);
  p.normalize();
  const knee = T.k.copy(S).addScaledVector(d, a).addScaledVector(p, h);
  const end = T.c.copy(S).addScaledVector(d, L);
  const dir1 = T.a.copy(knee).sub(S).normalize(), dir2 = T.b.copy(end).sub(knee).normalize();
  const w1 = T.qA.setFromUnitVectors(DOWNV, dir1);
  upper.quaternion.copy(T.qI.copy(parentQ).invert()).multiply(w1);
  const w2 = out.setFromUnitVectors(DOWNV, dir2);
  lower.quaternion.copy(T.qI.copy(w1).invert()).multiply(w2);
  return out;
}

class StreetPerson {
  constructor(kind, id, opts = {}) {
    if (!NPC_KINDS.includes(kind)) throw new RangeError("Unknown street person " + kind);
    const random = rng(kind + "/" + id);
    this.kind = kind;
    this.id = id;
    this.random = random;
    this.n = random() * 100; // a number of its own, for idle motions
    const P = opts.preset || {};
    this.preset = P;
    this.label = P.label || null;
    const id0 = who(random, kind, P);
    this.me = measure(random, kind, {...id0, height: P.height, build: P.build});
    this.o = outfit(random, kind, id0, P.look);
    this.g = gaitStyle(this.me, this.o);
    this.style = opts.style || P.style || (random() < 0.7 ? "city" : "road");
    if (kind === "bike") this.fit = bikeFit(this.me, this.style);
    if (kind === "wheelchair") this.fit = chairFit(this.me);
    const m = new Mesher();
    buildPerson(m, this.me, this.o, kind);
    if (kind === "bike") buildBike(m, this.me, this.o, random, this.fit, this.style);
    if (kind === "wheelchair") buildChair(m, random, this.o);
    const geometry = m.finish();
    const bones = skeleton(this.me, this.fit);
    this.bones = bones;
    const mesh = new THREE.SkinnedMesh(geometry, sharedMaterial());
    mesh.name = kind === "bike" ? "Cyclist" : kind === "run" ? "Runner" : "Person";
    mesh.add(bones[0]);
    bones[0].updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    geometry.boundingSphere = new THREE.Sphere(V(0, 3, 0), kind === "bike" ? 4.2 : 4);
    mesh.boundingSphere = geometry.boundingSphere.clone();
    this.mesh = mesh;
    // The pivot turns the +Z-facing model to face three.js -Z, the forward of viewer/vehicles.js.
    const pivot = new THREE.Group();
    pivot.rotation.y = Math.PI;
    pivot.add(mesh);
    this.object = new THREE.Group();
    this.object.name = "Street " + kind;
    this.object.add(pivot);
    this.object.userData.kind = kind;
    this.object.userData.id = id;
    this.object.userData.npc = this;
    // State.
    this.phase = random();
    this.r = kind === "run" ? 1 : 0;
    this.m = 0;
    this.dist = 0;
    this.crank = random() * TAU;
    this.coast = 0;
    this.stop = 0;
    this.steer = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.glance = {t: 1 + random() * 4, yaw: 0, pitch: 0};
    this.curious = random() < 0.65; // looks at the camera when it comes close
    this.lookRadius = opts.lookRadius ?? 24;
    this.update(0, {speed: 0});
  }

  /** Same arguments as poseActor: east and north ft, heading clockwise from north (radians), ground ft. */
  place(x, y, heading = 0, elevation = 0) {
    if (typeof x === "object") ({x, y, heading = 0, elevation = 0} = x);
    this.object.position.set(x, elevation + 0.014, -y);
    this.object.rotation.y = -heading;
    return this;
  }

  /** Advance the pose. speed in ft/s (sets the stride or the pedalling), look: a world Vector3 or null,
   *  steer: radians (positive turns left), lean: radians of roll on a bicycle. */
  update(dt, opts = {}) {
    const speed = Math.max(0, opts.speed ?? 0);
    dt = clamp(dt, 0, 0.1);
    if (this.kind === "bike") this.ride(dt, speed, opts);
    else if (this.kind === "wheelchair") this.roll(dt, speed);
    else this.walk(dt, speed);
    this.head(dt, opts.look ?? null);
    return this;
  }

  walk(dt, speed) {
    const me = this.me, s = me.s, bn = this.bones, o = this.o;
    const want = this.kind === "run" ? 1 : smooth(5.4, 7.8, speed);
    this.r += (want - this.r) * damp(3, dt);
    this.m += (smooth(0.05, 1.3, speed) - this.m) * damp(6, dt);
    const r = this.r, m = this.m, v = Math.max(speed, 0.8);
    const g = this.g;
    const cycle = me.leg * g.stride * lerp(clamp(1.25 + 0.13 * v, 1.55, 2.2), clamp(1.15 + 0.15 * v, 1.9, 3.3), r);
    this.phase = frac(this.phase + (speed * dt) / cycle);
    const beta = lerp(0.6, 0.37, r), S = beta * cycle * m, ph = this.phase;
    const lift = lerp(0.3, 1.05, r) * s * g.lift;
    const fwd = side => Math.cos(TAU * (ph + LIMB[side].off)); // 1 when that leg is fully forward

    // Feet first: where each ankle is, how it is pitched, and whether it bears weight.
    const feet = {};
    for (const side of SIDES) {
      const t = frac(ph + LIMB[side].off);
      let z, y, pitch, c;
      const heelEnd = 0.13 * s * (1 - 0.5 * r) * m * g.heel;
      if (t < beta) {
        const u = t / beta, hr = smooth(0.72, 1, u);
        z = S / 2 - S * u;
        y = heelEnd * hr;
        pitch = m * g.heel * (-0.45 * hr * (1 - 0.3 * r) + 0.22 * (1 - r) * (1 - smooth(0, 0.16, u)));
        c = Math.min(1, u / 0.12, (1 - u) / 0.12);
      } else {
        const u = (t - beta) / (1 - beta);
        y = lift * m * Math.sin(Math.PI * Math.pow(u, 1 / (1 + 0.8 * r))) + heelEnd * (1 - smooth(0, 0.3, u));
        const e = Math.pow(u, 1 + 0.6 * r), ez = e * e * (3 - 2 * e);
        z = -S / 2 + S * ez;
        pitch = m * g.heel * lerp(-0.45 * (1 - 0.3 * r), 0.22 * (1 - r), smooth(0.1, 1, u));
        c = 0;
      }
      const idle = 1 - m;
      z += (side < 0 ? 0.1 : -0.07) * s * idle;
      const x = side * lerp(me.hipX * 1.08, me.hipX * lerp(0.82, 0.5, r), m) * g.width;
      feet[side] = {x, y: me.ankle + y, z, pitch, c, u: t < beta ? t / beta : 0};
    }

    // Hips: as high as the planted feet allow (the bob of a walk), lower and bouncing on a run.
    const top = me.hipY - s * (0.015 + 0.06 * r + g.bend) * m - g.bend * 0.5 * s * (1 - m) + r * m * 0.1 * s;
    let hy = top;
    for (const side of SIDES) {
      const f = feet[side];
      if (f.c <= 0) continue;
      const dx = f.x - side * me.hipX, reach = 0.985 * me.leg;
      const req = f.y + Math.sqrt(Math.max(0, reach * reach - f.z * f.z - dx * dx)) - r * 0.09 * s * Math.sin(Math.PI * f.u);
      hy = Math.min(hy, lerp(top, Math.min(top, req), f.c));
    }
    const breath = Math.sin(performanceTime() * 1.6 + this.n) * 0.006 * s * (1 - m);
    const sway = -0.035 * s * m * (1 - 0.6 * r) * g.sway * Math.cos(TAU * (ph - beta / 2));
    const shift = (1 - m) * 0.03 * s * Math.sin(performanceTime() * 0.35 + this.n * 1.7); // weight shift standing
    bn[B.hips].position.set(sway + shift, hy + breath, 0);
    const roll = -lerp(0.05, 0.035, r) * g.hip * m * Math.cos(TAU * (ph - beta / 2)) - shift * 0.4;
    const pelvisYaw = lerp(0.07, 0.11, r) * m * fwd(-1);
    T.qH.setFromEuler(T.e.set(0.05 * r * m, pelvisYaw, roll, "YXZ"));
    bn[B.hips].quaternion.copy(T.qH);

    // Torso: lean, counter-twist of the shoulders, a level gaze.
    const lean = lerp(0.04, 0.2, r) * m + (o.phone ? 0.06 : 0) + 0.015 + g.stoop;
    const chestYaw = -lerp(0.08, 0.17, r) * m * fwd(-1);
    bn[B.spine].quaternion.setFromEuler(T.e.set(lean * 0.55 - 0.05 * r * m, -pelvisYaw * 0.4, -roll * 0.5, "YXZ"));
    bn[B.chest].quaternion.setFromEuler(T.e.set(lean * 0.45 + 0.03 * r * m * Math.sin(2 * TAU * ph), chestYaw - pelvisYaw * 0.6, -roll * 0.3, "YXZ"));
    this.torsoPitch = lean;
    this.chestYaw = chestYaw;

    // Legs by IK, feet set level (or rolling through the step) in body space.
    const pole = T.tgt.set(0, 0.1, 1);
    for (const side of SIDES) {
      const L = LIMB[side], f = feet[side];
      const hip = T.hip.set(side * me.hipX, 0, 0).applyQuaternion(T.qH).add(bn[B.hips].position);
      const target = V(f.x, f.y, f.z);
      pole.set(side * 0.12, 0.1, 1);
      twoBone(bn[L.thigh], bn[L.shin], T.qH, hip, target, me.l1, me.l2, pole, T.qB);
      bn[L.foot].quaternion.copy(T.qI.copy(T.qB).invert()).multiply(T.qC.setFromAxisAngle(XAXIS, -f.pitch));
    }

    // Arms swing against the legs; a runner's are bent and pump.
    const chestPitch = lean;
    for (const side of SIDES) {
      const L = LIMB[side];
      if (o.phone && side === -1) {
        bn[L.arm].quaternion.setFromEuler(T.e.set(-0.42 - chestPitch, 0, side * 0.18, "XYZ"));
        bn[L.fore].quaternion.setFromEuler(T.e.set(-1.75, side * -0.35, 0, "YXZ"));
        continue;
      }
      const caneArm = o.cane && side > 0;
      const swing = lerp(0.3, 0.5, r) * m * fwd(-side) * (caneArm ? 0.55 : g.arm) + lerp(0.04, -0.05, r) * m + (caneArm ? 0.08 : 0);
      const abd = side * (lerp(0.1, 0.05, r) + 0.04 * (me.w - 1) + 0.03 * (1 - m));
      bn[L.arm].quaternion.setFromEuler(T.e.set(-(swing + chestPitch * 0.85), side * 0.06 * r, abd, "XYZ"));
      const elbow = lerp(0.18, 1.35, r) * (0.5 + 0.5 * m) + lerp(0.22, 0.35, r) * m * Math.max(0, fwd(-side)) + 0.08;
      bn[L.fore].quaternion.setFromEuler(T.e.set(-elbow, -side * 0.25 * r, 0, "YXZ"));
    }
  }

  ride(dt, speed, opts) {
    const me = this.me, s = me.s, bn = this.bones, fit = this.fit, {R, bb, crank, pedalX} = BIKE;
    this.dist += speed * dt;
    bn[B.wheelR].rotation.x = this.dist / R;
    bn[B.wheelF].rotation.x = this.dist / R;
    this.stop += ((speed < 0.35 ? 1 : 0) - this.stop) * damp(2.5, dt);
    const stop = this.stop;
    // Pedal, with spells of coasting.
    this.coast -= dt;
    if (this.coast < -6) this.coast = 1 + this.random() * 2.5;
    if (speed > 0.4 && this.coast <= 0) this.crank += (speed * dt) / 15 * TAU;
    if (stop > 0.02) this.crank += wrap(-2.0 - this.crank) * damp(3, dt) * stop;
    const th = this.crank;
    bn[B.crank].rotation.x = th;
    bn[B.pedalL].rotation.x = -th;
    bn[B.pedalR].rotation.x = -th;
    this.steer += (clamp(opts.steer ?? 0, -0.5, 0.5) - this.steer) * damp(5, dt);
    bn[B.fork].rotation.y = this.steer;
    const roll = (opts.lean ?? 0) + 0.13 * stop;
    bn[B.base].rotation.z = roll;

    // Seat: on the saddle, or forward off it with a foot down when stopped.
    bn[B.hips].position.copy(fit.hips).add(T.a.set(0, -0.1 * s * stop, 0.42 * stop));
    const bob = (1 - stop) * Math.sin(th * 2);
    T.qH.setFromEuler(T.e.set(0.05, 0.03 * bob, 0.025 * Math.sin(th) * (1 - stop) - roll * 0.7, "YXZ"));
    bn[B.hips].quaternion.copy(T.qH);
    const lean = fit.lean * (1 - 0.45 * stop);
    bn[B.spine].quaternion.setFromEuler(T.e.set(lean * 0.55 - 0.05, -0.02 * bob, 0, "YXZ"));
    bn[B.chest].quaternion.setFromEuler(T.e.set(lean * 0.45, 0.015 * bob, 0, "YXZ"));
    this.torsoPitch = lean;
    this.chestYaw = 0;

    // Feet on the pedals; one foot to the ground when stopped.
    for (const side of SIDES) {
      const L = LIMB[side], k = side > 0 ? 1 : -1;
      const pedal = T.d.set(side * pedalX, bb.y - k * crank * Math.cos(th), bb.z - k * crank * Math.sin(th));
      const target = V(pedal.x, pedal.y + 0.24 * s, pedal.z - 0.13 * s);
      let pitch = -0.12 - 0.2 * Math.sin(th + (k > 0 ? 0 : Math.PI));
      if (side < 0 && stop > 0.001) {
        // The ground beside the bike, in the leaning bike's space.
        const g = T.a.set(-0.82 * s, me.ankle, 0.35).applyAxisAngle(V(0, 0, 1), -roll);
        target.lerp(g, smooth(0, 1, stop));
        pitch = lerp(pitch, 0, stop);
      }
      const hip = T.hip.set(side * me.hipX, 0, 0).applyQuaternion(T.qH).add(bn[B.hips].position);
      twoBone(bn[L.thigh], bn[L.shin], T.qH, hip, target, me.l1, me.l2, V(side * 0.18, 0.3, 1), T.qB);
      bn[L.foot].quaternion.copy(T.qI.copy(T.qB).invert()).multiply(T.qC.setFromAxisAngle(XAXIS, -pitch));
    }

    // Hands on the grips, which turn with the fork.
    T.qS.copy(T.qH).multiply(bn[B.spine].quaternion);
    T.qC.copy(T.qS).multiply(bn[B.chest].quaternion);
    const spineAt = V().copy(bn[B.spine].position).applyQuaternion(T.qH).add(bn[B.hips].position);
    const chestAt = V().copy(bn[B.chest].position).applyQuaternion(T.qS).add(spineAt);
    const qChest = T.qC.clone();
    for (const side of SIDES) {
      const L = LIMB[side];
      const sh = V().copy(bn[L.arm].position).applyQuaternion(qChest).add(chestAt);
      const grip = V(side * fit.grip.x, fit.grip.y, fit.grip.z).applyAxisAngle(V(0, 1, 0), this.steer).add(fit.fork);
      twoBone(bn[L.arm], bn[L.fore], qChest, sh, grip, me.ua, me.reach, V(side * 0.7, -0.4, -0.5), T.qB);
    }
  }

  // Wheelchair: push strokes on the hand rims, the torso rocking into each stroke, then coasting.
  roll(dt, speed) {
    const me = this.me, s = me.s, bn = this.bones, fit = this.fit, {R, axle, track, rim} = CHAIR;
    this.dist += speed * dt;
    bn[B.wheelR].rotation.x = this.dist / R;
    bn[B.wheelF].rotation.x = this.dist / 0.25;
    this.stop += ((speed < 0.25 ? 1 : 0) - this.stop) * damp(2.5, dt);
    const stop = this.stop;
    this.push = (this.push || 0) + dt * (0.5 + 0.12 * speed) * (1 - stop);
    const u = frac(this.push), contact = u < 0.42, k = contact ? u / 0.42 : (u - 0.42) / 0.58;
    const a0 = -0.75, a1 = 0.85;
    let phi = contact ? lerp(a0, a1, smooth(0, 1, k)) : lerp(a1, a0, smooth(0, 1, k));
    let out = contact ? 0 : 0.1 * Math.sin(Math.PI * k), rr = rim + (contact ? 0 : 0.12 * Math.sin(Math.PI * k));
    phi = lerp(phi, 0.15, stop);
    out *= 1 - stop;
    const effort = contact ? Math.sin(Math.PI * k) * (1 - stop) : 0;
    bn[B.hips].position.copy(fit.hips);
    T.qH.setFromEuler(T.e.set(-0.06, 0, 0, "YXZ"));
    bn[B.hips].quaternion.copy(T.qH);
    const lean = 0.08 + 0.22 * effort;
    bn[B.spine].quaternion.setFromEuler(T.e.set(lean * 0.55, 0, 0, "YXZ"));
    bn[B.chest].quaternion.setFromEuler(T.e.set(lean * 0.45, 0, 0, "YXZ"));
    this.torsoPitch = lean - 0.06;
    this.chestYaw = 0;
    for (const side of SIDES) {
      const L = LIMB[side];
      const hip = T.hip.set(side * me.hipX, 0, 0).applyQuaternion(T.qH).add(bn[B.hips].position);
      const target = V(side * me.hipX * 0.95, fit.foot.y, fit.foot.z);
      twoBone(bn[L.thigh], bn[L.shin], T.qH, hip, target, me.l1, me.l2, V(0, 1, 0.4), T.qB);
      bn[L.foot].quaternion.copy(T.qI.copy(T.qB).invert()).multiply(T.qC.setFromAxisAngle(XAXIS, -0.1));
    }
    T.qS.copy(T.qH).multiply(bn[B.spine].quaternion);
    const qChest = T.qS.clone().multiply(bn[B.chest].quaternion);
    const spineAt = V().copy(bn[B.spine].position).applyQuaternion(T.qH).add(bn[B.hips].position);
    const chestAt = V().copy(bn[B.chest].position).applyQuaternion(T.qS).add(spineAt);
    for (const side of SIDES) {
      const L = LIMB[side];
      const sh = V().copy(bn[L.arm].position).applyQuaternion(qChest).add(chestAt);
      const hand = V(side * (track + 0.1 + out), axle.y + rr * Math.cos(phi), axle.z + rr * Math.sin(phi));
      twoBone(bn[L.arm], bn[L.fore], qChest, sh, hand, me.ua, me.reach, V(side * 0.8, -0.2, -0.6), T.qB);
    }
  }

  // The head turns to a target in reach and in front, and glances about otherwise.
  head(dt, look) {
    const s = this.me.s, bn = this.bones;
    let yaw = 0, pitch = 0;
    if (this.glance) {
      this.glance.t -= dt;
      if (this.glance.t <= 0) {
        const away = this.glance.yaw === 0 && this.random() < 0.7;
        this.glance.yaw = away ? (this.random() - 0.5) * (this.kind === "stand" ? 1.6 : 1.0) : 0;
        this.glance.pitch = away ? (this.random() - 0.6) * 0.3 : 0;
        this.glance.t = away ? 0.8 + this.random() * 1.6 : 2 + this.random() * 5;
      }
      yaw = this.glance.yaw;
      pitch = this.glance.pitch;
    }
    if (this.o.phone) pitch = -0.55;
    if (look && this.curious && dt > 0) {
      this.mesh.updateWorldMatrix(true, false);
      const p = this.mesh.worldToLocal(T.look.copy(look));
      const hy = this.me.headY + 0.3 * s, d = Math.hypot(p.x, p.z);
      const ly = Math.atan2(p.x, p.z);
      if (d < this.lookRadius && d > 1.5 && Math.abs(ly) < 1.75) {
        yaw = clamp(ly, -1.25, 1.25);
        pitch = clamp(Math.atan2(p.y - hy, d), -0.5, 0.45);
      }
    }
    const k = dt > 0 ? damp(3.5, dt) : 1;
    this.yaw += (yaw - this.yaw) * k;
    this.pitch += (pitch - this.pitch) * k;
    const rel = this.yaw - (this.chestYaw || 0), lvl = -(this.torsoPitch || 0);
    bn[B.neck].quaternion.setFromEuler(T.e.set(-this.pitch * 0.35 + lvl * 0.45, rel * 0.35, 0, "YXZ"));
    bn[B.head].quaternion.setFromEuler(T.e.set(-this.pitch * 0.65 + lvl * 0.5, rel * 0.65, 0, "YXZ"));
  }

  dispose() {
    this.object.removeFromParent();
    this.mesh.skeleton.dispose();
    this.mesh.geometry.dispose();
    if (--users === 0 && material) {
      material.dispose();
      material = null;
    }
  }
}

let clock0 = 0;
function performanceTime() {
  const now = typeof performance !== "undefined" ? performance.now() / 1000 : Date.now() / 1000;
  if (!clock0) clock0 = now;
  return now - clock0;
}

/** Make one person. kind: "walk", "run", "bike" or "stand"; the same id gives the same person.
 *  opts.style for a bicycle: "city" (upright) or "road" (lower bars); opts.lookRadius in ft. */
export function createNPC(kind, id = 0, opts = {}) {
  return new StreetPerson(kind, id, opts);
}
export {StreetPerson};

// A fixed cast of 30 to stand for the range of people out on Medford's streets: ages from school age
// to retirement, women and men, a range of skin tones and hair, and different errands and styles (a
// nurse on the way to a shift, a site worker, students, a parent with a child, someone in a hijab or a
// headwrap, a cane, a wheelchair). Invented people; no one is drawn from life. The mix of ages leans
// on the US Census ACS profile of Medford (about 1 in 6 under 18, 1 in 7 aged 65 or over) only loosely.
// `with` pairs a child with the adult it walks beside.
const sk = i => SKIN[i];
export const MEDFORD_CAST = [
  {label: "Older woman with a cane", kind: "walk", age: "older", body: "f", look: {skin: sk(0), hair: 0xe3e0da, hairStyle: "bun", coat: true, top: 0x5b2b2b, cane: true, glasses: true, hat: "none", scarf: true, accent: 0x7a3d8a}},
  {label: "Older man in a cap", kind: "walk", age: "older", body: "m", look: {skin: sk(1), hair: 0xa9a49e, hairStyle: "short", coat: true, top: 0x6f5a3c, hat: "cap", accent: 0x41364a, glasses: true, pack: "none"}},
  {label: "Older woman in a headwrap", kind: "walk", age: "older", body: "f", look: {skin: sk(6), hair: 0x17120f, coat: true, top: 0x1f3d63, headwear: "wrap", headwearColor: 0xe2b33c, pack: "bag", dress: false}},
  {label: "Older man in a wheelchair", kind: "wheelchair", age: "older", body: "m", look: {skin: sk(2), hair: 0xc9c5bf, hairStyle: "crop", coat: true, top: 0x2d3b4e, hat: "beanie", accent: 0x2e6f8e, glasses: true}},
  {label: "Retired man with a scarf", kind: "walk", age: "older", body: "m", look: {skin: sk(3), hair: 0xe3e0da, hairStyle: "bald", beard: true, coat: true, top: 0x7a6a55, scarf: true, accent: 0xc8402e, glasses: true}},
  {label: "Woman in a hijab", kind: "walk", age: "adult", body: "f", look: {skin: sk(3), headwear: "hijab", headwearColor: 0x2a4d5e, coat: true, top: 0xc4ad82, pack: "bag", bottom: 0x29344a}},
  {label: "Dad walking his son to school", kind: "walk", age: "adult", body: "m", look: {skin: sk(5), hair: 0x17120f, hairStyle: "crop", beard: true, coat: false, top: 0x3c553d, bottom: 0x3b4c69, pack: "none"}},
  {label: "Boy on the way to school", kind: "walk", age: "child", body: "m", with: 6, look: {skin: sk(5), hair: 0x17120f, hairStyle: "curly", top: 0xc94f3d, bottom: 0x29344a, pack: "backpack", hat: "none", coat: false}},
  {label: "Mum with her daughter", kind: "walk", age: "adult", body: "f", look: {skin: sk(1), hair: 0x6e4526, hairStyle: "pony", coat: true, top: 0x93412e, pack: "bag"}},
  {label: "Girl holding back to walk with mum", kind: "walk", age: "child", body: "f", with: 8, look: {skin: sk(1), hair: 0x6e4526, hairStyle: "pony", top: 0xe3b54a, legs: "tights", bottom: 0x8a5a8c, pack: "backpack", coat: false}},
  {label: "Teen in a hoodie on his phone", kind: "walk", age: "teen", body: "m", look: {skin: sk(2), hair: 0x2b1d14, hairStyle: "short", top: 0x5d6b78, hood: true, coat: false, bottom: 0x202024, pack: "backpack", phone: true}},
  {label: "High school student", kind: "walk", age: "teen", body: "f", look: {skin: sk(4), hair: 0x17120f, hairStyle: "curly", top: 0x5aa0a8, coat: false, bottom: 0x3b4c69, pack: "backpack"}},
  {label: "College student", kind: "walk", age: "adult", body: "f", height: 5.5, look: {skin: sk(6), hair: 0x17120f, hairStyle: "bun", top: 0x8a5a8c, coat: false, bottom: 0x202024, pack: "backpack", glasses: false}},
  {label: "Grad student with glasses", kind: "walk", age: "adult", body: "m", look: {skin: sk(1), hair: 0x17120f, hairStyle: "short", glasses: true, top: 0x2a4d5e, coat: true, bottom: 0x58504a, pack: "bag"}},
  {label: "Nurse heading to a shift", kind: "walk", age: "adult", body: "f", look: {skin: sk(5), hair: 0x17120f, hairStyle: "bun", coat: false, top: 0x4f9a9a, bottom: 0x4f9a9a, sleeves: "short", shoe: 0xe8e6df, pack: "bag"}},
  {label: "Site worker in a hi-vis vest", kind: "walk", age: "adult", body: "m", build: 1.15, look: {skin: sk(3), hair: 0x4a2f1d, hairStyle: "crop", beard: true, top: 0x3a3f4a, coat: false, vest: 0xd4ef3a, hat: "cap", accent: 0x2b2b30, bottom: 0x3b4c69, shoe: 0x6b4a33}},
  {label: "Office worker in a long coat", kind: "walk", age: "adult", body: "f", look: {skin: sk(2), hair: 0x2b1d14, hairStyle: "long", coat: true, top: 0x1d262e, bottom: 0x202024, pack: "bag", scarf: true, accent: 0xd7d2c6}},
  {label: "Man in an overcoat", kind: "walk", age: "adult", body: "m", look: {skin: sk(0), hair: 0x9a6a3a, hairStyle: "short", beard: true, coat: true, top: 0x41364a, bottom: 0x202024, pack: "none"}},
  {label: "Neighbour in a beanie", kind: "walk", age: "adult", body: "m", look: {skin: sk(4), hair: 0x17120f, hairStyle: "short", coat: false, top: 0x93412e, hat: "beanie", accent: 0x2f3a4a, bottom: 0x43382e}},
  {label: "Woman in a long dress", kind: "walk", age: "adult", body: "f", look: {skin: sk(7), hair: 0x17120f, hairStyle: "long", coat: false, dress: true, dressColor: 0xd98c6a, legs: "tights", bottom: 0x1d1d22, pack: "bag"}},
  {label: "Jogger in tights", kind: "run", age: "adult", body: "f", look: {skin: sk(0), hair: 0xc7a064, hairStyle: "pony", top: 0x2fa6d9, legs: "tights", hat: "band", accent: 0xf3f3ef}},
  {label: "Jogger in shorts", kind: "run", age: "adult", body: "m", look: {skin: sk(6), hair: 0x17120f, hairStyle: "crop", top: 0xff5a3c, legs: "shorts", hat: "none"}},
  {label: "Older jogger", kind: "run", age: "older", body: "m", look: {skin: sk(1), hair: 0xc9c5bf, hairStyle: "short", top: 0x7ac74f, legs: "tights", hat: "cap", accent: 0x2d3b4e}},
  {label: "Cross-country runner", kind: "run", age: "teen", body: "f", look: {skin: sk(3), hair: 0x2b1d14, hairStyle: "pony", top: 0xe84a8a, legs: "shorts", bottom: 0x22242a}},
  {label: "Commuter on a road bike", kind: "bike", age: "adult", body: "m", style: "road", look: {skin: sk(2), hair: 0x2b1d14, top: 0x1f3d63, helmet: 0xe8e6df, hat: "helmet", pack: "backpack"}},
  {label: "Cyclist with a basket", kind: "bike", age: "adult", body: "f", style: "city", look: {skin: sk(1), hair: 0x9a6a3a, hairStyle: "long", top: 0x3c553d, helmet: 0xf2c14e, hat: "helmet", pack: "none"}},
  {label: "Delivery rider", kind: "bike", age: "adult", body: "m", style: "city", look: {skin: sk(5), hair: 0x17120f, top: 0x2b2b30, helmet: 0x2b2b30, hat: "helmet", pack: "backpack"}},
  {label: "Teen on a bike", kind: "bike", age: "teen", body: "m", style: "city", look: {skin: sk(3), hair: 0x4a2f1d, top: 0xc94f3d, hat: "beanie", accent: 0x2f3a4a, pack: "backpack"}},
  {label: "Waiting for the bus", kind: "stand", age: "adult", body: "f", look: {skin: sk(2), hair: 0x17120f, hairStyle: "long", coat: true, top: 0x8a8f94, phone: true, pack: "backpack"}},
  {label: "Older man stopped for a chat", kind: "stand", age: "older", body: "m", look: {skin: sk(4), hair: 0xa9a49e, hairStyle: "short", beard: true, coat: true, top: 0x2d3b4e, hat: "cap", accent: 0x6f5a3c, phone: false}},
];

/** Make cast member i (0 to 29) of MEDFORD_CAST; the same i is always the same person. */
export function createCastMember(i, opts = {}) {
  const c = MEDFORD_CAST[i];
  // A cast member carries only what its entry names: no cane, phone or bare legs unless it says so.
  const look = {cane: false, phone: false, hood: false, vest: false, ...(c.kind === "run" ? {} : {legs: c.look.dress ? "tights" : "trousers"}), ...c.look};
  return new StreetPerson(c.kind, "cast-" + i, {...opts, preset: {...c, look}});
}

