// Rung 2 of the watch2 lane (2026-11-29): city, state, lat, lng on watch-list accounts, each from a row in data/ (ingest/lib/watchlist.js fillPlaces).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as wl from "../ingest/lib/watchlist.js";
import { homeFromText } from "../ingest/lib/hashtags.js";
import { findCity } from "../ingest/lib/cities.js";

const acc = (handle, o = {}) => ({ handle, platform: "instagram", source_id: null, status: "candidate", found_via: "search", found_from: null, first_seen: "2026-11-20T00:00:00Z", last_checked: null, last_post_with_popup: null, hits: 0, checks: 0, cadence_hours: 72, notes: "", ...o });
const EVENTS = [
  { handle: "rockysmatcha", source_id: "rockys-matcha", city: "Los Angeles", state: "CA", lat: 34.0194, lng: -118.4108, start: "2026-11-20T10:00:00-08:00", status: "past" },
  { handle: "rockysmatcha", source_id: "rockys-matcha", city: "Brooklyn", state: "NY", lat: 40.6782, lng: -73.9442, start: "2026-12-06T10:00:00-05:00", status: "upcoming" }, // latest start wins
  { handle: "", source_id: "saiko-matcha", city: "Raleigh", state: "NC", lat: 35.79, lng: -78.65, start: "2026-11-27T10:00:00-05:00", status: "past" },
  { handle: "", source_id: "little-foot", city: "Greensboro", state: "NC", lat: 36.07, lng: -79.79, start: "2026-12-03T16:00:00-05:00", status: "upcoming" },
  { handle: "capguess", source_id: "hashtag:capguess", city: "Austin", state: "TX", lat: 30.3, lng: -97.7, start: "2026-12-01", status: "upcoming" }, // a caption read: not a place for the account
  { handle: "nostate", source_id: "x", city: "Somewhere", state: "", lat: 1, lng: 1, start: "2026-12-01", status: "upcoming" },
];
const SHOPS = [
  { instagram: "Kettl.tea", city: "Brooklyn", state: "NY", lat: 40.7, lng: -73.95, country: "US" },
  { instagram: "peetscoffee", city: "Berkeley", state: "CA", lat: 37.87, lng: -122.27, country: "US" }, { instagram: "peetscoffee", city: "Chicago", state: "IL", lat: 41.9, lng: -87.6, country: "US" }, // a chain: the first row stands
  { instagram: "ateliermatcha_tokyo", city: "Tokyo", state: null, country: "JP", lat: 35.6, lng: 139.7 },
];
const SOURCES = [{ id: "rockys-matcha", home_city: "Los Angeles", home_state: "CA" }, { id: "little-foot", home_city: "Raleigh", home_state: "NC" }, { id: "dallas-club", home_city: "Dallas", home_state: "TX" }];
const idx = () => wl.placeIndex({ events: EVENTS, shops: SHOPS, sources: SOURCES, findCity });

test("placeOf: the latest event by handle, source id, instagram:<handle> or slug; else a shop row; else the source's home city; else the biography", () => {
  const i = idx();
  assert.deepEqual(wl.placeOf(acc("rockysmatcha", { source_id: "rockys-matcha" }), i), { city: "Brooklyn", state: "NY", lat: 40.6782, lng: -73.9442, place_from: "event" });
  assert.deepEqual(wl.placeOf(acc("saiko.matcha"), i), { city: "Raleigh", state: "NC", lat: 35.79, lng: -78.65, place_from: "event" }); // a not-yet-promoted account reads under the slug of its handle
  assert.equal(wl.placeOf(acc("saiko.matcha", { source_id: "other" }), i), null, "with a source id the slug no longer counts");
  assert.deepEqual(wl.placeOf(acc("lf", { source_id: "little-foot" }), i), { city: "Greensboro", state: "NC", lat: 36.07, lng: -79.79, place_from: "event" });
  assert.deepEqual(wl.placeOf(acc("kettl.tea"), i), { city: "Brooklyn", state: "NY", lat: 40.7, lng: -73.95, place_from: "shop" });
  assert.deepEqual(wl.placeOf(acc("peetscoffee"), i), { city: "Berkeley", state: "CA", lat: 37.87, lng: -122.27, place_from: "shop" });
  assert.equal(wl.placeOf(acc("ateliermatcha_tokyo"), i), null, "a shop abroad gives no US place");
  const d = wl.placeOf(acc("dmc", { source_id: "dallas-club" }), i);
  assert.deepEqual([d.city, d.state, d.place_from], ["Dallas", "TX", "source"]);
  assert.ok(Math.abs(d.lat - 32.79) < 0.1 && Math.abs(d.lng + 96.77) < 0.1, "the city's centre from data/cities.json");
  const b = wl.placeOf(acc("mattematchabar", { bio: "pop-up only: SAT - SUN in Sacramento, CA" }), i, homeFromText);
  assert.deepEqual([b.city, b.state, b.place_from], ["Sacramento", "CA", "bio"]);
  assert.equal(wl.placeOf(acc("capguess"), i), null, "hashtag-harvest events do not place an account");
  assert.equal(wl.placeOf(acc("nostate", { source_id: "x" }), i), null);
  assert.equal(wl.placeOf(acc("unknown", { bio: "matcha for everyone" }), i, homeFromText), null);
});

