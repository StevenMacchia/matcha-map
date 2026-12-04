// Instagram Graph API adapter. OFF until INSTAGRAM_TOKEN and INSTAGRAM_BUSINESS_ID exist.
// Official API only: no scraping, no cookies, no headless browser, no scraper proxies.
//
// Endpoints (confirmed against Meta's docs, 2026-11-22; Graph API version in VERSION below):
//  1. Business Discovery, one public professional account's media:
//       GET https://graph.facebook.com/{VERSION}/{INSTAGRAM_BUSINESS_ID}
//           ?fields=business_discovery.username({handle}){media.limit(25){caption,permalink,timestamp,media_type}}
//           &access_token={INSTAGRAM_TOKEN}
//     Docs: instagram-platform/instagram-graph-api/reference/ig-user/business_discovery
//     Permissions: instagram_basic, instagram_manage_insights, pages_read_engagement
//     (plus ads_management or ads_read if the Page role came through Business Manager).
//     Cursor paging (before/after). Age-gated accounts return nothing; personal accounts are not covered.
//     The docs page shows only count fields as examples and points to the IG Media reference for
//     caption, permalink, timestamp, media_type; those are the public media fields used here.
//  2. Hashtag search (id lookup):
//       GET /ig_hashtag_search?user_id={INSTAGRAM_BUSINESS_ID}&q={hashtag}
//     Feature: Instagram Public Content Access. Permission: instagram_basic
//     (plus pages_read_engagement or business_management for Business Manager roles).
//     Limit: 30 unique hashtags per rolling 7 days per account.
//  3. Hashtag media (read by ingest/lib/hashtags.js through hashtagId and hashtagEdge below):
//       GET /{hashtag-id}/recent_media | /{hashtag-id}/top_media
//           ?user_id={INSTAGRAM_BUSINESS_ID}&fields=caption,permalink,timestamp,media_type,media_url,thumbnail_url,children{...}&limit=50
//     recent_media: max 50 per page, only media from the last 24 hours. The `username` field
//     CANNOT be requested here, so owners are found by @mentions in the caption or later by hand.
//
// Rate limits: Business Discovery and Hashtag Search fall under Meta "Platform Rate Limits"
// (error codes 4 and 17), not the 4800-per-impression BUC limit. For app tokens the formula is
// 200 calls per hour x number of users, rolling. We keep our own conservative counter of
// 200 calls per hour in .cache/ig-rate.json and stop early. Error codes 4, 17 and 80002 also stop the run.
import fs from "node:fs";
import path from "node:path";
import { UA } from "../lib/fetch.js";
import { warnOnce, debug } from "../lib/log.js";
import { createPostOcr } from "../lib/ocr.js";

