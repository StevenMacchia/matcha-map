// One-off: run the writer's row tidies over the events already stored, so a fix to the reader reaches rows read before it. Prints
// every change as "id field: before -> after" and writes data/events.json and site/data/events.json (the published copy) in place.
// Only the named tidies run, and each only shortens or drops a wrong value; nothing is added.
//   node tools/retidy-events.js --venues   venue fragments ("Admari. Consider" -> "Admari"), quality audit 2026-12-10
//   node tools/retidy-events.js --brands   bio text after a bar in brand names ("Admari | Modern Tea Merchants" -> "Admari"): the
//                                          events' brand and title, and the names in data/sources.json (+ site copy), data/watchlist.json
//                                          and site/data/brands.json (then npm run pages rebuilds the brand shards and pages)
//   node tools/retidy-events.js --times    bare-date starts, ends before the start, rows spanning more than 14 days (write.js tidyTimes)
//   node tools/retidy-events.js --dedupe   fold duplicates with ingest/lib/dedupe.js as the writer does (nothing else of the writer runs)
//   add --dry to print without writing
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tidyVenue, tidyBrand, tidyTimes } from "../ingest/lib/write.js";
import { nameOnly } from "../ingest/lib/names.js";
import { mergeDuplicateEvents } from "../ingest/lib/dedupe.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const FIXES = { "--venues": tidyVenue, "--brands": tidyBrand, "--times": tidyTimes };
const fixes = Object.entries(FIXES).filter(([k]) => args.has(k)).map(([, f]) => f);
if (!fixes.length && !args.has("--dedupe")) { console.error(`name a tidy: ${Object.keys(FIXES).join(" ")}`); process.exit(1); }

export function retidy(events, fns) {
  const lines = [];
  const out = events.map((e) => {
    let o = e;
    for (const f of fns) o = f(o);
    if (o !== e) for (const k of Object.keys(o)) if (JSON.stringify(o[k]) !== JSON.stringify(e[k])) lines.push(`${e.id} ${k}: ${JSON.stringify(e[k])} -> ${JSON.stringify(o[k])}`);
    return o;
  });
  return { events: out, lines, changed: out.filter((o, i) => o !== events[i]).length };
}

for (const rel of ["data/events.json", "site/data/events.json"]) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) continue;
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  const r = retidy(doc.events || [], fixes);
  console.log(`${rel}: ${r.changed} rows changed`);
  for (const l of r.lines) console.log("  " + l);
  let events = r.events, folded = 0;
  if (args.has("--dedupe")) {
    const dd = mergeDuplicateEvents(events);
    for (const m of dd.merged) console.log(`  folded ${m.dropped} into ${m.kept}: ${m.brand}, ${m.day}, ${m.city}`);
    console.log(`${rel}: ${dd.merged.length} duplicates folded`);
    events = dd.events; folded = dd.merged.length;
  }
  if (!args.has("--dry") && (r.changed || folded)) fs.writeFileSync(p, JSON.stringify({ ...doc, events }, null, 2) + "\n");
}

// Names kept outside the events: each listed key of each record goes through nameOnly.
function retidyNames(rel, list, keys) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) return;
  const raw = fs.readFileSync(p, "utf8"), doc = JSON.parse(raw);
  let n = 0;
  for (const r of list(doc)) {
    let hit = false;
    for (const k of keys) {
      if (typeof r[k] !== "string" || !r[k]) continue;
      const v = nameOnly(r[k]);
      if (v !== r[k]) { console.log(`  ${r.id || r.handle} ${k}: ${JSON.stringify(r[k])} -> ${JSON.stringify(v)}`); r[k] = v; hit = true; }
    }
    if (hit) n++;
  }
  console.log(`${rel}: ${n} records changed`);
  const pretty = /^[[{]\s*\n/.test(raw); // site/data/brands.json is written compact, the data files indented
  if (!args.has("--dry") && n) fs.writeFileSync(p, JSON.stringify(doc, null, pretty ? 2 : 0) + (raw.endsWith("\n") ? "\n" : ""));
}
if (args.has("--brands")) {
  retidyNames("data/sources.json", (d) => d, ["brand", "auto_name"]);
  retidyNames("site/data/sources.json", (d) => d, ["brand", "auto_name"]);
  retidyNames("data/watchlist.json", (d) => d.accounts || [], ["name"]);
  retidyNames("site/data/brands.json", (d) => d.brands || [], ["name"]);
}
