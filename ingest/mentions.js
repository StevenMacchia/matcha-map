// npm run mentions: read the Instagram mentions of @matchamap.app that the webhook stored (docs/STORY-MENTIONS.md) and write their events.
// A step of the hourly run after the watch (ingest/hourly.js) and of the daily run (ingest/daily.js), like every child with no model:
// MATCHA_NO_MODEL=1 and no model keys, whatever .env holds.
//
// Webhook path (default). Off until INTAKE_URL and INTAKE_TOKEN are set. GET /api/mentions gives the stored deliveries; for each mention:
//   story    one Graph call with the Page token (GET /{message-id}?fields=from,story: the poster's username and the story's link), then the
//            story's picture is read in memory from the address the webhook carried (it works until the story ends: 24 hours) by the same OCR
//            reader the watch uses (ingest/lib/ocr.js createPostOcr), and the item goes through the same extractor, validator and writer
//            (ingest/lib/pipeline.js processItems and finalize): via "mention", validated_by "ocr" when the picture prints the date and a
//            place, else written unconfirmed with the validator's reason (validate.js HOLD). A picture is never kept, and the event carries no
//            image_url (the address dies with the story).
//   caption  one Graph call (mentioned_media: the post's username); the post itself is read by the watch, which gets its permalink and
//            pictures from Business Discovery, so the account goes on the watch list for its first read and the mention is recorded as handed
//            to the watch. mentioned_media cannot return a story (Meta: "Mentions on Stories are not supported").
//   comment  recorded only: a comment that names us is not an announcement.
// A mention whose story ended before it could be read is recorded as expired. A story whose account cannot be told yet (no Page token, a
// Graph error) stays waiting in the queue and is tried next hour, until the story ends. Every mention gets one row in data/mentions.json
// with what came of it; nothing is dropped without a line there and in the log.
// A new account goes on the watch list (found_via "mention") and on the roster (how_found "mention").
//
// Screenshot path, until the app is Live (webhooks fire only for people with a role on the app):
//   node ingest/mentions.js --from-file <png> --handle <handle> --posted <iso> [--url <story link>] [--caption <text>] [--dry]
// The picture is read from the file by the identical OCR, extract, validate and write path, as a hand-proved mention: validated_by "manual"
// with the flyer's date row as the quote (validated_from the story link, else the account's stories page), when the picture prints a date
// and a place; else unconfirmed with the reason.
// Flags: --dry (read and report, write nothing, mark nothing read) | --verbose
import "./lib/env.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPostOcr } from "./lib/ocr.js";
import { processItems, finalize } from "./lib/pipeline.js";
import { createGeocoder } from "./lib/geocode.js";
import { holdForReview } from "./lib/write.js";
import { HOLD } from "./lib/validate.js";
import { hasMatcha } from "./adapters/mato.js";
import { graph, creds, createRate, BASE, Stop, OWN_HANDLE } from "./adapters/instagram-graph.js";
import * as wlib from "./lib/watchlist.js";
import * as R from "./lib/roster.js";
import { loadRoster, saveRoster } from "./roster.js";
import { readLock, acquire } from "./lib/runlock.js";
import { setVerbose, info, warn } from "./lib/log.js";

const MODEL_KEYS = ["CLAUDE_API_KEY", "ANTHROPIC_API_KEY"];
export function noModel(env = process.env) { for (const k of MODEL_KEYS) delete env[k]; env.MATCHA_NO_MODEL = "1"; return env; }
noModel();

export const LEDGER = "data/mentions.json";
export const LEDGER_MAX = 1000;
export const STORY_MS = 24 * 3600e3; // a story is up for 24 hours (or until its owner deletes it)
export const RUN_CALLS = 20; // Graph calls one run may spend on mentions (the watch's hourly budget is shared, .cache/ig-rate.json)
export const STORY_FIELDS = "from,story";
export const MEDIA_FIELDS = "caption,media_type,media_url,timestamp,username";
export const UNKNOWN_HOLD = "mention by an account not on the roster or watch list, with no matcha word on the picture or caption";
export const NO_STATE = "the picture prints no place we can put on the map (no state)";

