// UI: the control surface, after the Cambridge walk (walk.html, viewer/walk.js). Floating cards over a
// full-bleed scene: a search box that shows the current street and finds streets, places and
// addresses; a Places menu; the Illustrated and Geometry toggle; a Display menu (City switch, pace,
// mouse capture, switches other modules add, what is illustration, the legend); the inspector; the
// round minimap; the walk bar (turn round, step back, Walk, step ahead, look along the street, Faster);
// the Turn menu for the junctions ahead; notices; the always-visible attribution; and a cover that
// holds until the first view has finished building, then fades.
// On a phone (540 px wide or less, or held sideways) the bar is one row, and the Display menu is a sheet that also takes the
// view, drawing, light, sound and step controls: the same nodes, moved, never a second copy.
// Writes only to the DOM; moves the walker through the movement module and asks the shell to change
// mode or City set through ctx.
//
// Interface: createUI(ctx) -> {wire(), mode(), credits(), legend(), pick(x, y), frame(dt, now),
//   addSwitch({id, label, title, checked, onChange}) -> input, notice(text, ms)}
import {frameStats, parcelsAt, tileKey, tileOf} from "./geo.mjs";
import {SOURCES} from "./style.mjs";
import {createMinimap} from "./minimap.mjs";
import {createSearch} from "./search.mjs";
import {turnLabel} from "../../../viewer/walking.mjs";

// The parcel map, relative to medford/walk/ where the bundle runs.
const MAP = "../map/";
// The sound effect sources (sound.mjs), from the same place.
const SFX_SOURCES = "../../audio/sfx/SOURCES.md";
const $ = s => document.querySelector(s);
// Phone layout: a narrow screen, or a phone held sideways. COMPACT is the one-row bar with the menu sheet.
const PHONE = "(max-width:790px),(max-width:1000px) and (max-height:530px)";
const COMPACT = "(max-width:540px),(max-width:1000px) and (max-height:530px)";
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);

