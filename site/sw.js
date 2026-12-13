// Matcha Map service worker. VERSION is stamped by tools/sw-version.js (a hash of the shell files) before every deploy, so a
// changed shell always installs a new worker; activate then drops every older cache. A file index.html links with
// ?v=<VERSION> (VERSIONED) is precached under that exact address and answered from the cache: the address changes whenever
// any shell file does, so it can never be yesterday's file under today's page. Every other shell file (static pages'
// unversioned /style.css and /theme.js, the modules' imports) is fetched from the network first and the cache only fills in
// offline, so a visitor never gets yesterday's style.css under today's index.html (that happened on 2026-11-22 when rung 35
// changed the shell under a worker that precached rung 34's). Never caches map tiles or Instagram images.
var VERSION = "mm-183c6fbcda";
var SHELL_CACHE = VERSION + "-shell", DATA_CACHE = VERSION + "-data", LIB_CACHE = "mm-lib-maplibre-4.7.1";
var SHELL = ["/index.html", "/style.css", "/motion.css", "/pwa.css", "/app.js", "/motion.js", "/theme.js", "/drawn.js", "/deeplink.js", "/rsvp.js", "/featured.js", "/pwa.js", "/cities.js", "/citypins.js", "/density.js", "/pins.js", "/classday.js", "/pics.js", "/atshop.js", "/place.js", "/series.js", "/characters.svg", "/map-style.json", "/map-style-dark.json", "/manifest.webmanifest", "/ownermenus.js",
  "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png", "/icons/favicon-32.png", "/shell.css", "/pins.css", "/vendor/maplibre-gl-4.7.1/maplibre-gl.js", "/vendor/maplibre-gl-4.7.1/maplibre-gl.css",
  "/cards.css", "/cards-app.js", "/cards.js", "/shopcard.js", "/shopcard.css", "/search.js", "/search.css", "/art.js", "/img-helper.js"];
// The files index.html links with ?v=<VERSION>, in page order. Written by tools/sw-version.js from index.html (never by hand).
var VERSIONED = ["/theme.js", "/deeplink.js", "/style.css", "/pwa.css", "/motion.css", "/cards.css", "/shopcard.css", "/shell.css", "/vendor/maplibre-gl-4.7.1/maplibre-gl.js", "/cities.js", "/citypins.js", "/density.js", "/pins.js", "/classday.js", "/pics.js", "/atshop.js", "/place.js", "/series.js", "/rsvp.js", "/metrics.js", "/ownermenus.js", "/featured.js", "/drawn.js", "/app.js", "/motion.js", "/cards-app.js", "/pwa.js"];
var V = "?v=" + VERSION;
function versioned(path) { return VERSIONED.indexOf(path) >= 0; }
// Files from the next-level workers (N6, N8): cached too, but one that is missing never stops the install.
var EXTRA = ["/weekend.css", "/weekend/", "/brand-extras.js"];
// The map library is pinned and checked by SRI in index.html; the shell cannot draw a map without it.
var LIB = []; // MapLibre is served from /vendor/ since 2026-11-25 (SHELL); an older worker's unpkg copy in LIB_CACHE is left alone
var offline = false;

