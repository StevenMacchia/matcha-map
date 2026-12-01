// Builder for data/brand-socials.json (docs/BRAND-SOCIALS.md).
//   node tools/brand-socials.js            rebuild from data/sources.json + data/watchlist.json (no network), keep what read passes found
//   node tools/brand-socials.js --report   print coverage per channel only
import fs from "node:fs";
import { build, coverage, load, save, CHANNELS, FILE } from "../ingest/lib/brand-socials.js";

const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));

export function rebuild({ now = new Date(), file = FILE, write = true } = {}) {
  const sources = JSON.parse(fs.readFileSync("data/sources.json", "utf8"));
  const accounts = JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts || [];
  const data = build({ sources, accounts, prev: load(file), now });
  if (write) save(data, file);
  return data;
}

export function report(data) {
  const c = coverage(data);
  const lines = [`brand-socials: ${c.records} brands, ${c.anyFinder} with an event finder (eventbrite, luma or ma.to)`];
  for (const ch of CHANNELS) {
    const r = c.channels[ch];
    lines.push(`  ${ch.padEnd(12)} ${String(r.any).padStart(4)}  (${(100 * r.any / c.records).toFixed(0)}%)  page ${r.page}, graph ${r.graph}, hand-kept ${r.hand}`);
  }
  return lines;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("tools/brand-socials.js")) {
  const data = flags.has("--report") ? load() : rebuild();
  for (const l of report(data)) console.log(l);
}
