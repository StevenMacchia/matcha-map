// A schedule flyer set in two columns of blocks (name, street, day): each day takes its own block (ingest/lib/flyer.js flyerStops).
// The rows and their positions are Mochi's Matcha's January 2027 flyer (instagram.com/p/Dhi8XAKJORh), as the reader gave them.
import test from "node:test";
import assert from "node:assert/strict";
import { flyerFields } from "../ingest/lib/flyer.js";
import { rowsOf, applyFlyer } from "../ingest/lib/ocr.js";
import { itemToCandidates } from "../ingest/lib/pipeline.js";
process.env.MATCHA_NO_MODEL = "1";
const ROWS = [
  [257, 1929, 713, 1962, "Shine Market Encinitas"], [1201, 1929, 1804, 1972, "Green Art Labs Grand Opening"],
  [1202, 1987, 1541, 2018, "573 2nd St, Encinitas"], [258, 1988, 603, 2021, "937 S Coast Hwy 101"],
  [256, 2037, 951, 2071, "Thu + Fri 9am-1pm, Sat + Sun 10am-2pm"], [1202, 2037, 1515, 2071, "Sat 1/9, 12pm-4pm"],
  [256, 2139, 896, 2183, "Thaiyo & Friends Matcha Market"], [1200, 2140, 1677, 2183, "Always Hungry Carlsbad"],
  [257, 2198, 778, 2232, "8655 Production Ave, San Diego"], [1202, 2198, 1580, 2232, "325 Carlsbad Village Dr"],
  [258, 2247, 590, 2281, "Sat 1/16, 11am-4pm"], [1202, 2247, 1645, 2282, "Sat 1/23 + 1/30, 10am-2pm"],
];
const read = (rows) => {
  const lines = rows.map(([x0, y0, x1, y1, text]) => ({ text, conf: 95, box: { x0, y0, x1, y1 }, size: y1 - y0, words: text.split(" ").map((w) => ({ text: w, conf: 95 })) }));
  return { lines, rows: rowsOf(lines), conf: 95 };
};
const ref = { y: 2026, mo: 12, d: 29 }, published_at = "2026-12-29T20:34:26+0000";
test("each day of a two-column schedule has its own place, state and hours", async () => {
  const r = read(ROWS), f = flyerFields([r], { ref, published_at, index: null });
  const it = { source_url: "https://www.instagram.com/p/x/", text: "Catch us every Thursday-Sunday #mochismatcha #matcha #encinitas #carlsbad", published_at, media_type: "IMAGE", validation: "ocr" };
  applyFlyer(it, f, { reason: "pop-up post, no date in the caption", readings: [r], ref });
  const cs = await itemToCandidates(it, { id: "hashtag:x", brand: "Mochis Matcha", home_city: "Carlsbad", home_state: "NM" }, new Date("2026-12-29T21:00:00Z"), null);
  assert.deepEqual(cs.map((c) => [c.start, c.end.slice(11, 16), c.venue, c.address, `${c.city}, ${c.state}`]), [
    ["2027-01-09T12:00:00-08:00", "16:00", "Green Art Labs", "573 2nd St", "Encinitas, CA"],
    ["2027-01-16T11:00:00-08:00", "16:00", "Thaiyo & Friends Matcha Market", "8655 Production Ave", "San Diego, CA"],
    ["2027-01-23T10:00:00-08:00", "14:00", "Always Hungry Carlsbad", "325 Carlsbad Village Dr", "Carlsbad, CA"],
    ["2027-01-30T10:00:00-08:00", "14:00", "Always Hungry Carlsbad", "325 Carlsbad Village Dr", "Carlsbad, CA"],
  ]);
});
test("one place, or a day line with no street over it, is left to the usual reader", () => {
  assert.deepEqual(flyerFields([read(ROWS.slice(1, 3).concat([ROWS[5]]))], { ref, published_at, index: null }).stops, {});
  assert.deepEqual(flyerFields([read(ROWS.filter((r) => !/^\d+ /.test(r[4])))], { ref, published_at, index: null }).stops, {});
});
