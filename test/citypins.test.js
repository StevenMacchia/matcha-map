// City pins (site/citypins.js): one pin per city with anything on at the state and region zooms, merged only when two
// cities sit closer than 30 px at that zoom and never across more than 40 miles. Run on a fixture and on today's data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { validated } from "../ingest/lib/validated.js";

const SITE = path.resolve("site");
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(SITE, "citypins.js"), "utf8"), { window: w });
vm.runInNewContext(fs.readFileSync(path.join(SITE, "cities.js"), "utf8"), { window: w });
const CP = w.MatchaCityPins, CITIES = w.CITIES;

const item = (id, city, state, lat, lng) => ({ key: "e:" + id, ll: [lat, lng], data: { city, state } });
// Six California cities with their rough centres: LA and Monterey Park 7 miles apart, Oakland and SF 10, LA and San Diego 110.
const FIX = [
  item("a1", "Los Angeles", "CA", 34.05, -118.24), item("a2", "Los Angeles", "CA", 34.06, -118.3), item("a3", "Los Angeles", "CA", 34.0, -118.2),
  item("b1", "Monterey Park", "CA", 34.06, -118.12),
  item("c1", "San Diego", "CA", 32.72, -117.16), item("c2", "San Diego", "CA", 32.8, -117.1),
  item("d1", "San Francisco", "CA", 37.78, -122.42), item("d2", "San Francisco", "CA", 37.76, -122.44),
  item("e1", "Oakland", "CA", 37.8, -122.27),
  item("f1", "Sacramento", "CA", 38.58, -121.49),
];

test("fixture: a metro folds into its biggest city at zoom 5 and the suburbs stand on their own by zoom 8", () => {
  // Array.from copies the vm realm's arrays into this one, which deepEqual's prototype check needs
  const z5 = CP.cityPins(FIX, 5, CITIES);
  assert.deepEqual(Array.from(z5, (p) => p.city), ["Los Angeles", "San Francisco", "San Diego", "Sacramento"]);
  const la = z5[0];
  assert.equal(la.n, 4);
  assert.deepEqual(Array.from(la.cities, (c) => c.city), ["Los Angeles", "Monterey Park"]);
  assert.equal(z5[1].n, 3, "Oakland joins San Francisco");
  const z8 = CP.cityPins(FIX, 8, CITIES);
  assert.deepEqual(Array.from(z8, (p) => p.city).sort(), ["Los Angeles", "Monterey Park", "Oakland", "Sacramento", "San Diego", "San Francisco"]);
  for (const p of z8) assert.equal(p.cities.length, 1);
});

test("fixture: the pin sits on the biggest city's own centre, counts add up and keys are kept", () => {
  const z5 = CP.cityPins(FIX, 5, CITIES);
  const la = z5[0];
  assert.ok(CP.miles(la.ll, CITIES["Los Angeles|CA"]) < 1, "on the Census centre of Los Angeles");
  assert.equal(z5.reduce((s, p) => s + p.n, 0), FIX.length);
  assert.deepEqual([...la.keys].sort(), ["e:a1", "e:a2", "e:a3", "e:b1"]);
  // the pins come biggest first and in a stable order
  assert.deepEqual(Array.from(CP.cityPins(FIX.slice().reverse(), 5, CITIES), (p) => p.city), Array.from(z5, (p) => p.city));
});

test("a Census centre far from the city's own pop-ups is not used (San Francisco's is 44 miles out to sea)", () => {
  // The city file now carries a land point for San Francisco (tools/gen-cities.js LAND_POINTS), so the ocean centre is put back here
  // to keep testing the sidestep; the data itself must stay on land.
  assert.ok(CITIES["San Francisco|CA"][1] > -122.8, "data/cities.json San Francisco should be on land now: " + CITIES["San Francisco|CA"]);
  const SEA = { ...CITIES, "San Francisco|CA": [37.7272, -123.0322] };
  const pins = CP.cityPins([item("d1", "San Francisco", "CA", 37.78, -122.42), item("d2", "San Francisco", "CA", 37.76, -122.44)], 6, SEA);
  assert.equal(pins.length, 1);
  assert.ok(Math.abs(pins[0].ll[1] - -122.43) < 0.02, "the pin is on the pop-ups, not at sea: " + pins[0].ll);
  // a city with no centre on file also uses its own pop-ups (arrays come from the vm realm, so compare by value)
  const none = CP.cityPins([item("x1", "Nowhere", "ZZ", 40, -100)], 6, CITIES);
  assert.equal(JSON.stringify(none[0].ll), "[40,-100]");
});

