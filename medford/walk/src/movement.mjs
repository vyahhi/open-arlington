// Movement and collisions: how it feels to move, after the Cambridge walk (viewer/walk.js).
//
// The walker is either on a street (a position on the street graph, viewer/navigation.mjs on
// data.nav) or off it on foot. Walk follows the street at 10 ft/s (Faster: 2x, 4x; Stroll in Display),
// takes the straightest way at each junction unless a turn was chosen, and eases the view round
// corners. The walked point trails the centreline by a few feet (a smoothed line that rounds the
// mapped polyline's kinks) and the view steers toward the route AHEAD feet on, the chosen turn
// included, so it holds the street ahead. Held keys (W A S D, the up and down arrows) move relative
// to the view and slide along structure walls (viewer/roam.mjs createWalls, fed from the loaded walk tiles); the left and right
// arrows, Q and E turn; Shift runs; Space starts and pauses Walk; Escape stops. Pressing Walk after
// roaming first walks back to the street, around nothing: a wall in the way stops it with a notice.
// Drag looks (grab the world), the wheel and a two-finger pinch step forward and back, a click or tap
// that does not drag emits "pick". With mouse capture on (Display), a click captures the pointer.
// Two views, as in Cambridge (viewer/walk.js changeView): Street, at eye height, and Rooftops, an oblique
// view from above the walker (38 degrees down, about 260 ft off) that keeps Walk, turns and keys working;
// up there a drag turns round the walker and tilts the view, the wheel and pinch come nearer or go further.
// Bike rides the street at Cambridge's cruising speed (viewer/bike.mjs, 12 mph) at a cyclist's eye height.
//
// Interface: createMovement(ctx) -> {frame(dt), goTo(x, y, heading), goStreet(x, y), goPlace(x, y, heading),
//   goAddress(x, y), setWalking(on), walking(), stepBy(feet), reverse(), lookAhead(), pace(), setPace(p),
//   junctions(), chooseTurn(item), jumpTurn(), clearTurn(), turn(), street(), position(), inside(x, y),
//   setCapture(on), view(), setView("street" | "roof"), riding(), setRiding(on)}
// Events emitted: walking (bool), moved, street (name), pace (pace), turn (item | null), notice (text),
//   escape, pick ({x, y}), view ("street" | "roof"), riding (bool), jump (a move to another place).
import {EYE_FT, tilesNear} from "./geo.mjs";
import {bearing, createWalls, rejoin} from "../../../viewer/roam.mjs";
import {faster, followTurn, walkRate} from "../../../viewer/walking.mjs";
import {BIKE_EYE_HEIGHT, CRUISE_SPEED} from "../../../viewer/bike.mjs";
import {viewFor} from "./views.mjs";
import {bodyGap} from "./life-streets.mjs";

const RAD = Math.PI / 180;
const TILT = 5 * RAD;            // Cambridge looks 5 degrees up along a street
const FARTHEST = 700;            // ft a walker may roam from any mapped street
const STEP = 28;                 // ft for the − and + buttons, as in Cambridge
const SNAP = 260;                // ft: a place or start further than this from a street is not moved to it
const TRAIL = 9;                 // ft: the walked point trails the centreline, rounding kinks and corners
const AHEAD = 38;                // ft: Walk looks at the route this far on
const CAR_GAP = 2;               // ft: held keys walk round a parked car's body this far off it (life.mjs parkedAround)
const GAP = 11;                  // ft: held keys stop this far from a wall (clear of a stoop's steps and railings; nearer, a window fills the view)
const NEAR = 4;                  // ft: on a sidewalk narrower than GAP, held keys still walk along the shopfronts this far off them
const SIDE = 2.5;                // ft: the walked point keeps within this of the centreline, side to side (round a corner it no longer cuts to the kerb)
const KEEP = 8;                  // ft: walking a main street on a phone, the eye keeps this far right of the centreline
const ROOF = {range: 260, angle: 38 * RAD, near: 110, far: 750, low: 16 * RAD, high: 80 * RAD}; // the Rooftops view, as in Cambridge
const KEYS = {KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", KeyQ: "q", KeyE: "e"};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const ang = (dx, dy) => Math.atan2(dx, dy);

// Walk tile structures ([row, struct, year, imagery, type, rings]) in the footprint shape
// viewer/roam.mjs createWalls reads: f[2] a solid type, f[3] rings in tenths, f.box in feet.
export function footprintsOf(structures) {
  return structures.map(b => {
    const rings = b[5];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of rings) for (const r of poly) for (let k = 0; k < r.length; k += 2) {
      if (r[k] < x0) x0 = r[k];
      if (r[k] > x1) x1 = r[k];
      if (r[k + 1] < y0) y0 = r[k + 1];
      if (r[k + 1] > y1) y1 = r[k + 1];
    }
    const f = [b[0], b[1], "BLDG", rings];
    f.box = [x0 / 10, y0 / 10, x1 / 10, y1 / 10];
    return f;
  });
}

