import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { unsureTable, isSettled, settledKey, settledRow, promote, readReview, readSettled, effectiveConfidence, PROMOTE } from "../ingest/lib/review.js";

const item = (o = {}) => ({ brand: "B", title: "B pop-up", start: "2026-12-05T11:00:00-06:00", source_url: "https://ma.to/event/b-1", evidence: ["https://ma.to/event/b-1"], confidence: "unsure", notes: "found by mato", _file: "2026-11-23.json", ...o });
const NOW = new Date("2026-11-23T12:00:00Z");

test("a settled item is keyed by page URL and day; social posts never key", () => {
  assert.equal(settledKey(item()), "https://ma.to/event/b-1|2026-12-05");
  assert.equal(settledKey(item({ source_url: "https://www.instagram.com/p/x/", evidence: ["https://www.instagram.com/p/x/", "https://site.example/e"] })), "https://site.example/e|2026-12-05");
});

test("settled.json, a dropped note, or a recent checked note settles an item; an old checked note does not", () => {
  const settled = new Map([["https://ma.to/event/b-1|2026-12-05", { verdict: "dropped", why: "class" }]]);
  assert.equal(isSettled(item(), settled, NOW), true);
  assert.equal(isSettled(item({ source_url: "https://ma.to/event/other", evidence: [] }), settled, NOW), false);
  assert.equal(isSettled(item({ notes: "dropped: a class; found by mato" }), new Map(), NOW), true);
  assert.equal(isSettled(item({ notes: "checked 2026-11-20: page shows no venue" }), new Map(), NOW), true);
  assert.equal(isSettled(item({ notes: "checked 2026-10-01: page shows no venue" }), new Map(), NOW), false);
  assert.equal(isSettled(item(), new Map(), NOW), false);
});

test("the table lists only open items, and a promotable item is never in it", () => {
  const items = [item(), item({ source_url: "https://ma.to/event/c", evidence: [], title: "C" }), item({ confidence: "likely", source_url: "https://ma.to/event/d", evidence: [] })];
  const settled = new Map([["https://ma.to/event/b-1|2026-12-05", { verdict: "dropped" }]]);
  const { rows } = unsureTable(items, settled);
  assert.deepEqual(rows.map((r) => r.title), ["C"]);
});

test("the live table leaves out a past day, a row already a validated event and a second copy from another day's file", () => {
  const items = [
    item({ title: "Past", source_url: "https://ma.to/event/p", evidence: [], start: "2026-11-20T11:00:00-06:00" }),
    item({ title: "Published", source_url: "https://ma.to/event/q", evidence: [] }),
    item({ title: "Open" }), item({ title: "Open", _file: "2026-11-24.json" }),
  ];
  const events = [{ source_url: "https://ma.to/event/q", start: "2026-12-05T11:00:00-06:00", validated_by: "finder", validated: true },
    { source_url: "https://ma.to/event/b-1", start: "2026-12-05T11:00:00-06:00", validated: false, hold: "x" }];
  assert.deepEqual(unsureTable(items, new Map(), { now: NOW, events }).rows.map((r) => r.title), ["Open"]);
  assert.equal(unsureTable(items, new Map()).rows.length, 3, "without the options only the second copy folds");
});

test("a row only a listing site backs is not queued; one that cites another page still is", () => {
  const pop = "https://popabout.app/e/1", held = { confidence: "confirmed", hold: "only a listing site says so" };
  const { rows, listing } = unsureTable([
    item({ ...held, title: "Listing only", source_url: pop, evidence: [pop, "https://www.popupped.com/listing/?id=1"] }),
    item({ ...held, title: "Cites the venue", source_url: "https://popabout.app/e/2", evidence: ["https://popabout.app/e/2", "https://venue.example/events"] }),
    item({ title: "Listing only, unsure", source_url: "https://popabout.app/e/3", evidence: [] }),
    item({ ...held, title: "Held, own page", source_url: "https://brand.example/e", evidence: [] }),
  ], new Map());
  assert.deepEqual(rows.map((r) => r.title), ["Cites the venue", "Held, own page"]);
  assert.equal(listing, 2);
  // still listed, not confirmed, exactly as before
  const p = promote([item({ ...held, title: "B matcha pop-up", state: "TX", city: "Houston", source_url: pop, evidence: [pop] })], [], { now: NOW, overrides: {}, settled: new Map() });
  assert.deepEqual([p.candidates.length, p.candidates[0].validated_by, !!p.candidates[0].hold], [1, undefined, true]);
});

