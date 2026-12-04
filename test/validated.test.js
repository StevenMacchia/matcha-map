// The one definition of a validated pop-up event (ingest/lib/validated.js): every branch of the owner's rule, and the `via`
// field the ingest path records for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validated, whyNot, evidenceClass, readerOf, readerOfRaw, markValidated, REASONS } from "../ingest/lib/validated.js";
import { processItems } from "../ingest/lib/pipeline.js";
import { toCandidate, toItem, promote } from "../ingest/lib/review.js";
import { seriesItemsOf } from "../ingest/lib/series.js";
import { migrateEvent, mergeEvents } from "../ingest/lib/write.js";

process.env.MATCHA_NO_MODEL = "1"; // no model call from the pipeline in a test

const CDN = "https://scontent-atl3-1.cdninstagram.com/v/t51/123.jpg";
const ev = (o = {}) => ({
  id: "abc123def456", brand: "Test Matcha", source_id: "test-matcha", kind: "popup", category: "matcha", handle: "testmatcha",
  source_url: "https://www.instagram.com/p/ABC123/", title: "Test Matcha pop-up at Bean Cafe", start: "2026-12-12T10:00:00-05:00", end: null,
  tz: "America/New_York", all_day: false, venue: "Bean Cafe", address: "1 Main St", city: "Raleigh", state: "NC", country: "US",
  confidence: "likely", status: "upcoming", extracted_by: "rule", image_url: CDN, evidence: ["https://www.instagram.com/p/ABC123/"], series: null, ...o,
});

test("(a) an Instagram caption read through the Graph API that names the date and the place is validated", () => {
  assert.equal(validated(ev({ via: "graph" })), true);
  assert.equal(evidenceClass(ev({ via: "graph" })), "caption");
  // a record from before the field: the Graph picture (only Graph media carry one) proves the reader
  assert.equal(readerOf(ev()), "graph");
  assert.equal(validated(ev()), true);
  // a host account's own Graph post filed under instagram:<handle>
  assert.equal(validated(ev({ source_id: "instagram:beancafe" })), true);
});

test("(b) OCR of the post's image is validated (no reader sets it yet)", () => {
  assert.equal(validated(ev({ via: "graph-ocr", image_url: null })), true);
  assert.equal(evidenceClass(ev({ via: "graph-ocr" })), "image");
});

test("(c) event finders and publishers are validated", () => {
  const finders = [
    { source_id: "mato:test", source_url: "https://ma.to/e/test" },
    { source_id: "eventbrite:test", source_url: "https://www.eventbrite.com/e/test-123" },
    { source_id: "luma:test", source_url: "https://luma.com/test" },
    { source_id: "allevents:test", source_url: "https://allevents.in/raleigh/test" },
    { source_id: "feeds:shop-local-raleigh", source_url: "https://shoplocalraleigh.org/events/test" },
    { source_id: "test-matcha", source_url: "https://testmatcha.com/events" }, // a brand's own site, read by an adapter
    { source_id: "test-matcha", source_url: "https://ma.to/e/test" },
  ];
  for (const f of finders) {
    const e = ev({ ...f, image_url: null, evidence: [f.source_url] });
    assert.equal(whyNot(e), null, JSON.stringify(f));
    assert.equal(evidenceClass(e), "finder");
  }
  assert.equal(readerOf(ev({ source_id: "test-matcha", source_url: "https://www.eventbrite.com/e/x", image_url: null })), "eventbrite");
  assert.equal(readerOf(ev({ source_id: "test-matcha", source_url: "https://testmatcha.com/events", image_url: null })), "website");
  assert.equal(validated(ev({ via: "ics", source_url: "https://luma.com/x", image_url: null })), true);
});

test("(c) a sweep, hand or pasted reading counts only when a page that is not a social post backs it", () => {
  const news = "https://letitsimmernewsletter.substack.com/p/issue-12";
  assert.equal(validated(ev({ extracted_by: "sweep", source_url: news, evidence: [news], image_url: null })), true);
  assert.equal(validated(ev({ extracted_by: "sweep", evidence: ["https://www.instagram.com/p/ABC123/", news], image_url: null })), true);
  assert.equal(whyNot(ev({ extracted_by: "sweep", image_url: null })), "unknown-evidence"); // a sweep that only cites an Instagram post
  assert.equal(validated(ev({ via: "paste", source_url: "https://www.eventbrite.com/e/x", evidence: [], image_url: null })), true);
  assert.equal(whyNot(ev({ via: "paste", image_url: null, evidence: [] })), "unknown-evidence"); // a pasted caption is not a Graph read
  assert.equal(validated(ev({ extracted_by: "manual", source_url: "https://alteacafe.com/", evidence: [], image_url: null })), true);
  assert.equal(whyNot(ev({ extracted_by: "manual", source_url: "https://linktr.ee/testmatcha", evidence: [], image_url: null })), "unknown-evidence");
});

