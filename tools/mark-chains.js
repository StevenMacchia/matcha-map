// node tools/mark-chains.js [--merged] [--dry] [--quiet]
// Sets `chain: true` or `chain: false` on every shop row in data/shops*.json (Steven, 2026-12-01: "I like the view that shows
// cafés with matcha, but they CAN'T be chain cafés"). The map leaves a chain café (tier "serves" with chain: true) out of the
// cafés layer, the list, the "N cafés" count and the nudge (site/app.js); the city pages leave it out of "Also pours matcha".
// A /?shop=<id> link to one still opens that row.
//
// Normalising a name (norm() below): Unicode NFKD with the accents dropped, lower case; the name is cut at the first
// " - ", " – ", " — ", " | ", " @ ", "(", "#" or "," (so "Peet's Coffee - Union Square" and "Peet's Coffee (Target)" read as
// "Peet's Coffee"); apostrophes and quotes dropped ("Peet's" -> "peets", "Dunkin'" -> "dunkin"); "&" and every other run of
// characters that is not a letter or digit become one space; the words "the" and "and" dropped; spaces trimmed. A name
// that normalises to nothing (one written only in another script) keeps its own trimmed lower-case text, so two different
// shops never meet on an empty name.
//
// A row is a chain when either rule holds:
//   1. Count: its normalised name has 8 or more rows (CHAIN_MIN) in data/shops.json, the merged file every data/shops-*.json
//      row lands in, so a row that is in both is counted once. Names on `not_chains` in data/chains.json never count.
//   2. Hand list: its normalised name equals a name on `chains` in data/chains.json (normalised the same way) or starts with
//      it and a space ("starbucks reserve" is Starbucks).
// Every other row gets chain: false. The rule covers every tier; the map hides only the chain cafés (tier "serves"), so a
// chain of dedicated matcha shops stays on the map as a matcha place.
//
// Idempotent: a file is written only when a value changed, in its own indent and line endings (a hand-laid file whose
// layout JSON.stringify does not reproduce is written in its indent the first time). When data/shops.json changed, or the
// site's slim file disagrees with it about which rows are chains, the site files are rebuilt (ingest/lib/site-shops.js).
// --merged: data/shops.json only (the daily run; the data/shops-*.json batch files are marked when this is run by hand).
// --dry: print what would change, write nothing. --quiet: one summary line.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildSiteShops } from "../ingest/lib/site-shops.js";

export const CHAIN_MIN = 8;

