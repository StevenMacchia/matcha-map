// npm run ocr:funnel: the OCR funnel replayed offline from the local sample (.cache/ocr-posts.jsonl, 14 days; ingest/lib/ocr-sample.js).
// Every picture the watch or the hashtag harvest read is kept there as text (lines, boxes, word confidences; never the picture), with its
// post's caption, timestamp and source. This runs the same field reader (ingest/lib/flyer.js) and, for an account's own posts, the same
// pipeline (ingest/lib/pipeline.js itemToCandidates, validate.js) over them, with no network and no model, and prints per stage:
//   posts, pictures, text, a date, a time, a place, the brand, drinks, an event dated, validated (by ocr, by any kind), unconfirmed
//   (with the hold reasons), upcoming; then the same per account and per tag, and the run counters in .cache/ocr-counts.json.
// Hashtag posts are replayed to the field stages only: whose post it is and where it sits come from the harvest's own reading of the
// caption (ingest/lib/hashtags.js analyze), which `npm run hashtags:funnel` replays; their event stages are in data/hashtags.json funnel.
// Flags: --file <jsonl> (another sample), --now <iso> (the day "upcoming" counts from), --json (one JSON object), --top <n> (rows per table).
import "./lib/env.js";
import fs from "node:fs";
import { OCR_SAMPLE, OCR_COUNTS, rehydrate } from "./lib/ocr-sample.js";
import { flyerFields } from "./lib/flyer.js";
import { applyFlyer, postOcrReason } from "./lib/ocr.js";
import { refDate } from "./lib/extract.js";
import { tzFor } from "./lib/tz.js";

process.env.MATCHA_NO_MODEL = "1"; // no model call, ever, in a replay
const { itemToCandidates } = await import("./lib/pipeline.js");

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);

// rows -> posts: {permalink, from, rows (by carousel place)}
export function postsOf(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = r.permalink || r.key;
    const p = by.get(k) || { permalink: r.permalink, from: r.from, first: r, rows: [] };
    p.rows[r.child || 0] = r;
    by.set(k, p);
  }
  return [...by.values()].map((p) => ({ ...p, rows: p.rows.filter(Boolean) }));
}

