// The card gate opens its fixtures on the map, so it may only pick events the map shows. On 2026-12-29 it picked a class for a later
// day (site/classday.js keeps those off the map), its card never opened, and the daily run did not publish.
import test from "node:test";
import assert from "node:assert/strict";
import { pickFixtures } from "../tools/card-gate.js";
import { publishedNow } from "../ingest/lib/classday.js";

const now = Date.parse("2026-12-29T19:00:00Z");
const base = { status: "upcoming", validated_by: "finder", via: "meetup", lat: 37.4, lng: -122.1, tz: "America/Los_Angeles", city: "Palo Alto", state: "CA" };
const popup = { ...base, id: "aaaaaa000001", brand: "Short Name", kind: "popup", start: "2027-01-02T13:00:00-08:00" };
const later = { ...base, id: "aaaaaa000002", brand: "A Class With A Very Much Longer Brand Name", kind: "class", start: "2027-01-02T13:00:00-08:00" };
const pick = (at) => pickFixtures([popup, later].filter((e) => publishedNow(e, new Date(at))), [], at).find((f) => f.name === "longest brand").id;

test("a class on a later day is not a card gate fixture; on its own day it is", () => {
  assert.equal(pick(now), popup.id);
  assert.equal(pick(Date.parse("2027-01-02T18:00:00Z")), later.id);
});
