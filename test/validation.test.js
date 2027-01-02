// validated_by (docs/VALIDATION.md): every candidate says what prints its date, or why it is held. Caption lines are the first lines of
// real hashtag and brand posts held on 2026-12-01 (data/events.json); page lines are the real ones of test/website-relative.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { extract } from "../ingest/lib/extract.js";
import { itemToCandidates } from "../ingest/lib/pipeline.js";
import { flyerFields, compactFields } from "../ingest/lib/flyer.js";
import { validationFor, kindFor, HOLD, isValidated } from "../ingest/lib/validate.js";
import { mergeEvents, clean, keptValidation } from "../ingest/lib/write.js";
import { toCandidate, itemValidation } from "../ingest/lib/review.js";
import { seriesItemsOf } from "../ingest/lib/series.js";

const NOW = new Date("2026-12-01T23:00:00Z");
const POSTED = "2026-12-01T15:00:00+0000";
const BRAND = { id: "glendora-matcha", brand: "Some Matcha", home_city: "Glendora", home_state: "CA", instagram: "somematcha", schedule_kind: "manual", adapter: "manual" };
const HASHTAG = { id: "hashtag:tucsonvegan", brand: "Tucson Vegan", home_city: "Tucson", home_state: "AZ", instagram: "tucsonvegan", schedule_kind: "manual", adapter: "manual" };
const post = (text, extra = {}) => ({ source_url: "https://www.instagram.com/p/DgYwg_KmI-X/", text, published_at: POSTED, media_type: "IMAGE", ...extra });
const one = async (raw, src) => (await itemToCandidates(raw, src, NOW, src.instagram));

test("the extractor says where a date came from and quotes it", () => {
  const [c] = extract(post("We’re so excited to be joining Vegan Night this December 5th! 4502 N 1st Ave, Tucson, AZ"), { source: HASHTAG, now: NOW });
  assert.equal(c.date_from, "explicit");
  assert.equal(c.date_quote, "December 5th");
  assert.equal(c.range, false);
  const [r] = extract(post("In honor of our next mom & daughter pop-up this Friday, here’s a little photo dump"), { source: BRAND, now: NOW });
  assert.equal(r.date_from, "relative");
  const [h] = extract({ source_url: "https://ma.to/event/x", text: "x", hints: { start: "2026-12-06T10:00:00-05:00", city: "Raleigh", state: "NC" } }, { source: {}, now: NOW });
  assert.equal(h.date_from, "hint");
});

test("a relative day needs a trusted post date: a paste or a page with none places nothing", () => {
  const VD_AUGUST = "Saiko Matcha will be having a pop-up onsite at Village District this weekend. They’ll be located outside of 2020 Cameron Street this Saturday & Sunday...";
  assert.equal(extract({ source_url: "u", text: VD_AUGUST, manual: true }, { source: BRAND, now: NOW }).length, 0);
  assert.ok(extract({ source_url: "u", text: VD_AUGUST, published_at: POSTED }, { source: BRAND, now: NOW }).length > 0);
});

test("a range of three days or more is marked; two days and lists are not", () => {
  const days = (t) => extract(post(t), { source: BRAND, now: NOW }).map((c) => [c.start.slice(5, 10), c.range]);
  assert.deepEqual(days("Pop-up at The Atelier Dec 4-6"), [["12-04", true], ["12-05", true], ["12-06", true]]);
  assert.deepEqual(days("Pop-up at The Atelier Dec 1 - 12"), [["12-01", true], ["12-12", true]]);
  assert.deepEqual(days("Pop-up at The Atelier Dec 5-6"), [["12-05", false], ["12-06", false]]);
  assert.deepEqual(days("Pop-up at The Atelier Dec 5 & 12"), [["12-05", false], ["12-12", false]]);
});

test("a brand's own post is a caption validation, with the post URL and the printed date", async () => {
  const [c] = await one(post("Catch us Dec 6 at @themarket, 10am-2pm"), BRAND);
  assert.equal(c.validated_by, "caption");
  assert.equal(c.validated_from, "https://www.instagram.com/p/DgYwg_KmI-X/");
  assert.equal(c.validated_quote, "Dec 6");
  assert.equal(c.hold, null);
  // a relative day in the brand's own post is placed against the post's own date: still the caption
  const [r] = await one(post("In honor of our next mom & daughter pop-up this Friday at 242 W Baseline Rd, Glendora, CA"), BRAND);
  assert.equal(r.validated_by, "caption");
});

test("a hashtag post counts only with an explicit date and a printed place", async () => {
  const [ok] = await one(post("We’re so excited to be joining Vegan Night this December 5th! 4502 N 1st Ave, Tucson, AZ", { hints: { city: "Tucson", state: "AZ" } }), HASHTAG);
  assert.equal(ok.validated_by, "caption");
  assert.equal(ok.validated_quote, "December 5th");
  const [rel] = await one(post("In honor of our next mom & daughter pop-up this Friday at 242 W Baseline Rd, Glendora, CA", { hints: { city: "Glendora", state: "CA" } }), { ...HASHTAG, id: "hashtag:glendora" });
  assert.equal("validated_by" in rel, false, "absent means not validated");
  assert.equal(rel.hold, HOLD.hashtagDate);
  const [noPlace] = await one(post("We are back on December 5th", { hints: { city: "Houston", state: "TX" } }), { ...HASHTAG, id: "hashtag:thewoodlandstx", home_city: "Houston", home_state: "TX" });
  assert.equal(noPlace.hold, HOLD.hashtagPlace);
});

test("one post spread over a range is held", async () => {
  const cs = await one(post("Alma Matcha at The Atelier, Dec 1-6. 12 days. 12 reasons to come together"), { ...BRAND, id: "alma-matcha", home_city: "Fort Lauderdale", home_state: "FL" });
  assert.equal(cs.length, 6);
  for (const c of cs) { assert.equal(isValidated(c), false); assert.equal(c.hold, HOLD.range); }
});

