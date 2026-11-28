// One-off (international lane, rung 1): give every row of data/shops.json, data/events.json and site/data/events.json a `country`
// (ISO alpha-2), US where the row had none. Safe to run again: a row that has a country is left as it is.
//   node tools/backfill-country.mjs
import fs from "node:fs";
import { withCountry } from "../ingest/lib/country.js";

function rewrite(file, key, indent) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, "utf8"), doc = JSON.parse(raw);
  let n = 0;
  doc[key] = doc[key].map((r) => { const o = withCountry(r); if (o !== r) n++; return o; });
  if (n) fs.writeFileSync(file, JSON.stringify(doc, null, indent) + "\n");
  return n;
}
console.log("data/shops.json", rewrite("data/shops.json", "shops", 1));
console.log("data/events.json", rewrite("data/events.json", "events", 2));
console.log("site/data/events.json", rewrite("site/data/events.json", "events", 2));
