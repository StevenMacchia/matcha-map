// tools/coverage-board.js: pop-up coverage against the 15 largest cities of every state (lane watch2, rung 1, 2026-11-29). Pure, on fixtures.
import test from "node:test";
import assert from "node:assert/strict";
import { buildBoard, coverageLines, formatBoard, cityOfAccount, targetCities, distKm, RADIUS_KM, HOLE_MAX } from "../tools/coverage-board.js";

const NOW = new Date("2026-11-29T18:00:00Z");
const CITIES = [
  { name: "Phoenix", state: "AZ", pop: 1650000, lat: 33.5722, lng: -112.0892, slug: "phoenix", rank_in_state: 1, rank_us: 5, tz: "America/Phoenix" },
  { name: "Mesa", state: "AZ", pop: 511000, lat: 33.4017, lng: -111.7178, slug: "mesa", rank_in_state: 3, rank_us: 37, tz: "America/Phoenix" },
  { name: "Milwaukee", state: "WI", pop: 561000, lat: 43.0633, lng: -87.9667, slug: "milwaukee", rank_in_state: 1, rank_us: 31, tz: "America/Chicago" },
  { name: "Raleigh", state: "NC", pop: 482000, lat: 35.8324, lng: -78.6429, slug: "raleigh", rank_in_state: 2, rank_us: 40, tz: "America/New_York" },
  { name: "Smalltown", state: "NC", pop: 9000, lat: 35.0, lng: -79.0, slug: "smalltown", rank_in_state: 40, rank_us: 3000, tz: "America/New_York" }, // not a target
];
const ev = (o) => ({ brand: "X", source_id: "x", status: "upcoming", start: "2026-12-06T10:00:00-07:00", lat: 33.58, lng: -112.08, ...o });

test("buildBoard: events within 20 km count for the city, by status and recency; brands distinct; shops and handles; states with none", () => {
  const events = [
    ev({ brand: "Neighbor Matcha", source_id: "a" }), ev({ brand: "neighbor matcha", source_id: "a", start: "2026-12-07T10:00:00-07:00" }), // one brand, two upcoming
    ev({ brand: "Old Cart", status: "past", start: "2026-11-10T10:00:00-07:00" }), // Phoenix, past, inside the last 30 days
    ev({ brand: "Older", status: "past", start: "2026-10-01T10:00:00-07:00" }), // past, older than 30 days
    ev({ brand: "Mesa Pop", lat: 33.41, lng: -111.72 }), // Mesa only (about 39 km from Phoenix)
    ev({ brand: "Nowhere", lat: 44.0, lng: -70.0 }), // near no target
    ev({ brand: "No point", lat: null, lng: null }),
  ];
  const shops = [{ instagram: "a", lat: 33.5, lng: -112.1, country: "US" }, { instagram: null, lat: 33.5, lng: -112.1, country: "US" }, { instagram: "jp", lat: 33.5, lng: -112.1, country: "JP" }, { instagram: "r", lat: 35.83, lng: -78.64 }];
  const accounts = [
    { handle: "host", platform: "instagram", status: "watching", city: "Raleigh", state: "NC" },
    { handle: "bypoint", platform: "instagram", status: "candidate", lat: 33.57, lng: -112.09 },
    { handle: "gone", platform: "instagram", status: "dropped", city: "Phoenix", state: "AZ" },
    { handle: "nope", platform: "instagram", status: "unreadable", city: "Phoenix", state: "AZ" },
    { handle: "tt", platform: "tiktok", city: "Phoenix", state: "AZ" },
    { handle: "nowhere", platform: "instagram", status: "candidate" },
  ];
  const b = buildBoard({ cities: CITIES, events, shops, accounts, now: NOW });
  assert.equal(b.cities.length, 4, "rank_in_state <= 15 only");
  const by = Object.fromEntries(b.cities.map((c) => [c.slug, c]));
  assert.deepEqual(by.phoenix.events, { all: 4, upcoming: 2, last30: 1 });
  assert.equal(by.phoenix.brands, 3); // Neighbor Matcha (once), Old Cart, Older
  assert.deepEqual(by.phoenix.shops, { total: 2, with_handle: 1 }); // the JP row is not counted
  assert.equal(by.phoenix.watched, 1); // bypoint by lat/lng; dropped, unreadable and TikTok are not
  assert.deepEqual(by.mesa.events, { all: 1, upcoming: 1, last30: 0 });
  assert.deepEqual([by.raleigh.watched, by.raleigh.shops.with_handle], [1, 1]); // the host by its own city and state
  assert.deepEqual(by.milwaukee.events, { all: 0, upcoming: 0, last30: 0 });
  assert.deepEqual(b.summary, { target: 4, any_event: 2, upcoming: 2, last30: 1, with_shops: 2, with_watched: 2, states: 3, states_any: 1, states_upcoming: 1, states_none: ["NC", "WI"], states_no_upcoming: ["NC", "WI"] });
  // holes: the largest first, HOLE_MAX or fewer upcoming
  assert.deepEqual(b.holes.map((h) => [h.name, h.upcoming]), [["Phoenix", 2], ["Milwaukee", 0], ["Mesa", 1], ["Raleigh", 0]]);
  assert.ok(HOLE_MAX === 3 && RADIUS_KM === 20);
  const lines = coverageLines(b, 2);
  assert.equal(lines[0], "- Coverage: 2 of 4 target cities have an upcoming pop-up (2 have any, 1 one in the last 30 days; 1 of 3 states covered, none in NC WI)");
  assert.equal(lines[1], "- Biggest holes (3 or fewer upcoming): Phoenix, AZ 2, Milwaukee, WI 0");
  assert.match(formatBoard(b), /^coverage board \(2026-11-29 18:00Z\): 4 target cities/);
  assert.match(formatBoard(b), /none in: NC WI/);
  assert.deepEqual(coverageLines(null), []);
});

test("cityOfAccount: the account's own city and state first, else the nearest target within 20 km, else none", () => {
  const t = new Set(targetCities(CITIES));
  assert.equal(cityOfAccount({ city: "Mesa", state: "AZ", lat: 33.57, lng: -112.09 }, t).name, "Mesa");
  assert.equal(cityOfAccount({ city: "Smalltown", state: "NC", lat: 33.57, lng: -112.09 }, t).name, "Phoenix"); // not a target city: the point decides
  assert.equal(cityOfAccount({ lat: 33.45, lng: -111.9 }, t).name, "Mesa"); // between the two, nearer Mesa
  assert.equal(cityOfAccount({ city: "Raleigh", state: "NC" }, t).name, "Raleigh");
  assert.equal(cityOfAccount({ lat: 40.0, lng: -100.0 }, t), null);
  assert.equal(cityOfAccount({}, t), null);
  assert.ok(Math.abs(distKm(CITIES[0], CITIES[1]) - 39) < 2);
});