test("anything unsure is not validated, whatever its source", () => {
  assert.equal(whyNot(ev({ confidence: "unsure", via: "graph" })), "unsure");
  assert.equal(whyNot(ev({ confidence: "unsure", source_id: "eventbrite:x", source_url: "https://www.eventbrite.com/e/x" })), "unsure");
  assert.equal(validated(ev({ confidence: "confirmed", via: "graph" })), true);
});

test("a series-rule projection with no fresh post is not validated; a fresh read of that day is", () => {
  const series = { id: "s1", rule: "weekly on Saturdays", weekdays: [6], until: null, source_url: "https://x.substack.com/p/1", projected: false };
  assert.equal(readerOf(ev({ series, extracted_by: "manual" })), "series");
  assert.equal(whyNot(ev({ series, extracted_by: "manual", source_url: "https://x.substack.com/p/1" })), "projection");
  assert.equal(whyNot(ev({ series, via: "series" })), "projection");
  assert.equal(validated(ev({ series, extracted_by: "rule", via: "graph" })), true);
});

test("a hashtag sighting alone, a search result alone and a model reading are not validated", () => {
  assert.equal(whyNot(ev({ source_id: "hashtag:testmatcha" })), "hashtag-only"); // even with a Graph picture
  assert.equal(whyNot(ev({ via: "hashtag" })), "hashtag-only");
  assert.equal(whyNot(ev({ source_id: "tiktok:testmatcha", source_url: "https://www.tiktok.com/@testmatcha/video/1", image_url: null })), "search-only");
  assert.equal(whyNot(ev({ via: "social-search" })), "search-only");
  assert.equal(whyNot(ev({ via: "bluesky", source_url: "https://bsky.app/profile/x/post/1" })), "search-only");
  assert.equal(whyNot(ev({ extracted_by: "llm", via: "graph" })), "model-read");
});

test("a reader the record cannot name, or one outside the rule, is unknown evidence", () => {
  assert.equal(readerOf(ev({ image_url: null })), null); // an Instagram post with no Graph picture: Graph, a paste or a search snippet
  assert.equal(whyNot(ev({ image_url: null })), "unknown-evidence");
  assert.equal(whyNot(ev({ source_id: "instagram:beancafe", image_url: null })), "unknown-evidence");
  assert.equal(whyNot(ev({ via: "gnews", source_url: "https://news.example.com/a" })), "unknown-evidence");
  assert.equal(whyNot(ev({ via: "yelpevents", source_url: "https://www.yelp.com/events/x" })), "unknown-evidence");
  assert.equal(whyNot(ev({ source_url: "", image_url: null })), "unknown-evidence");
  assert.equal(whyNot(null), "unknown-evidence");
});

test("a city alone is not a place: no venue and no street is not validated", () => {
  assert.equal(whyNot(ev({ via: "graph", venue: "", address: "" })), "no-place");
  assert.equal(validated(ev({ via: "graph", venue: "", address: "1 Main St" })), true);
  assert.equal(validated(ev({ via: "graph", venue: "Bean Cafe", address: "" })), true);
});

test("every reason is listed once", () => {
  assert.deepEqual([...new Set(REASONS)], REASONS);
});

test("the raw item names its reader where only it knows", () => {
  assert.equal(readerOfRaw({ media_type: "IMAGE" }, { id: "test-matcha" }), "graph");
  assert.equal(readerOfRaw({ media_type: "IMAGE" }, { id: "hashtag:testmatcha" }), "hashtag");
  assert.equal(readerOfRaw({ manual: true }, { id: "test-matcha" }), "paste");
  assert.equal(readerOfRaw({ via: "graph-ocr", media_type: "IMAGE" }, { id: "test-matcha" }), "graph-ocr");
  assert.equal(readerOfRaw({}, { id: "test-matcha" }), null);
});

const SRC = { id: "test-matcha", brand: "Test Matcha", instagram: "testmatcha", home_city: "Raleigh", home_state: "NC", kind: "popup", category: "matcha" };
const caption = "Matcha pop-up Saturday December 12, 10am-2pm at Bean Cafe, 1 Main St, Raleigh, NC 27601";

test("the pipeline records via graph on a Graph caption and paste on a pasted one", async () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const g = await processItems([{ source_url: "https://www.instagram.com/p/ABC123/", text: caption, published_at: "2026-12-01T00:00:00Z", media_type: "IMAGE", image_url: CDN }], SRC, { now });
  assert.ok(g.candidates.length);
  for (const c of g.candidates) assert.equal(c.via, "graph");
  const p = await processItems([{ source_url: "https://www.instagram.com/p/ABC123/", text: caption, manual: true }], SRC, { now });
  for (const c of p.candidates) { assert.equal(c.via, "paste"); assert.equal(validated(c), false); }
  const w = await processItems([{ source_url: "https://testmatcha.com/events", text: caption, published_at: "2026-12-01T00:00:00Z" }], SRC, { now });
  for (const c of w.candidates) assert.equal(c.via, "website");
});

