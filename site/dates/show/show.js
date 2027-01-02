// /dates/show/?brand=<handle>: one brand's upcoming dates, from /data/brand-dates.json (tools/gen-brand-extras.js). It runs inside
// the brand's own website (an iframe) or as the brand's bio link. No cookies, no storage, no counting. Text only: nothing from the
// data is ever parsed as HTML. Pure part first (tested in test/dates.test.js).
(function () {
  "use strict";
  var SITE = "https://matchamap.app", FREE_ROWS = 5;
  function handle(s) {
    var h = String(s || "").trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[\/?#].*$/, "").replace(/^@/, "").toLowerCase();
    return /^[a-z0-9][a-z0-9._-]{0,59}$/.test(h) ? h : "";
  }
  // What to draw at `now`: dates that are over are gone, free shows five, Plus shows all with no Matcha Map line and in the brand's colour.
  function view(x, now) {
    var d = x || {}, plus = d.plus || null, rows = d.rows || [];
    var live = rows.filter(function (r) { return Date.parse(r.end) >= now; });
    var total = Math.max(0, (d.total || 0) - (rows.length - live.length)), shown = plus ? live : live.slice(0, FREE_ROWS);
    return { name: d.name || "", rows: shown, more: Math.max(0, total - shown.length), credit: !plus, color: plus && /^#[0-9a-f]{6}$/i.test(plus.color || "") ? plus.color : "" };
  }
  // The brand's entry in the file, or null when it has no confirmed date ahead.
  function pick(all, h) { var b = (all && all.brands) || {}; return Object.prototype.hasOwnProperty.call(b, h) ? b[h] : null; }
  function load(h) { return fetch("/data/brand-dates.json").then(function (r) { if (!r.ok) throw new Error("data"); return r.json(); }).then(function (all) { return pick(all, h); }); }
  var api = { handle: handle, view: view, pick: pick, load: load };
  if (typeof window !== "undefined") window.MatchaDates = api;
  var box = typeof document !== "undefined" && document.getElementById ? document.getElementById("dates") : null;
  if (!box) return;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function link(text, url) { var a = el("a", "", text); a.href = url; a.target = "_blank"; a.rel = "noopener"; return a; }
  function empty(text, linkText, url) { var p = el("p", "d-empty", text + " "); if (url) p.appendChild(link(linkText, url)); box.textContent = ""; box.appendChild(p); }
  function draw(x, h) {
    var v = view(x, Date.now()), page = SITE + "/brand/" + h + "/";
    if (v.color) document.documentElement.style.setProperty("--brand", v.color);
    if (!v.rows.length) { empty("No dates posted right now.", v.credit ? "Check Matcha Map" : "", v.credit ? page : ""); return; }
    document.title = v.name + ": upcoming dates";
    box.textContent = "";
    box.appendChild(el("h1", "", "Find " + v.name));
    var ul = el("ul");
    v.rows.forEach(function (r) {
      var li = el("li"), a = link("", SITE + "/?event=" + encodeURIComponent(r.id));
      a.appendChild(el("span", "d-day", r.day + ", " + r.time));
      if (r.what) a.appendChild(el("span", "d-what", r.what));
      if (r.place) a.appendChild(el("span", "d-place", r.place));
      li.appendChild(a); ul.appendChild(li);
    });
    box.appendChild(ul);
    if (v.more) { var m = el("p", "d-more"); m.appendChild(link("See " + v.more + " more", page)); box.appendChild(m); }
    if (v.credit) { var c = el("p", "d-by", "Dates by "); c.appendChild(link("Matcha Map", SITE + "/")); box.appendChild(c); }
  }
  var q = new URLSearchParams(location.search), h = handle(q.get("brand"));
  if (q.get("theme") === "dark") document.documentElement.setAttribute("data-theme", "dark");
  if (!h) { empty("This list needs a brand.", "Make yours", SITE + "/dates/"); return; }
  load(h).then(function (x) { draw(x, h); }).catch(function () { empty("The dates did not load.", "See them on Matcha Map", SITE + "/brand/" + h + "/"); });
})();
