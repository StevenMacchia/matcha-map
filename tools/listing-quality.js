// node tools/listing-quality.js [--days N] [--data <dir>] [--json]: what the published-event rule of 2026-12-10 (ingest/lib/popup-signal.js)
// removes from <dir>/events.json among the events of the next N days (default 14): one line per account, with its rows, the via, the
// reason, and what the account's name and bio say, so the owner can veto a drop (docs/VALIDATION.md, "Accounts that are not matcha
// pop-ups"). Nothing is written. The daily run applies the same rule in mergeEvents (keepEvent) on its next pass.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readEvents, keepEvent, computeStatus } from "../ingest/lib/write.js";
import { popupSignal, accountOf, loadSignalData, isGraphSourced, isFinderSourced } from "../ingest/lib/popup-signal.js";

export function listingQuality({ dataDir = "data", now = new Date(), days = 14 } = {}) {
  const data = loadSignalData({ sources: path.join(dataDir, "sources.json"), watchlist: path.join(dataDir, "watchlist.json"), allow: path.join(dataDir, "popup-allow.json") });
  const all = readEvents(path.join(dataDir, "events.json"));
  const end = now.getTime() + days * 86400000;
  const inWindow = (e) => { const t = Date.parse(e.start); return Number.isFinite(t) && t <= end && computeStatus(e, now) !== "past"; };
  const window = all.filter(inWindow);
  const judged = window.filter((e) => isGraphSourced(e) || isFinderSourced(e));
  const removed = window.filter((e) => !popupSignal(e, data).ok);
  const kept = window.filter((e) => !removed.includes(e) && keepEvent(e));
  const byAccount = new Map();
  for (const e of removed) {
    const k = String(e.source_id || e.brand);
    if (!byAccount.has(k)) { const acc = accountOf(e, data); byAccount.set(k, { source_id: k, brand: e.brand, via: new Set(), rows: [], reason: popupSignal(e, data).reason, city: e.city, name: acc.names[0] || e.brand, bio: (acc.bios[0] || "").replace(/\s+/g, " ").slice(0, 100) }); }
    const a = byAccount.get(k);
    a.via.add(e.via || "?");
    a.rows.push(`${String(e.start).slice(0, 10)} ${String(e.title || "").slice(0, 60)}${e.venue || e.address ? "" : " (no place)"}`);
  }
  const accounts = [...byAccount.values()].map((a) => ({ ...a, via: [...a.via].join("/") })).sort((x, y) => y.rows.length - x.rows.length || x.source_id.localeCompare(y.source_id));
  const brands = (xs) => new Set(xs.map((e) => String(e.source_id || e.brand))).size;
  return { window: window.length, judged: judged.length, removed: removed.length, kept: kept.length, brandsBefore: brands(window), brandsAfter: brands(kept), accounts };
}

function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const r = listingQuality({ dataDir: arg("--data", "data"), days: Number(arg("--days", 14)) });
  if (process.argv.includes("--json")) { console.log(JSON.stringify(r, null, 1)); return; }
  console.log(`next ${arg("--days", 14)} days: ${r.window} events (${r.judged} from Graph posts or finders) from ${r.brandsBefore} accounts; the rule removes ${r.removed} rows from ${r.accounts.length} accounts, leaving ${r.kept} events from ${r.brandsAfter} accounts`);
  for (const a of r.accounts) {
    console.log(`\n${a.brand}  [${a.source_id}; via ${a.via}; ${a.city}]  ${a.rows.length} row${a.rows.length === 1 ? "" : "s"}: ${a.reason}`);
    if (a.bio) console.log(`  bio: ${a.bio}`);
    for (const row of a.rows) console.log(`  ${row}`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
