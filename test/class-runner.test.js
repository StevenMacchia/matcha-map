// Piece 5 of the class kind (data/KINDS.md, 2026-12-02): the hourly watch and the review promoter no longer send a class, workshop,
// tasting, fitness session or social event away as "not a pop-up"; it comes in as kind "class" and is still published only when
// validated (ingest/lib/validate.js gateEvents).
import test from "node:test";
import assert from "node:assert/strict";
import { passesWatchRule, hasEventIntent, classWord, asClassIfClass, keepEvent } from "../ingest/lib/write.js";
import { hostItems } from "../ingest/lib/hashtags.js";
import { promote, unsureTable, oldClassHold } from "../ingest/lib/review.js";
import { gateEvents } from "../ingest/lib/validate.js";

test("the watch rule takes a class post as an event; a students-only or invitation-only post stays out", () => {
  assert.ok(passesWatchRule(["Matcha making workshop Saturday 10am, tickets in bio"], { city: "Austin" }), "was refused for want of pop-up words");
  assert.ok(passesWatchRule(["Pilates & Matcha this Sunday at the studio"], { city: "Austin" }));
  assert.ok(passesWatchRule(["Matcha pop-up Sunday"], { city: "Austin" }), "a pop-up as before");
  assert.equal(passesWatchRule(["free matcha at the alumni center, uncg students only"], { city: "Greensboro" }), false);
  assert.equal(passesWatchRule(["matcha pre-orders open"], { city: "Austin" }), false, "no intent of either kind");
  assert.equal(classWord("Matcha tasting at the shop Friday"), "tasting");
  assert.equal(hasEventIntent("invite only matcha evening for creators"), false);
});

test("a candidate with class words and no pop-up words is kind class; a pop-up keeps its kind", () => {
  assert.equal(asClassIfClass({ kind: "popup", title: "Matcha Workshop", description: "Learn to whisk, Dec 12" }).kind, "class");
  assert.equal(asClassIfClass({ kind: "popup", title: "Kumo Matcha pop-up", description: "catch us at the market, class sold out" }).kind, "popup");
  assert.equal(asClassIfClass({ kind: "cafe", title: "Holiday market", description: "matcha tasting booth among 40 vendors" }).kind, "cafe");
});

test("a host's class post is credited to the brand it names, as the hourly watch's host path reads it", () => {
  const host = { handle: "durhamcentralpark", name: "Durham Central Park", city: "Durham", state: "NC", address: "501 Foster St, Durham, NC 27701" };
  const r = hostItems(host, [{ text: "Matcha tasting class with @kumomatcha this Saturday 10am at the park!", source_url: "https://www.instagram.com/p/A/" }], { known: new Set(["durhamcentralpark"]) });
  assert.deepEqual(r.items.map((i) => i.source.id), ["instagram:kumomatcha"]);
});

test("a watch-list class event survives the writer's keep rule; the gate writes it unconfirmed until validated (2026-12-03)", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const e = { id: "w1", brand: "Kumo", source_id: "kumomatcha", kind: "class", category: "matcha", title: "Matcha Workshop", description: "Matcha whisking workshop Dec 12, tickets in bio", venue: "Studio", address: "", city: "Durham", state: "NC", country: "US", start: "2026-12-12T10:00:00-05:00", end: null, tz: "America/New_York", all_day: false, confidence: "likely", status: "upcoming", extracted_by: "rule", source_url: "https://www.instagram.com/p/A/", first_seen: now.toISOString(), last_seen: now.toISOString() };
  assert.equal(keepEvent(e, { sourceIds: new Set(["other"]) }), true);
  const held = gateEvents([{ ...e, hold: "relative day with no trusted post date" }], { now });
  // not validated: written with its hold (validated: false, unconfirmed on the pages, off the pins) and, read this run, queued for a person
  assert.deepEqual([held.publish.length, held.publish[0].hold, held.publish[0].kind, held.held.length], [1, "relative day with no trusted post date", "class", 1], "validation unchanged");
  const ok = gateEvents([{ ...e, validated_by: "caption", validated_from: "https://www.instagram.com/p/A/", validated_quote: "Dec 12" }], { now });
  assert.deepEqual(ok.publish.map((x) => x.kind), ["class"]);
});

test("review: an item the gate held yesterday as 'not a pop-up' comes back as a class when validated; it is no person's call any more", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const i = { brand: "Whisk Co", title: "Matcha Making Class", start: "2026-12-12T10:00:00-05:00", city: "Raleigh", state: "NC", venue: "Studio", source_id: "eventbrite:whisk", source_url: "https://www.eventbrite.com/e/1", confidence: "likely", extracted_by: "rule", via: "eventbrite",
    validated_by: "finder", validated_from: "https://www.eventbrite.com/e/1", hold: "a class, fitness session or social event, not a pop-up (class)", notes: "held: a class, fitness session or social event, not a pop-up (class) (id aaaaaaaaaaaa)", _file: "2026-12-01.json" };
  assert.ok(oldClassHold(i));
  const { candidates } = promote([i], [], { now, overrides: {} });
  assert.deepEqual(candidates.map((c) => [c.kind, !!c.hold]), [["class", false]]);
  assert.equal(unsureTable([i], new Map()).rows.length, 0);
  const unvalidated = { ...i, validated_by: undefined, validated_from: undefined };
  const u = promote([unvalidated], [], { now, overrides: {}, settled: new Map() }).candidates;
  assert.deepEqual(u.map((c) => [c.kind, !!c.hold]), [["class", true]], "no validation: listed unconfirmed with its hold, never a pin");
});
