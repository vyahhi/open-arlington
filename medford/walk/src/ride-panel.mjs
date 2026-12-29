// Ride along in the Medford Walk: the camera, the ride panel, and the start and end of a ride. The
// rules are in ride.mjs; this module applies them to the live vehicle life.mjs draws.
//
// A ride is offered only while Live MBTA vehicles is on in Illustrated mode, and only for a vehicle
// drawn now. It follows that vehicle's drawn pose each frame, after the street life has moved it and
// before the light renders, so the view is never ahead of the MBTA's latest report. It asks the MBTA
// nothing: the Live vehicles poll is the only source. It changes the camera only, never ctx.state,
// so the address keeps the walker's place and getting off puts the view back there. Nothing is saved.
//
// Interface: createRide(ctx) -> {frame(dt), mode()}; public: start(id), end(reason), on, ride, card(id),
// look(dx, dy), zoom(k), toggle(), rideable(trip), state.
import {clock, isRail} from "./departures.mjs";
import {aim, distanceText, easeAngle, endMessage, follow, look, rideEnd, rideTitle, startRide, stopsAhead, toggleView,
  vehicleForTrip, zoom} from "./ride.mjs";

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const STATUS = {STOPPED_AT: "Stopped at a stop", INCOMING_AT: "Arriving at a stop", IN_TRANSIT_TO: "Between stops"};