test("finders, pages and pastes by source kind", () => {
  assert.equal(kindFor({ source_url: "https://ma.to/event/a" }, { id: "mato:abc" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://www.eventbrite.com/e/1" }, { id: "eventbrite:x" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://example.com/events" }, { id: "saiko", schedule_kind: "website", adapter: "website" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://example.com/cal.ics" }, { id: "x", schedule_kind: "ics" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://www.instagram.com/p/abc/", media_type: "IMAGE" }, { id: "saiko", schedule_kind: "website", adapter: "website" }).kind, "caption", "a Graph post of a website source is its caption");
  assert.equal(kindFor({ source_url: "https://www.instagram.com/p/abc/", manual: true }, BRAND).kind, null, "a pasted caption was not read from the post");
  assert.equal(validationFor({ source_url: "https://www.instagram.com/p/abc/", manual: true }, BRAND, { date_from: "explicit", date_quote: "Dec 6" }).hold, HOLD.paste);
  assert.equal(kindFor({ source_url: "https://news.example/a", manual: true }, BRAND).kind, "manual");
  assert.equal(kindFor({ source_url: "https://bsky.app/x" }, { id: "bluesky:x" }).kind, null);
  assert.equal(kindFor({ source_url: "https://www.instagram.com/p/abc/", validation: "ocr", ocr_text: "DEC 6" }, BRAND).kind, "ocr");
  // a search snippet's post date is the search engine's: a relative day there is held
  assert.equal(validationFor({ source_url: "https://www.instagram.com/p/abc/", published_at: POSTED }, { id: "instagram:abc" }, { date_from: "relative" }).hold, HOLD.relative);
  assert.equal(validationFor({ source_url: "https://www.instagram.com/p/abc/", published_at: POSTED }, { id: "instagram:abc" }, { date_from: "explicit", date_quote: "Dec 6" }).validated_by, "caption");
  assert.equal(validationFor({ source_url: "not a url" }, { id: "mato:x" }, { date_from: "hint" }).hold, HOLD.noUrl);
  assert.equal(validationFor({ source_url: "https://x.example/a", published_at: POSTED, media_type: "IMAGE" }, BRAND, { date_from: "model" }).hold, HOLD.model);
});

test("the writer keeps validated_by, drops a malformed one, and a fresh reading of the same page decides", () => {
  const v = { validated_by: "caption", validated_from: "https://www.instagram.com/p/a/", validated_quote: "Dec 6" };
  const pick = (e) => ({ validated_by: e.validated_by, validated_from: e.validated_from, validated_quote: e.validated_quote });
  assert.deepEqual(pick(clean(v)), v);
  for (const bad of [{ validated_by: "hashtag", validated_from: "https://x" }, { validated_by: "caption" }, { validated_by: "caption", validated_from: "nope" }, {}]) {
    const o = clean(bad);
    for (const k of ["validated_by", "validated_from", "validated_quote"]) assert.equal(k in o, false, JSON.stringify(bad) + " " + k);
  }
  assert.equal(isValidated(v), true);
  const base = { brand: "B", source_id: "b", title: "B pop-up", start: "2026-12-06T10:00:00-05:00", tz: "America/New_York", venue: "V", city: "Raleigh", state: "NC", confidence: "likely", extracted_by: "rule", source_url: "https://www.instagram.com/p/a/" };
  const first = mergeEvents([], [{ ...base, ...v }], { now: NOW }).events;
  assert.deepEqual(pick(first[0]), v);
  // same page read again with nothing printed: the fresh reading wins
  assert.equal("validated_by" in mergeEvents(first, [{ ...base, hold: HOLD.relative }], { now: NOW }).events[0], false);
  // another page with nothing printed: the first page's validation stands
  assert.deepEqual(keptValidation(first[0], { source_url: "https://www.instagram.com/p/b/" }), v);
});

test("review items: hand-written files are manual, finder run files are finders, series projections carry none", () => {
  const url = "https://letitsimmernewsletter.substack.com/p/x";
  assert.deepEqual(itemValidation({ _file: "sweep-texas.json" }, url), { validated_by: "manual", validated_from: url });
  assert.deepEqual(itemValidation({ _file: "2026-11-30.json", notes: "found by mato" }, "https://ma.to/event/a"), { validated_by: "finder", validated_from: "https://ma.to/event/a" });
  assert.deepEqual(itemValidation({ _file: "2026-11-30.json", notes: "found by brave" }, url), {});
  assert.deepEqual(itemValidation({ _file: "sweep-texas.json", hold: HOLD.range }, url), {}, "a held item stays held");
  const c = toCandidate({ brand: "B", state: "NC", city: "Raleigh", start: "2026-12-06", source_url: url, confidence: "likely", _file: "2026-11-30.json", notes: "found by brave" });
  assert.equal(isValidated(c), false);
  assert.ok(c.hold);
  const s = { id: "s1", brand: "B", source_id: "b", title: "B at the market", weekdays: [6], tz: "America/New_York", city: "Raleigh", state: "NC", source_url: url, until: "2026-12-20" };
  const items = seriesItemsOf(s, NOW, {});
  assert.ok(items.length > 0);
  for (const i of items) { assert.equal(i.hold, HOLD.series); assert.equal(isValidated(toCandidate(i)), false); }
});

// ---- rung 2: the publish gate ------------------------------------------------------------------------------------------------
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeEvents, readEvents } from "../ingest/lib/write.js";
import { gateEvents, legacyValidation, spreadPosts, descriptionDates } from "../ingest/lib/validate.js";
import { promote, readReview, unsureTable } from "../ingest/lib/review.js";

const ev0 = (o = {}) => ({ id: "e1", brand: "Some Matcha", source_id: "some-matcha", kind: "popup", category: "matcha", title: "Some Matcha pop-up", start: "2026-12-06T10:00:00-05:00", end: null, tz: "America/New_York", all_day: false, venue: "The Market", address: "", city: "Raleigh", state: "NC", country: "US", confidence: "likely", status: "upcoming", extracted_by: "rule", source_url: "https://www.instagram.com/p/abc/", first_seen: "2026-11-30T12:00:00Z", last_seen: "2026-11-30T12:00:00Z", ...o });
// A stored brand post keeps the words of its date (source of the legacy caption check): the default first line prints the row's own day.
const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ev = (o = {}) => { const e = ev0(o); if (!("description" in o)) e.description = `Pop-up ${MON3[+e.start.slice(5, 7) - 1]} ${+e.start.slice(8, 10)}`; return e; };

test("the gate writes every event, an unvalidated one with its reason; the review folder gets the upcoming ones new or read this run (owner, 2026-12-03)", () => {
  const ok = ev({ id: "a", validated_by: "caption", validated_from: "https://www.instagram.com/p/abc/" });
  // c arrives with neither a validation nor a hold: the legacy rule classifies it (the brand's own post: caption)
  const read = ev({ id: "b2", hold: HOLD.range, last_seen: NOW.toISOString() }); // read again this run: queued for a person again
  const g = gateEvents([ok, ev({ id: "b", hold: HOLD.range }), read, ev({ id: "c" }), ev({ id: "d", source_id: "bluesky:x", source_url: "https://bsky.app/p/1" }), ev({ id: "old", hold: HOLD.range, start: "2026-11-01T10:00:00-05:00" })], { now: NOW });
  assert.deepEqual(g.publish.map((e) => [e.id, e.validated_by, e.hold]), [["a", "caption", undefined], ["b", undefined, HOLD.range], ["b2", undefined, HOLD.range], ["c", "caption", undefined], ["d", undefined, HOLD.noValidator], ["old", undefined, HOLD.range]]);
  assert.deepEqual(g.held.map((h) => [h.event.id, h.reason]), [["b2", HOLD.range], ["d", HOLD.noValidator]], "a row only carried over is not queued again, and a past one never");
});

test("writeEvents writes every event, the unvalidated ones unconfirmed, and puts the held ones in the review folder too (owner, 2026-12-03)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const dataPath = path.join(dir, "data", "events.json"), sitePath = path.join(dir, "site", "events.json");
  writeEvents([ev({ id: "a", validated_by: "finder", validated_from: "https://ma.to/event/a" }), ev({ id: "b", hold: HOLD.hashtagDate, source_id: "hashtag:x", last_seen: NOW.toISOString() })], { now: NOW, dataPath, sitePath });
  const out = JSON.parse(fs.readFileSync(dataPath, "utf8")).events;
  assert.deepEqual(out.map((e) => [e.id, e.validated, e.hold]), [["a", true, undefined], ["b", false, HOLD.hashtagDate]]);
  assert.equal(out[0].validated_by, "finder");
  assert.equal("hold" in out[0], false);
  assert.deepEqual(JSON.parse(fs.readFileSync(sitePath, "utf8")).events.map((e) => e.id), ["a", "b"], "the site copy carries every event; the slim file cuts the pins");
  const items = readReview(path.join(dir, "data", "review"));
  assert.equal(items.length, 1);
  assert.equal(items[0].hold, HOLD.hashtagDate);
  assert.match(items[0].notes, /held: hashtag post with no printed date \(id b\)/);
  // a held likely item is promoted unconfirmed (it keeps its hold, so it never validates); one a person settled stays; a person still
  // sees it in the review table whatever its confidence
  const r = promote(items, [], { now: NOW, settled: new Map() });
  assert.deepEqual([r.candidates.length, r.candidates[0].hold, r.candidates[0].validated_by, r.stats.unconfirmed, r.stats.held], [1, HOLD.hashtagDate, undefined, 1, 0]);
  const r2 = promote(items, [], { now: NOW, settled: new Map([[`${items[0].source_url}|${String(items[0].start).slice(0, 10)}`, { why: "not a pop-up" }]]) });
  assert.deepEqual([r2.candidates.length, r2.stats.held], [0, 1]);
  assert.equal(unsureTable(items, new Map()).rows.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("legacy events: classified from stored fields; hashtag finds need the date in the stored first line", () => {
  // real first caption lines (data/events.json, 2026-12-01)
  const vegan = ev({ id: "f02c99dd6540", source_id: "hashtag:tucsonvegan", start: "2026-12-05T00:00:00-07:00", tz: "America/Phoenix", all_day: true, address: "4502 N 1st Ave", venue: "", description: "We’re so excited to be joining Vegan Night this December 5th!" });
  assert.deepEqual(legacyValidation(vegan), { validated_by: "caption", validated_from: "https://www.instagram.com/p/abc/", validated_quote: "December 5th" });
  assert.equal(descriptionDates(vegan), "December 5th");
  const glendora = ev({ source_id: "hashtag:glendora", start: "2026-12-04T18:00:00-08:00", address: "242 W Baseline Rd", description: "In honor of our next mom & daughter pop-up this Friday, here’s a little photo dump from our last one" });
  assert.equal(legacyValidation(glendora).hold, HOLD.hashtagDate);
  const woodlands = ev({ source_id: "hashtag:thewoodlandstx", start: "2026-12-05T00:00:00-06:00", venue: "", description: "We are back on December 5th at solidcore The Woodlands" });
  assert.equal(legacyValidation(woodlands).hold, HOLD.hashtagPlace);
  // a date in the first line that is another day does not validate this one
  assert.equal(legacyValidation({ ...vegan, start: "2026-12-12T00:00:00-07:00" }).hold, HOLD.hashtagDate);
  assert.equal(legacyValidation(ev({ series: { id: "s", projected: true } })).hold, HOLD.series);
  assert.equal(legacyValidation(ev({ source_id: "mato:x", source_url: "https://ma.to/event/x" })).validated_by, "finder");
  assert.equal(legacyValidation(ev({ extracted_by: "sweep", source_url: "https://letitsimmernewsletter.substack.com/p/x" })).validated_by, "manual");
  const unproved = ev({ extracted_by: "sweep", source_url: "https://kettl.co/products/x", hold: "the quoted line does not print 2027-01-02" });
  assert.deepEqual(legacyValidation(unproved), { hold: unproved.hold }, "a sweep row its quote did not prove is not released by a later read");
  assert.deepEqual(legacyValidation(ev({ extracted_by: "sweep", hold: HOLD.paste })), { hold: HOLD.paste }, "a date typed in from a social post stays held when it is read back; only data/overrides.json confirms it");
  assert.equal(legacyValidation(ev()).validated_by, "caption");
  assert.equal(legacyValidation(ev({ source_id: "x", source_url: "https://www.shopvillagedistrict.com/events/" }), { source: { adapter: "website", schedule_kind: "website" } }).hold, HOLD.pageLegacy, "a page reading from before the explicit-date fix");
  assert.equal(legacyValidation(ev({ source_id: "x", source_url: "https://ma.to/venue/x" }), { source: { adapter: "mato", schedule_kind: "website" } }).validated_by, "finder");
  assert.equal(legacyValidation(ev({ source_id: "bluesky:x", source_url: "https://bsky.app/p/1" })).hold, HOLD.noValidator);
});

test("legacy events: one post that made 3+ all-day events on consecutive days is held (Alma Matcha, reel DgIjIFBuX9u)", () => {
  const reel = "https://www.instagram.com/reel/DgIjIFBuX9u/";
  const alma = ["01", "02", "03", "04", "05", "06"].map((d) => ev({ id: "alma" + d, source_id: "alma-matcha", source_url: reel, all_day: true, start: `2026-12-${d}T00:00:00-05:00`, description: "12 days. 12 reasons to come together" }));
  const saturdays = ["05", "12", "19"].map((d) => ev({ id: "sat" + d, source_url: "https://www.instagram.com/p/sats/", all_day: true, start: `2026-12-${d}T00:00:00-05:00` }));
  const spread = spreadPosts([...alma, ...saturdays]);
  assert.deepEqual([...spread], [reel]);
  for (const e of alma) assert.equal(legacyValidation(e, { spread }).hold, HOLD.range);
  for (const e of saturdays) assert.equal(legacyValidation(e, { spread }).validated_by, "caption", "a post that lists several dates gives several events");
});

test("readEvents applies the legacy rule to rows stored without validated_by, and keeps stored ones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "legacy-"));
  const p = path.join(dir, "events.json");
  const stored = { validated_by: "manual", validated_from: "https://example.com/a" };
  fs.writeFileSync(p, JSON.stringify({ events: [ev({ id: "x" }), ev({ id: "y", source_id: "hashtag:y", description: "come by!" }), ev({ id: "z", ...stored })] }));
  const got = Object.fromEntries(readEvents(p).map((e) => [e.id, e]));
  assert.equal(got.x.validated_by, "caption");
  assert.equal(got.y.hold, HOLD.hashtagDate);
  assert.equal("validated_by" in got.y, false);
  assert.equal(got.z.validated_by, "manual");
  assert.equal(got.z.validated_from, "https://example.com/a");
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- web pages (trust lane, 2026-12-01): a page is a finder only when the line printed the date and the item has noRelative ----
import website from "../ingest/adapters/website.js";

test("a brand's or host's page: finder only for a printed date on an item with noRelative", async () => {
  const SAIKO = { id: "saiko-matcha", brand: "Saiko Matcha", home_city: "Raleigh", home_state: "NC", schedule_kind: "website", adapter: "website", schedule_url: "https://saikomatchahouse.com/" };
  // the real lines of Saikō's own home page (test/website-relative.test.js), read through the adapter
  const html = `<html><body>${["BLACK FRIDAY WEEKEND", "Nov 27", "10AM-2PM", "MODE @ The Village District", "Nov 28th", "11AM - 3PM", "Maeve @ The Village District"].map((l) => `<p>${l}</p>`).join("")}</body></html>`;
  const items = await website.fetch(SAIKO, { now: new Date("2026-11-20T12:00:00Z"), fetcher: { get: async () => ({ ok: true, status: 200, text: html }) } });
  assert.ok(items.length > 0 && items.every((i) => i.noRelative === true));
  const cs = (await Promise.all(items.map((i) => itemToCandidates(i, SAIKO, new Date("2026-11-20T12:00:00Z"), null)))).flat();
  assert.ok(cs.length > 0);
  for (const c of cs) { assert.equal(c.validated_by, "finder"); assert.equal(c.validated_from, "https://saikomatchahouse.com/"); assert.ok(c.validated_quote); }
  // the same line from a page item without the flag (not the explicit-date reader) is held
  assert.equal(validationFor({ source_url: "https://saikomatchahouse.com/", text: "MODE Nov 28th" }, SAIKO, { date_from: "explicit", date_quote: "Nov 28th" }).hold, HOLD.pageFlag);
  // a finder never validates a relative word
  assert.equal(validationFor({ source_url: "https://ma.to/event/a", published_at: POSTED }, { id: "mato:a" }, { date_from: "relative" }).hold, HOLD.relative);
});

test("legacy page readings from before the explicit-date fix are held; the page's next read validates them again", () => {
  const SRC = { adapter: "website", schedule_kind: "website" };
  // Central Matcha's find-us page: "Saturday - Barton Creek Farmers Market ..." became Dec 5 and Dec 6 (docs/DISCOVERY-YIELD.md)
  const central = ev({ id: "central-dec5", source_id: "central-matcha", source_url: "https://centralmatcha.com/pages/find-us", all_day: true, start: "2026-12-05T00:00:00-06:00" });
  assert.equal(legacyValidation(central, { source: SRC }).hold, HOLD.pageLegacy);
  assert.equal(legacyValidation({ ...central, extracted_by: "sweep" }, { source: SRC }).validated_by, "manual", "a hand entry cites the page itself");
  assert.equal(legacyValidation({ ...central, source_url: "https://www.instagram.com/p/x/" }, { source: SRC }).validated_by, "caption", "the source's own Graph post");
  assert.equal(legacyValidation({ ...central, source_url: "https://ma.to/venue/central" }, { source: { adapter: "mato", schedule_kind: "website" } }).validated_by, "finder");
  assert.equal(legacyValidation(ev({ source_id: "ownsites:x", source_url: "https://brand.example/events" })).hold, HOLD.pageLegacy);
  // the page read again: a fresh, validated reading of the same id replaces the held one
  const fresh = { ...central, validated_by: "finder", validated_from: "https://centralmatcha.com/pages/find-us", validated_quote: "Dec 5" };
  const m = mergeEvents([{ ...central, ...legacyValidation(central, { source: SRC }) }], [fresh], { now: NOW }).events[0];
  assert.equal(m.validated_by, "finder");
  assert.equal("hold" in m, false);
});

// ---- rung 3: hand validations, series, hand-entry kinds ---------------------------------------------------------------------
import { seriesCandidates } from "../ingest/lib/series.js";
import { handValidation } from "../ingest/lib/validate.js";

test("a hand validation in data/overrides.json sets the fields on that id and releases it; anything else is ignored", () => {
  const ovs = {
    a: { validated_by: "caption", validated_from: "https://www.instagram.com/p/DgETgM-D2KL/", why: "caption prints Dec 6, checked by hand", validated_quote: "ignored" },
    b: { validated_by: "hashtag", validated_from: "https://x.example" },
    c: { validated_by: "finder", validated_from: "not a url" },
    d: { drop: true, why: "a drop is not a validation" },
  };
  assert.deepEqual(handValidation(ovs.a), { validated_by: "caption", validated_from: "https://www.instagram.com/p/DgETgM-D2KL/" });
  for (const k of ["b", "c", "d"]) assert.equal(handValidation(ovs[k]), null, k);
  const g = gateEvents(["a", "b", "c", "d"].map((id) => ev({ id, source_id: "hashtag:x", hold: HOLD.hashtagDate })), { now: NOW, overrides: ovs });
  assert.deepEqual(g.publish.map((e) => [e.id, e.validated_by, "hold" in e]), [["a", "caption", false], ["b", undefined, true], ["c", undefined, true], ["d", undefined, true]]);
  assert.deepEqual(g.held.map((h) => h.event.id), [], "held on an earlier run and only carried over: written unconfirmed, not queued again");
});

test("writeEvents reads the hand validations beside the data file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hand-"));
  const dataPath = path.join(dir, "data", "events.json");
  fs.mkdirSync(path.dirname(dataPath), { recursive: true });
  fs.writeFileSync(path.join(dir, "data", "overrides.json"), JSON.stringify({ h1: { validated_by: "finder", validated_from: "https://ma.to/event/x", why: "listed on ma.to" } }));
  writeEvents([ev({ id: "h1", hold: HOLD.relative }), ev({ id: "h2", hold: HOLD.relative })], { now: NOW, dataPath, sitePath: path.join(dir, "site", "events.json") });
  const out = JSON.parse(fs.readFileSync(dataPath, "utf8")).events;
  assert.deepEqual(out.map((e) => [e.id, e.validated_by, e.validated_from, e.validated]), [["h1", "finder", "https://ma.to/event/x", true], ["h2", undefined, undefined, false]]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a held review item validated by hand is released by its id", () => {
  const item = { brand: "Friends' Matcha", start: "2026-12-06T11:00", city: "San Diego", state: "CA", source_url: "https://www.instagram.com/p/DgETgM-D2KL/", confidence: "likely", hold: HOLD.hashtagDate, notes: `held: ${HOLD.hashtagDate} (id 56fe399aee68)`, _file: "2026-12-01.json" };
  const u = promote([item], [], { now: NOW, overrides: {}, settled: new Map() }); // not validated: promoted unconfirmed, its hold kept
  assert.deepEqual([u.candidates.length, u.candidates[0].hold, u.stats.unconfirmed, u.stats.released], [1, HOLD.hashtagDate, 1, undefined]);
  const r = promote([item], [], { now: NOW, settled: new Map(), overrides: { "56fe399aee68": { validated_by: "caption", validated_from: "https://www.instagram.com/p/DgETgM-D2KL/" } } });
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0].validated_by, "caption");
  assert.equal(r.stats.released, 1);
});

test("series: a stored date with a series record is a projection unless the rules read it from a post; a written projection is not 'listed'", () => {
  // Let it Simmer's "Tuesdays at Nakagawa" became dated rows through a sweep file and through series.js (accuracy-audit, 2026-12-01)
  const s = { id: "nichos-nakagawa-tuesdays", projected: false };
  assert.equal(legacyValidation(ev({ extracted_by: "sweep", series: s, source_url: "https://letitsimmernewsletter.substack.com/p/x" })).hold, HOLD.series);
  assert.equal(legacyValidation(ev({ extracted_by: "manual", series: s, source_url: "https://letitsimmernewsletter.substack.com/p/x" })).hold, HOLD.series);
  assert.equal(legacyValidation(ev({ extracted_by: "rule", series: s })).validated_by, "caption", "a dated post the series flagged");
  const base = { id: "t-sat", brand: "Test Matcha", source_id: "test-matcha", title: "Test Matcha at the Market", weekdays: [6], start_time: "09:00", end_time: "13:00", tz: "America/Chicago", until: "2026-12-12", extend: false, venue: "Town Market", address: "1 Main St", city: "Austin", state: "TX", source_url: "https://example.com/find-us" };
  const written = { id: "w1", brand: "Test Matcha", source_id: "test-matcha", start: "2026-12-05T09:00:00-06:00", tz: "America/Chicago", venue: "Town Market", address: "1 Main St", city: "Austin", state: "TX", hold: HOLD.series };
  const r = seriesCandidates([base], [written], { sources: [], now: NOW });
  const c = r.candidates.find((x) => x.id === "w1");
  assert.ok(c, "it still merges into the held row");
  assert.equal(c.series.projected, true, "an unvalidated held row does not make the date listed");
  assert.equal(isValidated(c), false);
});

test("hand entries are named by what they cite", () => {
  assert.equal(legacyValidation(ev({ extracted_by: "sweep", source_url: "https://www.instagram.com/p/Df7dbZiG7Qz" })).validated_by, "caption");
  assert.equal(legacyValidation(ev({ extracted_by: "sweep", source_url: "https://www.eventbrite.com/e/dream-tea-nyc-at-timeout-market-dumbo-tickets-2004635514788" })).validated_by, "finder");
  assert.equal(legacyValidation(ev({ extracted_by: "manual", source_url: "https://littlefootmatcha.com/pages/find-us" }), { source: { website: "https://littlefootmatcha.com/" } }).validated_by, "finder", "the brand's own site");
  assert.equal(legacyValidation(ev({ extracted_by: "sweep", source_url: "https://www.kqed.org/arts/x" })).validated_by, "manual");
});

// ---- OCR (ocr-menus lane, commit 63caf55e3: raw.validation "ocr", raw.ocr_text, raw.ocr {dates, rows}) --------------------------
// The shapes of its SLC flyer fixture (test/ocr-posts.test.js on that branch): the caption names no date, the picture prints it.
test("ocr: a date the picture printed is validated by ocr with the printed row; a caption date is judged as a caption", async () => {
  const at = new Date("2026-07-20T20:00:00Z");
  const SLC = { id: "brandhandle", brand: "Brand", home_city: "Salt Lake City", home_state: "UT", instagram: "brandhandle", schedule_kind: "manual", adapter: "manual" };
  const flyer = { source_url: "https://www.instagram.com/p/DSLC1/", text: "Our first SLC matcha pop-up with Long An Market! All the details on the flyer", published_at: "2026-07-20T18:00:00+0000", media_type: "IMAGE",
    validation: "ocr", ocr_text: "MATCHA POP-UP\nSaturday, August 9th, 2026\nLong An Market", ocr: { dates: ["2026-08-09"], rows: ["Saturday, August 9th, 2026"], weekday: true, passes: ["grey"] } };
  // Since 2026-12-05 (ocr-yield lane) a flyer date needs a printed place too: with no venue or street read, the row is unconfirmed...
  const [held] = await itemToCandidates(flyer, SLC, at, "brandhandle");
  assert.equal(held.validated_by, undefined);
  assert.equal(held.hold, HOLD.ocrPlace);
  // ...and the flyer reader (ingest/lib/flyer.js) reads "Long An Market" on its own line as the venue, which validates it.
  const rows = flyer.ocr_text.split("\n").map((t, i) => ({ text: t, conf: 95, y: i * 10, lines: [] }));
  const f = flyerFields([{ rows }], { ref: { y: 2026, mo: 7, d: 20 }, published_at: flyer.published_at, index: null });
  assert.equal(f.venue.name, "Long An Market");
  const [c] = await itemToCandidates({ ...flyer, ocr_fields: compactFields(f) }, SLC, at, "brandhandle");
  assert.equal(c.start.slice(0, 10), "2026-08-09");
  assert.equal(c.venue, "Long An Market");
  assert.equal(c.validated_by, "ocr");
  assert.equal(c.validated_from, "https://www.instagram.com/p/DSLC1/");
  assert.equal(c.validated_quote, "August 9th, 2026");
  assert.equal(c.description, "Our first SLC matcha pop-up with Long An Market! All the details on the flyer", "card text stays the caption");
  // a date that is not among the picture's dates is not ocr: here the caption prints it, so it is the caption's
  const [d] = await itemToCandidates({ ...flyer, text: "Pop-up Aug 16 at Long An Market", ocr_text: "Long An Market", ocr: { dates: ["2026-08-09"], rows: [] } }, SLC, at, "brandhandle");
  assert.equal(d.start.slice(0, 10), "2026-08-16");
  assert.equal(d.validated_by, "caption");
  // a day from picture text that did not pass the OCR checks (not in raw.ocr.dates) and is not in the caption is held
  assert.equal(validationFor({ ...flyer, ocr: { dates: [] } }, SLC, { start: "2026-08-09T00:00:00-06:00", date_from: "explicit", date_quote: "August 9th, 2026" }).hold, HOLD.ocrUnchecked);
});

// ---- rung 4: the accuracy-audit lane's code causes (docs/ACCURACY.md on claude/accuracy-audit-6eae5f), each from its real text ------
import { findDates, refDate as refOf, postTimeOf, notAnEventPost } from "../ingest/lib/extract.js";
import { keepEvent } from "../ingest/lib/write.js";

const days = (text, at = "2026-11-29T15:00:00Z") => findDates(text, refOf(at, "America/New_York")).map((g) => g.dates.map((d) => `${d.mo}/${d.d}`).join(",")).join(" ");

test("cause 3: recipe measures and a rating are not dates; a numeric date with a date context still is", () => {
  assert.equal(days("nexo cafe perfect matcha 4/5"), "", "22426f6c3888 became April 5");
  assert.equal(days("EPISODE 1: Christmas in the Caribbean Cafe Series - Jamaican Black Cake/Christmas Cake Latte 1/2 cup milk 1/8 tsp nutmeg 3/4 oz syrup"), "");
  assert.equal(days("BOO-BE MATCHA LATTE: 1/2 tsp matcha, 1/4 cup oat milk"), "");
  assert.equal(days("rated it 8/10 honestly"), "");
  assert.equal(days("Pop-up 12/5 11am-3pm at the market"), "12/5");
  assert.equal(days("Pop-up Sat 1/2 at Foo Market"), "1/2", "a weekday before it makes 1/2 a date");
  assert.equal(days("MOMOKO MART 11/08"), "11/8");
});

test("cause 6: opening hours are a schedule, not dates", () => {
  assert.equal(days("Jane's Matcha in Jersey City. A matcha tearoom at 93 Franklin Street, open Tuesday to Friday 7am–4pm and weekends 9am–5pm"), "");
  assert.equal(days("Opened Wednesday-SAT 11-4.00pm!"), "");
  assert.equal(days("See you this Saturday at the market!"), "12/5", "a one-off weekday is still a date");
});

test("cause 4: a post with no timestamp takes its year from the shortcode, and the writer measures staleness from the post", () => {
  // Tea Pulse NYC's post p/DVyqkOQjvuv was made in March 2026; its "Mar 7" was read against the run day and became Mar 7, 2027
  const made = postTimeOf("https://www.instagram.com/p/DVyqkOQjvuv/");
  assert.match(made, /^2026-03-/);
  assert.equal(postTimeOf("https://www.instagram.com/reel/DgIjIFBuX9u/").slice(0, 10), "2026-11-24", "the Alma Matcha reel, Nov 24 as the audit decoded");
  assert.equal(postTimeOf("https://ma.to/event/x"), null);
  const [c] = extract({ source_url: "https://www.instagram.com/p/DVyqkOQjvuv/", text: "Tea Pulse NYC pop-up Mar 7 at 65 W 30th St, New York, NY" }, { source: { brand: "Tea Pulse", home_city: "New York", home_state: "NY" }, now: NOW });
  assert.ok(!c || c.start.slice(0, 4) === "2026", "read against the post, Mar 7 is 2026 (past), never 2027");
  const stale = ev({ id: "99ada887a6d1", source_id: "hashtag:teapulse-nyc", source_url: "https://www.instagram.com/p/DVyqkOQjvuv/", start: "2027-03-07T00:00:00-05:00", first_seen: "2026-11-30T00:00:00Z", extracted_by: "rule", state: "NY" });
  assert.equal(keepEvent({ ...stale, id: "stale-test" }), false, "more than 150 days after the post");
});

test("cause 2: each date of a multi-stop post takes its own place", () => {
  // amatō's dates as ma.to prints them (the audit's evidence): before, all four were at Nail Serenity
  const text = "an indoor session at Nail Serenity on Thursday December 3, 10am-2pm, followed by three dates at Maynard Crossing: Friday December 4, Saturday December 5, Sunday December 6";
  const cs = extract({ source_url: "https://www.instagram.com/p/DgX2LYIxVhT/", text, published_at: "2026-12-01T14:00:00+0000" }, { source: { brand: "amatō", home_city: "Cary", home_state: "NC", instagram: "amato" }, now: NOW });
  assert.deepEqual(cs.map((c) => [c.start.slice(5, 10), c.venue]), [["12-03", "Nail Serenity"], ["12-04", "Maynard Crossing"], ["12-05", "Maynard Crossing"], ["12-06", "Maynard Crossing"]]);
  // a post that names one place keeps it for every date
  const one = extract({ source_url: "u", text: "Find us at Village District Dec 5 and Dec 12, 10am-2pm", published_at: "2026-12-01T14:00:00+0000" }, { source: { brand: "B", home_city: "Raleigh", home_state: "NC" }, now: NOW });
  assert.deepEqual(one.map((c) => c.venue), ["Village District", "Village District"]);
});

test("cause 5: a sale, a giveaway or a drink leaving the menu, with no pop-up words, gives no event", () => {
  for (const t of ["Take 25% off sitewide until 11:59 p.m. ET today", "Our biggest sale yet is here, through Dec 2", "MATCHAFEST GA TICKETS GIVEAWAY! Winner announced Dec 1", "Two more weeks until the Lemon-Huckleberry Matcha Sour leaves the menu. Stop by Pioneer Square before December 1st"]) {
    assert.equal(notAnEventPost(t), true, t);
    assert.equal(extract({ source_url: "u", text: t, published_at: "2026-11-29T15:00:00+0000" }, { source: BRAND, now: NOW }).length, 0, t);
  }
  assert.equal(notAnEventPost("Holiday market pop-up Dec 5! 20% off all bags"), false, "a pop-up with a sale is still a pop-up");
});

test("cause 8: an event page that no longer prints a held row's day removes that row", () => {
  const url = "https://www.eventbrite.com/e/matcha-movement-with-tea-tickets-1";
  const old = { ...ev({ id: "old-dec15", source_id: "eventbrite:metanoia", source_url: url, start: "2026-12-15T12:00:00-07:00", tz: "America/Phoenix", city: "Mesa", state: "AZ" }), validated_by: "finder", validated_from: url };
  const moved = { ...ev({ id: "new-dec22", source_id: "eventbrite:metanoia", source_url: url, start: "2026-12-22T12:00:00-07:00", tz: "America/Phoenix", city: "Mesa", state: "AZ" }), validated_by: "finder", validated_from: url };
  const r = mergeEvents([{ ...old, title: "Matcha & Movement with Tea" }], [{ ...moved, title: "Matcha & Movement with Tea" }], { now: NOW });
  assert.deepEqual(r.events.map((e) => e.start.slice(0, 10)), ["2026-12-22"]);
  assert.equal(r.stats.moved, 1);
  // a page not read this run leaves its rows alone
  assert.equal(mergeEvents([{ ...old, title: "Matcha & Movement with Tea" }], [], { now: NOW }).events.length, 1);
});

// ---- round 3 (accuracy-audit causes 9, 12, 13; ocr-menus rung 4) -----------------------------------------------------------------
import { report } from "../tools/validation-report.js";
import { textAround } from "../ingest/lib/extract.js";

test("cause 12: a stored brand post is caption only when its kept text prints the day", () => {
  // the real first line of the Shōgun post (accuracy-audit): it names the month, not the day
  const shogun = ev({ source_id: "shogun-matcha", source_url: "https://www.instagram.com/p/Dgajo4iHc5f/", start: "2026-12-06T00:00:00-05:00", description: "DECEMBER WITH SHŌGUN MATCHA" });
  assert.equal(legacyValidation(shogun).hold, HOLD.captionNoDate);
  const vegan = ev({ source_id: "tucson-vegan", start: "2026-12-05T00:00:00-07:00", tz: "America/Phoenix", description: "We’re so excited to be joining Vegan Night this December 5th!" });
  assert.deepEqual(legacyValidation(vegan), { validated_by: "caption", validated_from: "https://www.instagram.com/p/abc/", validated_quote: "December 5th" });
  // the stored source text (kept since 2026-12-01) counts as well as the first line
  assert.equal(legacyValidation({ ...shogun, source_text: "Dec 6 we are at Momoko Mart 11-2" }).validated_by, "caption");
  // a hand entry that cites the post is still the person's call
  assert.equal(legacyValidation({ ...shogun, extracted_by: "sweep" }).validated_by, "caption");
});

test("cause 9: every reading keeps the words its date was read from", () => {
  const [c] = extract(post("Catch us Dec 6 at @themarket, 10am-2pm"), { source: BRAND, now: NOW });
  assert.equal(c.source_text, "Catch us Dec 6 at @themarket, 10am-2pm");
  const long = "x ".repeat(200) + "Pop-up Dec 6 at Bean Cafe 10am-2pm " + "y ".repeat(200);
  const g = findDates(long, refOf(NOW, "America/New_York"))[0];
  const t = textAround(long, g);
  assert.ok(t.length <= 300 && t.includes("Pop-up Dec 6 at Bean Cafe"), t);
  assert.equal(clean({ ...c, ...validationFor(post("x"), BRAND, c) }).source_text, c.source_text, "the writer keeps it");
  const [h] = extract({ source_url: "https://ma.to/event/x", text: "x", hints: { start: "2026-12-06T10:00:00-05:00", city: "Raleigh", state: "NC" } }, { source: {}, now: NOW });
  assert.equal(h.source_text, null, "a finder's structured date has no text");
});

test("cause 13: the report applies the hand validations in overrides.json", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "report-"));
  const held = ev({ id: "rep-hashtag1", source_id: "hashtag:thewoodlandstx", source_url: "https://www.instagram.com/p/DgYr9EMlArQ/", start: "2026-12-05T00:00:00-06:00", venue: "", description: "We are back on December 5th at solidcore The Woodlands" });
  fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify({ events: [held] }));
  assert.equal(report({ dataDir: dir, now: NOW }).held.length, 1);
  fs.writeFileSync(path.join(dir, "overrides.json"), JSON.stringify({ "rep-hashtag1": { validated_by: "caption", validated_from: "https://www.instagram.com/p/DgYr9EMlArQ/", why: "date and place in the caption" } }));
  const r = report({ dataDir: dir, now: NOW });
  assert.equal(r.held.length, 0);
  assert.deepEqual(r.publish.map((e) => [e.id, e.validated_by]), [["rep-hashtag1", "caption"]]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("ocr menus: the picture's drinks are the menu when the caption lists none; the caption's list wins", async () => {
  // the drinks of the ocr-menus lane's fixture (matcha-darlin-drinks.jpg, commit 70e41814e)
  const ocr_menu = ["classic cowgirl matcha latte", "strawberry matcha dream", "golden cowgirl matcha latte"];
  const [a] = await itemToCandidates(post("Pop-up Dec 6 at Long An Market! Swipe for the menu", { ocr_menu }), BRAND, NOW, "somematcha");
  assert.deepEqual(a.menu, ocr_menu);
  const [b] = await itemToCandidates(post("Pop-up Dec 6 at Long An Market! Menu: strawberry matcha, ube latte", { ocr_menu }), BRAND, NOW, "somematcha");
  assert.deepEqual(b.menu, ["strawberry matcha", "ube latte"]);
  const [c] = await itemToCandidates(post("Pop-up Dec 6 at Long An Market!", { ocr_menu: ["A Very Long Drink Name That Goes On And On Past Forty", 7, " Hojicha Latte "] }), BRAND, NOW, "somematcha");
  assert.deepEqual(c.menu, ["hojicha latte"], "only names in the menu shape");
});

// ---- round 4 ------------------------------------------------------------------------------------------------------------------
import { notPopup, NOT_POPUP_WORDS } from "../ingest/lib/quality.js";

test("cause 14: classes, fitness sessions and social events from finders are kind class; a vendor serving the public is a pop-up", () => {
  // real titles of rows the accuracy-audit lane dropped (docs/ACCURACY.md, claude/accuracy-audit-6eae5f, rung 3)
  const notPopups = ["Peppermint Matcha Workshop at Ponderosa Branch", "Whisk & Bloom: The Art of Matcha Class ($24.99)", "Matcha 101 'Whisk & Sip'",
    "The Art of Matcha I A Founder- Led Tasting at LEEV", "Winter Japanese Tea Ceremony at KansoAn (Hokka Nichi Bei Kai) 12/13/2026", "Pilates & Matcha",
    "December 2026 Spicy Sculpt with Goldies x Energi", "Mats & Matcha", "SELF-CARE SOCIAL: YOGA + MATCHA", "Matcha & Mahjong",
    "Matcha & Matches: A Friendship Speed Dating Experience", "Matcha Mornings - Founder + Investor Meetup", "Worship Night: Matcha + Mercy",
    "LA Dog Moms Holiday Brunch & Social", "Littlefoot Matcha: Matcha & Make at The Dollhouse by Busy Vintage", "Littlefoot Matcha study hall at the UNCG Alumni Center",
    "MERRY MATCHA MAKINGG", "Movement & Matcha at Kinfolk Coffee: The Biweekly Flow"];
  for (const title of notPopups) assert.ok(notPopup({ title }), title);
  // a fitness session stays one with a vendor market added (its real descriptions)
  assert.equal(notPopup({ title: "The Pilates Social: Holiday Edition", description: "A women-only holiday morning of mat Pilates, B12 shots, a coffee and matcha bar, gifting and a vendor market." }), "pilates");
  assert.equal(notPopup({ title: "Miles & Matcha", description: "5-mile run in 10–12 min/mile pace groups and a Hot Girl Walk group." }), "run club");
  // pop-ups the audit kept
  assert.equal(notPopup({ title: "Chelsea New Year Pop-Up Shop | Matcha Tasting, Treats & Local Makers" }), null, "a pop-up shop of makers");
  assert.equal(notPopup({ title: "Design Matcha Demo", description: "making matcha for everyone who stops by" }), null);
  assert.equal(notPopup({ title: "Holiday market", description: "Matcha tasting booth from Kettl among 40 vendors" }), null);
  assert.equal(notPopup({ title: "Dream Tea NYC at FAD Market" }), null);
  // the gate publishes it as kind class (finder), a caption post is not judged by it, and a hand validation keeps its kind
  const cls = ev({ id: "cls1", kind: "popup", title: "Matcha Making Class: Ugly Christmas Sweater Edition", source_id: "eventbrite:x", validated_by: "finder", validated_from: "https://www.eventbrite.com/e/x" });
  const g = gateEvents([cls], { now: NOW });
  assert.deepEqual([g.publish.length, g.held.length, g.publish[0].kind], [1, 0, "class"]);
  assert.equal(gateEvents([{ ...cls, validated_by: "caption" }], { now: NOW }).publish[0].kind, "popup");
  assert.equal(gateEvents([cls], { now: NOW, overrides: { cls1: { validated_by: "finder", validated_from: "https://www.eventbrite.com/e/x", why: "a market stall, checked" } } }).publish[0].kind, "popup");
  assert.ok(NOT_POPUP_WORDS.length > 10, "one list");
});

test("class kind (2026-12-02): the gate tags classes, holds private ones, applies hand kinds; an unvalidated class is written unconfirmed (2026-12-03)", () => {
  const fin = { validated_by: "finder", validated_from: "https://www.eventbrite.com/e/y" };
  const pil = ev({ id: "pil1", kind: "popup", title: "Pilates & Matcha", source_id: "eventbrite:y", ...fin });
  const hall = ev({ id: "hall1", kind: "popup", title: "Littlefoot Matcha study hall", description: "free matcha, uncg students only", source_id: "ownsites:x", validated_by: "manual", validated_from: "https://x.example/find-us" });
  const post = ev({ id: "post1", kind: "popup", title: "Matcha & Move at solidcore", source_id: "somebrand", validated_by: "caption", validated_from: "https://www.instagram.com/p/abc/" });
  const raw = ev({ id: "raw1", kind: "popup", title: "Matcha Making Workshop", source_id: "eventbrite:z", start: "2026-12-20T10:00:00-05:00", hold: HOLD.noValidator });
  const ov = { post1: { kind: "class", why: "a fitness class with matcha after it" }, raw1: { kind: "class", why: "a ticketed class" } };
  const g = gateEvents([pil, hall, post, raw], { now: NOW, overrides: ov });
  assert.deepEqual(g.publish.map((e) => [e.id, e.kind, e.hold]), [["pil1", "class", undefined], ["post1", "class", undefined], ["raw1", "class", HOLD.noValidator]], "a hand kind does not validate: raw1 is written unconfirmed, off the pins");
  assert.match(g.held.find((h) => h.event.id === "hall1").reason, /not open to the public \(students only\)/);
  // one nobody can go to is never written, validated or not
  const priv = ev({ id: "priv1", title: "Matcha study hall", description: "free matcha, uncg students only", hold: HOLD.noValidator });
  assert.deepEqual(gateEvents([priv], { now: NOW }).publish, []);
  // a hand kind needs a why and a known word; "popup" un-tags a class the words got wrong
  assert.equal(gateEvents([post], { now: NOW, overrides: { post1: { kind: "class" } } }).publish[0].kind, "popup");
  assert.equal(gateEvents([post], { now: NOW, overrides: { post1: { kind: "ticket", why: "x" } } }).publish[0].kind, "popup");
  assert.equal(gateEvents([pil], { now: NOW, overrides: { pil1: { kind: "popup", why: "a market stall after all" } } }).publish[0].kind, "popup");
});

import { mergeDuplicateEvents, isDuplicate } from "../ingest/lib/dedupe.js";

test("cause 15: one event read from several sources is one row; the finder row is kept with the others' evidence", () => {
  // the audit's duplicate pairs, with the fields stored on 2026-12-01 (drop, keep)
  const row = (o) => ({ status: "upcoming", confidence: "likely", tz: "America/New_York", evidence: [o.source_url], approx: false, all_day: false, ...o });
  const pairs = [
    [row({ id: "8b82fe5f7ab1", source_id: "dallas-matcha-club", brand: "Dallas Matcha Club", start: "2026-12-06T00:00:00-06:00", all_day: true, venue: "", address: "", city: "Dallas", state: "TX", lat: 32.7933, lng: -96.7665, approx: true, source_url: "https://www.instagram.com/p/DgWGsWlIEz-/" }),
      row({ id: "3e8aec84ccfb", source_id: "dallas-matcha-club", brand: "Dallas Matcha Club", start: "2026-12-06T15:00:00-06:00", venue: "La Souq", address: "150 W Main St Ste 900", city: "Richardson", state: "TX", lat: 32.950751, lng: -96.7318, source_url: "https://luma.com/dmc-la-souq", validated_by: "finder", validated_from: "https://luma.com/dmc-la-souq" })],
    [row({ id: "ceaa6e572abf", source_id: "dream-tea-nyc", brand: "Dream Tea NYC", start: "2026-12-05T00:00:00-05:00", all_day: true, venue: "", address: "190 Court", city: "New York", state: "NY", lat: 43.242266, lng: -77.611829, source_url: "https://www.eventbrite.com/e/a" }),
      row({ id: "b66a73e2858b", source_id: "dream-tea-nyc", brand: "Dream Tea NYC", start: "2026-12-05T11:00:00-05:00", venue: "190 Court St", address: "190 Court", city: "Brooklyn", state: "NY", lat: 40.595173, lng: -73.932217, source_url: "https://www.eventbrite.com/e/b", validated_by: "finder", validated_from: "https://www.eventbrite.com/e/b" })],
    [row({ id: "9ca3c90258d2", source_id: "celeste-matcha-haven", brand: "Celeste Matcha Haven", start: "2026-12-05T10:00:00-05:00", venue: "", address: "810 King St", city: "Washington", state: "DC", lat: 38.9042, lng: -77.0165, source_url: "https://www.instagram.com/p/DgavY5kJuyB/" }),
      row({ id: "26d8e71c0024", source_id: "celeste-matcha-haven", brand: "Celeste Matcha Haven", start: "2026-12-05T10:00:00-05:00", venue: "Sephora Old Town Alexandria", address: "", city: "Washington", state: "VA", lat: 36.740236, lng: -81.942167, source_url: "https://ma.to/event/celeste-sephora", validated_by: "finder", validated_from: "https://ma.to/event/celeste-sephora" })],
    [row({ id: "45475a09eeec", source_id: "muracha", brand: "Muracha", start: "2026-12-12T11:00:00-05:00", venue: "Bella Cucina", address: "288 Buckhead Avenue, Atlanta, GA 30305", city: "Atlanta", state: "GA", lat: 33.838303, lng: -84.378234, source_url: "https://bellacucina.com/products/muracha-matcha-pop-up-saturday-december-12th-2026", validated_by: "manual", validated_from: "https://bellacucina.com/products/muracha-matcha-pop-up-saturday-december-12th-2026" }),
      row({ id: "c49ef320b364", source_id: "eventbrite:bella-cucina", brand: "Bella Cucina", start: "2026-12-12T00:00:00-05:00", all_day: true, venue: "Bella Cucina", address: "288 Buckhead Avenue", city: "Atlanta", state: "GA", lat: 33.838296, lng: -84.37842, source_url: "https://www.eventbrite.com/e/muracha", validated_by: "finder", validated_from: "https://www.eventbrite.com/e/muracha" })],
    [row({ id: "6e4abd99b485", source_id: "mato:fujiyahawaii", brand: "FUJIYA HAWAIʻI | MOCHI in HONOLULU", start: "2026-12-05T09:00:00-10:00", venue: "JCCH", address: "2454 South Beretania Street", city: "Honolulu", state: "HI", lat: 21.294121, lng: -157.823876, source_url: "https://ma.to/event/mochi-fest", validated_by: "finder", validated_from: "https://ma.to/event/mochi-fest" }),
      row({ id: "749f6b4f6df4", source_id: "green-times-matcha", brand: "Green Times Matcha", start: "2026-12-05T09:00:00-10:00", venue: "Japanese Cultural Center of Hawaii", address: "2454 South Beretania Street, Honolulu, HI 96826", city: "Honolulu", state: "HI", lat: 21.294121, lng: -157.823876, source_url: "https://allevents.in/honolulu/mochi-and-matcha-fest/100002004992347083", validated_by: "finder", validated_from: "https://allevents.in/honolulu/mochi-and-matcha-fest/100002004992347083" })],
  ];
  for (const [drop, keep] of pairs) {
    assert.ok(isDuplicate(drop, keep), `${drop.id} ~ ${keep.id}`);
    const r = mergeDuplicateEvents([drop, keep]);
    assert.equal(r.events.length, 1, drop.id);
    const k = r.events[0];
    assert.ok(k.validated_by, "a validated row is kept");
    assert.ok(k.evidence.includes(drop.source_url), "the other row's evidence is carried");
  }
  // the finder row wins, with its times: Muracha keeps the Eventbrite row and takes the 11 AM of the product page
  const m = mergeDuplicateEvents(pairs[3]).events[0];
  assert.equal(m.id, "c49ef320b364");
  assert.equal(m.start, "2026-12-12T11:00:00-05:00");
  // not duplicates: one brand at two places hours apart; two brands at one market that are both matcha brands
  const a = pairs[1][1];
  assert.equal(isDuplicate(a, { ...a, id: "x", start: "2026-12-05T18:00:00-05:00", venue: "Smorgasburg", address: "90 Kent Ave", city: "Brooklyn" }), false);
  assert.equal(isDuplicate({ ...a, id: "y", brand: "Kettl", source_id: "kettl" }, a), false, "two matcha brands at one market are two pop-ups");
});

import { applyTimeOverrides } from "../ingest/lib/write.js";

test("time overrides: start, end and all_day by id, only with a why and a validated_from", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "time-"));
  const p = path.join(dir, "overrides.json");
  const murachaUrl = "https://www.eventbrite.com/e/muracha";
  // Muracha at Bella Cucina was saved all-day; its Eventbrite JSON-LD prints 11 AM to 2 PM. Dream Tea at Columbus Circle ends when it starts.
  const muracha = ev({ id: "c49ef320b364", start: "2026-12-12T00:00:00-05:00", all_day: true, end: null, validated_by: "finder", validated_from: murachaUrl });
  const dream = ev({ id: "e9404d7e248f", start: "2026-12-03T11:00:00-05:00", end: "2026-12-03T11:00:00-05:00", all_day: false, validated_by: "finder", validated_from: "https://www.eventbrite.com/e/dream" });
  fs.writeFileSync(p, JSON.stringify({
    c49ef320b364: { start: "2026-12-12T11:00:00-05:00", end: "2026-12-12T14:00:00-05:00", all_day: false, why: "Eventbrite JSON-LD prints 11 AM to 2 PM", validated_from: murachaUrl },
    e9404d7e248f: { end: "2026-12-03T13:00:00-05:00", why: "Eventbrite JSON-LD prints 11 AM to 1 PM", validated_from: "https://www.eventbrite.com/e/dream" },
    nowhy: { start: "2026-12-05T09:00:00-05:00", validated_from: "https://x.example" },
    nourl: { start: "2026-12-05T09:00:00-05:00", why: "said so" },
    badend: { end: "2026-12-05T08:00:00-05:00", why: "x", validated_from: "https://x.example" },
  }));
  const rows = [muracha, dream, ev({ id: "nowhy" }), ev({ id: "nourl" }), ev({ id: "badend", start: "2026-12-05T10:00:00-05:00", end: null })];
  const r = applyTimeOverrides(rows, p);
  const by = Object.fromEntries(r.events.map((e) => [e.id, e]));
  assert.deepEqual([by.c49ef320b364.start, by.c49ef320b364.end, by.c49ef320b364.all_day], ["2026-12-12T11:00:00-05:00", "2026-12-12T14:00:00-05:00", false]);
  assert.equal(by.e9404d7e248f.end, "2026-12-03T13:00:00-05:00");
  assert.equal(by.nowhy.start, rows[2].start, "no why: ignored");
  assert.equal(by.nourl.start, rows[3].start, "no validated_from: ignored");
  assert.equal(by.badend.end, null, "an end before the start is ignored");
  assert.equal(r.retimed, 2);
  // writeEvents applies them (from the overrides beside the data file)
  const dataPath = path.join(dir, "events.json");
  writeEvents([muracha], { now: NOW, dataPath, sitePath: path.join(dir, "site", "events.json"), reviewDir: null });
  assert.equal(JSON.parse(fs.readFileSync(dataPath, "utf8")).events[0].start, "2026-12-12T11:00:00-05:00");
  fs.rmSync(dir, { recursive: true, force: true });
});