test("merge distance: 30 px at the zoom, capped at 40 miles", () => {
  assert.ok(Math.abs(CP.milesPerPx(0, 0) - 24901 / 512) < 0.01);
  assert.equal(CP.mergeMiles(37, 4), 40, "capped far out");
  assert.ok(CP.mergeMiles(37, 5) > 30 && CP.mergeMiles(37, 5) < 40);
  assert.ok(CP.mergeMiles(37, 8) < 5);
  // higher latitudes shrink a pixel, so the merge distance shrinks too
  assert.ok(CP.mergeMiles(47, 6) < CP.mergeMiles(30, 6));
});

// Today's data: every state with pop-ups, zooms 5 to 8.
const today = new Date().toISOString().slice(0, 10);
// The pins draw validated events only (owner, 2026-12-03; tools/slim-events.js, site/app.js); site/data/events.json carries every
// event since then, so the same filter is applied here to test what the map draws.
const events = JSON.parse(fs.readFileSync(path.join(SITE, "data", "events.json"), "utf8")).events
  .filter((e) => validated(e) && e.lat != null && e.lng != null && (e.end || e.start || "") >= today && e.status !== "cancelled");
const items = events.map((e) => ({ key: "e:" + e.id, ll: [e.lat, e.lng], data: e }));
const byState = {};
for (const it of items) (byState[it.data.state] ||= []).push(it);

test("today's data: counts add up, no city is more than 40 miles from its pin, and pins only split as the zoom grows", () => {
  for (const [st, its] of Object.entries(byState)) {
    let last = 0;
    for (const z of [5, 6, 7, 8]) {
      const pins = CP.cityPins(its, z, CITIES);
      assert.equal(pins.reduce((s, p) => s + p.n, 0), its.length, st + " z" + z + " counts");
      for (const p of pins) for (const c of p.cities) assert.ok(CP.miles(p.ll, c.ll) <= 40.01, st + " z" + z + ": " + c.city + " is " + CP.miles(p.ll, c.ll).toFixed(0) + " mi from the " + p.city + " pin");
      assert.ok(pins.length >= last, st + " z" + z + " lost pins");
      last = pins.length;
    }
  }
});

test("today's data: California shows its cities, not two or three clusters", () => {
  const ca = byState.CA || [];
  const cities = new Set(ca.map((it) => it.data.city)).size;
  assert.ok(cities >= 10, "California has at least ten cities with pop-ups today: " + cities);
  const z6 = CP.cityPins(ca, 6, CITIES), z8 = CP.cityPins(ca, 8, CITIES);
  // Was "at least half as many pins as cities" at zoom 6: a guess about how spread out the cities are. With the Bay Area and Orange
  // County suburbs on file (2026-12-05: 20 cities, 9 pins) the 30 px rule folds them as designed. The rule itself is what is checked
  // now: no two pins sit within the merge distance of each other (a city that could stand apart does), and every city in a pin is.
  const name = (p) => p.city + " (" + Array.from(p.cities, (c) => c.city).join(", ") + ")";
  for (let i = 0; i < z6.length; i++) for (let j = i + 1; j < z6.length; j++) {
    const d = CP.miles(z6[i].ll, z6[j].ll);
    assert.ok(d > CP.mergeMiles(z6[i].ll[0], 6) || d > CP.mergeMiles(z6[j].ll[0], 6), "zoom 6: " + name(z6[i]) + " and " + name(z6[j]) + " are " + d.toFixed(1) + " mi apart, inside the merge distance");
  }
  for (const p of z6) for (const c of p.cities) assert.ok(CP.miles(p.ll, c.ll) <= CP.mergeMiles(p.ll[0], 6) + 0.01, "zoom 6: " + c.city + " folded into " + p.city + " from outside the merge distance");
  assert.ok(z6.length >= 4, "zoom 6: " + z6.length + " pins"); // not two or three clusters (7 before 2026-12-01, when only validated pop-ups were published)
  // The same rule at zoom 8. It was "at most two fewer pins than cities", a guess about how many next-door pairs a day has: on 2027-01-01
  // three pairs stood inside the merge distance and folded as designed.
  for (let i = 0; i < z8.length; i++) for (let j = i + 1; j < z8.length; j++) {
    const d = CP.miles(z8[i].ll, z8[j].ll);
    assert.ok(d > CP.mergeMiles(z8[i].ll[0], 8) || d > CP.mergeMiles(z8[j].ll[0], 8), "zoom 8: " + name(z8[i]) + " and " + name(z8[j]) + " are " + d.toFixed(1) + " mi apart, inside the merge distance");
  }
  for (const p of z8) for (const c of p.cities) assert.ok(CP.miles(p.ll, c.ll) <= CP.mergeMiles(p.ll[0], 8) + 0.01, "zoom 8: " + c.city + " folded into " + p.city + " from outside the merge distance");
  assert.ok(z8.length > z6.length, "zoom 8 splits pins that zoom 6 folds");
  for (const p of z6) assert.ok(p.city, "a pin names its city");
});

