// Classes on their day (data/KINDS.md, "The event kind class"; Steven, 2026-12-02): site/classday.js is the one rule, run by the map
// in the browser and by every generator through ingest/lib/classday.js. The window at its edges, in the event's own zone.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { classVisible, shownNow, publishedNow, isClass, CLASS_KIND, CLASS_OPENS_DAYS_BEFORE } from "../ingest/lib/classday.js";
import { CLASS_KIND as QUALITY_KIND } from "../ingest/lib/quality.js";

const cls = (o = {}) => ({ id: "c1", kind: "class", start: "2026-12-12T10:00:00-05:00", end: "2026-12-12T12:00:00-05:00", tz: "America/New_York", all_day: false, ...o });

test("one kind word and one window constant, shared with quality.js", () => {
  assert.equal(CLASS_KIND, "class");
  assert.equal(QUALITY_KIND, CLASS_KIND);
  assert.equal(CLASS_OPENS_DAYS_BEFORE, 0);
  assert.ok(isClass(cls()) && !isClass({ kind: "popup" }) && !isClass(null));
});

test("a class with an end: hidden until local midnight of its day, shown until its end", () => {
  const e = cls();
  assert.equal(classVisible(e, "2026-12-12T04:59:59.999Z"), false, "11:59:59 PM the night before in New York");
  assert.equal(classVisible(e, "2026-12-12T05:00:00Z"), true, "local midnight");
  assert.equal(classVisible(e, "2026-12-12T16:59:59.999Z"), true, "a moment before its end");
  assert.equal(classVisible(e, "2026-12-12T17:00:00Z"), false, "at its end");
  assert.equal(classVisible(e, "2026-12-01T12:00:00Z"), false, "ten days before");
});

test("a class with no end (or an end at its start) is shown until the end of its day", () => {
  for (const e of [cls({ end: null }), cls({ end: "2026-12-12T10:00:00-05:00" }), cls({ end: null, all_day: true, start: "2026-12-12T00:00:00-05:00" })]) {
    assert.equal(classVisible(e, "2026-12-12T04:59:59Z"), false);
    assert.equal(classVisible(e, "2026-12-12T05:00:00Z"), true);
    assert.equal(classVisible(e, "2026-12-13T04:59:59.999Z"), true, "11:59:59 PM of its day");
    assert.equal(classVisible(e, "2026-12-13T05:00:00Z"), false, "the next midnight");
  }
});

test("the event's own zone decides, not the visitor's or UTC", () => {
  const la = cls({ start: "2026-12-12T09:00:00-08:00", end: null, tz: "America/Los_Angeles" });
  assert.equal(classVisible(la, "2026-12-12T07:59:59Z"), false, "already Dec 12 in New York and UTC, still Dec 11 in Los Angeles");
  assert.equal(classVisible(la, "2026-12-12T08:00:00Z"), true);
  assert.equal(classVisible(la, "2026-12-13T07:59:59Z"), true);
  assert.equal(classVisible(la, "2026-12-13T08:00:00Z"), false);
  // a daylight-saving day: midnight is still in standard time (-05:00) though the class starts in daylight time (-04:00)
  const dst = cls({ start: "2027-03-14T10:00:00-04:00", end: null });
  assert.equal(classVisible(dst, "2027-03-14T04:59:59Z"), false);
  assert.equal(classVisible(dst, "2027-03-14T05:00:00Z"), true);
  // an unknown zone falls back to the start's written offset
  const odd = cls({ tz: "Nowhere/Atlantis", end: null });
  assert.equal(classVisible(odd, "2026-12-12T04:59:59Z"), false);
  assert.equal(classVisible(odd, "2026-12-12T05:00:00Z"), true);
});

test("shownNow passes everything but a class off its day; publishedNow also needs validated()", () => {
  const pop = { kind: "popup", start: "2026-12-20T10:00:00-05:00", tz: "America/New_York" };
  assert.equal(shownNow(pop, "2026-12-01T12:00:00Z"), true);
  assert.equal(shownNow(cls(), "2026-12-01T12:00:00Z"), false);
  assert.equal(shownNow(cls(), "2026-12-12T15:00:00Z"), true);
  const v = { validated_by: "finder", validated_from: "https://www.eventbrite.com/e/1" };
  assert.equal(publishedNow(cls(v), "2026-12-12T15:00:00Z"), true);
  assert.equal(publishedNow(cls(), "2026-12-12T15:00:00Z"), false, "not validated: never published, on its day or not");
  assert.equal(publishedNow(cls(v), "2026-12-11T15:00:00Z"), false);
});

test("the map loads site/classday.js before app.js, the worker precaches it, and app.js keeps a class that is over out at load", () => {
  const html = fs.readFileSync("site/index.html", "utf8");
  assert.ok(html.indexOf('src="classday.js') > 0 && html.indexOf('src="classday.js') < html.indexOf('src="app.js'));
  assert.match(fs.readFileSync("site/sw.js", "utf8"), /"\/classday\.js"/);
  const app = fs.readFileSync("site/app.js", "utf8");
  assert.ok(app.includes("var CD = window.MatchaClassDay;") && app.includes('(CD ? CD.onMap(e) : e.kind !== "class")'), "app.js filters at load");
});