export const VERSION = "v21.0";
export const BASE = `https://graph.facebook.com/${VERSION}`;
export const HOURLY_LIMIT = 200;
export const HASHTAG_LIMIT = 30;
// One watch run spends at most this many calls (hashtags first, then accounts), less what the rolling hour already used:
// the last 20 of the hour's 200 are left for hand runs.
export const runAllowance = (usedThisHour = 0) => Math.max(0, HOURLY_LIMIT - 20 - usedThisHour);
const HOUR = 3600000, WEEK = 7 * 86400000;
// Meta's window is a rolling hour, but its count is not ours to the second: on 2026-11-29 at 18:25Z it refused (code 4) the first call after our own
// counter said the 17:25 run had left the hour. Every count here uses an hour plus a 2-minute guard.
export const WINDOW_MS = 62 * 60000;
// After Meta says stop (code 4, 17 or 80002, or an app-usage reading of APP_USAGE_STOP) no run calls Graph for at least COOLDOWN_MS, and never
// before the next hourly run (RUN_MINUTE past the hour) starts: Meta's window is a rolling hour, so 15 minutes put every run of 2026-11-29 from
// 19:25Z on back into another stop after a handful of calls (cooldown_until in .cache/ig-rate.json).
export const COOLDOWN_MS = 15 * 60000;
export const RUN_MINUTE = 25; // the scheduled task runs `npm run watch` at :25 (whole-hour time zones, so :25 local is :25 UTC)
// The start of the next hourly run strictly after t.
export function nextRunStart(t) {
  const d = new Date(t);
  d.setUTCMinutes(RUN_MINUTE, 0, 0);
  return d.getTime() > t ? d.getTime() : d.getTime() + HOUR;
}
// How long a stop at t holds: until a minute before the next hourly run starts, and at least COOLDOWN_MS.
export const stopMs = (t) => Math.max(COOLDOWN_MS, nextRunStart(t) - 60000 - t);
// Meta's own measure of the app's hourly use, the X-App-Usage header: three percentages of the limit, call_count, total_time and total_cputime,
// over Meta's rolling hour. It counts what our file cannot (calls from elsewhere, and the weight of each call: business_discovery with 25 media and
// their picture fields is heavy in total_time). On 2026-11-29 23:25Z it read 92% when our file held 124 calls (call_count would be about 62%), so
// the binding number is the time one. All three are kept; the pacer (ingest/lib/plan.js) plans on the highest.
export const USAGE_KEYS = ["call_count", "total_time", "total_cputime"];
export const USAGE_START_MAX = 70; // no Graph work starts at or above this
export const USAGE_PLAN_MAX = 75; // no new call once a reading this run reaches this
export const APP_USAGE_STOP = 85; // a reading at or above this: a usage stop (cooldown, then a hold until a probe reads under USAGE_CLEAR)
export const USAGE_CLEAR = 60;
export const COST_KEEP_MS = 24 * HOUR; // the cost a run plans on is the highest one measured in the last day
export const CLEAN_RUNS = 2; // after a stop the plan is halved until this many runs in a row end without one
export const USAGE_LOG_MAX = 600; // readings kept in ig-rate.json usage_log (two hours of runs is about 400)
// Meta's usage headers, by name: every answer logs which of them it carried (on 2026-11-30 the probe's carried X-Business-Use-Case-Usage only).
export const USAGE_HEADERS = ["x-app-usage", "x-business-use-case-usage", "x-ad-account-usage"];
const appHeader = (headers) => {
  try {
    const h = headers?.get?.("x-app-usage");
    if (!h) return null;
    const j = JSON.parse(h);
    if (!j || !USAGE_KEYS.some((k) => k in j)) return null;
    return Object.fromEntries(USAGE_KEYS.map((k) => [k, Math.max(0, +j[k] || 0)]));
  } catch { return null; }
};
// Rung 8 (2026-11-30): X-Business-Use-Case-Usage, Meta's business-use-case limit: a JSON object keyed by business id, each an array of
// {type, call_count, total_cputime, total_time, estimated_time_to_regain_access (minutes)}. The 02:25Z probe's answer carried this one and no
// X-App-Usage. Our id's rows (the id in the call's url); when the header has no key for it, every row, since the header only speaks of this
// token's businesses. -> {call_count, total_time, total_cputime (the highest of the rows), regain (ms, the highest), types, ours} or null.
export function bucUsage(headers, id = null) {
  try {
    const h = headers?.get?.("x-business-use-case-usage");
    if (!h) return null;
    const j = JSON.parse(h);
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    const keys = Object.keys(j), ours = id != null && keys.includes(String(id));
    const rows = (ours ? [String(id)] : keys).flatMap((k) => (Array.isArray(j[k]) ? j[k] : [])).filter((r) => r && typeof r === "object" && USAGE_KEYS.some((k) => k in r));
    if (!rows.length) return null;
    const nums = Object.fromEntries(USAGE_KEYS.map((k) => [k, Math.max(0, ...rows.map((r) => +r[k] || 0))]));
    return { ...nums, regain: Math.max(0, ...rows.map((r) => +r.estimated_time_to_regain_access || 0)) * 60000, types: [...new Set(rows.map((r) => r.type).filter(Boolean))], ours };
  } catch { return null; }
}
// Everything an answer's headers say: the reading (per number the highest of X-App-Usage and our X-Business-Use-Case-Usage rows), the regain
// time, and which usage headers were there.
export function usageDetail(headers, id = null) {
  const app = appHeader(headers), buc = bucUsage(headers, id);
  const names = USAGE_HEADERS.filter((k) => headers?.get?.(k));
  const u = app || buc ? Object.fromEntries(USAGE_KEYS.map((k) => [k, Math.max(app?.[k] || 0, buc?.[k] || 0)])) : null;
  return { u, app, regain: buc?.regain || 0, names, from: [app && "x-app-usage", buc && "x-business-use-case-usage"].filter(Boolean), buc };
}
export const appUsageAll = (headers, id = null) => usageDetail(headers, id).u;
// The business id a Graph url speaks for: the node right after the version (business discovery, the probe), or user_id (hashtag calls).
export const urlBusinessId = (url) => /\/v\d+\.\d+\/(\d+)(?:[/?]|$)/.exec(String(url))?.[1] || /[?&]user_id=(\d+)/.exec(String(url))?.[1] || null;
// What kind of call a url is, for the per-answer header tally.
export const callKind = (url) => (/[?&]fields=id(&|$)/.test(url) ? "probe" : /business_discovery/.test(url) ? "discovery" : /ig_hashtag_search/.test(url) ? "hashtag search" : /\/(recent|top)_media/.test(url) ? "hashtag media" : "other");
// The highest of the three, and which one it is.
export const usagePct = (u) => (u ? Math.max(...USAGE_KEYS.map((k) => +u[k] || 0)) : null);
export const usageTop = (u) => (u ? USAGE_KEYS.reduce((b, k) => ((+u[k] || 0) > (+u[b] || 0) ? k : b), USAGE_KEYS[0]) : null);
export const appUsage = (headers) => usagePct(appUsageAll(headers));
export const OFF_LINE = "Instagram Graph: off (set INSTAGRAM_TOKEN and INSTAGRAM_BUSINESS_ID; see docs/INSTAGRAM-SETUP.md)";

