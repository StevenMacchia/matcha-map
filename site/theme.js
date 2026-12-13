// One fetch per data file for the whole page: app.js, cards-app.js and pwa.js all asked for brands.json, sources.json, places.json and
// events.json on their own (the same bytes twice on the wire). window.mmJSON(url) gives the same promise to every caller.
window.mmJSON = function (u, o) {
  var c = window.__mmJ || (window.__mmJ = {});
  if (!c[u]) { c[u] = fetch(u, o).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); c[u].catch(function () { delete c[u]; }); }
  return c[u];
};
// Light is the default for everyone. Dark only when the visitor turns it on with the header button
// (app.js); the choice is kept under one localStorage key. Runs in the head so the page paints in the
// chosen theme from the first frame.
(function () {
  var dark = false;
  try { dark = localStorage.getItem("matchamap.theme") === "dark"; } catch (e) { /* ignore */ }
  if (dark) document.documentElement.setAttribute("data-theme", "dark");
  // The app page (not the generated city and brand pages, which link their own) loads the map's stylesheet from here,
  // so it does not block the first paint (N7, Lighthouse). The font is in style.css (@font-face, fonts/), served from this site.
  if (document.documentElement.className.indexOf("pg") >= 0 || !document.querySelector("meta[name=mm-app]")) return;
  var l = document.createElement("link");
  l.rel = "stylesheet"; l.href = "vendor/maplibre-gl-4.7.1/maplibre-gl.css";
  document.head.appendChild(l);
})();
// The late stylesheets (cards.css, shopcard.css, pins.css) are linked in the head with media="print" and data-mm-late, in their place in
// the cascade, so they download without holding the first paint (nothing on the first screen uses them: a card or pin paints only after
// the scripts, which wait for the paint). This turns them on once loaded; the policy allows no inline onload.
(function () {
  if (!document.querySelectorAll) return;
  function on(l) { l.media = "all"; }
  function swap() {
    var ls = document.querySelectorAll("link[data-mm-late]");
    for (var i = 0; i < ls.length; i++) {
      if (ls[i].sheet) on(ls[i]);
      else { ls[i].addEventListener("load", on.bind(null, ls[i])); ls[i].addEventListener("error", on.bind(null, ls[i])); }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", swap); else swap();
})();
// The near-you question (UX pass, 2026-12-10) is the largest thing on a phone's first screen, and app.js opened it only
// after the data had loaded, so Lighthouse counted the largest paint at 9.9 s on the live site that evening. The head knows
// the same conditions (a narrow screen, no remembered place or zip, no link parameters), so the question is shown with the
// first paint; app.js's askNear() finds it open and still hides it on an answer.
(function () {
  try {
    if (window.matchMedia("(min-width: 900px)").matches || location.search || location.hash) return;
    if (localStorage.getItem("matchamap.place") || localStorage.getItem("matchamap.zip")) return;
  } catch (e) { return; }
  function show() { var b = document.getElementById("peek-ask"); if (!b) return; b.hidden = false; document.body.classList.add("asking"); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show); else show();
})();
// The home page's scripts (speed pass, 2026-11-29): index.html lists them as <script type="mm/after-paint" src>, which the
// browser neither fetches nor runs; this runs them in page order, the way `defer` did, once the first paint is on screen. So the
// header, the chips, the search box and the list line paint before about a second of script on a phone, and the stylesheets
// and fonts have the connection to themselves until then. A hidden tab has no paint to wait for.
(function () {
  if (!document.querySelector) return;
  var SEL = 'script[type^="mm/after-paint"]', started = false;
  function run() {
    if (started) return;
    started = true;
    var ls = document.querySelectorAll(SEL);
    for (var i = 0; i < ls.length; i++) {
      var s = document.createElement("script");
      if (ls[i].type === "mm/after-paint-module") s.type = "module";
      s.src = ls[i].src;
      s.async = false; // in order, like defer
      document.body.appendChild(s);
    }
  }
  function ready() {
    if (!document.querySelector(SEL)) return;
    if (document.visibilityState === "hidden" || !window.requestAnimationFrame) { run(); return; }
    var later = function () { setTimeout(run, 0); };
    try { // the browser's own word that the first paint is on screen (a frame drawn on the main thread can reach the screen later)
      if (PerformanceObserver.supportedEntryTypes.indexOf("paint") < 0) throw 0;
      if (performance.getEntriesByName("first-contentful-paint").length) { later(); return; }
      new PerformanceObserver(function (l, o) { if (l.getEntriesByName("first-contentful-paint").length) { o.disconnect(); later(); } }).observe({ type: "paint", buffered: true });
    } catch (e) { requestAnimationFrame(function () { requestAnimationFrame(later); }); }
    setTimeout(run, 3000); // nothing painted within 3 s (a slow stylesheet): run anyway, as defer would have
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready); else ready();
})();
// The chip row scrolls sideways on a phone, so a pressed date chip from the end of the row (or from a link) could sit off-screen.
// Keep it in view: on load, once the font is in, and whenever a chip is pressed (wave 2, finding 29). Nothing to do on a wide screen.
(function () {
  if (!window.MutationObserver) return;
  function keep() {
    var f = document.querySelector(".filters");
    if (!f || f.scrollWidth <= f.clientWidth + 1) return;
    var c = f.querySelector('.chip[aria-pressed="true"]');
    // the default "Any date" is left where it is: scrolling to it would push Show, the row's first control, off the left edge
    if (!c || c.getAttribute("data-chip") === "any" || !c.offsetWidth || c.offsetParent !== f) return;
    var l = c.offsetLeft - 12, r = c.offsetLeft + c.offsetWidth + 28 - f.clientWidth;
    if (f.scrollLeft > l) f.scrollLeft = l; else if (f.scrollLeft < r) f.scrollLeft = r;
  }
  function start() {
    var f = document.querySelector(".filters");
    if (!f) return;
    keep();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(keep);
    new MutationObserver(keep).observe(f, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
