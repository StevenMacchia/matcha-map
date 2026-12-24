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
  // keep: the drawn art stays under a picture on this site too (the class ticket, finding 12: it shows while the picture loads,
  // and in place of a picture that is a flat text card)
  function art(photo, drawn, keep) { var u = src(photo); return "<span class=\"pn-ph\">" + (u ? (remote(u) || keep ? (drawn || "") : "") + img(u) : drawn || "") + "</span>"; }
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
    return wrap("pu" + (o.ticket ? " tk" : "") + (o.today ? " today" : ""), (o.today ? "<span class=\"pn-pulse\" aria-hidden=\"true\"></span><span class=\"pn-pulse b\" aria-hidden=\"true\"></span>" : "") + art(o.photo, o.drawn, o.ticket) + (o.ticket ? TICKET : "") +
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
  // The collision pass (wave 2, audit-design-2 finding 11; geometry in MatchaDensity.collide). After each zoom end, and when
  // markers come or go, the pop-up markers on screen (single pins, place-not-posted rings, stacks and city discs that hold a
  // pop-up) are measured once. Two that overlap by more than 30% of the smaller box: below FAN_Z the weaker one joins the
  // stronger (it leaves the layout, .mm-tuck; the stronger carries the joined count in .mm-jn and, when the weaker is on today, the pink
  // dot in .mm-jtd; a tap on it zooms in until they stand apart); from FAN_Z up the weaker moves 44 px out along a 60 degree arc
  // (.mm-fan, --mm-fx/--mm-fy on the CSS translate, which MapLibre's own transform leaves alone). Strength: the selected or lit
  // pin never moves; then a stack before a single pin, a placed pop-up before a ring, today before later, the bigger count.
  // The card (finding 34): pop-up pins under the open card, from window.__matcha.popRect() (lane F; nothing when it is
  // absent), fade to 35% (.under-card). lastPass: the last pass's time in ms, for the perf check.
  var FAN_Z = 12;
  // a pop-up marker: a single pin or ring (.mk-ev), a pop-up stack or ring cluster, a stack that holds one, a city disc led by one
  function isPop(mk) {
    var c = mk.classList;
    if (!c || !c.contains("mk") || c.contains("leaving") || c.contains("fanned")) return false;
    if (c.contains("mk-ev")) return true;
    return c.contains("mk-cl") && (c.contains("cl-ev") || c.contains("cl-ap") || (c.contains("cl-stack") && !c.contains("cl-shops")) || (c.contains("cl-nt") && c.contains("k-e")));
  }
  var stat = { lastPass: 0, joins: 0, fans: 0, parts: null };
  function now() { return root.performance ? root.performance.now() : 0; }
  var SZ = {}, KEYX = / ?(mm-\w+|under-card|hl|sel|maplibregl-marker-occluded)\b/g;
  var TF = /translate\((-?[\d.]+)%, ?(-?[\d.]+)%\) translate\((-?[\d.]+)px, ?(-?[\d.]+)px\)/;
  function first(mk, cls) { for (var i = 0; i < cls.length; i++) { var e = mk.getElementsByClassName(cls[i])[0]; if (e) return e; } return null; }
  // the marker's own count and today mark, cached against its inner element (app.js replaces that when it redraws a pin)
  function countOf(mk) {
    if (!mk.classList.contains("mk-cl")) return 1;
    var inner = mk.firstElementChild;
    if (mk.__mmCi !== inner || !mk.__mmCe || !mk.contains(mk.__mmCe)) { mk.__mmCi = inner; mk.__mmCe = first(mk, ["cl-n", "pn-fan", "pn-cn", "hd-n"]); }
    var v = mk.__mmCe ? parseInt(mk.__mmCe.textContent, 10) : 0;
    return v > 0 ? v : 1;
  }
  // the pin's own today mark (not the joined dot this pass adds)
  function todayOf(mk) {
    if (mk.classList.contains("today")) return true;
    var inner = mk.firstElementChild;
    if (mk.__mmTi !== inner) { mk.__mmTi = inner; mk.__mmTv = !!(inner && first(inner, ["mk-new", "pn-td", "today"])); }
    return mk.__mmTv;
  }
  function rectOf(p) { return p && { l: p.l != null ? p.l : p.left, t: p.t != null ? p.t : p.top, r: p.r != null ? p.r : p.right, b: p.b != null ? p.b : p.bottom }; }
  // setJoin and setFan return true when they changed the pin's box
  function setJoin(mk, n, td) {
    if ((mk.__mmN || 0) === n && !!mk.__mmTd === !!td && (!n || (mk.__mmJn && mk.__mmJn.parentNode === mk))) return false;
    mk.__mmN = n; mk.__mmTd = !!td;
    var jn = mk.__mmJn && mk.__mmJn.parentNode === mk ? mk.__mmJn : null, dot = mk.__mmDot && mk.__mmDot.parentNode === mk ? mk.__mmDot : null;
    if (!n) {
      if (jn) jn.remove(); if (dot) dot.remove();
      if (mk.hasAttribute("data-mm-al")) { mk.setAttribute("aria-label", mk.getAttribute("data-mm-al")); mk.removeAttribute("data-mm-al"); }
      mk.classList.remove("mm-jw"); return true;
    }
    mk.classList.add("mm-jw");
    if (!jn) { jn = mk.__mmJn = document.createElement("span"); jn.className = "mm-jn bx"; jn.setAttribute("aria-hidden", "true"); mk.appendChild(jn); }
    if (jn.textContent !== String(n)) jn.textContent = n;
    if (td && !dot) { dot = mk.__mmDot = document.createElement("span"); dot.className = "mm-jtd"; dot.setAttribute("aria-hidden", "true"); mk.appendChild(dot); }
    if (!td && dot) dot.remove();
    if (!mk.hasAttribute("data-mm-al")) mk.setAttribute("data-mm-al", mk.getAttribute("aria-label") || mk.title || "");
    var al = mk.getAttribute("data-mm-al") + (mk.getAttribute("data-mm-al") ? ", " : "") + n + " pop-ups here, zoom in";
    if (mk.getAttribute("aria-label") !== al) mk.setAttribute("aria-label", al);
    return true;
  }
  function setFan(mk, dx, dy) {
    var on = !!(dx || dy);
    if ((mk.__mmFx || 0) === dx && (mk.__mmFy || 0) === dy) return false;
    mk.__mmFx = dx; mk.__mmFy = dy;
    mk.classList.toggle("mm-fan", on);
    if (on) { mk.style.setProperty("--mm-fx", dx + "px"); mk.style.setProperty("--mm-fy", dy + "px"); } else { mk.style.removeProperty("--mm-fx"); mk.style.removeProperty("--mm-fy"); }
    return true;
  }
  function pass(map) {
    var D = root.MatchaDensity;
    if (!D || !D.collide || !map.getContainer) return;
    var t0 = now(), box = map.getContainer(), vb = map.__mmVB || (map.__mmVB = box.getBoundingClientRect());
    var cc = map.getCanvasContainer ? map.getCanvasContainer() : box, all = cc.children, mks = [], boxes = [], z = map.getZoom();
    // No layout in the steady state: a marker's spot comes from the transform MapLibre writes on it ("translate(-50%, -100%)
    // translate(713px, 1019px) ...", which leaves out this pass's own translate) and its size from a cache keyed by zoom band
    // (where pins.css and style.css size markers differently), its classes and whether it is a many-place disc. Only a marker
    // of a shape not seen yet is measured; a joined one (display: none) is brought back for that one read, in the same frame.
    var band = (z < 5 ? 0 : z < FAR_Z ? 1 : z < 9 ? 2 : z < BEAD_Z ? 3 : 4) + (root.matchMedia && root.matchMedia("(max-width: 640px)").matches ? "n" : "w"), need = [], cand = [];
    for (var i = 0; i < all.length; i++) {
      var mk = all[i];
      if (!isPop(mk)) continue;
      var m = TF.exec(mk.style.transform || "");
      if (!m) continue;
      var cn = mk.className, inner = mk.firstElementChild;
      if (mk.__mmCn !== cn || mk.__mmKi !== inner) { mk.__mmCn = cn; mk.__mmKi = inner; mk.__mmShape = cn.replace(KEYX, "") + (mk.getElementsByClassName("pn-many").length ? "|m" : ""); }
      var key = band + "|" + mk.__mmShape, sz = SZ[key];
      cand.push([mk, m]);
      if (sz) { mk.__mmW = sz[0]; mk.__mmH = sz[1]; } else { mk.__mmKey = key; need.push(mk); }
    }
    var t1 = now();
    if (need.length) {
      var back = need.filter(function (mk) { return mk.classList.contains("mm-tuck"); });
      back.forEach(function (mk) { mk.classList.remove("mm-tuck"); });
      need.forEach(function (mk) { mk.__mmW = mk.offsetWidth; mk.__mmH = mk.offsetHeight; if (mk.__mmW) SZ[mk.__mmKey] = [mk.__mmW, mk.__mmH]; });
      back.forEach(function (mk) { mk.classList.add("mm-tuck"); });
    }
    var t2 = now();
    cand.forEach(function (c) {
      var mk = c[0], m = c[1], w = mk.__mmW, h = mk.__mmH;
      var l = vb.left + (+m[3]) + w * (+m[1]) / 100, t = vb.top + (+m[4]) + h * (+m[2]) / 100;
      if (!w || l + w < vb.left - 60 || l > vb.right + 60 || t + h < vb.top - 60 || t > vb.bottom + 60) { if (mk.classList.contains("mm-tuck") || mk.classList.contains("mm-jw") || mk.classList.contains("mm-fan") || mk.classList.contains("under-card")) mks.push(mk), boxes.push(null); return; }
      var cl = mk.classList.contains("mk-cl"), ap = mk.classList.contains("mk-ap") || mk.classList.contains("cl-ap"), n = countOf(mk), td = todayOf(mk);
      mks.push(mk);
      boxes.push({ l: l, t: t, w: w, h: h, fixed: mk.classList.contains("sel") || mk.classList.contains("hl"), rank: (cl ? 0 : 4000) + (ap ? 2000 : 0) + (td ? 0 : 1000) - Math.min(n, 999), n: n, td: td });
    });
    var t3 = now(), live = [], idx = [];
    boxes.forEach(function (b, k) { if (b) { idx.push(k); live.push(b); } });
    var res = D.collide(live, { fan: map.getZoom() >= FAN_Z }), plan = mks.map(function () { return { tuck: false, n: 0, td: false, dx: 0, dy: 0 }; });
    res.forEach(function (o, j) {
      var k = idx[j], b = boxes[k];
      plan[k].dx = o.dx; plan[k].dy = o.dy;
      if (o.join < 0) return;
      var w = idx[o.join], pw = plan[w];
      plan[k].tuck = true;
      if (!pw.n) pw.n = boxes[w].n;
      pw.n += b.n; pw.td = pw.td || (b.td && !boxes[w].td);
    });
    var t4 = now();
    // the open card: pop-up pins it covers fade (finding 34)
    var pr = null;
    try { pr = root.__matcha && typeof root.__matcha.popRect === "function" ? rectOf(root.__matcha.popRect()) : null; } catch (e) { pr = null; }
    var joins = 0, fans = 0, changed = false, moved = false;
    mks.forEach(function (mk, k) {
      var p = plan[k], b = boxes[k];
      if (mk.classList.contains("mm-tuck") !== p.tuck) { mk.classList.toggle("mm-tuck", p.tuck); changed = true; }
      if (setJoin(mk, p.n, p.td)) changed = true;
      if (setFan(mk, p.dx, p.dy)) moved = true;
      if (p.n) joins++; if (p.dx || p.dy) fans++;
      var under = false;
      if (pr && b && !mk.classList.contains("sel") && !p.tuck) {
        var l = b.l + p.dx, t = b.t + p.dy, w = Math.min(l + b.w, pr.r) - Math.max(l, pr.l), h = Math.min(t + b.h, pr.b) - Math.max(t, pr.t);
        under = w > 0 && h > 0 && w * h > 0.2 * b.w * b.h;
      }
      if (mk.classList.contains("under-card") !== under) mk.classList.toggle("under-card", under);
    });
    stat.joins = joins; stat.fans = fans;
    // app.js places the name labels again round the new boxes; a moved pin slides for 240 ms (pins.css .mm-fan), so once more after it
    var tell = root.MatchaPins && root.MatchaPins.onChange;
    if (tell && (changed || moved)) { tell(); if (moved) root.setTimeout(tell, 280); }
    var t5 = now(), r2 = function (x) { return Math.round(x * 100) / 100; };
    stat.lastPass = r2(t5 - t0); stat.parts = { find: r2(t1 - t0), measure: r2(t2 - t1), boxes: r2(t3 - t2), collide: r2(t4 - t3), apply: r2(t5 - t4), measured: need.length, pins: cand.length };
  }
  // The class ticket's picture (wave 2, audit-design-2 finding 12): pins.css fits it whole on cream with a 4 px inset, so a
  // logo is never cropped ("december." read "lecembe"). A picture about square (0.6 to 1.6) whose 16 x 16 sample is mostly one
  // colour (TK_FLAT of the pixels within 28 of the commonest colour) is a text card: the pin shows the drawn art under it instead
  // (.tk-flat on the .pn), never a letter. A picture from another site cannot be sampled (the canvas is tainted): it stays fitted.
  var TK_FLAT = 0.72;
  function flatShare(data) {
    var b = {}, top = -1, tn = 0, n = 0, i, k;
    for (i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      k = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
      b[k] = (b[k] || 0) + 1; n++; if (b[k] > tn) { tn = b[k]; top = k; }
    }
    if (!n) return 0;
    // the share of pixels within 28 of the commonest colour (the middle of its bucket), so paper grain counts as the paper
    var r0 = (top >> 8) * 16 + 8, g0 = ((top >> 4) & 15) * 16 + 8, b0 = (top & 15) * 16 + 8, near = 0;
    for (i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      var dr = data[i] - r0, dg = data[i + 1] - g0, db = data[i + 2] - b0;
      if (dr * dr + dg * dg + db * db <= 784) near++;
    }
    return near / n;
  }
  function tkFit(mk) {
    var im = mk && mk.querySelector ? mk.querySelector(".pn-pu.tk .pn-ph > img") : null;
    if (!im || im.__mmTk) return;
    im.__mmTk = 1;
    var go = function () {
      var w = im.naturalWidth, h = im.naturalHeight, pn = im.closest(".pn");
      if (!w || !h || !pn || w / h < 0.6 || w / h > 1.6) return;
      try {
        var c = document.createElement("canvas"); c.width = c.height = 16;
        var x = c.getContext("2d"); x.drawImage(im, 0, 0, 16, 16);
        if (flatShare(x.getImageData(0, 0, 16, 16).data) >= TK_FLAT && pn.querySelector(".pn-ph > :not(img)")) pn.classList.add("tk-flat");
      } catch (e) { /* another site's picture: stays fitted */ }
    };
    if (im.complete && im.naturalWidth) go(); else im.addEventListener("load", go, { once: true });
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
    Array.prototype.forEach.call(cc.querySelectorAll(".mk"), function (mk) { stamp(mk); tkFit(mk); });
    // one pass per frame at most, never mid-zoom (positions move then; the zoom end runs it)
    var raf = 0, soon = function () { if (raf || !root.requestAnimationFrame) return; raf = root.requestAnimationFrame(function () { raf = 0; if (!(map.isZooming && map.isZooming())) pass(map); }); };
    map.on("zoomend", soon); map.on("moveend", soon); map.on("resize", function () { map.__mmVB = null; soon(); });
    if (root.MutationObserver) {
      new root.MutationObserver(function (list) {
        var any = false;
        for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) { var n = list[i].addedNodes[j]; stamp(n); tkFit(n); any = true; }
        for (var q = 0; q < list.length; q++) if (list[q].removedNodes.length) any = true;
        if (any) soon();
      }).observe(cc, { childList: true });
      // the card: the desktop popup comes and goes in the map container; the phone sheet sets body.card-open
      if (cc !== box) new root.MutationObserver(soon).observe(box, { childList: true });
      if (document.body) new root.MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
    // a tap on a pin that holds joined pop-ups zooms in until they stand apart, in place of the pin's own action
    box.addEventListener("click", function (ev) {
      var mk = ev.target && ev.target.closest ? ev.target.closest(".mk.mm-jw") : null;
      if (!mk || !box.contains(mk)) return;
      ev.stopPropagation(); ev.preventDefault();
      var r = mk.getBoundingClientRect(), vb = box.getBoundingClientRect(), c = map.unproject([r.left + r.width / 2 - vb.left, r.top + r.height / 2 - vb.top]);
      var z = Math.min(map.getZoom() + 2, 16), calm = document.documentElement.classList.contains("rm");
      if (calm) map.jumpTo({ center: c, zoom: z }); else map.easeTo({ center: c, zoom: z, duration: 600 });
    }, true);
    soon();
    return true;
  }
  if (typeof document !== "undefined" && root.setTimeout) (function wait(n) {
    var m = root.__matcha && root.__matcha.map;
    if (m && attach(m)) return;
    if (m && m.__mmPins) return;
    if (n < 240) root.setTimeout(function () { wait(n + 1); }, 250);
  })(0);

  root.MatchaPins = { attach: attach, flatShare: flatShare, TK_FLAT: TK_FLAT, pass: pass, stat: stat, FAN_Z: FAN_Z, BEAD_Z: BEAD_Z, FAR_Z: FAR_Z, farDots: farDots, photoImg: function (u) { u = src(u); return u ? img(u) : ""; }, cityPin: cityPin, shopPin: shopPin, popPin: popPin, brandPin: brandPin, stackPin: stackPin, hoodPin: hoodPin, goingHTML: goingHTML, dayPill: dayPill, phase: phase, src: src, esc: esc };
})(typeof window !== "undefined" ? window : this);