const ymd = (iso) => String(iso || "").slice(0, 10);
const idOf = (m) => (m.kind === "story" ? `story:${m.mid || m.media_url || ""}` : `${m.kind}:${m.media_id}${m.comment_id ? `/${m.comment_id}` : ""}`);
const storiesPage = (h) => `https://www.instagram.com/stories/${encodeURIComponent(h)}/`;

// ---- the queue (functions/api/mentions.js) ----------------------------------------------------------------------------------------------------
export async function pullPending({ baseUrl, token, http = fetch }) {
  const r = await http(`${String(baseUrl).replace(/\/+$/, "")}/api/mentions?limit=40`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`/api/mentions ${r.status}`);
  const j = await r.json();
  return Array.isArray(j.mentions) ? j.mentions : [];
}
export async function markRead({ baseUrl, token, http = fetch, id, result }) {
  const r = await http(`${String(baseUrl).replace(/\/+$/, "")}/api/mentions`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id, result }) });
  return r.ok;
}

// ---- Graph ------------------------------------------------------------------------------------------------------------------------------------
// The Page token the messaging calls need: INSTAGRAM_PAGE_TOKEN, else the token of the Page whose Instagram account is ours, asked once of
// /me/accounts with INSTAGRAM_TOKEN (pages_show_list). null when neither works.
export async function pageToken(c, { env = process.env, rate, http = fetch } = {}) {
  if (env.INSTAGRAM_PAGE_TOKEN) return env.INSTAGRAM_PAGE_TOKEN;
  if (!c) return null;
  const j = await graph(`${BASE}/me/accounts?fields=${encodeURIComponent("access_token,instagram_business_account{id}")}&limit=50&access_token=${c.token}`, rate, http);
  const page = (j.data || []).find((p) => String(p.instagram_business_account?.id || "") === String(c.id));
  return page?.access_token || null;
}
// A story mention's message -> {handle, link}. Meta's story-mention page documents story {mention {link, id}}; from {username, id} is the
// Conversations API's message field (its page was not readable on 2026-12-05, so it is not confirmed). The handle is from.username, else the
// username in the story link Meta returns (instagram.com/stories/<username>/<id>); null when neither is there (the mention then waits).
export const handleFromStoryLink = (link) => /instagram\.com\/stories\/([A-Za-z0-9._]{1,30})(?:\/|$)/.exec(String(link || ""))?.[1]?.toLowerCase() || null;
export async function storyFacts(mid, token, { rate, http = fetch }) {
  const j = await graph(`${BASE}/${encodeURIComponent(mid)}?fields=${encodeURIComponent(STORY_FIELDS)}&access_token=${token}`, rate, http);
  const link = typeof j.story?.mention?.link === "string" ? j.story.mention.link : null;
  return { handle: j.from?.username ? String(j.from.username).toLowerCase() : handleFromStoryLink(link), link };
}
// A caption mention's post -> its fields (mentioned_media on our business account).
export async function mentionedMedia(mediaId, c, { rate, http = fetch }) {
  const j = await graph(`${BASE}/${c.id}?fields=${encodeURIComponent(`mentioned_media.media_id(${mediaId}){${MEDIA_FIELDS}}`)}&access_token=${c.token}`, rate, http);
  return j.mentioned_media || null;
}

// ---- the account ------------------------------------------------------------------------------------------------------------------------------
// handle -> {source, known, on} against data/sources.json, the watch list and the roster. A source record wins (its brand, home city and
// kind); a watch-list account gives its pseudo source; an account on neither gets a pseudo source of its own and is marked new.
export function resolveAccount(handle, { sources = [], wl = { accounts: [] }, roster = { accounts: [] } } = {}) {
  const h = String(handle || "").replace(/^@/, "").toLowerCase();
  const src = sources.find((s) => String(s.instagram || "").toLowerCase() === h);
  const acc = wl.accounts.find((a) => a.platform === "instagram" && a.handle.toLowerCase() === h);
  const row = roster.accounts.find((r) => r.handle === h);
  const on = [src && "sources", acc && "watch list", row && "roster"].filter(Boolean);
  let source = src || (acc ? wlib.pseudoSource(acc) : wlib.pseudoSource({ handle: h, platform: "instagram" }));
  if (!src && row) source = { ...source, brand: source.brand === h && row.name ? row.name : source.brand, home_city: source.home_city || row.city || "", home_state: source.home_state || row.state || "" };
  return { source: { ...source, kind: source.kind || "popup", category: source.category || "matcha" }, known: on.length > 0, on };
}