export function norm(name) {
  const raw = String(name == null ? "" : name).trim();
  const n = raw.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .split(/\s+[-–—|@]\s+|\s*[(#,]/)[0]
    .replace(/['‘’`´"“”]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|and)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  return n || raw.toLowerCase();
}

// The chain names: { count: Map(name -> rows), hand: [normalised names], not: Set }
export function chainRules(merged, list) {
  const not = new Set(((list && list.not_chains) || []).map(norm));
  const count = new Map();
  for (const r of merged || []) {
    const k = norm(r.name);
    if (k) count.set(k, (count.get(k) || 0) + 1);
  }
  for (const [k, n] of [...count]) if (n < CHAIN_MIN || not.has(k)) count.delete(k);
  const hand = [...new Set(((list && list.chains) || []).map(norm).filter(Boolean))];
  return { count, hand, not };
}
export function isChain(name, rules) {
  const k = norm(name);
  if (!k) return false;
  if (rules.count.has(k)) return true;
  return rules.hand.some((h) => k === h || k.startsWith(h + " "));
}

// Files that hold shop rows: data/shops.json and data/shops-*.json with a `shops` array (not the extras, overrides or liveness maps).
export function shopFiles(root, mergedOnly) {
  const dir = path.join(root, "data");
  const names = mergedOnly ? ["shops.json"] : fs.readdirSync(dir).filter((f) => /^shops(-.+)?\.json$/.test(f)).sort();
  return names.map((f) => path.join(dir, f)).filter((p) => { try { return Array.isArray(JSON.parse(fs.readFileSync(p, "utf8")).shops); } catch { return false; } });
}

function layout(raw) {
  const t = raw.replace(/\r\n/g, "\n"), m = t.match(/^[{[]\n( +)\S/);
  return { eol: raw.includes("\r\n") ? "\r\n" : "\n", indent: m ? m[1].length : 1, end: t.endsWith("\n") };
}

// Mark one file's rows. Returns { file, rows, chains, changed, text } (text only when changed).
export function markFile(p, rules) {
  const raw = fs.readFileSync(p, "utf8"), lay = layout(raw), doc = JSON.parse(raw);
  let changed = 0, chains = 0;
  for (const r of doc.shops) {
    if (!r || typeof r !== "object") continue;
    const v = isChain(r.name, rules);
    if (v) chains++;
    if (r.chain !== v) { r.chain = v; changed++; }
  }
  const text = changed ? (JSON.stringify(doc, null, lay.indent) + (lay.end ? "\n" : "")).replace(/\n/g, lay.eol) : null;
  return { file: p, rows: doc.shops.length, chains, changed, text, doc };
}

// The ids the slim site file marks as chains, against the ones data/shops.json says should be (site rows only).
function siteAgrees(root, mergedDoc) {
  try {
    const slim = JSON.parse(fs.readFileSync(path.join(root, "site", "data", "shops.json"), "utf8")).shops || [];
    const want = new Set(mergedDoc.shops.filter((s) => s.chain === true).map((s) => s.id));
    return slim.every((s) => (s.chain === true) === want.has(s.id));
  } catch { return false; }
}

export function markChains({ root = ".", mergedOnly = false, dry = false } = {}) {
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); } catch { return d; } };
  const merged = read("data/shops.json", { shops: [] });
  const rules = chainRules(merged.shops, read("data/chains.json", {}));
  const files = shopFiles(root, mergedOnly).map((p) => markFile(p, rules));
  if (!dry) for (const f of files) if (f.text) fs.writeFileSync(f.file, f.text);
  const m = files.find((f) => path.basename(f.file) === "shops.json");
  let rebuilt = null;
  if (!dry && m && (m.changed || !siteAgrees(root, m.doc))) rebuilt = buildSiteShops(root);
  // which names flagged rows in data/shops.json, by rule, with their row counts there
  const byName = new Map();
  for (const r of (m ? m.doc.shops : [])) if (r.chain) { const k = norm(r.name); byName.set(k, (byName.get(k) || 0) + 1); }
  const handHit = (k) => rules.hand.find((h) => k === h || k.startsWith(h + " "));
  const list = [...byName].map(([name, rows]) => ({ name, rows, rule: rules.count.has(name) ? "count" : "hand:" + handHit(name), serves: (m.doc.shops.filter((r) => r.chain && norm(r.name) === name && r.tier === "serves").length) }))
    .sort((a, b) => b.rows - a.rows || a.name.localeCompare(b.name));
  return { files: files.map((f) => ({ file: path.relative(root, f.file).replace(/\\/g, "/"), rows: f.rows, chains: f.chains, changed: f.changed })), list, rebuilt, rules };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = new Set(process.argv.slice(2));
  const r = markChains({ mergedOnly: a.has("--merged"), dry: a.has("--dry") });
  const rows = r.files.reduce((n, f) => n + f.rows, 0), flagged = r.files.reduce((n, f) => n + f.chains, 0), changed = r.files.reduce((n, f) => n + f.changed, 0);
  const merged = r.files.find((f) => f.file === "data/shops.json");
  if (!a.has("--quiet")) {
    console.log(`chain names (${r.list.length}), rows in data/shops.json, rule:`);
    for (const c of r.list) console.log(`  ${c.name}: ${c.rows} (${c.serves} cafés with matcha on the menu), ${c.rule}`);
    for (const f of r.files) if (f.changed) console.log(`  ${f.file}: ${f.changed} of ${f.rows} rows set`);
  }
  console.log(`mark-chains: ${r.files.length} file(s), ${rows} rows, ${flagged} chain rows (${merged ? merged.chains + " of " + merged.rows + " in data/shops.json" : "data/shops.json not read"}), ${changed} value(s) ${a.has("--dry") ? "would change" : "changed"}${r.rebuilt ? ", site files rebuilt" : ""}`);
}