// The business id the account was re-linked to, found this run (old id -> current id); creds() returns it from then on.
const healed = new Map();
export const resetHealed = () => healed.clear();

export function creds(env = process.env) {
  const token = env.INSTAGRAM_TOKEN, id = env.INSTAGRAM_BUSINESS_ID || env.INSTAGRAM_USER_ID;
  return token && id ? { token, id: healed.get(id) || id } : null;
}

// ---- rate counter ---------------------------------------------------------------------------
export function createRate({ file = ".cache/ig-rate.json", now = () => Date.now() } = {}) {
  const read = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } };
  const withHalve = (o) => (!("halve" in o) && o.cooldown_kind ? { ...o, halve: { since: +o.app_usage?.at || now(), clean: 0 } } : o);
  const write = (o) => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); } catch { /* cache only */ } };
  return {
    // Calls inside the window (an hour plus the guard by default).
    used(ms = WINDOW_MS) { return (read().calls || []).filter((t) => now() - t < ms).length; },
    // The calls inside the window, oldest first (ingest/lib/plan.js paces a run on them).
    calls(ms = WINDOW_MS) { return (read().calls || []).filter((t) => now() - t < ms).sort((x, y) => x - y); },
    now,
    // While Meta's stop holds (cooldown_until), no call is taken. -> ms since epoch, or 0.
    cooldownUntil() { const u = +read().cooldown_until || 0; return u > now() ? u : 0; },
    // kind "code" (Meta refused) or "usage" (a reading of APP_USAGE_STOP): a usage stop also holds after cooldown_until until a probe reads under USAGE_CLEAR.
    cooldown(ms = COOLDOWN_MS, why = "", kind = "code") { const o = read(); write({ ...o, cooldown_until: now() + ms, cooldown_why: String(why).slice(0, 120), cooldown_kind: kind }); },
    // A stop also halves the plan of the runs after it until two runs in a row end without one (halve; ingest/lib/plan.js createPacer).
    // minMs: Meta's estimated_time_to_regain_access, when it said one; the hold is at least that.
    stop(why, kind = "code", minMs = 0) { const o = read(); write({ ...o, cooldown_until: now() + Math.max(stopMs(now()), minMs),  cooldown_why: String(why).slice(0, 120), cooldown_kind: kind, halve: { since: now(), clean: 0 } }); },
    // A stop written before rung 7 (cooldown_kind, no halve) counts as one: the first rung-7 run is halved too. Read only (the dry plan calls it);
    // clearHold() and noteCleanRun() write it.
    halve() { return withHalve(read()).halve || null; },
    // A real run writes a rung-6 stop's halving down before it reads (its time is the stop's reading, which the run's readings replace).
    fixHalve() { const o = read(), m = withHalve(o); if (m !== o) write(m); },
    // A run that read Graph and ended without a stop: the second in a row lifts the halving.
    noteCleanRun() { const { halve, ...o } = withHalve(read()); if (!halve) return null; const clean = (+halve.clean || 0) + 1; write({ ...o, halve: clean >= CLEAN_RUNS ? null : { ...halve, clean } }); return clean >= CLEAN_RUNS ? null : { ...halve, clean }; },
    cooldownWhy() { return read().cooldown_why || ""; },
    usageHold() { return read().cooldown_kind === "usage"; },
    clearHold() { const { cooldown_until, cooldown_why, cooldown_kind, ...o } = withHalve(read()); write(o); },
    // Meta's last X-App-Usage reading: the three percentages, the highest (pct) and which one it is (top), and when.
    // Every reading also goes to usage_log (two hours of them, USAGE_LOG_MAX at most): sent is when the call that carried it was taken, so a run
    // can be replayed answer by answer afterwards (rung 6 kept only the last reading, and the 01:25Z run of 2026-11-30 could not be).
    noteUsage(u, sent = null, seq = null) {
      if (u == null) return;
      if (typeof u === "number") u = { call_count: u, total_time: 0, total_cputime: 0 };
      const o = read(), t = now();
      const nums = Object.fromEntries(USAGE_KEYS.map((k) => [k, +u[k] || 0]));
      const log = [...(o.usage_log || []).filter((x) => t - x.at < 2 * HOUR), { at: t, ...(sent != null ? { sent } : {}), ...nums, ...(u.from ? { from: u.from } : {}) }].slice(-USAGE_LOG_MAX);
      write({ ...o, app_usage: { ...nums, pct: usagePct(u), top: usageTop(u), at: t, ...(sent != null ? { sent } : {}), ...(seq != null ? { seq } : {}) }, usage_log: log });
    },
    lastUsage() { const u = read().app_usage; return u && now() - u.at < WINDOW_MS ? u : null; },
    // Rung 9: the business-use-case reading is kept apart (buc_usage), since it measures another limit: on 2026-11-30 03:25Z the probe's read 1%
    // when x-app-usage stood at about 18%. app_usage holds x-app-usage readings only.
    noteBuc(b, sent = null) {
      if (!b) return;
      const o = read(), t = now();
      const nums = Object.fromEntries(USAGE_KEYS.map((k) => [k, +b[k] || 0]));
      const log = [...(o.usage_log || []).filter((x) => t - x.at < 2 * HOUR), { at: t, ...(sent != null ? { sent } : {}), ...nums, from: ["x-business-use-case-usage"] }].slice(-USAGE_LOG_MAX);
      write({ ...o, buc_usage: { ...nums, pct: usagePct(nums), top: usageTop(nums), at: t, ...(b.regain ? { regain: b.regain } : {}) }, usage_log: log });
    },
    lastBuc() { const b = read().buc_usage; return b && now() - b.at < WINDOW_MS ? b : null; },
    // The readings of the last ms (default two hours), oldest first: {at, sent, call_count, total_time, total_cputime}.
    // A running count of the calls taken (seq of a reading: the count when the call that carried it was taken).
    seq() { return +read().seq || 0; },
    usageLog(ms = 2 * HOUR) { return (read().usage_log || []).filter((x) => now() - x.at < ms); },
    // What the last probe's answer carried: {at, reading (true/false), headers: the names of Meta's usage headers on it}. Names only, no values.
    noteProbe(p) { const o = read(); write({ ...o, probe_last: { at: now(), ...p } }); },
    // The usage headers the last answer of each kind carried (probe, discovery, hashtag search, hashtag media, other): names only.
    noteAnswer(kind, names) { const o = read(); write({ ...o, answer_headers: { ...(o.answer_headers || {}), [kind]: { at: now(), headers: names } } }); },
    answerHeaders() { return read().answer_headers || {}; },
    lastProbe() { return read().probe_last || null; },
    // Points of the highest usage number one call adds: the high end of what the runs of the last COST_KEEP_MS measured (ingest/lib/plan.js
    // createPacer finish), not their mean. null until a run has measured one (a rung-6 file's single per_call stands until then).
    usageCost() { const c = read().usage_cost || {}; const s = (c.samples || []).filter((x) => now() - x.at < COST_KEEP_MS); return s.length ? Math.max(...s.map((x) => +x.per_call)) : +c.per_call || null; },
    costSamples() { return ((read().usage_cost || {}).samples || []).filter((x) => now() - x.at < COST_KEEP_MS); },
    addUsageCost(per_call, calls) {
      const o = read(), c = o.usage_cost || {};
      const samples = [...(c.samples || []).filter((x) => now() - x.at < COST_KEEP_MS), { per_call: Math.round(per_call * 1000) / 1000, calls, at: now() }].slice(-48);
      write({ ...o, usage_cost: { per_call: Math.max(...samples.map((x) => x.per_call)), samples, at: now() } });
    },
    // Take one call from the budget. false = budget spent or a cooldown holds (caller stops). Calls are kept two hours (the window and some).
    // A usage hold lets only the probe through ({ probe: true }).
    take({ probe = false } = {}) {
      const o = read();
      if (+o.cooldown_until > now()) return false;
      if (o.cooldown_kind === "usage" && !probe) return false;
      const calls = (o.calls || []).filter((t) => now() - t < 2 * HOUR);
      if (calls.filter((t) => now() - t < WINDOW_MS).length >= HOURLY_LIMIT) return false;
      calls.push(now());
      write({ ...o, calls, seq: (+o.seq || 0) + 1 });
      return true;
    },
    // True if one more unique hashtag fits in the 7-day window (or this one is already counted).
    hashtagOk(tag) {
      const h = read().hashtags || {};
      const live = Object.entries(h).filter(([, t]) => now() - t < WEEK);
      return live.some(([k]) => k === tag) || live.length < HASHTAG_LIMIT;
    },
    // The tags counted in the last 7 days, and how many new unique ones still fit.
    hashtagsCounted() { return Object.entries(read().hashtags || {}).filter(([, t]) => now() - t < WEEK).map(([k]) => k); },
    hashtagFree() { return Math.max(0, HASHTAG_LIMIT - this.hashtagsCounted().length); },
    hashtagUsed(tag) {
      const o = read();
      const h = Object.fromEntries(Object.entries(o.hashtags || {}).filter(([, t]) => now() - t < WEEK));
      if (!(tag in h)) h[tag] = now();
      write({ ...o, hashtags: h });
    },
  };
}