// ---- one picture through the watch's path -----------------------------------------------------------------------------------------------------
// item: a RawItem ({source_url, text, published_at, handle, media_type, image_url}); ctx: {postOcr, now, manual, known}.
// -> {candidates, read: what the picture gave, why: the reason when nothing is written}
export async function readItem(item, source, { postOcr, now = new Date(), manual = false, known = true } = {}) {
  const raw = { ...item, via: "mention", posts: { instagram: item.source_url } };
  await postOcr.apply([raw], source, { from: `mention:${raw.handle}` });
  const stage = raw.ocr_stage || null;
  if (!stage) return { candidates: [], read: null, why: "the picture could not be read (not an image, gone, or the reader is not installed)" };
  if (!stage.date && !findAnyDate(raw)) return { candidates: [], read: stage, why: "no date printed on the picture" };
  const { candidates } = await processItems([raw], source, { now, handle: raw.handle });
  if (!candidates.length) return { candidates: [], read: stage, why: "the date read is not one the rules can place (past, or not a day)" };
  const matcha = known || hasMatcha(raw.handle, source.brand, raw.text, raw.ocr_text);
  const out = candidates.map((c0) => {
    // image and image_url stay empty: the story's picture address dies with the story, and a Meta picture is never copied to the site
    // (finalize's image download would otherwise fetch it into site/img).
    const c = { ...c0, via: "mention", image_url: null, image: null, source_url: raw.source_url, evidence: [...new Set([...(c0.evidence || []), raw.source_url])] };
    c.read_from = { ...(c.read_from || {}), owner: manual ? "a screenshot of the account's own story, read by hand" : "the account's own story (it tagged @matchamap.app)" };
    if (!matcha) return unvalidate(c, UNKNOWN_HOLD);
    // A screenshot is a hand proof: the same checks as the story itself (a printed date and place), filed as manual with the flyer's row.
    if (manual && c.validated_by === "ocr") return { ...c, validated_by: "manual" };
    return c;
  });
  return { candidates: out, read: stage, why: null };
}
const findAnyDate = (raw) => raw.validation === "ocr" || /\d/.test(String(raw.text || ""));
function unvalidate(c, reason) {
  const o = { ...c, hold: reason };
  delete o.validated_by; delete o.validated_from; delete o.validated_quote;
  return o;
}

// ---- writing ---------------------------------------------------------------------------------------------------------------------------------
// The candidates of a run -> data/events.json through finalize (geocode, merge, the publish gate, review folder), except a dated reading
// with no state, which the writer cannot place (keepEvent needs a state for a US row): it goes to the review folder with its reason.
export async function writeCandidates(candidates, { now = new Date(), geocoder, dry = false } = {}) {
  const placeable = candidates.filter((c) => c.state || (c.country && c.country !== "US"));
  const noState = candidates.filter((c) => !placeable.includes(c));
  if (noState.length && !dry) holdForReview(noState.map((c) => ({ event: { ...c, id: c.id || `${c.handle}-${ymd(c.start)}` }, reason: c.hold ? `${c.hold}; ${NO_STATE}` : NO_STATE })), { now });
  if (!placeable.length) return { written: [], noState, merged: null };
  const { merged, final } = await finalize(placeable, { now, geocoder, fetcher: null, liveSourceIds: [], dry });
  const byId = new Map(merged.events.map((e) => [e.id, e]));
  return { written: final.map((c) => byId.get(c.id) || { ...c, gone: true }), noState, merged };
}

// The outcome line of a mention from what was written.
export function outcomeOf(r) {
  if (r.why) return { outcome: "not written", reason: r.why };
  const ev = r.events || [];
  if (!ev.length) return { outcome: "not written", reason: "no event came out of the reading" };
  if (ev.every((e) => e.gone)) return { outcome: "not written", reason: "the writer's rules left it out (see the run log)" };
  if (ev.some((e) => e.validated_by)) return { outcome: "written", reason: `validated by ${ev.find((e) => e.validated_by).validated_by}` };
  if (ev.some((e) => e.review)) return { outcome: "held for review", reason: ev.find((e) => e.review).reason };
  return { outcome: "written unconfirmed", reason: ev.find((e) => e.hold)?.hold || HOLD.noValidator };
}

