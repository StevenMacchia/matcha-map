// validated_by (docs/VALIDATION.md): every candidate says what prints its date, or why it is held. Caption lines are the first lines of
// real hashtag and brand posts held on 2026-12-01 (data/events.json); page lines are the real ones of test/website-relative.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { extract } from "../ingest/lib/extract.js";
import { itemToCandidates } from "../ingest/lib/pipeline.js";
import { validationFor, kindFor, HOLD, isValidation } from "../ingest/lib/validate.js";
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
  assert.deepEqual(c.validated_by, { kind: "caption", url: "https://www.instagram.com/p/DgYwg_KmI-X/", source: "post", quote: "Dec 6" });
  assert.equal(c.hold, null);
  // a relative day in the brand's own post is placed against the post's own date: still the caption
  const [r] = await one(post("In honor of our next mom & daughter pop-up this Friday at 242 W Baseline Rd, Glendora, CA"), BRAND);
  assert.equal(r.validated_by.kind, "caption");
});

test("a hashtag post counts only with an explicit date and a printed place", async () => {
  const [ok] = await one(post("We’re so excited to be joining Vegan Night this December 5th! 4502 N 1st Ave, Tucson, AZ", { hints: { city: "Tucson", state: "AZ" } }), HASHTAG);
  assert.equal(ok.validated_by.kind, "caption");
  assert.equal(ok.validated_by.source, "hashtag");
  const [rel] = await one(post("In honor of our next mom & daughter pop-up this Friday at 242 W Baseline Rd, Glendora, CA", { hints: { city: "Glendora", state: "CA" } }), { ...HASHTAG, id: "hashtag:glendora" });
  assert.equal(rel.validated_by, null);
  assert.equal(rel.hold, HOLD.hashtagDate);
  const [noPlace] = await one(post("We are back on December 5th", { hints: { city: "Houston", state: "TX" } }), { ...HASHTAG, id: "hashtag:thewoodlandstx", home_city: "Houston", home_state: "TX" });
  assert.equal(noPlace.hold, HOLD.hashtagPlace);
});

test("one post spread over a range is held", async () => {
  const cs = await one(post("Alma Matcha at The Atelier, Dec 1-6. 12 days. 12 reasons to come together"), { ...BRAND, id: "alma-matcha", home_city: "Fort Lauderdale", home_state: "FL" });
  assert.equal(cs.length, 6);
  for (const c of cs) { assert.equal(c.validated_by, null); assert.equal(c.hold, HOLD.range); }
});

test("finders, pages and pastes by source kind", () => {
  assert.equal(kindFor({ source_url: "https://ma.to/event/a" }, { id: "mato:abc" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://www.eventbrite.com/e/1" }, { id: "eventbrite:x" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://example.com/events" }, { id: "saiko", schedule_kind: "website", adapter: "website" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://example.com/cal.ics" }, { id: "x", schedule_kind: "ics" }).kind, "finder");
  assert.equal(kindFor({ source_url: "https://www.instagram.com/p/abc/", media_type: "IMAGE" }, { id: "saiko", schedule_kind: "website", adapter: "website" }).kind, "caption", "a Graph post of a website source is its caption");
  assert.equal(kindFor({ source_url: "https://www.instagram.com/p/abc/", manual: true }, BRAND).kind, "caption");
  assert.equal(kindFor({ source_url: "https://news.example/a", manual: true }, BRAND).kind, "manual");
  assert.equal(kindFor({ source_url: "https://bsky.app/x" }, { id: "bluesky:x" }).kind, null);
  assert.equal(kindFor({ source_url: "https://www.instagram.com/p/abc/", validation: "ocr", ocr_text: "DEC 6" }, BRAND).kind, "ocr");
  // a search snippet's post date is the search engine's: a relative day there is held
  assert.equal(validationFor({ source_url: "https://www.instagram.com/p/abc/", published_at: POSTED }, { id: "instagram:abc" }, { date_from: "relative" }).hold, HOLD.relative);
  assert.equal(validationFor({ source_url: "https://www.instagram.com/p/abc/", published_at: POSTED }, { id: "instagram:abc" }, { date_from: "explicit", date_quote: "Dec 6" }).validated_by.kind, "caption");
  assert.equal(validationFor({ source_url: "not a url" }, { id: "mato:x" }, { date_from: "hint" }).hold, HOLD.noUrl);
  assert.equal(validationFor({ source_url: "https://x.example/a", published_at: POSTED, media_type: "IMAGE" }, BRAND, { date_from: "model" }).hold, HOLD.model);
});

test("the writer keeps validated_by, cleans a malformed one, and a fresh reading of the same page decides", () => {
  const v = { kind: "caption", url: "https://www.instagram.com/p/a/", source: "post", quote: "Dec 6" };
  assert.deepEqual(clean({ validated_by: v }).validated_by, v);
  assert.equal(clean({ validated_by: { kind: "hashtag", url: "https://x" } }).validated_by, null);
  assert.equal(clean({}).validated_by, null);
  assert.equal(isValidation(v), true);
  const base = { brand: "B", source_id: "b", title: "B pop-up", start: "2026-12-06T10:00:00-05:00", tz: "America/New_York", venue: "V", city: "Raleigh", state: "NC", confidence: "likely", extracted_by: "rule", source_url: "https://www.instagram.com/p/a/" };
  const first = mergeEvents([], [{ ...base, validated_by: v }], { now: NOW }).events;
  assert.deepEqual(first[0].validated_by, v);
  // same page read again with nothing printed: the fresh reading wins
  assert.equal(mergeEvents(first, [{ ...base, validated_by: null }], { now: NOW }).events[0].validated_by, null);
  // another page with nothing printed: the first page's validation stands
  assert.deepEqual(keptValidation(first[0], { source_url: "https://www.instagram.com/p/b/", validated_by: null }), v);
});

test("review items: hand-written files are manual, finder run files are finders, series projections carry none", () => {
  const url = "https://letitsimmernewsletter.substack.com/p/x";
  assert.deepEqual(itemValidation({ _file: "sweep-texas.json" }, url), { kind: "manual", url, source: "sweep-texas" });
  assert.deepEqual(itemValidation({ _file: "2026-11-30.json", notes: "found by mato" }, "https://ma.to/event/a"), { kind: "finder", url: "https://ma.to/event/a", source: "mato" });
  assert.equal(itemValidation({ _file: "2026-11-30.json", notes: "found by brave" }, url), null);
  const c = toCandidate({ brand: "B", state: "NC", city: "Raleigh", start: "2026-12-06", source_url: url, confidence: "likely", _file: "2026-11-30.json", notes: "found by brave" });
  assert.equal(c.validated_by, null);
  assert.ok(c.hold);
  const s = { id: "s1", brand: "B", source_id: "b", title: "B at the market", weekdays: [6], tz: "America/New_York", city: "Raleigh", state: "NC", source_url: url, until: "2026-12-20" };
  const items = seriesItemsOf(s, NOW, {});
  assert.ok(items.length > 0);
  for (const i of items) { assert.equal(i.validated_by, null); assert.equal(i.hold, HOLD.series); assert.equal(toCandidate(i).validated_by, null); }
});
