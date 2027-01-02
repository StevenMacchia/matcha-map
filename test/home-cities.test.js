// A brand the daily run finds in a new home city gets that city into site/cities.js (tools/home-cities.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addHomeCities, run } from "../tools/home-cities.js";
import { siteCitiesText } from "../tools/gen-cities.js";

const CITY = { name: "Durham", state: "NC", lat: 35.99, lng: -78.9, pop: 300000 };
function folder(homes, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mm-home-"));
  fs.mkdirSync(path.join(root, "data")); fs.mkdirSync(path.join(root, "site"));
  const all = { "cities.json": { cities: [CITY] }, "sources.json": homes.map(([home_city, home_state]) => ({ home_city, home_state })), ...files };
  for (const [f, v] of Object.entries(all)) fs.writeFileSync(path.join(root, "data", f), JSON.stringify(v));
  fs.writeFileSync(path.join(root, "site/cities.js"), siteCitiesText([CITY], { "Northern Virginia|VA": [38.8462, -77.3064] }));
  return root;
}
const site = (root) => fs.readFileSync(path.join(root, "site/cities.js"), "utf8");
const never = async () => { throw new Error("no lookup expected"); };

test("a new home city is added from the repo's own data, and a city no brand names any more stays", async () => {
  const root = folder([["Durham", "NC"], ["Venice", "CA"], ["Skagway", "AK"], ["Marfa", "TX"]], {
    "geocache.json": { "city:venice|ca": { lat: 33.985, lng: -118.46951 } }, "towns.json": { towns: [{ name: "Skagway", state: "AK", lat: 59.4558, lng: -135.3147 }] },
    "events.json": { events: [{ city: "Marfa", state: "TX", lat: 30.1, lng: -104.1, approx: true }, { city: "Marfa", state: "TX", lat: 30.3, lng: -104.02 }] },
  });
  assert.deepEqual(await addHomeCities({ root, lookup: never }), { added: ["Marfa|TX", "Skagway|AK", "Venice|CA"], missing: [] });
  for (const line of ['"Venice|CA": [33.985, -118.4695]', '"Skagway|AK": [59.4558, -135.3147]', '"Marfa|TX": [30.3, -104.02]', '"Northern Virginia|VA"', '"Durham|NC"']) assert.ok(site(root).includes(line), line);
});

test("nothing new leaves the file as it is", async () => {
  const root = folder([["Durham", "NC"], [null, null]]), before = site(root);
  assert.deepEqual(await addHomeCities({ root, lookup: never }), { added: [], missing: [] });
  assert.equal(site(root), before);
});

test("an unknown city is looked up once; one that cannot be found is reported and the others still go in", async () => {
  const root = folder([["Oldtown", "ID"], ["Nowhere", "TX"], ["Down", "TX"]]), asked = [];
  const lookup = async (c) => { asked.push(c); if (c === "Down") throw new Error("HTTP 629"); return c === "Oldtown" ? { lat: 48.18, lng: -117.03 } : null; };
  assert.deepEqual(await run({ root, lookup, pause: 0 }), { added: ["Oldtown|ID"], missing: ["Down|TX", "Nowhere|TX"] });
  assert.deepEqual(asked, ["Down", "Nowhere", "Oldtown"]);
  assert.ok(site(root).includes('"Oldtown|ID": [48.18, -117.03]'));
});
