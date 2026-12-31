// npm run mentions: read the Instagram mentions of @matcha.map.app that the webhook stored (docs/STORY-MENTIONS.md) and write their events.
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
import crypto from "node:crypto";
import { createPostOcr, getImage } from "./lib/ocr.js";
import { processItems, finalize } from "./lib/pipeline.js";
import { createGeocoder } from "./lib/geocode.js";
import { holdForReview, readEvents } from "./lib/write.js";
import { splitStory, createHeaderReader, matchAccount } from "./lib/screenshot.js";
import { mentionId } from "../functions/_lib/mentions.js";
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
export const NO_OWNER = "no account to credit: the picture shows no story header and the sender is not a known account";
// The doors into this one reader (docs/STORY-MENTIONS.md): the event's via, the roster's how_found and the watch list's found_via for a new
// account, and the words read_from.owner carries.
export const DOORS = {
  mention: { how: "mention", owner: () => "the account's own story (it tagged @matcha.map.app)" },
  dm: { how: "dm", owner: () => "sent to @matcha.map.app by direct message" },
  intake: { how: "intake", owner: (name) => `sent through matchamap.app/add/${name ? ` (${name})` : ""}`.slice(0, 80) },
  tray: { how: "tray", owner: (name) => `tray screenshot ${name || ""}`.trim().slice(0, 80) },
  connected: { how: "connected", owner: () => "the account's own story (the account connected its Instagram to Matcha Map)" },
};
export const IMAGE_EXT = /\.(png|jpe?g|webp|heic|heif|gif|avif)$/i;
const profilePage = (h) => `https://www.instagram.com/${encodeURIComponent(h)}/`;
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");

const ymd = (iso) => String(iso || "").slice(0, 10);
const idOf = mentionId; // one definition with the receiver (functions/_lib/mentions.js): story, dm (message id and attachment), caption, comment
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
// A direct message's sender -> handle or null (the Conversations API's from field; see storyFacts on what is confirmed).
export async function senderOf(mid, token, { rate, http = fetch }) {
  const j = await graph(`${BASE}/${encodeURIComponent(mid)}?fields=from&access_token=${token}`, rate, http);
  return j.from?.username ? String(j.from.username).toLowerCase() : null;
}
export const DM_VIDEO = new Set(["video", "reel", "ig_reel"]);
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
export async function readItem(item, source, { postOcr, now = new Date(), manual = false, known = true, via = "mention", owner = null } = {}) {
  const raw = { ...item, via, posts: { instagram: item.source_url } };
  await postOcr.apply([raw], source, { from: `${via}:${raw.handle}` });
  const stage = raw.ocr_stage || null;
  if (!stage) return { candidates: [], read: null, why: "the picture could not be read (not an image, gone, or the reader is not installed)" };
  if (!stage.date && !findAnyDate(raw)) return { candidates: [], read: stage, why: "no date printed on the picture" };
  const { candidates } = await processItems([raw], source, { now, handle: raw.handle });
  if (!candidates.length) return { candidates: [], read: stage, why: "the date read is not one the rules can place (past, or not a day)" };
  const matcha = known || hasMatcha(raw.handle, source.brand, raw.text, raw.ocr_text);
  const out = candidates.map((c0) => {
    // image and image_url stay empty: the story's picture address dies with the story, and a Meta picture is never copied to the site
    // (finalize's image download would otherwise fetch it into site/img).
    const c = { ...c0, via, image_url: null, image: null, source_url: raw.source_url, evidence: [...new Set([...(c0.evidence || []), raw.source_url].filter(Boolean))] };
    c.read_from = { ...(c.read_from || {}), owner: owner || (manual ? "a screenshot of the account's own story, read by hand" : DOORS[via]?.owner() || via) };
    if (!matcha) return unvalidate(c, UNKNOWN_HOLD);
    // A screenshot is a hand proof: the same checks as the story itself (a printed date and place), filed as manual with the flyer's row.
    if (manual && c.validated_by === "ocr") return { ...c, validated_by: "manual" };
    return c;
  });
  return { candidates: out, read: stage, why: null };
}
const findAnyDate = (raw) => raw.validation === "ocr" || /\d/.test(String(raw.text || ""));

