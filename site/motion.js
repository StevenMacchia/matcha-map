// Matcha Map, rung 32: the cinematic pass (docs/DESIGN-CINEMATIC.md).
// app.js runs the site and announces what happened (mm:card, mm:filter, mm:land on document); this file adds the
// light, the choreography and the phone sheet. Remove it and the site still works: every card, filter and pin is there,
// just without the movement. Calm mode is app.js's html.rm class (prefers-reduced-motion or ?motion=reduce).
(function () {
  "use strict";
  var root = document.documentElement;
  var $ = function (id) { return document.getElementById(id); };
  var wide = window.matchMedia("(min-width: 900px)");
  var params = new URLSearchParams(location.search);
  function calm() { return root.classList.contains("rm"); }
  // petals belong to the opening and the landings: none while a card is open, so nothing drifts over its buttons (UX audit 2026-12-10)
  var cardUp = false;
  function quiet() { return calm() || cardUp; }
  function api() { return window.__matcha || {}; }
  function chars() { return window.MatchaChars || null; }
  root.classList.add("mo");
  // Seam (round 2, finding 6): html.mm-dragging while a list or card sheet drag is under the finger. Set once a drag passes
  // its 6 px threshold (a tap never sets it), cleared on release, pointercancel, touchcancel and a lost capture. Lane B
  // hides the toasts, the tour pill and the alerts nudge under it.
  function dragging(on) { root.classList.toggle("mm-dragging", !!on); }

  // Images fade in once they have loaded (motion.css hides them until .ld, with a 1.6 s failsafe).
  document.addEventListener("load", function (ev) {
    var t = ev.target;
    if (t && t.tagName === "IMG") t.classList.add("ld");
  }, true);

  // ---------- light: time of day ----------
  // Four moods by the visitor's clock; ?tod=morning|day|evening|night forces one for review.
  var TODS = ["morning", "day", "evening", "night"];
  function todNow() {
    var forced = params.get("tod");
    if (TODS.indexOf(forced) >= 0) return forced;
    var h = new Date().getHours();
    return h >= 5 && h < 10 ? "morning" : h >= 10 && h < 16 ? "day" : h >= 16 && h < 20 ? "evening" : "night";
  }
  function syncTod() {
    var t = todNow();
    TODS.forEach(function (x) { root.classList.toggle("tod-" + x, x === t); });
  }
  syncTod();
  setInterval(syncTod, 10 * 60 * 1000);
  // The veil sits in MapLibre's canvas container right after the canvas, so the markers (added later) stay on top.
  function addVeil(map) {
    var box = map.getCanvasContainer(), cv = map.getCanvas();
    if (!box || box.querySelector(".tod-veil")) return;
    var v = document.createElement("div");
    v.className = "tod-veil";
    v.setAttribute("aria-hidden", "true");
    box.insertBefore(v, cv.nextSibling);
    requestAnimationFrame(function () { v.classList.add("on"); });
  }

  // ---------- pins: a glance and a wave on hover or focus ----------
  function once(el, cls, ms) {
    if (!el || calm() || el.classList.contains(cls)) return;
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, ms);
  }
  function glance(ev) {
    var mk = ev.target && ev.target.closest && ev.target.closest(".mk-ev");
    if (!mk || mk.classList.contains("mk-ap") || mk.classList.contains("sel")) return;
    if (ev.type === "pointerover" && ev.relatedTarget && mk.contains(ev.relatedTarget)) return;
    once(mk.querySelector(".ch"), "glance", 560);
  }

  // ---------- filters: a few petals drift across the map ----------
  function drift() {
    var A = chars(), panel = $("map-panel");
    if (quiet() || !A || !panel) return;
    var box = panel.querySelector(".drift");
    if (!box) { box = document.createElement("div"); box.className = "drift"; box.setAttribute("aria-hidden", "true"); panel.appendChild(box); }
    box.innerHTML = "";
    var w = panel.clientWidth, h = panel.clientHeight;
    for (var i = 0; i < 3; i++) { // three, and only when the count rises (A3): the list and the count are the answer
      var p = document.createElement("span");
      var x = Math.random() * w * 0.7, y = Math.random() * h * 0.5;
      p.style.left = x.toFixed(0) + "px";
      p.style.top = y.toFixed(0) + "px";
      p.style.setProperty("--dx", (120 + Math.random() * 160).toFixed(0) + "px");
      p.style.setProperty("--dy", (60 + Math.random() * 140).toFixed(0) + "px");
      p.style.setProperty("--spin", (90 + Math.random() * 220).toFixed(0) + "deg");
      p.style.animationDelay = i * 40 + "ms";
      p.appendChild(A.draw("c-petal"));
      box.appendChild(p);
    }
    clearTimeout(drift.t);
    drift.t = setTimeout(function () { box.innerHTML = ""; }, 1300);
  }

  // ---------- city jump: the list slides in from the side ----------
  function land() {
    var l = $("list");
    l.classList.add("side");
    clearTimeout(land.t);
    land.t = setTimeout(function () { l.classList.remove("side"); }, 900);
  }

  // ---------- the card as a scene ----------
  function cardIn(ev) {
    var d = ev.detail || {}, card = d.root && d.root.querySelector(".card, .mm-card");
    if (card && !calm()) {
      card.classList.add("enter");
      // drop the class once it has played, so the fill-mode no longer holds transforms (the photo parallax needs them)
      setTimeout(function () { card.classList.remove("enter"); }, 760);
    }
    if (d.phone) { sheetOpen(); morph(d.root); }
  }

  // ---------- phone: the bottom sheet ----------
  // Two snaps: peek (half the map, the pin still visible above) and full. Drag the handle or, at peek, the whole sheet;
  // a flick decides, dragging well below peek closes. The handle is a button, so the keyboard toggles the snap too.
  var sheet = $("sheet"), body = $("sheet-body"), grip = null;
  var sy = 0, peekY = 0, snap = "full", drag = null, swallow = false;
  function setY(y) { sy = y; sheet.style.setProperty("--sy", Math.round(y) + "px"); }
  function measure() {
    var panelH = sheet.parentNode.clientHeight, sh = sheet.offsetHeight;
    var show = Math.round(panelH * 0.52);
    // the event card (cards.js) pins its going strip and buttons to the bottom of the sheet: the half-open sheet still shows
    // the When and Where boxes above them, counting the going strip even while it waits (hidden) for the API
    var boxes = body && body.querySelector(".mm-boxes"), dock = body && body.querySelector(".mm-dock");
    if (boxes && dock) {
      var go = dock.querySelector(".mm-go[hidden]"), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      show = Math.max(show, Math.round(boxes.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top + dock.offsetHeight + (go ? 3.25 * rem : 0) + 12));
    }
    peekY = Math.max(0, sh - show);
    if (peekY < 48) peekY = 0;
    grip.hidden = peekY === 0;
    return sh;
  }
  function setSnap(s) {
    snap = peekY ? s : "full";
    setY(snap === "peek" ? peekY : 0);
    sheet.classList.toggle("peek", snap === "peek");
    grip.setAttribute("aria-expanded", String(snap === "full"));
    grip.setAttribute("aria-label", snap === "full" ? "Show less of the card" : "Show all of the card");
  }
  function sheetOpen() {
    if (!sheet || sheet.hidden || wide.matches) return;
    var sh = measure();
    if (calm()) { setSnap("peek"); return; }
    sheet.classList.add("drag");
    setY(sh);
    void sheet.offsetHeight;
    sheet.classList.remove("drag");
    setSnap("peek");
  }
  function closeSheet() { var c = $("sheet-close"); if (c) c.click(); }
  function onDown(ev) {
    if (sheet.hidden || wide.matches || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    var onGrip = grip.contains(ev.target);
    if (snap === "full" && !onGrip) return; // at full the body scrolls natively
    drag = { id: ev.pointerId, y0: ev.clientY, s0: sy, last: ev.clientY, t: ev.timeStamp, v: 0, on: false, grip: onGrip };
  }
  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var dy = ev.clientY - drag.y0;
    if (!drag.on) {
      if (Math.abs(dy) < 6) return;
      drag.on = true;
      dragging(true);
      sheet.classList.add("drag");
      try { sheet.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    }
    var dt = Math.max(1, ev.timeStamp - drag.t);
    drag.v = 0.7 * ((ev.clientY - drag.last) / dt) + 0.3 * drag.v;
    drag.last = ev.clientY; drag.t = ev.timeStamp;
    var y = drag.s0 + dy;
    setY(y < 0 ? y / 3 : y); // a little resistance above full
  }
  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    dragging(false);
    if (!d.on) return;
    swallow = true;
    setTimeout(function () { swallow = false; }, 0);
    sheet.classList.remove("drag");
    var sh = sheet.offsetHeight;
    if (sy > (peekY || 0) + 90 || (d.v > 0.6 && snap === "peek") || sy > sh * 0.8) { closeSheet(); return; }
    if (d.v < -0.4) setSnap("full");
    else if (d.v > 0.4) setSnap("peek");
    else setSnap(sy < peekY / 2 ? "full" : "peek");
  }
  function onScroll() {
    if (onScroll.raf || calm()) return;
    onScroll.raf = requestAnimationFrame(function () {
      onScroll.raf = 0;
      var img = body.querySelector(".ph img");
      if (!img) return;
      var py = Math.min(body.scrollTop * 0.22, 12), hgt = img.offsetHeight || 200;
      img.style.transform = py ? "translateY(" + py.toFixed(1) + "px) scale(" + (1 + 2 * py / hgt).toFixed(4) + ")" : "";
    });
  }
  if (sheet && body) {
    grip = document.createElement("button");
    grip.type = "button";
    grip.className = "sheet-grip";
    grip.setAttribute("aria-controls", "sheet-body");
    sheet.insertBefore(grip, sheet.firstChild);
    grip.addEventListener("click", function () { if (!swallow) setSnap(snap === "full" ? "peek" : "full"); });
    sheet.addEventListener("pointerdown", onDown);
    sheet.addEventListener("pointermove", onMove);
    sheet.addEventListener("pointerup", onUp);
    var sheetCancel = function (ev) { if (drag && ev.pointerId === drag.id) { drag = null; dragging(false); sheet.classList.remove("drag"); setSnap(snap); } };
    sheet.addEventListener("pointercancel", sheetCancel);
    // after pointerup drag is already null, so this is only a capture lost mid-drag. Only the sheet's own: the implicit
    // touch capture a child gives up when the sheet takes it bubbles up here too, and must not end the drag it starts
    sheet.addEventListener("lostpointercapture", function (ev) { if (ev.target === sheet) sheetCancel(ev); });
    sheet.addEventListener("click", function (ev) { if (swallow) { ev.preventDefault(); ev.stopPropagation(); } }, true);
    body.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", function () { if (!sheet.hidden && !wide.matches) { measure(); setSnap(snap); } });
    // the card's head can grow after it opens (the Featured pill, the going strip arriving): the half-open snap follows,
    // so the pinned row never comes to cover When and Where
    if (typeof ResizeObserver === "function" && typeof MutationObserver === "function") {
      var ro = new ResizeObserver(function () { if (!sheet.hidden && !wide.matches && !drag) { measure(); if (snap === "peek") setSnap(snap); } });
      new MutationObserver(function () { ro.disconnect(); var t = body.querySelector(".mm-card .mm-top"), d = body.querySelector(".mm-card .mm-dock"); if (t) ro.observe(t); if (d) ro.observe(d); }).observe(body, { childList: true });
    }
  }

  // ---------- N7: effects, one canvas, only at moments ----------
  // Petals (and steam) for the opening, a landing and the empty state. One fixed canvas, added on demand and removed
  // when the last particle is gone; at most 16 particles at a time; nothing under reduced motion; never a loop on idle.
  var FX = (function () {
    var cv = null, cx = null, parts = [], raf = 0, last = 0, dpr = 1;
    var PINK = ["#F7C6D3", "#F6B7C7", "#FBD9E2"], VEIN = "#EFA6BA";
    function ensure() {
      if (cv) return true;
      cv = document.createElement("canvas");
      cv.className = "fx";
      cv.setAttribute("aria-hidden", "true");
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
      cx = cv.getContext("2d");
      if (!cx) { cv = null; return false; }
      document.body.appendChild(cv);
      return true;
    }
    function drop() { if (cv) cv.remove(); cv = null; cx = null; parts = []; cancelAnimationFrame(raf); raf = 0; }
    function add(p) { if (parts.length < 16) parts.push(p); }
    function frame(ts) {
      if (!cx) { raf = 0; return; }
      var dt = Math.min(48, ts - (last || ts)) / 1000;
      last = ts;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, innerWidth, innerHeight);
      parts = parts.filter(function (p) { return (p.t += dt) < p.life; });
      var dark = root.getAttribute("data-theme") === "dark";
      parts.forEach(function (p) {
        var k = p.t / p.life;
        p.vy += p.g * dt; p.vx *= 0.985;
        p.x += (p.vx + Math.sin(p.t * p.wob + p.ph) * p.sway) * dt; p.y += p.vy * dt; p.r += p.spin * dt;
        var a = k < 0.15 ? k / 0.15 : k > 0.7 ? (1 - k) / 0.3 : 1;
        cx.save();
        cx.globalAlpha = Math.max(0, a) * (p.kind === "steam" ? 0.55 : 1);
        cx.translate(p.x, p.y); cx.rotate(p.r);
        if (p.kind === "steam") {
          cx.fillStyle = dark ? "#DCEBC9" : "#FFFFFF";
          cx.beginPath(); cx.arc(0, 0, p.s * (0.6 + k), 0, 6.283); cx.fill();
        } else {
          cx.scale(1, 0.55 + 0.45 * Math.abs(Math.cos(p.t * 4 + p.ph))); // a petal turning over
          cx.fillStyle = p.c; cx.beginPath(); cx.ellipse(0, 0, p.s, p.s * 0.58, 0, 0, 6.283); cx.fill();
          cx.strokeStyle = VEIN; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(-p.s * 0.6, 0); cx.lineTo(p.s * 0.5, 0); cx.stroke();
        }
        cx.restore();
      });
      if (parts.length) raf = requestAnimationFrame(frame); else drop();
    }
    function go() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
    function petal(x, y, vx, vy, life) {
      add({ kind: "petal", x: x, y: y, vx: vx, vy: vy, g: 160, t: 0, life: life || 1.2, s: 5 + Math.random() * 3, r: Math.random() * 6, spin: (Math.random() - 0.5) * 6,
        sway: 18 + Math.random() * 20, wob: 3 + Math.random() * 2, ph: Math.random() * 6, c: PINK[(Math.random() * 3) | 0] });
    }
    return {
      // A puff from a point: petals thrown up and out, then drifting down (or a few wisps of steam rising).
      burst: function (x, y, o) {
        o = o || {};
        if (quiet() || document.hidden || !ensure()) return;
        var n = Math.min(o.n || 8, 12), sp = o.spread || 1;
        for (var i = 0; i < n; i++) {
          var ang = -Math.PI / 2 + (i / (n - 1 || 1) - 0.5) * 2.4 * sp, v = 120 + Math.random() * 110;
          if (o.kind === "steam") add({ kind: "steam", x: x + (Math.random() - 0.5) * 18, y: y, vx: (Math.random() - 0.5) * 16, vy: -40 - Math.random() * 30, g: 0, t: 0, life: 1.1,
            s: 4 + Math.random() * 4, r: 0, spin: 0, sway: 8, wob: 4, ph: Math.random() * 6 });
          else petal(x, y, Math.cos(ang) * v, Math.sin(ang) * v, 1.1 + Math.random() * 0.4);
        }
        go();
      },
      // One petal left behind at a point (the flight's trail).
      trail: function (x, y) {
        if (quiet() || document.hidden || !ensure()) return;
        petal(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 40, -30, 0.9);
        go();
      },
      stop: drop
    };
  })();
  window.MatchaFX = FX;

  // ---------- N7: the flight leaves a short petal trail; the landing gets a puff ----------
  var flyT = [];
  function fly(ev) {
    flyT.forEach(clearTimeout); flyT = [];
    var d = (ev.detail && ev.detail.duration) || 1200, panel = $("map-panel");
    if (calm() || !panel) return;
    // three petals near the middle of the map during the first part of the flight
    for (var i = 1; i <= 3; i++) flyT.push(setTimeout(function () {
      var r = panel.getBoundingClientRect();
      FX.trail(r.left + r.width / 2, r.top + r.height * 0.45);
    }, Math.round(d * 0.12 * i)));
  }
  // A9: a landing marks the spot. app.js places the you-are-here marker before it flies, so a marker that is new since the
  // last landing means this flight is a search (Chasen) or Near me (the dot). Chasen waits out the flight and drops in on
  // arrival; Near me skips the petals, since the ring (app.js's ping, one calm ring in motion.css) is the answer.
  var youSeen = null, youNew = null;
  function youEl() { return document.querySelector(".maplibregl-marker.you, .you"); }
  function flyMark() {
    var y = youEl();
    youNew = y && y !== youSeen ? y : null;
    if (youNew && !calm() && youNew.querySelector(".you-chasen")) youNew.classList.add("wait");
  }
  function arrive() {
    var m = api().map, panel = $("map-panel"), y = youNew;
    youNew = null;
    if (y) {
      youSeen = y;
      y.classList.remove("wait");
      if (y.querySelector(".you-chasen") && !calm()) {
        y.classList.add("landed");
        setTimeout(function () { y.classList.remove("landed"); }, 700);
      } else return; // Near me: the ring, no puff
    }
    if (calm() || !m || !panel) return;
    var r = panel.getBoundingClientRect(), p = m.project(m.getCenter());
    FX.burst(r.left + p.x, r.top + p.y - 6, { n: 7, spread: 0.8 });
  }

  // ---------- N7: the pin becomes the card's picture (phone) ----------
  // A ghost of the selected pin leaves the map and grows into the picture slot of the rising sheet, then hands over.
  function morph(root) {
    var pin = document.querySelector(".mk.sel .mk-in");
    var slot = root && root.querySelector(".mm-media, [data-hero], .ph, figure, img");
    if (calm() || !pin || !slot || !sheet || typeof slot.animate !== "function") return;
    var a = pin.getBoundingClientRect();
    if (!a.width) return;
    // the slot's final place: the sheet ends at its peek snap; sheetOpen has just put it at its start
    var b = slot.getBoundingClientRect(), off = sy - (snap === "peek" ? peekY : 0);
    var tx = b.left, ty = b.top - off, tw = b.width, th = Math.min(b.height, innerHeight - ty);
    if (!tw || th <= 0) return;
    var g = document.createElement("div");
    g.className = "morph-ghost";
    g.setAttribute("aria-hidden", "true");
    var svg = pin.querySelector("svg");
    if (svg) g.appendChild(svg.cloneNode(true));
    g.style.width = tw + "px"; g.style.height = th + "px";
    document.body.appendChild(g);
    slot.classList.add("morph-hide");
    var anim = g.animate([
      { transform: "translate(" + a.left + "px," + a.top + "px) scale(" + (a.width / tw) + "," + (a.height / th) + ")", borderRadius: "50%", opacity: 1 },
      { transform: "translate(" + tx + "px," + ty + "px) scale(1,1)", borderRadius: "18px", opacity: 1, offset: 0.8 },
      { transform: "translate(" + tx + "px," + ty + "px) scale(1,1)", borderRadius: "18px", opacity: 0 }
    ], { duration: 480, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" });
    setTimeout(function () { slot.classList.add("morph-show"); slot.classList.remove("morph-hide"); }, 340);
    var done = function () { g.remove(); slot.classList.remove("morph-show", "morph-hide"); };
    anim.onfinish = done; anim.oncancel = done;
  }

  // ---------- loading: placeholder rows until the list arrives ----------
  (function () {
    var list = $("list"), ld = $("loading");
    if (!list || list.children.length || !ld || ld.hidden) return;
    var row = "<li class=\"sk\" aria-hidden=\"true\"><span class=\"sk-row\"><i></i><b></b></span></li>";
    list.innerHTML = row + row + row + row;
    new MutationObserver(function (m, obs) {
      if (!ld.hidden) return;
      obs.disconnect();
      list.querySelectorAll("li.sk").forEach(function (li) { li.remove(); });
    }).observe(ld, { attributes: true, attributeFilter: ["hidden"] });
  })();

  // ---------- empty: on a phone the sleepy card also floats over the map ----------
  var empty = $("empty"), mapEmpty = null;
  function syncMapEmpty() {
    var show = empty && !empty.hidden && !wide.matches && !document.body.classList.contains("show-list");
    if (!show) { if (mapEmpty) { mapEmpty.remove(); mapEmpty = null; } return; }
    var p = empty.querySelector("p");
    if (!mapEmpty) {
      mapEmpty = document.createElement("div");
      mapEmpty.className = "mapempty";
      mapEmpty.setAttribute("role", "status");
      var wrap = empty.querySelector(".sleepy-wrap");
      if (wrap) mapEmpty.appendChild(wrap.cloneNode(true));
      var txt = document.createElement("div");
      txt.className = "me-txt";
      txt.appendChild(document.createElement("p"));
      var acts = document.createElement("div");
      acts.className = "me-acts";
      txt.appendChild(acts);
      mapEmpty.appendChild(txt);
      $("map-panel").appendChild(mapEmpty);
      // one wisp of steam from sleepy Mattie when the empty card first appears (N7)
      setTimeout(function () { var s = mapEmpty && mapEmpty.querySelector(".sleepy"); if (s) { var r = s.getBoundingClientRect(); FX.burst(r.left + r.width / 2, r.top + 6, { n: 4, kind: "steam" }); } }, 260);
    }
    mapEmpty.querySelector("p").textContent = p ? p.textContent : "";
    // the same buttons as the list's empty card (Go to the nearest, the next range), each one clicking its original
    var acts = mapEmpty.querySelector(".me-acts");
    acts.innerHTML = "";
    empty.querySelectorAll(".empty-acts button").forEach(function (o) {
      if (o.hidden) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = o.className;
      b.textContent = o.textContent;
      b.addEventListener("click", function () { o.click(); });
      acts.appendChild(b);
    });
  }
  if (empty) {
    new MutationObserver(syncMapEmpty).observe(empty, { attributes: true, childList: true, subtree: true, characterData: true });
    new MutationObserver(syncMapEmpty).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    wide.addEventListener("change", syncMapEmpty);
  }

  // ---------- design round 2026-12-13 (lane A): the motion between the big moments ----------
  var vtList = null, vtTheme = null;
  function canVT() { return typeof document.startViewTransition === "function" && !document.hidden; }
  // a transition never holds input: any press skips the one running (the update has already happened or runs at once)
  document.addEventListener("pointerdown", function () {
    if (vtList) try { vtList.skipTransition(); } catch (e) { /* ignore */ }
    if (vtTheme) try { vtTheme.skipTransition(); } catch (e) { /* ignore */ }
  }, true);

  // A4: if the opening never gets to open-go (a script error), the held UI shows anyway. Keyed to the map, not to this
  // script's parse (design wave 3, finding 5): 1.5 s after the map's first load (window.__matcha.mapReady, app.js; it
  // resolves at once with no WebGL), at once on a map error before that, and at 8 s whatever happens. A fixed 2.6 s let the
  // peek ask and the nudge show over a blank map on a slow phone.
  if (root.classList.contains("opening")) (function () {
    var freed = false, tries = 0;
    function free() { if (!freed) { freed = true; root.classList.add("mo-free"); } }
    setTimeout(free, 8000);
    (function wait() {
      if (freed) return;
      var m = window.__matcha;
      if (!m || !m.mapReady || typeof m.mapReady.then !== "function") { if (++tries < 160) setTimeout(wait, 50); return; }
      m.mapReady.then(function () { setTimeout(free, 1500); });
      try { var mp = m.map; if (mp && typeof mp.once === "function") mp.once("error", free); } catch (e) { /* no map */ }
    })();
  })();

  // A1: the phone list sheet drags like the card sheet. Pointer drag on the grip row (touch-action: none there), or a
  // touch pull-down on the open list when it is scrolled to the top. It follows the finger with the transition off, at 1/3
  // resistance past either end; on release a flick (0.5 px/ms) or the position (40% of the way) decides. A change of view
  // is a click on the grip, so app.js stays the owner of the view, its history step and the list render.
  var lp = $("list-panel"), lgrip = $("list-grip"), lrow = lgrip && lgrip.closest(".grip-row");
  var ld = null, lpass = false, lswallow = false, probes = null;
  function lpOpen() { return document.body.classList.contains("show-list"); }
  function lpEnds() {
    if (!probes) {
      probes = ["var(--peek, 68px)", "calc(var(--chrome, 124px) + 4px)"].map(function (h) {
        var d = document.createElement("div");
        d.setAttribute("aria-hidden", "true");
        var st = d.style; // CSSOM properties, never a style attribute (the policy allows no inline style)
        st.position = "absolute"; st.left = "0"; st.top = "0"; st.width = "0"; st.visibility = "hidden"; st.pointerEvents = "none";
        d.style.height = h;
        lp.appendChild(d);
        return d;
      });
    }
    return { open: probes[1].offsetHeight, closed: lp.offsetHeight - probes[0].offsetHeight };
  }
  function lpCan() { return lp && lgrip && !wide.matches && !document.body.classList.contains("card-open"); }
  function dStart(y, t) {
    var e = lpEnds(), open = lpOpen();
    ld = { y0: y, last: y, t: t, v: 0, on: false, open: open, e: e, s0: open ? e.open : e.closed, cur: 0 };
  }
  function dMove(y, t) {
    if (!ld) return false;
    var dy = y - ld.y0;
    if (!ld.on) {
      if (Math.abs(dy) < 6) return false;
      ld.on = true;
      dragging(true);
      lp.style.transition = "none";
    }
    var dt = Math.max(1, t - ld.t);
    ld.v = 0.7 * ((y - ld.last) / dt) + 0.3 * ld.v;
    ld.last = y; ld.t = t;
    var p = ld.s0 + dy, e = ld.e;
    if (p < e.open) p = e.open - (e.open - p) / 3;
    if (p > e.closed) p = e.closed + (p - e.closed) / 3;
    ld.cur = p;
    lp.style.transform = "translateY(" + Math.round(p) + "px)";
    return true;
  }
  function dEnd(cancel) {
    var d = ld;
    ld = null;
    dragging(false);
    if (!d || !d.on) return;
    var e = d.e, frac = (d.cur - e.open) / Math.max(1, e.closed - e.open); // 0 open, 1 closed
    var open = cancel ? d.open : d.v < -0.5 ? true : d.v > 0.5 ? false : d.open ? frac < 0.4 : frac < 0.6;
    // settle from where the finger left it; calm mode snaps (and the rows fade in: motion.css A5)
    lp.style.transition = calm() ? "none" : "transform .42s cubic-bezier(.2,.9,.25,1), box-shadow .3s ease";
    if (open !== d.open) { lpass = true; try { lgrip.click(); } finally { lpass = false; } }
    lp.style.transform = "";
    // the tap that a touch drag can still produce arrives a task or two later: drop clicks for a moment, not just this task
    lswallow = true;
    clearTimeout(dEnd.s);
    dEnd.s = setTimeout(function () { lswallow = false; }, 350);
    clearTimeout(dEnd.t);
    dEnd.t = setTimeout(function () { if (!ld) lp.style.transition = ""; }, 460);
  }
  if (lp && lgrip && lrow) {
    var lpid = null;
    lrow.addEventListener("pointerdown", function (ev) {
      if (!lpCan() || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      lpid = ev.pointerId;
      dStart(ev.clientY, ev.timeStamp);
    });
    lrow.addEventListener("pointermove", function (ev) {
      if (ev.pointerId !== lpid || !ld) return;
      var was = ld.on;
      if (dMove(ev.clientY, ev.timeStamp) && !was) { try { lrow.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ } }
    });
    lrow.addEventListener("pointerup", function (ev) { if (ev.pointerId === lpid) { lpid = null; dEnd(false); } });
    lrow.addEventListener("pointercancel", function (ev) { if (ev.pointerId === lpid) { lpid = null; dEnd(true); } });
    lrow.addEventListener("lostpointercapture", function (ev) { if (ev.target === lrow && ev.pointerId === lpid) { lpid = null; dEnd(true); } });
    // a drag is not a tap: the click that follows it is dropped (the grip's own click is the keyboard and tap path)
    lp.addEventListener("click", function (ev) { if (lswallow && !lpass) { ev.preventDefault(); ev.stopPropagation(); } }, true);
    // the open list, scrolled to the top: a pull down moves the sheet instead of over-scrolling (touch only; a mouse has the wheel)
    var tid = null;
    lp.addEventListener("touchstart", function (ev) {
      if (ev.touches.length !== 1 || !lpCan() || !lpOpen() || lp.scrollTop > 0 || lrow.contains(ev.target)) { tid = null; return; }
      tid = ev.touches[0].identifier;
      dStart(ev.touches[0].clientY, ev.timeStamp);
    }, { passive: true });
    lp.addEventListener("touchmove", function (ev) {
      if (tid === null || !ld) return;
      var t = null;
      for (var i = 0; i < ev.changedTouches.length; i++) if (ev.changedTouches[i].identifier === tid) t = ev.changedTouches[i];
      if (!t) return;
      if (!ld.on && (t.clientY < ld.y0 || lp.scrollTop > 0)) { if (t.clientY < ld.y0 - 6 || lp.scrollTop > 0) { tid = null; ld = null; } return; } // scrolling the list
      if (dMove(t.clientY, ev.timeStamp) && ev.cancelable) ev.preventDefault();
    }, { passive: false });
    var tEnd = function (ev) {
      if (tid === null) return;
      for (var i = 0; i < ev.changedTouches.length; i++) if (ev.changedTouches[i].identifier === tid) { tid = null; dEnd(ev.type === "touchcancel"); return; }
    };
    lp.addEventListener("touchend", tEnd);
    lp.addEventListener("touchcancel", tEnd);
  }

  // the drag flag never outlives a press: any release or cancel with no drag running clears it
  ["pointerup", "pointercancel"].forEach(function (t) { document.addEventListener(t, function () { if (!ld && !drag) dragging(false); }, true); });

  // A2: the list row and its pin find each other. Rows carry data-key="e:<id>" (and lane C's data-id); pins are the
  // markers with data-key (or lane E's .pn[data-id]). Hover or focus on one puts .hl on the other; a hovered pin scrolls
  // its row into view on a desktop; the open card's row is .is-sel. Clusters hide their pins, so those rows have no partner.
  function cssq(s) { return String(s).replace(/["\\]/g, "\\$&"); }
  function rowKey(r) { return r.getAttribute("data-key") || (r.getAttribute("data-id") ? "e:" + r.getAttribute("data-id") : ""); }
  function pinKey(mk) {
    var k = mk.getAttribute("data-key");
    if (k) return k;
    var pn = mk.querySelector(".pn[data-id]");
    return pn ? "e:" + pn.getAttribute("data-id") : "";
  }
  function pinFor(key) {
    if (!key) return null;
    var live = api().live, r = live && live[key];
    if (r && r.el && r.el.isConnected) return r.el;
    var mk = document.querySelector(".mk[data-key=\"" + cssq(key) + "\"]");
    if (mk) return mk;
    var pn = key.indexOf("e:") === 0 && document.querySelector(".mk .pn[data-id=\"" + cssq(key.slice(2)) + "\"]");
    return pn ? pn.closest(".mk") : null;
  }
  function rowFor(key) {
    var list = $("list");
    if (!key || !list) return null;
    return list.querySelector("[data-key=\"" + cssq(key) + "\"]") ||
      (key.indexOf("e:") === 0 ? list.querySelector(".mm-row[data-id=\"" + cssq(key.slice(2)) + "\"]") : null);
  }
  var hlPin = null, hlRow = null, selKey = "", hlFromPin = "", scrollT = 0;
  // round 2 (finding 23): a hovered pin never pulls the list away from someone scrolling it. A wheel, touch or key scroll
  // in the list (or a scroll that is not ours) in the last 800 ms holds the scrollIntoView back.
  var userScrollAt = -1e9, progUntil = 0;
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  if (lp) {
    var markUser = function () { userScrollAt = now(); };
    ["wheel", "touchmove", "keydown"].forEach(function (t) { lp.addEventListener(t, markUser, { passive: true }); });
    lp.addEventListener("scroll", function () { if (now() > progUntil) markUser(); }, { passive: true, capture: true });
  }
  function setHl(which, el) {
    var cur = which === "pin" ? hlPin : hlRow;
    if (cur === el) return;
    if (cur) cur.classList.remove("hl");
    if (el) el.classList.add("hl");
    if (which === "pin") hlPin = el; else hlRow = el;
  }
  function rowOver(ev) {
    var r = ev.target.closest && ev.target.closest("#list [data-key], #list .mm-row[data-id]");
    if (ev.type === "pointerout" || ev.type === "focusout") {
      var to = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest("#list [data-key], #list .mm-row[data-id]");
      if (r && to !== r) setHl("pin", null);
      return;
    }
    setHl("pin", r ? pinFor(rowKey(r)) : null);
  }
  function pinOver(ev) {
    var mk = ev.target.closest && ev.target.closest(".mk");
    if (ev.type === "pointerout" || ev.type === "focusout") {
      var to = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest(".mk");
      if (mk && to !== mk) { setHl("row", null); hlFromPin = ""; clearTimeout(scrollT); }
      return;
    }
    var key = mk ? pinKey(mk) : "";
    if (!key || key === hlFromPin) return;
    hlFromPin = key;
    var r = rowFor(key);
    setHl("row", r);
    clearTimeout(scrollT);
    // a desktop only, and after a short rest, so sweeping the mouse across the map does not drag the list about
    if (r && wide.matches) scrollT = setTimeout(function () {
      if (!r.isConnected || now() - userScrollAt < 800) return;
      progUntil = now() + 900; // the smooth scroll's own scroll events are not the visitor's
      r.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
    }, 140);
  }
  function syncSel() {
    var list = $("list");
    if (!list) return;
    var old = list.querySelectorAll(".is-sel");
    for (var i = 0; i < old.length; i++) old[i].classList.remove("is-sel");
    var r = selKey && rowFor(selKey);
    if (r) r.classList.add("is-sel");
    if (hlFromPin) { var h = rowFor(hlFromPin); if (h !== hlRow) setHl("row", h); }
  }
  (function () {
    var list = $("list");
    if (!list) return;
    ["pointerover", "pointerout", "focusin", "focusout"].forEach(function (t) { list.addEventListener(t, rowOver); });
    // the list is rebuilt on every pan and filter: the selected row keeps its mark
    new MutationObserver(function () { if (selKey || hlFromPin) syncSel(); }).observe(list, { childList: true });
  })();
  document.addEventListener("mm:card", function (ev) { selKey = (ev.detail && ev.detail.key) || ""; syncSel(); });
  document.addEventListener("mm:cardclose", function () { selKey = ""; syncSel(); });

  // A3: a filter change cross-fades the list. The chip's click is held for one frame so the browser can take the old
  // list, then given back to app.js inside startViewTransition; only #list is captured (motion.css), so the map and the
  // chrome never freeze. No API, calm mode, or the list out of sight (the phone sheet down): app.js's row stagger, as before.
  function listShown() { return wide.matches || lpOpen(); }
  var chipPass = false;
  document.addEventListener("click", function (ev) {
    if (chipPass) return;
    var b = ev.target && ev.target.closest && ev.target.closest("[data-chip]");
    if (!b || vtList || vtTheme || calm() || !canVT() || !listShown()) return;
    ev.stopImmediatePropagation();
    var give = function () { chipPass = true; try { b.click(); } finally { chipPass = false; } };
    root.classList.add("vt-list");
    try { vtList = document.startViewTransition(give); }
    catch (e) { root.classList.remove("vt-list"); vtList = null; give(); return; }
    var t = vtList;
    var done = function () { if (vtList === t) { vtList = null; root.classList.remove("vt-list"); } };
    t.finished.then(done, done);
  }, true);
  // the count: keep the last number seen, so a filter can tell a rise (petals) and roll a small change too
  var countEl = $("list-count"), countN = 0;
  function numIn(s) { var m = /^(\d+)/.exec(String(s || "").trim()); return m ? +m[1] : 0; }
  if (countEl) {
    countN = numIn(countEl.textContent);
    new MutationObserver(function () { countN = numIn(countEl.textContent); }).observe(countEl, { childList: true, characterData: true, subtree: true });
  }
  // round 2 (finding 30): the keys of the list as last rendered. app.js renders the filtered list inside the chip's click,
  // before this observer's microtask runs, so at mm:filter listKeys still holds the list from before the filter.
  var listEl = $("list"), listKeys = [];
  function keysOf() {
    var out = [], rows = listEl ? listEl.querySelectorAll("[data-key], .mm-row[data-id]") : [];
    for (var i = 0; i < rows.length && out.length < 12; i++) out.push(rowKey(rows[i]));
    return out;
  }
  if (listEl) { listKeys = keysOf(); new MutationObserver(function () { listKeys = keysOf(); }).observe(listEl, { childList: true }); }
  function onFilter() {
    var was = countN, now = countEl ? numIn(countEl.textContent) : 0;
    countN = now;
    // the same number with other pop-ups behind it still rolls once, so the change shows (compare the rendered prefix)
    var cur = keysOf(), k = Math.min(cur.length, listKeys.length), moved = cur.length !== listKeys.length;
    for (var i = 0; i < k && !moved; i++) moved = cur[i] !== listKeys[i];
    listKeys = cur;
    // app.js rolls jumps of more than two (.lc-n); a smaller change, or an equal count with new members, gets the same roll here
    if (countEl && !calm() && now && was && (now !== was || moved) && !countEl.querySelector(".lc-n")) {
      var txt = countEl.textContent, n = String(now);
      if (txt.indexOf(n) === 0) {
        countEl.textContent = "";
        var s = document.createElement("span");
        s.className = "lc-n";
        s.setAttribute("data-old", String(was));
        s.textContent = n;
        countEl.appendChild(s);
        countEl.appendChild(document.createTextNode(txt.slice(n.length)));
      }
    }
    if (now > was) drift();
    // A11, calm mode: the ink has jumped to the new chip; it fades in over 120 ms
    var ink = document.querySelector(".chip-ink");
    if (calm() && ink && typeof ink.animate === "function") ink.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease" });
  }

  // A6: the theme switch as a View Transition: the new theme opens in a circle from the theme disc, 420 ms; calm mode gets
  // a 200 ms cross-fade. app.js hands its switch over (MatchaMotion.theme); with no API it simply runs, as before.
  function theme(fn) {
    if (!canVT()) { fn(); return; }
    if (vtList) { try { vtList.skipTransition(); } catch (e) { /* ignore */ } vtList = null; root.classList.remove("vt-list"); }
    var c = calm(), btn = $("theme-btn"), r = btn && btn.getBoundingClientRect();
    var x = r && r.width ? r.left + r.width / 2 : innerWidth - 32, y = r && r.width ? r.top + r.height / 2 : 32;
    var rad = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)));
    var cls = c ? "vt-fade" : "vt-theme", t;
    root.classList.add(cls);
    try { t = document.startViewTransition(fn); }
    catch (e) { root.classList.remove(cls); fn(); return; }
    vtTheme = t;
    if (!c) t.ready.then(function () {
      root.animate({ clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + rad + "px at " + x + "px " + y + "px)"] },
        { duration: 420, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" });
    }, function () { /* skipped */ });
    var done = function () { if (vtTheme === t) vtTheme = null; root.classList.remove(cls); };
    t.finished.then(done, done);
  }
  window.MatchaMotion = { theme: theme };

  // Seam (round 2, finding 17): mm:intro-settled on document once the opening looks settled: every pin's drop has ended,
  // or 1,100 ms after the opening starts (app.js adds open-go on the map's first frame), whichever comes first; with no pin
  // in view, when the map's 450 ms fade is done. Sent once, only for a real opening; MatchaMotion.settled says it went, for a
  // late listener. app.js ends the opening on it and keeps its 1,500 ms timer as the failsafe.
  var settledSent = false, settleCap = 0;
  function settled() {
    if (settledSent) return;
    settledSent = true;
    clearTimeout(settleCap);
    window.MatchaMotion.settled = true;
    document.dispatchEvent(new Event("mm:intro-settled"));
  }
  function watchOpening() {
    var t0 = now();
    settleCap = setTimeout(settled, 1100);
    if (!root.classList.contains("opening")) { settled(); return; } // skipped already
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (settledSent) return;
      var m = api().map, box = m && m.getContainer && m.getContainer();
      var pins = box ? box.querySelectorAll(".mk-in.drop-in") : [], fin = [];
      for (var i = 0; i < pins.length; i++) if (pins[i].getAnimations) pins[i].getAnimations().forEach(function (a) { fin.push(a.finished); });
      if (!fin.length) { setTimeout(settled, Math.max(0, 460 - (now() - t0))); return; }
      Promise.all(fin).then(settled, settled); // a skip cancels the drops: settled at once
    }); });
  }
  if (root.classList.contains("opening")) {
    if (root.classList.contains("open-go")) watchOpening();
    else new MutationObserver(function (m, obs) {
      if (!root.classList.contains("open-go") && root.classList.contains("opening")) return;
      obs.disconnect();
      watchOpening();
    }).observe(root, { attributes: true, attributeFilter: ["class"] });
  }

  // ---------- wiring ----------
  document.addEventListener("mm:card", function () {
    cardUp = true; FX.stop();
    var d = document.querySelector("#map-panel .drift"); if (d) d.innerHTML = "";
  });
  document.addEventListener("mm:cardclose", function () { cardUp = false; });
  document.addEventListener("mm:card", cardIn);
  document.addEventListener("mm:filter", onFilter);
  document.addEventListener("mm:land", land);
  document.addEventListener("mm:fly", flyMark);
  document.addEventListener("mm:fly", fly);
  document.addEventListener("mm:arrive", arrive);
  var map = api().map;
  if (map) {
    var box = map.getContainer();
    box.addEventListener("pointerover", glance);
    box.addEventListener("focusin", glance);
    ["pointerover", "pointerout", "focusin", "focusout"].forEach(function (t) { box.addEventListener(t, pinOver); }); // A2
    var ready = function () {
      addVeil(api().map); // the real map: app.js starts on a stand-in camera (N7c)
    };
    if (map.loaded()) ready(); else map.once("load", ready);
  }
})();