// ---- the ledger, the watch list and the roster -------------------------------------------------------------------------------------------------
export function loadLedger(file = LEDGER) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { note: "Every Instagram mention of @matchamap.app the reader saw (story, caption or comment) and what came of it. Written by ingest/mentions.js (docs/STORY-MENTIONS.md). No picture, no picture address and no message text is kept.", updated: null, mentions: [] }; } }
export function saveLedger(l, { file = LEDGER, now = new Date() } = {}) {
  l.updated = new Date(now).toISOString();
  l.mentions = l.mentions.slice(-LEDGER_MAX);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(l, null, 1) + "\n");
}
export function addToLedger(l, row) {
  const i = l.mentions.findIndex((m) => m.id === row.id);
  if (i >= 0) l.mentions[i] = { ...l.mentions[i], ...row }; else l.mentions.push(row);
}
export const seen = (l, id) => l.mentions.some((m) => m.id === id && m.outcome !== "waiting");

// A new account: on the watch list as a candidate (its first Graph read is due at once) and on the roster as how_found "mention".
export function addAccount(handle, { wl, roster, link, brand = null, city = null, state = null, now = new Date() }) {
  const added = { watch: false, roster: false };
  if (!handle || OWN_HANDLE.test(handle)) return added;
  const note = "tagged @matchamap.app on Instagram";
  if (wlib.addCandidate(wl, { handle, found_via: "mention", found_from: link || "instagram mention", notes: note, ...(city && state ? { city, state, place_from: "event" } : {}) }, now)) added.watch = true;
  const key = R.keyOf(handle);
  if (!roster.accounts.some((r) => r.handle === key)) {
    const row = R.newRow({ handle: key, name: brand || key, platform: "instagram", how_found: "mention", found_from: link || "instagram mention", city, state, notes: note, status: "candidate" }, now);
    const at = roster.accounts.findIndex((r) => r.handle > key);
    roster.accounts.splice(at < 0 ? roster.accounts.length : at, 0, row);
    added.roster = true;
  }
  return added;
}

// ---- runs -------------------------------------------------------------------------------------------------------------------------------------
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
export function loadState() { return { sources: readJson("data/sources.json", []), wl: wlib.load(), roster: loadRoster() }; }

// The shared tail of both paths: write, then the ledger, watch list and roster rows. readings: [{row, item, source, known, result}].
async function settle(readings, { now, geocoder, dry, state, log }) {
  const all = readings.flatMap((x) => x.result.candidates.map((c) => ({ ...c, _mention: x.row.id })));
  const w = all.length ? await writeCandidates(all, { now, geocoder, dry }) : { written: [], noState: [] };
  const ledger = loadLedger();
  for (const x of readings) {
    const evs = [
      ...w.written.filter((e) => e._mention === x.row.id || all.some((c) => c._mention === x.row.id && c.id === e.id)),
      ...w.noState.filter((c) => c._mention === x.row.id).map((c) => ({ ...c, review: true, reason: c.hold ? `${c.hold}; ${NO_STATE}` : NO_STATE })),
    ];
    const o = outcomeOf({ why: x.result.why, events: evs });
    const ev = evs.find((e) => !e.gone && !e.review);
    Object.assign(x.row, o, { events: evs.filter((e) => !e.gone && !e.review).map((e) => e.id), read: x.result.read ? Object.keys(x.result.read).filter((k) => x.result.read[k] === true) : [] });
    if (x.handle && !x.known) Object.assign(x.row, { added: addAccount(x.handle, { wl: state.wl, roster: state.roster, link: x.item?.source_url, brand: x.source?.brand !== x.handle ? x.source?.brand : null, city: ev?.city || null, state: ev?.state || null, now }) });
    addToLedger(ledger, x.row);
    log(`${x.row.id.slice(0, 60)} @${x.handle || "?"}: ${o.outcome} (${o.reason})${x.row.events.length ? ` -> ${x.row.events.join(", ")}` : ""}`);
  }
  if (!dry) {
    saveLedger(ledger, { now });
    if (readings.some((x) => x.row.added?.watch)) wlib.save(state.wl, { now });
    if (readings.some((x) => x.row.added?.roster)) saveRoster(state.roster, { now });
  }
  return { readings, written: w.written.filter((e) => !e.gone) };
}

