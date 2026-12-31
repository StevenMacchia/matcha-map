// npm run connected [-- --dry]: door 5 (docs/CONNECT.md, docs/STORY-MENTIONS.md). The stories of the accounts that connected their
// Instagram at matchamap.app/connect/, read with their consent and written through the same path as a tagged story (ingest/mentions.js).
//
// GET <INTAKE_URL>/api/ig/stories (Bearer INTAKE_TOKEN; the tokens stay on Cloudflare, which calls Instagram) gives every current story of
// every connected account: {story_id, username, ig_user_id, media_type, media_url, timestamp, permalink}. For each story not seen before:
//   IMAGE   the picture is read in memory from media_url by the post OCR (ingest/lib/ocr.js createPostOcr), never kept, then readItem and
//           settle (ingest/mentions.js): processItems, finalize, validate, write. The handle is the connected username (the account's own
//           login proves it), the link is the story's permalink. A picture that prints a date and a place is validated_by "ocr", as for
//           every door; otherwise the event is written unconfirmed with the validator's reason.
//   VIDEO   recorded as not read (no picture).
// Every story gets one row in data/mentions.json: id connected:<story id>, kind story, via "connected". The same story id twice is a no-op.
// Errors from the route (a revoked or expired connection) are printed, one line each.
// Off, quietly, without INTAKE_URL and INTAKE_TOKEN (the hourly run's third step). Like every child: no model.
// Flags: --dry (read and print, write nothing) | --verbose
import "./lib/env.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPostOcr } from "./lib/ocr.js";
import { createGeocoder } from "./lib/geocode.js";
import { noModel, readItem, resolveAccount, settle, loadState, loadLedger, seen, STORY_MS } from "./mentions.js";
import { readLock, acquire } from "./lib/runlock.js";
import { setVerbose, info, warn, debug } from "./lib/log.js";

noModel();

export const PAGE_LIMIT = 15; // accounts per /api/ig/stories page (the route's own maximum; a page costs the Function about three subrequests per account)
export const MAX_PAGES = 200;
const storiesPage = (h) => `https://www.instagram.com/stories/${encodeURIComponent(h)}/`;
const HANDLE_RE = /^[a-z0-9._]{1,30}$/;

// Every page of /api/ig/stories -> {items, errors}.
export async function pullStories({ baseUrl, token, http = fetch }) {
  const items = [], errors = [];
  let cursor = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const q = new URLSearchParams({ limit: String(PAGE_LIMIT), ...(cursor ? { cursor } : {}) });
    const r = await http(`${String(baseUrl).replace(/\/+$/, "")}/api/ig/stories?${q}`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`/api/ig/stories ${r.status}`);
    const j = await r.json();
    if (Array.isArray(j.items)) items.push(...j.items);
    if (Array.isArray(j.errors)) errors.push(...j.errors);
    cursor = j.next || null;
    if (!cursor) break;
  }
  return { items, errors };
}

// One story -> the row and the item readItem takes (or the reason it is not read).
export function storyReading(s, { now = new Date() } = {}) {
  const handle = String(s.username || "").toLowerCase();
  const link = typeof s.permalink === "string" && /^https:\/\//.test(s.permalink) ? s.permalink : storiesPage(handle);
  const row = { id: `connected:${s.story_id}`, kind: "story", received: new Date(now).toISOString(), posted: s.timestamp || null, via: "connected", handle, link, link_from: s.permalink ? "permalink" : "the account's stories page", media: s.media_type || null };
  if (!HANDLE_RE.test(handle) || !s.story_id) return { row, why: "not a story we can credit (no username or id)" };
  if (s.media_type && s.media_type !== "IMAGE") return { row, why: `a ${String(s.media_type).toLowerCase()} story: no picture read` };
  if (!s.media_url) return { row, why: "no picture address in the answer" };
  if (s.timestamp && Date.parse(s.timestamp) + STORY_MS < now.getTime()) return { row, why: "expired: the story ended before it was read" };
  const item = { source_url: link, text: "", published_at: s.timestamp || new Date(now).toISOString(), handle, media_type: "IMAGE", image_url: s.media_url };
  return { row, item, why: null };
}

// deps (tests): http (the route), imageHttp (the pictures), makeOcr, geocoder, state.
export async function runConnected({ env = process.env, now = new Date(), dry = false, http = fetch, imageHttp = fetch, makeOcr, geocoder = null, state = null, log = info } = {}) {
  const baseUrl = env.INTAKE_URL, token = env.INTAKE_TOKEN;
  if (!baseUrl || !token) { debug("connected: off (set INTAKE_URL and INTAKE_TOKEN; docs/CONNECT.md)"); return { off: true, readings: [] }; }
  const { items, errors } = await pullStories({ baseUrl, token, http });
  for (const e of errors) log(`connected: @${e.username}: ${e.code}`);
  const ledger = loadLedger();
  const fresh = items.filter((s) => !seen(ledger, `connected:${s.story_id}`));
  if (!fresh.length) { log(`connected: ${items.length} stories, none new`); return { readings: [], written: [], stories: items.length, errors }; }
  state ||= loadState();
  const postOcr = createPostOcr({ http: imageHttp, now: () => now, ...(makeOcr ? { makeOcr } : {}), limits: { idleMs: 50 } });
  const readings = [];
  try {
    for (const s of fresh) {
      const r = storyReading(s, { now });
      if (r.why) { readings.push({ row: r.row, via: "connected", result: { candidates: [], read: null, why: r.why } }); continue; }
      const { source, known, on } = resolveAccount(r.row.handle, state);
      const result = await readItem(r.item, source, { postOcr, now, known, via: "connected" });
      readings.push({ row: { ...r.row, on }, via: "connected", handle: r.row.handle, known, source, item: r.item, result });
    }
  } finally { await postOcr.close(); }
  const out = await settle(readings, { now, geocoder: geocoder || createGeocoder({}), dry, state, log });
  log(`connected: ${items.length} stories, ${readings.length} new, ${out.written.length} events written (${out.written.filter((e) => e.validated_by).length} validated)${errors.length ? `, ${errors.length} account errors` : ""}${dry ? " (dry: nothing written)" : ""}`);
  return { ...out, stories: items.length, errors };
}

async function main() {
  const argv = process.argv.slice(2);
  setVerbose(argv.includes("--verbose"));
  const dry = argv.includes("--dry");
  const root = process.cwd();
  if (!dry && process.env.MATCHA_DAILY_CHILD !== "1" && readLock(root, "daily")) { info("connected: the daily run is in progress; next hour"); return; }
  if (!dry && readLock(root, "mentions")) { info("connected: the mentions reader is running; next hour"); return; }
  const release = dry ? () => {} : acquire(root, "mentions"); // the same ledger and events file as the mentions reader: one at a time
  try { await runConnected({ dry }); } finally { release(); }
}

// process.exit() straight after a fetch aborts Node on Windows (UV_HANDLE_CLOSING, exit 3221226505), which failed every hourly run.
// Set the code and let the loop drain; the unref'd timer only fires when something is still holding the process open.
const finish = (code) => { process.exitCode = code; setTimeout(() => process.exit(code), 5000).unref(); };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(() => finish(0), (e) => { warn("connected:", e.message); finish(1); });