export function createRide(ctx) {
  const {camera, data} = ctx;
  const panel = $("ride"), title = $("ride-title"), meta = $("ride-meta"), stops = $("ride-stops"), viewButton = $("ride-view");
  const brief = $("ride-brief"), more = $("ride-more");
  let ride = null, panelAt = 0, stopIndex = null, routeNames = null, lastEnd = "";
  const life = () => ctx.get("life");
  const live = () => ctx.W.live;

  function lookups() {
    if (stopIndex) return;
    const {rail, bus} = data.transit;
    stopIndex = new Map((bus?.stops || []).map(s => [s.id, s]));
    routeNames = new Map([...(rail?.routes || []), ...(bus?.routes || [])].map(r => [r.id, r.name]));
  }
  const name = route => (routeNames && routeNames.get(route)) || route;
  /** May a ride start on this vehicle now? */
  function available(id) {
    const l = live();
    return !!(l && l.on && ctx.state.mode !== "geometry" && life().livePose(id));
  }

  // ---------- start and end ----------

  function start(id) {
    lookups();
    if (!available(id)) {
      ctx.get("ui").notice("Ride along needs a live vehicle drawn now: turn on Live MBTA vehicles in Display.", 5000);
      return false;
    }
    const pose = life().livePose(id);
    const m = ctx.get("movement");
    m.setWalking(false);
    m.clearTurn();
    if (document.pointerLockElement) document.exitPointerLock();
    ride = startRide({id, route: pose.row.route, headsign: pose.row.headsign, trip: pose.row.trip, kind: pose.kind},
      {now: Date.now(), view: ride ? ride.view : "chase"});
    ride.yaw = pose.heading;
    lastEnd = "";
    document.body.dataset.riding = ride.kind;
    $("info").hidden = true;
    // On a narrow screen the board and the ride panel would share the bottom: the ride wins.
    if (matchMedia("(max-width:790px),(max-width:1000px) and (max-height:530px)").matches && ctx.W.board) {
      ctx.W.board.close();
      if (ctx.W.reports) ctx.W.reports.close();
    }
    expand(false);
    panel.hidden = false;
    panelAt = 0;
    render(pose);
    ctx.get("ui").notice("Riding along. Drag to look round. Esc or Get off to walk again.", 4000);
    $("ride-off").focus({preventScroll: true});
    return true;
  }

  function end(reason = "exit") {
    if (!ride) return;
    const kind = ride.kind;
    ride = null;
    lastEnd = reason;
    delete document.body.dataset.riding;
    panel.hidden = true;
    ctx.get("ui").notice(endMessage(reason, kind), reason === "exit" ? 3000 : 6000);
    ctx.renderer.domElement.focus({preventScroll: true});
    // The walker's own camera comes back on the next frame (movement.mjs sets it every frame).
  }

  // ---------- the panel ----------

  function render(pose) {
    const r = ride, row = pose.row, l = live();
    title.textContent = rideTitle(r, name(r.route));
    title.dataset.line = isRail(r.route) ? r.route.split("-")[0] : "bus";
    const checked = l && l.checked ? "checked " + clock(l.checked) + " ET" : "";
    meta.textContent = [STATUS[row.status] || "", "MBTA position reported " + clock(row.updated) + " ET", checked].filter(Boolean).join(" · ");
    lookups();
    const shape = pose.item && pose.item.shape;
    const ahead = stopsAhead(shape, pose.item ? pose.item.s : NaN, {route: r.route, stopIndex, stations: data.transit.rail?.stations || []});
    const items = ahead.map(s => {
      const li = document.createElement("li");
      const b = document.createElement("strong");
      b.textContent = s.name;
      const d = document.createElement("small");
      d.textContent = distanceText(s.ahead);
      li.append(b, d);
      return li;
    });
    if (!items.length) {
      const li = document.createElement("li");
      li.className = "ride-none";
      li.textContent = "No more mapped stops in Medford on this route.";
      items.push(li);
    }
    stops.replaceChildren(...items);
    // The phone's bar: the status, the report's time and the next stop on two short lines.
    const line = document.createElement("span"), next = document.createElement("span");
    line.textContent = ["Live MBTA", STATUS[row.status] || "", clock(row.updated) + " ET"].filter(Boolean).join(" · ");
    next.textContent = ahead.length ? "Next in " + distanceText(ahead[0].ahead) + ": " + ahead[0].name : "No more mapped stops in Medford";
    brief.replaceChildren(line, next);
    viewButton.textContent = r.view === "chase" ? "Seat view" : "Chase view";
    viewButton.setAttribute("aria-label", r.view === "chase" ? "Switch to the seat view at the front" : "Switch to the chase view behind");
  }

  // ---------- each frame ----------

  function frame(dt) {
    if (!ride) return;
    const l = live(), pose = l ? life().livePose(ride.id) : null;
    const reason = rideEnd(ride, {liveOn: !!(l && l.on), mode: ctx.state.mode, pose, where: l ? l.where(ride.id) : undefined, boundary: data.boundary});
    if (reason) return end(reason);
    ride.yaw = easeAngle(ride.yaw, pose.heading, dt);
    const ground = (x, y) => data.terrain.surface(x, y);
    const {eye, at} = follow(pose, ride, ground);
    const {yaw, pitch} = aim(eye, at);
    camera.position.set(eye[0], eye[2], -eye[1]);
    camera.rotation.order = "YXZ";
    camera.rotation.y = -yaw;
    camera.rotation.x = pitch;
    camera.rotation.z = 0;
    const now = performance.now();
    if (now - panelAt > 250) {
      panelAt = now;
      render(pose);
    }
  }

  // ---------- the live vehicle card ----------

  /** The inspector card for a tapped live vehicle, with Ride along when it can be ridden. */
  function card(id) {
    lookups();
    const pose = life().livePose(id);
    if (!pose) return "<h2>Live MBTA vehicle</h2><p>No current report.</p>";
    const row = pose.row, rail = pose.kind === "rail";
    const head = rideTitle({kind: pose.kind, headsign: row.headsign, route: row.route}, name(row.route));
    const riding = ride && ride.id === id;
    return `<h2>${esc(head)}</h2>
      <p>Where the MBTA reports this ${rail ? "train" : "bus"} now: ${esc(STATUS[row.status] || "status not given")}, reported ${esc(clock(row.updated))} ET. A live position, not a record.</p>
      <p class="act">${riding ? "" : `<button type="button" class="pine" data-ride="${esc(id)}">Ride along</button>`}</p>
      <p class="small">Illustration: the ${rail ? "train body and its car count" : "bus body and its lane offset"}, and the easing between reports. Riding asks the MBTA nothing more; it follows the Live vehicles reports, every 10 seconds.</p>`;
  }

  /** The card for a tapped illustrated bus or train: it is not a real vehicle, so it cannot be ridden. */
  function illustratedCard(kind) {
    const it = kind === "train" ? "train" : "bus", l = live();
    const geometry = ctx.state.mode === "geometry";
    const action = l && l.on ? `<p>Live MBTA vehicles is on: this one is left from before and will go. Tap a live ${it} to ride it.</p>`
      : geometry ? "" : `<p class="act"><button type="button" class="pine" data-live-on>Show live MBTA vehicles</button></p>
      <p class="small">Your browser then asks the MBTA where its buses and trains are, every 10 seconds. Tap one of those and press Ride along.</p>`;
    return `<h2>Illustrated ${it}</h2>
      <p>Drawn on a real MBTA route, but not a real vehicle: it cannot be ridden.</p>${action}`;
  }

  // On a phone the panel is a bar; a tap on it opens the stops, the view button and the note.
  function expand(open) {
    panel.classList.toggle("open", open);
    more.setAttribute("aria-expanded", String(open));
    more.setAttribute("aria-label", open ? "Hide ride details" : "Show ride details");
  }
  more.onclick = () => expand(!panel.classList.contains("open"));

  viewButton.onclick = () => {
    if (!ride) return;
    ride = toggleView(ride);
    panelAt = 0;
  };
  $("ride-off").onclick = () => end("exit");
  panel.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.stopPropagation();
      end("exit");
    }
  });
  ctx.on("escape", () => end("exit"));

  return {
    frame,
    mode() {
      // Geometry: frame() ends the ride with its reason on the next frame.
    },
    start,
    end,
    card,
    illustratedCard,
    available,
    get on() {
      return !!ride;
    },
    get ride() {
      return ride;
    },
    look(dx, dy) {
      if (ride) ride = look(ride, dx, dy);
    },
    zoom(k) {
      if (ride && ride.view === "chase") ride = zoom(ride, k);
    },
    toggle: () => viewButton.onclick(),
    /** The drawn live vehicle of a board row's trip, or null. */
    rideable: trip => (live() && live().on ? vehicleForTrip(life().liveDrawn(), trip) : null),
    /** For tests. */
    get state() {
      return ride ? {on: true, id: ride.id, view: ride.view, trip: ride.trip, kind: ride.kind, zoom: ride.zoom,
        title: title.textContent, meta: meta.textContent, stops: [...stops.children].map(li => li.textContent)} : {on: false, ended: lastEnd};
    },
  };
}