test("a row whose event a person dropped does not come back to the queue", () => {
  const row = item({ title: "Dropped", notes: "held: a date and no place (id 0123456789ab)", hold: "a date and no place" });
  assert.equal(unsureTable([row], new Map(), { overrides: { "0123456789ab": { drop: true, why: "a class timetable" } } }).rows.length, 0);
  assert.equal(unsureTable([row], new Map(), { overrides: { "0123456789ab": { city: "Durham" } } }).rows.length, 1);
});

test("data/review: the open queue is under 20 and every settled entry has a reason", () => {
  const items = readReview();
  // the live queue as `npm run review` prints it: past days, rows already a validated event and second copies are not open
  const events = JSON.parse(fs.readFileSync("data/events.json", "utf8")).events || [];
  const { rows, text } = unsureTable(items, readSettled(), { now: new Date(), events, overrides: JSON.parse(fs.readFileSync("data/overrides.json", "utf8")) });
  // The events lane owns this queue (LADDER.md: "review queue under 20"): open each row's evidence, then settle it in
  // data/review/settled.json (url, day, verdict, why) or fix the item. The message lists the rows so that can start from the failure.
  assert.ok(rows.length < 20, `${rows.length} open review items (npm run review prints them all; settle each in data/review/settled.json):\n${text.split("\n").slice(0, 26).join("\n")}`);
  const file = JSON.parse(fs.readFileSync("data/review/settled.json", "utf8"));
  assert.ok(file.settled.length > 0);
  for (const s of file.settled) {
    assert.ok(s.url && s.day && ["dropped", "promoted", "unconfirmed", "past"].includes(s.verdict) && String(s.why || "").length > 8, JSON.stringify(s));
  }
  assert.ok(items.some((i) => PROMOTE.has(effectiveConfidence(i))), "promotable items exist");
});

test("a settled row that names a brand settles only that brand on a shared newsletter page and day", () => {
  const url = "https://news.example/issue-1";
  const settled = new Map([[`${url}|2026-11-26|muni cafe`, { verdict: "dropped", why: "closed" }]]);
  const a = item({ brand: "Muni Cafe", source_url: url, evidence: [url], start: "2026-11-26T00:00:00-08:00" });
  const b = item({ brand: "Other Brand", source_url: url, evidence: [url], start: "2026-11-26T00:00:00-08:00" });
  assert.equal(isSettled(a, settled, NOW), true);
  assert.equal(isSettled(b, settled, NOW), false);
});

test("a row settled unconfirmed leaves the queue and is still listed unconfirmed; any other settled verdict keeps it off", () => {
  const held = item({ brand: "B", title: "B matcha pop-up", confidence: "likely", state: "TX", city: "Houston", source_url: "https://www.instagram.com/p/u1/", evidence: [], start: "2026-12-12T11:00", hold: "hashtag post with no printed date", notes: "held: hashtag post with no printed date (id 0123456789ab)", _file: "review-queue.json" });
  const key = settledKey(held);
  const now = new Date("2026-12-04T12:00:00Z");
  const asIs = (verdict) => new Map([[key, { verdict, why: "a person read the post" }]]);
  const u = promote([held], [], { now, overrides: {}, settled: asIs("unconfirmed") });
  assert.deepEqual([u.candidates.length, u.candidates[0].hold, u.candidates[0].validated_by, u.stats.unconfirmed, u.stats.held], [1, "hashtag post with no printed date", undefined, 1, 0]);
  assert.equal(unsureTable([held], asIs("unconfirmed")).rows.length, 0);
  for (const v of ["dropped", "promoted"]) assert.deepEqual([promote([held], [], { now, overrides: {}, settled: asIs(v) }).candidates.length], [0], v);
  // a brand's own row wins over the page's row on a shared page and day
  const both = new Map([[key, { verdict: "dropped" }], [`${key}|b`, { verdict: "unconfirmed" }]]);
  assert.equal(settledRow(held, both).verdict, "unconfirmed");
  assert.equal(promote([held], [], { now, overrides: {}, settled: both }).candidates.length, 1);
});

test("a Matcha + Meetup networking title is settled by rule, never listed for review", () => {
  assert.equal(isSettled(item({ title: "Matcha + Meetup: Austin | Film + Music", source_url: "https://eb.example/1", evidence: [] }), new Map(), NOW), true);
  assert.equal(isSettled(item({ title: "Matcha pop-up", source_url: "https://eb.example/2", evidence: [] }), new Map(), NOW), false);
});
