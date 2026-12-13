// The perf lane's guards that need no browser (docs/PERFORMANCE.md; the Lighthouse budgets are tools/perf-gate.js):
// the shell loads nothing from a third-party script or font host, MapLibre and the font are served from this site,
// every script is deferred, other sites' photos go out as data-pic, and the gate's own helpers hold.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BUDGETS, check, split, targets } from "../tools/perf-gate.js";

const html = fs.readFileSync("site/index.html", "utf8");

test("the home page loads MapLibre and the font from this site; the CSP names no script, style or font host but ours", () => {
  assert.doesNotMatch(html, /unpkg\.com|fonts\.googleapis|fonts\.gstatic/);
  assert.match(html, /<script type="mm\/after-paint" src="vendor\/maplibre-gl-4\.7\.1\/maplibre-gl\.js/);
  const csp = /Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
  assert.match(csp, /style-src 'self';/);
  assert.match(csp, /font-src 'self' https:\/\/tiles\.openfreemap\.org;/);
  for (const f of ["vendor/maplibre-gl-4.7.1/maplibre-gl.js", "vendor/maplibre-gl-4.7.1/maplibre-gl.css", "vendor/maplibre-gl-4.7.1/LICENSE.txt", "fonts/mplus-rounded-1c-latin-500.woff2", "fonts/mplus-rounded-1c-latin-700.woff2", "fonts/mplus-rounded-1c-latin-800.woff2"]) assert.ok(fs.existsSync("site/" + f), f);
  assert.match(fs.readFileSync("site/style.css", "utf8"), /@font-face[^}]*mplus-rounded-1c-latin-700\.woff2/);
});

test("every script on the home page runs after the first paint (theme.js runs them in order), except the one small head script", () => {
  const tags = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)];
  assert.ok(tags.length >= 15, String(tags.length));
  for (const m of tags) if (!/type="mm\/after-paint(-module)?"/.test(m[0])) assert.match(m[1], /^theme\.js/, "only theme.js (the theme before first paint) is allowed to block: " + m[1]);
  assert.equal(tags.filter((m) => /mm\/after-paint-module/.test(m[0])).map((m) => m[1].split("?")[0]).join(), "cards-app.js");
  assert.ok(tags.findIndex((m) => /^deeplink\.js/.test(m[1])) < tags.findIndex((m) => /^app\.js/.test(m[1])), "deep links parse before app.js");
  const theme = fs.readFileSync("site/theme.js", "utf8");
  assert.match(theme, /script\[type\^="mm\/after-paint"\]/);
  assert.match(theme, /s\.async = false/, "dynamically added scripts keep their page order");
  assert.match(theme, /first-contentful-paint/);
  assert.match(fs.readFileSync("site/pwa.js", "utf8"), /document\.readyState === "complete"/, "pwa.js may start after the load event");
});

test("the service worker keeps MapLibre in its shell and answers the pinned folders from the cache", () => {
  const sw = fs.readFileSync("site/sw.js", "utf8");
  assert.match(sw, /"\/vendor\/maplibre-gl-4\.7\.1\/maplibre-gl\.js"/);
  assert.match(sw, /"\/pics\.js"/);
  assert.match(sw, /indexOf\("\/vendor\/"\) === 0/);
  assert.match(fs.readFileSync("site/_headers", "utf8"), /\/vendor\/\*\s+! Cache-Control\s+Cache-Control: public, max-age=31536000, immutable/);
});

test("one fetch per data file: app.js, cards-app.js and pwa.js share theme.js's mmJSON", () => {
  assert.match(fs.readFileSync("site/theme.js", "utf8"), /window\.mmJSON = function/);
  for (const f of ["app.js", "cards-app.js", "pwa.js"]) assert.match(fs.readFileSync("site/" + f, "utf8"), /window\.mmJSON/, f);
});

test("the gate: budgets, the targets exist, and a missed budget is named", () => {
  const T = targets();
  for (const k of ["home", "city", "state", "brand"]) assert.ok(BUDGETS[k]);
  for (const k of ["city", "state", "brand"]) assert.ok(fs.existsSync("site" + T[k] + "index.html"), T[k]);
  assert.ok(BUDGETS.city.perf >= 90 && BUDGETS.city.lcpMs <= 2500, "static pages are held to the requested target");
  const bad = check("home", { performance: 40, lcp: 12000, bytes: 9 * 1048576 }, { own: 3 * 1048576, photos: 2 * 1048576 }, 800 * 1024);
  assert.equal(bad.length, 6);
  assert.deepEqual(check("state", { performance: 99, lcp: 1700, bytes: 100000 }, { own: 0, photos: 0 }, 0), []);
  const lh = { audits: { "network-requests": { details: { items: [
    { url: "http://x/a.js", transferSize: 10, mimeType: "text/javascript" }, { url: "https://tiles.openfreemap.org/2/1/1.pbf", transferSize: 600 },
    { url: "https://scontent.cdninstagram.com/a.jpg", transferSize: 900, mimeType: "image/jpeg", resourceType: "Image" }] } } } };
  assert.deepEqual(split(lh, "http://x"), { own: 10, photos: 900, tiles: 600 });
  // a picture the service worker answered (0 bytes transferred, 200, a size) counts at its size, once; a data: URL never does
  const sw = { audits: { "network-requests": { details: { items: [
    { url: "http://x/img/events/pins/a.webp", transferSize: 0, resourceSize: 8000, statusCode: 200, resourceType: "Image" },
    { url: "http://x/img/events/pins/a.webp", transferSize: 0, resourceSize: 8000, statusCode: 200, resourceType: "Image" },
    { url: "http://x/art/index.json", transferSize: 35000, resourceSize: 380000, statusCode: 200, resourceType: "Fetch" },
    { url: "http://x/art/index.json", transferSize: 0, resourceSize: 380000, statusCode: 200, resourceType: "Fetch" },
    { url: "data:image/png;base64,xx", transferSize: 0, resourceSize: 50, statusCode: 200, resourceType: "Image" }] } } } };
  assert.equal(split(sw, "http://x").own, 8000 + 35000, "a picture once at its size; a text file read again from the cache not twice");
});