test("the page loads citypins.js before app.js and the worker precaches it", () => {
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  const a = html.indexOf('src="citypins.js'), b = html.indexOf('src="app.js');
  assert.ok(a > 0 && b > a, "citypins.js before app.js");
  assert.match(fs.readFileSync(path.join(SITE, "sw.js"), "utf8"), /"\/citypins\.js"/);
});

test("the national tier's options: merge only pins that would overlap, never by a radius", () => {
  // two cities 60 miles apart at zoom 4: the default rule (30 px, at most 40 miles) keeps them apart; a 20 px pin rule
  // with no cap merges them only when 20 px covers 60 miles at that zoom
  const a = item("a", "Alpha", "TX", 30.0, -97.0), b = item("b", "Beta", "TX", 30.87, -97.0);
  const px = CP.milesPerPx(30, 4);
  assert.equal(CP.cityPins([a, b], 4, null).length, 2, "the default cap keeps 60 miles apart");
  assert.equal(CP.cityPins([a, b], 4, null, { mergePx: 20, capMi: Infinity }).length, 20 * px >= 60 ? 1 : 2);
  assert.equal(CP.cityPins([a, b], 4, null, { mergePx: Math.ceil(61 / px), capMi: Infinity }).length, 1, "no radius cap");
  assert.equal(CP.cityPins([a, b], 8, null, { mergePx: 28, capMi: Infinity }).length, 2, "apart once they would not overlap");
});

test("the whole country on a phone (E2): the national merge is 36 px below zoom 5 on a narrow screen", () => {
  // San Francisco and Fresno are about 160 miles apart: at zoom 3 that is about 33 px at their latitude (20 px is 96 miles)
  const two = [item("x1", "San Francisco", "CA", 37.78, -122.42), item("x2", "Fresno", "CA", 36.74, -119.79)];
  assert.equal(CP.cityPins(two, 3, null, { mergePx: 20, capMi: Infinity, narrow: false }).length, 2);
  const one = CP.cityPins(two, 3, null, { mergePx: 20, capMi: Infinity, narrow: true });
  assert.equal(one.length, 1); assert.equal(one[0].n, 2);
  assert.equal(CP.cityPins(two, 5, null, { mergePx: 24, capMi: Infinity, narrow: true }).length, 2, "from zoom 5 the old rule");
  assert.equal(CP.cityPins(two, 3, null, { narrow: true }).length, CP.cityPins(two, 3, null).length, "the state and region band (no mergePx) is unchanged");
});

test("a merged pin's label names its city, or says here when it has none", () => {
  assert.equal(CP.placesLabel(6, "", 1), "6 places here, zoom in");
  assert.equal(CP.placesLabel(1, "", 0), "1 place here, zoom in");
  assert.equal(CP.placesLabel(4, "Dallas", 1), "4 places in Dallas, zoom in");
  assert.equal(CP.placesLabel(4, "Dallas", 2), "4 places in Dallas and 1 more city, zoom in");
  assert.equal(CP.placesLabel(9, "Dallas", 3), "9 places in Dallas and 2 more cities, zoom in");
});