export function createUI(ctx) {
  const {THREE, camera, state, data} = ctx;
  const ray = new THREE.Raycaster();
  const mv = () => ctx.get("movement");
  let minimap = null, search = null;

  // ---------- notices ----------

  let noticeTimer = 0;
  function notice(text, ms = 3200) {
    const n = $("#notice");
    n.textContent = text;
    n.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (n.hidden = true), ms);
  }

  // ---------- menus ----------

  function closeMenus(except) {
    for (const d of [$("#views"), $("#display")]) if (d !== except) d.open = false;
    if (except !== "search") $("#results").replaceChildren();
  }

  function wirePlaces() {
    const m = data.manifest;
    const go = key => {
      const p = m.places.find(q => q.key === key);
      if (!p) return;
      mv().goPlace(p.point[0] / 10, p.point[1] / 10, key === m.start.place ? m.start.heading_deg || 0 : 0);
      closeMenus();
      hideInfo();
    };
    $("#placeList").replaceChildren(...m.places.map(p => {
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `${esc(p.name)} <span aria-hidden="true">→</span>`;
      b.dataset.key = p.key;
      b.addEventListener("click", () => go(p.key));
      return b;
    }));
  }

  function wireSearch() {
    search = createSearch(ctx);
    const q = $("#search"), list = $("#results");
    let items = [], active = -1, ask = 0;
    // The header names where you are: the place you are in (the same as the place bar) and the street.
    const show = (showStreet = () => {
      if (document.activeElement === q) return;
      const street = mv().street() || "", place = nearPlace();
      const v = place && street ? place.name + " · " + street : street || (place ? place.name : "");
      // One row on a phone has room for the street alone; the Places menu ticks the place.
      q.value = matchMedia(COMPACT).matches ? shortName(street || v) : matchMedia(PHONE).matches ? shortName(v) : v;
      q.title = q.value;
    });
    ctx.on("street", show);
    addEventListener("resize", () => show());
    function render() {
      list.replaceChildren(...items.map((it, k) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(k === active));
        b.innerHTML = `<span>${esc(it.name)}</span><small>${it.kind}</small>`;
        b.addEventListener("pointerdown", e => e.preventDefault());
        b.addEventListener("click", () => choose(it));
        return b;
      }));
      if (!items.length && q.value.trim().length > 1) {
        const p = document.createElement("p");
        p.textContent = "No Medford street, place or address matches.";
        list.replaceChildren(p);
      }
    }
    function choose(it) {
      q.blur();
      list.replaceChildren();
      if (it.kind === "Address") {
        mv().goAddress(it.x, it.y);
        showAddress(it);
      } else if (it.kind === "Place") {
        mv().goPlace(it.x, it.y, 0);
        hideInfo();
      } else {
        mv().goStreet(it.x, it.y);
        hideInfo();
      }
      show();
    }
    q.addEventListener("focus", () => {
      closeMenus("search");
      mv().setWalking(false);
      search.warm();
      q.select();
    });
    q.addEventListener("blur", () => {
      setTimeout(() => {
        if (document.activeElement !== q) {
          list.replaceChildren();
          show();
        }
      }, 120);
    });
    q.addEventListener("input", async () => {
      const mine = ++ask;
      const found = await search.find(q.value);
      if (mine !== ask) return;
      items = found;
      active = items.length ? 0 : -1;
      render();
    });
    q.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!items.length) return;
        active = (active + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (items[active]) choose(items[active]);
      } else if (e.key === "Escape") {
        q.value = "";
        list.replaceChildren();
        q.blur();
        ctx.renderer.domElement.focus({preventScroll: true});
      }
    });
    show();
  }

  function wireDisplay() {
    $("#city").addEventListener("change", e => ctx.setCity(e.target.checked));
    const stroll = $("#stroll");
    stroll.checked = mv().pace() === "stroll";
    stroll.addEventListener("change", () => mv().setPace(stroll.checked ? "stroll" : 1));
    $("#capture").addEventListener("change", e => mv().setCapture(e.target.checked));
    // Live MBTA vehicles: off on every load, never kept in the address or storage (live.mjs).
    $("#live").addEventListener("change", e => ctx.W.live && ctx.W.live.set(e.target.checked));
    // Generic switches a walker uses, as in Cambridge's Display menu.
    addSwitch({id: "life", label: "Street life",
      title: "People, vehicles and kerbside furniture: illustration, simulated, not observed", onChange: on => (lifeOn = on, showLife())});
    addSwitch({id: "showMap", label: "Round map", onChange: on => ($("#map").hidden = !on)});
    for (const d of [$("#views"), $("#display")]) {
      d.addEventListener("toggle", () => {
        if (!d.open) return;
        closeMenus(d);
        mv().setWalking(false);
        closeTurns();
      });
    }
    addEventListener("pointerdown", e => {
      for (const d of [$("#views"), $("#display")]) if (d.open && !d.contains(e.target)) d.open = false;
    });
  }

  // A phone's bar keeps search, Places and the menu button, and its walk bar Walk, Bike and the pace. The
  // rest move into the Display sheet, and back to their marked places when the page is wide again.
  const SHEET = [["#sheetTools", ["#camView", "#style", "#lightBar", "#sfx"]], ["#sheetMove", ["#reverse", "#center", "#prev", "#next"]]];
  function wireSheet() {
    const small = matchMedia(COMPACT), homes = new Map();
    for (const [, ids] of SHEET) for (const id of ids) {
      const mark = document.createComment(id);
      $(id).before(mark);
      homes.set(id, mark);
    }
    const arrange = () => {
      for (const [holder, ids] of SHEET) for (const id of ids)
        if (small.matches) $(holder).append($(id));
        else homes.get(id).after($(id));
    };
    arrange();
    small.addEventListener("change", arrange);
    const shut = () => ($("#display").open = false);
    $("#sheetClose").addEventListener("click", () => {
      shut();
      $("#display > summary").focus({preventScroll: true});
    });
    // A choice that changes the whole view closes the sheet, so the result shows. The steps, light and
    // sound leave it open: they are often pressed more than once.
    for (const id of ["#street", "#roof", "#art", "#mode", "#reverse", "#center"])
      $(id).addEventListener("click", () => small.matches && shut());
    // The source notes under the departures and the reports fold to one line on a phone.
    for (const b of document.querySelectorAll(".foot-more")) b.addEventListener("click", () => {
      const open = b.parentElement.classList.toggle("open");
      b.setAttribute("aria-expanded", String(open));
      b.textContent = open ? "Less" : "Source";
    });
  }

  // Geometry draws no vehicle, so there Live vehicles is off and cannot be turned on.
  function liveSwitch() {
    const box = $("#live"), geometry = ctx.state.mode === "geometry", live = ctx.W.live;
    if (geometry && live && live.on) live.set(false);
    box.disabled = geometry || !live;
    $("#live-label").title = geometry ? "Geometry draws no vehicles. Choose Illustrated to see live MBTA vehicles."
      : "Draws MBTA buses and trains where the MBTA reports them now, in place of the illustrated ones. Asks api-v3.mbta.com from your browser every 10 seconds while on.";
  }
  let lifeOn = true;
  function showLife() {
    const g = ctx.world.getObjectByName("street life");
    if (g) g.visible = lifeOn && ctx.state.mode === "illustrated";
  }
  // Other modules add their own Display switches here (README.md, "Modules").
  function addSwitch({id, label, title, checked = true, onChange}) {
    const l = document.createElement("label");
    if (title) l.title = title;
    const i = document.createElement("input");
    i.type = "checkbox";
    if (id) i.id = id;
    i.checked = checked;
    if (onChange) i.addEventListener("change", () => onChange(i.checked));
    l.append(i, " " + label);
    $("#displaySwitches").append(l);
    return i;
  }

  // ---------- walk bar and turns ----------

  function wireNav() {
    const walk = $("#walk");
    walk.addEventListener("click", () => {
      closeTurns();
      mv().toggleWalk();
    });
    const bike = $("#bike");
    bike.addEventListener("click", () => {
      closeTurns();
      mv().toggleRide();
    });
    const showGo = () => {
      const on = mv().walking(), riding = mv().riding();
      walk.classList.toggle("on", on && !riding);
      walk.setAttribute("aria-pressed", String(on && !riding));
      walk.innerHTML = on && !riding ? "Ⅱ&nbsp; Pause" : "▶&nbsp; Walk";
      bike.classList.toggle("on", riding);
      bike.setAttribute("aria-pressed", String(riding));
      bike.lastChild.textContent = riding ? "Stop" : "Bike";
    };
    ctx.on("riding", showGo);
    ctx.on("walking", on => {
      showGo();
      if (on) closeMenus();
    });
    // Street or Rooftops.
    const showView = v => {
      for (const [id, on] of [["street", v === "street"], ["roof", v === "roof"]]) {
        $("#" + id).classList.toggle("on", on);
        $("#" + id).setAttribute("aria-pressed", String(on));
      }
      document.body.dataset.view = v;
    };
    $("#street").addEventListener("click", () => mv().setView("street"));
    $("#roof").addEventListener("click", () => mv().setView("roof"));
    ctx.on("view", showView);
    showView(mv().view());
    ctx.on("jump", closeTurns);
    // A tap on − or + steps 28 ft, as in Cambridge; holding it walks on until released, as a phone has no keys.
    for (const [id, dir] of [["prev", -1], ["next", 1]]) {
      const b = $("#" + id);
      let timer = 0;
      const stop = () => {
        clearTimeout(timer);
        mv().hold(0);
      };
      b.addEventListener("pointerdown", e => {
        if (e.button) return;
        closeTurns();
        mv().stepBy(28 * dir);
        clearTimeout(timer);
        timer = setTimeout(() => mv().hold(dir), 350);
      });
      for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) b.addEventListener(ev, stop);
      b.addEventListener("contextmenu", e => e.preventDefault());
      b.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          mv().stepBy(28 * dir);
        }
      });
    }
    $("#reverse").addEventListener("click", () => {
      closeTurns();
      mv().reverse();
    });
    $("#center").addEventListener("click", () => mv().lookAhead());
    const showPace = p => {
      const speed = p === "stroll" ? "Stroll" : p + "×";
      const word = p === 4 ? "Reset" : "Faster";
      $("#faster").innerHTML = `<span class="paceWord">${word} · </span>${speed}`;
      $("#faster").setAttribute("aria-label", word + " · " + speed);
      $("#faster").title = p === 4 ? "Reset speed · 1×" : "Walk faster · " + (p === "stroll" ? 2 : p * 2) + "×";
      $("#stroll").checked = p === "stroll";
    };
    $("#faster").addEventListener("click", () => mv().nextPace());
    ctx.on("pace", showPace);
    showPace(mv().pace());

    $("#nextTurn").addEventListener("click", () => {
      if (!$("#turns").hidden) return closeTurns();
      mv().setWalking(false);
      closeMenus();
      hideInfo();
      openTurns(mv().junctions(), 0);
    });
    $("#cancelTurn").addEventListener("click", () => mv().clearTurn());
    $("#goNow").addEventListener("click", () => mv().jumpTurn());
    ctx.on("turn", item => {
      $("#turnPlan").hidden = !item;
      if (item) {
        closeTurns();
        $("#direction").textContent = (item.label || turnLabel(item)) + " · " + Math.max(0, Math.ceil(item.distance)) + " ft";
      }
    });
    ctx.on("escape", () => {
      closeTurns();
      closeMenus();
      hideInfo();
    });
    ctx.on("notice", t => notice(t));
  }
  // Turn labels (viewer/walking.mjs), told apart where a street forks into two branches of one name:
  // the branch bears left or right, and says the street it leads to.
  function turnLabels(options) {
    const plain = options.map(turnLabel);
    return options.map((o, k) => {
      if (plain.filter(l => l === plain[k]).length < 2) return plain[k];
      const side = o.angle < 0 ? "↖ Bear left" : "↗ Bear right";
      const next = ctx.data.nav ? ctx.data.nav.junctions(o.pos, {maxAhead: 1500, limit: 1})[0] || [] : [];
      const to = next.filter(n => n.name && n.name !== o.name).sort((a, b) => Math.abs(a.angle) - Math.abs(b.angle))[0];
      return side + " · " + (o.name || "Unnamed road") + (to ? " toward " + to.name : "");
    });
  }
  function closeTurns() {
    $("#turns").hidden = true;
    $("#nextTurn").setAttribute("aria-expanded", "false");
  }
  function openTurns(junctions, index) {
    const el = $("#turns");
    const options = junctions[index];
    $("#turnPlan").hidden = true;
    $("#nextTurn").setAttribute("aria-expanded", "true");
    el.hidden = false;
    const head = document.createElement("div");
    head.className = "turnHeading";
    head.textContent = options ? "Junction · " + Math.ceil(options[0].distance) + " ft ahead" : "No junction ahead within a mile";
    el.replaceChildren(head);
    const button = (label, click, holder = el) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", click);
      holder.append(b);
      return b;
    };
    const labels = turnLabels(options || []);
    (options || []).forEach((item, k) => button(labels[k], () => mv().chooseTurn({...item, label: labels[k]})));
    if (junctions.length > 1) {
      const browse = document.createElement("div");
      browse.className = "browse";
      if (index) button("‹ Earlier", () => openTurns(junctions, index - 1), browse);
      if (index < junctions.length - 1) button("Next junction ›", () => openTurns(junctions, index + 1), browse);
      el.append(browse);
    }
    if (!options) button("↶ Turn round", () => {
      closeTurns();
      mv().reverse();
    });
    el.scrollTop = 0;
    const first = el.querySelector("button");
    if (first) first.focus({preventScroll: true});
  }

  function wireMap() {
    const canvas = $("#overview");
    minimap = createMinimap(ctx, canvas);
    canvas.addEventListener("click", e => {
      const [x, y] = minimap.at(e.clientX, e.clientY);
      for (const p of data.manifest.places)
        if (Math.hypot(p.point[0] / 10 - x, p.point[1] / 10 - y) < 37) {
          mv().goPlace(p.point[0] / 10, p.point[1] / 10, 0);
          return hideInfo();
        }
      closeTurns();
      hideInfo();
      mv().goStreet(x, y);
    });
  }

  // The nearest named place, and the next one on a tour of the manifest's places.
  let near = null, showStreet = () => {};
  // A phone's header has room for about twenty letters: "Medford Sq · High St".
  const SHORT = [[/\s*\(.*?\)/g, ""], [/\bStreet\b/g, "St"], [/\bAvenue\b/g, "Ave"], [/\bRoad\b/g, "Rd"], [/\bSquare\b/g, "Sq"],
    [/\bParkway\b/g, "Pkwy"], [/\bBoulevard\b/g, "Blvd"], [/\bDrive\b/g, "Dr"], [/\bLane\b/g, "Ln"], [/\bPlace\b/g, "Pl"],
    [/\bTerrace\b/g, "Ter"], [/\bCourt\b/g, "Ct"], [/\bUniversity\b/g, "Univ"], [/^The /, ""]];
  const shortName = v => SHORT.reduce((t, [a, b]) => t.replace(a, b), v);
  const NEAR_PLACE = 1500;
  function nearest() {
    const s = mv().position();
    let best = null, d = Infinity;
    for (const p of data.manifest.places) {
      const e = Math.hypot(p.point[0] / 10 - s.x, p.point[1] / 10 - s.y);
      if (e < d) [best, d] = [p, e];
    }
    return [best, d];
  }
  function nearPlace() {
    const [best, d] = nearest();
    return d < NEAR_PLACE ? best : null;
  }
  function vicinity() {
    const m = data.manifest;
    const [best, d] = nearest();
    if (!best) return;
    const next = m.places[(m.places.indexOf(best) + (d < NEAR_PLACE ? 1 : 0)) % m.places.length];
    const key = (d < NEAR_PLACE ? best.key : "") + ">" + next.key;
    if (key === near) return;
    near = key;
    showStreet();
    // The Places menu marks the place you are in.
    for (const b of document.querySelectorAll("#placeList button")) {
      const here = d < NEAR_PLACE && b.dataset.key === best.key;
      b.setAttribute("aria-current", here ? "location" : "false");
      b.lastElementChild.textContent = here ? "✓" : "→";
    }
    $("#vicinity").textContent = d < NEAR_PLACE ? best.name : "";
    $("#nextPlace").innerHTML = esc(next.name) + " <span aria-hidden=\"true\">→</span>";
    $("#nextPlace").title = "Go to " + next.name;
    $("#nextPlace").onclick = () => {
      hideInfo();
      closeTurns();
      mv().goPlace(next.point[0] / 10, next.point[1] / 10, 0);
    };
    $("#placeBar").hidden = false;
  }

  // Back to Illustrated: the scene is rebuilt with its walls, windows and trees, which takes a moment. Hold
  // the Geometry frame over the view until the illustrated drawing is in, then swap in one frame. (Going to
  // Geometry swaps at once: an illustrated frame is never shown once Geometry is chosen.)
  let holding = null;
  /** A copy of the view as it is now, to lay over it; null when it cannot be made. */
  function copyView() {
    const canvas = ctx.renderer.domElement;
    try {
      const hold = document.createElement("canvas");
      hold.id = "hold";
      hold.setAttribute("aria-hidden", "true");
      [hold.width, hold.height] = [canvas.width, canvas.height];
      ctx.get("light").render();
      hold.getContext("2d").drawImage(canvas, 0, 0);
      return hold;
    } catch {
      return null;
    }
  }

  // On a phone, a jump beyond the drawn street section (Places, search, the round map): the new section takes about
  // half a second of work, which small slices between drawn frames stretch over several seconds of plain
  // painted road. Hold the last view, with a line that says where it is going, and build under it.
  const JUMP_MS = 6000;
  let jumping = null;
  function holdJump() {
    if (!ctx.phone() || !coverDone || ctx.state.mode !== "illustrated" || jumping || holding) return;
    const hold = (jumping = copyView());
    if (!hold) return;
    // The jump event comes before the walker moves: look once the move is made.
    queueMicrotask(() => {
      jumping = null;
      const ground = ctx.get("ground");
      if (holding || ground.here()) return;
      ctx.renderer.domElement.after(hold);
      holding = hold;
      ctx.W.covered = performance.now();
      const place = nearPlace(), name = place ? place.name : mv().street();
      const text = name ? "Opening " + name + "…" : "Opening the street…";
      notice(text, JUMP_MS + 1000);
      const t0 = performance.now();
      let readyAt = 0;
      const wait = () => {
        if (holding !== hold) return;
        if (ground.here() && !readyAt) readyAt = performance.now();
        if (!(readyAt && ctx.W.compiledFrom >= readyAt) && performance.now() - t0 < JUMP_MS) return requestAnimationFrame(wait);
        // Draw the new view before the held one goes.
        ctx.W.covered = 0;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          hold.remove();
          if (holding === hold) holding = null;
          if ($("#notice").textContent === text) $("#notice").hidden = true;
        }));
      };
      requestAnimationFrame(wait);
    });
  }

  function switchMode(mode) {
    if (ctx.state.mode === mode) return;
    if (holding) {
      holding.remove();
      if (coverDone) ctx.W.covered = 0;
    }
    const hold = mode === "illustrated" ? copyView() : null;
    if (hold) ctx.renderer.domElement.after(hold);
    holding = hold;
    // While the frame is held, the builders take the larger slice they take under the cover (pace.mjs).
    if (hold) ctx.W.covered = performance.now();
    ctx.setMode(mode);
    const t0 = performance.now();
    let readyAt = 0;
    const wait = () => {
      if (ctx.state.mode !== mode) return;
      const relief = ctx.get("buildings").stats().relief;
      const ready = ctx.W.stats().settled && (mode !== "illustrated" || relief);
      if (ready && !readyAt) readyAt = performance.now();
      if (!(ready && ctx.W.compiledFrom >= readyAt) && performance.now() - t0 < 2500) return requestAnimationFrame(wait);
      requestAnimationFrame(() => {
        if (hold) hold.remove();
        if (hold && coverDone) ctx.W.covered = 0;
        holding = null;
      });
    };
    requestAnimationFrame(wait);
  }

  function wire() {
    wirePlaces();
    wireSearch();
    wireDisplay();
    wireNav();
    wireMap();
    // The light looks (light.mjs puts its picker in Display) sit on the bar, as in Cambridge.
    const look = $("#lightLook");
    if (look) {
      const label = look.closest("label");
      label.firstChild.nodeType === 3 && label.firstChild.remove();
      look.setAttribute("aria-label", "Light");
      label.insertAdjacentHTML("afterbegin", `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>`);
      $("#lightBar").append(label);
    } else $("#lightBar").hidden = true;
    wireSheet();
    $("#art").addEventListener("click", () => switchMode("illustrated"));
    $("#mode").addEventListener("click", () => switchMode("geometry"));
    $("#info").addEventListener("click", e => {
      if (e.target.closest(".close")) hideInfo();
      else if (e.target.dataset.departures && ctx.W.board) ctx.W.board.open(e.target.dataset.departures);
      else if (e.target.dataset.ride && ctx.W.ride) ctx.W.ride.start(e.target.dataset.ride);
      else if (e.target.dataset.liveOn !== undefined && ctx.W.live) {
        ctx.W.live.set(true);
        hideInfo();
        notice("Live MBTA vehicles on. When a real bus or train appears, tap it and press Ride along.", 6000);
      }
    });
    ctx.on("pick", ({x, y}) => pick(x, y));
    ctx.on("jump", holdJump);
    ctx.on("moved", () => {
      if (!$("#info").hidden && ctx.W.selected && !ctx.W.selected.keep) hideInfo();
    });
    const place = data.manifest.places.find(p => Math.hypot(p.point[0] / 10 - state.x, p.point[1] / 10 - state.y) < 400);
    coverName = place ? place.name : "";
  }
  // The cover says what it is doing, on a phone too: the place (or street) and the drawing under way.
  let coverName = "", coverTextAt = 0;
  function coverText(now) {
    if (now - coverTextAt < 150) return;
    coverTextAt = now;
    const name = coverName || (mv() && mv().street()) || "";
    const W = ctx.W, built = W.tiles ? W.tiles.size : 0, left = Math.max(0, W.loading);
    const doing = !W.ready ? "Loading the map…" : left ? `Drawing the streets and buildings · ${Math.round(100 * built / (built + left))}%`
      : "Finishing the view…";
    $("#coverPlace").textContent = (name ? "Opening " + name + " · " : "") + doing;
  }

  function mode() {
    const st = ctx.style();
    const geometry = st.name === "geometry";
    document.body.dataset.mode = st.name;
    $("#art").classList.toggle("on", !geometry);
    $("#art").setAttribute("aria-pressed", String(!geometry));
    $("#mode").classList.toggle("on", geometry);
    $("#mode").setAttribute("aria-pressed", String(geometry));
    $("#illustration").hidden = geometry;
    liveSwitch();
    geoKey(st);
    showLife();
    legend();
    hideInfo();
  }

  // Geometry: a short key on the view, so the coloured bands and grey shapes read without the legend.
  function geoKey(st) {
    const key = $("#geoKey");
    key.hidden = st.name !== "geometry";
    if (key.hidden) return;
    const color = layer => (st.passes.find(p => p.layer === layer) || {}).color || "#888";
    const city = state.city && data.manifest.city;
    const sw = (c, text, line) => `<span><i class="${line ? "line" : ""}" style="background:${c}"></i>${text}</span>`;
    key.innerHTML = `<b>Records only</b>` +
      sw(st.building.wall, "structure, City height") + sw(st.building.slab + ";border:2px solid " + st.building.slabEdge, "height not mapped") +
      sw("#a9aba4", "lidar tree crown") +
      sw(color("osm:streets"), "street centreline", 1) + (city ? sw(color("city:sidewalks"), "City sidewalk") : "") +
      sw(color("osm:sidewalks"), "mapped sidewalk", 1) + sw(color("mbta:bus"), "bus route", 1);
  }

  function credits() {
    const m = data.manifest;
    const city = state.city && m.city;
    // One short line over the view keeps the two credits the walk must always show; every source and
    // credit is listed in Display, under the legend, which the Sources link opens.
    const all = [`Map data ${m.osm.attribution}, ODbL`, "Structures, parcels and addresses: MassGIS", "Terrain: USGS 3DEP",
      // --- green.mjs (trees): the lidar tree crowns' source ---
      "Tree crowns: USGS 3DEP lidar, 2021",
      // --- end green.mjs ---
      "Transit: MBTA, approximate",
      city ? `${m.city.notice}. Credit: ${m.city.credit}` : `City of Medford layers ${m.city ? "off" : "not in this build"}`];
    $("#credits").innerHTML = `<a href="${m.osm.copyright_url}">${m.osm.attribution}</a>` +
      (city ? `<span class="notice">${m.city.notice}</span>` : `<span>City of Medford layers ${m.city ? "off" : "not in this build"}</span>`) +
      `<span class="illus">Illustrated where no record</span><button type="button" id="allSources">Sources</button>`;
    $("#allSources").onclick = () => {
      $("#display").open = true;
      $("#legend").open = true;
      requestAnimationFrame(() => $("#sources").scrollIntoView({block: "nearest"}));
    };
    $("#sources").textContent = "Sources: " + all.join(" · ");
    // The sound effects (sound.mjs): illustration, with the clips' model, licence and prompts listed.
    $("#sources").insertAdjacentHTML("beforeend", " · Sound effects: AI-generated clips (Stable Audio 3 Small SFX) and sounds " +
      `synthesized in the browser, illustration, not recordings of Medford; <a href="${SFX_SOURCES}">sound sources and licence</a>`);
    $("#city").checked = !!city;
    $("#city").disabled = !m.city;
    $("#city-label").title = m.city ? m.city.notice : "This build has no City of Medford layer (--no-city).";
  }

  function legend() {
    const st = ctx.style();
    const seen = new Map();
    for (const p of st.passes) {
      if (p.source === "City" && !(state.city && data.manifest.city)) continue;
      if (!seen.has(p.source)) seen.set(p.source, []);
      seen.get(p.source).push(`<i style="background:${p.color}"></i>${p.layer.split(":")[1]}${p.illustration ? " *" : ""}`);
    }
    const rows = [`<li><b>${SOURCES.MassGIS}</b><span><i style="background:${st.building.wall || st.building.walls[0]}"></i>structure: drawn to its City height` +
      `<i style="background:${st.building.slab};border:2px solid ${st.building.slabEdge}"></i>structure with no height mapped: ` +
      `a pale low marker with a dark outline in Geometry. Its height is unknown.</span></li>`];
    if (state.city && data.manifest.city)
      rows.push(`<li><b>Bridges</b><span><i style="background:${st.name === "geometry" ? "#0d4f6b88" : "#8d8a84"};border:2px solid #0d4f6b"></i>` +
        `City bridge outline, drawn on the ground with a dark blue edge. The deck height is not mapped.</span></li>`);
    if (st.name === "illustrated")
      rows.push(`<li><b>Street section *</b><span>Near you: asphalt on OpenStreetMap street centerlines widened to their mapped width or a class ` +
        `default, City sidewalk and driveway outlines raised as paving, City paint lines, and stone kerbs where a City sidewalk edge ` +
        `faces a street. Medford maps no road edges or kerb lines, so both are drawn as illustration.</span></li>`);
    for (const [k, v] of seen) rows.push(`<li><b>${SOURCES[k]}</b><span>${v.join("")}</span></li>`);
    rows.push(`<li><b>Map</b><span>The round map shows MassGIS parcels and structures, OpenStreetMap street centrelines and the town line. ` +
      `It is drawn from records only.</span></li>`);
    $("#legend-list").innerHTML = rows.join("") +
      (st.name === "illustrated" ? `<li class="note">* illustration: ${st.illustrations.join(", ")}.</li>` : "");
  }

  let statusAt = 0;
  const DEBUG = typeof location !== "undefined" && new URLSearchParams(location.search).has("debug");
  function status(now) {
    if (now - statusAt < 500 || !$("#display").open) return;
    statusAt = now;
    const loading = ctx.W.loading;
    // Plain words for walkers; the counts and frame time only with ?debug in the address.
    if (!DEBUG) {
      $("#status").textContent = loading > 0 ? "Drawing the streets ahead…" : "";
      return;
    }
    const n = ctx.get("buildings").count();
    const fs = frameStats(ctx.W.frameTimes.slice(-240));
    $("#status").textContent = `${n.toLocaleString()} of ${data.manifest.counts.buildings.toLocaleString()} structures in view range` +
      (loading > 0 ? ` · loading ${loading} tiles` : "") + (fs.median ? ` · ${fs.median} ms a frame` : "");
  }

  // ---------- the cover: hold until the first view is built ----------

  let coverAt = 0, coverDone = false, settledAt = 0, turnAt = 0, vicinityAt = 0;
  function cover(now) {
    if (coverDone) return;
    const W = ctx.W;
    if (!coverAt) coverAt = W.covered = now;
    coverText(now);
    const settled = W.ready && W.stats && W.stats().settled;
    // Lift once the view is built and a compile of its materials begun after that has finished (app.mjs),
    // so the first drawn frame does not stall on shaders.
    if (settled && !settledAt) settledAt = now;
    if (!(settled && W.compiledFrom >= settledAt) && now - coverAt < 15000) return;
    coverDone = true;
    W.covered = 0;
    const c = $("#cover");
    // The address list (for search and the inspector's headings) loads once the walk is showing.
    setTimeout(() => search && search.warm(), 1500);
    // Two frames on the finished view, then fade.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      c.classList.add("gone");
      setTimeout(() => (c.hidden = true), 200);
    }));
  }

  // ---------- inspector ----------

  const close = `<button type="button" class="close" aria-label="Close">×</button>`;
  function hideInfo() {
    $("#info").hidden = true;
    ctx.W.selected = null;
  }
  function showInfo(html) {
    $("#info").innerHTML = close + html;
    $("#info").hidden = false;
  }

  // A structure: its site address first (the MassGIS parcel it stands on), then what the assessor says,
  // the height, one action; the record's identifiers, outline source and caveats sit in a fold.
  function parcelOf(rec) {
    if (rec.front && rec.front.loc) return rec.front.loc;
    if (!rec.bbox) return null;
    const cx = (rec.bbox[0] + rec.bbox[2]) / 2, cy = (rec.bbox[1] + rec.bbox[3]) / 2;
    const tile = ctx.W.tiles.get(tileKey(...tileOf(cx, cy)));
    const parts = tile && tile.data ? parcelsAt({p: tile.data.p || []}, cx * 10, cy * 10) : [];
    return parts.length ? parts[0][0] : null;
  }
  // Assessor wording, read aloud: "16 HIGH ST" -> "16 High St", "Mixed Use Comm" -> "Mixed use commercial",
  // "IMPUTED - Small Retail ..." -> "Small retail ... (imputed by the assessor)". The raw text stays in Record details.
  const titleCase = t => String(t).toLowerCase().replace(/(^|[\s/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const WORDS = {comm: "commercial", res: "residential", resid: "residential", conv: "conventional", apt: "apartment",
    apts: "apartments", mfg: "manufacturing", bldg: "building", bldgs: "buildings", sf: "single-family", ind: "industrial"};
  const plain = t => {
    const s = String(t).toLowerCase().replace(/\b[a-z]+\b/g, w => WORDS[w] || w);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  function useOf(use) {
    const m = /^\s*imputed\s*-\s*(.*)$/i.exec(use || "");
    return m ? plain(m[1]) + " (imputed by the assessor)" : plain(use || "");
  }
  // Footprint area of a record's outline (rings in tenths of a foot): outer ring less its holes.
  function areaOf(rings) {
    let a = 0;
    for (const poly of rings || [])
      poly.forEach((r, k) => {
        let s2 = 0;
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s2 += r[j] * r[i + 1] - r[i] * r[j + 1];
        a += (k ? -1 : 1) * Math.abs(s2) / 200;
      });
    return a;
  }
  function showBuilding(rec) {
    const m = data.manifest;
    // Recorded height, or (Illustrated, buildings piece) the assessor storeys it is drawn from as illustration.
    const storeys = rec.drawnFrom || rec.storeys;
    let h;
    if (rec.height !== null && rec.height !== undefined)
      h = `${rec.height.toFixed(1)} ft<small>Basis: ${esc(m.city.heights.basis)}. Unit not stated by the City; read as feet.</small>`;
    else if (storeys && ctx.style().name === "illustrated")
      h = `<span class="illus">Height not recorded; drawn from ${storeys} storeys as illustration.</span>` +
        `<small>Storeys: MassGIS assessor record. In Geometry it stays a low marker.</small>`;
    // [gauntlet buildings] a small outbuilding with no height and no storeys, drawn as a shed or garage
    else if (rec.drawnAs && ctx.style().name === "illustrated")
      h = `<span class="illus">Height not recorded and no assessor storeys; drawn as ${esc(rec.drawnAs)} as illustration.</span>` +
        `<small>In Geometry it stays a low marker.</small>`;
    else h = "Height not recorded. Drawn as a low marker. No height is invented.";
    const f = rec.front;
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : "";
    const area = areaOf(rec.rings);
    // [gauntlet buildings] Illustrated fronts: what is drawn from the assessor record, and what is illustration.
    const assessor = f ? `<dt>Assessor (rank 1 parcel ${esc(f.loc)})</dt><dd>${esc(f.style || "no style")}` +
      `${f.stories ? ", " + f.stories + " storeys" : ""}${f.year ? ", built " + f.year : ""}` +
      `${f.use ? "; " + esc(f.use) : ""}${f.main ? "" : ". Not the largest structure on the parcel."}</dd>` : "";
    const illustrated = rec.illustration ? `<dt>Illustration</dt><dd>${esc(rec.illustration)}</dd>` : "";
    const loc = parcelOf(rec);
    // [gauntlet buildings] The rank 1 parcel's assessor site address titles the card when there is one;
    // otherwise the parcel, renamed once the address list is in. [gauntlet feel r3] IDs sit in Record details.
    const title = rec.address ? esc(titleCase(rec.address)) : loc ? "Structure on parcel " + esc(loc) : "Structure";
    showInfo(`<h2 id="infoTitle">${title}</h2>` +
      `<p class="sub">${f && !f.main ? "One of several structures on its parcel" : "Structure"} · MassGIS records</p>` +
      `<p class="act"><a class="primary" href="${MAP}#struct=${encodeURIComponent(rec.struct)}">Open in the parcel map</a></p>` +
      `<dl class="facts">` +
      row("Use", f && f.use ? esc(useOf(f.use)) : "") +
      row("Style", f && f.style ? esc(plain(f.style)) : "") +
      // [gauntlet buildings] a storefront kind steered by the assessor Style (fronts.mjs TRADES)
      row("Front", f && f.trade && ctx.style().name === "illustrated" ?
        `<span class="illus">Drawn as a ${esc(f.trade)} from the assessor Style, as illustration.</span>` : "") +
      row("Storeys", f && f.stories ? esc(String(f.stories)) : "") +
      row("Built", f && f.year ? esc(String(f.year)) : "") +
      row("Footprint", area > 1 ? Math.round(area).toLocaleString("en-US") + " ft²" : "") +
      `</dl><dl class="height"><dt>Height</dt><dd>${h}</dd></dl>
      <details class="fold"><summary>Record details</summary><dl>
      ${rec.address ? `<dt>Site address (as recorded)</dt><dd>${esc(rec.address)}</dd>` : ""}
      <dt>Structure</dt><dd>${esc(rec.struct)}</dd>
      <dt>Snapshot and row</dt><dd>${esc(m.snapshot)}, row ${rec.row}</dd>
      ${loc ? `<dt>Parcel LOC_ID</dt><dd>${esc(loc)}</dd>` : ""}
      <dt>Outline</dt><dd>${esc(rec.type)}, traced from ${esc(rec.imagery || "imagery not stated")} (${esc(rec.imageryDate || "no year")})</dd>
      ${assessor}${illustrated}</dl>
      <p class="small">Outline: MassGIS Building Structures. The imagery year is when the picture was taken, not when the building was built.
      The address is the MassGIS site address of the parcel the structure stands on. Use, style, storeys and year are the
      MassGIS assessor record of that parcel; the footprint is the outline's area.</p></details>`);
    // The heading becomes the parcel's site address once the address list is in (it loads on first use).
    if (!rec.address && loc && search) search.addressOf(loc).then(name => {
      const t = $("#infoTitle");
      if (name && t && ctx.W.selected === rec) t.textContent = titleCase(name);
    });
  }

  function showGround(x, y, parcels, illustration = null) {
    const parts = parcelsAt({p: parcels || []}, x * 10, y * 10);
    const lots = parts.map(p => `<li><b>${esc(p[0])}</b>${p[1] ? " · " + esc(p[1]) : ""}${p[2] ? " · " + esc(p[2]) : ""}` +
      ` <a href="${MAP}#lot=${encodeURIComponent(p[0])}">Open in the parcel map</a></li>`);
    showInfo(`<h2>Ground</h2><dl><dt>Point</dt><dd>${x.toFixed(1)} ft east, ${y.toFixed(1)} ft north of the Medford origin;
      ground ${data.terrain.surface(x, y).toFixed(1)} ft NAVD88 (USGS 3DEP)</dd>
      <dt>Parcel LOC_ID</dt><dd>${lots.length ? `<ul>${lots.join("")}</ul>` : "No MassGIS parcel here (street, water or outside the town)."}</dd></dl>
      <p class="small">Parcel lines are for planning, not legal or surveyed boundaries.</p>` +
      // [integration r1] A tap on an illustrated object (a lamp, a car, a person, paving) names it before the ground under it.
      (illustration ? `<p class="small illus">You tapped ${esc(illustration)}: illustration, not a record. The record below is the ground under it.</p>` : ""));
  }

  function showAddress(it) {
    ctx.W.selected = {address: it.name, loc: it.loc, keep: true};
    showInfo(`<h2>${esc(it.name)}</h2><dl>
      <dt>Parcel LOC_ID</dt><dd>${esc(it.loc)} <a href="${MAP}#lot=${encodeURIComponent(it.loc)}">Open in the parcel map</a></dd>
      <dt>Where</dt><dd>You face the MassGIS parcel label point, ${it.x.toFixed(0)} ft east and ${it.y.toFixed(0)} ft north of the Medford origin,
      from the nearest mapped street.</dd></dl>
      <p class="small">Site address from the MassGIS parcel and assessor tables. The label point is not a surveyed door; parcel lines are for planning only.</p>`);
    // The next move closes it, as with any other record.
    setTimeout(() => ctx.W.selected && (ctx.W.selected.keep = false), 600);
  }

  // The structure record a hit belongs to: a structures mesh face, or near relief (bays, doors, stoops,
  // porches, shopfronts) standing on or against a structure.
  function ownerOf(hit) {
    let o = hit.object, u = o.userData;
    while (!u.kind && o.parent && o.parent !== ctx.world) {
      o = o.parent;
      u = o.userData;
    }
    return {o, u};
  }
  function structureOf(hit) {
    const {u} = ownerOf(hit);
    if (u.kind === "structures" && u.starts) {
      let lo = 0, hi = u.starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        u.starts[mid] <= hit.faceIndex ? (lo = mid) : (hi = mid - 1);
      }
      return u.records[lo];
    }
    const label = hit.object.userData.illustration || u.illustration;
    const b = ctx.get("buildings");
    if (!u.kind && label && /window|door|stoop|porch|shopfront|bays/.test(label) && b.structureAt) return b.structureAt(hit.point.x, -hit.point.z);
    return null;
  }
  const visibleHit = h => h.object.visible !== false;
  function castAt(cx, cy, r, objects) {
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
    return ray.intersectObjects(objects, true).filter(visibleHit);
  }
  // [feel r2] A click means the building you are looking at: a structure just behind a tree crown, a lamp
  // or a car, or a few pixels to the side of a click on the pavement, wins over the tree, prop or ground.
  function structureNear(cx, cy, r, hits) {
    const first = hits[0];
    // --- green.mjs (trees): a click that lands on a tree's leaves or trunk is the tree (leaf gaps already
    // let the ray through to what is behind) ---
    if (first.object.userData.kind === "trees" && first.object.userData.treeRanges) return null;
    // --- end green.mjs ---
    for (const h of hits) {
      if (h.distance > first.distance + 80) break;
      const rec = structureOf(h);
      if (rec) return rec;
    }
    const meshes = [];
    ctx.world.traverse(o => o.isMesh && o.visible !== false && o.userData.kind === "structures" && meshes.push(o));
    if (!meshes.length) return null;
    const reach = ctx.phone() ? 26 : 16;
    for (const k of [0.5, 1])
      for (let a = 0; a < 8; a++) {
        const h = castAt(cx + Math.cos(a * Math.PI / 4) * reach * k, cy + Math.sin(a * Math.PI / 4) * reach * k, r, meshes)[0];
        if (h && h.distance < first.distance + 80) return structureOf(h);
      }
    return null;
  }

  function pick(cx, cy) {
    const el = ctx.renderer.domElement, r = el.getBoundingClientRect();
    // Moving vehicles are posed every frame; bring their matrices up to date before the ray is cast.
    ctx.world.updateMatrixWorld();
    const hits = castAt(cx, cy, r, ctx.world.children), hit = hits[0];
    closeMenus();
    if (!hit) return hideInfo();
    // A live MBTA vehicle is what was tapped, even in front of a building: its card offers Ride along.
    for (let o = hit.object; o && o !== ctx.world; o = o.parent) {
      if (o.userData.live && ctx.W.ride) {
        ctx.W.selected = {live: o.userData.live.id};
        return showInfo(ctx.W.ride.card(o.userData.live.id));
      }
      // An illustrated bus or train cannot be ridden: say so, and offer the live ones.
      if (o.userData.transit && ctx.W.ride) {
        ctx.W.selected = {transit: o.userData.transit};
        return showInfo(ctx.W.ride.illustratedCard(o.userData.transit));
      }
    }
    const near = structureNear(cx, cy, r, hits);
    if (near) {
      ctx.W.selected = near;
      return showBuilding(near);
    }
    const {o, u} = ownerOf(hit);
    // [integration r1] Modules that own a kind of object describe it: inspect(hit) -> {selected, html}.
    for (const name of ["green", "life", "distance", "buildings"]) {
      const m = ctx.get(name), card = m && m.inspect && m.inspect(hit, o);
      if (card) {
        ctx.W.selected = card.selected;
        return showInfo(card.html);
      }
    }
    const label = hit.object.userData.illustration || u.illustration;
    if (u.kind === "ground") {
      ctx.W.selected = {ground: [hit.point.x, -hit.point.z]};
      showGround(hit.point.x, -hit.point.z, u.parcels);
    } else if (u.kind === "station") {
      ctx.W.selected = {station: u.station.name};
      showInfo(`<h2>${esc(u.station.name)} station</h2><p>MBTA schedule feed station point, approximate. Routes: ${esc(u.station.routes.join(", "))}.</p>
        <p class="act"><button type="button" class="pine" data-departures="${esc(u.station.id)}">Live departures</button></p>
        <p class="small">Live departures are requested from the MBTA by your browser while the board is open.</p>`);
    } else if (u.record && u.describe) {
      // Any module may describe its own objects: userData.describe() returns the card's HTML.
      ctx.W.selected = u.record;
      showInfo(u.describe());
    } else {
      // Anything else stands on a parcel or a street: read the ground under it.
      const x = hit.point.x, y = -hit.point.z;
      const tile = ctx.W.tiles.get(tileKey(...tileOf(x, y)));
      ctx.W.selected = {ground: [x, y]};
      showGround(x, y, tile && tile.data ? tile.data.p : [], label);
    }
  }

  return {
    wire,
    mode,
    credits,
    legend,
    pick,
    addSwitch,
    liveSwitch,
    notice,
    frame(dt, now) {
      cover(now);
      const turn = mv().turn();
      if (turn && now - turnAt > 250) {
        turnAt = now;
        $("#direction").textContent = (turn.label || turnLabel(turn)) + " · " + Math.max(0, Math.ceil(turn.distance)) + " ft";
      }
      if (minimap) minimap.draw();
      if (now - vicinityAt > 400) {
        vicinityAt = now;
        vicinity();
      }
      status(now);
    },
  };
}
