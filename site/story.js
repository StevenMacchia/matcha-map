// Share to your story (ux/1206). Loaded by app.js on the first tap of a card's Story button.
// Draws a 1080x1920 picture from the card's own words (brand, day and time, venue, city), the drawn art already on the card
// when it is same-origin, and Mattie from characters.svg; then hands it to the phone's share sheet, or saves it.
// Nothing is posted by the site. Every text is 36px or more on the canvas.
(function () {
  "use strict";
  var W = 1080, H = 1920, FONT = "\"M PLUS Rounded 1c\", ui-rounded, system-ui, sans-serif";
  var C = { ground: "#FBF6EA", panel: "#FFFDF7", ink: "#3B2E27", muted: "#6B5A4F", deep: "#3E6B33", accent: "#8CBF7A", foam: "#E6F2DC", line: "#DCE7D0", blush: "#F4D6D2" };

  function sameOrigin(src) {
    try { var u = new URL(src, location.href); return u.origin === location.origin && !/cdninstagram\.com|fbcdn\.net/i.test(u.href); } catch (e) { return false; }
  }
  function loadImg(src) {
    return new Promise(function (ok, no) { var i = new Image(); i.decoding = "async"; i.onload = function () { ok(i); }; i.onerror = no; i.src = src; });
  }
  // Mattie: the symbol's parts in a standalone svg (each part carries its own stroke and fill), as an image
  function mattieImg(sym) {
    if (!sym) return Promise.resolve(null);
    var vb = sym.getAttribute("viewBox") || "0 0 64 64", inner = "";
    for (var n = sym.firstElementChild; n; n = n.nextElementSibling) inner += new XMLSerializer().serializeToString(n);
    var svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"" + vb + "\" width=\"512\" height=\"512\">" + inner + "</svg>";
    var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    return loadImg(url).then(function (i) { URL.revokeObjectURL(url); return i; }, function () { URL.revokeObjectURL(url); return null; });
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  // wrap to at most `max` lines, shrinking the size down to `min` before giving up and ending with an ellipsis
  function fit(g, text, weight, size, min, width, max) {
    var lines;
    for (var s = size; s >= min; s -= 4) {
      g.font = weight + " " + s + "px " + FONT;
      lines = wrap(g, text, width);
      if (lines.length <= max) return { size: s, lines: lines };
    }
    g.font = weight + " " + min + "px " + FONT;
    lines = wrap(g, text, width).slice(0, max);
    var last = lines[max - 1] || "";
    while (last && g.measureText(last + "…").width > width) last = last.slice(0, -1);
    lines[max - 1] = last.replace(/\s+$/, "") + "…";
    return { size: min, lines: lines };
  }
  function wrap(g, text, width) {
    var words = String(text).split(/\s+/).filter(Boolean), out = [], cur = "";
    words.forEach(function (w) {
      var t = cur ? cur + " " + w : w;
      if (g.measureText(t).width <= width || !cur) cur = t; else { out.push(cur); cur = w; }
    });
    if (cur) out.push(cur);
    return out;
  }
  function draw(d, art, mattie) {
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var g = cv.getContext("2d");
    g.fillStyle = C.ground; g.fillRect(0, 0, W, H);
    // foam dots in the corners
    [[90, 160, 70, C.foam], [1010, 300, 110, C.foam], [60, 1500, 90, C.blush], [1020, 1700, 60, C.foam]].forEach(function (c) { g.beginPath(); g.arc(c[0], c[1], c[2], 0, Math.PI * 2); g.fillStyle = c[3]; g.fill(); });
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillStyle = C.deep; g.font = "800 44px " + FONT; g.fillText("Matcha Map", W / 2, 150);

    // the card
    var cx = 90, cy = 210, cw = W - 180, ch = 1360;
    g.save(); g.shadowColor = "rgba(75,52,38,.14)"; g.shadowBlur = 40; g.shadowOffsetY = 12;
    rr(g, cx, cy, cw, ch, 48); g.fillStyle = C.panel; g.fill(); g.restore();
    rr(g, cx, cy, cw, ch, 48); g.lineWidth = 4; g.strokeStyle = C.line; g.stroke();

    var y = cy + 70;
    if (art) {
      var bw = cw - 120, bh = 600, k = Math.min(bw / art.naturalWidth, bh / art.naturalHeight), iw = art.naturalWidth * k, ih = art.naturalHeight * k;
      rr(g, cx + 60, y, bw, bh, 36); g.fillStyle = C.foam; g.fill();
      g.save(); rr(g, cx + 60, y, bw, bh, 36); g.clip(); g.drawImage(art, W / 2 - iw / 2, y + bh / 2 - ih / 2, iw, ih); g.restore();
      y += bh + 110;
    } else y += 200;

    var t = fit(g, d.brand || "Matcha pop-up", "800", 104, 64, cw - 120, 3);
    g.fillStyle = C.ink; g.font = "800 " + t.size + "px " + FONT;
    t.lines.forEach(function (l) { g.fillText(l, W / 2, y); y += Math.round(t.size * 1.12); });
    y += 26;
    if (d.when) {
      var w = fit(g, d.when, "800", 54, 40, cw - 120, 2);
      g.fillStyle = C.deep; g.font = "800 " + w.size + "px " + FONT;
      w.lines.forEach(function (l) { g.fillText(l, W / 2, y); y += Math.round(w.size * 1.25); });
      y += 14;
    }
    [[d.venue, "700", 48], [d.city, "700", 44]].forEach(function (p) {
      if (!p[0] || y > cy + ch - 60) return;
      var f = fit(g, p[0], p[1], p[2], 38, cw - 120, 2);
      g.fillStyle = C.muted; g.font = p[1] + " " + f.size + "px " + FONT;
      f.lines.forEach(function (l) { g.fillText(l, W / 2, y); y += Math.round(f.size * 1.25); });
    });

    // Mattie at the foot of the card, then the address
    // no picture: a big Mattie fills the card under the words; with one, a small Mattie sits at the card's foot
    if (mattie && !art) { var room = cy + ch - 40 - y, m = Math.max(260, Math.min(520, room)); g.drawImage(mattie, W / 2 - m / 2, y + (room - m) / 2, m, m); }
    else if (mattie) g.drawImage(mattie, W / 2 - 120, cy + ch - 110, 240, 240);
    g.fillStyle = C.ink; g.font = "800 72px " + FONT; g.fillText("matchamap.app", W / 2, 1745);
    g.fillStyle = C.muted; g.font = "700 44px " + FONT; g.fillText("tag @matcha.map.app", W / 2, 1815);
    return cv;
  }
  function slug(s) { return String(s || "matcha").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "matcha"; }

  // d: { brand, when, venue, city, art (an img on the card, or null), mattie (a <symbol>) }; resolves "shared", "saved" or "closed"
  function make(d) {
    var fonts = document.fonts && document.fonts.load ? Promise.all(["800 104px", "700 48px"].map(function (f) { return document.fonts.load(f + " " + FONT).catch(function () {}); })) : Promise.resolve();
    var a = d.art && d.art.tagName === "IMG" && sameOrigin(d.art.currentSrc || d.art.src) ? loadImg(d.art.currentSrc || d.art.src).catch(function () { return null; }) : Promise.resolve(null);
    return Promise.all([fonts, a, mattieImg(d.mattie)]).then(function (r) {
      var cv = draw(d, r[1], r[2]);
      return new Promise(function (ok, no) { cv.toBlob(function (b) { b ? ok(b) : no(new Error("png")); }, "image/png"); });
    }).then(function (blob) {
      var name = "matchamap-" + slug(d.brand) + ".png", file = null;
      try { file = new File([blob], name, { type: "image/png" }); } catch (e) { file = null; }
      if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file] }).then(function () { return "shared"; }, function (err) {
          if (err && err.name === "AbortError") return "closed";
          return save(blob, name);
        });
      }
      return save(blob, name);
    });
  }
  function save(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    return "saved";
  }
  window.MatchaStory = { make: make, draw: draw };
})();