test("review items carry their reader to promotion; sweep files and series dates are named", () => {
  const item = { brand: "Test Matcha", start: "2026-12-12T10:00", city: "Raleigh", state: "NC", venue: "Bean Cafe", source_url: "https://www.eventbrite.com/e/x", confidence: "likely" };
  assert.equal(toCandidate({ ...item, notes: "found by eventbrite; pin at the city centre" }).via, "eventbrite");
  assert.equal(toCandidate({ ...item, via: "social-search" }).via, "social-search");
  assert.equal(toCandidate(item).via, "manual");
  assert.equal(toItem({ ...item, via: "website" }, "ownsites").via, "ownsites");
  const r = promote([{ ...item, _file: "sweep-triangle.json" }], [], { now: new Date("2026-12-01T12:00:00Z") });
  assert.equal(r.candidates[0].via, "sweep");
  const s = { id: "s1", brand: "Test Matcha", source_id: "test-matcha", title: "Test Matcha", weekdays: [6], start_time: "09:00", tz: "America/New_York", until: "2026-12-31", city: "Raleigh", state: "NC", venue: "Market", source_url: "https://example.com/x" };
  const items = seriesItemsOf(s, new Date("2026-12-01T12:00:00Z"), {});
  assert.ok(items.length);
  for (const i of items) assert.equal(i.via, "series");
});

test("older records get via from their fields when read; a merge keeps the held via when the new reading has none", () => {
  const old = ev();
  delete old.via;
  assert.equal(migrateEvent(old).via, "graph");
  assert.equal(migrateEvent(ev({ image_url: null })).via, null);
  const now = new Date("2026-12-01T12:00:00Z");
  const held = migrateEvent(ev({ last_seen: "2026-11-30T00:00:00Z", first_seen: "2026-11-30T00:00:00Z" }));
  const fresh = { ...ev({ last_seen: now.toISOString(), first_seen: now.toISOString() }), via: undefined };
  const { events } = mergeEvents([held], [fresh], { now });
  assert.equal(events[0].via, "graph");
  const { events: e2 } = mergeEvents([held], [{ ...fresh, via: "website" }], { now });
  assert.equal(e2[0].via, "website");
});

test("validated_by from the ingest gate decides alone when present, whatever confidence, status or place say; derivation only when it is absent", () => {
  for (const [by, cls] of [["caption", "caption"], ["ocr", "image"], ["finder", "finder"], ["manual", "finder"]]) {
    const e = ev({ validated_by: by, source_id: "hashtag:x", image_url: null }); // the gate's call wins over a hashtag-looking record
    assert.equal(validated(e), true, by);
    assert.equal(evidenceClass(e), cls);
  }
  assert.equal(whyNot(ev({ validated_by: "tiktok" })), "unknown-evidence");
  // a source printed the date: "unsure" is a label the card shows, not a filter, whatever the status; a city-only event publishes too
  // (the map lists it in "N without a place yet", with no pin)
  for (const by of ["caption", "ocr", "finder", "manual"]) {
    assert.equal(whyNot(ev({ validated_by: by, confidence: "unsure" })), null, by);
    assert.equal(whyNot(ev({ validated_by: by, confidence: "unsure", venue: "", status: "ongoing" })), null, by);
    assert.equal(whyNot(ev({ validated_by: by, confidence: "unsure", venue: "", address: "" })), null, by);
  }
  assert.equal(evidenceClass(ev({ validated_by: "ocr", confidence: "unsure" })), "image");
  assert.deepEqual(markValidated([ev({ validated_by: "finder", confidence: "unsure" })]).map((e) => e.validated), [true]);
  assert.equal(whyNot(ev({ validated_by: "tiktok", confidence: "unsure" })), "unknown-evidence"); // an unknown word is still not evidence
  // without validated_by the fallback keeps both checks: unsure and a city alone fail
  assert.equal(whyNot(ev({ confidence: "unsure" })), "unsure");
  assert.equal(whyNot(ev({ validated_by: "", confidence: "unsure" })), "unsure"); // empty is absent
  assert.equal(whyNot(ev({ venue: "", address: "" })), "no-place");
  assert.equal(whyNot(ev({ validated_by: null, source_id: "hashtag:x" })), "hashtag-only"); // null is absent: derive
  assert.equal(validated(ev({ validated_by: undefined })), true);
});