// ---- a picture from a person: the tray, a direct message, the site's flyer form --------------------------------------------------------------
// One reader per run: the flyer OCR (createPostOcr) is handed each picture's bytes under a made-up address (pics), and story headers get
// their own OCR worker. close() ends both.
export function createReader({ imageHttp = fetch, makeOcr, headerReader = null, now = new Date() } = {}) {
  const pics = new Map();
  const http = async (url, opts) => {
    const b = pics.get(url);
    if (!b) return imageHttp(url, opts);
    return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  };
  const postOcr = createPostOcr({ http, now: () => now, ...(makeOcr ? { makeOcr } : {}), limits: { idleMs: 50 } });
  const header = headerReader || createHeaderReader();
  return { pics, postOcr, header, async close() { await postOcr.close(); await header.close(); } };
}

// bytes (one picture, in memory) -> { header, account: {handle, by, on}, posted, item, source, known, noOwner, result }.
//   A phone-shaped picture is read as a story screenshot: the header's handle (matched against sources, watch list and roster: exact, loose,
//   name) is the account, its age dates the story (takenAt minus the age; relative days on the flyer are read against that), and only the
//   story picture goes to the flyer reader. Anything else is read whole.
//   With no header, hint (the form's handle, a direct message's sender) is the account when hintTrusted, or when it is a known account.
//   With no account at all the reading is still made, and goes to the review folder with NO_OWNER: a pop-up is never credited to whoever
//   happened to send it.
// The event's source is url when given, else the account's stories page (a story header) or profile page; the file name goes in
// read_from.owner. The picture is never written anywhere.
export async function readPicture(bytes, { name = "", takenAt = Date.now(), via = "tray", hint = null, hintTrusted = false, url = null, caption = "", state, reader, now = new Date() } = {}) {
  let split;
  try { split = await splitStory(bytes); } catch { return { header: null, account: null, posted: null, result: { candidates: [], read: null, why: "not a picture the reader can open" } }; }
  const header = split.story ? await reader.header.read(split.header).catch(() => null) : null;
  const m = header ? matchAccount(header.handle, state) : null;
  let handle = m?.handle || header?.handle || null, by = m?.by || (header ? "story header, not on file" : null);
  const h0 = hint ? String(hint).replace(/^@/, "").toLowerCase() : null;
  if (!handle && h0 && (hintTrusted || resolveAccount(h0, state).known)) { handle = h0; by = via === "dm" ? "the sender" : "given with the picture"; }
  const noOwner = !handle;
  const { source, known, on } = resolveAccount(handle || "unknown", state);
  const posted = new Date(Number(new Date(takenAt)) - (header?.age_ms || 0)).toISOString();
  const link = url || (handle ? (header ? storiesPage(handle) : profilePage(handle)) : "");
  const key = `https://matchamap.invalid/${via}/${crypto.randomUUID()}`;
  reader.pics.set(key, split.story && header ? split.flyer : Buffer.from(bytes));
  const item = { source_url: link, text: String(caption || ""), published_at: posted, handle: handle || null, media_type: "IMAGE", image_url: key };
  let result;
  try { result = await readItem(item, noOwner ? { ...source, brand: "Unknown", instagram: null } : source, { postOcr: reader.postOcr, now, via, known, owner: DOORS[via].owner(name) }); } finally { reader.pics.delete(key); }
  if (noOwner) result = { ...result, candidates: result.candidates.map((c) => ({ ...c, _review: NO_OWNER })) };
  return { header, account: handle ? { handle, by, on } : null, posted, item, source, known, noOwner, result };
}
function unvalidate(c, reason) {
  const o = { ...c, hold: reason };
  delete o.validated_by; delete o.validated_from; delete o.validated_quote;
  return o;
}