// ---- response shapes -> RawItems --------------------------------------------------------------
export const shortcodeOf = (permalink) => /instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/.exec(permalink || "")?.[1] || null;

// The picture to show: a video's thumbnail, a photo's own url, or the first photo of a carousel.
const imageOf = (m) => m.thumbnail_url || (m.media_type !== "VIDEO" ? m.media_url : null) || (m.children?.data || []).find((c) => c.media_type === "IMAGE" && c.media_url)?.media_url || null;

// business_discovery response -> RawItem[] (captioned media only).
export function mapBusinessDiscovery(json, handle) {
  const media = json?.business_discovery?.media?.data || [];
  return media.filter((m) => m.caption && m.permalink).map((m) => ({
    source_url: m.permalink, text: m.caption, published_at: m.timestamp, handle, media_type: m.media_type || null,
    image_url: imageOf(m), posts: { instagram: m.permalink }, ...(imagesOf(m).length > 1 ? { images: imagesOf(m) } : {}),
  }));
}
// Every photo of a post for the OCR: a carousel's photos in order (children, the full read only), else the post's own picture; never a video.
export const imagesOf = (m) => { const kids = (m.children?.data || []).filter((c) => c.media_type === "IMAGE" && c.media_url).map((c) => c.media_url); return kids.length ? kids : m.media_type !== "VIDEO" && m.media_url ? [m.media_url] : []; };

