// The local OCR sample (ocr-yield lane, 2026-12-05): what each post picture read, kept 14 days in .cache/ocr-posts.jsonl (local, never
// committed), like the hashtag caption sample (.cache/hashtag-posts.jsonl). One line a picture: its key (shortcode#n, n its place in a
// carousel), the post (permalink, timestamp, caption, the account or tag it came from, the source row's home), and the reading as text:
// lines with their boxes, type sizes and per-word confidences. Never the picture: no bytes, no picture address.
//
// Two uses: the watch replays a picture it has read before instead of fetching and reading it again (so a run reads only new pictures),
// and `npm run ocr:funnel` (ingest/ocr-funnel.js) replays every stage offline.
import fs from "node:fs";
import path from "node:path";
import { rowsOf } from "./ocr.js";
import { warn } from "./log.js";

export const OCR_SAMPLE = ".cache/ocr-posts.jsonl";
export const OCR_COUNTS = ".cache/ocr-counts.json";
export const OCR_SAMPLE_DAYS = 14;
const DAY = 864e5;

// A reading -> its text form: lines read at 30 or better {t, c, b: [x0,y0,x1,y1], s: size, w: [[text, conf], ...]}, and the date rows
// another pass read whole (x: [{t, c, w}]), which the merged lines may have lost.
export function compactReading(r) {
  const lines = (r?.lines || []).filter((l) => l.conf >= 30).map((l) => ({ t: l.text, c: l.conf, b: [l.box.x0, l.box.y0, l.box.x1, l.box.y1], s: l.size ?? null, w: (l.words || []).map((w) => [w.text, w.conf]) }));
  const have = new Set((r?.rows || []).map((x) => x.text));
  const extra = [];
  for (const p of r?.byPass || []) for (const row of p.rows || []) if (!have.has(row.text) && /\d/.test(row.text) && row.conf >= 60) { have.add(row.text); extra.push({ t: row.text, c: row.conf, w: (row.lines || []).flatMap((l) => (l.words || []).map((w) => [w.text, w.conf])) }); }
  return { lines, ...(extra.length ? { x: extra } : {}), conf: r?.conf ?? null };
}
// The text form -> a reading the field readers take ({lines, rows, conf}); the extra rows come after the lines' rows.
export function rehydrate(c) {
  const lines = (c?.lines || []).map((l) => ({ text: l.t, conf: l.c, box: { x0: l.b[0], y0: l.b[1], x1: l.b[2], y1: l.b[3] }, size: l.s ?? l.b[3] - l.b[1], words: (l.w || []).map(([text, conf]) => ({ text, conf })) }));
  const rows = rowsOf(lines);
  let y = Math.max(0, ...lines.map((l) => l.box.y1)) + 10;
  for (const x of c?.x || []) { const box = { x0: 0, y0: y, x1: 1, y1: y + 1 }; rows.push({ text: x.t, conf: x.c, y, lines: [{ text: x.t, conf: x.c, box, size: 1, words: (x.w || []).map(([text, conf]) => ({ text, conf })) }] }); y += 10; }
  return { lines, rows, conf: c?.conf ?? 0, text: rows.map((r) => r.text).join("\n") };
}

// openSample(file, now) -> { get(key), put(row), rows(), save() }. get: the newest row of a key read in the last 14 days. put: a new row (kept
// in memory until save). save: appends the new rows and drops rows older than 14 days. A missing or broken file is an empty sample.
export function openSample(file = OCR_SAMPLE, now = new Date()) {
  const cut = new Date(now).getTime() - OCR_SAMPLE_DAYS * DAY;
  const by = new Map(), old = [], added = [];
  try {
    for (const l of fs.readFileSync(file, "utf8").split("\n")) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l); if (Date.parse(r.at) >= cut) { old.push(l); by.set(r.key, r); } } catch { /* a torn line */ }
    }
  } catch { /* first run */ }
  return {
    get: (key) => by.get(key) || null,
    put(row) { const r = { at: new Date(now).toISOString(), ...row }; by.set(r.key, r); added.push(JSON.stringify(r)); },
    rows: () => [...by.values()],
    added: () => added.length,
    save() {
      if (!added.length) return;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, [...old, ...added].join("\n") + "\n"); } catch (e) { warn(`ocr sample: ${e.message}`); }
    },
  };
}

// The per-account and per-tag counters (cumulative since `since`), from createPostOcr's stats.byFrom: {from: {read, text, date, time, place,
// brand, menu, failed, capped}}. Local, like the sample; `npm run ocr:funnel` prints them.
export function addCounts(byFrom, { file = OCR_COUNTS, now = new Date() } = {}) {
  if (!byFrom || !Object.keys(byFrom).length) return;
  let o = { since: new Date(now).toISOString(), from: {} };
  try { o = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* first run */ }
  o.from ||= {};
  for (const [k, v] of Object.entries(byFrom)) { const t = (o.from[k] ||= {}); for (const [s, n] of Object.entries(v)) t[s] = (t[s] || 0) + n; }
  o.updated = new Date(now).toISOString();
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); } catch (e) { warn(`ocr counts: ${e.message}`); }
}