test("fillPlaces: blanks only, a set city keeps its name and gets its centre, dropped accounts untouched, idempotent", () => {
  const list = [
    acc("rockysmatcha", { source_id: "rockys-matcha", status: "watching" }),
    acc("host1", { role: "host", status: "watching", city: "Durham", state: "NC" }), // from data/hosts.json: only the point is filled
    acc("byhand", { city: "Mesa", state: "AZ", lat: 33.4, lng: -111.7 }), // complete: untouched
    acc("kettl.tea", { status: "dropped" }),
    acc("peetscoffee", { status: "unreadable" }),
    acc("nothing"),
  ];
  const r = wl.fillPlaces(list, idx(), { home: homeFromText });
  assert.deepEqual(r, { filled: { event: 1, shop: 1 }, points: 3 });
  const by = Object.fromEntries(list.map((a) => [a.handle, a]));
  assert.deepEqual([by.rockysmatcha.city, by.rockysmatcha.state, by.rockysmatcha.lat, by.rockysmatcha.place_from], ["Brooklyn", "NY", 40.6782, "event"]);
  assert.equal(by.host1.city, "Durham");
  assert.equal(by.host1.place_from, undefined);
  assert.ok(Math.abs(by.host1.lat - 35.98) < 0.1, "a host gets its city's centre");
  assert.deepEqual([by.byhand.lat, by.byhand.lng, by.byhand.place_from], [33.4, -111.7, undefined]);
  assert.equal(by["kettl.tea"].city, undefined, "dropped: left alone");
  assert.deepEqual([by.peetscoffee.city, by.peetscoffee.place_from], ["Berkeley", "shop"]); // unreadable accounts still get a place for the board
  assert.equal(by.nothing.city, undefined);
  assert.deepEqual(wl.fillPlaces(list, idx(), { home: homeFromText }), { filled: {}, points: 0 });
});

test("the schema allows city, state, lat, lng and place_from, and data/watchlist.json carries them", () => {
  const schema = JSON.parse(fs.readFileSync(new URL("../data/schema/watchlist.schema.json", import.meta.url), "utf8"));
  const p = schema.properties.accounts.items.properties;
  for (const k of ["city", "state", "lat", "lng", "place_from"]) assert.ok(p[k], k);
  assert.deepEqual(p.place_from.enum, wl.PLACE_ORIGINS);
  const live = wl.load(new URL("../data/watchlist.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")).accounts;
  const placed = live.filter((a) => a.city && a.state);
  assert.ok(placed.length >= 250, `${placed.length} accounts carry a city`);
  assert.ok(placed.every((a) => /^[A-Z]{2}$/.test(a.state) && (a.lat == null || (Math.abs(a.lat) <= 90 && Math.abs(a.lng) <= 180))));
  assert.ok(placed.every((a) => a.role === wl.HOST || wl.PLACE_ORIGINS.includes(a.place_from)), "every filled place names its origin");
});