// The webhook path. deps (tests): http (the queue and Graph), imageHttp (story pictures), makeOcr, geocoder, state.
export async function runWebhook({ env = process.env, now = new Date(), dry = false, http = fetch, imageHttp = fetch, makeOcr, geocoder = null, rate = null, state = null, log = info } = {}) {
  const baseUrl = env.INTAKE_URL, token = env.INTAKE_TOKEN;
  if (!baseUrl || !token) { log("mentions: off (set INTAKE_URL and INTAKE_TOKEN; docs/STORY-MENTIONS.md)"); return { off: true, readings: [] }; }
  const records = await pullPending({ baseUrl, token, http });
  if (!records.length) { log("mentions: none waiting"); return { readings: [], records: 0 }; }
  state ||= loadState();
  const c = creds(env);
  const rate0 = rate || createRate();
  let spent = 0;
  const budget = { take: (o) => (spent < RUN_CALLS && rate0.take(o) ? (spent++, true) : false), now: rate0.now, ready: rate0.ready, stop: rate0.stop, stopWhy: rate0.stopWhy, cooldownUntil: rate0.cooldownUntil, cooldownWhy: rate0.cooldownWhy, usageHold: rate0.usageHold, noteUsage: rate0.noteUsage, noteBuc: rate0.noteBuc, noteAnswer: rate0.noteAnswer, seq: rate0.seq };
  const postOcr = createPostOcr({ http: imageHttp, now: () => now, ...(makeOcr ? { makeOcr } : {}), limits: { idleMs: 50 } });
  const ledger = loadLedger();
  let ptoken; // undefined: not asked yet
  const readings = [], done = new Map(); // record id -> every mention settled (true) or one still waiting (false)
  try {
    for (const rec of records) {
      let settled = true;
      for (const m of rec.mentions || []) {
        const id = idOf(m);
        const row = { id, kind: m.kind, received: rec.received, posted: m.timestamp, via: "webhook" };
        if (seen(ledger, id)) continue; // a retried delivery of a mention already read
        if (m.kind === "comment") { readings.push({ row, result: { candidates: [], why: "a comment that names @matchamap.app, not an announcement" } }); continue; }
        if (m.kind === "story" && Date.parse(m.timestamp) + STORY_MS < now.getTime()) { readings.push({ row, result: { candidates: [], why: "expired: the story ended before it was read" } }); continue; }
        if (!c) { settled = false; addToLedger(ledger, { ...row, outcome: "waiting", reason: "Graph is off (INSTAGRAM_TOKEN and INSTAGRAM_BUSINESS_ID)" }); continue; }
        try {
          if (m.kind === "caption") {
            const md = await mentionedMedia(m.media_id, c, { rate: budget, http });
            const handle = md?.username ? String(md.username).toLowerCase() : null;
            const { known, source } = handle ? resolveAccount(handle, state) : { known: false, source: null };
            readings.push({ row: { ...row, handle }, handle, known, source, result: { candidates: [], why: handle ? "a post caption mention: the watch reads the post itself (Business Discovery gives its link and pictures)" : "the post's account could not be read" } });
            continue;
          }
          if (ptoken === undefined) ptoken = await pageToken(c, { env, rate: budget, http }).catch((e) => { warn(`mentions: no Page token (${e.message})`); return null; });
          if (!ptoken) { settled = false; addToLedger(ledger, { ...row, outcome: "waiting", reason: "no Page token for the story lookup (INSTAGRAM_PAGE_TOKEN, or pages_show_list on INSTAGRAM_TOKEN)" }); continue; }
          const f = await storyFacts(m.mid, ptoken, { rate: budget, http });
          if (!f.handle) { settled = false; addToLedger(ledger, { ...row, outcome: "waiting", reason: "the story's account was not in the answer" }); continue; }
          const { source, known, on } = resolveAccount(f.handle, state);
          const link = f.link || storiesPage(f.handle);
          const item = { source_url: link, text: "", published_at: m.timestamp, handle: f.handle, media_type: "IMAGE", image_url: m.media_url };
          const result = await readItem(item, source, { postOcr, now, known });
          readings.push({ row: { ...row, handle: f.handle, link, link_from: f.link ? "story.mention.link" : "the account's stories page", on }, handle: f.handle, known, source, item, result });
        } catch (e) {
          if (e instanceof Stop) { settled = false; addToLedger(ledger, { ...row, outcome: "waiting", reason: e.message.slice(0, 160) }); break; }
          settled = false;
          addToLedger(ledger, { ...row, outcome: "waiting", reason: `Graph: ${String(e.message).slice(0, 140)}` });
        }
      }
      done.set(rec.id, settled);
    }
  } finally { await postOcr.close(); }
  if (!dry) saveLedger(ledger, { now }); // the waiting rows; settle() reloads it
  const out = await settle(readings, { now, geocoder: geocoder || createGeocoder({}), dry, state, log });
  if (!dry) for (const rec of records) if (done.get(rec.id)) await markRead({ baseUrl, token, http, id: rec.id, result: readings.filter((x) => (rec.mentions || []).some((m) => idOf(m) === x.row.id)).map((x) => ({ id: x.row.id, outcome: x.row.outcome, reason: x.row.reason, events: x.row.events })) });
  log(`mentions: ${records.length} deliveries, ${readings.length} mentions read, ${out.written.length} events written (${out.written.filter((e) => e.validated_by).length} validated), ${spent} Graph calls${[...done.values()].some((v) => !v) ? "; some wait for the next run" : ""}`);
  return { ...out, records: records.length, spent };
}