// ---- writing ---------------------------------------------------------------------------------------------------------------------------------
// The candidates of a run -> data/events.json through finalize (geocode, merge, the publish gate, review folder), except a dated reading
// with no state, which the writer cannot place (keepEvent needs a state for a US row): it goes to the review folder with its reason.
// A candidate marked _review (no account to credit) goes to the review folder too, with that reason, and never to data/events.json.
export const reviewReason = (c) => c._review || (c.hold ? `${c.hold}; ${NO_STATE}` : NO_STATE);
export async function writeCandidates(candidates, { now = new Date(), geocoder, dry = false } = {}) {
  const placeable = candidates.filter((c) => !c._review && (c.state || (c.country && c.country !== "US")));
  const noState = candidates.filter((c) => !placeable.includes(c));
  if (noState.length && !dry) holdForReview(noState.map((c) => ({ event: { ...c, id: c.id || `${c.handle || "unknown"}-${ymd(c.start)}` }, reason: reviewReason(c) })), { now });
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
  const kept = ev.filter((e) => !e.gone && !e.review);
  // An event already on file (the same story screenshotted twice, or read before by another door): merged into it, like the apply path.
  const merged = kept.length && r.before && kept.every((e) => r.before.has(e.id)) ? `already on file, merged (${kept.map((e) => e.id).join(", ")}); ` : "";
  if (kept.some((e) => e.validated_by)) return { outcome: merged ? "merged" : "written", reason: `${merged}validated by ${kept.find((e) => e.validated_by).validated_by}` };
  if (ev.some((e) => e.review) && !kept.length) return { outcome: "held for review", reason: ev.find((e) => e.review).reason };
  return { outcome: merged ? "merged" : "written unconfirmed", reason: `${merged}${kept.find((e) => e.hold)?.hold || HOLD.noValidator}` };
}

// ---- the ledger, the watch list and the roster -------------------------------------------------------------------------------------------------
export function loadLedger(file = LEDGER) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { note: "Every Instagram mention of @matcha.map.app the reader saw (story, caption or comment) and what came of it. Written by ingest/mentions.js (docs/STORY-MENTIONS.md). No picture, no picture address and no message text is kept.", updated: null, mentions: [] }; } }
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

