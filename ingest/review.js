// npm run review: the items in data/review/ that ingest will not promote (unsure, or hedged in their notes), as a table for a human.
// Flags: --all also prints the promotable ones' count per file. To accept an item, check its evidence URL, then set its
// confidence to "likely" (or fix the field that was wrong) in the file; the next `npm run ingest` promotes it.
import fs from "node:fs";
import { readReview, unsureTable, effectiveConfidence, PROMOTE, readSettled } from "./lib/review.js";
import { readOverridesFile } from "./lib/write.js";

const items = readReview();
const settled = readSettled();
const events = fs.existsSync("data/events.json") ? JSON.parse(fs.readFileSync("data/events.json", "utf8")).events || [] : [];
const { rows, text, listing } = unsureTable(items, settled, { now: new Date(), events, overrides: readOverridesFile() });
console.log(text);
if (listing) console.log(`\n${listing} more are backed only by a listing site: shown as not confirmed, no pin, until the brand or the venue prints the date.`);
const held = items.filter((i) => !PROMOTE.has(effectiveConfidence(i)));
console.log(`\n${rows.length} open to review (${held.length - rows.length} more are settled in settled.json or the item's notes, past, already a validated event, or a second copy) of ${items.length} items in data/review/`);
if (process.argv.includes("--all")) {
  const per = {};
  for (const i of items) { const k = i._file; per[k] = per[k] || { promotable: 0, review: 0 }; per[k][PROMOTE.has(effectiveConfidence(i)) ? "promotable" : "review"]++; }
  for (const [f, n] of Object.entries(per)) console.log(`${f.padEnd(24)} ${n.promotable} promotable, ${n.review} to review`);
}