test("the home list goes in by slices and is not rebuilt when it reads the same; the opening does not redraw the map", () => {
  const app = fs.readFileSync("site/app.js", "utf8");
  assert.match(app, /if \(html !== listHTML\) fillList\(list, html\)/, "an identical list is not rebuilt");
  assert.match(app, /function flushList\(\)/);
  for (const site of [/renderList\(false\); flushList\(\); var ba = /, /renderList\(false\); flushList\(\); var again = /, /setTimeout\(function \(\) \{ flushList\(\); var r = document\.querySelector\("#list \[data-key/])
    assert.match(app, site, "code that looks a row up right after a render puts the rest of the list in first");
  assert.match(app, /if \(!introStarted && fresh\.length > PIN_SLICE\)/, "the first pins go on a slice a frame while the map is still hidden");
  assert.match(app, /if \(!map\.isMoving\(\)\) renderList\(false\)/, "the list waits for a move to end");
  const intro = app.slice(app.indexOf("function playIntro()"), app.indexOf("function playIntro()") + 1500);
  assert.doesNotMatch(intro, /easeTo|jumpTo/, "the opening's settle is CSS (shell.css), not a map zoom");
  assert.match(fs.readFileSync("site/shell.css", "utf8"), /html\.opening:not\(\.open-go\) #map \{ transform: scale\(\.9\); \}/);
});

test("pins and list rows use the pin copy of this site's event pictures (img/events/pins/<name>.webp), and every picture has one", () => {
  const pins = fs.readFileSync("site/pins.js", "utf8"), cards = fs.readFileSync("site/cards.js", "utf8");
  assert.match(pins, /"pins\/" \+ m\[2\]\.replace\(\/\\.\[\^\.\]\+\$\/, ""\) \+ "\.webp"/);
  assert.match(cards, /pins\/\$\{m\[2\]\.replace\(\/\\.\[\^\.\]\+\$\/, ""\)\}\.webp/);
  const dir = "site/img/events", have = new Set(fs.readdirSync(dir + "/pins"));
  const missing = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && !have.has(f.replace(/\.[^.]+$/, "") + ".webp"));
  assert.deepEqual(missing, [], "npm run images writes the pin copies");
});

test("every home stylesheet is in the head, in cascade order; the card sheets do not hold the first paint", () => {
  const html = fs.readFileSync("site/index.html", "utf8");
  const head = html.slice(0, html.indexOf("</head>")), body = html.slice(html.indexOf("</head>"));
  assert.doesNotMatch(body, /<link[^>]+rel="stylesheet"/, "a stylesheet in the body pauses the parser one file at a time");
  const order = [...head.matchAll(/<link rel="stylesheet" href="([a-z]+)\.css/g)].map((m) => m[1]);
  assert.deepEqual(order, ["style", "pwa", "motion", "cards", "shopcard", "shell", "pins"]); // pins: the pin look (2026-12-13), after shell, late like the card sheets
  for (const f of ["cards", "shopcard", "pins"]) assert.match(head, new RegExp(`href="${f}\\.css[^"]*" media="print" data-mm-late>`));
  assert.doesNotMatch(html, /\son(load|error)=/, "the policy allows no inline handlers");
  const theme = fs.readFileSync("site/theme.js", "utf8");
  assert.match(theme, /link\[data-mm-late\]/);
  assert.match(theme, /media = "all"/);
});

test("a return visit to a remembered zip lands from the saved place, without zips.json", () => {
  const js = fs.readFileSync("site/app.js", "utf8");
  const fn = js.slice(js.indexOf("function openRemembered"), js.indexOf("function viewParam"));
  assert.match(fn, /saved\.how === "zip" && zip\) \{[^\n]*landAt\(\[saved\.lat, saved\.lng\], saved\.label, zs, true, "zip", saved\.zoom\)/);
  assert.match(fn, /else goZip\(zs, true, saved\.zoom\)/, "a saved place that is not this zip's still looks the zip up");
});