self.addEventListener("install", function (e) {
  self.skipWaiting(); // a new shell takes over at once; pwa.js reloads the open page once when a previous worker is replaced
  e.waitUntil(Promise.all([
    caches.open(SHELL_CACHE).then(function (c) {
      // A versioned file is stored under the address the page asks for, through the HTTP cache: the page has usually just
      // fetched those same addresses, so the install does not download the shell a second time. Unversioned ones are reloaded.
      var all = SHELL.concat(VERSIONED.filter(function (u) { return SHELL.indexOf(u) < 0; }));
      return Promise.all(all.map(function (u) { return versioned(u) ? c.add(new Request(u + V)) : c.add(new Request(u, { cache: "reload" })); }).concat(
        EXTRA.map(function (u) { return c.add(new Request(u, { cache: "reload" })).catch(function () { /* optional */ }); })));
    }),
    caches.open(LIB_CACHE).then(function (c) {
      return Promise.all(LIB.map(function (u) {
        return c.match(u).then(function (hit) { return hit || c.add(new Request(u, { mode: "cors", credentials: "omit" })); }).catch(function () { /* fills in on first use */ });
      }));
    })
  ]));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== SHELL_CACHE && k !== DATA_CACHE && k !== LIB_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("message", function (e) {
  var d = e.data || {};
  if (d.type === "skip") self.skipWaiting();
  else if (d.type === "status" && e.source) e.source.postMessage({ type: offline ? "offline" : "online" });
});

function tell(state) {
  var was = offline;
  offline = state === "offline";
  if (was === offline) return;
  self.clients.matchAll().then(function (cs) { cs.forEach(function (c) { c.postMessage({ type: state }); }); });
}

function staleWhileRevalidate(req, name) {
  return caches.open(name).then(function (c) {
    return c.match(req).then(function (hit) {
      var net = fetch(req).then(function (r) {
        tell("online");
        if (r && r.ok) c.put(req, r.clone());
        return r;
      }).catch(function () { tell("offline"); return null; });
      return hit || net.then(function (r) { return r || Response.error(); });
    });
  });
}

function networkFirstPage(req) {
  return fetch(req, { cache: "no-cache" }).then(function (r) {
    tell("online");
    if (r && r.ok) { var copy = r.clone(); caches.open(SHELL_CACHE).then(function (c) { c.put(req, copy); }); } // clone before the body is read
    return r;
  }).catch(function () {
    tell("offline");
    return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || caches.match("/index.html"); });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (LIB.indexOf(req.url) >= 0) { // cache first, the URL carries the version
    e.respondWith(caches.open(LIB_CACHE).then(function (c) {
      return c.match(req).then(function (hit) { return hit || fetch(req).then(function (r) { if (r && r.ok) c.put(req, r.clone()); return r; }); });
    }));
    return;
  }
  if (url.origin !== self.location.origin) return; // tiles, fonts, Instagram images: straight to the network, never stored
  if (url.pathname.indexOf("/api/") === 0) return; // counts and forms: live answers only, never from a cache
  // pinned by path and never changed in place (vendor/, fonts/): the cached copy first, no revalidation round trip
  if (url.pathname.indexOf("/vendor/") === 0 || url.pathname.indexOf("/fonts/") === 0) { e.respondWith(caches.match(req).then(function (hit) { return hit || networkFirstAsset(req); })); return; }
  if (req.mode === "navigate") { e.respondWith(networkFirstPage(req)); return; }
  // this worker's own version of a file index.html links (?v=<VERSION>): the cached copy, no revalidation round trip. A page
  // newer than this worker asks for another ?v=, which goes to the network below until the new worker takes over.
  if (url.search === V && versioned(url.pathname)) {
    e.respondWith(caches.open(SHELL_CACHE).then(function (c) { return c.match(req).then(function (hit) { return hit || networkFirstAsset(req); }); }));
    return;
  }
  if ((url.pathname.indexOf("/data/") === 0 && /\.json$/.test(url.pathname)) || url.pathname.indexOf("/img/events/") === 0) {
    e.respondWith(staleWhileRevalidate(req, DATA_CACHE));
    return;
  }
  e.respondWith(networkFirstAsset(req));
});

// Shell files (css, js, svg, map styles, icons): the network copy when there is one, kept for offline; the cache only when there is not.
function networkFirstAsset(req) {
  // cache: "no-cache" revalidates with the server instead of trusting the browser's HTTP cache (a 304 when nothing changed)
  return fetch(req, { cache: "no-cache" }).then(function (r) {
    tell("online");
    if (r && r.ok) { var copy = r.clone(); caches.open(SHELL_CACHE).then(function (c) { c.put(req, copy); }); }
    return r;
  }).catch(function () {
    tell("offline");
    return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || Response.error(); });
  });
}