test("the page publishers take pagedNow (every event, a class only on its day), the pins and crops publishedNow (validated too); the slim file keeps a class with its kind for the map", async () => {
  // owner, 2026-12-03: the pages, listings and feeds carry every event, unvalidated ones marked unconfirmed; the map's pins stay validated
  for (const f of ["gen-pages.js", "gen-feeds.js", "gen-event-pages.js", "gen-weekend.js", "gen-brand-extras.js"]) {
    const src = fs.readFileSync("tools/" + f, "utf8");
    assert.match(src, /pagedNow\(ev\.events, now\)/, f);
    assert.doesNotMatch(src, /\.filter\(validated\)|publishedNow/, f);
  }
  assert.match(fs.readFileSync("tools/city-crops.js", "utf8"), /publishedNow\(e, now\)/, "the crops are of the map: its pins");
  const { pagedNow } = await import("../ingest/lib/classday.js");
  const paged = pagedNow([cls({ validated_by: "finder", validated_from: "https://www.eventbrite.com/e/1" }), cls({ id: "c2", confidence: "likely", hold: "relative day with no trusted post date" }), cls({ id: "c3", kind: "popup", confidence: "likely", hold: "hashtag post with no printed date" })], "2026-12-12T15:00:00Z");
  assert.deepEqual(paged.map((e) => [e.id, e.confidence]), [["c1", cls().confidence], ["c2", "unsure"], ["c3", "unsure"]], "every event on its day; an unvalidated one shows as unconfirmed");
  assert.deepEqual(pagedNow([cls({ id: "c2", hold: "x" })], "2026-12-11T15:00:00Z"), [], "a class off its day stays off the pages");
  const plan = fs.readFileSync("tools/social/plan.js", "utf8");
  assert.match(plan, /const eligible = \(e\) => e && e\.status !== "cancelled" && !isClass\(e\)/, "the posting kit never takes a class");
  const { slimData } = await import("../tools/slim-events.js");
  const v = { validated_by: "finder", validated_from: "https://www.eventbrite.com/e/1" };
  const out = slimData({ generated: "x", events: [cls(v), cls({ id: "c2" })] });
  assert.deepEqual(out.events.map((e) => [e.id, e.kind]), [["c1", "class"]], "validated only; the class keeps its kind");
});

test("the map shows a class ahead of its day and drops it when it is over (owner, 2026-12-30)", async () => {
  const C = globalThis.MatchaClassDay, e = cls({ brand: "Whisk Co", city: "Raleigh", state: "NC", lat: 35.78, lng: -78.64, status: "upcoming" });
  for (const [t, map, ahead] of [["2026-12-01T12:00:00Z", true, true], ["2026-12-12T05:00:00Z", true, false], ["2026-12-12T17:00:00Z", false, false], ["2026-12-20T12:00:00Z", false, false]]) {
    assert.equal(C.onMap(e, t), map, t); assert.equal(C.ahead(e, t), ahead, t);
  }
  assert.equal(C.onMap({ kind: "popup" }), true);
  const { cardHtml } = await import("../site/cards.js");
  const at = (d) => { const s = new Date(Date.now() + d * 864e5).toISOString(); return cardHtml(cls({ id: "aaaaaaaaaaaa", brand: "Whisk Co", city: "Raleigh", state: "NC", venue: "Studio", address: "1 Main St", lat: 35.78, lng: -78.64, status: "upcoming", start: s, end: null, tz: "UTC", description: "Whisk ".repeat(80) }), {}); };
  const early = at(9);
  assert.match(early, /href="\?event=aaaaaaaaaaaa" data-mm-share/);
  assert.doesNotMatch(early, /e\/aaaaaaaaaaaa\/|\.ics/, "no link to a page or file that is not there yet");
  assert.match(at(0), /e\/aaaaaaaaaaaa\/" data-mm-share/, "on its day, its own page");
});

test("a generator run with a class before, on and after its day lists it only on its day (feeds)", async () => {
  const { buildFeeds } = await import("../tools/gen-feeds.js");
  const v = { validated_by: "finder", validated_from: "https://www.eventbrite.com/e/1", brand: "Whisk Co", title: "Matcha Class", city: "Raleigh", state: "NC", venue: "Studio", address: "1 Main St", lat: 35.78, lng: -78.64, status: "upcoming", confidence: "likely", category: "matcha", source_url: "https://www.eventbrite.com/e/1", first_seen: "2026-12-01T00:00:00Z", last_seen: "2026-12-01T00:00:00Z" };
  const cities = JSON.parse(fs.readFileSync("data/cities.json", "utf8")).cities;
  const n = (now) => { const evs = [cls(v)].filter((e) => publishedNow(e, now)); return buildFeeds({ events: evs, cities, now: new Date(now), generated: now }).counts.events; };
  assert.equal(n("2026-12-11T15:00:00Z"), 0, "the day before");
  assert.equal(n("2026-12-12T15:00:00Z"), 1, "its day");
});

test("asking again about the same zone gives each instant its own day (formatters are kept, answers are not)", () => {
  const e = cls({ end: null });
  for (const [t, want] of [["2026-12-12T04:59:59.999Z", false], ["2026-12-12T05:00:00Z", true], ["2026-12-12T05:00:30Z", true], ["2026-12-12T04:59:00Z", false], ["2026-12-13T05:00:00Z", false], ["2026-12-13T04:59:59Z", true]]) assert.equal(classVisible(e, t), want, t);
  assert.equal(classVisible({ ...e, tz: "Not/AZone" }, "2026-12-12T05:00:00Z"), true, "an unknown zone still falls back to the written offset");
});