// A new account: on the watch list as a candidate (its first Graph read is due at once) and on the roster, how_found and found_via the door
// it came through (mention, dm, intake, tray).
const NOTES = { connected: "connected its Instagram at matchamap.app/connect/", mention: "tagged @matcha.map.app on Instagram", dm: "a flyer of theirs was sent to @matcha.map.app by direct message", intake: "a flyer of theirs was sent through matchamap.app/add/", tray: "found in a story screenshot (the tray)" };
export function addAccount(handle, { wl, roster, link, brand = null, city = null, state = null, now = new Date(), how = "mention" }) {
  const added = { watch: false, roster: false };
  if (!handle || OWN_HANDLE.test(handle)) return added;
  const note = NOTES[how] || NOTES.mention;
  if (wlib.addCandidate(wl, { handle, found_via: how, found_from: link || `instagram ${how}`, notes: note, ...(city && state ? { city, state, place_from: "event" } : {}) }, now)) added.watch = true;
  const key = R.keyOf(handle);
  if (!roster.accounts.some((r) => r.handle === key)) {
    const row = R.newRow({ handle: key, name: brand || key, platform: "instagram", how_found: how, found_from: link || `instagram ${how}`, city, state, notes: note, status: "candidate" }, now);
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
// The place an event prints, in one short phrase.
export const placeOf = (e) => (e ? [e.venue, e.address, [e.city, e.state].filter(Boolean).join(" ")].filter((s) => String(s || "").trim()).join(", ") : "");
// Exported for ingest/connected.js (door 5), which reads a connected account's own stories through the same tail.
export async function settle(readings, { now, geocoder, dry, state, log, quiet = false }) {
  const all = readings.flatMap((x) => x.result.candidates.map((c) => ({ ...c, _mention: x.row.id })));
  const before = all.length ? new Set(readEvents().map((e) => e.id)) : new Set();
  const w = all.length ? await writeCandidates(all, { now, geocoder, dry }) : { written: [], noState: [] };
  const ledger = loadLedger();
  for (const x of readings) {
    const evs = [
      ...w.written.filter((e) => e._mention === x.row.id || all.some((c) => c._mention === x.row.id && c.id === e.id)),
      ...w.noState.filter((c) => c._mention === x.row.id).map((c) => ({ ...c, review: true, reason: reviewReason(c) })),
    ];
    const o = outcomeOf({ why: x.result.why, events: evs, before });
    const ev = evs.find((e) => !e.gone && !e.review) || evs.find((e) => e.review) || null;
    Object.assign(x.row, o, { events: evs.filter((e) => !e.gone && !e.review).map((e) => e.id), date: ev ? ymd(ev.start) : null, place: placeOf(ev) || null, read: x.result.read ? Object.keys(x.result.read).filter((k) => x.result.read[k] === true) : [] });
    if (x.handle && !x.known && !x.noOwner) Object.assign(x.row, { added: addAccount(x.handle, { wl: state.wl, roster: state.roster, link: x.item?.source_url, brand: x.source?.brand !== x.handle ? x.source?.brand : null, city: ev?.city || null, state: ev?.state || null, now, how: DOORS[x.via || "mention"]?.how || "mention" }) });
    for (const id of x.row.events) before.add(id); // a later picture of the same story in this run merges into it
    addToLedger(ledger, x.row);
    if (!quiet) log(`${x.row.id.slice(0, 60)} @${x.handle || "?"}: ${o.outcome} (${o.reason})${x.row.events.length ? ` -> ${x.row.events.join(", ")}` : ""}`);
  }
  if (!dry) {
    saveLedger(ledger, { now });
    if (readings.some((x) => x.row.added?.watch)) wlib.save(state.wl, { now });
    if (readings.some((x) => x.row.added?.roster)) saveRoster(state.roster, { now });
  }
  return { readings, written: w.written.filter((e) => !e.gone) };
}

// The webhook path. deps (tests): http (the queue and Graph), imageHttp (story pictures), makeOcr, geocoder, state.
export async function runWebhook({ env = process.env, now = new Date(), dry = false, http = fetch, imageHttp = fetch, makeOcr, headerReader = null, geocoder = null, rate = null, state = null, log = info } = {}) {
  const baseUrl = env.INTAKE_URL, token = env.INTAKE_TOKEN;
  if (!baseUrl || !token) { log("mentions: off (set INTAKE_URL and INTAKE_TOKEN; docs/STORY-MENTIONS.md)"); return { off: true, readings: [] }; }
  const records = await pullPending({ baseUrl, token, http });
  if (!records.length) { log("mentions: none waiting"); return { readings: [], records: 0 }; }
  state ||= loadState();
  const c = creds(env);
  const rate0 = rate || createRate();
  let spent = 0;
  const budget = { take: (o) => (spent < RUN_CALLS && rate0.take(o) ? (spent++, true) : false), now: rate0.now, ready: rate0.ready, stop: rate0.stop, stopWhy: rate0.stopWhy, cooldownUntil: rate0.cooldownUntil, cooldownWhy: rate0.cooldownWhy, usageHold: rate0.usageHold, noteUsage: rate0.noteUsage, noteBuc: rate0.noteBuc, noteAnswer: rate0.noteAnswer, seq: rate0.seq };
  const reader = createReader({ imageHttp, makeOcr, headerReader, now });
  const postOcr = reader.postOcr;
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
        if (m.kind === "comment") { readings.push({ row, result: { candidates: [], why: "a comment that names @matcha.map.app, not an announcement" } }); continue; }
        if (m.kind === "story" && Date.parse(m.timestamp) + STORY_MS < now.getTime()) { readings.push({ row, result: { candidates: [], why: "expired: the story ended before it was read" } }); continue; }
        if (m.kind === "dm" && DM_VIDEO.has(m.attachment_type)) { readings.push({ row: { ...row, attachment: m.attachment_type }, result: { candidates: [], why: `a ${m.attachment_type.replace("ig_", "")}: no picture to read` } }); continue; }
        if (m.kind === "dm" && !m.media_url) { readings.push({ row: { ...row, attachment: m.attachment_type }, result: { candidates: [], why: "no picture address (a view-once picture, or none sent)" } }); continue; }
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
          if (m.kind === "dm") {
            // A picture, a shared post or a shared story sent to us. Meta gives only the media's address (no owner, no permalink): the account is
            // the story header's when the picture is a story screenshot, else the sender when the sender is a known account; otherwise review.
            const sender = await senderOf(m.mid, ptoken, { rate: budget, http });
            const g = await getImage(m.media_url, { robots: false, http: imageHttp, timeoutMs: 15000 });
            if (!g.ok) { readings.push({ row: { ...row, attachment: m.attachment_type, sender }, result: { candidates: [], why: `the picture could not be fetched (${g.why})` } }); continue; }
            const p = await readPicture(g.bytes, { name: m.attachment_type, takenAt: m.timestamp, via: "dm", hint: sender, hintTrusted: false, caption: m.title || "", state, reader, now });
            readings.push({ row: { ...row, attachment: m.attachment_type, sender, handle: p.account?.handle || null, account_by: p.account?.by || null, header: p.header?.row || null, link: p.item?.source_url || null, on: p.account?.on || [] }, via: "dm", handle: p.account?.handle || null, known: p.known, noOwner: p.noOwner, source: p.source, item: p.item, result: p.result });
            continue;
          }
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
  } finally { await reader.close(); }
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

// ---- the site's flyer form (functions/api/flyer.js) ------------------------------------------------------------------------------------------
// Every picture waiting at /api/flyers is read like a tray screenshot (a story screenshot finds its own account; otherwise the handle typed
// with it), as via "intake": unconfirmed until the picture prints a date and a place, or a moderator validates the event by id in
// data/overrides.json. A read picture is marked done, which deletes it from the store. Off without INTAKE_URL and INTAKE_TOKEN.
export async function runIntake({ env = process.env, now = new Date(), dry = false, http = fetch, makeOcr, headerReader = null, geocoder = null, state = null, log = info } = {}) {
  const baseUrl = String(env.INTAKE_URL || "").replace(/\/+$/, ""), token = env.INTAKE_TOKEN;
  if (!baseUrl || !token) return { off: true, readings: [] };
  const auth = { authorization: `Bearer ${token}` };
  const r = await http(`${baseUrl}/api/flyers?limit=40`, { headers: auth });
  if (!r.ok) throw new Error(`/api/flyers ${r.status}`);
  const flyers = (await r.json()).flyers || [];
  if (!flyers.length) { log("flyers: none waiting"); return { readings: [] }; }
  state ||= loadState();
  const ledger = loadLedger();
  const reader = createReader({ imageHttp: http, makeOcr, headerReader, now });
  const readings = [];
  try {
    for (const f of flyers) {
      const row = { id: `intake:${f.id}`, kind: "flyer", received: f.at || null, via: "intake", file: f.name || null, batch: f.batch || null };
      if (seen(ledger, row.id)) continue;
      const got = await http(`${baseUrl}/api/flyers?id=${encodeURIComponent(f.id)}`, { headers: auth });
      if (!got.ok) { addToLedger(ledger, { ...row, outcome: "waiting", reason: `the picture could not be fetched (${got.status})` }); continue; }
      const bytes = Buffer.from(await got.arrayBuffer());
      row.sha256 = sha256(bytes);
      const p = await readPicture(bytes, { name: f.name || f.id, takenAt: f.at || now, via: "intake", hint: f.handle, hintTrusted: true, url: f.url || null, state, reader, now });
      readings.push({ row: { ...row, handle: p.account?.handle || null, account_by: p.account?.by || null, header: p.header?.row || null, posted: p.posted, link: p.item?.source_url || null, on: p.account?.on || [] }, via: "intake", flyerId: f.id, handle: p.account?.handle || null, known: p.known, noOwner: p.noOwner, source: p.source, item: p.item, result: p.result });
    }
  } finally { await reader.close(); }
  if (!dry) saveLedger(ledger, { now });
  const out = await settle(readings, { now, geocoder: geocoder || createGeocoder({}), dry, state, log });
  if (!dry) for (const x of readings) await http(`${baseUrl}/api/flyers`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ id: x.flyerId, result: { outcome: x.row.outcome, reason: x.row.reason, events: x.row.events } }) });
  log(`flyers: ${readings.length} pictures read, ${out.written.length} events written (${out.written.filter((e) => e.validated_by).length} validated)`);
  return out;
}