// The screenshot path: one picture from a file, the identical read and write, as a hand proof.
export async function runFromFile({ file, handle, posted, url = null, caption = "", now = new Date(), dry = false, makeOcr, geocoder = null, state = null, log = info } = {}) {
  if (!file || !handle || !posted) throw new Error("usage: node ingest/mentions.js --from-file <png> --handle <handle> --posted <iso> [--url <story link>] [--caption <text>] [--dry]");
  if (Number.isNaN(Date.parse(posted))) throw new Error("--posted needs an ISO time, such as 2026-12-05T10:30:00-05:00");
  const bytes = fs.readFileSync(file);
  const h = String(handle).replace(/^@/, "").toLowerCase();
  state ||= loadState();
  const { source, known, on } = resolveAccount(h, state);
  const link = url || storiesPage(h);
  // The file stands in for the story's picture address: the same reader, given the same bytes it would have fetched.
  const fileHttp = async () => ({ ok: true, status: 200, headers: new Map(), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });
  const postOcr = createPostOcr({ http: fileHttp, now: () => now, ...(makeOcr ? { makeOcr } : {}), limits: { idleMs: 50 } });
  const item = { source_url: link, text: String(caption || ""), published_at: new Date(posted).toISOString(), handle: h, media_type: "IMAGE", image_url: `https://matchamap.invalid/screenshot/${encodeURIComponent(path.basename(file))}` };
  let result;
  try { result = await readItem(item, source, { postOcr, now, manual: true, known }); } finally { await postOcr.close(); }
  const row = { id: `screenshot:${h}:${path.basename(file)}:${ymd(item.published_at)}`, kind: "story", received: new Date(now).toISOString(), posted: item.published_at, via: "screenshot", handle: h, link, link_from: url ? "given" : "the account's stories page", on };
  return settle([{ row, handle: h, known, source, item, result }], { now, geocoder: geocoder || createGeocoder({}), dry, state, log });
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (f) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : null);
  setVerbose(argv.includes("--verbose"));
  const dry = argv.includes("--dry");
  const root = process.cwd();
  if (!dry && process.env.MATCHA_DAILY_CHILD !== "1" && readLock(root, "daily")) { info("mentions: the daily run is in progress; it reads the mentions itself"); return; }
  const release = dry ? () => {} : acquire(root, "mentions");
  try {
    if (argv.includes("--from-file")) await runFromFile({ file: arg("--from-file"), handle: arg("--handle"), posted: arg("--posted"), url: arg("--url"), caption: arg("--caption") || "", dry });
    else await runWebhook({ dry });
  } finally { release(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(() => process.exit(0), (e) => { console.error("mentions:", e.message); process.exit(1); });