export const STAGES = ["posts", "pictures", "text", "date", "time", "place", "brand", "menu", "event", "validated", "validated by ocr", "unconfirmed", "upcoming validated", "upcoming validated by ocr"];
// One post -> {stages: Set, cands, fields}. now: Date.
export async function replayPost(p, { now = new Date(), index = undefined } = {}) {
  const r0 = p.first;
  const src = { ...(r0.source || {}) };
  const tz = tzFor({ state: src.home_state, city: src.home_city }) || "America/New_York";
  const ref = r0.timestamp ? refDate(r0.timestamp, tz) : refDate(now, tz);
  const readings = p.rows.map((r) => rehydrate(r.reading));
  const item = { source_url: r0.permalink, text: r0.caption || "", published_at: r0.timestamp, handle: r0.handle, media_type: r0.media_type || "IMAGE", image_url: "replay:", posts: { instagram: r0.permalink } };
  const reason = r0.reason || postOcrReason(item, { now: new Date(Date.parse(r0.timestamp || now) + 3600e3), ref });
  const f = flyerFields(readings, { ref, caption: item.text, published_at: item.published_at, tz, account: r0.account || null, index });
  applyFlyer(item, f, { reason, readings, ref });
  const st = new Set(["posts"]);
  if (readings.length) st.add("pictures");
  const s = item.ocr_stage;
  for (const k of ["text", "date", "time", "place", "brand", "menu"]) if (s[k]) st.add(k);
  let cands = [];
  if (String(p.from || "").startsWith("account:") && src.id) {
    cands = await itemToCandidates(item, { ...src, instagram: src.instagram || r0.handle }, now, r0.handle);
    const today = refDate(now, tz);
    const day0 = `${today.y}-${String(today.mo).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
    if (cands.length) st.add("event");
    if (cands.some((c) => c.validated_by)) st.add("validated");
    if (cands.some((c) => c.validated_by === "ocr")) st.add("validated by ocr");
    if (cands.length && !cands.some((c) => c.validated_by)) st.add("unconfirmed");
    if (cands.some((c) => c.validated_by && String(c.start).slice(0, 10) >= day0)) st.add("upcoming validated");
    if (cands.some((c) => c.validated_by === "ocr" && String(c.start).slice(0, 10) >= day0)) st.add("upcoming validated by ocr");
  }
  return { stages: st, cands, fields: f, item };
}

export async function funnel(rows, { now = new Date(), index = undefined } = {}) {
  const total = Object.fromEntries(STAGES.map((k) => [k, 0]));
  const by = {}, holds = {}, examples = [];
  for (const p of postsOf(rows)) {
    const { stages, cands, fields } = await replayPost(p, { now, index });
    const b = (by[p.from || "unknown"] ||= Object.fromEntries(STAGES.map((k) => [k, 0])));
    for (const k of stages) { total[k]++; b[k]++; }
    for (const c of cands) if (c.hold) holds[c.hold] = (holds[c.hold] || 0) + 1;
    if (stages.has("validated by ocr")) examples.push({ permalink: p.permalink, from: p.from, events: cands.filter((c) => c.validated_by === "ocr").map((c) => ({ start: c.start, venue: c.venue, address: c.address, city: c.city, quote: c.validated_quote, hours: c.hours, read_from: c.read_from, flyer: c.flyer })), rows: fields.rows.slice(0, 8).map((r) => r.text) });
  }
  return { total, by, holds, examples };
}

if (process.argv[1] && /ocr-funnel\.js$/.test(process.argv[1])) {
  const file = arg("--file", OCR_SAMPLE);
  const now = arg("--now") ? new Date(arg("--now")) : new Date();
  let rows = [];
  try { rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { /* none */ }
  if (!rows.length) { console.log(`ocr funnel: no sample at ${file} (the watch writes it as it reads pictures)`); process.exit(0); }
  const out = await funnel(rows, { now });
  let counts = null;
  try { counts = JSON.parse(fs.readFileSync(OCR_COUNTS, "utf8")); } catch { /* none yet */ }
  if (has("--json")) { console.log(JSON.stringify({ ...out, counts }, null, 1)); process.exit(0); }
  const top = +arg("--top", 15);
  console.log(`OCR funnel, ${rows.length} pictures in ${file} (replayed offline at ${now.toISOString()})`);
  for (const k of STAGES) console.log(`  ${k.padEnd(28)} ${String(out.total[k]).padStart(6)}`);
  if (Object.keys(out.holds).length) { console.log("unconfirmed rows, why:"); for (const [k, v] of Object.entries(out.holds).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(4)}  ${k}`); }
  console.log(`per account and tag (top ${top} by pictures):`);
  console.log(`  ${"from".padEnd(36)} ${["posts", "text", "date", "time", "place", "brand", "event", "valid", "ocr"].map((x) => x.padStart(6)).join("")}`);
  for (const [k, b] of Object.entries(out.by).sort((a, c) => c[1].posts - a[1].posts).slice(0, top)) console.log(`  ${k.slice(0, 36).padEnd(36)} ${[b.posts, b.text, b.date, b.time, b.place, b.brand, b.event, b.validated, b["validated by ocr"]].map((x) => String(x).padStart(6)).join("")}`);
  if (counts) { console.log(`run counters since ${counts.since} (${OCR_COUNTS}):`); for (const [k, v] of Object.entries(counts.from || {}).sort((a, b) => (b[1].read || 0) - (a[1].read || 0)).slice(0, top)) console.log(`  ${k.slice(0, 36).padEnd(36)} ${JSON.stringify(v)}`); }
}