export function createMovement(ctx) {
  const {camera, state} = ctx;
  const el = ctx.renderer.domElement;
  const held = new Set();
  let yaw = 0, tilt = 0, shownYaw = 0, shownTilt = 0, ease = 0;
  let pos = null, foot = [0, 0], auto = false, pendingTurn = null, snapWanted = null;
  let line = null, lineHeading = null; // the smoothed walked point on a street, and the heading Walk steers by
  let pace = readPace(), lastStreet = null, captureOn = false, holding = 0;
  let roof = readView() === "roof", range = ROOF.range, angle = ROOF.angle, riding = false, keep = null, kept = false;
  state.pace = pace;
  state.view = roof ? "roof" : "street";

  function readPace() {
    try {
      const p = new URLSearchParams(location.search).get("pace");
      return p === "stroll" ? "stroll" : p === "2" || p === "4" ? Number(p) : 1;
    } catch {
      return 1;
    }
  }

  function readView() {
    try {
      return new URLSearchParams(location.search).get("view");
    } catch {
      return null;
    }
  }

  // ---------- walls from the loaded walk tiles ----------

  const footprints = new Map(); // tile key -> createWalls footprints
  function tileFootprints(key) {
    const t = ctx.W.tiles.get(key);
    if (!t || !t.data) return;
    const list = footprintsOf(t.data.b || []);
    footprints.set(key, list);
    wallsKey = "";
  }
  ctx.on("tile", tileFootprints);
  ctx.on("untile", key => {
    footprints.delete(key);
    wallsKey = "";
  });
  let walls = createWalls([]), wallsKey = "";
  function wallsAt(x, y) {
    const key = Math.round(x / 25) + "," + Math.round(y / 25);
    if (key === wallsKey) return walls;
    wallsKey = key;
    const near = [], r = 90;
    for (const w of tilesNear(x, y, r))
      for (const f of footprints.get(w.key) || [])
        if (x > f.box[0] - r && x < f.box[2] + r && y > f.box[1] - r && y < f.box[3] + r) near.push(f);
    walls = createWalls(near);
    return walls;
  }

  // ---------- where the walker is ----------

  const nav = () => ctx.data.nav;
  function at() {
    const n = nav();
    if (pos && n) {
      const s = n.sample(pos);
      if (Number.isFinite(s.x)) return foot ? {...s, x: foot[0], y: foot[1]} : line ? {...s, x: line[0], y: line[1]} : s;
    }
    return {x: foot ? foot[0] : state.x, y: foot ? foot[1] : state.y, dx: 0, dy: 0, name: ""};
  }
  // A point on the route this many feet on: the chosen turn's street past its junction, otherwise
  // the straightest way, as Walk would go.
  function routeAt(feet) {
    const n = nav();
    const p = pendingTurn && feet >= pendingTurn.distance ? n.advance(pendingTurn.pos, feet - pendingTurn.distance)
      : n.advance(pos, feet);
    return n.sample(p);
  }
  // The way Walk faces: from the walked point toward the route AHEAD feet on.
  function pathHeading() {
    const s = at();
    const own = s.dx || s.dy ? ang(s.dx, s.dy) : yaw;
    if (!pos || foot || !nav()) return own;
    const a = routeAt(AHEAD);
    const dx = a.x - s.x, dy = a.y - s.y;
    return Math.hypot(dx, dy) > 4 ? ang(dx, dy) : own;
  }
  // Back on the centreline (after a jump or a step of the buttons).
  function onLine() {
    line = null;
    lineHeading = null;
    keep = null;
    kept = false;
  }
  const heading = () => ({dx: Math.sin(yaw), dy: Math.cos(yaw)});
  function rail(x, y) {
    const n = nav();
    return n ? n.nearest(x, y, heading()) : null;
  }
  function turnToPath() {
    yaw = pathHeading();
    lineHeading = foot ? null : yaw;
    tilt = TILT;
    ease = 0.45;
  }

  function place() {
    const s = at();
    state.x = s.x;
    state.y = s.y;
    ctx.save();
    if (s.name !== lastStreet) {
      lastStreet = s.name;
      ctx.emit("street", s.name);
    }
  }

  // ---------- jumps ----------

  function look(h, t = 0) {
    yaw = shownYaw = h * RAD;
    tilt = shownTilt = t;
    ease = 0;
  }

  // Exactly here (an address with coordinates, the capture views, the hash).
  function goTo(x, y, h) {
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    // A named place with a chosen opening view (views.mjs) stands there, on its street, facing its way.
    const v = state.place ? placeView(x, y, state.place) : null;
    const tall = v && v.portrait !== undefined && innerHeight > innerWidth;
    if (v) {
      state.place = null;
      [x, y, h] = [v.x, v.y, tall ? v.portrait : v.heading];
    }
    foot = [x, y];
    pos = rail(x, y);
    onLine();
    // On a street (a view, or a link copied while walking): stand exactly here, on the walked line.
    if (pos && pos.dist < (v ? 3 : 6)) {
      foot = null;
      line = [x, y];
    }
    look(h, tall && v.portraitTilt !== undefined ? v.portraitTilt * RAD : TILT);
    snapWanted = null;
    // A place given by name (the default start, #medford-square) stands on its nearest street.
    if (state.place) snapWanted = {x, y, h};
    state.place = null;
    if (snapWanted && nav()) snap();
    place();
    ctx.emit("moved");
  }
  function placeView(x, y, key) {
    const places = (ctx.data.manifest && ctx.data.manifest.places) || [];
    const p = places.find(q => q.key === key) || places.find(q => Math.hypot(q.point[0] / 10 - x, q.point[1] / 10 - y) < 1);
    return p ? viewFor(p.key) : null;
  }
  function snap() {
    const {x, y, h} = snapWanted;
    snapWanted = null;
    yaw = h * RAD;
    const road = rail(x, y);
    if (!road || road.dist > SNAP) return;
    pos = road;
    foot = null;
    onLine();
    turnToPath();
    shownYaw = yaw;
    shownTilt = tilt;
    ease = 0;
    place();
  }
  ctx.on("layers", () => {
    if (snapWanted) snap();
    else if (foot) {
      pos = rail(...foot);
      // The opening view, set before the streets were in: on its street, it stands on the walked line.
      if (pos && pos.dist < 6) {
        line = foot;
        foot = null;
      }
    } else if (pos) pos = rail(...(line || [state.x, state.y]));
    wallsKey = "";
    lastStreet = null;
    place();
  });

  // A named place: stand on the nearest street, facing along it near the given heading.
  function goPlace(x, y, h = 0) {
    state.place = "named";
    goTo(x, y, h);
    state.place = null;
  }
  // A point on the map: the nearest street to it, facing along the way you were looking.
  function goStreet(x, y) {
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    const road = rail(x, y);
    if (!road) return goTo(x, y, yaw / RAD);
    pos = road;
    foot = null;
    onLine();
    turnToPath();
    place();
    ctx.emit("moved");
  }
  // An address: the nearest street, turned to face the parcel's label point.
  function goAddress(x, y) {
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    const n = nav();
    const road = n ? n.nearest(x, y) : null;
    if (!road || road.dist > SNAP) return goTo(x, y, yaw / RAD);
    pos = road;
    foot = null;
    onLine();
    const s = at();
    yaw = shownYaw = ang(x - s.x, y - s.y);
    tilt = shownTilt = TILT;
    ease = 0;
    place();
    ctx.emit("moved");
  }

  // ---------- Walk, steps and turns ----------

  function setWalking(on) {
    if (on && !nav()) return;
    if (on && !pos) pos = rail(...(foot || [state.x, state.y]));
    if (on && !pos) return;
    if (on === auto) return;
    auto = on;
    if (!on && riding) setRiding(false);
    ctx.emit("walking", on);
  }
  // Bike: ride the street at 12 mph (the pace multiplies it, as it does Walk) at a cyclist's eye height.
  function setRiding(on) {
    if (on === riding) return;
    riding = on;
    ctx.emit("riding", on);
    if (on) setWalking(true);
    if (on && !auto) {
      riding = false;
      ctx.emit("riding", false);
    }
  }
  const rate = () => riding ? CRUISE_SPEED * (pace === "stroll" ? 1 : pace) : walkRate({pace, light: ""}, 0);
  // Street or Rooftops.
  function setView(v) {
    const on = v === "roof";
    if (on === roof) return;
    roof = on;
    if (on && document.pointerLockElement === el) document.exitPointerLock();
    state.view = on ? "roof" : "street";
    ctx.save();
    ctx.emit("view", on ? "roof" : "street");
  }
  function setPace(p) {
    pace = state.pace = p;
    ctx.save();
    ctx.emit("pace", p);
  }
  function clearTurn() {
    if (!pendingTurn) return;
    pendingTurn = null;
    ctx.emit("turn", null);
  }
  function notice(text) {
    ctx.emit("notice", text);
  }

  // Along the street by feet (negative goes back). Walks back to the street first after roaming.
  // smooth: the walked point follows the centreline TRAIL feet behind (Walk, held − and +);
  // otherwise it lands on it (a step of the buttons).
  function step(feet, smooth = true) {
    const n = nav();
    if (!n) return;
    if (!pos) pos = rail(...(foot || [state.x, state.y]));
    if (!pos) return;
    const prev = at(), was = n.sample(pos);
    if (foot) {
      const r = rejoin(wallsAt(...foot), foot, n.sample(pos), feet);
      if (r.blocked) {
        setWalking(false);
        notice("A building is in the way. Walk round it with W A S D, or tap the map to go back to a street.");
        return;
      }
      foot = r.foot;
      feet = r.feet;
    }
    if (feet && pendingTurn) {
      const r = followTurn(n, pos, feet, pendingTurn);
      pos = r.pos;
      pendingTurn = r.turn;
      if (!pendingTurn) ctx.emit("turn", null);
    } else if (feet) pos = n.advance(pos, feet);
    const now = n.sample(pos);
    const moved = Math.hypot(now.x - was.x, now.y - was.y);
    if (!foot) {
      if (!smooth) line = null;
      else {
        const from = line || [prev.x, prev.y];
        const k = 1 - Math.exp(-moved / TRAIL);
        line = [from[0] + (now.x - from[0]) * k, from[1] + (now.y - from[1]) * k];
        // Side to side, no more than SIDE feet off the centreline: past a corner the trailing point
        // would otherwise cut across toward the inside kerb.
        if (now.dx || now.dy) {
          const nx = now.dy, ny = -now.dx, side = (line[0] - now.x) * nx + (line[1] - now.y) * ny;
          if (Math.abs(side) > SIDE) {
            const cut = side - Math.sign(side) * SIDE;
            line = [line[0] - nx * cut, line[1] - ny * cut];
          }
        }
      }
    }
    const next = at();
    if (moved < 1e-4 && Math.hypot(next.x - prev.x, next.y - prev.y) < 1e-4) {
      setWalking(false);
      if (!held.size) notice("End of this street. Turn round, or tap the map to choose another street.");
      return;
    }
    if (!foot) {
      // Keep any look the walker has turned to, relative to the way the route goes.
      const h = pathHeading();
      if (lineHeading !== null) {
        const d = wrap(h - lineHeading);
        yaw += d;
        if (Math.abs(d) > 0.002) ease = Math.max(ease, 0.2);
      }
      lineHeading = h;
    }
    place();
    ctx.emit("moved");
  }

  // Bends tried in turn for a free move near a wall: straight on, then each side, up to 80 degrees off.
  const ROAM_BENDS = [0];
  for (let t = 0.1; t < 1.41; t += 0.1) ROAM_BENDS.push(t, -t);
  // How crowded a point is: of 12 points GAP feet round it, how many fall inside a structure.
  function ring(walls, x, y, r) {
    let c = 0;
    for (let k = 0; k < 12; k++) if (walls.inside(x + r * Math.sin(k * Math.PI / 6), y + r * Math.cos(k * Math.PI / 6))) c++;
    return c;
  }
  const crowd = (walls, x, y) => ring(walls, x, y, GAP);
  // Free movement relative to the view, sliding along walls. viewer/roam.mjs keeps the eye 2 ft off a
  // footprint, flush with a shop sign; here a move that would bring a wall nearer than GAP feet bends
  // along it (up to 80 degrees off) or stops, so the walker halts with the façade in view.
  function roam(dir, feet) {
    const from = foot || [at().x, at().y];
    const w = wallsAt(...from), c0 = crowd(w, ...from);
    // Parked cars are solid too: a move may not bring the walker nearer than CAR_GAP to one's body
    // (one already that near may still step away from it).
    const life = ctx.get("life"), cars = life && life.parkedAround ? life.parkedAround(...from) : [];
    const gap = p => cars.reduce((g, car) => Math.min(g, bodyGap(car, p[0], p[1])), Infinity);
    const g0 = gap(from);
    let next = null, beside = null;
    // The smallest bend that works, in steps of about 6 degrees, at the full pace: coarse bends taken at
    // a reduced pace made a walker held against a slanting façade swing 29 degrees and slow down every
    // few frames, which reads as jitter with the wall a few feet away.
    for (const t of ROAM_BENDS) {
      const c = Math.cos(t), s = Math.sin(t), bx = dir[0] * c + dir[1] * s, by = dir[1] * c - dir[0] * s;
      const p = w.move(...from, bx * feet, by * feet);
      if (Math.hypot(p[0] - from[0], p[1] - from[1]) < 1e-4) continue;
      if (cars.length) {
        const g = gap(p);
        if (g < CAR_GAP && g < g0) continue;
      }
      if (crowd(w, ...p) <= c0) {
        next = p;
        break;
      }
      // A sidewalk narrower than GAP: the shopfront beside the walker comes nearer than GAP whichever
      // way they step, so the crowd count rises with every step along it. Walking past is still fine
      // when nothing stands ahead: keep the smallest such bend in case no bend keeps the count down.
      const n = Math.hypot(bx, by) || 1, l = Math.hypot(dir[0], dir[1]) || 1;
      if (!beside && (bx * dir[0] + by * dir[1]) / (n * l) > 0.7 &&
          !w.inside(p[0] + bx / n * GAP, p[1] + by / n * GAP) && !w.inside(p[0] + bx / n * GAP / 2, p[1] + by / n * GAP / 2) &&
          ring(w, ...p, NEAR) === 0)
        beside = p;
    }
    if (!next) next = beside;
    if (!next) return;
    const n = nav();
    if (n) {
      const road = n.nearest(next[0], next[1], heading());
      if (road && road.dist > FARTHEST && road.dist > n.nearest(...from).dist) return;
      pos = road;
    }
    clearTurn();
    foot = next;
    onLine();
    place();
    ctx.emit("moved");
  }

  const api = {
    goTo, goStreet, goPlace, goAddress, setWalking, setPace,
    walking: () => auto,
    riding: () => riding,
    setRiding,
    view: () => roof ? "roof" : "street",
    setView,
    toggleRide() {
      if (riding) return setWalking(false);
      if (!auto && pos && !foot) {
        const s = at();
        if (Math.cos(ang(s.dx, s.dy) - yaw) < Math.cos(1.1)) turnToPath();
      }
      setRiding(true);
    },
    toggleWalk() {
      if (riding) {
        riding = false;
        ctx.emit("riding", false);
        if (auto) return;
      }
      if (!auto && pos && !foot) {
        const s = at();
        if (Math.cos(ang(s.dx, s.dy) - yaw) < Math.cos(1.1)) turnToPath();
      }
      setWalking(!auto);
    },
    stepBy(feet) {
      setWalking(false);
      step(feet, false);
    },
    // Hold − or +: walk along the street at the Walk rate until released (0).
    hold(dir) {
      holding = dir;
      if (dir) setWalking(false);
    },
    reverse() {
      clearTurn();
      if (!pos) pos = rail(...(foot || [state.x, state.y]));
      if (!pos) return;
      pos = {...pos, dir: -pos.dir};
      onLine();
      turnToPath();
    },
    lookAhead: turnToPath,
    pace: () => pace,
    nextPace: () => setPace(faster(pace === "stroll" ? 1 : pace)),
    junctions() {
      if (!pos) pos = rail(...(foot || [state.x, state.y]));
      return pos && nav() ? nav().junctions(pos) : [];
    },
    chooseTurn(item) {
      pendingTurn = item;
      ctx.emit("turn", item);
      turnToPath();
      setWalking(true);
    },
    // Skip ahead to the chosen street's entry and walk on from there.
    jumpTurn() {
      if (!pendingTurn) return;
      pos = pendingTurn.pos;
      foot = null;
      onLine();
      clearTurn();
      turnToPath();
      shownYaw = yaw;
      place();
      ctx.emit("moved");
    },
    clearTurn,
    turn: () => pendingTurn,
    street: () => at().name || "",
    position: () => ({...at(), yaw, onStreet: !foot}),
    inside: (x, y) => wallsAt(x, y).inside(x, y),
    setCapture(on) {
      captureOn = on;
      if (!on && document.pointerLockElement === el) document.exitPointerLock();
    },
  };

  // ---------- keys ----------

  const typing = e => e.target.closest && e.target.closest("input, select, textarea, [contenteditable]");
  // While a ride runs (ride-panel.mjs) the camera follows the vehicle: the walking keys do not move the
  // walker, and drag, wheel and pinch turn and zoom the ride's view instead. Escape still ends it.
  const ride = () => (ctx.W.ride && ctx.W.ride.on ? ctx.W.ride : null);
  addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Escape") {
      setWalking(false);
      clearTurn();
      ctx.emit("escape");
      return;
    }
    if (typing(e) || ride()) return;
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") held.add("Shift");
    const k = KEYS[e.code];
    if (k) {
      e.preventDefault();
      if (!e.repeat) {
        held.add(k);
        if (k !== "ArrowLeft" && k !== "ArrowRight" && k !== "q" && k !== "e") setWalking(false);
      }
    }
    if (e.code === "Space" && (e.target === el || e.target === document.body)) {
      e.preventDefault();
      if (!e.repeat) api.toggleWalk();
    }
  });
  addEventListener("keyup", e => {
    held.delete(KEYS[e.code]);
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") held.delete("Shift");
  });
  addEventListener("blur", () => held.clear());

  // ---------- pointer: drag to look, click to pick, pinch and wheel to step ----------

  const touches = new Map();
  let drag = null, pinch = null;
  el.addEventListener("pointerdown", e => {
    if (document.pointerLockElement === el) {
      if (e.button === 0) {
        setWalking(false);
        ctx.emit("pick", {x: innerWidth / 2, y: innerHeight / 2});
      }
      return;
    }
    el.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      drag = null;
      setWalking(false);
      return;
    }
    if (captureOn && !roof && !ride() && e.pointerType === "mouse" && e.button === 0 && el.requestPointerLock) {
      el.requestPointerLock();
    }
    drag = {x: e.clientX, y: e.clientY, yaw, tilt, angle, moved: false, lx: e.clientX, ly: e.clientY};
  });
  el.addEventListener("pointermove", e => {
    if (document.pointerLockElement === el) {
      yaw += e.movementX * 0.0015;
      tilt = Math.min(1.32, Math.max(-1.05, tilt - e.movementY * 0.0015));
      shownYaw = yaw;
      shownTilt = tilt;
      return;
    }
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch !== null && touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const feet = Math.max(-12, Math.min(12, (d - pinch) * 0.12));
      if (ride()) ride().zoom(d / pinch);
      else if (roof) zoom(d / pinch);
      else if (feet) roam(bearing(new Set(["w"]), yaw), feet);
      pinch = d;
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (ride()) {
      ride().look(e.clientX - drag.lx, e.clientY - drag.ly);
      drag.lx = e.clientX;
      drag.ly = e.clientY;
      return;
    }
    yaw = shownYaw = drag.yaw - dx * 0.005;
    // From the rooftops, dragging down looks more steeply down, as in Cambridge.
    if (roof) angle = Math.min(ROOF.high, Math.max(ROOF.low, drag.angle + dy * 0.004));
    else tilt = shownTilt = Math.min(1.32, Math.max(-1.05, drag.tilt + dy * 0.004));
    ease = 0;
  });
  const up = e => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (drag && !drag.moved && e.type === "pointerup") {
      setWalking(false);
      ctx.emit("pick", {x: e.clientX, y: e.clientY});
    }
    drag = null;
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", e => {
    e.preventDefault();
    if (ride()) return void ride().zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
    setWalking(false);
    const feet = Math.max(-24, Math.min(24, -e.deltaY * 0.065));
    if (roof) zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
    else roam(bearing(new Set(["w"]), yaw), feet);
  }, {passive: false});
  // Nearer (k > 1) or further from the walker in the Rooftops view.
  function zoom(k) {
    range = Math.min(ROOF.far, Math.max(ROOF.near, range / k));
  }

  // ---------- each frame ----------

  function frame(dt) {
    // While a ride runs the camera is the ride's (ride-panel.mjs): leave it where the last frame put it,
    // so the street block, structures, trees and tiles, which build round the camera, follow the ride
    // rather than staying where the walker boarded.
    if (ride()) return;
    if (held.has("ArrowLeft") || held.has("q")) yaw -= 1.25 * dt;
    if (held.has("ArrowRight") || held.has("e")) yaw += 1.25 * dt;
    if (held.has("ArrowLeft") || held.has("q") || held.has("ArrowRight") || held.has("e")) shownYaw = yaw;
    const dir = bearing(held, yaw);
    // From the rooftops held keys cover ground three times as fast: a block a few seconds.
    if (dir) roam(dir, dt * walkRate({pace, light: ""}, 0) * (held.has("Shift") ? 3 : 1) * (roof ? 3 : 1));
    else if (auto) step(dt * rate());
    else if (holding) step(holding * dt * walkRate({pace, light: ""}, 0));
    // The view eases round corners and after a jump; dragging sets it at once.
    const k = ease > 0 ? 1 - Math.exp(-dt / Math.max(0.05, ease / 3)) : 1;
    shownYaw += wrap(yaw - shownYaw) * k;
    shownTilt += (tilt - shownTilt) * k;
    if (Math.abs(wrap(yaw - shownYaw)) < 1e-4 && Math.abs(tilt - shownTilt) < 1e-4) ease = 0;
    const s = at(), ground = ctx.data.terrain.surface(s.x, s.y);
    if (roof) {
      // Behind and above the walker, looking down at a point 15 ft over the walker's ground
      // (viewer/walk.js); never lower than 30 ft over a hill behind.
      const hor = range * Math.cos(angle), fx = Math.sin(shownYaw), fy = Math.cos(shownYaw);
      const x = s.x - fx * hor, y = s.y - fy * hor, level = ground + 15;
      const z = Math.max(level + range * Math.sin(angle), ctx.data.terrain.surface(x, y) + 30);
      camera.position.set(x, z, -y);
      camera.rotation.y = -shownYaw;
      camera.rotation.x = -Math.atan2(z - level, hor);
    } else {
      // A phone's narrow frame, on the centreline of a wide main street, is mostly asphalt: once walking,
      // keep to the right, nearer one row of fronts (eased in and out; the walked line stays on the centre,
      // and an opening view stands where views.mjs puts it until Walk or Bike starts).
      kept = kept || auto;
      const n = nav(), major = n && pos && !foot && ctx.phone() && innerHeight > innerWidth && ctx.data.streets.paths[pos.i]?.[2];
      const want = kept && major && (s.dx || s.dy) ? KEEP : 0;
      keep = keep === null ? want : keep + (want - keep) * (1 - Math.exp(-dt * 1.5));
      const ex = s.x + (s.dy || 0) * keep, ey = s.y - (s.dx || 0) * keep;
      camera.position.set(ex, ctx.data.terrain.surface(ex, ey) + (riding ? BIKE_EYE_HEIGHT : EYE_FT), -ey);
      camera.rotation.y = -shownYaw;
      camera.rotation.x = shownTilt;
    }
    const h = ((yaw / RAD) % 360 + 360) % 360;
    if (Math.abs(h - state.heading) > 0.05) {
      state.heading = h;
      ctx.save();
    }
  }

  return {frame, ...api};
}
