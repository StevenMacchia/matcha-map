// Writes the map's brand files from site/data/brands.json (which stays as it is for the pages, the gates and the ingest):
//   site/data/brands-map.json   what the home page needs at load: the handle and the name of every brand (an event row's name
//                               when the event has none), and for a brand that is a pin (its handle is in site/data/sources.json)
//                               also its kind, followers, picture (local copy and Instagram address) and, under 501 followers,
//                               its bio (the list row's line). About a tenth of brands.json on the wire.
//   site/data/brands/<n>.json   the full record of every brand, in SHARDS files by brandShard(handle). site/app.js fetches
//                               one when a card that shows brand facts opens (the way a shop card waits for data/shops/<ST>.json)
//                               and merges the record into the slim one, so cards.js reads the same object either way.
// Run by `npm run pages`, the daily run's page step (ingest/daily.js) and `npm run deploy`, so the three never drift apart.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const SHARDS = 32;

// Size caps (test/brands.test.js, test/brands-deepen.test.js). The home page's byte budget (tools/perf-gate.js: 1.8 MB own-origin,
// Brotli on the wire) used to be guarded by a 400 KB cap on brands.json; since 2026-12-04 the map loads brands-map.json instead
// (65 KB of 1,477 KB own-origin at the time), so the first-paint caps sit on that file: MAP_MAX_BROTLI keeps it under a third of the
// gate's 323 KB of headroom, MAP_MAX_BYTES bounds the parse. A shard is what one card open waits for (SHARD_MAX_BYTES, 58 KB at most
// on 2026-12-05). brands.json is no longer loaded by the map (the pages, the gates and the ingest read it whole), so its cap is only a
// runaway guard: FULL_MAX_BYTES, about twice its 1.47 MB with 1,987 brands.
export const MAP_MAX_BYTES = 300 * 1024;
export const MAP_MAX_BROTLI = 100 * 1024;
export const SHARD_MAX_BYTES = 128 * 1024;
export const FULL_MAX_BYTES = 3 * 1024 * 1024;
// FNV-1a over the lowercased handle, mod SHARDS. site/app.js has the same function (brandShard); test/slim-brands.test.js
// checks the two agree on every handle.
export function brandShard(handle) {
  const h = String(handle || "").replace(/^@/, "").toLowerCase();
  let x = 0x811c9dc5;
  for (let i = 0; i < h.length; i++) { x ^= h.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; }
  return x % SHARDS;
}

const low = (h) => String(h || "").replace(/^@/, "").toLowerCase();
// Pin brands: the handles the map draws as brand pins and list rows (site/app.js buildBrands reads site/data/sources.json).
export function pinHandles(sources) {
  const list = Array.isArray(sources) ? sources : (sources && sources.sources) || [];
  return new Set(list.filter((s) => s && s.instagram).map((s) => low(s.instagram)));
}

export function slimBrand(b, isPin) {
  const o = { handle: b.handle };
  if (b.name) o.name = b.name;
  if (!isPin) return o;
  if (b.kind) o.kind = b.kind;
  if (typeof b.followers === "number") o.followers = b.followers;
  if (b.picture_local) o.picture_local = b.picture_local;
  if (b.picture) o.picture = b.picture;
  // the list row shows the followers word over 500 (cards.js followersWord), else the bio's first line
  if (b.bio && !(typeof b.followers === "number" && b.followers > 500)) o.bio = b.bio;
  return o;
}

export function slimBrands(data, sources) {
  const pins = pinHandles(sources), brands = (data && data.brands) || [];
  const slim = { generated: data && data.generated, slim: true, shards: SHARDS, brands: [] };
  const shards = Array.from({ length: SHARDS }, () => ({ generated: data && data.generated, brands: {} }));
  for (const b of brands) {
    if (!b || !b.handle) continue;
    slim.brands.push(slimBrand(b, pins.has(low(b.handle))));
    shards[brandShard(b.handle)].brands[low(b.handle)] = b;
  }
  return { slim, shards };
}

export function writeSlimBrands(siteDir = path.join(root, "site"), sourcesFile = path.join(siteDir, "data", "sources.json")) {
  const from = path.join(siteDir, "data", "brands.json");
  if (!fs.existsSync(from)) return null;
  const sources = fs.existsSync(sourcesFile) ? JSON.parse(fs.readFileSync(sourcesFile, "utf8")) : [];
  const { slim, shards } = slimBrands(JSON.parse(fs.readFileSync(from, "utf8")), sources);
  const to = path.join(siteDir, "data", "brands-map.json"), dir = path.join(siteDir, "data", "brands");
  fs.writeFileSync(to, JSON.stringify(slim));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (/^\d+\.json$/.test(f) && +f.split(".")[0] >= SHARDS) fs.unlinkSync(path.join(dir, f));
  shards.forEach((s, i) => fs.writeFileSync(path.join(dir, i + ".json"), JSON.stringify(s)));
  return { file: to, count: slim.brands.length, pins: slim.brands.filter((b) => "kind" in b || "followers" in b || "picture" in b).length, bytes: fs.statSync(to).size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = writeSlimBrands();
  console.log(r ? `slim brands: ${r.count} brands (${r.pins} pins), ${r.bytes} bytes -> site/data/brands-map.json, ${SHARDS} files in site/data/brands/` : "slim brands: no site/data/brands.json");
}
