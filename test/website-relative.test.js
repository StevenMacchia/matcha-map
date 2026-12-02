// A brand or host web page has no post date, so a relative day on it cannot be placed (2026-12-01). The lines below are real: the Village
// District's August card, Big Wiss Matcha's home page, Central Matcha's find-us page and Saikō's own home page, as read that day. Before this,
// the first three put Saiko on the map for Nov 29, Dec 5 and Dec 6, Big Wiss for Dec 5 and Central Matcha for Dec 5 and 6.
import test from "node:test";
import assert from "node:assert/strict";
import website, { dateLines, explicitDate } from "../ingest/adapters/website.js";
import { extract, refDate } from "../ingest/lib/extract.js";

const NOW = new Date("2026-12-01T23:00:00Z");
const SRC = { home_city: "Raleigh", home_state: "NC" };
const page = (lines) => `<html><body>${lines.map((l) => `<p>${l}</p>`).join("")}</body></html>`;
const VD_AUGUST = "Saiko Matcha will be having a pop-up onsite at Village District this weekend. They’ll be located outside of 2020 Cameron Street this Saturday & Sunday...";
const BIG_WISS = "This weekend";
const CENTRAL = "Saturday - Barton Creek Farmers Market 2901 S Capital of Texas Hwy, Austin, TX 78746";
const SAIKO_SITE = ["BLACK FRIDAY WEEKEND", "Nov 27", "10AM-2PM", "MODE @ The Village District", "Nov 28th", "11AM - 3PM", "Maeve @ The Village District"];

test("only lines with an explicit date are read from a page", () => {
  const ref = refDate(NOW, "America/New_York");
  for (const l of [VD_AUGUST, BIG_WISS, CENTRAL]) assert.equal(explicitDate(l, ref), false, l);
  assert.equal(explicitDate("Nov 27", ref), true);
  const lines = dateLines(page([VD_AUGUST, BIG_WISS, CENTRAL, ...SAIKO_SITE]), NOW, SRC);
  assert.deepEqual(lines, ["BLACK FRIDAY WEEKEND Nov 27", "MODE @ The Village District Nov 28th"]);
});

test("every item the adapter returns says noRelative, and the extractor then places no relative day", async () => {
  const ctx = { now: NOW, fetcher: { get: async () => ({ ok: true, status: 200, text: page([VD_AUGUST, "Matcha pop-up Dec 12 10am-2pm and again this Saturday"]) }) } };
  const items = await website.fetch({ ...SRC, schedule_kind: "website", schedule_url: "https://example.com/events" }, ctx);
  assert.equal(items.length, 1);
  assert.equal(items[0].noRelative, true);
  const evs = extract(items[0], { source: SRC, now: NOW });
  assert.deepEqual(evs.map((e) => e.start.slice(0, 10)), ["2026-12-12"], "the printed date only, not this Saturday");
  // the old way turned the August card into this weekend; only a real post date (published_at) places a relative day now, and a page
  // or a paste has none (docs/VALIDATION.md)
  assert.ok(extract({ source_url: "u", text: VD_AUGUST, maxAheadDays: 60, published_at: NOW.toISOString() }, { source: SRC, now: NOW }).length > 0);
  assert.equal(extract({ source_url: "u", text: VD_AUGUST, maxAheadDays: 60 }, { source: SRC, now: NOW }).length, 0);
  assert.equal(extract({ source_url: "u", text: VD_AUGUST, maxAheadDays: 60, noRelative: true }, { source: SRC, now: NOW }).length, 0);
});
