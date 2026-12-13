// The map's pin look (2026-11-23, Steven's yes on the Manhattan mock, qa/map/2026-11-23/mock in the mapmock worktree):
// markup for each pin as an HTML string, so app.js only places them and test/pins.test.js can read them in node.
//   shop: a round photo (or the drawn shop) in a matcha green ring, the site's cup as a small mark, a green dot when the
//         hours say open now;
//   pop-up: a warm rounded card with a tail, the photo or the drawn card art, a day pill ("Today", "Sat", "Mar 7"), a
//         going badge only when the real count is at least one, a soft pulse ring when it is on today;
//   class (kind "class", on its day only, data/KINDS.md; Steven, 2026-12-02 "a different icon like a ticket"): the pop-up's card cut
//         into a ticket, a notch in each side and a perforation, its edge drawn over the photo; the same size, palette, pill and tail;
//   brand: the picture in a sage mochi frame, or the drawn card art with the initial (never a blank face);
//   stack (two or more pins closer than 28 px): the first two pins fanned with a count;
//   neighbourhood (zoom 10 to 12): a pill with up to three faces, the count, and a pink count of pop-ups in it.
// Every value is escaped; an image source is only https or a path on this site. Parts that stick out of a pin's box (the
// day pill, the cup, a badge) carry the class "bx", so the label pass and the map gate measure them with the pin.
// Design update 2026-12-13 (lane E, audit-design E1 to E6; looks in site/pins.css, which loads after style.css):
//   - every shop, pop-up and brand pin's .pn root carries data-id="<the event's, shop's or brand's own id>" (o.id, or stamped
//     from the marker's data-key by attach() below), so the list can light its pin with .mk:has(.pn[data-id="…"]) + .mk.hl;
//   - below BEAD_Z (13) the map container carries "mm-bead" and shops, brands and shop-only stacks draw as small beads
//     (pins.css), so pop-ups are the stars at metro zoom; hover, focus and selection bring the full pin back;
//   - a city pin can carry today's pink dot (o.today).
(function (root) {
  "use strict";
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // https, or a path on this site (img/..., /brand/<handle>/avatar.jpg); nothing else reaches a src
  function src(u) {
    u = typeof u === "string" ? u.trim() : "";
    if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return u;
    if (/^\/?[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(u) && u.indexOf("..") < 0 && u.indexOf("//") < 0) return u;
    return "";
  }
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // The day pill from the event's own date (the start's written day, as the list reads it): "Today", the weekday within
  // the coming six days, else "Mar 7".
  function dayPill(start, now) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(start || ""));
    if (!m) return "";
    now = now || new Date();
    var d = new Date(+m[1], +m[2] - 1, +m[3]), t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var diff = Math.round((d - t) / 864e5);
    if (diff === 0) return "Today";
    if (diff > 0 && diff < 7) return DAYS[d.getDay()];
    return MONTHS[d.getMonth()] + " " + d.getDate();
  }
  // A picture on another site is not fetched here: it goes out as data-pic and site/pics.js gives it a src when it is on
  // screen and the visitor has touched the page (full size photos in 40 px pins were 13 MB on the first view). The
  // drawn art sits under it until then. A path on this site loads as before.
  function remote(u) { return /^https:\/\//i.test(u); }
  // a pin is 40 to 56 px: one of this site's event pictures goes out as its pin copy (pins/, short side 192 px, npm run
  // images, always .webp), the full file kept in data-full for the error handler in app.js, which tries it once if the copy is missing
  function thumbOf(u) { var m = /^(.*\/img\/events\/|img\/events\/)([^/]+\.(?:jpe?g|png|webp))$/i.exec(u); return m ? m[1] + "pins/" + m[2].replace(/\.[^.]+$/, "") + ".webp" : ""; }
  function img(u) {
    var t = remote(u) ? "" : thumbOf(u);
    return "<img " + (remote(u) ? "data-pic" : "src") + "=\"" + esc(t || u) + "\"" + (t ? " data-full=\"" + esc(u) + "\"" : "") + " alt=\"\" loading=\"lazy\" decoding=\"async\"" + (remote(u) ? " fetchpriority=\"low\"" : "") + " referrerpolicy=\"no-referrer\" draggable=\"false\">";
  }
  // the site's cup (cards.js CUP), small
  var CUP = "<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M10 13h20l-2.2 19a3 3 0 0 1-3 2.6h-9.6a3 3 0 0 1-3-2.6z\" fill=\"#FFFDF7\" stroke=\"#4B3426\" stroke-width=\"3\" stroke-linejoin=\"round\"/><path d=\"M11.2 20h17.6l-1.2 11.6a2.4 2.4 0 0 1-2.4 2.1h-10.4a2.4 2.4 0 0 1-2.4-2.1z\" fill=\"#8CBF7A\"/><path d=\"M8.5 13h23\" stroke=\"#4B3426\" stroke-width=\"3\" stroke-linecap=\"round\"/></svg>";
  // inner: the picture, or the fallback markup app.js hands in (drawn art, already safe markup it built itself)
  function art(photo, drawn) { var u = src(photo); return "<span class=\"pn-ph\">" + (u ? (remote(u) ? (drawn || "") : "") + img(u) : drawn || "") + "</span>"; }
  // data-id: the place's own id, after the class so the markup reads the same with or without it
  function idAttr(id) { id = id == null ? "" : String(id); return id ? " data-id=\"" + esc(id) + "\"" : ""; }
  function wrap(kind, body, id) { return "<span class=\"pn-ground\" aria-hidden=\"true\"></span><span class=\"pn-bob\"><span class=\"pn pn-" + kind + "\"" + idAttr(id) + ">" + body + "</span></span>"; }

  // o: { id, photo, drawn, open, serves }
  function shopPin(o) {
    o = o || {};
    return wrap("sh" + (o.serves ? " sv" : ""), art(o.photo, o.drawn) + "<span class=\"pn-cup bx\" aria-hidden=\"true\">" + CUP + "</span>" + (o.open ? "<span class=\"pn-open\" aria-hidden=\"true\"></span>" : ""), o.id);
  }
  // The ticket's edge (the pop-up card's 46 px box): rounded corners, a notch in each side, a perforation; style.css clips the photo
  // to the same outline (.pn-pu.tk .pn-ph clip-path), so the notches cut through the picture.
  var TICKET = "<svg class=\"pn-tkt\" viewBox=\"0 0 46 46\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M9.5 1.5H36.5A8 8 0 0 1 44.5 9.5V17A6 6 0 0 0 44.5 29V36.5A8 8 0 0 1 36.5 44.5H9.5A8 8 0 0 1 1.5 36.5V29A6 6 0 0 0 1.5 17V9.5A8 8 0 0 1 9.5 1.5Z\"/><path class=\"pn-perf\" d=\"M32 6V40\"/></svg>";
  // o: { id, photo, drawn, pill, today, going, shop, ticket } (shop: the pop-up is at a shop's address; the shop's cup sits on the pin;
  // ticket: a class on its day, drawn as a ticket)
  function popPin(o) {
    o = o || {};
    var n = +o.going || 0;
    return wrap("pu" + (o.ticket ? " tk" : "") + (o.today ? " today" : ""), (o.today ? "<span class=\"pn-pulse\" aria-hidden=\"true\"></span><span class=\"pn-pulse b\" aria-hidden=\"true\"></span>" : "") + art(o.photo, o.drawn) + (o.ticket ? TICKET : "") +
      (o.pill ? "<span class=\"pn-pill bx\">" + esc(o.pill) + "</span>" : "") + (n >= 1 ? goingHTML(n) : "") + (o.shop ? "<span class=\"pn-cup bx\" aria-hidden=\"true\">" + CUP + "</span>" : ""), o.id);
  }
  function goingHTML(n) { n = Math.floor(+n || 0); return n >= 1 ? "<span class=\"pn-going bx\">" + n + " going</span>" : ""; }
  // o: { id, photo, drawn }
  function brandPin(o) { o = o || {}; return wrap("br", art(o.photo, o.drawn), o.id); }
  // faces: [{ kind: "s" | "e" | "b", photo, drawn }]
  function face(f, cls) { return "<span class=\"" + cls + " k-" + esc(f.kind) + "\">" + art(f.photo, f.drawn) + "</span>"; }
  // o: { shop } (a pop-up in the stack is at a shop's address: the shop's cup sits on the stack)
  function stackPin(faces, n, o) {
    faces = (faces || []).slice(0, 2); o = o || {};
    return "<span class=\"pn-ground\" aria-hidden=\"true\"></span><span class=\"pn-bob\"><span class=\"pn pn-stack\">" + faces.map(function (f, i) { return face(f, "pn-st pn-st" + (i + 1)); }).join("") +
      "<span class=\"pn-fan bx\">" + (Math.floor(+n) || faces.length) + "</span>" + (o.shop ? "<span class=\"pn-cup bx\" aria-hidden=\"true\">" + CUP + "</span>" : "") + "</span></span>";
  }
  function hoodPin(faces, n, pops) {
    faces = (faces || []).slice(0, 3);
    pops = Math.floor(+pops || 0);
    return "<span class=\"pn-bob\"><span class=\"pn pn-hood\">" + faces.map(function (f) { return face(f, "pn-av"); }).join("") +
      "<span class=\"hd-n\">" + (Math.floor(+n) || 0) + "</span>" + (pops ? "<span class=\"hd-p bx\">" + pops + "</span>" : "") + "</span></span>";
  }
  // A city pin for the national tier (below zoom 10): one small round pin per city, the picture or drawn art of its lead
  // place inside, coloured by what it holds (pop-ups warm, shops green, brands sage), the count only past three.
  // o: { kind: "e" | "s" | "b", photo, drawn, n, today }: today, a pop-up in it is on today: the pink dot (the dot means
  // today only), which a merged national disc keeps (E2). On a phone below zoom 5 pins.css draws the pin as a count disc
  // (pn-cn in the middle; a count under the badge threshold goes out hidden, for the disc only) and the dot stays on its rim.
  function cityPin(o) {
    o = o || {};
    var n = Math.floor(+o.n || 0), k = /^[esb]$/.test(o.kind) ? o.kind : "s";
    return "<span class=\"pn pn-city k-" + k + (n > 1 ? " pn-many" : "") + "\">" + art(o.photo, o.drawn) + "</span>" + (n > (o.min == null ? 3 : o.min) ? "<span class=\"pn-cn\">" + n + "</span>" : n > 1 ? "<span class=\"pn-cn\" hidden>" + n + "</span>" : "") +
      (o.today ? "<span class=\"pn-td\" aria-hidden=\"true\"></span>" : "");
  }
  // A slow random phase for the idle bob, the same for the same pin: a negative delay in 0 to 3.6 s.
  function phase(key) { var h = 5381; key = String(key || ""); for (var i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0; return -((h % 3600) / 1000); }

  // The live map (browser only). attach(map) is idempotent: app.js may call it with its map; until then it attaches itself
  // through window.__matcha.map when that appears. It keeps "mm-bead" on the map container below BEAD_Z (a class toggle only
  // when the side changes) and stamps data-id on each new single pin from the marker's data-key ("e:<id>" -> "<id>"),
  // for pins built without o.id. Groups (mk-cl) never get one: the list must not light a stack as one place.
  // Wave 2 (audit-design-2 finding 3): below FAR_Z the container also carries "mm-far" and shops and cafés do not draw at all
  // (pins.css), so the national view shows the pop-ups, not a dust of green dots. The soft dots of "Matcha on the menu" are a
  // GL layer app.js adds (svd-dots); its zoom range starts at FAR_Z and it fades in to 60%, at 6 px (farDots, re-applied after a
  // style reload, since app.js adds the layer again).
  var BEAD_Z = 13, FAR_Z = 7, DOTS = "svd-dots";
  function farDots(map) {
    var l = map.getLayer && map.getLayer(DOTS);
    if (!l || l.minzoom === FAR_Z) return false;
    try {
      map.setLayerZoomRange(DOTS, FAR_Z, l.maxzoom == null ? 24 : l.maxzoom);
      map.setPaintProperty(DOTS, "circle-radius", ["interpolate", ["linear"], ["zoom"], FAR_Z, 3, 8.5, 3.5, 9.4, 4.5]);
      map.setPaintProperty(DOTS, "circle-opacity", ["interpolate", ["linear"], ["zoom"], FAR_Z, 0, FAR_Z + 0.4, 0.6, 8.6, 0.6, 9.4, 0]);
    } catch (e) { return false; }
    return true;
  }
  function stamp(mk) {
    if (!mk || !mk.classList || !mk.classList.contains("mk") || mk.classList.contains("mk-cl")) return;
    var key = mk.getAttribute("data-key") || "", pn = mk.querySelector(".pn");
    if (pn && key && !pn.hasAttribute("data-id")) pn.setAttribute("data-id", key.replace(/^[a-z]+:/, ""));
  }
  function attach(map) {
    if (!map || map.__mmPins || typeof map.getContainer !== "function") return false;
    map.__mmPins = true;
    var box = map.getContainer(), bead = null, far = null;
    var zoom = function () {
      var z = map.getZoom(), on = z < BEAD_Z, f = z < FAR_Z;
      if (on !== bead) { bead = on; box.classList.toggle("mm-bead", on); }
      if (f !== far) { far = f; box.classList.toggle("mm-far", f); }
    };
    zoom(); map.on("zoom", zoom); map.on("zoomend", zoom);
    farDots(map); map.on("styledata", function () { farDots(map); });
    var cc = map.getCanvasContainer ? map.getCanvasContainer() : box;
    Array.prototype.forEach.call(cc.querySelectorAll(".mk"), stamp);
    if (root.MutationObserver) new root.MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) stamp(list[i].addedNodes[j]);
    }).observe(cc, { childList: true });
    return true;
  }
  if (typeof document !== "undefined" && root.setTimeout) (function wait(n) {
    var m = root.__matcha && root.__matcha.map;
    if (m && attach(m)) return;
    if (m && m.__mmPins) return;
    if (n < 240) root.setTimeout(function () { wait(n + 1); }, 250);
  })(0);

  root.MatchaPins = { attach: attach, BEAD_Z: BEAD_Z, FAR_Z: FAR_Z, farDots: farDots, photoImg: function (u) { u = src(u); return u ? img(u) : ""; }, cityPin: cityPin, shopPin: shopPin, popPin: popPin, brandPin: brandPin, stackPin: stackPin, hoodPin: hoodPin, goingHTML: goingHTML, dayPill: dayPill, phase: phase, src: src, esc: esc };
})(typeof window !== "undefined" ? window : this);