// ---- the tray: a folder of story screenshots ------------------------------------------------------------------------------------------------
// node ingest/mentions.js --from-dir <folder>: every picture in the folder (not its done/ subfolder) is read as a story screenshot, as via
// "tray": the header's account, the story's day (the file's time less the story's age), the flyer. A picture already read (same bytes) is a
// duplicate; an event already on file is merged. Each file then moves to <folder>/done/ with <file>.json beside it (what was read and what
// came of it), and one line is printed per picture: file, handle, outcome, date, place, why. --dry reads and prints, and moves nothing.
export async function runFromDir({ dir, now = new Date(), dry = false, makeOcr, headerReader = null, geocoder = null, state = null, log = info } = {}) {
  if (!dir || !fs.existsSync(dir)) throw new Error("usage: node ingest/mentions.js --from-dir <folder> [--dry]");
  const files = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && IMAGE_EXT.test(d.name)).map((d) => d.name).sort();
  if (!files.length) { log(`tray: no pictures in ${dir}`); return { readings: [], lines: [] }; }
  state ||= loadState();
  const ledger = loadLedger();
  const reader = createReader({ makeOcr, headerReader, now });
  const readings = [], shas = new Map();
  try {
    for (const name of files) {
      const file = path.join(dir, name);
      const bytes = fs.readFileSync(file);
      const sha = sha256(bytes);
      const row = { id: `tray:${sha.slice(0, 20)}`, kind: "screenshot", via: "tray", file: name, sha256: sha, received: new Date(now).toISOString() };
      const dup = shas.get(sha) || ledger.mentions.find((m) => m.sha256 === sha && m.outcome !== "waiting")?.file;
      if (dup) { readings.push({ row: { ...row, id: `${row.id}:${name}` }, file, via: "tray", result: { candidates: [], why: `duplicate: the same picture as ${dup}, already read` } }); continue; }
      shas.set(sha, name);
      const p = await readPicture(bytes, { name, takenAt: fs.statSync(file).mtime, via: "tray", state, reader, now });
      readings.push({ row: { ...row, handle: p.account?.handle || null, account_by: p.account?.by || null, header: p.header?.row || null, age: p.header?.age || null, posted: p.posted, link: p.item?.source_url || null, on: p.account?.on || [] }, file, via: "tray", handle: p.account?.handle || null, known: p.known, noOwner: p.noOwner, source: p.source, item: p.item, result: p.result });
    }
  } finally { await reader.close(); }
  const out = await settle(readings, { now, geocoder: geocoder || createGeocoder({}), dry, state, log, quiet: true });
  const lines = readings.map((x) => [x.row.file, `@${x.handle || "?"}`, x.row.outcome, x.row.date || "-", x.row.place || "-", x.row.reason].join("  |  "));
  for (const l of lines) log(l);
  if (!dry) {
    const done = path.join(dir, "done");
    fs.mkdirSync(done, { recursive: true });
    for (const x of readings) {
      let to = path.join(done, x.row.file);
      for (let i = 2; fs.existsSync(to); i++) to = path.join(done, x.row.file.replace(/(\.[^.]+)$/, `-${i}$1`));
      fs.renameSync(x.file, to);
      fs.writeFileSync(`${to}.json`, JSON.stringify({ ...x.row, read_at: new Date(now).toISOString() }, null, 1) + "\n");
    }
  }
  log(`tray: ${readings.length} pictures, ${out.written.length} events written (${out.written.filter((e) => e.validated_by).length} validated), ${readings.filter((x) => x.row.outcome === "held for review").length} for review${dry ? " (dry: nothing written or moved)" : `; moved to ${path.join(dir, "done")}`}`);
  return { ...out, lines };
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
    else if (argv.includes("--from-dir")) await runFromDir({ dir: arg("--from-dir"), dry });
    else {
      await runWebhook({ dry });
      await runIntake({ dry }).catch((e) => warn(`flyers: ${e.message}`)); // a failed pull leaves the pictures waiting for the next run
      if (process.env.TRAY_DIR && fs.existsSync(process.env.TRAY_DIR)) await runFromDir({ dir: process.env.TRAY_DIR, dry }); // a watched tray folder, when one is set
    }
  } finally { release(); }
}

// process.exit() straight after a fetch aborts Node on Windows (UV_HANDLE_CLOSING, exit 3221226505), which failed every hourly run.
// Set the code and let the loop drain; the unref'd timer only fires when something is still holding the process open.
const finish = (code) => { process.exitCode = code; setTimeout(() => process.exit(code), 5000).unref(); };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(() => finish(0), (e) => { console.error("mentions:", e.message); finish(1); });
