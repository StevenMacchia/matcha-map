// Every generated page type loads the feature-use beacon the map loads (site/metrics.js), so taps on Directions, Calendar and Share
// count on the event, city, brand, state and weekend pages too (UX audit 2026-12-10, item 3). The CSP must allow it: script-src 'self'
// for the file, connect-src 'self' for its /api/ev beacon.
import test from "node:test";
import assert from "node:assert/strict";
import { loadData, buildSite, shell } from "../tools/gen-pages.js";
import { eventPage } from "../tools/gen-event-pages.js";
import { buildWeekend } from "../tools/gen-weekend.js";

const TAG = '<script defer src="/metrics.js"></script>';
function check(html, name) {
  const head = (/<head>([\s\S]*?)<\/head>/.exec(html) || [, ""])[1];
  assert.ok(head.includes(TAG), `${name}: no metrics.js in the head`);
  assert.equal(html.split(TAG).length - 1, 1, `${name}: metrics.js once`);
  const csp = (/http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(head) || [, ""])[1];
  assert.match(csp, /script-src 'self'/, `${name}: CSP script-src`);
  assert.match(csp, /connect-src 'self'/, `${name}: CSP connect-src`);
}

test("shell: both looks carry the beacon", () => {
  check(shell({ title: "t", desc: "d", canonical: "https://matchamap.app/x/", body: "<p>x</p>" }), "plain");
  check(shell({ title: "t", desc: "d", canonical: "https://matchamap.app/x/", body: "<p>x</p>", look: "editorial" }), "editorial");
});

test("city, state and brand pages built from the data carry the beacon", () => {
  const data = loadData({ now: new Date() });
  data.gatePages = {};
  const out = buildSite({ ...data, prevPages: {}, v2: true });
  const seen = { city: 0, state: 0, brand: 0 };
  for (const [p, html] of out.files) {
    const kind = (/^(city|state|brand)\//.exec(p) || [])[1];
    if (!kind || !p.endsWith(".html")) continue;
    check(html, p); seen[kind]++;
  }
  for (const k of Object.keys(seen)) assert.ok(seen[k] > 0, `no ${k} pages built`);
});

const TZ = "America/New_York";
const ev = { id: "aaaaaa000001", brand: "Moonbee", source_id: "moonbee", handle: "moonbeematcha", title: "Moonbee pop-up", start: "2026-11-28T11:00:00-05:00", end: "2026-11-28T15:00:00-05:00", tz: TZ, all_day: false, venue: "Books & Co", address: "1 Main St", city: "Raleigh", state: "NC", lat: 35.8, lng: -78.6, approx: false, confidence: "likely", status: "upcoming", menu: [], posts: {} };

test("event page carries the beacon", () => {
  check(eventPage(ev, { hasArt: () => false, card: { now: new Date("2026-11-25T15:00:00Z") } }), "event");
});

test("weekend pages (index, city) carry the beacon", () => {
  const cities = [{ name: "Raleigh", state: "NC", pop: 500000, lat: 35.8, lng: -78.6, slug: "raleigh", tz: TZ }];
  const out = buildWeekend({ events: [ev], cities, sources: [{ id: "moonbee", brand: "Moonbee", instagram: "moonbeematcha" }], now: new Date("2026-11-25T15:00:00Z") });
  const pages = [...out.files].filter(([p]) => p.endsWith(".html"));
  assert.ok(pages.length >= 2);
  for (const [p, html] of pages) check(html, p);
});
