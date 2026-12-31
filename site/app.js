(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var NS = "http://www.w3.org/2000/svg";
  var wide = window.matchMedia("(min-width: 900px)");
  var motionQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  var fineQ = window.matchMedia("(hover: hover) and (pointer: fine)");
  var params = new URLSearchParams(location.search);
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var state = { chip: "any", day: "", recent: false, apCity: "", userLoc: null, zip: "", events: [], brands: [], shops: [], view: "map" };
  var items = {};     // key -> item { kind, key, ll:[lat,lng], data, past, name }
  var live = {};      // marker id -> { marker, el, kind, key, count }
  var openKey = null;

  // ---------- motion ----------
  // ?motion=reduce forces the calm mode for testing; the media query is the real switch.
  function calm() { return params.get("motion") === "reduce" || motionQ.matches; }
  function syncMotion() { document.documentElement.classList.toggle("rm", calm()); }
  syncMotion();
  motionQ.addEventListener("change", syncMotion);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------- characters ----------
  // characters.svg holds the model sheet as <symbol>s. Each use copies a symbol's parts into a
  // live inline <svg>, so CSS can blink the eyes, swing the arms and ripple the foam.
  var SYM = {};
  var charsReady = fetch("characters.svg").then(function (r) { if (!r.ok) throw new Error("characters"); return r.text(); }).then(function (t) {
    var doc = new DOMParser().parseFromString(t, "image/svg+xml");
    doc.querySelectorAll("symbol").forEach(function (s) { SYM[s.id] = s; });
    if (window.Drawn) window.Drawn.init(SYM);
  }).catch(function () { /* characters are decoration; the page works without them */ });

  function drawChar(name, cls) {
    var svg = document.createElementNS(NS, "svg"), s = SYM[name];
    svg.setAttribute("class", "ch ch-" + name + (cls ? " " + cls : ""));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    if (!s) return svg;
    svg.setAttribute("viewBox", s.getAttribute("viewBox"));
    for (var n = s.firstElementChild; n; n = n.nextElementSibling) svg.appendChild(document.importNode(n, true));
    return svg;
  }
  function fillChars(root) {
    (root || document).querySelectorAll("[data-char]").forEach(function (el) {
      if (el.querySelector("svg")) return;
      el.appendChild(drawChar(el.getAttribute("data-char")));
    });
  }
  // motion.js draws petals with the same model sheet.
  window.MatchaChars = { draw: drawChar, fill: fillChars };
  // Tell motion.js (rung 32) what just happened; the site works the same when nothing listens.
  function announce(name, detail) {
    try { document.dispatchEvent(new CustomEvent("mm:" + name, { detail: detail || {} })); } catch (e) { /* old browsers: no choreography */ }
  }

  // ---------- dates (venue-local, read straight from the ISO string) ----------
  function parts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || "");
    if (!m) return null;
    return { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], key: m[1] + "-" + m[2] + "-" + m[3] };
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dateKey(dt) { return dt.getFullYear() + "-" + pad(dt.getMonth() + 1) + "-" + pad(dt.getDate()); }
  function addDays(dt, n) { return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n); }
  function clock(p) {
    var h = p.h % 12 || 12, ap = p.h < 12 ? "am" : "pm";
    return h + (p.mi ? ":" + pad(p.mi) : "") + ap;
  }
  function whenText(e) {
    var s = parts(e.start);
    if (!s) return "";
    var wd = DAYS[new Date(Date.UTC(s.y, s.mo - 1, s.d)).getUTCDay()];
    var day = wd + " " + MONTHS[s.mo - 1] + " " + s.d + (s.y !== new Date().getFullYear() ? ", " + s.y : "");
    if (e.all_day) return day + " · all day";
    var en = parts(e.end);
    var t = clock(s);
    if (en && en.key === s.key) {
      var a = clock(s), b = clock(en);
      t = (a.slice(-2) === b.slice(-2) ? a.slice(0, -2) : a) + "–" + b;
    }
    return day + " · " + t;
  }

  // events.json status is as of the last ingest; recompute from the end time (ISO strings carry the offset).
  function liveStatus(e) {
    if (e.status === "cancelled") return "cancelled";
    var st = Date.parse(e.start), en = e.end ? Date.parse(e.end) : st + (e.all_day ? 86400000 : 3 * 3600000);
    return isNaN(en) ? e.status : (en < Date.now() ? "past" : "upcoming");
  }

  // The coming Saturday (today when it is Saturday; on Sunday, the one six days on) and the Sunday after it.
  function satOf(now) { var dow = now.getDay(); return addDays(now, dow === 0 ? 6 : 6 - dow); }
  function sunOf(now) { return addDays(satOf(now), 1); } // on a Sunday, Today covers today; Sun is next week's
  function matchesChip(e, chip) {
    var s = parts(e.start);
    if (!s) return false;
    var now = new Date(), today = dateKey(now);
    if (!chip && state.day) return s.key === state.day;
    switch (chip || state.chip) {
      case "today": return s.key === today;
      case "tomorrow": return s.key === dateKey(addDays(now, 1));
      case "sat": return s.key === dateKey(satOf(now));
      case "sun": return s.key === dateKey(sunOf(now));
      case "week": return s.key >= today && s.key <= dateKey(addDays(now, 6));
      case "weekend": {
        var dow = now.getDay(), sat = addDays(now, dow === 0 ? -1 : 6 - dow), sun = addDays(sat, 1);
        if (s.key === dateKey(sat) || s.key === dateKey(sun)) return s.key >= today;
        var fri = addDays(sat, -1);
        return s.key === dateKey(fri) && s.h >= 17 && s.key >= today;
      }
      default: return s.key >= today || e.status === "upcoming";
    }
  }

  // ---------- geo ----------
  function miles(a, b) {
    var R = 3958.8, r = Math.PI / 180;
    var dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function lngLat(ll) { return [ll[1], ll[0]]; }
  // City-only events (no place was found, the pin sits on the city's centre) are drawn as approximate markers.
  function isApprox(e) { return e.approx === true || (e.geocode_source === "none" && !e.address); }
  function cityLine(e) { return [e.city, e.state].filter(Boolean).join(", "); }
  function placeLine(e) { return "Place not posted yet" + (cityLine(e) ? " \u00b7 " + cityLine(e) : ""); }
  function approxLabel(e) { return e.brand + ", somewhere in " + (e.city || "the city") + ", place not posted yet"; }

  // ---------- map ----------
  var HOME = [[-125, 24.5], [-66.5, 49.5]], HI = [-157.95, 21.4];
  // Max range (2026-11-23, "a usa map of matcha"): the view stays on the USA, Hawaii and Alaska with a margin, and cannot
  // zoom out past the contiguous states filling the frame (lockRange, on load and on resize).
  var USA_BOUNDS = [[-170, 16], [-60, 63]]; // Hawaii to Maine, the Keys to Anchorage
  function isDark() { return document.documentElement.getAttribute("data-theme") === "dark"; }
  function styleUrl() { return isDark() ? "map-style-dark.json" : "map-style.json"; }
  // N7c (performance): MapLibre's first setup blocks the main thread for a third of a second while the GPU is still
  // busy with the page's own first frames (Lighthouse mobile put 1.2 s of blocking time there). So the page starts on a
  // stand-in camera (PreMap: the same calls, web mercator maths, no drawing) and the real map is made once a worker's
  // WebGL probe answers: a few milliseconds on a phone with a free GPU, under a second on a busy one. The header, the
  // chips and the list render from the data on the stand-in; its listeners, padding, camera and controls move over to
  // the real map. Without WebGL the stand-in stays and the list, the cards and search still work.
  var MAP_OPTS = { minZoom: 1.5, maxZoom: 18, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true }, fadeDuration: 200 };
  function mx(lng) { return (lng + 180) / 360; }
  function my(lat) { var s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); }
  function ux(x) { return x * 360 - 180; }
  function uy(y) { return 360 / Math.PI * Math.atan(Math.exp((1 - 2 * y) * Math.PI)) - 90; }
  function toLL(v) { return maplibregl.LngLat.convert(v); }
  function PreMap(el) {
    this.el = el; this.c = toLL([-96, 38]); this.z = 3; this.pad = { top: 0, bottom: 0, left: 0, right: 0 };
    this.ls = []; this.ctrls = []; this.isPre = true; this.s = null;
    var self = this;
    window.addEventListener("resize", function () { self.s = null; });
  }
  PreMap.prototype = {
    // read once (and again after a resize): reading it after the list renders would force a layout each time. A tab that
    // loads in the background, or before the pane has a size, reads 0 by 0: answer 1 by 1 for now and read again next call.
    size: function () {
      if (this.s) return this.s;
      var w = this.el.clientWidth || innerWidth || 0, h = this.el.clientHeight || innerHeight || 0;
      var s = [Math.max(1, w), Math.max(1, h)];
      if (w > 0 && h > 0) this.s = s;
      return s;
    },
    ws: function () { return 512 * Math.pow(2, this.z); },
    mid: function () { var s = this.size(), p = this.pad; return [(s[0] + p.left - p.right) / 2, (s[1] + p.top - p.bottom) / 2]; },
    project: function (v) {
      var ll = toLL(v), w = this.ws(), m = this.mid();
      return { x: (mx(ll.lng) - mx(this.c.lng)) * w + m[0], y: (my(ll.lat) - my(this.c.lat)) * w + m[1] };
    },
    unproject: function (x, y) { var w = this.ws(), m = this.mid(); return toLL([ux(mx(this.c.lng) + (x - m[0]) / w), uy(my(this.c.lat) + (y - m[1]) / w)]); },
    getBounds: function () { var s = this.size(); return new maplibregl.LngLatBounds(this.unproject(0, s[1]), this.unproject(s[0], 0)); },
    getCenter: function () { return this.c; },
    getZoom: function () { return this.z; },
    getContainer: function () { return this.el; },
    getPadding: function () { return this.pad; },
    setPadding: function (p) { this.pad = { top: p.top || 0, bottom: p.bottom || 0, left: p.left || 0, right: p.right || 0 }; return this; },
    cameraForBounds: function (b, o) {
      b = maplibregl.LngLatBounds.convert(b); o = o || {};
      var n = o.padding, q = typeof n === "number" ? { top: n, bottom: n, left: n, right: n } : (n || {});
      var s = this.size(), p = this.pad;
      var l = (q.left || 0) + p.left, r = (q.right || 0) + p.right, t = (q.top || 0) + p.top, bt = (q.bottom || 0) + p.bottom;
      var x0 = mx(b.getWest()), x1 = mx(b.getEast()), y0 = my(b.getNorth()), y1 = my(b.getSouth());
      // the room left for the bounds is at least a pixel each way: a window with no size yet, or padding taller than
      // the window, made the argument of log2 zero or negative, z NaN, and toLL threw (live, 2026-11-23: the throw
      // was inside the page's main function, so the list and the pins never rendered in a tab that loaded hidden)
      var aw = Math.max(1, s[0] - l - r), ah = Math.max(1, s[1] - t - bt);
      var z = Math.log2(Math.min(aw / Math.max(1e-9, (x1 - x0) * 512), ah / Math.max(1e-9, (y1 - y0) * 512)));
      z = Math.max(MAP_OPTS.minZoom, Math.min(o.maxZoom || MAP_OPTS.maxZoom, z));
      var w = 512 * Math.pow(2, z);
      var cx = (x0 + x1) / 2 - ((q.left || 0) - (q.right || 0)) / 2 / w, cy = (y0 + y1) / 2 - ((q.top || 0) - (q.bottom || 0)) / 2 / w;
      if (!isFinite(z) || !isFinite(cx) || !isFinite(cy)) return { center: this.c, zoom: this.z }; // cannot fit: stay put
      return { center: toLL([ux(cx), uy(cy)]), zoom: z };
    },
    fitBounds: function (b, o) { return this.jumpTo(this.cameraForBounds(b, o)); },
    jumpTo: function (o) {
      var z0 = this.z;
      if (o.zoom != null && isFinite(o.zoom)) this.z = Math.max(MAP_OPTS.minZoom, Math.min(MAP_OPTS.maxZoom, o.zoom));
      if (o.center) {
        var ll = toLL(o.center), off = o.offset || [0, 0], w = this.ws();
        this.c = toLL([ux(mx(ll.lng) - off[0] / w), uy(my(ll.lat) - off[1] / w)]);
      }
      this.fire("move"); if (this.z !== z0) this.fire("zoom");
      this.fire("moveend"); if (this.z !== z0) this.fire("zoomend");
      return this;
    },
    easeTo: function (o) { return this.jumpTo(o); },
    flyTo: function (o) { return this.jumpTo(o); },
    panBy: function () { return this; },
    resize: function () { return this; },
    isMoving: function () { return false; },
    loaded: function () { return false; },
    getSource: function () { return undefined; },
    getLayer: function () { return undefined; },
    isSourceLoaded: function () { return false; },
    querySourceFeatures: function () { return []; },
    setStyle: function () { return this; },
    addControl: function (c, at) { this.ctrls.push([c, at]); return this; },
    on: function (t, f) { this.ls.push({ t: t, f: f }); return this; },
    once: function (t, f) { this.ls.push({ t: t, f: f, once: true }); return this; },
    off: function (t, f) { this.ls = this.ls.filter(function (l) { return l.t !== t || l.f !== f; }); return this; },
    fire: function (t) {
      var self = this, ev = { type: t, target: this };
      this.ls.filter(function (l) { return l.t === t; }).forEach(function (l) { if (l.once) self.off(t, l.f); l.f.call(self, ev); });
    }
  };
  var map = new PreMap($("map"));
  map.size();
  // Resolves on the map's first full frame (design wave 3, finding 2): the loader stays up until then, and motion.js keys its
  // failsafe to it (window.__matcha.mapReady). A browser with no WebGL resolves it at once (makeMap's catch).
  var mapReadyOk, mapReady = new Promise(function (ok) { mapReadyOk = ok; });
  map.once("load", function () { mapReadyOk(); });
  function makeMap() {
    if (!map.isPre) return;
    var pre = map, real;
    try {
      real = new maplibregl.Map(Object.assign({ container: "map", style: styleUrl(), center: pre.c, zoom: pre.z, maxBounds: rangeFor(homeZoom(pre)) }, MAP_OPTS));
    } catch (e) { // no WebGL
      document.documentElement.classList.add("nomap");
      mapReadyOk();
      playIntro();
      return;
    }
    real.setPadding(pre.pad);
    real.touchZoomRotate.disableRotation();
    real.keyboard.disableRotation();
    if (wide.matches) real.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    pre.ctrls.forEach(function (c) { real.addControl(c[0], c[1]); });
    real.getCanvas().setAttribute("aria-label", "Map of matcha pop-ups. Use arrow keys to pan, plus and minus to zoom.");
    pre.ls.forEach(function (l) { if (l.once) real.once(l.t, l.f); else real.on(l.t, l.f); });
    map = real;
    // the pin looks (site/pins.js): bead size below BEAD_Z and data-id on pins; attach is idempotent
    // its collision pass changes pin boxes (a joined count, a pin moved aside) after the name labels are placed: place them again
    if (window.MatchaPins && window.MatchaPins.attach) { window.MatchaPins.onChange = labelSoon; window.MatchaPins.attach(real); }
    // The opening starts on the map's first full frame, or 1.2 s after the map is made whatever happens.
    setTimeout(playIntro, 1200);
  }
  // The map waits for a worker's WebGL probe to come back quickly (the GPU is free); 2.5 s at most. No OffscreenCanvas
  // (older Safari): at once, after the first paint.
  function whenGpu(cb) {
    var done = false, go = function () { if (!done) { done = true; setTimeout(cb, 0); } };
    setTimeout(go, 2500);
    afterPaint(function () { probe(go); });
  }
  // The page's own first frame goes first: the probe has to queue behind its raster to tell anything.
  function afterPaint(f) {
    try {
      var types = window.PerformanceObserver && PerformanceObserver.supportedEntryTypes;
      if (!types || types.indexOf("paint") < 0 || performance.getEntriesByName("first-contentful-paint").length) return f();
      new PerformanceObserver(function (l, o) { if (l.getEntriesByName("first-contentful-paint").length) { o.disconnect(); f(); } }).observe({ type: "paint", buffered: true });
    } catch (e) { f(); }
  }
  // A probe makes a 1x1 WebGL context in a worker, clears it, reads it back and drops it (making the context is the
  // step that queues behind the page's raster). It repeats until two in a row come back in under 30 ms, eight at most.
  function probe(go) {
    try {
      if (typeof OffscreenCanvas === "undefined" || !window.Worker || !window.Blob) throw new Error("no probe");
      var src = "onmessage=function(){try{var g=new OffscreenCanvas(1,1).getContext('webgl2');" +
        "if(g){g.clear(g.COLOR_BUFFER_BIT);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4));var x=g.getExtension('WEBGL_lose_context');if(x)x.loseContext();}}catch(e){}postMessage(1);};";
      var url = URL.createObjectURL(new Blob([src], { type: "text/javascript" })), w = new Worker(url), n = 0, fast = 0, t0 = performance.now();
      var end = function () { w.terminate(); URL.revokeObjectURL(url); go(); };
      w.onerror = end;
      w.onmessage = function () {
        var dt = performance.now() - t0;
        fast = dt < 30 ? fast + 1 : 0;
        if (fast >= 2 || ++n >= 8) return end();
        t0 = performance.now(); w.postMessage(1);
      };
      w.postMessage(1);
    } catch (e) { go(); }
  }
  whenGpu(makeMap);
  // Phone (N7): the map runs under the floating header and chips, and the list peeks from the bottom; the map's padding
  // keeps the camera's centre in the open part between them. --chrome (the chips' bottom edge) places the toasts and list.
  var mapPad = { top: 0, bottom: 0, left: 0, right: 0 }, refitLater = false;
  // The home view at this window's size. A window with no size yet (a tab opened in the background, a tab restored at
  // launch, the pane still opening) cannot fit anything: the camera stays where it is and the fit runs again on the
  // first resize that has a size (a phone starts at home too since rung 8).
  // Whatever happens in here, the rest of the page goes on (the "nothing broken" rule).
  function lockRange() {
    if (map.isPre || !map.cameraForBounds || !map.setMinZoom) return;
    if (WORLD) { try { map.setMinZoom(1.5); map.setMaxBounds(null); } catch (e) { /* keep the box */ } return; }
    try {
      var cam = map.cameraForBounds(HOME, { padding: 16 });
      if (cam && isFinite(cam.zoom)) { map.setMinZoom(Math.max(1, Math.min(4, cam.zoom - 0.25))); if (map.setMaxBounds) map.setMaxBounds(rangeFor(cam.zoom)); }
    } catch (e) { /* keep the fixed floor */ }
  }
  // The zoom that fits the contiguous states on this screen (the stand-in camera answers it before the real map exists).
  function homeZoom(m) { try { var cam = (m || map).cameraForBounds(HOME, { padding: 16 }); return cam && isFinite(cam.zoom) ? cam.zoom : 4; } catch (e) { return 4; } }
  // The range box for this screen (rung 8, 2026-11-23): USA_BOUNDS, grown north and south (or east and west) by just what
  // the screen needs at the lowest zoom allowed. MapLibre raises the zoom until the whole screen fits inside the box, so
  // on a tall phone the unchanged box put the first view on the upper Midwest at zoom 3.2 instead of the home view.
  // Outside the US (international lane, rung 2): the map opens on the US and stays locked to it, until a move takes it somewhere else
  // (a shop or pop-up abroad, a country or city chosen, a visitor abroad): then the lock lifts to the whole world, and it comes back when the view is
  // over the US again. Nothing changes for a visit that stays in the US.
  var WORLD = false; // no maxBounds in the world view: MapLibre clamps the longitude to 180 when the bounds span the whole world
  function outsideUS(lng, lat) { return lng < USA_BOUNDS[0][0] || lng > USA_BOUNDS[1][0] || lat < USA_BOUNDS[0][1] || lat > USA_BOUNDS[1][1]; }
  function zipPlaceholder(abroad) { var z = document.getElementById("zip"); if (z) z.placeholder = abroad ? "City or postcode" : "Zip or city"; }
  function openWorld() { if (WORLD) return; WORLD = true; zipPlaceholder(true); if (!map.isPre) { try { map.setMinZoom(1.5); map.setMaxBounds(null); } catch (e) { /* the real map is built with it */ } } }
  function closeWorld() { if (!WORLD) return; WORLD = false; zipPlaceholder(false); lockRange(); }
  function rangeFor(z) {
    if (WORLD) return null;
    var el = map.getContainer(), h = (el && el.clientHeight) || innerHeight || 0, w = (el && el.clientWidth) || innerWidth || 0;
    var world = 512 * Math.pow(2, Math.max(1, (isFinite(z) ? z : 4) - 0.25)), needX = w / world, needY = h / world;
    var fx = function (lng) { return (lng + 180) / 360; }, fy = function (lat) { var s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
    var gx = function (x) { return x * 360 - 180; }, gy = function (y) { return 180 / Math.PI * (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2); };
    var xW = fx(USA_BOUNDS[0][0]), xE = fx(USA_BOUNDS[1][0]), yS = fy(USA_BOUNDS[0][1]), yN = fy(USA_BOUNDS[1][1]);
    var ax = Math.max(0, (needX - (xE - xW)) / 2), ay = Math.max(0, (needY - (yS - yN)) / 2);
    if (!ax && !ay) return USA_BOUNDS;
    return [[gx(xW - ax), Math.max(-85, gy(yS + ay))], [gx(xE + ax), Math.min(85, gy(yN - ay))]];
  }
  window.addEventListener("resize", function () { setTimeout(lockRange, 150); });
  function refitHome() {
    var el = map.getContainer();
    if (!(el.clientWidth || innerWidth) || !(el.clientHeight || innerHeight)) { refitLater = true; return; }
    try { map.fitBounds(HOME, { padding: 16, animate: false }); refitLater = false; } catch (e) { refitLater = true; }
  }
  function syncPad(refit) {
    var f = document.querySelector(".filters"), g = $("list-grip");
    var top = wide.matches || !f ? 0 : Math.round(f.getBoundingClientRect().bottom - map.getContainer().getBoundingClientRect().top);
    mapPad = { top: Math.max(0, top), bottom: wide.matches || !g ? 0 : g.offsetHeight, left: 0, right: 0 };
    document.documentElement.style.setProperty("--chrome", (f ? Math.round(f.getBoundingClientRect().bottom) : 0) + "px");
    // setPadding is a jump and would cut a flight short: only when it changed, and after a move ends
    var cur = map.getPadding();
    if (cur.top === mapPad.top && cur.bottom === mapPad.bottom) return;
    if (map.isMoving()) { map.once("moveend", function () { syncPad(false); }); return; }
    map.setPadding(mapPad);
    if (refit) refitHome();
  }
  try { syncPad(true); } catch (e) { /* the padding is cosmetic; never abort the page over it */ }
  var padT;
  function padSoon() {
    clearTimeout(padT);
    padT = setTimeout(function () { try { syncPad(false); if (refitLater) refitHome(); } catch (e) { /* same */ } }, 120);
  }
  window.addEventListener("resize", padSoon);
  // a tab that loaded hidden is sized when it is first shown, and not every browser fires a resize for that:
  // the same pass runs on the visibility change, so the visitor finds the page ready when they switch to it
  document.addEventListener("visibilitychange", function () { if (!document.hidden) padSoon(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { syncPad(false); });

  // Brand mochi get eyes and blush from zoom 9 up (class z9 on the map container).
  // The approximate rings also shrink when zoomed out: zl under 6, zm from 6 to 9 (style.css). One class toggle, at most once a frame.
  // Below zoom 6 (the national and regional views) the map draws pop-ups only: city-only events join the same
  // clusters, and brands and storefronts wait until zoom 6, so a whole-country view reads as where things are on.
  // v2 is the default since 2026-11-27 (Steven: "Yes, ship v2"); ?pins=v1 keeps the old rules as a fallback until about 2026-12-04. v2: every pop-up its own pin at every zoom, core shops out of city pins from SHOP_SPLIT_Z, "Matcha on
  // the menu" as soft GL dots to zoom 9 then their lighter pin, overlap-only merging near 12 px, same tier only (tiersV2).
  var V2 = params.get("pins") !== "v1", SHOP_SPLIT_Z = 4, EV_SAME_PX = 4, MERGE_V2 = 12, LABEL_Z_V2 = 12, DOT_FADE = [8.6, 9.4];
  var LOW_Z = V2 ? 0 : 6, faceKey = null;
  // Pop-ups come in three bands (2026-11-23, after "some states only show their top two or three cities"): under CITY_LO one
  // clustered source, a pin per metro snapped onto its main city; from CITY_LO to CITY_HI one pin per city with a count,
  // from citypins.js, recomputed at each whole zoom; from CITY_HI the places themselves.
  var CITY_LO = 5, CITY_HI = 9;
  // The national tier (2026-11-23, "the country view must look full"): below DENSE_Z every pop-up, shop and brand is drawn
  // as one small pin per city (ntColl), merged only where two would overlap; no layer waits for a zoom. The pins grow
  // with the zoom (NT_SIZE: 20 px to zoom 5, 24 to 7, 28 to 10) and from zoom 5 the biggest cities carry their name.
  var NT_SIZE = function (z) { return z < 5 ? 20 : z < 7 ? 24 : 28; };
  // The uncluster rule (2026-11-23, "you have to zoom WAY too far in for the matcha events to uncluster"): from DENSE_Z
  // every pop-up, shop and brand stands on its own, and two join as a stack only when they would overlap (density.js, 20 px
  // centre to centre). From LOW_Z to DENSE_Z a city keeps one pin only while its places sit within SPLIT_PX of each other
  // on screen at the current zoom; a spread-out metro opens into its places as soon as they stand apart (tiers()).
  // Below LOW_Z the national tier as shipped.
  var DENSE_Z = 9, SPLIT_PX = 20;
  // The zoom the tiers are computed at: the exact zoom at rest, a quarter step (rounded down, so pins only ever stand
  // further apart than computed) while a zoom runs. Once per zoom change and move end, never per frame.
  function tierZoomNow() { var z = map.getZoom(); return map.isZooming && map.isZooming() ? Math.floor(z * 4) / 4 : Math.round(z * 1000) / 1000; }
  function syncZoomFace() {
    var z = map.getZoom(), c = map.getContainer().classList;
    c.toggle("z9", z >= 9); c.toggle("zl", z < 6); c.toggle("zm", z >= 6 && z < 9);
    c.toggle("nz0", z < 5); c.toggle("nz1", z >= 5 && z < 7); c.toggle("nz2", z >= 7 && z < DENSE_Z);
    var key = z < LOW_Z ? "n" + Math.floor(z) : "t" + tierZoomNow();
    if (faceKey !== null && key !== faceKey) { faceKey = key; setSources(); } else faceKey = key;
    syncHawaii();
  }
  var zoomRaf = 0;
  map.on("zoom", function () { if (!zoomRaf) zoomRaf = requestAnimationFrame(function () { zoomRaf = 0; syncZoomFace(); }); });
  map.on("zoomend", syncZoomFace);

  function featureColl(list) {
    return { type: "FeatureCollection", features: list.map(function (it) {
      return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(it.ll) }, properties: { key: it.key } };
    }) };
  }
  // Clusters come from MapLibre's GeoJSON clustering; every pin and cluster is drawn as an HTML
  // marker holding a character, synced from querySourceFeatures. The circle layers are invisible
  // and exist only so the sources load.
  function addDots() {
    if (map.getSource("svd") || !map.getStyle()) return;
    try {
      map.addSource("svd", { type: "geojson", data: svdColl() });
      map.addLayer({ id: "svd-dots", type: "circle", source: "svd", maxzoom: DOT_FADE[1] + 0.2, paint: {
        "circle-color": "#6FAE5E", "circle-blur": 0.5,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 2.8, 6, 4.8, 8.5, 7, 9.4, 8.5],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], DOT_FADE[0], 0.78, DOT_FADE[1], 0] } });
    } catch (e) { /* a style change in flight: the next style.load adds them */ }
  }
  function addData() {
    lockRange(); // the real map is here (style.load)
    lblOrig = null; lblNow = ""; // a fresh style carries its own label filters (syncCityLabels)
    // ev, sh and br: from LOW_Z the places and stacks of tiers() (the uncluster rule), never MapLibre's own clusters
    if (!map.getSource("ev")) map.addSource("ev", { type: "geojson", data: evColl() });
    if (!map.getSource("br")) map.addSource("br", { type: "geojson", data: brandColl() });
    // brand city pins (LOW_Z to DENSE_Z): already one feature per city, so no clustering here
    if (!map.getSource("bc")) map.addSource("bc", { type: "geojson", data: brandCityColl() });
    // the national tier: one feature per city pin, already merged
    if (!map.getSource("nt")) map.addSource("nt", { type: "geojson", data: ntColl() });
    if (!map.getSource("sh")) map.addSource("sh", { type: "geojson", data: shColl() });
    // City-only events: always clustered (points on one spot join at every zoom), never drawn as separate stacked pins.
    if (!map.getSource("ap")) map.addSource("ap", { type: "geojson", data: featureColl(mapEvents()), cluster: true, clusterRadius: 1, clusterMaxZoom: 17 });
    // City pins (zoom 5 to 9): already one feature per city or metro, so no clustering here.
    if (!map.getSource("ct")) map.addSource("ct", { type: "geojson", data: cityColl() });
    ["ev", "br", "sh", "ap", "ct", "bc", "nt"].forEach(function (s) {
      if (!map.getLayer(s + "-hit")) map.addLayer({ id: s + "-hit", type: "circle", source: s, paint: { "circle-radius": 1, "circle-opacity": 0 } });
    });
    // the soft dots wait for the map's first idle plus 6 s: 3,600 blurred circles cost the home page 200 ms of blocking time at load (perf gate, 2026-11-27)
    if (V2) { map.once("idle", function () { setTimeout(addDots, 6000); }); map.once("movestart", function () { setTimeout(addDots, 400); }); }
    scheduleSync();
    syncCityLabels(); // the layers are on the style now (lblOrig was reset above)
  }
  map.on("style.load", addData);

  var syncQueued = false, PIN_SLICE = 16;
  function scheduleSync() {
    if (syncQueued) return;
    syncQueued = true;
    requestAnimationFrame(function () { syncQueued = false; syncMarkers(); });
  }
  map.on("render", scheduleSync);

  var NUDGE = 12; // px: brand mochi sit down-right of their spot so an event pin on top does not hide them
  // Clusters open outward (rung 35): when zooming in splits a cluster, the markers that replace it start at the cluster's
  // spot and travel out to their own, so you can follow where things went. Transform and opacity only; off when calm.
  var lastSyncZ = 0;
  function syncMarkers() {
    var seen = {}, fresh = [];
    ["ev", "br", "sh", "ap", "ct", "bc", "nt"].forEach(function (src) {
      if (!map.getSource(src) || !map.isSourceLoaded(src)) {
        Object.keys(live).forEach(function (id) { if (live[id].src === src) seen[id] = 1; });
        return;
      }
      map.querySourceFeatures(src).forEach(function (f) {
        var p = f.properties, id = p.cluster ? src + "c" + p.cluster_id : p.key, grouped = p.cluster || p.ct || p.bc || p.dg || p.nt;
        if (seen[id]) return;
        if (!grouped && !items[id]) return;
        seen[id] = 1;
        var rec = live[id];
        if (!rec) fresh.push([src, id, f]);
        else if (grouped && (rec.count !== countOf(p) || rec.cities !== (p.cities || 0))) { rec.cities = p.cities || 0; setCount(rec, countOf(p)); }
      });
    });
    var z = map.getZoom(), zin = z > lastSyncZ + 0.001, parents = [], gone = 0;
    lastSyncZ = z;
    Object.keys(live).forEach(function (id) {
      if (seen[id]) return;
      var r = live[id];
      if (zin && r.kind === "c" && fresh.length && !calm() && Date.now() > stageUntil) parents.push(map.project(r.marker.getLngLat()));
      leave(r); delete live[id]; gone++;
    });
    // Before the opening has started the map is not on screen yet: the first pins go on 16 a frame (each is a character
    // drawn in SVG plus its style and layout, about 4 ms on a slow phone), so building the national view is many short
    // tasks instead of one of half a second (speed pass, 2026-11-29). The rest wait for the next frame's sync.
    if (!introStarted && fresh.length > PIN_SLICE) { fresh = fresh.slice(0, PIN_SLICE); scheduleSync(); }
    fresh.forEach(function (x) {
      var src = x[0], id = x[1], f = x[2];
      var fp = f.properties, rec = live[id] = fp.cluster || fp.ct || fp.bc || fp.dg || fp.nt ? makeCluster(src, id, f) : makePin(items[id]);
      rec.src = src;
      rec.marker.addTo(map);
      rec.el.setAttribute("aria-label", rec.label); // addTo writes "Map marker" over it
      if (parents.length) bloom(rec, parents);
    });
    if (fresh.length || gone) { labelSoon(); goingSoon(); map.getContainer().classList.toggle("pn-busy", Object.keys(live).length > PN_BUSY); }
  }
  // Name labels (2026-11-23): from LABEL_Z, shops and placed pop-ups carry their name in a small plate beside the pin.
  // A label that would overlap one already placed, or any pin, tries the other side, then below, then stays hidden.
  // Pop-ups go first, then shops; inside each, by key, so the same view always labels the same pins. Laid out after the
  // markers change and after every move; hidden while a zoom runs.
  var LABEL_Z = V2 ? LABEL_Z_V2 : 13, lblRaf = 0, PN_BUSY = 40; // PN_BUSY: past this many markers the idle bob rests (style.css .pn-busy)
  function labelSoon() { if (!lblRaf) lblRaf = requestAnimationFrame(function () { lblRaf = 0; layoutLabels(); }); }
  function boxOf(el) {
    // the pin's own box, with what sticks out of it: a count badge, a day pill, the cup (class bx)
    var r = el.getBoundingClientRect(), b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    el.querySelectorAll(".cl-n, .bx").forEach(function (n) {
      if (!n.getClientRects().length) return;
      var q = n.getBoundingClientRect(); b = { l: Math.min(b.l, q.left), t: Math.min(b.t, q.top), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) };
    });
    return b;
  }
  // overlap, or closer than gap px (labels keep 2 px from each other and from every pin)
  function hits(a, b, gap) { var g = gap || 0; return Math.min(a.r, b.r) - Math.max(a.l, b.l) > -g && Math.min(a.b, b.b) - Math.max(a.t, b.t) > -g; }
  // the bigger shop: a matcha shop over one that serves matcha, then a photo, posted hours, a checked place
  function shopRank(it) {
    if (!it) return 0;
    var s = it.data;
    return (it.serves ? 0 : 8) + (s.image_url ? 4 : 0) + (s.opening_hours ? 2 : 0) + (s.verified ? 1 : 0);
  }
  function layoutLabels() {
    var on = map.getZoom() >= LABEL_Z, recs = [];
    Object.keys(live).forEach(function (id) { recs.push(live[id]); });
    if (fan) recs = recs.concat(fan.pins);
    recs = recs.filter(function (r) { return r.marker && r.el.isConnected && !r.el.classList.contains("leaving"); });
    var natOn = map.getZoom() >= 5 && map.getZoom() < DENSE_Z;
    var want = natOn ? recs.filter(function (r) { return r.nt && r.count >= 3 && r.city; }) : on ? recs.filter(function (r) { return ((r.kind === "s" && !(V2 && items[r.key] && items[r.key].serves)) || (r.kind === "e" && !r.el.classList.contains("mk-ap")) || (r.dg && r.el.classList.contains("cl-stack"))) && !r.el.classList.contains("fanned"); }) : [];
    recs.forEach(function (r) { if (r.lbl && want.indexOf(r) < 0) r.lbl.hidden = true; });
    if (!want.length) return;
    var pins = recs.map(function (r) { return { r: r, b: boxOf(r.el) }; }), placed = [];
    var mc = map.getContainer().getBoundingClientRect(), pad = map.getPadding() || {};
    var area = { l: mc.left + 2, t: mc.top + (pad.top || 0) + 2, r: mc.right - 2, b: mc.bottom - (pad.bottom || 0) - 2 };
    document.querySelectorAll(".maplibregl-ctrl, #map-panel > .geo, .tour-bar").forEach(function (c) {
      if (c.hidden || !c.getClientRects().length) return;
      var q = c.getBoundingClientRect(); pins.push({ r: null, b: { l: q.left, t: q.top, r: q.right, b: q.bottom } });
    });
    // pop-ups first, then stacks, then shops, the bigger shop first (Flatiron rule below)
    want.forEach(function (r) { r.lk = r.dg ? (densG[r.dg] || {}).lead : r.nt ? r.el.getAttribute("data-key") : r.key; r.rank = r.nt ? r.count : r.kind === "e" ? 1e6 : r.dg ? 5e5 : shopRank(items[r.key]); });
    want.sort(function (a, b) { return b.rank - a.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });
    var z14 = map.getZoom() >= 14;
    want.forEach(function (r) {
      var it = items[r.lk];
      if (!it) return;
      if (!r.lbl) {
        var nm = r.nt ? r.city : it.kind === "s" ? it.data.name : it.data.brand, more = r.dg ? ((densG[r.dg] || {}).keys || []).length - 1 : 0;
        r.lbl = document.createElement("span");
        r.lbl.className = "mk-lbl lb-" + (r.nt ? "c" : it.kind) + (r.dg ? " lb-g" : "");
        r.lbl.setAttribute("aria-hidden", "true");
        r.lbl.textContent = nm + (more > 0 ? " +" + more : "");
        r.el.appendChild(r.lbl);
      }
      var L = r.lbl;
      L.hidden = false; L.style.visibility = "hidden"; L.style.left = "0px"; L.style.top = "0px";
      var w = L.offsetWidth, h = L.offsetHeight, mb = boxOf(r.el), er = r.el.getBoundingClientRect(), midY = (mb.t + mb.b) / 2;
      var tries = [{ l: mb.r + 3, t: midY - h / 2 }, { l: mb.l - 3 - w, t: midY - h / 2 }, { l: (mb.l + mb.r) / 2 - w / 2, t: mb.b + 2 }], spot = null;
      for (var i = 0; i < tries.length && !spot; i++) {
        var c = { l: tries[i].l, t: tries[i].t, r: tries[i].l + w, b: tries[i].t + h }, clear = c.l >= area.l && c.t >= area.t && c.r <= area.r && c.b <= area.b, byLabel = false;
        for (var j = 0; j < placed.length && clear; j++) if (hits(c, placed[j], 2)) { clear = false; byLabel = true; }
        for (var k = 0; k < pins.length && clear; k++) if (pins[k].r !== r && hits(c, pins[k].b, 2)) clear = false;
        if (clear) spot = c;
        // the Flatiron rule: below zoom 14 a shop whose label would touch a bigger one's stays unlabelled (no hunting
        // for another side, which crowds a busy corner); from zoom 14 it may take another side
        else if (byLabel && it.kind === "s" && !r.dg && !z14) break;
      }
      if (!spot) { L.hidden = true; L.style.visibility = ""; return; }
      placed.push(spot);
      L.style.left = Math.round(spot.l - er.left) + "px"; L.style.top = Math.round(spot.t - er.top) + "px"; L.style.visibility = "";
    });
  }
  map.on("moveend", labelSoon);
  map.on("zoomstart", function () { map.getContainer().classList.add("zooming"); });
  map.on("zoomend", function () { map.getContainer().classList.remove("zooming"); labelSoon(); });
  function bloom(rec, parents) {
    var at = map.project(rec.marker.getLngLat()), best = null, bd = 170;
    parents.forEach(function (p) { var d = Math.hypot(p.x - at.x, p.y - at.y); if (d < bd && d > 2) { bd = d; best = p; } });
    if (!best) return;
    var inner = rec.el.firstChild;
    inner.classList.remove("pop", "rise", "jiggle");
    inner.style.setProperty("--bx", Math.round(best.x - at.x) + "px");
    inner.style.setProperty("--by", Math.round(best.y - at.y) + "px");
    animOnce(inner, "bloom");
  }
  // During a scene change (a filter, the opening) markers fade out in 180ms before they go; otherwise they go at once.
  function leave(rec) {
    if (calm() || Date.now() > stageUntil) { rec.marker.remove(); return; }
    rec.el.classList.add("leaving");
    setTimeout(function () { rec.marker.remove(); }, 190);
  }

  function animOnce(el, cls, delay) {
    if (calm()) return;
    // restart only a running animation: the reflow that restarts it, done for every new pin, was a layout per pin (N7c)
    if (el.classList.contains(cls)) { el.classList.remove(cls); void el.offsetWidth; }
    if (delay) el.style.animationDelay = delay + "ms";
    el.classList.add(cls);
    el.addEventListener("animationend", function done(ev) {
      if (ev.target !== el) return;
      el.classList.remove(cls); el.style.animationDelay = ""; el.removeEventListener("animationend", done);
    });
  }

  // Arrival. Inside a scene window (the opening, a filter change) markers rise in a ripple from the centre of the map
  // out: eight rings, 30ms apart. Outside it, a quick pop as clusters split and join while zooming.
  // The opening (N7) is a longer, continuous wave: each pin drops with a spring, 0 to 480 ms by its distance from the centre.
  var stageUntil = 0, stageKind = "";
  function stage(ms, kind) { stageUntil = Date.now() + ms; stageKind = kind || "scene"; }
  var boxSz = null;
  window.addEventListener("resize", function () { boxSz = null; });
  function ringDelay(rec) {
    var c = map.getContainer();
    if (!boxSz) boxSz = [c.clientWidth, c.clientHeight];
    var w = boxSz[0] / 2, h = boxSz[1] / 2;
    var p = map.project(rec.marker.getLngLat()), d = Math.sqrt((p.x - w) * (p.x - w) + (p.y - h) * (p.y - h));
    var f = Math.min(1, d / (Math.sqrt(w * w + h * h) || 1));
    return stageKind === "open" ? Math.round(f * 480) : Math.min(7, Math.floor(f * 8)) * 30;
  }
  function entrance(rec, fallback) {
    var inner = rec.el.firstChild;
    if (Date.now() < stageUntil) animOnce(inner, stageKind === "open" ? "drop-in" : "rise", ringDelay(rec));
    else animOnce(inner, fallback);
  }
  // A pop-up that is open right now has steam rising from the cup.
  function happeningNow(e) {
    var st = Date.parse(e.start), en = e.end ? Date.parse(e.end) : st + 3 * 3600000, now = Date.now();
    return !e.all_day && !isNaN(st) && !isNaN(en) && st <= now && now < en;
  }
  function steamEl() {
    var s = document.createElement("span");
    s.className = "mk-steam";
    s.innerHTML = "<svg viewBox=\"0 0 18 14\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M5 13c-2-2.5 2-4 0-6.5S5 3 4.5 1\"/><path d=\"M12 13c-2-2.5 2-4 0-6.5S12 3 11.5 1\"/></svg>";
    return s;
  }

  function pinLabel(it) {
    if (it.kind === "e" && it.approx) return approxLabel(it.data);
    if (it.kind === "e" && it.data.kind === "class" && !it.approx) return it.data.brand + ", class, " + (it.now ? "happening now" : (isToday(it.data) ? "today, " : "") + whenText(it.data));
    if (it.kind === "e" && !it.past && isToday(it.data) && !it.now) return it.data.brand + ", today, " + whenText(it.data);
    if (it.kind === "s") return it.data.name + (it.serves ? ", matcha on the menu" : ", shop") + (it.data.city ? ", " + it.data.city : "");
    return it.kind === "e" ? it.data.brand + ", " + whenText(it.data) + (it.now ? ", happening now" : "") : it.data.brand + ", " + it.data.home_city + ", brand";
  }
  // The pink dot on a pin means "on today" (it was on every upcoming pin, which said nothing).
  // a pin's data-id: the item's own id, as pins.js attach() would stamp it from data-key ("e:<id>" -> "<id>")
  function pinId(it) { return String(it && it.key || "").replace(/^[a-z]+:/, ""); }
  function isToday(e) { var s = parts(e.start); return !!s && s.key === dateKey(new Date()); }
  function makePin(it) {
    if (it.kind === "e") it.now = !it.past && !it.approx && happeningNow(it.data);
    var el = document.createElement("button");
    el.type = "button";
    el.className = "mk " + (it.kind === "e" ? "mk-ev" : it.kind === "s" ? "mk-sh" + (it.serves ? " mk-sv" : "") : "mk-br") + (it.approx ? " mk-ap" : "") + (it.past ? " past" : "") + (it.key === openKey ? " sel" : "");
    el.setAttribute("aria-label", pinLabel(it));
    if (it.approx) el.title = pinLabel(it);
    var inner = document.createElement("span");
    inner.className = "mk-in";
    if (it.kind === "e" && !it.approx && window.MatchaPins) {
      var today = !it.past && isToday(it.data);
      inner.innerHTML = window.MatchaPins.popPin({ photo: imgSrc(it.data), drawn: artFor(it), pill: window.MatchaPins.dayPill(it.data.start), today: today, going: goingN[it.data.id] || 0, shop: !!atShopOf(it), ticket: it.data.kind === "class", id: pinId(it) });
      if (today) el.classList.add("today");
    } else if (it.kind === "e") {
      if (it.approx) inner.appendChild(ringEl());
      inner.appendChild(drawChar(it.key === openKey && !it.approx ? "m-point" : "m-base"));
      if (!it.past && !it.approx && isToday(it.data)) { var dot = document.createElement("span"); dot.className = "mk-new"; inner.appendChild(dot); }
      if (it.now) inner.appendChild(steamEl());
    } else if (it.kind === "s") {
      inner.innerHTML = window.MatchaPins ? window.MatchaPins.shopPin({ photo: it.data.image_url, serves: it.serves, open: shopOpen(it.data), drawn: SHOP_ART, id: pinId(it) }) : "";
      if (!window.MatchaPins) inner.appendChild(drawChar("s-shop"));
      fillChars(inner);
    } else {
      inner.innerHTML = brandPinHTML(it);
    }
    el.appendChild(inner);
    el.setAttribute("data-key", it.key);
    bobPhase(inner, it.key);
    el.addEventListener("click", function (ev) { ev.stopPropagation(); cardOpener = null; pinOpener = el; showCard(it.key, ev.detail === 0); });
    var marker = new maplibregl.Marker({ element: el, anchor: it.kind === "e" && !it.approx ? "bottom" : "center", offset: it.kind === "e" || it.kind === "s" ? [0, 0] : [NUDGE, NUDGE] }).setLngLat(lngLat(it.ll));
    var rec = { marker: marker, el: el, kind: it.kind, key: it.key, label: pinLabel(it) };
    if (it.kind === "e") el.style.zIndex = it.approx ? "1" : "2";
    if (it.kind === "s") el.style.zIndex = "1";
    entrance(rec, it.approx ? "pop" : "drop-in");
    return rec;
  }
  function ringEl() { var r = document.createElement("span"); r.className = "mk-ring"; return r; }
  // Going badges on pop-up pins: the server's count (GET /api/rsvp through rsvp.js, the same counts the list rows show),
  // drawn only when it is one or more; nothing is shown while the feature is off or the API does not answer.
  var goingN = {}, goingT = 0;
  function goingSoon() { clearTimeout(goingT); goingT = setTimeout(paintGoing, 400); }
  function paintGoing() {
    var R = window.MatchaRsvp, PN = window.MatchaPins;
    if (!R || !R.pinCounts || !PN) return;
    var ids = [];
    Object.keys(live).forEach(function (id) { var r = live[id], it = items[id]; if (r.kind === "e" && it && !it.past && !it.approx) ids.push(it.data.id); });
    if (!ids.length) return;
    R.pinCounts(ids).then(function (c) {
      var moved = false;
      Object.keys(c || {}).forEach(function (id) {
        var n = Math.floor(+c[id] || 0);
        if ((goingN[id] || 0) !== n) { if ((goingN[id] || 0) >= 1 !== n >= 1) moved = true; goingN[id] = n; }
        var r = live["e:" + id], pu = r && r.el.querySelector(".pn-pu");
        if (!pu) return;
        var old = pu.querySelector(".pn-going");
        if (old) old.remove();
        if (n >= 1) pu.insertAdjacentHTML("beforeend", PN.goingHTML(n));
      });
      if (moved) setSources(); // a badge widens the pin: the groups are worked out again
    }).catch(function () { /* no badges */ });
  }
  // ---- the pin look (site/pins.js, 2026-11-23 mock) ----
  var SHOP_ART = "<span class=\"pn-draw\" data-char=\"s-shop\"></span>";
  // open now from the shop's own hours (shopcard.js through cards-app.js); false until that module is in
  function shopOpen(s) { var C = window.MatchaCards; try { return !!(C && C.openNow && C.openNow(s)); } catch (e) { return false; } }
  function bobPhase(inner, key) { var b = inner.querySelector(".pn-bob"); if (b && window.MatchaPins) b.style.setProperty("--ph", window.MatchaPins.phase(key) + "s"); }
  // a picture that fails steps aside for the drawn art of its kind
  function artFor(it) {
    if (!it) return "";
    if (it.kind === "s") return SHOP_ART;
    var D = window.Drawn;
    return D ? D.card(it.kind === "e" ? it.data : { brand: it.data.brand || "", id: "b-" + it.data.id, kind: it.data.kind }, { mode: "thumb" }) : "";
  }
  map.getContainer().addEventListener("error", function (ev) {
    var im = ev.target;
    if (!im || im.tagName !== "IMG" || !im.closest(".pn")) return;
    var full = im.getAttribute("data-full");
    if (full) { im.removeAttribute("data-full"); im.src = full; return; }
    var ph = im.closest(".pn-ph"), face = im.closest("[data-fkey]"), mk = im.closest(".maplibregl-marker");
    var it = items[(face && face.getAttribute("data-fkey")) || (mk && mk.getAttribute("data-key")) || ""];
    if (ph) { ph.innerHTML = artFor(it); fillChars(ph); }
  }, true);
  // a group's faces: members with a picture first, then the rest
  function faceOf(k) {
    var it = items[k];
    if (!it) return null;
    var photo = it.kind === "s" ? it.data.image_url : it.kind === "e" ? imgSrc(it.data) : brandPicUrl(it);
    return { key: k, kind: it.kind, photo: photo, drawn: artFor(it) };
  }
  function facesOf(keys, n) {
    var all = keys.map(faceOf).filter(Boolean), withPic = all.filter(function (f) { return window.MatchaPins.src(f.photo); });
    return withPic.concat(all.filter(function (f) { return withPic.indexOf(f) < 0; })).slice(0, n);
  }
  // The brand's picture (brands-map.json) inside its mochi, round and cropped to fill; the mochi face stays when there is none
  // or the image fails. brands-map.json lands after the first pins, so brandsLanded() fills the ones already on the map.
  // the brand's own copy on this site (picture_local, site/brand/<handle>/avatar.jpg) first, then the Instagram picture
  function brandPicUrl(it) {
    var b = it && it.data && brandsBy[String(it.data.instagram || "").replace(/^@/, "").toLowerCase()], P = window.MatchaPins;
    return b ? (P && P.src(b.picture_local)) || safeUrl(b.picture) : "";
  }
  // a brand pin: the picture in the sage mochi frame, else the drawn card art with the brand's initial
  function brandPinHTML(it, group) { // group: a city's brand cluster wears its lead's face but no data-id (pins.js: a stack is never one place)
    var P = window.MatchaPins;
    if (!P) return "<span class=\"mochi\"></span>";
    return P.brandPin({ photo: brandPicUrl(it), drawn: artFor(it), id: group ? "" : pinId(it) });
  }
  function brandPic(mochi, it) {
    var u = brandPicUrl(it);
    if (!u || !mochi || mochi.querySelector("img")) return;
    var img = document.createElement("img");
    img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer";
    img.addEventListener("error", function () { img.remove(); mochi.classList.remove("has-pic"); });
    // another site's picture waits for site/pics.js (on screen, after a touch); a path on this site loads now
    if (/^https:\/\//i.test(u)) { img.setAttribute("data-pic", u); img.setAttribute("fetchpriority", "low"); } else img.src = u;
    mochi.appendChild(img);
    mochi.classList.add("has-pic");
  }
  function brandsLanded() {
    // brand pins and groups are drawn again: a group shows its most followed brand with a picture
    Object.keys(live).forEach(function (id) { var r = live[id]; if (r.src === "br" || r.src === "bc" || r.src === "sh" || r.dg) { r.marker.remove(); delete live[id]; } });
    setSources();
    scheduleSync();
    var C = window.MatchaCards;
    if (C && C.ready && C.ready.then) C.ready.then(function () { renderList(false); }); else renderList(false);
  }
  // The events behind an approximate cluster, and the one city they share (empty when it spans cities).
  var apLeaves = {};
  function apInfo(cid) {
    if (apLeaves[cid]) return Promise.resolve(apLeaves[cid]);
    return Promise.resolve(map.getSource("ap").getClusterLeaves(cid, 400, 0)).then(function (leaves) {
      var keys = (leaves || []).map(function (l) { return l.properties.key; }), cities = {};
      keys.forEach(function (k) { var e = items[k] && items[k].data; if (e) cities[e.city + "|" + e.state] = e; });
      var ck = Object.keys(cities);
      return (apLeaves[cid] = { keys: keys, city: ck.length === 1 ? ck[0] : "", ev: ck.length === 1 ? cities[ck[0]] : null });
    });
  }
  map.on("sourcedata", function (e) { if (e.sourceId === "ap" && e.isSourceLoaded && e.sourceDataType !== "metadata") apLeaves = {}; });
  function countOf(p) { return p.ct || p.bc || p.dg || p.nt ? p.n : p.point_count; }
  function makeCluster(src, id, f) {
    var p = f.properties, n = countOf(p);
    var el = document.createElement("button");
    el.type = "button";
    el.className = "mk mk-cl " + (src === "ev" ? "cl-ev" : src === "ct" ? "cl-ev cl-ct" : src === "ap" ? "cl-ap" : src === "sh" ? "cl-sh" : src === "bc" ? "cl-br cl-bc" : "cl-br") +
      (p.dg ? (p.fan ? " cl-fan" : " cl-cell") : "");
    var inner = document.createElement("span");
    inner.className = "mk-in";
    if (src === "ap") { inner.appendChild(ringEl()); inner.appendChild(drawChar("m-base")); }
    else if (src === "br" || src === "bc") { // a city's brands: the pin of its most followed brand with a picture, and the count
      var first = items[p.dg ? (densG[p.key] || {}).lead : p.lead];
      inner.innerHTML = first ? brandPinHTML(first, true) : "";
      if (first) el.setAttribute("data-key", first.key);
    }
    else inner.appendChild(drawChar(src === "sh" ? "s-shop" : "c-dango"));
    var num = document.createElement("span");
    num.className = "cl-n";
    inner.appendChild(num);
    var dgg = p.dg && densG[p.key], PN = window.MatchaPins;
    if (p.nt && PN) {
      var lead = items[p.lead], ng = ntG[p.key];
      // the pink today dot: a pop-up in this merged pin is on today (the same test as the pop-up pin's)
      var onToday = !!ng && ng.keys.some(function (k) { var it = items[k]; return !!it && it.kind === "e" && !it.past && !it.approx && isToday(it.data); });
      inner.innerHTML = PN.cityPin({ kind: p.kind, photo: lead ? photoOf(lead) : "", drawn: lead ? natArt(lead) : "", n: p.n, min: p.sm ? 1 : undefined, today: onToday });
      fillChars(inner);
      num = inner.querySelector(".pn-cn") || document.createElement("span");
      el.className = "mk mk-cl cl-nt k-" + p.kind + (p.sm ? " cl-sm" : "");
      if (lead) el.setAttribute("data-key", lead.key);
    }
    if (dgg && PN) {
      // every group is a stack that spreads (the uncluster rule): no neighbourhood pills
      var faces = facesOf(dgg.keys, 2);
      inner.innerHTML = PN.stackPin(faces, dgg.keys.length, { shop: dgg.keys.some(function (k) { return !!atShopOf(items[k]); }) });
      inner.querySelectorAll(".pn-av, .pn-st").forEach(function (fe, i) { if (faces[i]) fe.setAttribute("data-fkey", faces[i].key); });
      fillChars(inner);
      num = inner.querySelector(".hd-n, .pn-fan");
      el.className = "mk mk-cl cl-dg cl-stack" + (p.fan ? " cl-fan" : " cl-cell") + (dgg.keys.every(function (k) { return k.charAt(0) !== "e"; }) ? " cl-shops" : ""); // no pop-up in it: fades under a date chip (shell.css)
      bobPhase(inner, p.key);
    }
    el.appendChild(inner);
    var rec = { marker: null, el: el, kind: "c", count: 0, num: num, city: src === "ct" || src === "bc" || src === "nt" ? p.city : "", cities: p.cities || 0, dg: p.dg ? p.key : "", nt: !!p.nt };
    if (p.dg && p.fan) {
      el.setAttribute("aria-expanded", "false");
      // with a mouse, a stack spreads on hover too and folds back a moment after the pointer leaves it and its members
      if (fineQ.matches) {
        el.addEventListener("mouseenter", function () { var g = densG[p.key]; fanHold(); if (g && !(fan && fan.rec === rec)) { toggleFan(rec, g); if (fan) fan.hover = true; } });
        el.addEventListener("mouseleave", fanLetGo);
      }
    }
    setCount(rec, n, true);
    el.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var cid = f.properties.cluster_id;
      if (src === "ap") { openApprox(cid, f); return; }
      if (p.dg) { // a stack spreads in place; a neighbourhood zooms in to where its places stand apart
        var g = densG[p.key];
        if (!g) return;
        if (p.fan) { if (fan && fan.rec === rec && fan.hover) fan.hover = false; else toggleFan(rec, g); return; } // a tap keeps a hover-opened stack open
        var b0 = new maplibregl.LngLatBounds();
        g.keys.forEach(function (k) { if (items[k]) b0.extend(lngLat(items[k].ll)); });
        var cam = map.cameraForBounds(b0, { padding: 80, maxZoom: 15 }), zz = Math.max(DENSE_Z + 2.2, Math.min(15, cam && isFinite(cam.zoom) ? cam.zoom : map.getZoom() + 2));
        var cc = cam && cam.center ? cam.center : f.geometry.coordinates;
        if (calm()) map.jumpTo({ center: cc, zoom: zz }); else map.easeTo({ center: cc, zoom: zz, duration: 600 });
        return;
      }
      if (src === "nt" && p.sm) { // v2: one place opens its card; a merged pair or more zooms in to where they stand apart
        if (p.n <= 1) { cardOpener = null; pinOpener = el; showCard(p.lead, ev.detail === 0); return; }
        var cs = f.geometry.coordinates, zs = Math.min(map.getZoom() + 2.5, 15);
        if (calm()) map.jumpTo({ center: cs, zoom: zs }); else map.easeTo({ center: cs, zoom: zs, duration: 600 });
        return;
      }
      if (src === "nt") { // a city pin: in to just past the zoom where its places stand more than SPLIT_PX apart
        var cn = f.geometry.coordinates, z0 = map.getZoom(), ng = ntG[p.key], sp = ng && window.MatchaDensity ? window.MatchaDensity.spread(ng.keys.map(function (k) { return items[k].ll; }), z0) : 0;
        var zn = sp > 0 ? z0 + Math.log2((SPLIT_PX + 4) / sp) : z0 >= LOW_Z ? DENSE_Z + 0.6 : z0 + 2;
        zn = Math.max(z0 + 1, Math.min(zn, z0 >= LOW_Z ? 13 : LOW_Z + 0.2));
        if (calm()) map.jumpTo({ center: cn, zoom: zn }); else map.easeTo({ center: cn, zoom: zn, duration: 600 });
        return;
      }
      if (src === "bc") { // a city's brands: in to where each brand has its own pin
        var cb = f.geometry.coordinates, zb = rec.cities > 1 ? Math.min(DENSE_Z - 0.3, map.getZoom() + 2) : DENSE_Z + 0.6;
        if (calm()) map.jumpTo({ center: cb, zoom: zb }); else map.easeTo({ center: cb, zoom: zb, duration: 600 });
        return;
      }
      if (src === "ct") { // a metro splits two zooms in; one city goes straight to its places
        var c0 = f.geometry.coordinates, z1 = rec.cities > 1 ? Math.min(CITY_HI - 0.3, map.getZoom() + 2) : CITY_HI + 0.3;
        if (calm()) map.jumpTo({ center: c0, zoom: z1 }); else map.easeTo({ center: c0, zoom: z1, duration: 600 });
        return;
      }
      map.getSource(src).getClusterExpansionZoom(cid).then(function (z) {
        var c = f.geometry.coordinates;
        if (calm()) map.jumpTo({ center: c, zoom: z + 0.2 }); else map.easeTo({ center: c, zoom: z + 0.2, duration: 600 });
      }).catch(function () { map.easeTo({ center: f.geometry.coordinates, zoom: map.getZoom() + 2 }); });
    });
    if (src === "ap") apInfo(f.properties.cluster_id).then(function (a) { if (a.ev) { rec.city = a.ev.city; setCount(rec, rec.count, true); } }).catch(function () { /* the label keeps the general wording */ });
    var dgk = p.dg && densG[p.key] ? KIND_SHIFT[densG[p.key].kind] : null; // a group sits where its first member's marker would
    rec.marker = new maplibregl.Marker({ element: el, anchor: "center", offset: dgk || (src === "br" ? [NUDGE, NUDGE] : [0, 0]) }).setLngLat(f.geometry.coordinates);
    if (src === "ev" || src === "ct") el.style.zIndex = "3";
    if (src === "sh" || src === "ap") el.style.zIndex = "1";
    if (p.cluster && src !== "ap") { // approximate clusters, city pins and density groups already sit on a place; the snap is for MapLibre's clusters
      rec.snap = function () { snapCluster(src, rec, f.properties.cluster_id); };
      rec.snap();
    }
    entrance(rec, "pop");
    return rec;
  }
  // MapLibre places a cluster at the mean of its points, which zoomed out is often open water or empty country between
  // cities (Florida's cluster in the Gulf, the Southeast's in rural Alabama). Move it onto the place inside it that holds
  // the most points: leaves are grouped on a 0.05 degree grid (about 5 km, one town), the biggest group wins, and the
  // marker goes to that group's own centre. Leaves are read once per cluster id; the ids change with the zoom anyway.
  var snapCache = {};
  function snapCluster(src, rec, cid) {
    var source = map.getSource(src), k = src + cid;
    if (!source || !source.getClusterLeaves) return;
    var done = function (ll) { if (rec.marker && live[src + "c" + cid] === rec) rec.marker.setLngLat(ll); };
    if (snapCache[k]) return done(snapCache[k]);
    Promise.resolve(source.getClusterLeaves(cid, 400, 0)).then(function (leaves) {
      var cells = {}, best = null;
      (leaves || []).forEach(function (l) {
        var c = l.geometry.coordinates, key = Math.round(c[0] / 0.05) + "," + Math.round(c[1] / 0.05);
        var cell = cells[key] || (cells[key] = { n: 0, x: 0, y: 0 });
        cell.n++; cell.x += c[0]; cell.y += c[1];
        if (!best || cell.n > best.n) best = cell;
      });
      if (!best) return;
      snapCache[k] = [best.x / best.n, best.y / best.n];
      done(snapCache[k]);
    }).catch(function () { /* keep MapLibre's position */ });
  }
  map.on("sourcedata", function (e) { if (e.isSourceLoaded && e.sourceDataType !== "metadata") snapCache = {}; });
  function setCount(rec, n, first) {
    rec.count = n;
    if (!first && rec.snap) rec.snap();
    rec.num.textContent = n;
    var ap = rec.el.classList.contains("cl-ap"), ct = rec.el.classList.contains("cl-ct"), bc = rec.el.classList.contains("cl-bc"), fn = rec.el.classList.contains("cl-fan"), nt = rec.nt;
    rec.label = nt ? window.MatchaCityPins.placesLabel(n, rec.city, rec.cities)
      : bc ? n + (n === 1 ? " brand in " : " brands in ") + rec.city + (rec.cities > 1 ? " and " + (rec.cities - 1) + (rec.cities === 2 ? " more place" : " more places") : "") + ", zoom in"
      : fn ? n + " places on one spot, tap to spread them"
      : rec.dg ? n + " places here, zoom in"
      : ap ? n + " pop-ups, somewhere in " + (rec.city || "this area") + ", place not posted yet"
      : ct ? n + (n === 1 ? " pop-up in " : " pop-ups in ") + rec.city + (rec.cities > 1 ? " and " + (rec.cities - 1) + (rec.cities === 2 ? " more place" : " more places") : "") + ", zoom in"
      : n + (rec.el.classList.contains("cl-ev") ? " pop-ups" : rec.el.classList.contains("cl-sh") ? " shops" : " brands") + " here, zoom in";
    if (ap || ct || bc || fn || nt) rec.el.title = rec.label;
    rec.el.setAttribute("aria-label", rec.label);
    rec.el.classList.toggle("cl-m", n > 9);
    rec.el.classList.toggle("cl-l", n > 24);
    if (!first) { animOnce(rec.num, "morph"); animOnce(rec.el.firstChild, "breathe"); }
  }
  // A cluster of city-only events: when they share one city, open the list filtered to that city's approximate events;
  // when it spans several (zoomed far out), zoom in like any cluster.
  function openApprox(cid, f) {
    apInfo(cid).then(function (a) {
      if (a.city && a.keys.length > 1) {
        state.apCity = a.city;
        closeCard(true);
        var c = f.geometry.coordinates, z = Math.max(map.getZoom(), 10.5);
        if (!wide.matches) setView("list");
        else if (calm()) map.jumpTo({ center: c, zoom: z }); else map.easeTo({ center: c, zoom: z, duration: 600 });
        renderList(true);
      } else {
        map.getSource("ap").getClusterExpansionZoom(cid).then(function (z) {
          if (calm()) map.jumpTo({ center: f.geometry.coordinates, zoom: z + 0.2 }); else map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.2, duration: 600 });
        });
      }
    }).catch(function () { map.easeTo({ center: f.geometry.coordinates, zoom: map.getZoom() + 2 }); });
  }
  function setSelected(key) {
    Object.keys(live).forEach(function (id) {
      var r = live[id];
      if (r.kind === "c") return;
      var on = id === key;
      if (on !== r.el.classList.contains("sel")) {
        r.el.classList.toggle("sel", on);
        // The selected Mattie lifts (motion.css) and points up at his card; he goes back to rest when it closes.
        if (r.kind === "e" && !r.el.classList.contains("mk-ap")) {
          var old = r.el.querySelector(".mk-in > .ch");
          if (old) { var next = drawChar(on ? "m-point" : "m-base"); old.parentNode.replaceChild(next, old); if (on) animOnce(next, "point-in"); }
        }
      }
    });
  }

  // ---------- cards ----------
  // Only http(s) links are ever put in an href.
  function safeUrl(u) { return typeof u === "string" && /^https?:\/\//i.test(u) ? u : ""; }
  // The picture: the downloaded copy, then the post's own url, then the url the Instagram API gave (Meta's urls expire, so the
  // error handler below falls back to the drawn card).
  function imgSrc(e) { var im = e.image; return (im && (im.local || safeUrl(im.url))) || safeUrl(e.image_url); }
  function remoteAttr(e) { return e.image && e.image.local && safeUrl(e.image.url) ? " data-remote=\"" + esc(e.image.url) + "\"" : ""; }
  function eventById(id) {
    for (var i = 0; i < state.events.length; i++) if (state.events[i].data.id === id) return state.events[i].data;
    return null;
  }
  function postUrl(e) {
    var p = e.posts || {};
    return safeUrl(p.instagram) || safeUrl(p.tiktok) || safeUrl(p.other) || safeUrl(e.source_url);
  }
  function menuOf(e) { return Array.isArray(e.menu) ? e.menu : []; }
  var FACE_BLOCK = "<span class=\"ph-face\" data-char=\"m-happy\"></span>";
  var SMALL_FACE = "<span class=\"card-face\" data-char=\"m-base\"></span>";
  var THUMB_FACE = "<span class=\"th-char\" data-char=\"m-base\"></span>";
  function photoHTML(e) {
    var src = imgSrc(e);
    if (!src) return window.Drawn ? window.Drawn.block(e, { when: whenText(e), noSave: true }) : "<div class=\"ph ph-empty\">" + FACE_BLOCK + "</div>";
    var credit = e.image && e.image.credit ? "<span class=\"ph-credit\">Photo: " + esc(e.image.credit) + "</span>" : "";
    return "<div class=\"ph\"><img src=\"" + esc(src) + "\" alt=\"" + esc(e.brand) + " pop-up post photo\" data-eid=\"" + esc(e.id) + "\" loading=\"lazy\" decoding=\"async\"" +
      remoteAttr(e) + ">" + credit + "</div>";
  }
  // Broken image: try the remote copy once, then the drawn card (or the foam block with Mattie when there is nothing to draw from).
  function imgFallback(root) {
    root.addEventListener("error", function (ev) {
      var img = ev.target;
      if (!img || img.tagName !== "IMG") return;
      var remote = img.getAttribute("data-remote");
      if (remote) { img.removeAttribute("data-remote"); img.src = remote; return; }
      var small = img.closest(".bpic, .rc, .yphoto");
      if (small) {
        if (small.classList.contains("bpic")) { small.innerHTML = SMALL_FACE; fillChars(small); }
        else if (small.classList.contains("yphoto")) small.remove();
        else if (window.Drawn) { var nm = img.getAttribute("data-bn") || "Matcha"; small.className = "rc rc-drawn"; small.innerHTML = window.Drawn.card({ id: "rc-" + nm, brand: nm }, { mode: "thumb" }); }
        else { small.className = "rc rc-face"; small.innerHTML = THUMB_FACE; fillChars(small); }
        return;
      }
      var box = img.closest(".ph, .th");
      if (!box) return;
      var ev = eventById(img.getAttribute("data-eid"));
      if (box.classList.contains("th")) {
        if (ev && window.Drawn) { box.className = "th th-drawn"; box.innerHTML = window.Drawn.card(ev, { mode: "thumb" }); }
        else { box.className = "th th-face"; box.innerHTML = THUMB_FACE; }
      } else if (ev && window.Drawn) { box.outerHTML = window.Drawn.block(ev, { when: whenText(ev), noSave: true }); return; }
      else { box.className = "ph ph-empty"; box.innerHTML = FACE_BLOCK; }
      fillChars(box);
      if (window.MatchaCards && window.MatchaCards.wire) window.MatchaCards.wire(box);
    }, true);
  }
  function linksHTML(links) {
    return "<div class=\"links\">" + links.map(function (l) {
      return "<a href=\"" + esc(l[1]) + "\" target=\"_blank\" rel=\"noopener\">" + l[0] + "</a>";
    }).join("") + "</div>";
  }
  function menuHTML(e) {
    var m = menuOf(e), price = e.price ? "<span class=\"price\">" + esc(e.price) + "</span>" : "";
    if (!m.length && !price) return "";
    var pills = m.slice(0, 6).map(function (x) { return "<span class=\"pill\">" + esc(x) + "</span>"; }).join("");
    if (m.length > 6) pills += "<span class=\"pill more\">+" + (m.length - 6) + " more</span>";
    return "<div class=\"menu\">" + (m.length ? "<span class=\"menu-label\">Menu</span>" : "") + pills + price + "</div>";
  }
  // ---------- fuller card: brand facts (data/brands.json, from the Instagram Graph read) and Yelp places (data/places.json) ----------
  var brandsBy = {}, placesBy = {}, sourceIg = {};
  function squeeze(s) { return String(s == null ? "" : s).toLowerCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ").trim(); }
  // The same key ingest/lib/enrich/yelp.js writes: "venue|city|state", or the rounded position for a shop with no city.
  function placeKey(name, city, state, lat, lng) {
    if (!(city && state) && lat != null && lng != null && isFinite(lat) && isFinite(lng)) return squeeze(name) + "|" + (+lat).toFixed(2) + "," + (+lng).toFixed(2) + "|";
    return [name, city, state].map(squeeze).join("|");
  }
  function igHandle(e) {
    var h = e.handle || "";
    if (!h) { var m = /instagram\.com\/([A-Za-z0-9._]+)/.exec((e.links && e.links.instagram) || ""); if (m) h = m[1]; }
    if (!h && e.source_id) h = sourceIg[e.source_id] || "";
    return String(h).replace(/^@/, "").toLowerCase();
  }
  function followersText(n) {
    if (typeof n !== "number" || !isFinite(n) || n < 0) return "";
    if (n >= 1000000) return (Math.round(n / 100000) / 10) + "M followers";
    if (n >= 1000) return (Math.round(n / 100) / 10) + "k followers";
    return n + (n === 1 ? " follower" : " followers");
  }
  function domainOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function igUrl(h) { return "https://www.instagram.com/" + encodeURIComponent(h) + "/"; }
  function factsHTML(b) {
    if (!b) return "";
    var h = String(b.handle), web = safeUrl(b.website), dom = web ? domainOf(web) : "";
    var pic = safeUrl(b.picture) ? "<img src=\"" + esc(b.picture) + "\" alt=\"\" loading=\"lazy\" decoding=\"async\" referrerpolicy=\"no-referrer\">" : SMALL_FACE;
    var meta = ["<a href=\"" + esc(igUrl(h)) + "\" target=\"_blank\" rel=\"noopener\">@" + esc(h) + "</a>"];
    var fol = followersText(b.followers);
    if (fol) meta.push(esc(fol));
    if (dom) meta.push("<a href=\"" + esc(web) + "\" target=\"_blank\" rel=\"noopener\">" + esc(dom) + "</a>");
    var out = "<div class=\"brow\"><span class=\"bpic\">" + pic + "</span><div class=\"btxt\"><span class=\"bname\">" + esc(b.name || h) + "</span><span class=\"bmeta\">" + meta.join(" · ") + "</span></div></div>";
    if (b.bio) out += "<p class=\"bio muted\">" + esc(b.bio) + "</p>";
    var rec = (b.recent || []).filter(function (r) { return safeUrl(r.permalink) && safeUrl(r.image_url); }).slice(0, 3);
    if (rec.length) {
      out += "<div class=\"recent\"><p class=\"rlabel\">Latest from @" + esc(h) + "</p><div class=\"rgrid\">" + rec.map(function (r) {
        var cap = r.caption ? r.caption : "Recent post";
        return "<a class=\"rc\" href=\"" + esc(r.permalink) + "\" target=\"_blank\" rel=\"noopener\" aria-label=\"" + esc("Post by @" + h + ": " + cap) + "\"><img src=\"" + esc(r.image_url) + "\" alt=\"\" loading=\"lazy\" decoding=\"async\" referrerpolicy=\"no-referrer\" data-bn=\"" + esc(b.name || h) + "\"></a>";
      }).join("") + "</div></div>";
    }
    return out;
  }
  function mapsUrl(what, city, state) {
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([what, city, state].filter(Boolean).join(", "));
  }
  function clock12(hhmm) {
    var h = +String(hhmm).slice(0, 2) % 24, m = String(hhmm).slice(2, 4), ap = h >= 12 ? "pm" : "am", h12 = h % 12 || 12;
    return h12 + (m && m !== "00" ? ":" + m : "") + " " + ap;
  }
  // Today's hours at the venue, from Yelp's open array (day 0 is Monday), in the venue's time zone.
  function hoursToday(p) {
    if (!p.hours || !p.hours.length || !p.tz) return "";
    var o = {};
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: p.tz, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date()).forEach(function (x) { o[x.type] = x.value; });
    } catch (err) { return ""; }
    var dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(o.weekday), mins = (+o.hour % 24) * 60 + (+o.minute);
    if (dow < 0) return "";
    var toM = function (t) { return +String(t).slice(0, 2) * 60 + (+String(t).slice(2, 4)); };
    var open = false, until = "", today = [];
    p.hours.forEach(function (h) {
      var st = toM(h.start), en = toM(h.end), over = h.is_overnight || en <= st;
      if (h.day === dow) { today.push(h); if (mins >= st && (over || mins < en)) { open = true; until = h.end; } }
      else if (over && h.day === (dow + 6) % 7 && mins < en) { open = true; until = h.end; }
    });
    if (open) return "Open now, until " + clock12(until);
    if (!today.length) return "Closed today";
    return "Closed now, today " + today.map(function (h) { return clock12(h.start) + " to " + clock12(h.end); }).join(", ");
  }
  function yelpHTML(p) {
    if (!p || !safeUrl(p.url)) return "";
    var line = [], r = typeof p.rating === "number" ? p.rating : null;
    var stars = r === null ? "" : "<span class=\"stars s" + Math.max(0, Math.min(10, Math.round(r * 2))) + "\" role=\"img\" aria-label=\"" + r + " out of 5 stars\"><span class=\"stars-on\" aria-hidden=\"true\">★★★★★</span></span> <b>" + r + "</b>";
    if (stars && typeof p.review_count === "number") stars += " <span class=\"muted\">(" + p.review_count + (p.review_count === 1 ? " review" : " reviews") + ")</span>";
    if (stars) line.push(stars);
    if (p.price && /^\$+$/.test(p.price)) line.push("<span class=\"yprice\">" + esc(p.price) + "</span>");
    var hrs = hoursToday(p), phone = /^\+?[0-9]{7,15}$/.test(p.phone || "") ? p.phone : "";
    var photo = safeUrl(p.image_url) ? "<span class=\"yphoto\"><img src=\"" + esc(p.image_url) + "\" alt=\"\" loading=\"lazy\" decoding=\"async\"></span>" : "";
    return "<div class=\"yelp\">" + photo + "<div class=\"ytxt\">" +
      (line.length ? "<p class=\"yline\">" + line.join(" · ") + "</p>" : "") +
      (hrs ? "<p class=\"yhours\">" + esc(hrs) + "</p>" : "") +
      (phone ? "<p class=\"yphone\"><a href=\"tel:" + esc(phone) + "\">" + esc(phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3")) + "</a></p>" : "") +
      "<p class=\"ycredit muted\">Details from <a class=\"ywm\" href=\"" + esc(p.url) + "\" target=\"_blank\" rel=\"noopener\">Yelp</a></p></div></div>";
  }
  function getData(u) { return window.mmJSON ? window.mmJSON(u) : fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  // The map loads data/brands-map.json (tools/slim-brands.js): every brand's handle and name, and for a brand pin what the pin
  // and its list row show (picture, followers, kind, the short bio). A card that shows brand facts (bio, website, latest posts)
  // waits for the brand's full record, one of BRAND_SHARDS files (data/brands/<n>.json), merged into the same record object, so
  // cards.js (cards-app.js reads the same file through mmJSON) sees it too. data/brands.json stays whole for everything else.
  var brandsP = null, BRAND_SHARDS = 32, brandShardP = {}, brandShardDone = {};
  function brandShard(h) { var x = 0x811c9dc5; for (var i = 0; i < h.length; i++) { x ^= h.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x % BRAND_SHARDS; }
  // null when the card can draw now (no handle, or its file is merged); else a promise that resolves once it is (or could not be fetched)
  function brandWait(h) {
    h = String(h || "").replace(/^@/, "").toLowerCase();
    if (!h || !brandsP) return null;
    var n = brandShard(h);
    if (brandShardDone[n]) return null;
    if (!brandShardP[n]) {
      brandShardP[n] = Promise.all([brandsP, getData("data/brands/" + n + ".json").catch(function () { return { brands: {} }; })]).then(function (r) {
        var full = (r[1] && r[1].brands) || {};
        Object.keys(full).forEach(function (k) { var b = brandsBy[k]; if (b && full[k]) Object.assign(b, full[k]); });
        brandShardDone[n] = 1;
      });
    }
    return brandShardP[n];
  }
  function cardHandle(it) { return it.kind === "e" ? igHandle(it.data) : it.data.instagram; }
  function loadExtras() {
    brandsP = getData("data/brands-map.json").then(function (d) { (d.brands || []).forEach(function (b) { if (b && b.handle) brandsBy[String(b.handle).toLowerCase()] = b; }); brandsLanded(); }).catch(function () { /* optional layer */ });
    getData("data/places.json").then(function (d) { (d.places || []).forEach(function (p) { if (p && p.key) placesBy[p.key] = p; }); }).catch(function () { /* optional layer */ });
  }
  // The card's actions: one primary, Share, then a single quiet row of text links (rung 35).
  function actsHTML(primary, share) {
    var out = "";
    if (primary) out += "<a class=\"act pri\" href=\"" + esc(primary[1]) + "\" target=\"_blank\" rel=\"noopener\">" + primary[0] + "</a>";
    if (share) out += "<button type=\"button\" class=\"act share\" data-share=\"" + esc(share[0]) + "\" data-title=\"" + esc(share[1]) + "\">" +
      "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 15V4M7.5 8.5 12 4l4.5 4.5M6 12.5V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-6.5\"/></svg>Share</button>";
    return out ? "<div class=\"acts\">" + out + "</div>" : "";
  }
  function quietHTML(links, extra) {
    var parts = links.map(function (l) { return "<a href=\"" + esc(l[1]) + "\" target=\"_blank\" rel=\"noopener\">" + l[0] + "</a>"; });
    if (extra) parts.push(extra);
    return parts.length ? "<p class=\"qlinks\">" + parts.join("<span aria-hidden=\"true\"> · </span>") + "</p>" : "";
  }
  // The shareable address of a card: the deep links the SEO rung reads (?event=, ?brand=).
  function shareUrl(q) { return location.origin + location.pathname.replace(/index\.html$/, "") + "?" + q; }
  // Pages that sell or book a class's seats (its finder listing), for the card's "Tickets" line.
  var TICKET_HOST = /(^|\.)(eventbrite\.[a-z.]+|lu\.ma|luma\.com|ma\.to|ticketmaster\.com|tixr\.com|dice\.fm|posh\.vip|partiful\.com|allevents\.in|meetup\.com)$/i;
  function hostOfUrl(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (x) { return ""; } }
  function eventCard(e) {
    var approx = isApprox(e), cityOnly = approx && !e.address;
    var place = cityOnly ? "<span class=\"apl\">Place not posted yet</span> · " + esc(cityLine(e)) : esc([e.venue, e.address, cityLine(e)].filter(Boolean).join(" · "));
    var tag = e.confidence === "unsure" ? "<span class=\"tag\">Date unconfirmed</span>" : "";
    var post = postUrl(e), L = e.links || {}, where = e.venue || e.address, quiet = [], primary = null;
    if (!approx) primary = ["Directions", "https://www.google.com/maps/dir/?api=1&destination=" + e.lat + "," + e.lng];
    else if (where) primary = ["Find it on Google Maps", mapsUrl(where, e.city, e.state)];
    if (where && !approx) quiet.push(["Google Maps", mapsUrl(where, e.city, e.state)]);
    if (post) quiet.push(["Post", post]);
    if (safeUrl(L.instagram)) quiet.push(["Instagram", L.instagram]);
    if (safeUrl(L.tiktok)) quiet.push(["TikTok", L.tiktok]);
    // A class: the finder page that sells its seats is a "Tickets" line under the time, not a quiet "Event page" link.
    var tix = e.kind === "class" && safeUrl(e.source_url) && e.source_url !== post && TICKET_HOST.test(hostOfUrl(e.source_url)) ? e.source_url : "";
    if (safeUrl(e.source_url) && e.source_url !== post && !tix) quiet.push(["Event page", e.source_url]);
    var save = !imgSrc(e) && window.Drawn ? "<button type=\"button\" class=\"qbtn\" data-dc-save=\"" + esc(String(e.brand || "card").toLowerCase().replace(/[^a-z0-9]+/g, "-")) + "\">Save card</button>" : "";
    // The title is the name alone; kind and confidence share one quiet line under it.
    var kline = kindWord(e) + tag;
    return "<div class=\"card ecard\">" + photoHTML(e) + "<h3>" + SMALL_FACE + "<span>" + esc(e.brand) + "</span></h3>" + (kline ? "<p class=\"kline\">" + kline + "</p>" : "") +
      "<p class=\"when\">" + esc(whenText(e)) + (e.status === "past" ? " <span class=\"muted\">(past)</span>" : "") + "</p>" +
      (tix ? "<p class=\"tix\"><a href=\"" + esc(tix) + "\" target=\"_blank\" rel=\"noopener\">Tickets</a> <span class=\"muted\">on " + esc(hostOfUrl(tix)) + "</span></p>" : "") +
      "<p class=\"muted place\">" + place + "</p>" + actsHTML(primary, [shareUrl("event=" + encodeURIComponent(e.id)), e.brand + ", " + whenText(e)]) + menuHTML(e) +
      (e.description ? "<p class=\"desc muted\">" + esc(e.description) + "</p>" : "") +
      factsHTML(brandsBy[igHandle(e)]) + quietHTML(quiet, save) + (e.venue ? yelpHTML(placesBy[placeKey(e.venue, e.city, e.state)]) : "") + "</div>";
  }
  // Brand and shop cards carry no drawn art: the brand row already has the picture, and the art only repeated the name.
  function brandCard(b) {
    var quiet = [], ig = b.instagram ? "https://www.instagram.com/" + encodeURIComponent(b.instagram) + "/" : "";
    var primary = ig ? ["Instagram", ig] : safeUrl(b.website) ? ["Website", b.website] : null;
    if (safeUrl(b.website) && primary && primary[0] !== "Website") quiet.push(["Website", b.website]);
    if (b.tiktok) quiet.push(["TikTok", "https://www.tiktok.com/@" + encodeURIComponent(b.tiktok)]);
    if (safeUrl(b.schedule_url) && b.schedule_url !== b.website) quiet.push(["Schedule", b.schedule_url]);
    return "<div class=\"card bcard\"><h3><span class=\"card-mochi\" aria-hidden=\"true\"></span><span>" + esc(b.brand) + "</span></h3><p class=\"kline\">" + (kindWord(b) || "<span class=\"kindword\">Brand</span>") + "</p>" +
      "<p class=\"muted place\">" + esc(b.home_city + ", " + b.home_state) + "</p>" +
      actsHTML(primary, [shareUrl("brand=" + encodeURIComponent(String(b.instagram || b.id).replace(/^@/, "").toLowerCase())), b.brand + " on Matcha Map"]) +
      factsHTML(brandsBy[String(b.instagram || "").toLowerCase()]) + quietHTML(quiet) + "</div>";
  }
  // Hours: OpenStreetMap's opening_hours, read into today's line for the common forms ("Mo-Th 10:00-19:00; Fr 10:00-20:00",
  // "Sa,Su off", "24/7"); anything it cannot read is shown as written. The full string stays in the tooltip.
  var OSM_DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  function osmClock(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) return null;
    var h = +m[1] % 24, ap = h < 12 ? "am" : "pm", h12 = h % 12 || 12;
    return h12 + (m[2] !== "00" ? ":" + m[2] : "") + ap;
  }
  function osmToday(h, now) {
    // "Mo-Fr 07:00-18:00, Sa-Su 08:00-18:00": a comma after a time starts a new rule; "Sa, Su": a comma between days is a list.
    var s = String(h || "").trim().replace(/(\d)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/g, "$1;").replace(/(Mo|Tu|We|Th|Fr|Sa|Su)\s*,\s*/g, "$1,");
    if (/^24\/7$/.test(s)) return "Open 24 hours";
    var today = (now || new Date()).getDay(), found = null;
    var rules = s.split(";");
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r].trim();
      if (!rule || /^(PH|SH|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(rule)) continue; // holidays and dated exceptions
      var m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)?\s*(.*)$/.exec(rule);
      if (!m || (!m[1] && !/^\d/.test(m[2]))) return null; // PH, months, weeks: not read here
      var on = !m[1];
      if (m[1]) m[1].split(",").forEach(function (span) {
        var ab = span.split("-"), a = OSM_DAYS.indexOf(ab[0]), b = ab[1] ? OSM_DAYS.indexOf(ab[1]) : a;
        for (var d = a, n = 0; n < 7; d = (d + 1) % 7, n++) { if (d === today) on = true; if (d === b) break; }
      });
      if (!on) continue;
      var t = m[2].trim();
      if (/^(off|closed)$/i.test(t)) { found = "Closed today"; continue; }
      var spans = t.split(",").map(function (x) {
        var ab = x.trim().split("-"), a = osmClock(ab[0]), b = ab[1] && osmClock(ab[1]);
        return a && b ? a + " to " + b : null;
      });
      if (spans.some(function (x) { return !x; })) return null;
      found = "Open today " + spans.join(", ");
    }
    return found || "Closed today";
  }
  function hoursHTML(h) {
    if (!h) return "";
    var s = String(h).replace(/\s+/g, " ").trim(), read = osmToday(s);
    var text = read || (s.length > 64 ? s.slice(0, 63).replace(/[\s;,]+$/, "") + "…" : s);
    return "<p class=\"hours\" title=\"" + esc(s) + "\">" + esc(text) + "</p>";
  }
  // A shop row's one muted line after "Shop ·": street and city when they fit at 390 px (about 30 characters beside "Shop", 18 beside "Matcha on the menu"), else the city
  // alone; the card has the full address (design wave 2, finding 13). The row stays one line either way.
  function shopLine(s, max) {
    var full = [s.address, s.city].filter(Boolean).join(", ");
    return full.length <= (max || 30) ? full || shopAddress(s) : s.city || full;
  }
  function shopAddress(s) {
    var tail = [s.city, [s.state, s.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    return [s.address, tail].filter(Boolean).join(", ");
  }
  function shopCard(s) {
    var quiet = [["Google Maps", mapsUrl(s.address ? s.name + ", " + s.address : s.name, s.city, s.state)]];
    if (safeUrl(s.website)) quiet.push(["Website", s.website]);
    if (s.instagram) quiet.push(["Instagram", "https://www.instagram.com/" + encodeURIComponent(s.instagram) + "/"]);
    var credit = s.source === "osm" && safeUrl(s.osm_url) ? "<p class=\"credit-line\">Data: <a href=\"" + esc(s.osm_url) + "\" target=\"_blank\" rel=\"noopener\">OpenStreetMap</a></p>" : "";
    return "<div class=\"card scard\"><h3><span class=\"card-shop\" data-char=\"s-shop\"></span><span>" + esc(s.name) + "</span></h3><p class=\"kline\"><span class=\"kindword\">" + (s.tier === "serves" ? "Matcha on the menu" : "Matcha shop") + "</span></p>" +
      "<p class=\"muted place\">" + esc(shopAddress(s)) + "</p>" + hoursHTML(s.opening_hours) +
      actsHTML(["Directions", "https://www.google.com/maps/dir/?api=1&destination=" + s.lat + "," + s.lng], null) +
      factsHTML(brandsBy[String(s.instagram || "").toLowerCase()]) + quietHTML(quiet) + yelpHTML(placesBy[placeKey(s.name, s.city, s.state, s.lat, s.lng)]) + credit + "</div>";
  }
  // Share: the phone's share sheet where there is one, else the link is copied (or shown, selected, when the clipboard is closed).
  document.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest("[data-share]");
    if (!b) return;
    var url = b.getAttribute("data-share"), title = b.getAttribute("data-title") || "Matcha Map";
    var done = function () { say("Link copied"); b.classList.add("done"); b.lastChild.textContent = "Copied"; setTimeout(function () { b.classList.remove("done"); b.lastChild.textContent = "Share"; }, 1800); };
    var show = function () {
      var box = b.parentNode.parentNode.querySelector(".share-url");
      if (!box) { box = document.createElement("input"); box.className = "share-url"; box.readOnly = true; box.setAttribute("aria-label", "Link to this pop-up"); b.parentNode.insertAdjacentElement("afterend", box); }
      box.value = url; box.focus(); box.select();
    };
    var copy = function () { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, show); else show(); };
    // closing the share sheet is a choice, not a failure; anything else (no permission, nothing to share to) copies instead
    if (navigator.share) navigator.share({ title: title, text: title, url: url }).catch(function (err) { if (!err || err.name !== "AbortError") copy(); });
    else copy();
  });
  // One polite live region for short confirmations.
  function say(text) {
    var r = $("mm-live");
    if (!r) { r = document.createElement("p"); r.id = "mm-live"; r.className = "sr"; r.setAttribute("role", "status"); r.setAttribute("aria-live", "polite"); document.body.appendChild(r); }
    r.textContent = ""; setTimeout(function () { r.textContent = text; }, 30);
  }
  // renderCard: the single card entry point (N7). cards.js (N6), when it is loaded, draws the rich card; the built-in
  // card below is the fallback, so the site works without it.
  function renderCard(item, ctx) {
    var C = window.MatchaCards;
    if (C && typeof C.render === "function") {
      try { var h = C.render(item, ctx || {}); if (h) return h; } catch (e) { /* fall back to the built-in card */ }
    }
    return cardHTML(item);
  }
  function cardHTML(item) { return item.kind === "e" ? eventCard(item.data) : item.kind === "s" ? shopCard(item.data) : brandCard(item.data); }

  // Back gestures (N7): an open card, or the phone's full list, is one history step, so Back (and Escape) closes it.
  function pushStep(kind) {
    try {
      if (history.state && history.state.mm) history.replaceState({ mm: kind }, "");
      else history.pushState({ mm: kind }, "");
    } catch (e) { /* ignore */ }
  }
  function dropStep(kind, user) {
    try {
      if (!history.state || history.state.mm !== kind) return;
      if (user) history.back(); else history.replaceState(null, "");
    } catch (e) { /* ignore */ }
  }
  window.addEventListener("popstate", function () {
    var s = history.state && history.state.mm;
    if (s !== "card" && openKey) { var back = cardOpener; closeCard(false, "pop"); refocus(back); }
    if (s !== "list" && state.view === "list" && !wide.matches) setView("map", "pop");
  });

  var popup = null, closeT = null;
  function finishClose() {
    clearTimeout(closeT); closeT = null;
    document.body.classList.remove("card-open");
    $("sheet").hidden = true;
    $("sheet").classList.remove("out");
    if (popup) { popup.remove(); popup = null; }
  }
  // how: "user" (a close button, Escape, a tap on the map) steps history back; "pop" came from Back itself.
  function closeCard(instant, how) {
    if (!openKey && !popup && $("sheet").hidden) return;
    if (how === "user") closeFan();
    if (openKey && how !== "pop") dropStep("card", how === "user");
    announce("cardclose", { key: openKey });
    openKey = null;
    setSelected(null);
    watchPin();
    document.body.classList.remove("card-open");
    var sheetOpen = !$("sheet").hidden;
    if (instant || calm()) { finishClose(); return; }
    if (sheetOpen) $("sheet").classList.add("out");
    if (popup) popup.getElement().classList.add("out");
    clearTimeout(closeT);
    closeT = setTimeout(finishClose, 200);
  }
  function showCard(key, focusIt) {
    var it = items[key];
    if (!it) return;
    if (!fullDone && fullP && it.kind === "e") { fullP.then(function () { showCard(key, focusIt); }); return; }
    if (it.kind === "s" && !it.data._d) { loadShopDetail(it).then(function () { showCard(key, focusIt); }); return; } // a shop's card waits for its details (one small file for its state)
    var bw = brandWait(cardHandle(it)); // and a card with brand facts for its brand's full record (one small file, data/brands/<n>.json)
    if (bw) { bw.then(function () { showCard(key, focusIt); labelSoon(); }); return; } // labels laid out again round the selected pin, as when the card opens at once
    // The desktop card is a MapLibre popup, which needs the real map: a deep link (?event=) that lands while the stand-in
    // is still up threw inside Popup.addTo (live, 2026-11-23). It waits for the real map; the stand-in hands the listener over.
    if (wide.matches && map.isPre) { map.once("load", function () { showCard(key, focusIt); }); return; }
    finishClose();
    openKey = key;
    setSelected(key);
    pushStep("card");
    requestAnimationFrame(watchPin);
    var html = renderCard(it, { phone: !wide.matches, dist: distOf(it), events: state.events, items: items, shopAt: (atShopOf(it) || {}).data || null, popsHere: popsHereOf(it).map(function (e) { return e.data; }) });
    if (wide.matches) {
      var box = document.createElement("div");
      box.innerHTML = "<button type=\"button\" class=\"close pop-close\" aria-label=\"Close details\">&times;</button>" + html + "<span class=\"pop-mattie\" aria-hidden=\"true\" data-char=\"m-point\"></span>";
      fillChars(box);
      if (window.MatchaRsvp) window.MatchaRsvp.hydrate(box);
      if (window.MatchaFeatured) window.MatchaFeatured.paint(box);
      box.querySelector(".pop-close").addEventListener("click", function () { var back = cardOpener; closeCard(false, "user"); refocus(back); });
      // The tip sits 8 px over the selected pin, from its measured height (design wave 3, finding 18): the fixed -96 assumed a
      // tall ticket and left 45 px of empty map over a stack pin. The old constants stay for a pin that is not on the map.
      popPinH = selPinH(it);
      var off0 = it.kind === "e" ? [0, it.approx ? -50 : -96] : it.kind === "s" ? [0, -34] : [NUDGE, NUDGE - 24];
      popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "26rem", focusAfterOpen: false, className: "mm-pop",
        anchor: "bottom", offset: popPinH ? [it.kind === "b" ? NUDGE : 0, -(popPinH + 8)] : off0 })
        .setLngLat(lngLat(it.ll)).setDOMContent(box).addTo(map);
      cardInView(it);
      // a short window scrolls the card inside its box: the fade classes say there is more above or below (cards.css)
      var fade = function () { box.classList.toggle("mm-fade-b", box.scrollHeight - box.clientHeight - box.scrollTop > 2); box.classList.toggle("mm-fade-t", box.scrollTop > 2); };
      box.addEventListener("scroll", fade, { passive: true });
      if (window.ResizeObserver) new ResizeObserver(fade).observe(box);
      fade(); setTimeout(fade, 400);
      if (focusIt) box.querySelector(".pop-close").focus();
      announce("card", { root: box, phone: false, key: key });
    } else {
      var body = $("sheet-body");
      body.innerHTML = html;
      fillChars(body);
      if (window.MatchaCards && window.MatchaCards.wire) window.MatchaCards.wire(body);
      if (window.MatchaRsvp) window.MatchaRsvp.hydrate(body);
      if (window.MatchaFeatured) window.MatchaFeatured.paint(body);
      var sh = $("sheet");
      body.scrollTop = 0;
      sh.hidden = false;
      document.body.classList.add("card-open");
      animOnce(sh, "in");
      if (focusIt) $("sheet-close").focus();
      document.body.classList.add("card-open");
      announce("card", { root: body, phone: true, key: key });
      pinAboveSheet(it);
    }
  }
  // The selected pin's height above its point in px, grown by the selected scale (1.2 from the bottom), with its date pill.
  // A date inside a stack (a series at one venue, a ?event= link to it) measures the stack it is drawn in, which does not
  // grow. 0 when nothing is drawn for it (a pin off the map): the old fixed offsets then. Desktop only.
  var popPinH = 0;
  function selPinH(it) {
    var rec = live[it.key], own = !!(rec && rec.el && rec.el.isConnected), el = own ? rec.el : null;
    if (!el) Object.keys(live).some(function (k) { var r = live[k], g = r.dg && densG[r.dg]; if (g && g.keys && g.keys.indexOf(it.key) >= 0 && r.el.isConnected) { el = r.el; return true; } return false; });
    if (!el && pinOpener && pinOpener.isConnected) el = pinOpener;
    if (!el) return 0;
    try {
      // a stack's own box holds its folded members; what shows is its face and its count
      var p = map.project(lngLat(it.ll)), cr = map.getContainer().getBoundingClientRect(), y = cr.top + p.y, b = el.getBoundingClientRect(), top = own ? b.top : Infinity;
      el.querySelectorAll(own ? ".pn, .pn-pill" : ".mk-in, .hd-n, .pn-fan, .pn-cn").forEach(function (c) { var r = c.getBoundingClientRect(); if (r.height) top = Math.min(top, r.top); });
      if (!isFinite(top)) top = b.top;
      var h = y - top;
      if (!isFinite(h) || h < 6 || h > 140) return 0;
      return Math.round(own ? h + 0.2 * Math.min(h, b.height) : h);
    } catch (e) { return 0; }
  }
  // Desktop (design wave 3, finding 15): a card on a pin near the map's edge was pressed to that edge and covered the city
  // beside it. When the pin is more than 70% across, or the card is within 16 px of any edge of the map, the map eases so the
  // pin sits at 45% across and low enough (62% down, more for a tall card) that the whole card shows. A jump under calm().
  function cardInView(it) {
    if (!popup || !wide.matches) return;
    var pe = popup.getElement(), el = map.getContainer();
    if (!pe) return;
    var pr = pe.getBoundingClientRect(), mr = el.getBoundingClientRect(), W = el.clientWidth, H = el.clientHeight, p = map.project(lngLat(it.ll));
    // the top margin clears what floats over the map's top (the near strip, a toast, the tour pill) where it overlaps the
    // card, where it is now or where the move puts it
    var M = 16, mt = M, sx = p.x - 0.45 * W;
    document.querySelectorAll(".mm-nearstrip, .mm-nearstrip > *, .toasts .toast, .tour-btn").forEach(function (f) {
      var r = f.getBoundingClientRect();
      if (r.height && r.bottom < mr.top + H / 3 && r.right > Math.min(pr.left, pr.left - sx) && r.left < Math.max(pr.right, pr.right - sx)) mt = Math.max(mt, r.bottom - mr.top + 8);
    });
    var near = pr.left < mr.left + M || pr.right > mr.right - M || pr.top < mr.top + mt || pr.bottom > mr.bottom - M;
    if (!(p.x > 0.7 * W || near) || !isFinite(p.x) || !isFinite(p.y)) return;
    var tx = 0.45 * W, ty = Math.min(H - 24, Math.max(0.62 * H, (p.y - (pr.top - mr.top)) + mt + 8));
    var dx = Math.round(p.x - tx), dy = Math.round(p.y - ty);
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    map.panBy([dx, dy], { duration: calm() ? 0 : 360 });
  }
  // The phone sheet's resting top on screen: motion.js sets its peek (--sy) as the card opens, before the slide ends.
  function sheetRestTop(sh) {
    var sy = parseFloat(sh.style.getPropertyValue("--sy")) || 0;
    return sh.parentNode.getBoundingClientRect().bottom - sh.offsetHeight + sy;
  }
  // Phone (design wave 2, finding 8): the tapped pin must not end under the card it opens. If the pin's centre is under the
  // sheet's resting top (or under the chrome), the map eases so the pin sits in the middle of the map left showing. A jump
  // under calm(); nothing when the pin is already in sight (a card opened from the list lands it there).
  function pinAboveSheet(it) {
    if (wide.matches || map.isPre || !it || !it.ll) return;
    var sh = $("sheet");
    if (!sh || sh.hidden || !sh.parentNode) return;
    var sheetTop = sheetRestTop(sh);
    var cr = map.getContainer().getBoundingClientRect(), visTop = cr.top + (mapPad.top || 0);
    var rec = live[it.key], y;
    if (rec && rec.el && rec.el.isConnected) { var b = rec.el.getBoundingClientRect(); y = b.top + b.height / 2; }
    else y = cr.top + map.project(lngLat(it.ll)).y - 20; // the pin stands on its point
    if (!isFinite(y) || sheetTop - visTop < 80) return;
    if (y <= sheetTop - 72 && y >= visTop + 24) return;
    var d = Math.round(y - (visTop + sheetTop) / 2);
    if (d) map.panBy([0, d], { duration: calm() ? 0 : 360 });
  }
  var pinOpener = null;
  function refocus(back) {
    if (!back) { if (pinOpener && document.contains(pinOpener)) pinOpener.focus(); pinOpener = null; return; }
    pinOpener = null;
    setTimeout(function () { flushList(); var r = document.querySelector("#list [data-key=\"" + back + "\"]"); if (r) r.focus(); }, 0);
  }
  imgFallback(document);
  $("sheet-close").addEventListener("click", function () { var back = cardOpener; closeCard(false, "user"); refocus(back); });
  map.on("click", function (e) {
    var t = e.originalEvent && e.originalEvent.target;
    if (t && t.closest && t.closest(".maplibregl-marker, .maplibregl-popup")) return;
    closeFan();
    closeCard(false, "user");
  });
  // Escape closes the open card (the About dialog handles its own Escape) and hands focus back to the row that opened it.
  var cardOpener = null;
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape" || !openKey || $("about").open) return;
    var back = cardOpener;
    closeCard(false, "user");
    refocus(back);
  });

  function moveMap(opts, done, walk) {
    var tc = opts.center ? maplibregl.LngLat.convert(opts.center) : null;
    if (tc && outsideUS(tc.lng, tc.lat)) openWorld();
    // Listen first: jumpTo fires moveend before it returns.
    if (done) map.once("moveend", function () { setTimeout(done, 30); });
    if (calm()) { map.jumpTo(opts); } else {
      // A glide, never longer than two seconds, that slows down as it lands.
      // MapLibre's maxDuration turns a long flight into a jump, so the length is set here from distance and zoom change.
      var c = map.getCenter(), to = maplibregl.LngLat.convert(opts.center || c), d = miles([c.lat, c.lng], [to.lat, to.lng]);
      var dz = Math.abs((opts.zoom == null ? map.getZoom() : opts.zoom) - map.getZoom());
      opts.curve = 1.3; opts.essential = false;
      opts.duration = Math.round(Math.min(2000, 650 + 260 * Math.log2(1 + d / 5) + 90 * dz));
      opts.easing = function (t) { var s = t * t * (3 - 2 * t), o = 1 - Math.pow(1 - t, 3); return 0.45 * s + 0.55 * o; };
      map.flyTo(opts);
      if (walk) mattieWalk(opts.duration); // Near me and a search: a small Mattie walks the bottom edge while the map flies (ux/1206)
      // motion.js draws a short petal trail for a long flight and a puff where it lands (N7).
      if (opts.duration > 900) { announce("fly", { duration: opts.duration }); map.once("moveend", function () { announce("arrive", { center: map.getCenter() }); }); }
    }
  }
  function flyTo(key) {
    var it = items[key];
    if (!it) return;
    if (it.kind === "s") widenShop(it); // a shop on a layer that is off: on for this visit (?shop=, search, Also nearby)
    if (it.kind === "b") widenBrandPins(true); // a brand row or card: its pin comes on for this visit
    brandWait(cardHandle(it)); // the brand's full record starts now, so it is in by the time the move ends and the card opens
    var ae = document.activeElement;
    cardOpener = ae && ae.closest && ae.closest("#list") ? ae.getAttribute("data-key") : null;
    if (state.view === "list") setView("map");
    map.resize();
    var z = Math.max(map.getZoom(), it.kind === "e" ? (it.approx ? 11 : 14) : it.kind === "s" ? 15 : 13.2);
    // On a phone the sheet covers the lower part of the map, so the pin lands in the upper part;
    // on desktop the card opens above the pin, so the pin lands low.
    var h = map.getContainer().clientHeight;
    var off = wide.matches ? [0, Math.round(h * 0.3)] : [0, Math.round((mapPad.bottom - 0.52 * h) / 2)];
    moveMap({ center: lngLat(it.ll), zoom: z, offset: off }, function () { syncMarkers(); showCard(key, !!cardOpener); });
  }

  // cards.js "Also nearby" opens a pop-up in place
  window.MatchaCards = window.MatchaCards || {};
  window.MatchaCards.open = function (key) { if (items[key]) flyTo(key); };

  // ---------- layers ----------
  function buildBrands(sources) {
    var byCity = {};
    sources.forEach(function (s) {
      if (s.instagram) sourceIg[s.id] = s.instagram;
      if (s.active === false) return;
      var k = s.home_city + "|" + s.home_state;
      if (CITIES[k]) (byCity[k] = byCity[k] || []).push(s);
    });
    var out = [];
    Object.keys(byCity).forEach(function (k) {
      var list = byCity[k].sort(function (a, b) { return a.id < b.id ? -1 : 1; }), c = CITIES[k], n = list.length;
      list.forEach(function (s, i) {
        var ll = c;
        if (n > 1) { // deterministic ring around the centroid, ~1.5 mi radius
          var a = (2 * Math.PI * i) / n, r = 0.022;
          ll = [c[0] + r * Math.sin(a), c[1] + (r * Math.cos(a)) / Math.cos(c[0] * Math.PI / 180)];
        }
        var it = { kind: "b", key: "b:" + s.id, ll: ll, data: s, name: s.brand };
        items[it.key] = it;
        out.push(it);
      });
    });
    state.brands = out;
  }

  // Chain cafés (a café with matcha on the menu whose row says chain: true, tools/mark-chains.js): kept off the map on
  // 2026-12-01, drawn again since 2026-12-04 (Steven: "show chains on the map after the initial mascot helper asking the
  // user what they want to see"). They are cafés, so they show with the cafés layer (Everything, the default) and never in
  // Pop-ups and shops or Pop-ups only; More filters' Chains switch (show.ch) hides them. Never paired with a pop-up.
  function buildShops(list) {
    state.shops = [];
    (list || []).filter(function (s) { return isFinite(s.lat) && isFinite(s.lng) && s.name; }).forEach(function (s) {
      var it = { kind: "s", key: "s:" + s.id, ll: [s.lat, s.lng], data: s, name: s.name, serves: s.tier === "serves", chain: s.chain === true && s.tier === "serves" };
      items[it.key] = it;
      state.shops.push(it);
    });
    pairAtShop();
  }
  // A pop-up at a shop's address (rung 8, site/atshop.js): atShop maps a pop-up's id to the shop's key, popsAt a shop's
  // id to its pop-ups' keys. The pop-up pin stands alone there with the shop's cup on it (the shop steps aside while
  // that pop-up is drawn), and each card names the other.
  var atShop = {}, popsAt = {};
  function pairAtShop() {
    var P = window.MatchaAtShop;
    atShop = {}; popsAt = {};
    if (!P || !state.events || !state.shops) return;
    try {
      var r = P.pair(state.events.map(function (it) { return it.data; }), state.shops.filter(function (it) { return !it.chain; }).map(function (it) { return it.data; }));
      Object.keys(r.byEvent).forEach(function (id) { atShop[id] = "s:" + r.byEvent[id]; });
      Object.keys(r.byShop).forEach(function (id) { popsAt[id] = r.byShop[id].map(function (eid) { return "e:" + eid; }); });
    } catch (e) { atShop = {}; popsAt = {}; }
  }
  function atShopOf(it) { return it && it.kind === "e" && atShop[it.data.id] ? items[atShop[it.data.id]] || null : null; }
  function popsHereOf(it) { return it && it.kind === "s" ? (popsAt[it.data.id] || []).map(function (k) { return items[k]; }).filter(function (e) { return e && !e.past && e.data.status !== "past"; }) : []; }
  // the shops under a pop-up at their address step aside while that pop-up is drawn
  function withoutShopsUnder(list) {
    var under = {}, any = false;
    list.forEach(function (it) { var s = it.kind === "e" && !it.past ? atShopOf(it) : null; if (s) { under[s.key] = 1; any = true; } });
    return any ? list.filter(function (it) { return !(it.kind === "s" && under[it.key]); }) : list;
  }
  // Storefronts switch and the "Matcha on the menu" switch (shops with tier "serves": coffee and tea shops that serve
  // matcha), each remembered on its own key. The default for everyone is the map of 2026-11-28 again (Steven, 2026-12-04:
  // "revert back to what was getting us all the views with the many different stores shops"): every pop-up kind, matcha
  // places, cafés with matcha on the menu and brand pins, unconfirmed on. FILTER_V versions the stored choices: a visitor
  // whose choices predate it (another value or none) starts once from the default, their old keys dropped, and what they
  // turn on after that is kept. VIEW_KEY is the visitor's answer to the first-open card (VIEWS, below), in the same
  // version; the card writes its filter set through these same keys, so the Show switches stay the one source of truth
  // for what the map draws. OLD_KEYS are dead keys, removed on every load (the 2026-12-01 nudge's last-shown time).
  var FILTER_V_KEY = "matchamap.filterv", FILTER_V = "3", SHOPS_KEY = "matchamap.shops", SERVES_KEY = "matchamap.serves", VIEW_KEY = "matchamap.view", OLD_KEYS = ["matchamap.nudge"];
  var FILTER_DEFAULT = { popups: true, shops: true, serves: true, brandPins: true, chains: true, unconfirmed: true, kinds: ["popup", "cafe", "organizer", "festival", "venue", "tea-brand"], drinks: ["matcha"] };
  var shopsOn = FILTER_DEFAULT.shops, servesOn = FILTER_DEFAULT.serves;
  try {
    if (localStorage.getItem(FILTER_V_KEY) !== FILTER_V) {
      [SHOPS_KEY, SERVES_KEY, "matchamap.show2", VIEW_KEY].forEach(function (k) { localStorage.removeItem(k); });
      localStorage.setItem(FILTER_V_KEY, FILTER_V);
    }
    OLD_KEYS.forEach(function (k) { localStorage.removeItem(k); });
    var sk = localStorage.getItem(SHOPS_KEY), vk = localStorage.getItem(SERVES_KEY);
    if (sk === "0" || sk === "1") shopsOn = sk === "1";
    if (vk === "0" || vk === "1") servesOn = vk === "1";
  } catch (e) { /* no storage: the default */ }
  function visibleShops() {
    if (!shopsOn && !servesOn) return [];
    if (shopsOn && servesOn && show.ch) return state.shops;
    return state.shops.filter(function (it) { return it.chain ? servesOn && show.ch : it.serves ? servesOn : shopsOn; });
  }
  // The Shops group's heading: "4 matcha shops · 2 with matcha on the menu", or the one part there is.
  function shopsWords(list) {
    var sv = 0;
    list.forEach(function (it) { if (it.serves) sv++; });
    var core = list.length - sv, out = [];
    // one line in the 380 px desktop column (design wave 2, finding 28: "… with matcha on the menu" left "menu" alone)
    if (core) out.push(core + " shop" + (core === 1 ? "" : "s"));
    if (sv) out.push(sv + " café" + (sv === 1 ? "" : "s") + " with matcha");
    return out.join(" · ");
  }

  // ---------- what counts: kind and category (data/KINDS.md) ----------
  var KINDS = ["popup", "cafe", "organizer", "festival", "venue", "tea-brand"], CATS = ["matcha", "coffee", "boba", "bakery", "dessert", "other"];
  var KIND_WORD = { cafe: "Cafe", organizer: "Class", festival: "Festival", venue: "Host", "tea-brand": "Tea brand", "class": "Class" };
  // A class (kind "class", data/KINDS.md) sits under "Classes and meetups" (organizer) in the Show menu and counts with the pop-ups.
  function showKind(o) { return o.kind === "class" ? "organizer" : o.kind || "popup"; }
  // Default (FILTER_DEFAULT): category matcha, every kind, unconfirmed on, brand pins on, chain cafés on. The kinds, drinks,
  // Unconfirmed and Chains sit under the Show menu's closed "More filters", saved together with the brand pins switch under
  // SHOW_KEY. The old "Pop-up brands only" switch is gone: the view row's "Pop-ups only" and the Kinds boxes do the same.
  var SHOW_KEY = "matchamap.show2";
  function freshShow() {
    var s = { un: FILTER_DEFAULT.unconfirmed, b: FILTER_DEFAULT.brandPins, ch: FILTER_DEFAULT.chains, k: {}, c: {} };
    FILTER_DEFAULT.kinds.forEach(function (k) { s.k[k] = true; });
    FILTER_DEFAULT.drinks.forEach(function (c) { s.c[c] = true; });
    return s;
  }
  var show = freshShow();
  try {
    var sv = JSON.parse(localStorage.getItem(SHOW_KEY) || "null");
    if (sv && Array.isArray(sv.k) && Array.isArray(sv.c)) {
      show = { un: sv.un === true, b: sv.b === true, ch: sv.ch !== false, k: {}, c: {} }; // no ch (saved before 12-04): on
      sv.k.forEach(function (k) { if (KINDS.indexOf(k) >= 0) show.k[k] = true; });
      sv.c.forEach(function (c) { if (CATS.indexOf(c) >= 0) show.c[c] = true; });
    }
  } catch (e) { /* ignore */ }
  function unplaced(e) { return e.confidence === "unsure" && !e.venue && !e.address; }
  function passesShow(o) { return !!show.k[showKind(o)] && !!show.c[o.category || "matcha"]; }
  // How many choices differ from the default: the badge number, and moreDiff() for the ones under More filters. A view
  // the visitor picked (the first-open card or the view row) is not counted: the menu's view row says which one it is.
  function moreDiff() {
    var d = freshShow(), n = (!!show.un !== d.un ? 1 : 0) + (!!show.ch !== d.ch ? 1 : 0);
    KINDS.forEach(function (k) { if (!!show.k[k] !== !!d.k[k]) n++; });
    CATS.forEach(function (c) { if (!!show.c[c] !== !!d.c[c]) n++; });
    return n;
  }
  function showDiff() {
    var n = moreDiff();
    if (!viewNow()) n += (shopsOn !== FILTER_DEFAULT.shops ? 1 : 0) + (servesOn !== FILTER_DEFAULT.serves ? 1 : 0) + (!!show.b !== FILTER_DEFAULT.brandPins ? 1 : 0);
    return n;
  }
  // The views: the first-open card's choices and the Show menu's view row, each a set of the three layer switches.
  // "all" is the default (FILTER_DEFAULT); a view whose switches do not match any of these reads as "" (their own mix).
  var VIEWS = { all: { shops: true, serves: true, b: true }, shops: { shops: true, serves: false, b: false }, pops: { shops: false, serves: false, b: false } };
  function viewNow() {
    for (var k in VIEWS) if (VIEWS[k].shops === shopsOn && VIEWS[k].serves === servesOn && VIEWS[k].b === !!show.b) return k;
    return "";
  }
  // Save the layer switches as they stand, and the view they make (VIEW_KEY: answered, never asked again on this device).
  function saveLayers() {
    try {
      localStorage.setItem(SHOPS_KEY, shopsOn ? "1" : "0");
      localStorage.setItem(SERVES_KEY, servesOn ? "1" : "0");
      localStorage.setItem(SHOW_KEY, JSON.stringify({ un: !!show.un, b: !!show.b, ch: !!show.ch, k: Object.keys(show.k), c: Object.keys(show.c) }));
      localStorage.setItem(VIEW_KEY, viewNow() || "own");
    } catch (e) { /* no storage: for this visit only */ }
  }
  function pickView(k) {
    var v = VIEWS[k];
    if (!v) return;
    shopsOn = v.shops; servesOn = v.serves; show.b = v.b;
    saveLayers();
  }
  function kindWord(o) { return KIND_WORD[o.kind] ? "<span class=\"kindword\">" + KIND_WORD[o.kind] + "</span>" : ""; }
  // Brands with no dates step aside while a date filter is on: they are not on that day.
  function dated() { return !!state.day || state.chip !== "any"; }
  // Brands list under every date filter (2026-11-23): a date narrows the pop-ups, not who is around here.
  function visibleBrands() { return state.brands.filter(function (it) { return passesShow(it.data); }); }
  // Brand pins (a brand with no dated pop-up, drawn on a ring around its home city): on by default as on 2026-11-28, off in
  // the "Pop-ups only" and "Pop-ups and shops" views; "Brands near here" in the list keeps them either way.
  function mapBrands() { return show.b ? visibleBrands() : []; }

  // only: true for the city-only events, false for the precise ones, omitted for both.
  function visibleEvents(only) {
    return state.events.filter(function (it) {
      var e = it.data;
      if (only !== undefined && !!it.approx !== only) return false;
      if (!passesShow(e)) return false;
      if (state.only && !state.only[e.id]) return false;
      // Unsure and with no place at all: shown by default (every pop-up shows); Show > Unconfirmed turns them off.
      if (!show.un && unplaced(e)) return false;
      if (e.status === "cancelled") return false;
      if (e.status === "past") {
        if (!state.recent) return false;
        var p = parts(e.start);
        return state.day ? !!p && p.key === state.day : state.chip === "any"; // Recent follows the date filter
      }
      return matchesChip(e);
    });
  }

  // What the map draws (the list keeps everything in view): below LOW_Z the city-only events join the pop-up clusters
  // and brands and storefronts wait.
  // the city-only events drawn as rings: from LOW_Z, those whose city has opened (tiers())
  function mapEvents() { return isDense() ? tiers().ap : []; }
  // One feature per city or metro (citypins.js). A pin holding one pop-up is that pop-up's own pin, at its own spot.
  function cityColl() {
    var z = map.getZoom(), CP = window.MatchaCityPins, none = { type: "FeatureCollection", features: [] };
    if (z >= 0 || !CP) return none; // kept for reference: tiers() draws the city pins now
    return { type: "FeatureCollection", features: CP.cityPins(visibleEvents(), Math.floor(z), window.CITIES).map(function (p) {
      if (p.n === 1) return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(items[p.keys[0]].ll) }, properties: { key: p.keys[0] } };
      return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(p.ll) }, properties: { key: "ct:" + p.city + "|" + p.state, ct: 1, n: p.n, city: p.city, cities: p.cities.length } };
    }) };
  }
  // One feature per city with brands, kept for reference: the national tier (ntColl) draws brands below DENSE_Z now.
  function brandCityColl() {
    var z = map.getZoom(), CP = window.MatchaCityPins, none = { type: "FeatureCollection", features: [] };
    if (z >= 0 || !CP) return none;
    var list = mapBrands().map(function (it) { return { key: it.key, ll: it.ll, data: { city: it.data.home_city, state: it.data.home_state } }; });
    return { type: "FeatureCollection", features: CP.cityPins(list, Math.floor(z), window.CITIES).map(function (p) {
      if (p.n === 1) return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(items[p.keys[0]].ll) }, properties: { key: p.keys[0] } };
      return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(p.ll) }, properties: { key: "bc:" + p.city + "|" + p.state, bc: 1, n: p.n, city: p.city, cities: p.cities.length, lead: leadBrand(p.keys) } };
    }) };
  }
  // The brand whose picture stands for a group: the most followed one with a picture.
  function leadBrand(keys) {
    var best = keys[0], bf = -1;
    keys.forEach(function (k) {
      var it = items[k], b = it && it.kind === "b" && brandsBy[String(it.data.instagram || "").replace(/^@/, "").toLowerCase()];
      var f = b && safeUrl(b.picture) ? (+b.followers || 0) : -1;
      if (f > bf) { bf = f; best = k; }
    });
    return best;
  }
  // From LOW_Z (the uncluster rule, 2026-11-23): tiers() lays out everything the map draws from zoom 6 up, once per tier
  // zoom (tierZoomNow) and data change. From DENSE_Z every place stands on its own and density.js folds only pins that
  // would overlap (20 px, centre to centre, where each marker is drawn) into a stack that spreads on hover and tap. From
  // LOW_Z to DENSE_Z the city pins of the national tier (citypins.js, merged where two would overlap) stay only while their
  // places sit within SPLIT_PX of each other on screen (density.js spread); a city whose places stand further apart opens
  // into them, and so does one a place of an open city would land on. A group is drawn in the source of its leader's kind.
  // densG holds each stack's members by its feature key, ntG each city pin's; KIND_SHIFT is where each kind's marker sits
  // from its point (an event pin stands on its point, so its middle is 35 px up; a brand mochi is nudged down-right).
  var densG = {}, ntG = {}, tierCache = null;
  var KIND_SHIFT = { b: [NUDGE, NUDGE], e: [0, -35], s: [0, 0] }, KIND_SRC = { e: "ev", s: "sh", b: "br" };
  function densShift(p) { return KIND_SHIFT[p.kind]; }
  // half of each kind's drawn icon (style.css: a pop-up 46 px, a shop's ring 36 px, a brand 24 px): two pins join only where
  // their icons would overlap (density.js), never by area
  // a pop-up pin is 46 by 56 plus its day pill, a shop's ring 36, a brand 34 by 30, a stack (cl-stack) 50 by 40 plus its
  // count badge. The floor is 24 px, over the 20 px rule, because a badge or cup mark moves a drawn box's middle off its point.
  // KIND_R: half of each pin as drawn, the shop's with its cup badge; a stack groups by its box corner to corner
  // (STACK_BOX), because the gate measures boxes and a stack's corner met a shop pin's badge 63 px away (Triangle at 10,
  // 2026-11-23) while the circles stood apart.
  var KIND_R = { e: 30, s: 22, b: 16 }, STACK_R = 34, STACK_BOX = 50, MIN_SEP = 24;
  function densRadius(p, n) { return n > 1 ? STACK_BOX : KIND_R[p.kind]; }
  function isDense() { return map.getZoom() >= LOW_Z; }
  function cityOf(it) { var e = it.data; return it.kind === "b" ? [e.home_city, e.home_state] : [e.city, e.state]; }
  function ntFeature(p) {
    var k = { e: 0, s: 0, b: 0 }, lead = null, lp = -1;
    p.keys.forEach(function (key) {
      var it = items[key];
      if (!it) return;
      k[it.kind]++;
      // the lead: a picture first (a pop-up's, then a shop's, then a brand's), else the first pop-up, shop, brand
      var sc = (window.MatchaPins && window.MatchaPins.src(photoOf(it)) ? 10 : 0) + (it.kind === "e" ? 3 : it.kind === "s" ? 2 : 1);
      if (sc > lp) { lp = sc; lead = key; }
    });
    var kind = k.e ? "e" : k.s ? "s" : "b", city = p.city.charAt(0) === "@" ? (items[p.keys[0]] && (items[p.keys[0]].data.name || items[p.keys[0]].data.brand)) || "" : p.city;
    var fk = "nt:" + p.city + "|" + p.state + "|" + p.n;
    ntG[fk] = { keys: p.keys };
    return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(p.ll) }, properties: { key: fk, nt: 1, n: p.n, city: city, cities: p.cities.length, lead: lead, kind: kind } };
  }
  function tiers() {
    if (tierCache) return tierCache;
    if (V2 && window.MatchaDensity) return (tierCache = tiersV2());
    var D = window.MatchaDensity, CP = window.MatchaCityPins, z = tierZoomNow(), out = { ev: [], sh: [], br: [], nt: [], ap: [], z: z };
    if (z < LOW_Z) return (tierCache = out);
    var precise = withoutShopsUnder(visibleEvents(false).concat(visibleShops(), mapBrands())), approx = visibleEvents(true), open = precise;
    ntStats = { cities: 0, pins: 0 };
    if (!D) { precise.forEach(function (it) { out[KIND_SRC[it.kind]].push(featureColl([it]).features[0]); }); out.ap = approx; return (tierCache = out); }
    if (z < DENSE_Z && CP) {
      var list = [], seen = {};
      precise.concat(approx).forEach(function (it) {
        var c = cityOf(it);
        list.push({ key: it.key, ll: it.ll, data: c[0] ? { city: c[0], state: c[1] } : { city: "@" + it.key, state: "" } });
        seen[(c[0] || "@" + it.key) + "|" + (c[0] ? c[1] : "")] = 1;
      });
      var pins = CP.cityPins(list, z, window.CITIES, { mergePx: NT_SIZE(z), capMi: Infinity }), split = {}, B = 40;
      // a city pin opens when its places stand more than SPLIT_PX apart on screen
      pins.forEach(function (p, i) { p.i = i; p.q = D.px({ ll: p.ll }, z); if (D.spread(p.keys.map(function (k) { return items[k].ll; }), z) > SPLIT_PX) split[i] = 1; });
      // and when a place of an open city would land on it (closer than a city pin's width, marker to marker)
      var lim = NT_SIZE(z) / 2 + STACK_R - 4; // a city pin beside a stack, with no more than the usual tuck
      for (var pass = 0; pass < 8; pass++) {
        var buckets = {}, more = false;
        pins.forEach(function (p) {
          if (!split[p.i]) return;
          p.keys.forEach(function (k) {
            var it = items[k];
            if (it.approx) return;
            var q = D.px(it, z, densShift), bk = Math.floor(q[0] / B) + "," + Math.floor(q[1] / B);
            (buckets[bk] = buckets[bk] || []).push(q);
          });
        });
        pins.forEach(function (p) {
          if (split[p.i]) return;
          var bx = Math.floor(p.q[0] / B), by = Math.floor(p.q[1] / B);
          for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) (buckets[(bx + a) + "," + (by + b)] || []).forEach(function (q) {
            if (!split[p.i] && Math.hypot(q[0] - p.q[0], q[1] - p.q[1]) < lim) { split[p.i] = 1; more = true; }
          });
        });
        if (!more) break;
      }
      open = [];
      pins.forEach(function (p) {
        if (split[p.i]) { p.keys.forEach(function (k) { var it = items[k]; if (it.approx) out.ap.push(it); else open.push(it); }); return; }
        out.nt.push(ntFeature(p));
      });
      ntStats = { cities: Object.keys(seen).length, pins: out.nt.length, open: pins.length - out.nt.length, covered: pins.reduce(function (n, p) { return n + p.cities.length; }, 0) };
    } else out.ap = approx;
    var pts = open.map(function (it) { return { key: it.key, ll: it.ll, kind: it.kind }; });
    D.group(pts, z, { shift: densShift, radius: densRadius, minPx: MIN_SEP }).forEach(function (g) {
      var kind = items[g.key].kind, src = KIND_SRC[kind];
      if (g.keys.length === 1) { out[src].push({ type: "Feature", geometry: { type: "Point", coordinates: lngLat(g.ll) }, properties: { key: g.key } }); return; }
      var gk = "g:" + src + ":" + g.key;
      densG[gk] = { lead: kind === "b" ? leadBrand(g.keys) : g.key, kind: kind, keys: g.keys, ll: g.ll };
      out[src].push({ type: "Feature", geometry: { type: "Point", coordinates: lngLat(g.ll) }, properties: { key: gk, dg: 1, fan: 1, n: g.keys.length } });
    });
    return (tierCache = out);
  }
  // v2: one small round pin per place below DENSE_Z (smFeature), the full pins and stacks from it. Merging is by overlap only:
  // events on the same pixel (EV_SAME_PX) below DENSE_Z, everything else within MERGE_V2 px, each tier on its own.
  function smFeature(g) {
    var it = items[g.key], fk = "sm:" + g.key + (g.keys.length > 1 ? "|" + g.keys.length : "");
    ntG[fk] = { keys: g.keys };
    return { type: "Feature", geometry: { type: "Point", coordinates: lngLat(g.ll) }, properties: { key: fk, nt: 1, sm: 1, n: g.keys.length, city: "", cities: 1, lead: g.key, kind: it.kind } };
  }
  function tiersV2() {
    var D = window.MatchaDensity, CP = window.MatchaCityPins, z = tierZoomNow(), out = { ev: [], sh: [], br: [], nt: [], ap: [], z: z }, low = z < DENSE_Z;
    var precise = withoutShopsUnder(visibleEvents(false).concat(visibleShops(), mapBrands())), approx = visibleEvents(true);
    ntStats = { cities: 0, pins: 0 };
    out.ap = approx;
    var tier = { e: [], core: [], sv: [], b: [] }, tier0 = { sv: 0 };
    precise.forEach(function (it) { (it.kind === "s" && it.serves) && tier0.sv++, (it.kind === "e" ? tier.e : it.kind === "b" ? tier.b : it.serves ? tier.sv : tier.core).push({ key: it.key, ll: it.ll, kind: it.kind }); });
    var cityList = [];
    if (low) {
      var folded = z < SHOP_SPLIT_Z ? tier.core.concat(tier.b) : tier.b;
      if (z < SHOP_SPLIT_Z) tier.core = [];
      tier.b = []; tier.sv = []; // serves are the soft dots (svd layer) below DENSE_Z
      folded.forEach(function (p) { var it = items[p.key], c = cityOf(it); cityList.push({ key: p.key, ll: p.ll, data: c[0] ? { city: c[0], state: c[1] } : { city: "@" + p.key, state: "" } }); });
      if (cityList.length && CP) CP.cityPins(cityList, z, window.CITIES, { mergePx: NT_SIZE(z), capMi: Infinity }).forEach(function (p) { out.nt.push(ntFeature(p)); });
    }
    [["e", low ? EV_SAME_PX : MERGE_V2], ["core", MERGE_V2], ["sv", MERGE_V2], ["b", MERGE_V2]].forEach(function (t) {
      D.group(tier[t[0]], z, { shift: low ? null : densShift, minPx: t[1] }).forEach(function (g) {
        var kind = items[g.key].kind, src = KIND_SRC[kind];
        if (low) { out.nt.push(smFeature(g)); return; }
        if (g.keys.length === 1) { out[src].push({ type: "Feature", geometry: { type: "Point", coordinates: lngLat(g.ll) }, properties: { key: g.key } }); return; }
        var gk = "g:" + src + ":" + g.key;
        densG[gk] = { lead: kind === "b" ? leadBrand(g.keys) : g.key, kind: kind, keys: g.keys, ll: g.ll };
        out[src].push({ type: "Feature", geometry: { type: "Point", coordinates: lngLat(g.ll) }, properties: { key: gk, dg: 1, fan: 1, n: g.keys.length } });
      });
    });
    var places = low ? precise.length - tier0.sv : 0;
    ntStats = { v2: true, pins: out.nt.length, places: places, dots: low ? tier0.sv : 0, covered: out.nt.reduce(function (n, f) { var g = ntG[f.properties.key]; return n + (g ? g.keys.length : 0); }, 0) };
    return out;
  }
  // the soft dots of "Matcha on the menu" (v2): one GL circle layer, so 3,600 of them cost no markers
  function svdColl() { return featureColl(V2 ? visibleShops().filter(function (it) { return it.serves; }) : []); }
  function fc(list) { return { type: "FeatureCollection", features: list }; }
  function evColl() { return fc(isDense() ? tiers().ev : []); }
  function shColl() { return fc(isDense() ? tiers().sh : []); }
  function brandColl() { return fc(isDense() ? tiers().br : []); }
  // A stack spread on tap (fanOffsets): its members stand around it as their own pins and its badge stays in the middle.
  // A second tap on the badge, a tap on the map, closing the card, zooming or a data change puts them back.
  var fan = null;
  function toggleFan(rec, g) {
    var same = fan && fan.rec === rec;
    closeFan();
    if (same) return;
    var offs = window.MatchaDensity.fanOffsets(g.keys.length), pins = [];
    g.keys.forEach(function (k, i) {
      var it = items[k];
      if (!it) return;
      // the member's middle lands at the stack's middle plus its place in the ring, whatever its anchor
      var r = makePin(it), lead = KIND_SHIFT[g.kind] || [0, 0], own = KIND_SHIFT[it.kind] || [0, 0], built = it.kind === "b" ? [NUDGE, NUDGE] : [0, 0];
      r.marker.setLngLat(lngLat(g.ll)).setOffset([lead[0] + offs[i][0] - own[0] + built[0], lead[1] + offs[i][1] - own[1] + built[1]]).addTo(map);
      r.el.setAttribute("aria-label", r.label);
      r.el.classList.add("fanned");
      if (fineQ.matches) { r.el.addEventListener("mouseenter", fanHold); r.el.addEventListener("mouseleave", fanLetGo); }
      r.el.style.zIndex = "6";
      pins.push(r);
    });
    rec.el.classList.add("fan-open");
    rec.el.setAttribute("aria-expanded", "true");
    fan = { rec: rec, pins: pins };
  }
  var fanT = 0;
  function fanHold() { clearTimeout(fanT); }
  function fanLetGo() { clearTimeout(fanT); fanT = setTimeout(function () { if (fan && fan.hover) closeFan(); }, 350); }
  function closeFan() {
    if (!fan) return;
    fan.pins.forEach(function (r) { r.marker.remove(); });
    fan.rec.el.classList.remove("fan-open");
    fan.rec.el.setAttribute("aria-expanded", "false");
    fan = null;
  }
  map.on("zoomstart", closeFan);
  // The national tier: every visible pop-up (placed or city-only), shop and brand, one pin per city, merged only where two
  // pins would overlap at this zoom's pin size (never by a radius). A place without a city stands on its own.
  var ntStats = { cities: 0, pins: 0 };
  function photoOf(it) { return it.kind === "s" ? it.data.image_url : it.kind === "e" ? imgSrc(it.data) : brandPicUrl(it); }
  // the art inside a small city pin when there is no picture: the character of its kind (lighter than a drawn card)
  function natArt(it) { return it.kind === "s" ? SHOP_ART : it.kind === "e" ? "<span class=\"pn-draw\" data-char=\"m-base\"></span>" : "<span class=\"pn-ini\">" + esc((String(it.data.brand || "?").match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase()) + "</span>"; }
  function ntColl() { return (ntLast = ntColl0()); }
  function ntColl0() {
    var z = map.getZoom(), CP = window.MatchaCityPins, none = { type: "FeatureCollection", features: [] };
    if (z >= LOW_Z) return fc(tiers().nt); // from LOW_Z the city pins that have not opened (tiers())
    if (!CP) { ntStats = { cities: 0, pins: 0 }; return none; }
    var list = [], add = function (it, city, state) { list.push({ key: it.key, ll: it.ll, data: city ? { city: city, state: state } : { city: "@" + it.key, state: "" } }); };
    visibleEvents().forEach(function (it) { add(it, it.data.city, it.data.state); });
    visibleShops().forEach(function (it) { add(it, it.data.city, it.data.state); });
    mapBrands().forEach(function (it) { add(it, it.data.home_city, it.data.home_state); });
    var seen = {};
    list.forEach(function (x) { seen[x.data.city + "|" + x.data.state] = 1; });
    var pins = CP.cityPins(list, Math.floor(z), window.CITIES, { mergePx: NT_SIZE(z), capMi: Infinity });
    ntStats = { cities: Object.keys(seen).length, pins: pins.length, covered: pins.reduce(function (n, p) { return n + p.cities.length; }, 0) };
    return { type: "FeatureCollection", features: pins.map(ntFeature) };
  }
  function setSources() {
    closeFan();
    densG = {}; ntG = {}; tierCache = null;
    var src = map.getSource("ev");
    if (src) src.setData(evColl());
    var ap = map.getSource("ap");
    if (ap) ap.setData(featureColl(mapEvents()));
    var b = map.getSource("br");
    if (b) b.setData(brandColl());
    var bcs = map.getSource("bc");
    if (bcs) bcs.setData(brandCityColl());
    var sh = map.getSource("sh");
    if (sh) sh.setData(shColl());
    var ct = map.getSource("ct");
    if (ct) ct.setData(cityColl());
    var nts = map.getSource("nt");
    if (nts) { nts.setData(ntColl()); syncCityLabels(); }
    var sd = map.getSource("svd");
    if (sd) sd.setData(svdColl());
  }
  // Basemap city names under a city pin of the same name (zooms 5 to 10, rung 8): the pin carries the name, so the
  // style's own label for that city is filtered out while the pin stands, and comes back when the pin opens or the
  // view leaves that range. The filters are read from the style once per style load and restored from there.
  var LBL_LAYERS = ["label_city", "label_city_capital", "label_town", "label_other"], lblOrig = null, lblNow = "", ntLast = null;
  function cityLabelNames() {
    var z = map.getZoom(), names = [];
    if (!ntLast || z < 5 || z > 10) return names;
    (ntLast.features || []).forEach(function (f) { var c = f.properties && f.properties.city; if (c && names.indexOf(c) < 0) names.push(c); });
    return names;
  }
  function syncCityLabels() {
    if (map.isPre || !map.getLayer || !map.setFilter) return;
    try {
      if (!lblOrig) { lblOrig = {}; LBL_LAYERS.forEach(function (id) { if (map.getLayer(id)) lblOrig[id] = map.getFilter(id) || null; }); }
      var names = cityLabelNames(), key = names.join("|");
      if (key === lblNow) return;
      lblNow = key;
      var hide = ["!", ["in", ["coalesce", ["get", "name_en"], ["get", "name"]], ["literal", names]]];
      Object.keys(lblOrig).forEach(function (id) { var f = lblOrig[id]; map.setFilter(id, !names.length ? f : f ? ["all", f, hide] : hide); });
    } catch (e) { /* a label is cosmetic; never break the map over it */ }
  }
  map.on("zoomend", syncCityLabels);
  function refreshEvents(stagger) {
    setSources();
    renderList(stagger);
    syncTour();
  }

  // ---------- list ----------
  // In view: on the canvas, or within a marker's width outside it, since a pin whose point is a pixel past the edge is
  // still drawn (Seattle at 16 on a phone: one serves pin at the bottom edge, "Nothing here yet" in the list, 2026-11-23).
  var VIEW_MARGIN = 40;
  function inView(ll) {
    try {
      var p = map.project(lngLat(ll)), el = map.getContainer(), w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
      if (p && isFinite(p.x) && isFinite(p.y) && w > 1 && h > 1) return p.x >= -VIEW_MARGIN && p.y >= -VIEW_MARGIN && p.x <= w + VIEW_MARGIN && p.y <= h + VIEW_MARGIN;
    } catch (e) { /* the stand-in map in a window with no size: the bounds below */ }
    return map.getBounds().contains(lngLat(ll));
  }
  function distOf(it) { return state.userLoc ? miles(state.userLoc, it.ll) : null; }

  // Kilometres outside the US and the UK (the world view only; a visit in the US never sees them), miles elsewhere.
  function useKm() { if (!WORLD || map.isPre) return false; var c = map.getCenter(); return !(c.lat > 49.8 && c.lat < 61 && c.lng > -8.7 && c.lng < 1.9); }
  function distStr(d) { var km = useKm(), u = km ? d * 1.609344 : d; return (u < 10 ? Math.round(u * 10) / 10 : Math.round(u)) + (km ? " km" : " mi"); }
  function distHTML(d) { return d != null ? "<span class=\"dist\">" + distStr(d) + "</span>" : ""; }
  // A row. grouped: the row sits under its city's "Place not posted yet" heading, so the place line is left out.
  // A city-only event never shows a distance: its pin is the city's centre, not the place.
  function isCityOnly(it) { return it.approx && !it.data.address; }
  function rowHTML(it, grouped) {
    var d = it.approx ? null : distOf(it), dist = distHTML(d);
    if (it.kind === "e") {
      // N6: the rich row from cards.js when it is loaded (same card system as the sheet)
      var r = window.MatchaCards && window.MatchaCards.row && window.MatchaCards.row(it, { events: state.events, series: seriesN[it.key] || 0 });
      if (r) return r;
      var e = it.data, unc = e.confidence === "unsure" ? "<span class=\"unc\">date unconfirmed</span>" : "";
      var src = imgSrc(e), m = menuOf(e).slice(0, 3).join(" · "), apx = isCityOnly(it);
      var thumb = src
        ? "<span class=\"th\"><img src=\"" + esc(src) + "\" alt=\"\" width=\"56\" height=\"56\" data-eid=\"" + esc(e.id) + "\" loading=\"lazy\" decoding=\"async\"" + remoteAttr(e) + "></span>"
        : (window.Drawn ? "<span class=\"th th-drawn\">" + window.Drawn.card(e, { mode: "thumb" }) + "</span>" : "<span class=\"th th-face\">" + THUMB_FACE + "</span>");
      var place = apx ? (grouped ? "" : "<span class=\"apl\">Place not posted yet</span> · " + esc(cityLine(e))) : esc([e.venue, cityLine(e)].filter(Boolean).join(" · "));
      return "<button type=\"button\" class=\"row erow" + (apx ? " ap" : "") + (e.status === "past" ? " past" : "") + "\" data-key=\"" + esc(it.key) + "\">" + thumb + "<span class=\"rt\"><strong>" + esc(e.brand) + "</strong>" + kindWord(e) + "<span class=\"when\">" +
        esc(whenText(e)) + unc + "</span>" + (place ? "<span>" + place + "</span>" : "") +
        (m ? "<span class=\"menu-prev\">" + esc(m) + "</span>" : "") + dist + "</span></button>";
    }
    if (it.kind === "s") {
      var s = it.data;
      return "<button type=\"button\" class=\"row shoprow" + (it.serves ? " shoprow-sv" : "") + "\" data-key=\"" + esc(it.key) + "\" data-id=\"" + esc(s.id) + "\"><span class=\"th th-shop\" aria-hidden=\"true\" data-char=\"s-shop\"></span><span class=\"rt\"><strong>" + esc(s.name) + "</strong><span class=\"kindword\">" + (it.serves ? "Matcha on the menu" : "Shop") + "</span><span>" +
        esc(shopLine(s, it.serves ? 18 : 30)) + "</span>" + (typeof s.note === "string" && /\S/.test(s.note) ? "<span class=\"rownote\">" + esc(s.note.trim().slice(0, 60)) + "</span>" : "") + dist + "</span></button>";
    }
    var br = window.MatchaCards && window.MatchaCards.row && window.MatchaCards.row(it, { distText: d != null ? distStr(d) : "" });
    if (br) return br;
    return "<button type=\"button\" class=\"row brandrow\" data-key=\"" + esc(it.key) + "\"><span class=\"th th-mochi\" aria-hidden=\"true\"><span class=\"mochi\"></span></span><span class=\"rt\"><strong>" + esc(it.data.brand) + "</strong>" + kindWord(it.data) + "<span>" +
      esc(it.data.home_city + ", " + it.data.home_state) + "</span>" + dist + "</span></button>";
  }
  function headHTML(text, n, cls) { return "<li class=\"head" + (cls ? " " + cls : "") + "\">" + text + (n ? " <span class=\"n\">" + n + "</span>" : "") + "</li>"; }
  function rowsHTML(list, grouped) { return list.map(function (it) { return "<li>" + rowHTML(it, grouped) + "</li>"; }).join(""); }
  // Where distances are measured from: the visitor's place, else the middle of the map.
  function refPoint() { if (state.userLoc) return state.userLoc; var c = map.getCenter(); return [c.lat, c.lng]; }

  var apOpen = {}, brandsAll = false;
  // Series rows (site/series.js, design rung 5): with no date filter one row stands for a whole series, at its next date;
  // seriesN holds those rows' keys and how many dates each stands for. A date filter lists every date, as before.
  var seriesN = {}, seriesLed = [];
  // ---------- weekly repeats (pure; test/repeat-groups.test.js runs this block) ----------
  // Design wave 3, finding 7: a brand that posts the same weekly pop-up as separate dates (no series in the data) showed as
  // 10 identical rows. Dates with the same handle, the same venue and the same start time, each 7 or 14 days after the one
  // before, 3 or more in a run, become one row: the next date (or the open card's date) leads and carries
  // it.series = { every: "Sun", step: 7, until: "2027-03-07", dates: ["2026-12-06", ...] } for cards.js's date line.
  // Two different pop-ups at one venue never merge: the handle and the start time must both match. The map keeps every pin.
  var WD3 = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function repeatKey(e) {
    var h = String(e.handle || e.source_id || "").toLowerCase().trim(), v = String(e.venue || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    var t = /T(\d\d:\d\d)/.exec(String(e.start || ""));
    return h && v && t ? h + "|" + v + "|" + t[1] : "";
  }
  function dayNum(s) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s || "")); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : NaN; }
  // list: event items in list order; lead: the key that should lead its run (the open card). Returns { list, n: { key: dates } }
  // and sets .series on each run's leading item.
  function repeatGroups(list, lead) {
    var by = {}, drop = {}, n = {};
    list.forEach(function (it) {
      var k = it && it.data && !(it.data.series && it.data.series.id) ? repeatKey(it.data) : "";
      if (k) (by[k] = by[k] || []).push(it);
    });
    var flush = function (run) {
      if (run.length < 3) return;
      var head = run[0], dates = run.map(function (r) { return String(r.data.start).slice(0, 10); }), step = 14;
      run.forEach(function (r, i) { if (r.key === lead) head = r; if (i && dayNum(r.data.start) - dayNum(run[i - 1].data.start) === 7) step = 7; });
      head.series = { every: WD3[new Date(dayNum(run[0].data.start) * 864e5).getUTCDay()], step: step, until: dates[dates.length - 1], dates: dates };
      n[head.key] = run.length;
      run.forEach(function (r) { if (r !== head) drop[r.key] = 1; });
    };
    Object.keys(by).forEach(function (k) {
      var g = by[k].slice().sort(function (a, b) { return dayNum(a.data.start) - dayNum(b.data.start); }), run = [g[0]];
      for (var i = 1; i < g.length; i++) {
        var gap = dayNum(g[i].data.start) - dayNum(g[i - 1].data.start);
        if (gap === 7 || gap === 14) run.push(g[i]); else { flush(run); run = [g[i]]; }
      }
      flush(run);
    });
    return { list: list.filter(function (it) { return !drop[it.key]; }), n: n };
  }
  // ---------- end of the weekly repeats ----------
  function renderList(stagger) {
    var vis = visibleEvents();
    seriesN = {};
    seriesLed.forEach(function (it) { delete it.series; });
    seriesLed = [];
    if (state.apCity) return renderApproxList(vis, stagger);
    // the open card's pop-up counts as in view: a tall card can push its own pin off the map (N7c)
    var evs = vis.filter(function (it) { return it.key === openKey || inView(it.ll); });
    var up = evs.filter(function (it) { return it.data.status !== "past"; });
    var dates = up.length, MS = window.MatchaSeries;
    if (!dated() && MS) {
      up = MS.group(up).map(function (g) { if (g.series) seriesN[g.it.key] = g.n; return g.it; });
    }
    if (!dated()) {
      var rg = repeatGroups(up, openKey);
      up = rg.list;
      Object.keys(rg.n).forEach(function (k) { seriesN[k] = rg.n[k]; seriesLed.push(items[k]); });
    }
    var datesNote = up.length < dates ? " (" + dates + " dates)" : "";
    var past = evs.filter(function (it) { return it.data.status === "past"; });
    var byStart = function (a, b) { return a.data.start < b.data.start ? -1 : 1; };
    var cmp = state.userLoc ? function (a, b) { return (distOf(a) - distOf(b)) || byStart(a, b); } : byStart;
    past.sort(state.userLoc ? cmp : function (a, b) { return -byStart(a, b); });
    var brands = visibleBrands().filter(function (it) { return inView(it.ll); });
    brands.sort(function (a, b) { return a.name.localeCompare(b.name); }); // cards.js orders by followers when it is loaded
    var shopsIn = visibleShops().filter(function (it) { return inView(it.ll); });
    shopsIn.sort(state.userLoc ? cmp : function (a, b) { return a.name.localeCompare(b.name); });

    // Every pop-up shows (Steven's rule), shaped so the placed ones lead: the headline counts them all, with the ones
    // without a place in quiet text; those follow as one collapsed row per city ("3 more in Atlanta, place not posted
    // yet") that opens on tap. In a metro the cities go nearest first, zoomed out soonest first (N7, on rung 35's groups).
    var html = "", metro = !!state.userLoc || map.getZoom() >= 8;
    var placed = up.filter(function (it) { return !isCityOnly(it); }).sort(cmp), groups = {}, order = [];
    up.forEach(function (it) {
      if (!isCityOnly(it)) return;
      var k = it.data.city + "|" + it.data.state;
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(it);
    });
    order.forEach(function (k) { groups[k].sort(byStart); });
    var ref = refPoint();
    order.sort(metro ? function (a, b) { return miles(ref, groups[a][0].ll) - miles(ref, groups[b][0].ll); } : function (a, b) { return byStart(groups[a][0], groups[b][0]); });
    var unplacedN = up.length - placed.length;
    // One line, count first like the shops heading ("254 pop-ups · 344 dates"); the ones without a place on a quiet second
    // line of their own, so the heading never wraps in a narrow pane (the 800 px fixture in tools/map-gate.js).
    // On a phone the grip says both (design wave 2, finding 7: the count once before row 1), so the heading is desktop only.
    listUnplaced = unplacedN;
    if (up.length && !wide.matches) html += rowsHTML(placed);
    else if (up.length) html += "<li class=\"head pophead\"><span class=\"hd1\">" + up.length + " pop-up" + (up.length === 1 ? "" : "s") + (datesNote ? "<span class=\"n-q\"> · " + dates + " dates</span>" : "") + "</span></li>" + (unplacedN ? "<li class=\"headsub\">" + unplacedN + " without a place yet</li>" : "") + rowsHTML(placed);
    var laterRow = dated() ? laterHTML(up.length) : "";
    order.forEach(function (k) {
      var g = groups[k], open = !!apOpen[k], city = g[0].data.city || "this city";
      html += "<li class=\"apgroup\"><button type=\"button\" class=\"aprow\" data-ap-open=\"" + esc(k) + "\" aria-expanded=\"" + open + "\"><span class=\"apl\">" + (placed.length ? g.length + " more" : g.length + " pop-up" + (g.length === 1 ? "" : "s")) + " in " + esc(city) + "</span><span class=\"apq\">place not posted yet</span></button></li>" + (open ? rowsHTML(g, true) : "");
    });
    if (up.length) html += laterRow;
    if (past.length) html += headHTML("Recent") + rowsHTML(past);
    // No pop-ups but shops or brands in view: one quiet line above their sections, never the sleepy empty state
    var others = shopsIn.length + brands.length, noPops = !up.length && !past.length;
    if (noPops && others) html += "<li class=\"nopops\">No pop-ups here" + (rangeWords() || " yet") + ".</li>" + laterRow;
    // The list lists whatever the map draws, at every zoom (the map shows shops from zoom 6; the list used to say
    // "Zoom in to see them" below 8, so the two disagreed): rows up to a cap, then one line with the rest.
    if (shopsIn.length) {
      var cap = 80, more = shopsIn.length - cap;
      html += headHTML(shopsWords(shopsIn), 0, "shophead") + rowsHTML(shopsIn.slice(0, cap)) + (more > 0 ? "<li class=\"shopnote\">+" + more + " more · zoom in</li>" : "");
    }
    // Cafés with matcha on the menu turned off (a view the visitor picked, or the switch): a city view says how many it
    // holds in one line whose Show turns them on for this visit (the Show menu is the saved choice); never the whole block.
    if (!servesOn && metro) {
      var svIn = 0;
      state.shops.forEach(function (it) { if (it.serves && (show.ch || !it.chain) && inView(it.ll)) svIn++; });
      if (svIn) html += "<li class=\"svnote\"><span>" + svIn + " café" + (svIn === 1 ? "" : "s") + " with matcha on the menu</span><span aria-hidden=\"true\"> · </span><button type=\"button\" class=\"linkbtn\" data-sv-show aria-label=\"Show " + svIn + " café" + (svIn === 1 ? "" : "s") + " with matcha on the menu\">Show</button></li>";
    }
    // Brands last, never above a shop (2026-11-23): most followed first, three rows until "Show all".
    if (brands.length) {
      var MC = window.MatchaCards, bs = MC && MC.brandSection && MC.brandSection(brands, { open: brandsAll, row: function (it) { return rowHTML(it); } });
      html += bs || headHTML("Brands near here", brands.length, "brhead") + rowsHTML(brands);
    }

    // Empty: nothing on for the chosen dates anywhere, or nothing in this part of the map. Sleepy Mattie, one line, the
    // nearest pop-up with a button that goes there, and on a date filter the next range (motion.js floats it over the map on a phone).
    // Empty only when nothing at all is in view: no pop-ups, no shops, no brands. "near" means something exists elsewhere.
    var near = noPops && !others && (vis.length + visibleShops().length + visibleBrands().length) > 0;
    $("empty").hidden = !(noPops && !others);
    if (!$("empty").hidden) emptyCopy(near, vis);
    listCount(up.length, past.length, brands.length + (typeof shopsIn !== "undefined" ? shopsIn.length : 0), datesNote);
    if (state.feed && html) html += "<li class=\"feedrow\"><a class=\"feedlink\" href=\"" + esc(state.feed.url) + "\">Get " + esc(state.feed.name) + " pop-ups on your calendar</a></li>";
    var list = $("list");
    if (html !== listHTML) fillList(list, html); // the same list again (the map taking over, the opening's settle): no rebuild
    if (stagger && !calm()) {
      var rows = list.children;
      for (var i = 0; i < rows.length && i < 8; i++) animOnce(rows[i], "row-in", i * 30);
    }
  }
  // The list goes in by slices (speed pass, 2026-11-29): the first rows at once, the rest in short tasks straight after, so a
  // phone never spends one long task on the 3,500 nodes of the national list while it shows a screenful (or, sheet down,
  // only the count). flushList() puts the rest in at once for code that looks a row up right after a render.
  var listHTML = null, listRest = [], listT = 0, LIST_FIRST = 24, LIST_SLICE = 30;
  function topItems(html) { // the list's top-level <li>s, in order
    var out = [], re = /<li\b|<\/li>/g, d = 0, s0 = 0, m;
    while ((m = re.exec(html))) {
      if (m[0] === "</li>") { if (--d === 0) out.push(html.slice(s0, re.lastIndex)); }
      else if (d++ === 0) s0 = m.index;
    }
    return out;
  }
  function sliceIn(list, parts) {
    var t = document.createElement("template");
    t.innerHTML = parts.join("");
    fillChars(t.content);
    if (window.MatchaFeatured) window.MatchaFeatured.paint(t.content); // Featured picks (site/featured.js, Profitability lane)
    list.appendChild(t.content);
  }
  function listDone(list) { if (window.MatchaRsvp) window.MatchaRsvp.hydrateRows(list); }
  function fillList(list, html) {
    clearTimeout(listT);
    listHTML = html;
    var parts = topItems(html);
    list.textContent = "";
    sliceIn(list, parts.slice(0, LIST_FIRST));
    listRest = parts.slice(LIST_FIRST);
    if (!listRest.length) { listDone(list); return; }
    (function next() {
      listT = setTimeout(function () {
        sliceIn(list, listRest.splice(0, LIST_SLICE));
        if (listRest.length) next(); else listDone(list);
      }, 0);
    })();
  }
  function flushList() {
    if (!listRest.length) return;
    clearTimeout(listT);
    var list = $("list");
    sliceIn(list, listRest.splice(0));
    listDone(list);
  }
  var NEXT_RANGE = { today: ["weekend", "See this weekend"], tomorrow: ["weekend", "See this weekend"], sat: ["weekend", "See this weekend"], sun: ["week", "See next 7 days"], weekend: ["week", "See next 7 days"], week: ["any", "See any date"] };
  var RANGE_WORDS = { today: "today", tomorrow: "tomorrow", sat: "on Saturday", sun: "on Sunday", weekend: "this weekend", week: "in the next 7 days" };
  // The count on the phone list's grip: verdict first, a few words. Its second line (#list-sub) says how many have no place
  // yet, or, with none, that shops are faded on a date; both go in the grip's name, since the phone list has no heading.
  var listUnplaced = 0;
  function syncListSub() {
    var sub = $("list-sub"), g = $("list-grip"), c = $("list-count");
    if (!sub || !g || !c) return;
    var dt = !!state.day || state.chip !== "any";
    var txt = listUnplaced && !document.body.classList.contains("list-none") ? listUnplaced + " without a place yet" : dt && typeof shopsOn !== "undefined" && shopsOn ? "Shops are faded while a date is on" : "";
    if (sub.textContent !== txt) sub.textContent = txt;
    sub.hidden = !txt;
    g.setAttribute("aria-label", c.textContent + (txt ? ". " + txt : ""));
  }
  function listCount(n, past, others, note) {
    var words = state.day ? "on this day" : RANGE_WORDS[state.chip] || "in view", el = $("list-count");
    // with the map's empty card up (nothing at all in view) the peek gives the nearest place instead of repeating the card
    // (design wave 2, finding 27)
    el.textContent = n ? n + " pop-up" + (n === 1 ? "" : "s") + " " + words + (note || "") : past ? "Recent pop-ups here" : others ? "Brands and shops here" : nearestWords ? "Nearest: " + nearestWords : "Nothing here yet";
    // ux/1206: a jump of more than 2 rolls the number (old digits slide up, new slide in); the old one is CSS-only, so the text stays exact
    if (n && lastListN && Math.abs(n - lastListN) > 2 && !calm()) el.innerHTML = "<span class=\"lc-n\" data-old=\"" + (+lastListN) + "\">" + (+n) + "</span>" + esc(el.textContent.slice(String(n).length));
    lastListN = n;
    document.body.classList.toggle("list-none", !n && !past && !others);
    if (!n) listUnplaced = 0;
    syncListSub();
  }
  var nearestKey = "", nearestWords = "", lastListN = 0;
  // A thin date (under LATER_MIN pop-ups in view) ends with what the same view holds past it, one tap away: the next 7 days when they hold
  // more, else any date.
  var LATER_MIN = 10;
  function laterHTML(n) {
    if (n >= LATER_MIN) return "";
    var chip = state.chip, day = state.day, best = null;
    try {
      ["week", "any"].some(function (c) {
        if (!day && chip === c) return false;
        state.chip = c; state.day = "";
        var m = visibleEvents().filter(function (it) { return it.data.status !== "past" && inView(it.ll); }).length;
        if (m > n) best = [c, m];
        return !!best;
      });
    } finally { state.chip = chip; state.day = day; }
    return best ? "<li class=\"svnote\"><span>" + best[1] + " dates " + (best[0] === "week" ? "in the next 7 days" : "coming up") + "</span><span aria-hidden=\"true\"> · </span><button type=\"button\" class=\"linkbtn\" data-later=\"" + best[0] + "\" aria-label=\"Show " + (best[0] === "week" ? "the next 7 days" : "any date") + "\">Show</button></li>" : "";
  }
  function rangeWords() { return !dated() ? "" : state.day ? " on this day" : " " + (RANGE_WORDS[state.chip] || "on these dates"); }
  function placeWord(it) { var d = it.data || {}; return d.city || d.home_city || it.name || "a pop-up"; }
  function emptyCopy(near, vis) {
    var words = rangeWords();
    var next = dated() ? ((!state.day && NEXT_RANGE[state.chip]) || ["any", "See any date"]) : null;
    var line = (!dated() && near ? "Nothing here yet." : (near ? "Nothing near here" : "Nothing") + words + "."), nb = $("empty-near");
    nearestKey = ""; nearestWords = "";
    if (near) {
      var ref = refPoint(), best = null, bd = Infinity;
      // the nearest thing of any kind: a pop-up, a shop or a brand
      vis.concat(visibleShops(), visibleBrands()).forEach(function (it) { if (!it || !it.ll || (it.data && it.data.status === "past")) return; var d = miles(ref, it.ll); if (d < bd) { bd = d; best = it; } });
      if (best) {
        nearestKey = best.key;
        nearestWords = placeWord(best) + ", " + distStr(bd);
        line += " Nearest: " + nearestWords + ".";
      }
    }
    var f = $("empty-feed");
    if (state.feed) { f.href = state.feed.url; f.textContent = "Get " + state.feed.name + " on your calendar"; f.hidden = false; } else f.hidden = true;
    $("empty").querySelector("p").textContent = line;
    nb.hidden = !nearestKey;
    if (nearestKey) nb.textContent = "Go to " + (items[nearestKey] ? placeWord(items[nearestKey]) : "it");
    var b = $("empty-any");
    b.hidden = !next;
    if (next) { b.textContent = next[1]; b.setAttribute("data-next", next[0]); }
    b.classList.toggle("second", !!nearestKey);
  }
  // The list for one city's approximate events (opened from an approximate cluster), with a way back to the usual list.
  function renderApproxList(vis, stagger) {
    var rows = vis.filter(function (it) { return it.approx && it.data.city + "|" + it.data.state === state.apCity; });
    rows.sort(function (a, b) { return a.data.start < b.data.start ? -1 : 1; });
    if (!rows.length) { state.apCity = ""; return renderList(stagger); }
    var e0 = rows[0].data;
    $("empty").hidden = true;
    var list = $("list");
    clearTimeout(listT); listRest = []; listHTML = null; // this list is written whole; the usual one is rebuilt after it
    list.innerHTML = headHTML("<span class=\"apl\">Place not posted yet</span> \u00b7 " + esc(cityLine(e0)), rows.length, "ap-head") + "<li class=\"apnote\"><button type=\"button\" class=\"aplink\" data-clear-ap>Show everything in view</button></li>" +
      rowsHTML(rows, true);
    fillChars(list);
    if (window.MatchaRsvp) window.MatchaRsvp.hydrateRows(list);
    if (window.MatchaFeatured) window.MatchaFeatured.paint(list); // Featured picks (site/featured.js, Profitability lane)
    if (stagger && !calm()) { var kids = list.children; for (var i = 0; i < kids.length && i < 8; i++) animOnce(kids[i], "row-in", i * 30); }
  }
  $("list").addEventListener("click", function (ev) {
    if (ev.target.closest("[data-clear-ap]")) { state.apCity = ""; renderList(false); return; }
    if (ev.target.closest("[data-brands-all]")) { brandsAll = !brandsAll; renderList(false); flushList(); var ba = document.querySelector("#list [data-brands-all]"); if (ba) ba.focus(); return; }
    var later = ev.target.closest("[data-later]");
    if (later) { state.chip = later.getAttribute("data-later"); state.day = ""; applyFilters(); return; }
    if (ev.target.closest("[data-sv-show]")) { servesOn = true; syncShow(); stage(700); refreshEvents(true); return; } // for this visit, not saved
    var ap = ev.target.closest("[data-ap-open]");
    if (ap) { var k = ap.getAttribute("data-ap-open"); apOpen[k] = !apOpen[k]; renderList(false); flushList(); var again = document.querySelector("#list [data-ap-open=\"" + k.replace(/"/g, "") + "\"]"); if (again) again.focus(); return; }
    var b = ev.target.closest("button[data-key]");
    if (b) flyTo(b.getAttribute("data-key"));
  });
  // The city and country links under the list (index.html's .home-index, written by the page generator) fold into one
  // closed "Browse cities" disclosure (design wave 2, finding 26): under the empty card on desktop they ran past the fold
  // as 80+ underlined links, a sitemap. Every link stays in the page, so crawlers and screen readers still have them.
  (function foldCities() {
    var nav = document.querySelector(".home-index");
    if (!nav || nav.querySelector(".hix-more")) return;
    var d = document.createElement("details"), s = document.createElement("summary");
    d.className = "hix-more"; s.className = "hix-sum"; s.textContent = "Browse cities";
    d.appendChild(s);
    while (nav.firstChild) d.appendChild(nav.firstChild);
    nav.appendChild(d);
  })();
  var moveT;
  // a move that started inside the 80 ms (the opening's settle after its jump, a fly after a tap) ends in a moveend of its
  // own: the list waits for that one instead of being built twice
  map.on("moveend", function () { clearTimeout(moveT); moveT = setTimeout(function () { if (!map.isMoving()) renderList(false); }, 80); });

  // ---------- filters ----------
  var ink = document.querySelector(".chip-ink");
  // Phones (UX audit 2026-12-10, item 12): five date chips in the row, Today, Tomorrow, Weekend, Any date and Pick a date, so
  // Weekend is in sight at 390 px; Pick a date opens the rest (Sat, Sun, Week, Recent, a day). On a wider screen #date-more is
  // display: contents and its chips sit in the row as before. A chip inside it marks the Pick a date chip instead (it takes its name).
  var moreBtn = $("date-more-btn"), moreBox = $("date-more"), moreHome = moreBox && moreBox.parentNode, moreNext = moreBox && moreBox.nextSibling;
  var phoneChips = window.matchMedia("(max-width: 640px)");
  function inMore(t) { return !!(t && moreBox && phoneChips.matches && moreBox.contains(t)); }
  function moveInk() {
    var t = state.day ? null : document.querySelector("[data-chip][aria-pressed=\"true\"]");
    if (!t || !t.offsetWidth || inMore(t)) { ink.classList.add("off"); return; }
    ink.classList.remove("off");
    ink.classList.toggle("pink", t.getAttribute("data-chip") === "today");
    ink.style.width = t.offsetWidth + "px";
    ink.style.height = t.offsetHeight + "px";
    ink.style.transform = "translate(" + t.offsetLeft + "px," + t.offsetTop + "px)";
  }
  function saveChip() {
    try { localStorage.setItem("matchamap.filter", JSON.stringify({ chip: state.chip })); } catch (e) { /* ignore */ }
  }
  function syncChips() {
    document.querySelectorAll("[data-chip]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(!state.day && b.getAttribute("data-chip") === state.chip));
    });
    $("recent").setAttribute("aria-pressed", String(state.recent));
    $("day").value = state.day;
    $("day").parentNode.classList.toggle("set", !!state.day);
    var dp = parts(state.day + "T00:00");
    $("day-label").textContent = dp ? DAYS[new Date(dp.y, dp.mo - 1, dp.d).getDay()] + " " + MONTHS[dp.mo - 1] + " " + dp.d : "Pick a day";
    $("day-clear").hidden = !state.day;
    // a date chip on: shops (no dates) fade so the dated pop-ups read first, and the peek says so (UX audit 2026-12-10, item 2)
    var dt = !!state.day || state.chip !== "any";
    document.documentElement.classList.toggle("mm-dated", dt);
    syncListSub();
    // a chosen date in view: the row scrolls sideways on a phone (not for Any date, the default, so Today and Weekend stay in sight)
    var on = !dt ? null : state.day ? $("day").parentNode : document.querySelector("[data-chip][aria-pressed=\"true\"]");
    if (moreBtn) {
      var inner = state.day ? $("day").parentNode : moreBox.querySelector("[data-chip][aria-pressed=\"true\"]"), ph = inner && inner.querySelector(".ph-only");
      var word = state.day ? $("day-label").textContent : inner ? (ph || inner).textContent : state.recent ? "Recent" : "Pick a date";
      moreBtn.classList.toggle("set", !!inner || state.recent);
      if (moreBtn.textContent !== word) moreBtn.textContent = word;
      if (inMore(on)) on = moreBtn;
    }
    var row = on && on.parentNode;
    if (row && on.offsetWidth && (on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth || on.offsetLeft < row.scrollLeft)) row.scrollLeft = Math.max(0, on.offsetLeft - 12);
    moveInk();
  }
  // The phone chips carry the coming weekend's dates ("Sat 28", "Sun 29"); on a wide screen they are hidden, so a saved
  // Saturday or Sunday reads as This weekend there.
  (function () {
    var now = new Date();
    document.querySelector("[data-chip=sat]").textContent = "Sat " + satOf(now).getDate();
    document.querySelector("[data-chip=sun]").textContent = "Sun " + sunOf(now).getDate();
  })();
  // The day chip opens the browser's own date picker; the input stays reachable by keyboard.
  $("day").parentNode.addEventListener("click", function (ev) {
    var inp = $("day");
    if (ev.target === inp || typeof inp.showPicker !== "function") return;
    ev.preventDefault();
    try { inp.showPicker(); } catch (e) { inp.focus(); }
  });
  // A filter change is a scene change: old pins fade out, new ones rise from the centre out, petals drift (motion.js).
  function applyFilters() { syncChips(); saveChip(); closeCard(true); stage(700); refreshEvents(true); announce("filter", { chip: state.chip, day: state.day }); }
  document.querySelectorAll("[data-chip]").forEach(function (b) {
    b.addEventListener("click", function () { state.chip = b.getAttribute("data-chip"); state.day = ""; applyFilters(); });
  });
  $("recent").addEventListener("click", function () { state.recent = !state.recent; applyFilters(); });
  $("day").addEventListener("change", function () { state.day = $("day").value; closeMore(); applyFilters(); });
  function moreOpen() { return !!(moreBox && moreBox.classList.contains("open")); }
  function closeMore(focus) {
    if (!moreOpen()) return;
    moreBox.classList.remove("open"); moreBtn.setAttribute("aria-expanded", "false");
    moreBox.style.top = "";
    moreHome.insertBefore(moreBox, moreNext); // back in the row (the row is masked and scrolls, so the open list lives on the body)
    if (focus) moreBtn.focus();
  }
  function openMore() {
    var r = moreBtn.getBoundingClientRect();
    document.body.appendChild(moreBox);
    moreBox.style.top = Math.round(r.bottom + 8) + "px";
    moreBox.classList.add("open"); moreBtn.setAttribute("aria-expanded", "true");
    var f = moreBox.querySelector("[aria-pressed=\"true\"]") || moreBox.querySelector(".chip:not([hidden])"); if (f && f.focus) f.focus();
  }
  if (moreBtn) {
    moreBtn.addEventListener("click", function () { if (moreOpen()) closeMore(); else openMore(); });
    moreBox.addEventListener("click", function (ev) { if (ev.target.closest && ev.target.closest("button.chip")) setTimeout(closeMore, 0); });
    document.addEventListener("click", function (ev) { if (moreOpen() && !moreBox.contains(ev.target) && !moreBtn.contains(ev.target)) closeMore(); }, true);
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && moreOpen()) closeMore(true); });
    phoneChips.addEventListener("change", function () { closeMore(); syncChips(); });
  }
  $("day-clear").addEventListener("click", function () { state.chip = "any"; state.day = ""; applyFilters(); $("day").focus(); });
  $("empty-any").addEventListener("click", function () { state.chip = this.getAttribute("data-next") || "any"; state.day = ""; applyFilters(); });
  $("empty-near").addEventListener("click", function () {
    var it = items[nearestKey];
    if (!it) return;
    if (state.view === "list") setView("map");
    moveMap({ center: lngLat(it.ll), zoom: it.approx ? 9 : 10 });
  });
  window.addEventListener("resize", moveInk);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveInk);

  // ---------- Hawaii ----------
  // The first view fits the contiguous US; one quiet button jumps to Honolulu and back.
  // A small Mattie hops off the button while the map flies.
  var inHawaii = false, hawaiiHas = false;
  // The button only means something over the whole mainland (or in Hawaii, as "Mainland").
  function syncHawaii() {
    var btn = $("hawaii");
    if (btn) btn.hidden = WORLD || !hawaiiHas || !(inHawaii || map.getZoom() < 5);
  }
  // The world button (international lane): the whole world with every shop on it, and back to the United States. It shows on the
  // opening view and while the world is in view; zoomed in on a city it steps aside, like Hawaii.
  var WORLD_VIEW = [[-135, -42], [160, 64]];
  function showWorld() {
    closeCard(true);
    openWorld();
    if (calm()) map.fitBounds(WORLD_VIEW, { padding: 16, animate: false }); else map.fitBounds(WORLD_VIEW, { padding: 16, duration: 1600, curve: 1.3 });
  }
  function setupWorldButton() {
    var b = $("world");
    if (!b) return;
    function sync() { b.hidden = map.getZoom() >= (WORLD ? 4.5 : 5); b.textContent = WORLD ? "United States" : "World"; syncHawaii(); }
    b.addEventListener("click", function () {
      if (!WORLD) { loadWorld(); showWorld(); return; }
      closeCard(true);
      if (calm()) map.fitBounds(HOME, { padding: 16, animate: false }); else map.fitBounds(HOME, { padding: 16, duration: 1400, curve: 1.3 });
    });
    map.on("moveend", sync);
    sync();
  }
  // ux/1206: the same small Mattie walks along the bottom edge while the map flies on Near me or a search (m-walk1 and m-walk2
  // every 180 ms), then hops off when the flight ends. Transform and opacity only; nothing in calm mode.
  var walkI = 0, walkT = 0;
  function walkFace(h, n) { var y = h.querySelector(".hop-y"); if (!y) return; y.innerHTML = ""; y.setAttribute("data-char", n); fillChars(h); }
  function walkEnd() {
    var h = $("hop"); clearInterval(walkI); clearTimeout(walkT); walkI = 0;
    if (!h || !h.classList.contains("walk")) return;
    walkFace(h, "m-excited");
    h.classList.add("off");
    walkT = setTimeout(function () { h.hidden = true; h.className = "hop"; h.style.cssText = ""; }, 620);
  }
  function mattieWalk(dur) {
    var h = $("hop"), mp = $("map-panel");
    if (calm() || !h || !mp || dur < 600) return;
    clearInterval(walkI); clearTimeout(walkT);
    var g = $("list-grip"), pr = mp.getBoundingClientRect(), gr = g && g.getBoundingClientRect();
    var bottom = !wide.matches && gr && gr.top > 0 && gr.top < pr.bottom ? pr.bottom - gr.top + 2 : 10;
    h.className = "hop walk"; h.hidden = false;
    h.style.cssText = "bottom:" + Math.round(bottom) + "px;transition:none;transform:translateX(0)";
    walkFace(h, "m-walk1");
    var k = 0;
    walkI = setInterval(function () { walkFace(h, ++k % 2 ? "m-walk2" : "m-walk1"); }, 180);
    void h.offsetWidth;
    h.style.transition = "transform " + dur + "ms linear";
    h.style.transform = "translateX(" + Math.round(Math.min(pr.width, 600) * 0.5) + "px)";
    map.once("moveend", walkEnd);
    walkT = setTimeout(walkEnd, dur + 400);
  }
  function hop() {
    if (calm()) return;
    var h = $("hop");
    if (h.classList.contains("walk")) return;
    h.hidden = false;
    animOnce(h, "go");
    setTimeout(function () { h.hidden = true; }, 820);
  }
  function setupWhole() {
    map.on("moveend", function () { if (WORLD) { var c = map.getCenter(); if (!outsideUS(c.lng, c.lat)) closeWorld(); } });
    var b = $("whole"), f = $("place-forget");
    if (b) b.addEventListener("click", function () {
      openedFrom = null; closeCard(true);
      if (calm()) map.fitBounds(HOME, { padding: 16, animate: false }); else map.fitBounds(HOME, { padding: 16, duration: 1400, curve: 1.3 });
      syncWhole();
    });
    if (f) f.addEventListener("click", forgetPlace);
    map.on("moveend", syncWhole);
    syncPlaceRow();
  }
  function setupHawaii() {
    var has = state.brands.some(function (b) { return b.data.home_state === "HI"; }) ||
      state.events.some(function (e) { return e.data.state === "HI"; });
    var btn = $("hawaii");
    hawaiiHas = has;
    syncHawaii();
    btn.addEventListener("click", function () {
      closeCard(true);
      inHawaii = !inHawaii;
      hop();
      if (inHawaii) moveMap({ center: HI, zoom: 9 });
      else if (calm()) map.fitBounds(HOME, { padding: 16, animate: false });
      else map.fitBounds(HOME, { padding: 16, duration: 1400, curve: 1.3 });
      btn.textContent = inHawaii ? "Mainland" : "Hawaii";
    });
    map.on("moveend", function () {
      var c = map.getCenter(), now = c.lng < -140 && c.lat < 30;
      if (now !== inHawaii) { inHawaii = now; btn.textContent = now ? "Mainland" : "Hawaii"; }
      syncHawaii();
    });
  }

  // ---------- view toggle ----------
  // how: "user" (the grip or the toggle), "pop" (Back); otherwise a side effect of another action (N7).
  function setView(v, how) {
    var was = state.view;
    state.view = v;
    $("list-grip").setAttribute("aria-expanded", String(v === "list"));
    if (!wide.matches && how !== "pop" && v !== was) { if (v === "list") pushStep("list"); else dropStep("list", how === "user"); }
    document.body.classList.toggle("show-list", v === "list");
    var t = $("view-toggle");
    t.textContent = v === "list" ? "Map" : "List";
    t.setAttribute("aria-pressed", String(v === "list"));
    if (v === "map") setTimeout(function () { map.resize(); }, 0);
    else { renderList(true); hideAlerts(true); } // the alerts row never floats over the list (finding 6); offered again next visit
  }
  $("view-toggle").addEventListener("click", function () { setView(state.view === "list" ? "map" : "list", "user"); });
  $("list-grip").addEventListener("click", function () { if (!wide.matches) setView(state.view === "list" ? "map" : "list", "user"); });
  wide.addEventListener("change", function () { closeCard(true); setView("map"); renderList(false); }); // the list heading is desktop only

  // Status line with Mattie looking surprised (sweat drop), for errors and denied location.
  // N7: one clear next action on each note (act = [label, fn]), and a close button.
  function oops(text, act, pose) {
    var note = $("note");
    note.innerHTML = "<span class=\"oops\" data-char=\"" + (pose || "m-surprised") + "\"></span>";
    fillChars(note);
    var s = document.createElement("span");
    s.className = "note-t";
    s.textContent = text;
    note.appendChild(s);
    if (act) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "note-act"; b.textContent = act[0];
      b.addEventListener("click", function () { note.hidden = true; act[1](); });
      note.appendChild(b);
    }
    var x = document.createElement("button");
    x.type = "button"; x.className = "note-x"; x.setAttribute("aria-label", "Dismiss"); x.textContent = "×";
    x.addEventListener("click", function () { note.hidden = true; });
    note.appendChild(x);
    note.hidden = false;
  }
  function typeZip() { var z = $("zip"); z.focus(); z.select(); }
  // Offline: Mattie naps and says so; the map and the last data stay usable (sw.js keeps them).
  window.addEventListener("offline", function () { oops("You are offline. Showing the pop-ups you saw last.", null, "m-sleepy"); });
  window.addEventListener("online", function () { var n = $("note"); if (/offline/.test(n.textContent)) n.hidden = true; });
  if (navigator.onLine === false) setTimeout(function () { oops("You are offline. Showing the pop-ups you saw last.", null, "m-sleepy"); }, 0);

  // ---------- near me and zip ----------
  // One "you are here" marker: a dot for Near me, Chasen for a zip. Each clears the other.
  var youMarker = null, ZIP_KEY = "matchamap.zip";
  // The remembered place (Steven, 2026-11-23, "make the site remember ur location when u share it for when u revisit"):
  // site/place.js keeps one place in localStorage, no account: where Near me, a zip, a city search or a city page landed,
  // at the zoom the visitor had when the move ended. A shared link stores its view only while nothing is remembered.
  // The next visit opens there (openRemembered) with a Whole map button; Forget is in the Show sheet (syncPlaceRow).
  var PL = window.MatchaPlace, openedFrom = null;
  function rememberHere(how, label) {
    if (!PL) return;
    try {
      var c = map.getCenter(), z = map.getZoom();
      if (!c || !isFinite(c.lat) || !isFinite(c.lng) || !isFinite(z)) return;
      PL.write(localStorage, { lat: c.lat, lng: c.lng, zoom: z, label: label || "", how: how, at: Date.now() });
    } catch (e) { /* storage is optional */ }
    syncPlaceRow();
  }
  // after the move that is about to start ends (a flight on the real map, at once on the stand-in)
  function rememberSoon(how, label) { if (PL) map.once("moveend", function () { rememberHere(how, label); }); }
  function syncPlaceRow() {
    var row = $("sp-place-row"), h = $("sp-place"), saved = null;
    if (!row || !h) return;
    try { saved = PL && PL.read(localStorage); } catch (e) { saved = null; }
    row.hidden = h.hidden = !saved;
    if (saved) $("sp-place-l").textContent = "Opens on " + PL.describe(saved) + " next time";
  }
  function forgetPlace() {
    try { if (PL) PL.clear(localStorage); localStorage.removeItem(ZIP_KEY); } catch (e) { /* nothing to forget */ }
    openedFrom = null;
    syncPlaceRow(); syncWhole();
    say("Forgotten. Next time the map opens on the whole country.");
  }
  // "Whole map": shown while the visit opened on the remembered place and the view is still a local one
  function syncWhole() { var b = $("whole"); if (b) b.hidden = !openedFrom || map.getZoom() < 5 || inHawaii; }
  function placeYou(ll, zip) {
    state.userLoc = ll;
    if (youMarker) youMarker.remove();
    var el = document.createElement("span");
    el.className = "you" + (zip ? " you-zip" : "");
    el.innerHTML = "<span class=\"ring\"></span><span class=\"ring r2\"></span>" + (zip ? "" : "<span class=\"you-dot\"></span>");
    if (zip) el.appendChild(drawChar("c-chasen", "you-chasen"));
    var add = function () { youMarker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(lngLat(ll)).addTo(map); };
    if (map.isPre) map.once("load", add); else add(); // a deep link lands before the real map exists (N9: ?city= threw and showed "Could not load pop-ups")
    el.style.zIndex = "0"; // under the pins and the city's dashed ring, never over them
    syncPlace();
    return el;
  }
  function clearYou() {
    if (youMarker) { youMarker.remove(); youMarker = null; }
    state.userLoc = null; state.zip = ""; state.feed = null;
    syncPlace();
    try { localStorage.removeItem(ZIP_KEY); if (PL) PL.clear(localStorage); } catch (e) { /* ignore */ }
    syncPlaceRow();
  }
  $("near").addEventListener("click", function () {
    var note = $("note");
    if (!navigator.geolocation) { oops("No location, no problem. Type a zip or a city.", ["Enter a zip", typeZip]); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      note.hidden = true;
      clearYou();
      $("zip").value = ""; $("zip").removeAttribute("title");
      var el = placeYou([pos.coords.latitude, pos.coords.longitude], false);
      $("near").setAttribute("aria-pressed", "true");
      if (state.view === "list") setView("map");
      var town = cityNear(state.userLoc);
      moveMap({ center: lngLat(state.userLoc), zoom: 10 }, function () { animOnce(el, "ping"); renderList(true); rememberHere("near", town ? town[0] + ", " + town[1] : "near you"); nearStrip(); alertsSoon(town); }, true);
    }, function () {
      oops("No location, no problem. Type a zip or a city.", ["Enter a zip", typeZip]);
    }, { timeout: 10000, maximumAge: 300000 });
  });

  var zipsP = null;
  function loadZips() {
    if (!zipsP) {
      var ld = $("loading"), boot = !ld.hidden; // a ?q= zip on the first load: the boot loader is still up and waits for the map
      ld.hidden = false;
      var drop = function () { if (!boot) ld.hidden = true; };
      zipsP = fetch("data/zips.json").then(function (r) { if (!r.ok) throw new Error("zips"); return r.json(); }).then(function (z) { drop(); return z; }, function (err) { drop(); zipsP = null; throw err; });
    }
    return zipsP;
  }
  var zipErrT = null;
  function zipError(text) {
    var inp = $("zip"), er = $("zip-err");
    er.textContent = text || "Hmm, that zip is shy";
    var r = inp.getBoundingClientRect();
    er.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 150)) + "px";
    er.style.top = (r.bottom + 6) + "px";
    er.hidden = false;
    animOnce(inp, "shake");
    clearTimeout(zipErrT);
    zipErrT = setTimeout(function () { er.hidden = true; }, 3000);
  }
  // Land on a point for a zip or a city: Chasen, the label under the filters, the list sorted by distance. quiet: a return visit.
  function landAt(c, label, zip, quiet, how, zoom) {
    $("zip-err").hidden = true;
    closeCard(true);
    clearYou();
    state.zip = zip;
    $("zip").value = fieldWord(label);
    $("zip").title = label;
    var el = placeYou([c[0], c[1]], true);
    cityFeed(label);
    if (zip) { try { localStorage.setItem(ZIP_KEY, zip); } catch (e) { /* ignore */ } }
    if (state.view === "list") setView("map");
    var opts = { center: lngLat(state.userLoc), zoom: isFinite(zoom) && zoom ? zoom : 10 };
    if (!quiet && !(isFinite(zoom) && zoom) && how !== "page") opts = landFrame(c) || opts;
    if (quiet) { map.jumpTo(opts); animOnce(el, "ping"); renderList(false); }
    else moveMap(opts, function () { animOnce(el, "ping"); announce("land", { label: label }); renderList(true); rememberHere(how || (zip ? "zip" : "city"), label); alertsSoon(cityNear(state.userLoc)); }, true);
  }
  // A typed zip or city (or ?q=) frames its pop-ups (design wave 2, finding 24; wave 3, finding 3). Wave 2 fitted the landing
  // point too, so a zip in Manhattan framed Bayonne and pushed the pop-ups to the map's right edge, some cut off. Now: the 8
  // nearest upcoming placed pop-ups within 15 mi, minus outliers (kept: within max(3 mi, 2 x the median distance)); with 3 or
  // more only they are fitted, with fewer the landing point joins them. Every kept pin's box ends up 24 px inside the map's
  // sides and 56 px below the chrome (the pin stands above its point: its measured height is added on top), and above the
  // peek on a phone. Fewer than 2 nearby: zoom 11 on the point. Never on a return visit (quiet), a city page's link ("page"),
  // a shared ?at= view or a set zoom: those keep their view.
  function landFrame(c) {
    var near = visibleEvents(false).filter(function (it) { return it.data.status !== "past" && it.ll && !it.approx; })
      .map(function (it) { return { ll: it.ll, d: miles(c, it.ll) }; })
      .filter(function (x) { return x.d <= 15; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 8);
    if (near.length < 2) return { center: lngLat(c), zoom: 11 };
    var keep = keepNear(near), pts = keep.map(function (x) { return x.ll; });
    if (keep.length < 3) pts.push(c);
    try {
      // the panel's box, not the map's: the opening scales the map to .96 while a ?q= link lands
      var el = map.getContainer(), cr = (el.parentNode || el).getBoundingClientRect(), pad = map.getPadding() || {}, top = 0;
      // the chrome over the map's top that the map's padding does not already hold (the header and the filters; on a phone the
      // padding stops at the chips' row, a few px above the filters' bottom edge)
      document.querySelectorAll(".bar, .filters").forEach(function (b) {
        var r = b.getBoundingClientRect();
        if (r.height && r.right > cr.left + 8 && r.left < cr.right && r.bottom < cr.top + cr.height / 2) top = Math.max(top, r.bottom - cr.top);
      });
      var pin = pinBox();
      var cam = frameCam(pts, { w: el.clientWidth, h: el.clientHeight, pad: pad, top: Math.max(0, top - (pad.top || 0)) + 56 + pin.h, bottom: 24,
        side: 24 + Math.ceil(pin.w / 2) + 8, minZ: 9, maxZ: 13 });
      return cam ? { center: cam.center, zoom: cam.zoom } : { center: lngLat(keep[0].ll), zoom: 11 };
    } catch (e) { return { center: lngLat(keep[0].ll), zoom: 11 }; }
  }
  // The size of a pop-up pin standing above its point, from one on the map (bottom-anchored), else the 46 px ticket and its date pill.
  function pinBox() {
    var mk = document.querySelector(".mk.mk-ev.maplibregl-marker-anchor-bottom"), pn = mk && mk.querySelector(".pn");
    if (pn) { var a = mk.getBoundingClientRect(), b = pn.getBoundingClientRect(); if (b.height > 20 && a.bottom - b.top < 120) return { w: b.width, h: Math.ceil(a.bottom - b.top) }; }
    return { w: 46, h: 60 };
  }
  // ---------- landing frame (pure; test/land-frame.test.js runs this block) ----------
  // near: [{ ll, d }] sorted by distance. Outliers go: kept are those within max(3 mi, 2 x the median distance). Never empty:
  // the nearest always passes (its distance is at most the median).
  function keepNear(near) {
    var med = near[Math.floor((near.length - 1) / 2)].d, lim = Math.max(3, 2 * med);
    var keep = near.filter(function (x) { return x.d <= lim; });
    return keep.length ? keep : near.slice(0, 1);
  }
  // pts: [[lat, lng]] pin points. v: { w, h, pad: the map's own padding, top, bottom, side: room each point needs inside the
  // padded map, minZ, maxZ }. The zoom that fits the points in the room, then the centre that puts the points' middle in the
  // middle of the room (the map centres its centre in the padded part, so the room's offset from that is moved out). A zoom
  // clamped up to minZ cannot fit: it steps out by 0.3 until every point is in its room, three steps at most.
  function frameCam(pts, v) {
    if (!pts.length || !(v.w > 1) || !(v.h > 1)) return null;
    var X = function (lng) { return (lng + 180) / 360; };
    var Y = function (lat) { var s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
    var p = v.pad || {}, pl = p.left || 0, pr = p.right || 0, pt = p.top || 0, pb = p.bottom || 0;
    var L = pl + v.side, R = v.w - pr - v.side, T = pt + v.top, B = v.h - pb - v.bottom;
    if (R - L < 40 || B - T < 40) return null;
    var xs = pts.map(function (q) { return X(q[1]); }), ys = pts.map(function (q) { return Y(q[0]); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var z = Math.log2(Math.min((R - L) / Math.max(1e-12, (x1 - x0) * 512), (B - T) / Math.max(1e-12, (y1 - y0) * 512)));
    z = Math.max(v.minZ, Math.min(v.maxZ, z));
    var mx = (pl + v.w - pr) / 2, my = (pt + v.h - pb) / 2, cam = null;
    for (var i = 0; i < 4; i++) {
      var ws = 512 * Math.pow(2, z), cx = (x0 + x1) / 2 - ((L + R) / 2 - mx) / ws, cy = (y0 + y1) / 2 - ((T + B) / 2 - my) / ws;
      cam = { center: [cx * 360 - 180, 360 / Math.PI * Math.atan(Math.exp((1 - 2 * cy) * Math.PI)) - 90], zoom: z };
      var ok = xs.every(function (x, k) { var sx = (x - cx) * ws + mx, sy = (ys[k] - cy) * ws + my; return sx >= L - 0.5 && sx <= R + 0.5 && sy >= T - 0.5 && sy <= B + 0.5; });
      if (ok) break;
      z -= 0.3;
    }
    return cam;
  }
  // ---------- end of the landing frame ----------
  // A landed city's calendar feed (/feeds/<city>-<st>.ics, written by npm run feeds), when there is one (N7).
  var feedsP = null, feedLabel = "";
  function cityFeed(label) {
    var m = /^(.+), ([A-Z]{2})$/.exec(label || "");
    feedLabel = label;
    if (!m) return;
    var key = m[1].toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + m[2].toLowerCase();
    if (!feedsP) feedsP = fetch("feeds/index.json").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    feedsP.then(function (ix) {
      var u = ix && ix.cities && ix.cities[key];
      if (!u || feedLabel !== label || !state.userLoc) return;
      state.feed = { url: u, name: m[1] };
      renderList(false);
    });
  }
  // Fly to a zip's centroid. quiet: a return visit, so no error and the map jumps there.
  function goZip(zip, quiet, zoom) {
    if (!/^\d{5}$/.test(zip)) { if (!quiet) zipError("Hmm, that zip is shy"); return; }
    loadZips().then(function (z) {
      var c = Object.prototype.hasOwnProperty.call(z, zip) ? z[zip] : null;
      if (!c || !isFinite(c[0]) || !isFinite(c[1])) {
        if (!quiet) zipError("Hmm, that zip is shy"); else { try { localStorage.removeItem(ZIP_KEY); } catch (e) { /* ignore */ } }
        return;
      }
      var town = cityNear(c, zip);
      landAt(c, (town ? town[0] + ", " + town[1] + " " : "") + zip, zip, quiet, "zip", zoom);
    }).catch(function () { if (!quiet) zipError("Zip list did not load"); });
  }
  // A city of window.CITY_LIST (biggest first): "Raleigh", "Raleigh NC" or "Raleigh, NC". The biggest city of a shared name wins.
  var plain = function (s) { return String(s).toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim(); };
  function findListed(q) {
    var list = window.CITY_LIST || [], m = /^(.+?)[,\s]+([A-Za-z]{2})$/.exec(q.trim());
    var tries = m ? [[plain(m[1]), m[2].toUpperCase()], [plain(q), ""]] : [[plain(q), ""]];
    for (var t = 0; t < tries.length; t++) {
      for (var i = 0; i < list.length; i++) if (plain(list[i][0]) === tries[t][0] && (!tries[t][1] || list[i][1] === tries[t][1])) return list[i];
    }
    return null;
  }
  function goCity(q) {
    var c = findListed(q);
    if (!c) { // not a US city: the cities outside the US that have shops (data/world.json, written by tools/gen-world-pages.js)
      loadWorld().then(function (w) { var wc = findWorldCity(w, q); if (wc) landWorld(wc); else zipError("No such zip or city"); });
      return;
    }
    landAt([c[2], c[3]], c[0] + ", " + c[1], "", false);
  }
  // Outside the US (international lane, rung 3): the countries and cities that have shops, for ?world=<cc>/<slug>, the place box and the home links.
  var worldP = null;
  function loadWorld() {
    if (!worldP) worldP = fetch("data/world.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return worldP;
  }
  function foldName(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
  // "london", "london, gb", "london, united kingdom"; the city with the most shops wins a shared name
  function findWorldCity(w, q) {
    if (!w) return null;
    var parts = String(q || "").split(","), name = foldName(parts[0]), tail = foldName(parts.slice(1).join(" "));
    if (!name) return null;
    var cname = {}; (w.countries || []).forEach(function (k) { cname[k.cc] = foldName(k.name); });
    var hits = (w.cities || []).filter(function (c) { return foldName(c.name) === name && (!tail || tail === c.cc.toLowerCase() || tail === cname[c.cc]); });
    return hits[0] || null;
  }
  function landWorld(c) {
    openWorld();
    landAt([c.lat, c.lng], c.name + ", " + c.cc, "", false, "city", 11);
  }
  // ?world=gb/london centres on that city, ?world=gb shows the whole country
  function openWorldLink(v) {
    if (String(v).toLowerCase() === "all") { showWorld(); return; } // ?world=all: the whole world
    var m =/^([a-z]{2})(?:\/([a-z0-9-]{1,60}))?$/.exec(String(v || "").toLowerCase());
    if (!m) return;
    loadWorld().then(function (w) {
      if (!w) return;
      var cc = m[1].toUpperCase();
      if (m[2]) {
        var c = (w.cities || []).filter(function (x) { return x.cc === cc && x.slug === m[2]; })[0];
        if (c) { rememberSoon("link", c.name); landWorld(c); }
      } else {
        var k = (w.countries || []).filter(function (x) { return x.cc === cc; })[0];
        if (!k) return;
        openWorld(); closeCard(true);
        map.fitBounds([[k.bbox[0], k.bbox[1]], [k.bbox[2], k.bbox[3]]], { padding: 40, maxZoom: 7, duration: calm() ? 0 : 1400 });
      }
    });
  }
  // The input takes a zip or a city; the datalist of listed cities (biggest first) is filled on the first focus.
  function goPlace(v) { var z = /(?:^|\s)(\d{5})\s*$/.exec(v); if (z) goZip(z[1], false); else if (v.trim()) goCity(v); }
  $("zip").addEventListener("focus", function () {
    var dl = $("citylist");
    if (dl.firstChild || !window.CITY_LIST) return;
    var frag = document.createDocumentFragment();
    window.CITY_LIST.forEach(function (c) { var o = document.createElement("option"); o.value = c[0] + ", " + c[1]; frag.appendChild(o); });
    dl.appendChild(frag);
  });
  $("zip").addEventListener("input", function () { if (/^\d/.test(this.value)) this.value = this.value.replace(/\D/g, "").slice(0, 5); });
  $("zip").addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); goPlace(this.value); } });
  $("zip-go").addEventListener("click", function () { goPlace($("zip").value); });
  // The place box carries its own clear button (the separate "Near ..." strip is gone).
  function syncPlace() {
    $("zip-clear").hidden = !state.userLoc;
    if (!state.userLoc) $("near").setAttribute("aria-pressed", "false");
  }
  $("zip-clear").addEventListener("click", function () { clearYou(); $("zip").value = ""; $("zip").removeAttribute("title"); renderList(true); $("zip").focus(); });
  // The listed city a point belongs to, within 30 miles (design wave 2, finding 9). Nearest centre alone named 10001 (a
  // centroid rounded into the Hudson) "Union City, NJ": a zip keeps to its own state (the first three digits, USPS ranges),
  // and distance is weighed by size, dist / (1 + log10(pop)), so a big city's edge beats a small town's middle.
  var ZIP3 = [[5, "NY"], [6, ""], [10, "MA"], [28, "RI"], [30, "NH"], [39, "ME"], [50, "VT"], [55, "MA"], [56, "VT"], [60, "CT"], [70, "NJ"], [90, ""],
    [100, "NY"], [150, "PA"], [197, "DE"], [200, "DC"], [201, "VA"], [202, "DC"], [206, "MD"], [220, "VA"], [247, "WV"], [270, "NC"], [290, "SC"],
    [300, "GA"], [320, "FL"], [340, ""], [342, "FL"], [350, "AL"], [370, "TN"], [386, "MS"], [398, "GA"], [400, "KY"], [430, "OH"], [460, "IN"], [480, "MI"],
    [500, "IA"], [530, "WI"], [550, "MN"], [569, "DC"], [570, "SD"], [580, "ND"], [590, "MT"], [600, "IL"], [630, "MO"], [660, "KS"], [680, "NE"],
    [700, "LA"], [716, "AR"], [730, "OK"], [733, "TX"], [734, "OK"], [750, "TX"], [800, "CO"], [820, "WY"], [832, "ID"], [840, "UT"], [850, "AZ"],
    [870, "NM"], [885, "TX"], [889, "NV"], [900, "CA"], [962, ""], [967, "HI"], [969, ""], [970, "OR"], [980, "WA"], [995, "AK"]];
  function zipState(zip) {
    var p = /^\d{5}$/.test(zip || "") ? +zip.slice(0, 3) : -1, st = "";
    for (var i = 0; i < ZIP3.length && ZIP3[i][0] <= p; i++) st = ZIP3[i][1];
    return st;
  }
  function cityNear(ll, zip) {
    var list = window.CITY_LIST || [], st = zipState(zip);
    var pick = function (only) {
      var best = null, bs = Infinity;
      for (var i = 0; i < list.length; i++) {
        if (only && list[i][1] !== only) continue;
        var d = miles(ll, [list[i][2], list[i][3]]);
        if (d >= 30) continue;
        var s = d / (1 + Math.log10(Math.max(1, +list[i][4] || 1)));
        if (s < bs) { bs = s; best = list[i]; }
      }
      return best;
    };
    return (st && pick(st)) || pick("");
  }
  // The search field shows the town alone ("New York"): at 390 px the field has room for about nine letters beside its
  // buttons. The whole label ("New York, NY 10001") is its title and the Show menu's "Next visit" line.
  function fieldWord(label) { return String(label || "").replace(/\s+\d{5}$/, "").replace(/,\s*[A-Z]{2}$/, "") || String(label || ""); }

  // ---------- show: which kinds and categories ----------
  var showBtn = $("show-btn"), showPop = $("show-pop");
  function syncShow() {
    var vn = viewNow();
    showPop.querySelectorAll("[data-view]").forEach(function (i) { i.checked = i.getAttribute("data-view") === vn; });
    $("show-un").checked = !!show.un;
    $("show-br").checked = !!show.b;
    $("show-ch").checked = !!show.ch;
    $("show-shops").checked = shopsOn;
    $("show-serves").checked = servesOn;
    showPop.querySelectorAll("[data-kind]").forEach(function (i) { i.checked = !!show.k[i.getAttribute("data-kind")]; });
    showPop.querySelectorAll("[data-cat]").forEach(function (i) { i.checked = !!show.c[i.getAttribute("data-cat")]; });
    var n = showDiff(), badge = $("show-n");
    badge.hidden = n === 0;
    badge.textContent = " · " + n;
    showBtn.setAttribute("aria-label", n === 0 ? "Show" : "Show, " + n + " changed");
  }
  function placeShow() {
    var r = showBtn.getBoundingClientRect(), w = showPop.offsetWidth || 260;
    showPop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    showPop.style.top = (r.bottom + 6) + "px";
  }
  // More filters opens closed, unless a choice inside it differs from the default (so the visitor sees why)
  function openShow() { syncPlaceRow(); $("sp-more").open = moreDiff() > 0; showPop.hidden = false; showBtn.setAttribute("aria-expanded", "true"); placeShow(); animOnce(showPop, "pop-in"); }
  function closeShow(back) {
    if (showPop.hidden) return;
    showPop.hidden = true; showBtn.setAttribute("aria-expanded", "false");
    if (back) showBtn.focus();
  }
  showBtn.addEventListener("click", function () { if (showPop.hidden) openShow(); else closeShow(); });
  // Reset: back to FILTER_DEFAULT (the "Everything" view), which counts as the visitor's answer to the first-open card.
  $("show-reset").addEventListener("click", function () {
    show = freshShow();
    shopsOn = FILTER_DEFAULT.shops; servesOn = FILTER_DEFAULT.serves;
    try { localStorage.removeItem(SHOW_KEY); localStorage.removeItem(SHOPS_KEY); localStorage.removeItem(SERVES_KEY); localStorage.setItem(VIEW_KEY, "all"); } catch (e) { /* ignore */ }
    syncShow(); closeCard(true); refreshEvents(true);
  });
  // Every change here is saved on this device (saveLayers), and answers the first-open card for good.
  showPop.addEventListener("change", function (ev) {
    var t = ev.target, k = t.getAttribute("data-kind"), c = t.getAttribute("data-cat"), v = t.getAttribute("data-view");
    if (v) pickView(v);
    if (t.id === "show-shops") shopsOn = t.checked;
    if (t.id === "show-serves") servesOn = t.checked;
    if (t.id === "show-un") show.un = t.checked;
    if (t.id === "show-br") show.b = t.checked;
    if (t.id === "show-ch") show.ch = t.checked;
    if (k) { if (t.checked) show.k[k] = true; else delete show.k[k]; }
    if (c) { if (t.checked) show.c[c] = true; else delete show.c[c]; }
    saveLayers();
    syncShow();
    syncChips(); // the "shops are faded" line follows the Shops switch
    closeCard(true);
    refreshEvents(true);
  });
  document.addEventListener("pointerdown", function (ev) {
    if (showPop.hidden || showPop.contains(ev.target) || showBtn.contains(ev.target)) return;
    closeShow();
  });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !showPop.hidden) { ev.stopPropagation(); closeShow(true); } }, true);
  window.addEventListener("resize", function () { if (!showPop.hidden) placeShow(); });
  document.querySelectorAll(".filters, .frow1").forEach(function (f) { f.addEventListener("scroll", function () { closeShow(); }); });
  syncShow();

  // ---------- the first-open card: what the map shows (Steven, 2026-12-04) ----------
  // "when the user first opens the map it should ask them what they want to see in a tutorial like prompt - that should
  // then save to the users device". One card on a visitor's first open, once the intro has ended and the map has settled,
  // before anything else asks: never over an open card, the Show menu, the open list, a tour or a link to one item (that
  // visit keeps the default; the card asks on the next one). A native modal dialog (focus stays inside, Escape closes, the
  // page behind is inert), named by its title. Three views (VIEWS) and Decide later: a view is saved on this device
  // (saveLayers, VIEW_KEY) and the card never comes again here; Decide later, Escape or a tap outside keep the default and
  // ask again on the next visit (VIEW_LATER lasts this tab's session). Show changes the view at any time. Nothing is sent
  // anywhere: no account, no cookie, no beacon. ?view=1 shows it at once, answered or not, for review. A browser under
  // automation (navigator.webdriver: the site's own gates and screenshot tools in headless Chrome) never gets it otherwise,
  // since a modal card would leave the page behind it inert. It replaces the 2026-12-01 Mattie nudge to the filters.
  var viewDlg = $("view-pick"), viewT = 0, VIEW_WAIT = 1200, VIEW_LATER = "matchamap.viewlater", viewForce = params.get("view") === "1", viewOpener = null;
  var viewOff = !!(params.get("event") || params.get("shop") || params.get("brand") || params.get("plan") || navigator.webdriver);
  function viewAnswered() { try { return !!localStorage.getItem(VIEW_KEY) || !!sessionStorage.getItem(VIEW_LATER); } catch (e) { return true; } } // no storage: it could not stay answered, so never
  function viewBlocked() {
    return !viewDlg || viewDlg.open || (!viewForce && (viewOff || viewAnswered())) || !!openKey || !!tour || !introDone || !showPop.hidden || state.view === "list" || document.body.classList.contains("show-list");
  }
  // After the map settles, and again when the intro ends (the map can settle while the intro still runs).
  function scheduleView() {
    clearTimeout(viewT);
    if (viewBlocked()) return;
    viewT = setTimeout(function () { if (!viewBlocked()) openViewCard(); }, viewForce ? 300 : VIEW_WAIT);
  }
  function openViewCard() {
    fillChars(viewDlg);
    viewOpener = document.activeElement;
    viewDlg.showModal();
    var vm = viewDlg.querySelector(".vp-m svg"); if (vm) setTimeout(function () { animOnce(vm, "wave"); }, 300); // Mattie waves once as the card appears (ux/1206)
    var usual = viewDlg.querySelector("[data-pick=\"all\"]");
    if (usual) usual.focus();
    viewForce = false;
  }
  if (viewDlg) {
    viewDlg.addEventListener("click", function (ev) {
      if (ev.target === viewDlg) { viewDlg.close(); return; } // a tap outside the card: decide later
      var b = ev.target.closest && ev.target.closest("[data-pick]"), k = b && b.getAttribute("data-pick");
      if (!k) return;
      if (VIEWS[k]) { pickView(k); syncShow(); stage(700); refreshEvents(true); }
      viewDlg.close();
    });
    viewDlg.addEventListener("close", function () {
      try { if (!localStorage.getItem(VIEW_KEY)) sessionStorage.setItem(VIEW_LATER, "1"); } catch (e) { /* not asked again this visit anyway */ }
      if (viewOpener && viewOpener.focus && document.body.contains(viewOpener)) viewOpener.focus();
      viewOpener = null;
    });
    map.on("idle", scheduleView);
    map.on("movestart", function () { clearTimeout(viewT); });
  }

  // ---------- about ----------
  var about = $("about"), aboutOpener = null;
  $("about-btn").addEventListener("click", function () { aboutOpener = document.activeElement; about.showModal(); $("about-close").focus(); });
  $("about-close").addEventListener("click", function () { about.close(); });
  about.addEventListener("click", function (e) { if (e.target === about) about.close(); });
  about.addEventListener("close", function () { if (aboutOpener) aboutOpener.focus(); });

  // ---------- theme crossfade ----------
  // Light by default; the header button turns dark on and off and remembers it (theme.js reads it first).
  var themeBtn = $("theme-btn"), themeMeta = document.querySelector("meta[name=theme-color]");
  function syncThemeBtn() {
    themeBtn.setAttribute("aria-pressed", String(isDark()));
    themeMeta.setAttribute("content", isDark() ? "#17211A" : "#FBF6EA");
  }
  syncThemeBtn();
  themeBtn.addEventListener("click", function () { if (window.MatchaMotion) window.MatchaMotion.theme(flipTheme); else flipTheme(); }); // motion.js: the View Transition reveal (design A6)
  function flipTheme() {
    var dark = !isDark();
    if (dark) document.documentElement.setAttribute("data-theme", "dark"); else document.documentElement.removeAttribute("data-theme");
    try { localStorage.setItem("matchamap.theme", dark ? "dark" : "light"); } catch (e) { /* ignore */ }
    syncThemeBtn();
    var f = $("mapfade");
    f.classList.add("on");
    twirl();
    setTimeout(function () {
      map.setStyle(styleUrl(), { diff: false });
      map.once("idle", function () { f.classList.remove("on"); });
    }, 250);
  }

  // ---------- header Mattie: blink, breathe, glance ----------
  var hdr = $("hdr-mattie");
  function blinkLoop() {
    setTimeout(function () {
      var svg = hdr.querySelector("svg");
      if (svg && !calm() && !document.hidden) animOnce(svg, "blink");
      var dc = document.querySelector(".ph-drawn svg.dc");
      if (dc && !calm() && !document.hidden) animOnce(dc, "blink");
      blinkLoop();
    }, 4000 + Math.random() * 3000);
  }
  var lookRaf = 0, lookX = 0, lookY = 0;
  // The header Mattie looks toward the selected pin while its card is open (rung 35), on phones too.
  function lookAt(x, y) {
    var g = hdr.querySelector(".m-look");
    if (!g) return;
    if (calm() || x == null) { g.style.transform = ""; return; }
    var r = hdr.getBoundingClientRect(), dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
    var d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(d / 240, 1) * 2;
    g.style.transform = "translate(" + (dx / d * k).toFixed(2) + "px," + (dy / d * k * 0.7).toFixed(2) + "px)";
  }
  var watchRaf = 0;
  function watchPin() {
    var rec = openKey && live[openKey];
    if (!rec) { lookAt(null); return; }
    var b = rec.el.getBoundingClientRect();
    lookAt(b.left + b.width / 2, b.top + b.height / 2);
  }
  map.on("move", function () { if (openKey && !watchRaf) watchRaf = requestAnimationFrame(function () { watchRaf = 0; watchPin(); }); });
  function onPointer(ev) {
    if (openKey) return;
    lookX = ev.clientX; lookY = ev.clientY;
    if (lookRaf) return;
    lookRaf = requestAnimationFrame(function () {
      lookRaf = 0;
      var g = hdr.querySelector(".m-look");
      if (!g || calm()) return;
      var r = hdr.getBoundingClientRect(), dx = lookX - (r.left + r.width / 2), dy = lookY - (r.top + r.height / 2);
      var d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(d / 240, 1) * 2;
      g.style.transform = "translate(" + (dx / d * k).toFixed(2) + "px," + (dy / d * k * 0.7).toFixed(2) + "px)";
    });
  }
  if (fineQ.matches) document.addEventListener("pointermove", onPointer, { passive: true });

  function twirl() { var s = $("chasen").querySelector("svg"); if (s) animOnce(s, "twirl"); }

  // ---------- opening moment (N7) ----------
  // First visit in a session: the map settles in (a fade and a slight zoom), Mattie hops into his disc and the pins drop
  // in a wave from the centre out, with one puff of petals. About 1.1 s (at most 1.5 s) from the first map
  // frame; any tap, key or wheel skips it; sessionStorage keeps it from replaying. Repeat visits and calm mode: a fade.
  var SEEN = "matchamap.opened", rootEl = document.documentElement;
  var firstVisit = params.get("intro") === "1";
  try { firstVisit = firstVisit || !sessionStorage.getItem(SEEN); } catch (e) { firstVisit = false; }
  var opening = firstVisit && !calm(), introDone = false, introStarted = false, introTimers = [];
  rootEl.classList.add(opening ? "opening" : "fadein");
  var SKIPS = ["pointerdown", "keydown", "wheel", "touchstart"];
  function endIntro() {
    if (introDone) return;
    introDone = true;
    introTimers.forEach(clearTimeout);
    SKIPS.forEach(function (t) { window.removeEventListener(t, skipNow, true); });
    try { sessionStorage.setItem(SEEN, "1"); } catch (e) { /* ignore */ }
    rootEl.classList.add("open-go");
    rootEl.classList.remove("opening", "fadein");
    setTimeout(function () { rootEl.classList.remove("open-go"); }, 700);
    scheduleView(); // the map may have settled while the intro still ran
  }
  function skipNow() {
    if (window.MatchaFX) window.MatchaFX.stop();
    rootEl.classList.add("open-skip");
    setTimeout(function () { rootEl.classList.remove("open-skip"); }, 60);
    endIntro();
  }
  function playIntro() {
    if (introDone || introStarted) return;
    introStarted = true;
    rootEl.classList.add("open-go");
    if (!opening) { introTimers.push(setTimeout(endIntro, 320)); return; }
    SKIPS.forEach(function (t) { window.addEventListener(t, skipNow, { capture: true, passive: true }); });
    stage(1300, "open");
    Object.keys(live).forEach(function (id) { entrance(live[id], "pop"); });
    // The camera eases in a touch: shell.css scales the map up from .9 as it fades in. It was a map zoom of 0.35 over
    // 0.9 s, which redrew the map every frame on the main thread while the pins dropped in (speed pass, 2026-11-29).
    introTimers.push(setTimeout(function () {
      var m = hdr.getBoundingClientRect();
      if (window.MatchaFX && m.width) window.MatchaFX.burst(m.left + m.width / 2, m.top + m.height / 2, { n: 9, kind: "petal", spread: 1 });
    }, 420));
    // motion.js says when the last pin has risen (mm:intro-settled, about 1.1 s; design wave 2, finding 17): the opening
    // ends there. The 1.5 s timer stays as the failsafe for a page without motion.js or a pin that never rises.
    document.addEventListener("mm:intro-settled", endIntro, { once: true });
    introTimers.push(setTimeout(endIntro, 1500));
  }
  // The opening starts on the map's first full frame, or 1.2 s after the map is made whatever happens (makeMap).
  map.once("load", function () { setTimeout(playIntro, 40); });
  // Test switch: ?intro=1 replays the opening.

  // ---------- deep links (?q= ?city= ?event= ?brand=; parsing lives in deeplink.js) ----------
  (function () { // the home page is the only canonical address, whatever the query string
    var l = document.querySelector("link[rel=canonical]");
    if (!l) { l = document.createElement("link"); l.rel = "canonical"; document.head.appendChild(l); }
    l.href = (l.href || location.origin + "/").split(/[?#]/)[0];
  })();
  function brandKeyOf(h) {
    for (var i = 0; i < state.brands.length; i++) {
      var d = state.brands[i].data;
      if (String(d.instagram || "").replace(/^@/, "").toLowerCase() === h || d.id === h) return state.brands[i].key;
    }
    for (var j = 0; j < state.events.length; j++) if (String(state.events[j].data.handle || "").toLowerCase() === h) return state.events[j].key;
    return "";
  }
  // A link to one pop-up (or brand) that the saved Show or date choices hide: they widen for this visit, so the list
  // beside its card has it, and one quiet line says so with an undo. Nothing is saved (N7c).
  function widenFor(key) {
    var it = items[key];
    if (it && it.kind === "s") { widenShop(it); return; }
    if (it && it.kind === "b") widenBrandPins(false); // a brand link: its pin stands under its card
    if (!it || (it.kind !== "e" && it.kind !== "b")) return;
    var e = it.data, ev = it.kind === "e";
    if (e.status === "cancelled" || (ev ? visibleEvents() : visibleBrands()).indexOf(it) >= 0) return;
    var was = { chip: state.chip, day: state.day, recent: state.recent, only: state.only, show: JSON.stringify(show) };
    var dates = false, kinds = false;
    state.only = null;
    var past = ev && e.status === "past";
    if (ev ? (past ? state.day || state.chip !== "any" : !matchesChip(e)) : dated()) { state.chip = "any"; state.day = ""; dates = true; }
    if (past && !state.recent) { state.recent = true; dates = true; }
    if (!passesShow(e)) {
      var k = showKind(e);
      show.k[k] = true; show.c[e.category || "matcha"] = true; kinds = true;
    }
    if (ev && !show.un && unplaced(e)) { show.un = true; kinds = true; }
    syncChips(); syncShow(); refreshEvents(false);
    var what = dates && kinds ? "every date and kind" : dates ? (past ? "recent pop-ups" : "every date") : "every kind";
    oops("Showing " + what + " for this link.", ["Undo", function () {
      state.chip = was.chip; state.day = was.day; state.recent = was.recent; state.only = was.only;
      var sv = JSON.parse(was.show); show.un = sv.un; show.b = sv.b; show.ch = sv.ch; show.k = sv.k; show.c = sv.c;
      syncChips(); syncShow(); stage(700); refreshEvents(true);
    }], "m-happy");
  }
  // A shop whose layer is off (cafés with matcha on the menu or matcha places, turned off by a view or the switch), reached
  // by a link, search or "Also nearby": its layer comes on for this visit so its pin stands under its card, with the same
  // quiet line and undo. Nothing is saved.
  function widenShop(it) {
    if ((it.chain && !show.ch) || visibleShops().indexOf(it) >= 0) return; // a chain café with Chains off opens alone, its layer untouched
    var was = { shops: shopsOn, serves: servesOn };
    if (it.serves) servesOn = true; else shopsOn = true;
    syncShow(); refreshEvents(false);
    oops("Showing " + (it.serves ? "cafés with matcha on the menu" : "matcha places") + " too.", ["Undo", function () {
      shopsOn = was.shops; servesOn = was.serves;
      syncShow(); stage(700); refreshEvents(true);
    }], "m-happy");
  }
  // Brand pins for this visit, nothing saved: a ?brand= link (quietly, under its card) or a brand row or card (with a line and undo).
  function widenBrandPins(say) {
    if (show.b) return;
    show.b = true;
    syncShow(); refreshEvents(false);
    if (say) oops("Showing pop-up brands too.", ["Undo", function () { show.b = false; syncShow(); stage(700); refreshEvents(true); }], "m-happy");
  }
  function applyDeepLink() {
    var DL = window.MatchaDeepLink, dl = DL && DL.parse(location.search);
    if (!dl) return false;
    if (dl.plan && dl.plan.length) { // a friend's plan: the tour on their stops, in their order (S3)
      var pk = dl.plan.map(function (id) { return "e:" + id; }).filter(function (k) { return items[k]; });
      if (pk.length) { widenFor(pk[0]); rememberSoon("link", "a shared plan"); startTourWith(pk, true); return true; }
    }
    if (dl.event && items["e:" + dl.event]) { widenFor("e:" + dl.event); rememberSoon("link", items["e:" + dl.event].name + ", " + cityLine(items["e:" + dl.event].data)); flyTo("e:" + dl.event); return true; }
    if (dl.shop) { pendingShop = "s:" + dl.shop; return true; } // storefronts load after this: loadShops opens it
    var bk = dl.brand && brandKeyOf(dl.brand);
    if (bk) { widenFor(bk); rememberSoon("link", items[bk] ? items[bk].name : ""); flyTo(bk); return true; }
    var c = dl.city && DL.findCityBySlug(window.CITY_LIST, dl.city);
    if (c) { landAt([c[2], c[3]], c[0] + ", " + c[1], "", false, "page"); return true; }
    if (dl.world) { openWorldLink(dl.world); return true; }
    if (dl.q) { goPlace(dl.q); return true; }
    return false;
  }

  // ---------- N6 and N8: rich cards (cards.js) and search (search.js), loaded after the first paint ----------
  // Both are ES modules; a classic script loads them with import(). Either can be missing: the built-in card and the
  // zip-or-city field stay in place, so the site works the same without them.
  var artIndex = null;
  function loadArt() { // through mmJSON (theme.js): cards-app.js asks for the same file, one download for both
    if (!loadArt.p) loadArt.p = getData("art/index.json").catch(function () { return null; }).then(function (a) { artIndex = a; return a; });
    return loadArt.p;
  }
  function addCss(href) {
    if (document.querySelector("link[href=\"" + href + "\"]")) return;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l);
  }
  // A drink picked in search narrows the map to the pop-ups that serve it, with a note to clear it.
  function showOnly(evs, label) {
    state.only = {};
    (evs || []).forEach(function (e) { state.only[e.id] = true; });
    stage(700); refreshEvents(true);
    // none of them in view (ube from New York): the map goes to where they are, so the list is not empty (N7c)
    var shown = visibleEvents().filter(function (it) { return !isCityOnly(it); });
    if (shown.length && !shown.some(function (it) { return inView(it.ll); })) {
      var b = new maplibregl.LngLatBounds();
      shown.forEach(function (it) { b.extend(lngLat(it.ll)); });
      map.fitBounds(b, { padding: 48, maxZoom: 11, duration: calm() ? 0 : 1400 });
    }
    oops("Showing " + (label || "one drink") + ": " + (evs || []).length + " pop-up" + ((evs || []).length === 1 ? "" : "s") + ".", ["Show all", clearOnly], "m-happy");
  }
  function clearOnly() { if (!state.only) return; state.only = null; stage(700); refreshEvents(true); if (window.mmSearch && window.mmSearch.clear) window.mmSearch.clear(); }
  // N7c: search.js and the drink-art index load when the page goes idle; the box itself is built on the first focus of
  // the place box (its index is a long task on a phone, so not at load), or at once for a ?drink= link. If the module
  // is not in yet at that focus, the zip-or-city field carries on and search takes over when it loses focus.
  var searchMod = null, searchUp = false;
  function idle(f) { if (window.requestIdleCallback) requestIdleCallback(f, { timeout: 4000 }); else setTimeout(f, 2000); }
  function mountSearchSoon(sources) {
    var slot = $("search-slot");
    if (!slot) return;
    var load = function () {
      if (!load.p) load.p = Promise.all([import("./search.js"), loadArt()]).then(function (r) { addCss("search.css"); searchMod = r; return r; });
      return load.p;
    };
    var up = function (focusIt) {
      if (searchUp || !searchMod) return;
      var zi = $("zip");
      if (!focusIt && document.activeElement === zi) { zi.addEventListener("blur", function () { up(false); }, { once: true }); return; }
      searchUp = true;
      mountSearch(slot, sources, searchMod, focusIt);
    };
    slot.addEventListener("focusin", function (ev) {
      if (searchMod) up(ev.target === $("zip"));
      else load().then(function () { up(false); }).catch(function () { /* the zip-or-city field stays */ });
    });
    if (params.get("drink")) load().then(function () { up(false); }).catch(function () { /* as above */ });
    else idle(function () { load().catch(function () { /* as above */ }); });
  }
  function mountSearch(slot, sources, r, focusIt) {
    var S = r[0];
    if (!S || typeof S.mountSearch !== "function") return;
    addCss("search.css");
    var events = state.events.map(function (it) { return it.data; });
    var mm = S.mountSearch(slot, {
      events: events, sources: sources, art: r[1], cities: window.CITY_LIST, readUrl: false,
      onPick: function (p) {
        if (p.type === "event") { if (items["e:" + p.id]) flyTo("e:" + p.id); }
        else if (p.type === "city") { var c = window.MatchaDeepLink && window.MatchaDeepLink.findCityBySlug(window.CITY_LIST, p.id); if (c) landAt([c[2], c[3]], c[0] + ", " + c[1], "", false); }
        else if (p.type === "brand") { var k = brandKeyOf(String(p.id).toLowerCase()); if (k) flyTo(k); }
        else if (p.type === "drink") showOnly(S.filterByDrink(events, p.id, r[1]), String(p.id).replace(/-/g, " "));
        else if (p.type === "zip" && /^\d{5}$/.test(p.id)) { goZip(p.id, false); var si = slot.querySelector(".srch-in"); if (si && !wide.matches) si.blur(); }
      }
    });
    window.mmSearch = mm;
    slot.classList.add("has-search");
    // the box sits in the pill after the magnifier, before Near me
    var box = slot.querySelector(".srch"), near = $("near");
    if (box && near) slot.insertBefore(box, near);
    var inp = slot.querySelector(".srch-in");
    if (inp) inp.placeholder = wide.matches ? "Search brands, drinks, cities or a zip" : "Brand or city";
    // a zip's Enter is the search box's own "Go to <zip>" row (search.js); this catches a box that never rendered it
    if (inp) inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && !ev.defaultPrevented && /^\d{5}$/.test(inp.value.trim())) { ev.preventDefault(); goZip(inp.value.trim(), false); } });
    var drink = params.get("drink");
    if (drink && mm && mm.applyQuery) mm.applyQuery({ drink: drink });
    // the tap that focused the zip field lands in the search box, with anything typed so far
    if (focusIt && inp) {
      var zi = $("zip");
      if (zi && zi.value) inp.value = zi.value;
      inp.focus();
      if (inp.value) inp.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  // ---------- load ----------
  function getJSON(u) { twirl(); return window.mmJSON ? window.mmJSON(u, { cache: "no-cache" }) : fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }

  // The map opens on Any date (owner: the default is Everything). A date tapped on an earlier visit used to come back, so one tap on
  // Today opened every later visit on that day's few pop-ups (2 on the evening of 2026-12-29, 206 dates behind them). It is
  // kept only for a step back or forward to the map, as from an event's page.
  try {
    var navE = performance.getEntriesByType("navigation")[0], back = !!navE && navE.type === "back_forward";
    if (!back) localStorage.removeItem("matchamap.filter");
    var saved = back ? JSON.parse(localStorage.getItem("matchamap.filter") || "null") : null;
    if (saved && ["today", "tomorrow", "sat", "sun", "weekend", "week", "any"].indexOf(saved.chip) >= 0) state.chip = saved.chip;
    if (wide.matches && (state.chip === "sat" || state.chip === "sun")) state.chip = "weekend";
  } catch (e) { /* ignore */ }
  syncChips();

  charsReady.then(function () {
    fillChars(document.querySelector(".bar"));
    fillChars($("loading"));
    fillChars($("empty"));
    fillChars($("about"));
    fillChars($("sheet"));
    fillChars($("hop"));
    blinkLoop();
    twirl();
  });

  // The list and the pins start from events-slim.json (a fifth of the bytes); the full events.json follows in the
  // background and replaces each slim record by id. A card waits for it (showCard), so it never opens without its text.
  var fullDone = false, fullP = null;
  var dataReady = Promise.all([getJSON("data/events-slim.json").catch(function () { return getJSON("data/events.json"); }), getJSON("data/sources.json").catch(function () { return []; })]);
  Promise.all([dataReady, charsReady]).then(function (r) {
    var res = r[0], data = res[0];
    if (data.generated) {
      var g = new Date(data.generated);
      $("updated").textContent = "Last updated " + MONTHS[g.getMonth()] + " " + g.getDate() + ", " + g.getFullYear() + ".";
    }
    // A class (data/KINDS.md) is on the map from the day it is found until it is over (owner, 2026-12-30), by the visitor's clock
    // now (site/classday.js; the data file is cached up to 600 s, so the page decides, not the generator).
    // The pins are validated-only (owner, 2026-12-03): events-slim.json holds only validated events, but the full events.json (the
    // fallback when the slim file fails) carries the unvalidated ones the pages list, marked validated: false. Those never pin.
    var CD = window.MatchaClassDay;
    state.events = (data.events || []).filter(function (e) { return e.validated !== false && e.lat != null && e.lng != null && (CD ? CD.onMap(e) : e.kind !== "class"); }).map(function (e) {
      e.status = liveStatus(e);
      var it = { kind: "e", key: "e:" + e.id, ll: [e.lat, e.lng], data: e, past: e.status === "past", name: e.brand, approx: isApprox(e) };
      items[it.key] = it;
      return it;
    });
    pairAtShop();
    // Slim data: fetch the card records now (description, posts, evidence, photo URLs; tools/slim-events.js). The whole
    // events.json (4 MB of pipeline fields no card reads) is only the fallback.
    if (data.slim) fullP = getJSON("data/events-cards.json").catch(function () { return getJSON("data/events.json"); }).then(landFull).catch(function () { /* the slim records stay */ }).then(function () { fullDone = true; });
    else fullDone = true;
    buildBrands(res[1] || []);
    setupHawaii();
    setupWorldButton();
    setupWhole();
    // a breath between reading the data and building the list keeps each under a long task on a phone (N7c)
    return new Promise(function (ok) { setTimeout(ok, 0); }).then(function () { firstList(res); });
  }).catch(function () {
    $("loading").hidden = true;
    oops(navigator.onLine === false ? "You are offline and nothing was saved yet." : "Could not load pop-ups.", ["Try again", function () { location.reload(); }], navigator.onLine === false ? "m-sleepy" : "");
  }).then(function () {
    // "Brewing…" stays until the map has painted too (design wave 3, finding 2): it hid with the data, and a slow map left a
    // blank cream panel for up to 1.7 s. A map that never loads (a style that fails) lets it go at 10 s. A tab that loads
    // hidden gets no animation frames, so the map's first load waits for the tab: there the loader goes with the data.
    Promise.race([mapReady, new Promise(function (ok) { setTimeout(ok, document.hidden ? 0 : 10000); })]).then(function () { $("loading").hidden = true; });
  });
  // Swap each slim record for its full one, in place by id: same item object, same key, same pin and row.
  function landFull(full) {
    var byId = {};
    (full.events || []).forEach(function (e) { byId[e.id] = e; });
    state.events.forEach(function (it) {
      var e = byId[it.data.id];
      if (!e) return;
      e.status = liveStatus(e);
      it.data = e;
    });
  }
  function firstList(res) {
    var go = function () { syncZoomFace(); refreshEvents(false); };
    var zs = ""; try { zs = localStorage.getItem(ZIP_KEY) || ""; } catch (e) { /* ignore */ }
    // A phone opens where a wide screen does (rung 8, 2026-11-23): the contiguous states fitted to the width, the city
    // pins of the national tier on them and the Hawaii jump; the busiest-region start is gone. A saved zip or a link wins.
    // ?at=lat,lng,zoom opens on that view (review screenshots, tests, a shared view); it wins over the zip.
    var at = viewParam(params.get("at"));
    if (at) { map.jumpTo({ center: [at[1], at[0]], zoom: at[2] }); clearTimeout(moveT); rememberHere("link", "a shared view"); }
    go(); // sources added later by addData (style.load) start from the same lists
    if (!at && !applyDeepLink()) openRemembered(zs); else unask();
    loadShops();
    loadExtras();
    mountSearchSoon(res[1] || []);
  }

  // The next visit opens where the last one landed (site/place.js): a zip keeps its You marker and city calendar at the
  // saved zoom; the rest jump to the saved view. A jump needs no window size, so a tab that loads hidden gets it too.
  function openRemembered(zs) {
    var saved = null;
    try { saved = PL && PL.read(localStorage); } catch (e) { saved = null; }
    var zip = /^\d{5}$/.test(zs);
    // the saved place already holds the zip's spot and label: no zips.json (1 MB) on a return visit; it loads when a zip is typed
    if (saved || zip) unask(); // theme.js may have opened the question with the first paint
    if (saved && saved.how === "zip" && zip) { openedFrom = saved; if (saved.label.slice(-5) === zs) landAt([saved.lat, saved.lng], saved.label, zs, true, "zip", saved.zoom); else goZip(zs, true, saved.zoom); syncWhole(); return; }
    if (saved && outsideUS(saved.lng, saved.lat)) openWorld(); // a visit that ended abroad opens there
    if (saved) { openedFrom = saved; map.jumpTo({ center: [saved.lng, saved.lat], zoom: saved.zoom }); clearTimeout(moveT); renderList(false); syncWhole(); return; }
    if (zip) goZip(zs, true); else askNear();
  }
  // A phone with no remembered place and no link (UX audit 2026-12-10, item 1): the list peek asks the one question, with
  // Near me and a zip field. An answer turns on This weekend (the visitor chose it; the default date stays) and goes there.
  function unask() { var box = $("peek-ask"); if (box) box.hidden = true; document.body.classList.remove("asking"); }
  function askNear() {
    var box = $("peek-ask");
    if (!box || wide.matches) return;
    box.hidden = false; document.body.classList.add("asking");
    var done = function () { box.hidden = true; document.body.classList.remove("asking"); };
    var weekend = function () { if (state.chip !== "weekend" || state.day) { state.chip = "weekend"; state.day = ""; applyFilters(); } };
    var zipIn = $("pa-zip");
    var goZ = function () {
      var z = (zipIn.value || "").trim();
      if (!/^\d{5}$/.test(z)) { zipIn.focus(); zipIn.setAttribute("aria-invalid", "true"); return; }
      zipIn.removeAttribute("aria-invalid"); zipIn.blur();
      done(); weekend(); goZip(z, false);
    };
    $("pa-near").addEventListener("click", function () { done(); weekend(); $("near").click(); });
    $("pa-go").addEventListener("click", goZ);
    zipIn.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); goZ(); } });
    zipIn.addEventListener("input", function () { zipIn.value = zipIn.value.replace(/\D/g, "").slice(0, 5); zipIn.removeAttribute("aria-invalid"); });
    // any other way of choosing a place or opening the list answers it too
    $("list-grip").addEventListener("click", done);
    document.addEventListener("mm:land", done);
    document.addEventListener("mm:card", done);
    wide.addEventListener("change", done);
  }
  // "lat,lng,zoom" with the lower 48 and Hawaii in range and a zoom from 3 to 16, else null.
  function viewParam(v) {
    var m = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?),(\d{1,2}(?:\.\d+)?)$/.exec(v || "");
    if (!m) return null;
    var lat = +m[1], lng = +m[2], z = +m[3];
    if (lat < 15 || lat > 55 || lng < -165 || lng > -60 || z < 2 || z > 16) return null; // 2: the whole country on a phone
    return [lat, lng, z];
  }

  // ---------- your region first (phones, rung 35) ----------
  // A whole country is a few specks on a tall screen. Without a saved zip or a deep link, a phone opens on the busiest
  // region (the most pop-ups within 60 miles of one another) at a readable zoom; a first visit gets one quiet line saying so.
  // ---------- weekend tour (rung 35) ----------
  // This weekend's placed pop-ups near you (within 60 miles of your place, else in view), one at a time, in time order,
  // with Back and Next. Each step is the usual glide and card; calm mode jumps.
  // A tour is a city's weekend (design wave 2, finding 15): offered from zoom 9 (a continent-wide "Weekend tour 72" was
  // offered at zoom 2), and at most TOUR_MAX stops, the nearest ones, still in time order. tourAll() is the whole count.
  var tour = null, tourBtn = null, tourBar = null, TOUR_Z = 9, TOUR_MAX = 12;
  function tourAll() {
    var b = map.getBounds();
    return state.events.filter(function (it) {
      var e = it.data;
      if (it.past || it.approx || e.status === "cancelled" || !passesShow(e) || !(matchesChip(e, "weekend") || matchesChip(e, "sat") || matchesChip(e, "sun"))) return false;
      return state.userLoc ? miles(state.userLoc, it.ll) < 60 : b.contains(lngLat(it.ll));
    });
  }
  function tourList(all) {
    all = all || tourAll();
    if (all.length > TOUR_MAX) {
      var ref = refPoint();
      all = all.map(function (it) { return { it: it, d: miles(ref, it.ll) }; }).sort(function (a, c) { return a.d - c.d; }).slice(0, TOUR_MAX).map(function (x) { return x.it; });
    }
    return all.sort(function (a, c) { return a.data.start < c.data.start ? -1 : 1; }).map(function (it) { return it.key; });
  }
  function syncTour() {
    if (!tourBtn) {
      tourBtn = document.createElement("button");
      tourBtn.type = "button";
      tourBtn.className = "geo tour-btn";
      tourBtn.hidden = true;
      tourBtn.addEventListener("click", startTour);
      $("map-panel").appendChild(tourBtn);
    }
    if (tour) { tourBtn.hidden = true; return; }
    var n = map.getZoom() >= Math.max(LOW_Z, TOUR_Z) ? tourAll().length : 0, stops = Math.min(n, TOUR_MAX);
    tourBtn.hidden = n < 2;
    tourBtn.innerHTML = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M8 5.5v13l10-6.5z\"/></svg>Weekend tour" + (n > TOUR_MAX ? "" : " <span class=\"tn\">" + (+n) + "</span>");
    tourBtn.setAttribute("aria-label", n > TOUR_MAX ? "Weekend tour, the " + stops + " nearest pop-ups this weekend" : "Weekend tour, " + n + " pop-ups this weekend");
  }
  map.on("moveend", function () { if (!tour) syncTour(); });
  function startTour() { startTourWith(tourList(), false); }
  // shared: a plan from a link (?plan=), which may be one stop; the bar then says whose it is
  function startTourWith(keys, shared) {
    if (!keys || keys.length < (shared ? 1 : 2)) return;
    tour = { keys: keys.slice(), i: 0, shared: !!shared };
    if (!tourBar) {
      tourBar = document.createElement("div");
      tourBar.className = "tour-bar";
      tourBar.setAttribute("role", "group");
      tourBar.setAttribute("aria-label", "Weekend tour");
      tourBar.innerHTML = "<button type=\"button\" class=\"tb-back\" aria-label=\"Previous pop-up\">&lsaquo;</button><span class=\"tb-at\" aria-live=\"polite\"></span>" +
        "<button type=\"button\" class=\"tb-next\" aria-label=\"Next pop-up\">&rsaquo;</button>" +
        "<button type=\"button\" class=\"tb-share\" aria-label=\"Share my plan\" title=\"Share my plan\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 15V3.5M7.5 8 12 3.5 16.5 8\"/><path d=\"M5 12v6.5A2 2 0 0 0 7 20.5h10a2 2 0 0 0 2-2V12\"/></svg></button>" +
        "<button type=\"button\" class=\"tb-x\" aria-label=\"End the tour\">&times;</button>";
      tourBar.querySelector(".tb-share").addEventListener("click", sharePlan);
      tourBar.querySelector(".tb-back").addEventListener("click", function () { stepTour(-1); });
      tourBar.querySelector(".tb-next").addEventListener("click", function () { stepTour(1); });
      tourBar.querySelector(".tb-x").addEventListener("click", endTour);
      $("map-panel").appendChild(tourBar);
    }
    tourBar.hidden = false;
    syncTour();
    showStop(true);
  }
  function stepTour(d) {
    if (!tour) return;
    tour.i = (tour.i + d + tour.keys.length) % tour.keys.length;
    showStop(false);
  }
  function showStop(first) {
    var key = tour.keys[tour.i], it = items[key];
    tourBar.querySelector(".tb-at").textContent = (tour.shared ? "Shared plan · " : "") + (tour.i + 1) + " of " + tour.keys.length + (it ? " · " + stopTime(it.data) : "");
    if (!first) animOnce(tourBar, "nudge");
    flyTo(key);
  }
  // Share my plan (S3): the stops as ?plan=<ids>, through the share sheet or the clipboard.
  function planUrl() { return location.origin + location.pathname + "?plan=" + tour.keys.map(function (k) { return k.slice(2); }).join(","); }
  function sharePlan() {
    if (!tour) return;
    var url = planUrl(), n = tour.keys.length, text = "My matcha plan this weekend, " + n + (n === 1 ? " stop" : " stops") + ". Come along:";
    var at = tourBar.querySelector(".tb-at"), said = function (t) { var was = at.textContent; at.textContent = t; setTimeout(function () { if (at.textContent === t) at.textContent = was; }, 1800); };
    if (navigator.share) { navigator.share({ title: "My matcha plan", text: text, url: url }).catch(function () { /* closed */ }); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text + " " + url).then(function () { said("Link copied"); }, function () { said("Could not copy"); });
  }
  function stopTime(e) {
    var p = parts(e.start);
    return p ? DAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()] + " " + (e.all_day ? "all day" : clock(p)) : "";
  }
  function endTour() {
    tour = null;
    if (tourBar) tourBar.hidden = true;
    closeCard();
    syncTour();
    if (tourBtn && !tourBtn.hidden) tourBtn.focus();
  }

  // The attribution starts folded to its (i) button on phones; it is one tap away and still on every view.
  map.once("load", function () {
    if (wide.matches) return;
    var a = map.getContainer().querySelector(".maplibregl-ctrl-attrib");
    if (a) { a.classList.remove("maplibregl-compact-show"); a.removeAttribute("open"); }
  });

  // Storefronts load after events and brands so the first paint never waits for them. ?shop=<id> waits here.
  var pendingShop = "";
  // data/shops.json is the slim list (id, name, lat, lng, city, state, tier, hours): enough for a pin, a group and a list row.
  // A shop's card needs its details (address, website, menu, ...), one file per state (data/shops/<ST>.json) fetched when the
  // card opens; the pins' photo addresses (data/shops-photos.json) come once pictures may load (site/pics.js).
  function loadShops() {
    fetch("data/shops.json").then(function (r) { if (!r.ok) throw new Error("shops"); return r.json(); }).then(function (d) {
      buildShops(d.shops);
      refreshEvents(false);
      if (pendingShop && items[pendingShop]) { rememberSoon("link", items[pendingShop].name); flyTo(pendingShop); }
      pendingShop = "";
      if (window.MatchaPics && window.MatchaPics.whenOpen) window.MatchaPics.whenOpen(loadShopPhotos);
    }).catch(function () { /* the storefront layer is optional */ });
  }
  var shardP = {}, SHARD_DIR = "data/shops/"; // one details file per state: data/shops/<ST>.json
  // US rows (no country, or "US") use <ST>.json; every other country has one file, intl/<CC>.json (no US assumption: a row with a country is read as it says).
  function shardOf(s) { var c = s.country || "US"; if (c !== "US") return "intl/" + c; return /^[A-Z]{2}$/.test(s.state || "") ? s.state : "_"; }
  // resolves once the shop's details are merged into its record (or could not be fetched: the card then shows what the slim row has)
  function loadShopDetail(it) {
    var s = it.data, k = shardOf(s);
    if (s._d) return Promise.resolve();
    if (!shardP[k]) shardP[k] = fetch(SHARD_DIR + k + ".json").then(function (r) { if (!r.ok) throw new Error("shard"); return r.json(); }).catch(function () { return { shops: {} }; });
    return shardP[k].then(function (d) {
      var det = (d.shops || {})[s.id];
      if (det) Object.keys(det).forEach(function (f) { s[f] = det[f]; });
      s._d = 1;
    });
  }
  function loadShopPhotos() {
    fetch("data/shops-photos.json").then(function (r) { if (!r.ok) throw new Error("photos"); return r.json(); }).then(function (d) {
      var ph = d.photos || {}, any = false;
      Object.keys(ph).forEach(function (id) { var it = items["s:" + id]; if (it && !it.data.image_url) { it.data.image_url = ph[id]; any = true; } });
      if (any) photosLanded();
    }).catch(function () { /* the pins keep their drawn art */ });
  }
  // The shop pins already on the map get their photo in place (over the drawn art, loaded by site/pics.js); pins drawn
  // from now on find the address on the shop's record.
  function photosLanded() {
    var P = window.MatchaPins;
    if (!P || !P.photoImg) return;
    var list = document.querySelectorAll(".maplibregl-marker .pn-ph");
    for (var i = 0; i < list.length; i++) {
      var ph = list[i];
      if (ph.querySelector("img")) continue;
      var face = ph.closest("[data-fkey]"), mk = ph.closest(".maplibregl-marker");
      var it = items[(face && face.getAttribute("data-fkey")) || (mk && mk.getAttribute("data-key")) || ""];
      if (it && it.kind === "s") ph.insertAdjacentHTML("beforeend", P.photoImg(it.data.image_url));
    }
  }

  // ---------- follow loop (ux/1206) ----------
  // Once per device, never on load: after a second card in the visit, or the first I'm going, Directions or Calendar tap,
  // a small toast with Mattie waving asks for a follow on Instagram. matchamap.follow keeps "seen" or "followed".
  var FOLLOW_KEY = "matchamap.follow", IG_URL = "https://www.instagram.com/matcha.map.app/", followT = 0, followUp = null;
  function metric(k, v) { try { if (window.mmMetric) window.mmMetric(k, v); } catch (e) { /* counting never breaks a page */ } }
  function followDone() { try { return !!localStorage.getItem(FOLLOW_KEY); } catch (e) { return true; } }
  function followMark(v) { try { localStorage.setItem(FOLLOW_KEY, v); } catch (e) { /* asked once this visit anyway */ } }
  function followSoon() {
    if (followUp || followT || followDone() || navigator.webdriver && params.get("follow") !== "1") return;
    followT = setTimeout(function wait() {
      // a phone card covers the bottom: wait until it closes, so the toast never sits on a card's buttons
      if ((!wide.matches && document.body.classList.contains("card-open")) || nudgeBusy()) { followT = setTimeout(wait, 800); return; }
      showFollow();
    }, 1200);
  }
  function placeFollow(el) {
    var g = $("list-grip"), r = g && g.getBoundingClientRect();
    var bottom = !wide.matches && r && r.top > window.innerHeight * 0.4 ? window.innerHeight - r.top + 10 : 16;
    el.style.bottom = "calc(" + Math.round(bottom) + "px + env(safe-area-inset-bottom))";
  }
  function hideFollow(how) {
    var el = followUp; if (!el) return;
    clearTimeout(el._t);
    followUp = null;
    el.classList.add("out");
    setTimeout(function () { el.remove(); }, calm() ? 0 : 260);
    if (how === "later") metric("follow_later");
  }
  function showFollow() {
    if (followUp || followDone()) return;
    if (nudgeBusy()) { followT = 0; followSoon(); return; }
    followMark("seen");
    var el = document.createElement("div");
    el.className = "mm-follow";
    el.setAttribute("role", "status");
    el.innerHTML = "<span class=\"mf-m\" data-char=\"m-wave\" aria-hidden=\"true\"></span>" +
      "<p class=\"mf-t\">Like this? Follow <b>@matcha.map.app</b> for daily pop-ups</p>" +
      "<div class=\"mf-a\"><a class=\"mf-go\" href=\"" + IG_URL + "\" target=\"_blank\" rel=\"noopener\">Follow</a>" +
      "<button type=\"button\" class=\"mf-later\">Not now</button></div>";
    fillChars(el);
    document.body.appendChild(el);
    placeFollow(el);
    followUp = el;
    var svg = el.querySelector(".mf-m svg");
    if (svg) setTimeout(function () { animOnce(svg, "wave"); }, 280);
    el.querySelector(".mf-go").addEventListener("click", function () { followMark("followed"); metric("follow_tap"); hideFollow(); });
    el.querySelector(".mf-later").addEventListener("click", function () { hideFollow("later"); });
    el._t = setTimeout(function () { hideFollow(); }, 12000);
    metric("follow_shown");
  }
  var cardsSeen = {};
  document.addEventListener("mm:card", function (ev) {
    var k = ev.detail && ev.detail.key, it = k && items[k];
    if (!it || (it.kind !== "e" && it.kind !== "s")) return;
    cardsSeen[k] = 1;
    var n = 0;
    try { var s = JSON.parse(sessionStorage.getItem("matchamap.cards") || "{}"); s[k] = 1; sessionStorage.setItem("matchamap.cards", JSON.stringify(s)); n = Object.keys(s).length; } catch (e) { n = Object.keys(cardsSeen).length; }
    if (n >= 2) followSoon();
    if (it.kind === "e" && it.ll) alertsSoon(cityNear(it.ll)); // a card chose a city too (UX audit item 8); the row waits for the card to close
    storyHook(ev.detail.root, it);
  });
  document.addEventListener("click", function (ev) {
    var t = ev.target; if (!t || !t.closest) return;
    var g = t.closest("[data-mm-going]");
    if (g) { followSoon(); return; }
    // "Open the city map" on a pop-up with no posted place (cards.js cityMapAct): in the app the map centres on its town
    // and the card closes, so the visitor sees what else is on there. A modified click keeps the link (city page).
    var cm = t.closest("[data-mm-city]"), cit = cm && items["e:" + cm.getAttribute("data-mm-city")];
    if (cit && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && cit.ll) {
      ev.preventDefault();
      closeCard(false, "user");
      if (state.view === "list") setView("map");
      moveMap({ center: lngLat(cit.ll), zoom: Math.max(Math.min(map.getZoom(), 12), 11) }, null, true);
      return;
    }
    if (t.closest(".mm-act-go, .mm-shop-go, .act.pri, a[href*='feeds/events/']")) followSoon();
  });

  // ---------- Mattie moments (ux/1206) ----------
  // I'm going: an excited Mattie hops off the button with a few foam dots rising. Transform and opacity only; nothing in calm mode.
  document.addEventListener("mm:going", function (ev) {
    var d = ev.detail || {}; if (!d.going || !d.id) return;
    var b = document.querySelector("[data-mm-going=\"" + String(d.id).replace(/[^\w-]/g, "") + "\"]");
    if (b) goingCheer(b);
  });
  function goingCheer(btn) {
    if (calm()) return;
    var r = btn.getBoundingClientRect(), box = document.createElement("span");
    box.className = "mm-cheer";
    box.setAttribute("aria-hidden", "true");
    box.style.left = Math.round(r.left + 18) + "px"; box.style.top = Math.round(r.top - 6) + "px";
    var dots = "";
    for (var i = 0; i < 5; i++) dots += "<i style=\"--dx:" + (i * 9 - 18) + "px;animation-delay:" + (i * 50) + "ms\"></i>";
    box.innerHTML = "<span class=\"mc-m\" data-char=\"m-excited\"></span>" + dots;
    fillChars(box);
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 950);
  }
  // The sheet handle: once per visit, when pop-ups in view happen today, a tiny Mattie peeks over it with the count.
  var peekDone = false;
  try { peekDone = !!sessionStorage.getItem("matchamap.peek"); } catch (e) { peekDone = true; }
  function peekToday() {
    if (peekDone || wide.matches || !introDone || openKey) return;
    var grip = $("list-grip"); if (!grip || document.body.classList.contains("show-list")) return;
    var b = map.getBounds && map.getBounds(), n = 0;
    if (!b) return;
    Object.keys(items).forEach(function (k) {
      var it = items[k];
      if (it.kind === "e" && it.data && matchesChip(it.data, "today") && liveStatus(it.data) !== "past" && liveStatus(it.data) !== "cancelled" && b.contains(lngLat(it.ll))) n++;
    });
    if (!n) return;
    peekDone = true;
    try { sessionStorage.setItem("matchamap.peek", "1"); } catch (e) { /* once is enough */ }
    var p = document.createElement("span");
    p.className = "mm-peek";
    p.setAttribute("aria-hidden", "true");
    p.innerHTML = "<span class=\"mp-m\" data-char=\"m-peek\"></span><span class=\"mp-n\">" + n + " today</span>";
    fillChars(p);
    grip.parentNode.appendChild(p);
    setTimeout(function () { p.classList.add("out"); setTimeout(function () { p.remove(); }, 300); }, 4200);
  }
  map.on("idle", function () { if (!peekDone) setTimeout(peekToday, 600); });
  // Idle: after 25 s with no input, the header Mattie yawns once, then breathes on.
  var idleT = 0;
  function idleReset() { clearTimeout(idleT); idleT = setTimeout(idleYawn, 25000); }
  function idleYawn() {
    if (calm() || document.hidden || !SYM["m-sleepy"]) return;
    var cur = hdr.querySelector("svg"); if (!cur) return;
    var sl = drawChar("m-sleepy", "idle-yawn");
    hdr.replaceChild(sl, cur);
    setTimeout(function () { if (sl.parentNode === hdr) hdr.replaceChild(cur, sl); }, 950);
  }
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (t) { document.addEventListener(t, idleReset, { passive: true, capture: true }); });
  idleReset();

  // ---------- Share to your story (ux/1206) ----------
  // A small text link in the card's foot (UX audit 2026-12-10: the dock keeps three labelled buttons, Directions, Calendar and
  // Share); site/story.js loads on the first tap and draws a 1080x1920 picture from the card. Older markup without a foot keeps
  // the button beside its Share.
  function storyHook(root, it) {
    if (!root || !it || it.kind !== "e" || root.querySelector(".mm-storybtn")) return; // mm-story is the card's About section in cards.js, so the button has its own class
    var foot = root.querySelector("article.mm-card .mm-foot");
    var share = foot ? null : root.querySelector("article.mm-card [data-mm-share]:not(.mm-invite), .acts [data-share]");
    if (!foot && !share) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = foot ? "mm-report mm-storybtn" : share.classList.contains("mm-act") ? "mm-act mm-storybtn" : "act share mm-storybtn";
    b.innerHTML = "<span class=\"ms-m\" data-char=\"m-happy\" aria-hidden=\"true\"></span><span>" + (foot ? "Share to your story" : "Story") + "</span>";
    if (!foot) b.setAttribute("aria-label", "Share to your story");
    fillChars(b);
    if (foot) { var after = foot.querySelector(".mm-promote") || foot.querySelector(".mm-full"); if (after) after.insertAdjacentElement("afterend", b); else foot.insertBefore(b, foot.firstChild); }
    else share.insertAdjacentElement("afterend", b);
    b.addEventListener("click", function () { storyShare(b, it.data, root); });
  }
  var storyP = null;
  function storyShare(btn, e, root) {
    if (btn.disabled) return;
    btn.disabled = true;
    var face = btn.querySelector(".ms-m");
    function setFace(n) { if (!face) return; face.innerHTML = ""; face.setAttribute("data-char", n); fillChars(btn); var s = face.querySelector("svg"); if (s && n === "m-pour") s.classList.add("pouring"); }
    setFace("m-pour");
    metric("story_share");
    if (!storyP) storyP = new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = "story.js?v=1206"; s.onload = function () { window.MatchaStory ? ok(window.MatchaStory) : no(new Error("story")); }; s.onerror = no; document.head.appendChild(s);
    });
    var art = root.querySelector(".mm-hero-art, .mm-th-art, img.mm-cup-art, .mm-hero-drawn svg, .ph-drawn svg");
    storyP.then(function (S) {
      return S.make({ brand: e.brand || "", when: whenText(e), venue: e.venue || "", city: [e.city, e.state].filter(Boolean).join(", "), art: art, mattie: SYM["m-happy"] });
    }).then(function (res) {
      setFace("m-happy");
      if (res === "saved") showNote("Saved. Post it to your story and tag @matcha.map.app");
    }).catch(function () { setFace("m-happy"); say("Could not make the picture"); })
      .then(function () { btn.disabled = false; var s = face && face.querySelector("svg"); if (s) animOnce(s, "pop"); });
  }
  function showNote(text) {
    var n = $("note"); if (!n) { say(text); return; }
    n.textContent = text; n.hidden = false;
    clearTimeout(showNote.t); showNote.t = setTimeout(function () { n.hidden = true; }, 4000);
  }

  // ---------- the update pill (ux/1206) ----------
  // site/pwa.js offers "New version, tap to refresh"; here it waits out the first 10 s, sits small under the search bar and can be dismissed.
  setTimeout(function () { rootEl.classList.add("upd-ok"); }, 10000);
  (function () {
    function dress(u) {
      if (u._x) return; u._x = 1;
      var x = document.createElement("button");
      x.type = "button"; x.className = "pwa-update-x"; x.setAttribute("aria-label", "Dismiss update"); x.innerHTML = "&times;";
      var w = document.createElement("div"); w.className = "pwa-upd-wrap";
      u.insertAdjacentElement("beforebegin", w); w.appendChild(u); w.appendChild(x);
      x.addEventListener("click", function () { w.remove(); });
    }
    var u0 = document.querySelector(".pwa-update"); if (u0) dress(u0);
    if (window.MutationObserver) new MutationObserver(function (ms) {
      ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.classList && n.classList.contains("pwa-update")) dress(n); }); });
    }).observe(document.body, { childList: true });
  })();

  // ---------- "N pop-ups today near you" (ux/1206) ----------
  // One line under the day chips, only when the visitor's place is already known (Near me or a zip this visit, or the place
  // Near me or a zip remembered last time; never a location ask of its own) and pop-ups happen today within 40 km of it.
  // Tap: Today plus a move to that place. Dismissed with x or a sideways swipe, for this visit only.
  // The count is the rows the tap will list, under the same filters as the list (kinds, drinks, unconfirmed, a ?only= set),
  // never more: on 2026-12-13 it said 2 in the Triangle and the tap showed nothing (a row the matcha-only default hides and
  // a class with no address, both counted from the raw items). The tap fits the map to those rows and the place, so the
  // list, which keeps what is in view, holds every one; on a phone the list opens, since a city-only row has no pin.
  var STRIP_KEY = "matchamap.nearstrip", stripEl = null, STRIP_MI = 40 / 1.609;
  function stripOff() { try { return !!sessionStorage.getItem(STRIP_KEY); } catch (e) { return false; } }
  function stripPlace() {
    if (state.userLoc) return state.userLoc;
    try { var p = PL && PL.read(localStorage); if (p && (p.how === "near" || p.how === "zip") && isFinite(p.lat) && isFinite(p.lng)) return [p.lat, p.lng]; } catch (e) { /* nothing remembered */ }
    return null;
  }
  function todayNear(ll) {
    return state.events.filter(function (it) {
      var d = it.data;
      if (!d || !it.ll || !passesShow(d) || (state.only && !state.only[d.id]) || (!show.un && unplaced(d))) return false;
      if (d.status === "cancelled" || d.status === "past" || !matchesChip(d, "today")) return false;
      var s = liveStatus(d); if (s === "past" || s === "cancelled") return false;
      return miles(ll, it.ll) <= STRIP_MI;
    });
  }
  // Where the tap lands: the place and every counted row in view, no closer than zoom 13; the place alone at 10 when
  // the camera cannot be worked out (a window with no size).
  function stripCamera(at, rows) {
    try {
      var b = new maplibregl.LngLatBounds(lngLat(at), lngLat(at));
      rows.forEach(function (it) { b.extend(lngLat(it.ll)); });
      var cam = map.cameraForBounds(b, { padding: { top: 120, bottom: wide.matches ? 60 : 120, left: 48, right: 48 }, maxZoom: 13 });
      if (cam && cam.center && isFinite(cam.zoom)) return { center: cam.center, zoom: Math.min(13, cam.zoom) };
    } catch (e) { /* the place alone */ }
    return { center: lngLat(at), zoom: 10 };
  }
  function stripHide(how) {
    var el = stripEl; if (!el) return;
    stripEl = null;
    if (how) { try { sessionStorage.setItem(STRIP_KEY, how); } catch (e) { /* hidden for now anyway */ } }
    el.classList.add("out");
    setTimeout(function () { el.remove(); }, calm() ? 0 : 240);
  }
  function countUp(node, to) {
    if (calm() || to < 2 || !window.requestAnimationFrame) { node.textContent = String(to); return; }
    var t0 = 0;
    (function step(t) {
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / 400), e = 1 - Math.pow(1 - k, 3);
      node.textContent = String(Math.max(1, Math.round(to * e)));
      if (k < 1) requestAnimationFrame(step);
    })(0);
    requestAnimationFrame(function (t) { t0 = t; });
  }
  function nearStrip() {
    if (stripOff() || !introDone) return;
    var ll = stripPlace(), rows = ll ? todayNear(ll) : [], n = rows.length;
    var done = state.chip === "today" && !state.day && !!state.userLoc; // already showing what the strip offers
    if (!n || done) { if (stripEl) stripHide(); return; }
    if (stripEl) { stripEl.querySelector(".ns-n").textContent = String(n); stripEl.querySelector(".ns-w").textContent = n === 1 ? " pop-up today near you" : " pop-ups today near you"; return; }
    var el = document.createElement("div");
    el.className = "mm-nearstrip";
    el.innerHTML = "<button type=\"button\" class=\"ns-go\"><span class=\"ns-dot\" aria-hidden=\"true\"></span><b class=\"ns-n\">0</b><span class=\"ns-w\">" + (n === 1 ? " pop-up today near you" : " pop-ups today near you") + "</span></button>" +
      "<button type=\"button\" class=\"ns-x\" aria-label=\"Hide\">&times;</button>";
    var f = document.querySelector(".filters");
    (f && f.parentNode ? f.parentNode : document.body).insertBefore(el, f ? f.nextSibling : null);
    stripEl = el;
    countUp(el.querySelector(".ns-n"), n);
    el.querySelector(".ns-x").addEventListener("click", function () { stripHide("x"); });
    el.querySelector(".ns-go").addEventListener("click", function () {
      if (el._swiped) return;
      metric("near_strip_tap");
      var at = stripPlace(), rows = at ? todayNear(at) : [];
      state.chip = "today"; state.day = "";
      applyFilters();
      // on a phone the rows are the surest way there: the list opens once the map has landed
      var land = function () { if (!wide.matches) { if (state.view !== "list") setView("list"); else renderList(true); } };
      if (at) moveMap(stripCamera(at, rows), land); else land();
      stripHide("tap");
    });
    // a sideways swipe: the pill follows the finger, past 70 px it leaves
    var x0 = null;
    el.addEventListener("pointerdown", function (ev) { if (ev.pointerType === "mouse") return; x0 = ev.clientX; el._swiped = false; });
    el.addEventListener("pointermove", function (ev) {
      if (x0 == null) return;
      var dx = ev.clientX - x0;
      if (Math.abs(dx) > 8) { el._swiped = true; el.style.transform = "translateX(calc(-50% + " + Math.round(dx) + "px))"; el.style.opacity = String(Math.max(0, 1 - Math.abs(dx) / 160)); }
    });
    function up(ev) {
      if (x0 == null) return;
      var dx = (ev.clientX || x0) - x0; x0 = null;
      if (Math.abs(dx) > 70) { stripHide("swipe"); return; }
      el.style.transform = ""; el.style.opacity = "";
      setTimeout(function () { el._swiped = false; }, 0);
    }
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }
  map.on("idle", function () { if (!stripOff()) setTimeout(nearStrip, 300); });

  // ---------- the alerts nudge (ux/1206) ----------
  // One nudge at a time: the follow toast, this row and the install bar (pwa.js checks the same classes) never share the screen.
  function nudgeBusy() { return !!document.querySelector(".mm-follow, .mm-alnudge, .pwa-bar"); }
  // After a city is chosen (Near me, a zip or city search, or a pop-up's card; UX audit 2026-12-10, item 8) with at least one
  // pop-up listed, once per device: a quiet row on top of the list peek, Mattie pointing, to the alerts page for the nearest
  // listed city (the slug the alerts picker uses), else the plain alerts page. Until then it came after Near me only.
  var ALERTS_KEY = "matchamap.alerts-nudge", alertsUp = null;
  function alertsSeen() { try { return !!localStorage.getItem(ALERTS_KEY); } catch (e) { return true; } }
  function citySlug(c) { return c[1] === "DC" ? "washington-dc" : String(c[0]).toLowerCase().replace(/\./g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + String(c[1]).toLowerCase(); }
  function alertsSoon(town) {
    if (alertsUp || alertsDone || alertsSeen() || !lastListN) return;
    var tries = 0;
    (function wait() {
      if (alertsUp || alertsSeen()) return;
      if (++tries > 40) return; // about half a minute of cards and toasts: try again on the next Near me
      var dlg = document.querySelector("dialog[open]"); // the first-visit picker or About: the row waits under no dialog
      // any open card, at any width: on a 1024 screen the nudge sat on the card foot (card gate, 2026-12-12)
      if (document.body.classList.contains("card-open") || document.querySelector(".card-open, #sheet:not([hidden])") || nudgeBusy() || dlg || state.view === "list" || document.documentElement.classList.contains("mm-dragging")) { setTimeout(wait, 800); return; }
      showAlerts(town);
    })();
  }
  // The 12 s count runs only while the row can be seen (design wave 2, finding 16): the near strip hides it on a phone,
  // and a card, the list or another nudge covers it. The device is marked on its first visible frame, not when it is made.
  var ALERTS_LIFE = 12000, ALERTS_TICK = 250, alertsDone = false;
  function alertsVisible() {
    return !document.hidden && state.view !== "list" && !document.body.classList.contains("card-open") &&
      !(!wide.matches && document.querySelector(".mm-nearstrip")) && !document.querySelector(".mm-follow, .pwa-bar, #sheet:not([hidden]), dialog[open]");
  }
  function alertsTick() {
    var el = alertsUp; if (!el) return;
    if (!alertsVisible()) return;
    if (!el._seen) { el._seen = true; try { localStorage.setItem(ALERTS_KEY, "seen"); } catch (e) { /* ignore */ } }
    el._left -= ALERTS_TICK;
    if (el._left <= 0) hideAlerts();
  }
  // again: the list opened over it (finding 6), so it goes for this visit and the device is offered it next visit
  function hideAlerts(again) {
    var el = alertsUp; if (!el) return;
    clearInterval(el._t); alertsUp = null; alertsDone = true;
    if (el._mo) el._mo.disconnect();
    if (again === true) { try { localStorage.removeItem(ALERTS_KEY); } catch (e) { /* ignore */ } }
    el.classList.add("out");
    setTimeout(function () { el.remove(); }, calm() ? 0 : 260);
  }
  function showAlerts(town) {
    try { localStorage.getItem(ALERTS_KEY); } catch (e) { return; } // no storage: never shown, as before
    var href = "/alerts/" + (town ? "?city=" + encodeURIComponent(citySlug(town)) : "");
    var el = document.createElement("div");
    el.className = "mm-alnudge";
    el.setAttribute("role", "status");
    el.innerHTML = "<span class=\"an-m\" data-char=\"m-point\" aria-hidden=\"true\"></span>" +
      "<a class=\"an-go\" href=\"" + esc(href) + "\">Get a ping when a new pop-up lands near you</a>" +
      "<button type=\"button\" class=\"an-x\" aria-label=\"Not now\">&times;</button>";
    fillChars(el);
    // At 900 px and up it docks at the foot of the list column (design wave 3, finding 16): over the map's corner it covered
    // the last list row. It is the column's last child; shell.css gives the panel's last 76 px to a foot band under the list and
    // places the nudge there (#list-panel > .mm-alnudge, absolute against .main), so the list's scroll ends above it.
    var lp = wide.matches ? $("list-panel") : null;
    if (lp) { el.classList.add("an-dock"); lp.appendChild(el); }
    else { document.body.appendChild(el); placeFollow(el); }
    alertsUp = el;
    // A drag on the list or card sheet (motion.js sets html.mm-dragging) takes it away for this visit, offered again next
    // visit, as opening the list does (finding 16: it sat opaque over a half-open list).
    if (window.MutationObserver) {
      el._mo = new MutationObserver(function () { if (document.documentElement.classList.contains("mm-dragging")) hideAlerts(true); });
      el._mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }
    el.querySelector(".an-go").addEventListener("click", function () { metric("alerts_nudge_tap"); });
    el.querySelector(".an-go").addEventListener("click", function () { try { localStorage.setItem(ALERTS_KEY, "seen"); } catch (e) { /* ignore */ } });
    el.querySelector(".an-x").addEventListener("click", function () { try { localStorage.setItem(ALERTS_KEY, "seen"); } catch (e) { /* ignore */ } hideAlerts(); });
    el._left = ALERTS_LIFE; el._seen = false;
    el._t = setInterval(alertsTick, ALERTS_TICK);
    alertsTick();
  }

  // The open card's box in viewport px, or null with no card open (design wave 2, finding 34; pins.js fades the pop-up pins
  // under it). Desktop: the MapLibre popup's rect. Phone: the sheet at its resting snap (peek or full), not mid-slide.
  function popRect() {
    if (!openKey) return null;
    if (popup) {
      var pe = popup.getElement();
      if (!pe || !pe.isConnected) return null;
      var r = pe.getBoundingClientRect();
      return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height, pinH: popPinH };
    }
    var sh = $("sheet");
    if (!sh || sh.hidden || !sh.parentNode) return null;
    var pr = sh.parentNode.getBoundingClientRect(), top = sheetRestTop(sh), sr = sh.getBoundingClientRect();
    return { top: top, right: sr.right, bottom: pr.bottom, left: sr.left, width: sr.width, height: Math.max(0, pr.bottom - top) };
  }
  // Exposed for tests, and popRect for pins.js.
  window.__matcha = { popRect: popRect, mapReady: mapReady, v2: V2, cityLabelNames: cityLabelNames, ntStats: function () { return ntStats; }, ntPlaces: function () { return Object.keys(live).filter(function (k) { return live[k].nt && ntG[k]; }).map(function (k) { return { key: k, lls: ntG[k].keys.map(function (q) { return items[q] ? lngLat(items[q].ll) : null; }).filter(Boolean) }; }); }, tierZoom: function () { return tierCache ? tierCache.z : null; }, state: state, shopsOn: function () { return shopsOn; }, servesOn: function () { return servesOn; }, shopsWords: shopsWords, matchesChip: matchesChip, whenText: whenText, get map() { return map; }, live: live };
})();