// business_discovery response -> the account's own facts (name, site, picture, followers), or null.
export function mapAccountFacts(json) {
  const b = json?.business_discovery;
  if (!b) return null;
  const recent = recentPosts(b.media?.data);
  return { name: b.name || null, website: b.website || null, profile_picture_url: b.profile_picture_url || null, followers_count: Number.isFinite(b.followers_count) ? b.followers_count : null, biography: b.biography || null, ...(recent.length ? { recent } : {}) };
}

// The newest three posts that have a picture: {permalink, image_url, timestamp, caption (first 80 chars)}. Urls only, nothing downloaded.
export function recentPosts(media) {
  return (media || []).map((m) => ({ permalink: m.permalink, image_url: imageOf(m), timestamp: m.timestamp || null, caption: String(m.caption || "").replace(/\s+/g, " ").trim().slice(0, 80) }))
    .filter((m) => m.permalink && m.image_url)
    .sort((a, b) => String(b.timestamp || "").localeCompare(String(a.timestamp || ""))).slice(0, 3);
}

// Hashtag edge response -> RawItem[]. handle is null unless the API returned a username.
export function mapHashtagMedia(json, tag, edge = "recent_media") {
  return (json?.data || []).filter((m) => m.permalink).map((m) => ({
    source_url: m.permalink, text: m.caption || "", published_at: m.timestamp, handle: m.username || null,
    media_type: m.media_type || null, image_url: imageOf(m), posts: { instagram: m.permalink }, shortcode: shortcodeOf(m.permalink), hashtag: tag, edge,
  }));
}

