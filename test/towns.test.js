// The towns under the 50-a-state line (data/towns.json, ingest/lib/cities.js loadTowns).
import test from "node:test";
import assert from "node:assert/strict";
import { findCity, loadCities, loadTowns } from "../ingest/lib/cities.js";
import { homeFromText, placeOfTag, townOf, usPlace } from "../ingest/lib/hashtags.js";
import { townsFrom } from "../tools/gen-towns.js";
const at = (c) => (c ? `${c.name || c.city}, ${c.state}` : null);
test("a town the city list leaves out is known by name and state, with a point and a time zone", () => {
  const c = findCity("Santa Monica", "CA");
  assert.equal(at(c), "Santa Monica, CA"); assert.ok(c.lat > 33 && c.lat < 35); assert.equal(c.tz, "America/Los_Angeles");
  assert.ok(!loadCities().some((x) => x.town));
  assert.equal(findCity("Santa Monica", "CA", [...loadCities()]), null, "a caller's own target list is not widened");
});
test("a bare name shared with a town elsewhere is not filed in the wrong state", () => {
  assert.equal(findCity("Carlsbad"), null);
  assert.equal(at(findCity("Carlsbad", "CA")), "Carlsbad, CA"); assert.equal(at(findCity("Carlsbad", "NM")), "Carlsbad, NM");
  assert.equal(at(findCity("Arlington")), "Arlington, TX"); assert.equal(findCity("Katy"), null);
});
test("bios and hashtags name the town, not a city inside its name", () => {
  assert.equal(at(homeFromText("Matcha slow bar 📍Santa Monica, CA")), "Santa Monica, CA");
  assert.equal(at(homeFromText("Japanese tea 📍Mitsuwa Costa Mesa")), "Costa Mesa, CA");
  assert.equal(at(homeFromText("13750 Ventura Blvd")), null);
  assert.equal(at(placeOfTag("encinitas")), "Encinitas, CA"); assert.equal(placeOfTag("carlsbad"), null);
});
test("gen-towns: only US rows with a point, never a Yelp row or a listed city", () => {
  const p = { state: "CA", lat: 34, lng: -118 };
  assert.deepEqual(townsFrom({ shops: [{ city: "Brea", ...p }, { city: "Los Angeles", ...p }, { city: "Tustin", ...p, source: "yelp" }, { city: "First Floor Brea", ...p }], events: [{ city: "Brea", ...p }, { city: "Ojai", ...p, approx: true }] }).map((t) => `${t.name} ${t.n}`), ["Brea 2"]);
  assert.ok(loadTowns().length > 500);
});
test("the line above a town is not part of its name", () => {
  assert.equal(at(usPlace("Matcha pop-up at Eastworks\nFirst Floor\nEasthampton, MA")), "Easthampton, MA");
  for (const [n, st] of [["Port St Lucie", "FL"], ["West Columbia", "SC"], ["Overland Park", "KS"], ["Newton Center", "MA"], ["Santa Monica", "CA"]]) assert.equal(townOf(n, st), n);
});
