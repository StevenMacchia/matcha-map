// node tools/daily-status.js: docs/DAILY.md -> site/data/daily-status.json, the run health tile on /m/ reads it. Run after the daily report step.
// `countries` (international lane, rung 4): { GB: { shops, events, upcoming } } from the report's "By country" line; {} while only the US has rows.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDaily } from "../functions/_lib/metrics.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// "- By country: US shops 3893, events 713 (380 upcoming); GB shops 32, events 0 (0 upcoming)" -> { US: {...}, GB: {...} }
export function parseCountries(text) {
  const m = /^- By country: (.+)$/m.exec(String(text || ""));
  const out = {};
  if (!m) return out;
  for (const part of m[1].split(";")) {
    const r = /^\s*([A-Z]{2}) shops (\d+), events (\d+) \((\d+) upcoming\)/.exec(part);
    if (r) out[r[1]] = { shops: +r[2], events: +r[3], upcoming: +r[4] };
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = fs.readFileSync(path.join(root, "docs", "DAILY.md"), "utf8");
  const out = { ...parseDaily(text), countries: parseCountries(text) };
  fs.writeFileSync(path.join(root, "site", "data", "daily-status.json"), JSON.stringify(out) + "\n");
  console.log("daily-status:", JSON.stringify(out));
}