// ---- HTTP ------------------------------------------------------------------------------------
export class Stop extends Error {}
// Our own business id is no longer reachable with the token (the Instagram account was re-linked to another Page, which gives it a new id,
// or the token lost the permission). Nothing is wrong with any watched account, so this stops the run instead of marking them all.
// Found 2026-11-29: from 2026-11-26 every read said "Object with ID '1784...' does not exist", 589 accounts were stamped with a graph_error
// and skipped for a week, and no Instagram post was read for five days.
export class OwnIdStop extends Stop {}
// Graph says (code 100, subcode 33) that the object at the root of the url does not exist: the id in the url is ours, not an account's.
export function ownIdFailure(e, url) {
  if (e?.code !== 100 || e?.error_subcode !== 33) return null;
  const id = /Object with ID '(\d+)'/.exec(e.message || "")?.[1];
  return id && String(url).startsWith(`${BASE}/${id}`) ? id : null;
}
// Instagram usernames that are the Matcha Map account itself (never another account on the same login, e.g. a personal one).
export const OWN_HANDLE = /^matcha[._]?map([._]?(app|us))?$/i;
// Ask Meta which Instagram business account the token's Pages now carry. Returns the id only when exactly one of them is ours.
export async function findOwnBusinessId(token, rate, http = fetch) {
  if (!rate.take()) return null;
  const url = `${BASE}/me/accounts?fields=${encodeURIComponent("name,instagram_business_account{id,username}")}&limit=50&access_token=${token}`;
  try {
    const r = await http(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    const ours = (j.data || []).map((p) => p.instagram_business_account).filter((a) => a?.id && OWN_HANDLE.test(a.username || ""));
    return ours.length === 1 ? ours[0].id : null;
  } catch { return null; }
}

// opts.probe: the pacer's usage probe, the one call a usage hold lets through. opts.onUsage(u): this answer's X-App-Usage reading (or null).
export async function graph(url, rate, http, opts = {}) {
  if (!opts.probe) await rate.ready?.(); // the pacer's wait near its usage stop (ingest/lib/plan.js createPacer)
  if (!rate.take(opts.probe ? { probe: true } : undefined)) {
    const why = rate.stopWhy?.() || (rate.cooldownUntil?.() ? `Instagram Graph: cooling down after Meta's stop (${rate.cooldownWhy?.() || "rate limit"}) until ${new Date(rate.cooldownUntil()).toISOString()}`
      : rate.usageHold?.() ? `Instagram Graph: held after an app-usage stop until a probe reads under ${USAGE_CLEAR}%` : `Instagram Graph: stopped early, the run's calls are spent or the window is full (counter in .cache/ig-rate.json)`);
    throw new Stop(why);
  }
  const sent = rate.now?.() ?? Date.now(), seq = rate.seq?.() ?? null;
  const r = await http(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  const d = usageDetail(r.headers, urlBusinessId(url)), u = d.u, pct = usagePct(u);
  const regainWhy = d.regain ? `, Meta says access returns in ${Math.round(d.regain / 60000)} min` : "";
  // x-app-usage is the reading the pacer plans and learns on; the business-use-case one is kept apart (rung 9). Stops look at both (u, pct).
  if (d.app) rate.noteUsage?.({ ...d.app, from: ["x-app-usage"] }, sent, seq);
  if (d.buc) rate.noteBuc?.(d.buc, sent);
  rate.noteAnswer?.(callKind(url), d.names);
  opts.onUsage?.(u, r.headers, d);
  if (!r.ok || j.error) {
    const e = j.error || {};
    if ([4, 17, 80002].includes(e.code)) {
      rate.stop?.(`code ${e.code}${u ? `, app usage ${pct}% (${usageTop(u)})` : ""}${regainWhy}`, "code", d.regain);
      throw new Stop(`Instagram Graph: Meta rate limit (code ${e.code}); stopping, no Graph call until ${rate.cooldownUntil?.() ? new Date(rate.cooldownUntil()).toISOString() : "the next run"}`);
    }
    const own = ownIdFailure(e, url);
    if (own) {
      const token = /[?&]access_token=([^&]+)/.exec(url)?.[1];
      const now = token && !healed.has(own) ? await findOwnBusinessId(token, rate, http) : null;
      if (now && now !== own) {
        healed.set(own, now);
        warnOnce("ig-own-id", `Instagram Graph: business id ${own} is gone (the account was re-linked); using ${now} for this run. Set INSTAGRAM_BUSINESS_ID=${now} in .env.`);
        return graph(url.split(own).join(now), rate, http);
      }
      throw new OwnIdStop(`Instagram Graph: our business id ${own} is not reachable with this token and no matcha.map account was found on its Pages; no account was read. Set INSTAGRAM_BUSINESS_ID to the Matcha Map account id (GET /me/accounts?fields=instagram_business_account{id,username}) or make a new token.`);
    }
    const err = new Error(`Graph API HTTP ${r.status}${e.message ? `: ${e.message}` : ""}`);
    err.code = e.code;
    err.api = r.status < 500; // Meta answered and said no (personal account, renamed, deleted): not a network blip
    throw err;
  }
  // Meta says the app is near its limit: this answer is kept, and the usage stop makes the next take() say no, so the run stops before Meta refuses.
  // estimated_time_to_regain_access over 0: Meta is throttling the business now, so the run stops and holds at least that long.
  if (d.regain > 0) rate.stop?.(`Meta throttles the business use case${u ? ` (app usage ${pct}%, ${usageTop(u)})` : ""}${regainWhy}`, "code", d.regain);
  else if (pct != null && pct >= APP_USAGE_STOP) rate.stop?.(`app usage ${pct}% (${usageTop(u)})`, "usage");
  return j;
}

// The cheapest call there is: our own id, fields=id. Its only use is its usage headers. -> its x-app-usage reading, or null when it carried none
// (on 2026-11-30 it carried only x-business-use-case-usage; that one goes to buc_usage, the pacer's separate check). The probe's record keeps
// the shape of a business-use-case header (its types and numbers, whether it was keyed by our id), not the text or the ids.
export async function probeUsage(c, rate, http = fetch) {
  let got = null, d = null;
  await graph(`${BASE}/${c.id}?fields=id&access_token=${c.token}`, rate, http, { probe: true, onUsage: (u, h, det) => { got = det?.app || null; d = det; } });
  rate.noteProbe?.({ reading: !!got, headers: d?.names || [], from: d?.from || [], ...(d?.buc ? { buc: { types: d.buc.types, ours: d.buc.ours, call_count: d.buc.call_count, total_time: d.buc.total_time, total_cputime: d.buc.total_cputime, regain_min: d.buc.regain / 60000 } } : {}) });
  return got;
}

// Hashtag id lookup: one call per tag, cached by the caller (data/hashtags.json ids). -> id or null.
export async function hashtagId(tag, c, rate, http = fetch) {
  const s = await graph(`${BASE}/ig_hashtag_search?user_id=${c.id}&q=${encodeURIComponent(tag)}&access_token=${c.token}`, rate, http);
  return s.data?.[0]?.id || null;
}

// One hashtag edge (recent_media or top_media), up to `pages` pages while a page comes back full and has a next cursor.
// `room()` is asked before every call so the caller's per-run budget holds; it returns false to stop.
// Hashtag media supports fewer fields than a user's media: no thumbnail_url, and children only as ids. Asking for either
// fails the whole call with "(#100) Please read documentation for supported fields" (seen live 2026-11-22).
export const HASHTAG_FIELDS = "caption,permalink,timestamp,media_type,media_url";
export async function hashtagEdge(hid, edge, c, rate, { http = fetch, pages = 1, room = () => true } = {}) {
  const out = [];
  let url = `${BASE}/${hid}/${edge}?user_id=${c.id}&fields=${encodeURIComponent(HASHTAG_FIELDS)}&limit=50&access_token=${c.token}`;
  for (let n = 0; n < pages && url && room(); n++) {
    const j = await graph(url, rate, http);
    out.push(...(j.data || []));
    url = j.paging?.next && (j.data || []).length >= 50 ? j.paging.next : null;
  }
  return out;
}

// business_discovery media: the full read (25 posts and their picture fields) for accounts that post pop-ups now, the light read for the rest
// (ingest/lib/watchlist.js graphHeavy). Measured on 2026-11-29: the full read is what drives total_time, the number that bound us.
// children{media_type,media_url} (ocr-yield lane, 2026-12-05): every photo of a carousel, so the OCR reads a "dates" slide that is not the
// first picture. WATCH_OCR_CHILDREN=0 drops it (MEDIA_FULL_PLAIN) if Graph's total_time climbs.
export const MEDIA_FULL_PLAIN = "media.limit(25){caption,permalink,timestamp,media_type,media_url,thumbnail_url}";
export const MEDIA_FULL = "media.limit(25){caption,permalink,timestamp,media_type,media_url,thumbnail_url,children{media_type,media_url}}";
export const MEDIA_LIGHT = "media.limit(12){caption,permalink,timestamp,media_type}";

export default {
  name: "instagram-graph",
  matches: (source) => !!source.instagram,

  // fetch(source, ctx) -> RawItem[]: the last 25 media of a public professional account, with their pictures; with source.graph_light the last 12
  // and only the four light fields (no picture urls, so no image on events from that read and no `recent` row update).
  async fetch(source, ctx) {
    const c = creds(ctx.env || process.env);
    if (!c) { warnOnce("ig", OFF_LINE); return []; }
    if (ctx.fetcher?.noFetch) return [];
    const rate = ctx.rate || createRate();
    const full = (ctx.env || process.env).WATCH_OCR_CHILDREN === "0" ? MEDIA_FULL_PLAIN : MEDIA_FULL;
    const fields = `business_discovery.username(${source.instagram}){name,profile_picture_url,website,biography,followers_count,${source.graph_light ? MEDIA_LIGHT : full}}`;
    const url = `${BASE}/${c.id}?fields=${encodeURIComponent(fields)}&access_token=${c.token}`;
    try {
      const j = await graph(url, rate, ctx.http || fetch);
      const items = mapBusinessDiscovery(j, source.instagram);
      items.facts = mapAccountFacts(j);
      // The full read's pictures: a pop-up post that names no date in its caption has its picture read for one (ingest/lib/ocr.js
      // createPostOcr; raw.ocr_text, raw.validation "ocr"). No Graph call: the picture comes from the media_url this answer carries, read in
      // memory and never kept. The light read has no picture fields. WATCH_OCR=0 turns it off; ctx.imageHttp stands in for fetch in tests.
      // Only where the caller set the step up (the watch puts ctx.ocrSample on its ctx; a test passes ctx.postOcr or ctx.imageHttp), so a test
      // that reads a recorded answer never fetches the CDN addresses it holds.
      if (!source.graph_light && (ctx.env || process.env).WATCH_OCR !== "0" && (ctx.postOcr || ctx.imageHttp || "ocrSample" in ctx)) {
        try { ctx.postOcr ||= createPostOcr({ http: ctx.imageHttp || fetch, sample: ctx.ocrSample || null }); await ctx.postOcr.apply(items, source); } catch (e) { debug("post ocr", source.instagram, e.message); }
      }
      debug("instagram media", source.instagram, items.length);
      return items;
    } catch (e) {
      if (e instanceof Stop) { ctx.rateStopped = true; if (e instanceof OwnIdStop) ctx.ownIdGone = true; warnOnce("ig-stop", e.message); return []; }
      throw e;
    }
  },
};