test("writeEvents writes every event with validated: true|false to both files; the hashtag sighting is also queued for a person (2026-12-03)", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { writeEvents } = await import("../ingest/lib/write.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "validated-"));
  const dataPath = path.join(dir, "data", "events.json"), sitePath = path.join(dir, "site", "data", "events.json");
  // good and shaky carry the words that print their date (source_text): the ingest gate classifies a stored post only from those.
  const good = ev({ id: "aaaaaaaaaaaa", via: "graph", source_text: caption }), bad = ev({ id: "bbbbbbbbbbbb", source_id: "hashtag:x" }), shaky = ev({ id: "cccccccccccc", confidence: "unsure", venue: "", address: "", source_text: caption }); // unsure and city only: the brand's own post
  writeEvents([good, bad, shaky], { dataPath, sitePath, now: new Date("2026-12-01T12:00:00Z") });
  const data = JSON.parse(fs.readFileSync(dataPath, "utf8")).events, site = JSON.parse(fs.readFileSync(sitePath, "utf8")).events;
  // The ingest gate runs first (docs/VALIDATION.md): the hashtag sighting has no validated_by, so it is written with its hold and
  // validated: false (owner, 2026-12-03: listed on the pages unconfirmed, off the pins) and goes to the review folder for a person.
  // The unsure, city-only post is a caption by the gate's legacy rule, so it is validated with its label and no pin.
  assert.deepEqual(data.map((e) => [e.id, e.validated]), [["aaaaaaaaaaaa", true], ["bbbbbbbbbbbb", false], ["cccccccccccc", true]]);
  assert.equal(data[2].validated_by, "caption");
  assert.ok(data[1].hold, "the reason travels with the unvalidated event");
  assert.deepEqual(site.map((e) => [e.id, e.validated]), data.map((e) => [e.id, e.validated]), "the site copy carries every event");
  const held = JSON.parse(fs.readFileSync(fs.readdirSync(path.join(dir, "data", "review")).map((f) => path.join(dir, "data", "review", f))[0], "utf8")).items;
  assert.match(held[0].notes, /held: .*\(id bbbbbbbbbbbb\)/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the map's slim list and the social outbox use the predicate, not the unsure rule", async () => {
  const fs = await import("node:fs");
  const { slimData } = await import("../tools/slim-events.js");
  const s = slimData({ generated: "x", events: [ev({ id: "aaaaaaaaaaaa", via: "graph" }), ev({ id: "bbbbbbbbbbbb", via: "series" })] });
  assert.deepEqual(s.events.map((e) => e.id), ["aaaaaaaaaaaa"]);
  const plan = fs.readFileSync("tools/social/plan.js", "utf8");
  assert.match(plan, /validated\(e\)/);
  assert.doesNotMatch(plan, /confidence !== "unsure"/);
  for (const f of ["tools/gen-pages.js", "tools/gen-event-pages.js", "tools/gen-weekend.js", "tools/gen-feeds.js", "tools/gen-brand-extras.js", "tools/flyers.js", "tools/slim-events.js"]) {
    // classday.js publishedNow is validated() plus the class day rule (data/KINDS.md)
    assert.match(fs.readFileSync(f, "utf8"), /from "\.\.\/ingest\/lib\/(?:validated|classday)\.js"/, f);
  }
});

test("the report splits events by the rule, for the Triangle and the metros", async () => {
  const { report } = await import("../tools/validated-report.js");
  const cities = [{ name: "Raleigh", state: "NC", lat: 35.78, lng: -78.64, pop: 1 }, { name: "Seattle", state: "WA", lat: 47.6, lng: -122.33, pop: 1 }];
  const now = new Date("2026-12-01T12:00:00Z");
  const r = report([
    ev({ id: "aaaaaaaaaaaa", via: "graph", city: "Raleigh", state: "NC", lat: 35.78, lng: -78.64 }),
    ev({ id: "bbbbbbbbbbbb", via: "series", city: "Seattle", state: "WA", lat: 47.6, lng: -122.33, start: "2027-01-20T10:00:00-08:00" }),
    ev({ id: "cccccccccccc", confidence: "unsure", city: "Seattle", state: "WA", lat: 47.61, lng: -122.3, status: "past" }),
  ], { cities, now, days: 14 });
  assert.deepEqual([r.scopes.all.total, r.scopes.all.validated, r.scopes.all.unsure, r.scopes.all.projection], [3, 1, 1, 1]);
  assert.deepEqual([r.scopes["next 14 days"].total, r.scopes["next 14 days"].validated], [1, 1]);
  assert.deepEqual([r.triangle.upcoming.total, r.triangle.upcoming.validated], [1, 1]);
  assert.deepEqual([r.metros["Seattle, WA"].upcoming.total, r.metros["Seattle, WA"].upcoming.projection], [1, 1]);
});