import { ocrPlaceHints } from "../ingest/lib/pipeline.js";

test("ocr place: the picture's place line is the place only when the caption gives none, and releases a hashtag post", async () => {
  // the ocr-menus lane's fixture (commit 0e43c17e9): the Ponderosa flyer prints "240 E. Orangewood Ave., Anaheim, CA 92802"
  assert.deepEqual(ocrPlaceHints("240 E. Orangewood Ave., Anaheim, CA 92802"), { address: "240 E. Orangewood Ave", city: "Anaheim", state: "CA" });
  assert.deepEqual(ocrPlaceHints("125 W 7200 S, Midvale, UT 84047"), { address: "125 W 7200 S", city: "Midvale", state: "UT" });
  assert.deepEqual(ocrPlaceHints("Location: Day to Day Collective"), { venue: "Day to Day Collective" });
  assert.equal(ocrPlaceHints("at 5pm"), null);
  const TAG = { ...HASHTAG, id: "hashtag:anaheimmatcha", home_city: "Anaheim", home_state: "CA" };
  const item = post("Peppermint matcha pop-up December 1st, all the details on the flyer!", { hints: { city: "Anaheim", state: "CA" }, ocr_place: "240 E. Orangewood Ave., Anaheim, CA 92802" });
  const [held] = await itemToCandidates({ ...item, ocr_place: undefined }, TAG, new Date("2026-11-30T20:00:00Z"), "x");
  assert.equal(held.hold, HOLD.hashtagPlace, "without the picture's place");
  const [c] = await itemToCandidates(item, TAG, new Date("2026-11-30T20:00:00Z"), "x");
  assert.equal(c.address, "240 E. Orangewood Ave");
  assert.equal(c.validated_by, "caption", "the caption's date, the picture's printed place");
  // a caption that prints its own place keeps it
  const [own] = await itemToCandidates(post("Pop-up December 1st at 93 Franklin Street, Jersey City, NJ", { hints: { city: "Jersey City", state: "NJ" }, ocr_place: "240 E. Orangewood Ave., Anaheim, CA 92802" }), { ...TAG, home_city: "Jersey City", home_state: "NJ" }, new Date("2026-11-30T20:00:00Z"), "x");
  assert.equal(own.address, "93 Franklin Street");
});
