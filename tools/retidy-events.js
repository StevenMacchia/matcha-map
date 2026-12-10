// One-off: run the writer's row tidies over the events already stored, so a fix to the reader reaches rows read before it. Prints
// every change as "id field: before -> after" and writes data/events.json and site/data/events.json (the published copy) in place.
// Only the named tidies run, and each only shortens or drops a wrong value; nothing is added.
//   node tools/retidy-events.js --venues   venue fragments ("Admari. Consider" -> "Admari"), quality audit 2026-12-10
//   add --dry to print without writing
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tidyVenue } from "../ingest/lib/write.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const FIXES = { "--venues": tidyVenue };
const fixes = Object.entries(FIXES).filter(([k]) => args.has(k)).map(([, f]) => f);
if (!fixes.length) { console.error(`name a tidy: ${Object.keys(FIXES).join(" ")}`); process.exit(1); }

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
  if (!args.has("--dry") && r.changed) fs.writeFileSync(p, JSON.stringify({ ...doc, events: r.events }, null, 2) + "\n");
}
