// The watch list: accounts the map keeps checking (data/watchlist.json, see data/schema/watchlist.schema.json).
// Pure functions plus load/save. Cadence and status rules live here so they are testable.
import fs from "node:fs";
import path from "node:path";
import { readNote, looksLikeHandle } from "./mato-city.js";
import { displayName, isHandleShaped, cleanHandle, nameOnly } from "./names.js";

export const FILE = "data/watchlist.json";
// role "host": a market, park, food hall or district that hosts pop-ups; its posts are credited to the brands they name (ingest/lib/hashtags.js hostItems).
export const HOST = "host";
const HOUR = 3600000, DAY = 86400000;
export const QUIET_SHOP_HOURS = 336;     // a quiet shop candidate with no hit: every two weeks (its reads pay for the hosts' full reads, graphHeavy)
export const QUIET_AFTER_DAYS = 90;      // watching -> quiet after this long with no hit
export const DROP_CANDIDATE_DAYS = 60;   // candidate with no hit this long -> dropped
export const RECENT_HIT_DAYS = 30;

export { readNote };
export const slug = (handle) => String(handle).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const norm = (h) => String(h || "").replace(/^@/, "").trim();
const key = (a) => `${a.platform}:${a.handle.toLowerCase()}`;

export function load(file = FILE) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { updated: null, accounts: [] }; }
}
export function save(wl, { file = FILE, now = new Date() } = {}) {
  wl.updated = new Date(now).toISOString();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(wl, null, 2) + "\n");
}

export function newAccount(o, now = new Date()) {
  return {
    handle: norm(o.handle), platform: o.platform || "instagram", source_id: o.source_id ?? null,
    status: o.status || "candidate", found_via: o.found_via || "manual", found_from: o.found_from ?? null,
    first_seen: new Date(now).toISOString(), last_checked: null, last_post_with_popup: null,
    hits: 0, checks: 0, cadence_hours: 72, notes: o.notes || "",
    ...(o.guess ? { guess: true } : {}),
    // the optional place (rung 2) and the shop read rank (rung 3), when the caller knows them
    ...Object.fromEntries(["city", "state", "lat", "lng", "place_from", "shop_rank"].filter((k) => o[k] != null && o[k] !== "").map((k) => [k, o[k]])),
  };
}

// A candidate read STALE_CANDIDATE_CHECKS times with no hit is read weekly (168h) until the drop rule (DROP_CANDIDATE_DAYS, recordCheck) takes
// it, which is unchanged (capture lane, 2026-12-01: 76 such candidates were on 72h, about 25 reads a day for nothing).
export const STALE_CANDIDATE_CHECKS = 4;
export const isStaleCandidate = (acc) => acc.status === "candidate" && (acc.checks || 0) >= STALE_CANDIDATE_CHECKS && !(acc.hits > 0);
// Every run: the stale candidates whose stored cadence is not weekly yet move to 168h. Returns how many moved.
export function demoteStale(accounts) {
  let n = 0;
  for (const a of accounts) if (isStaleCandidate(a) && a.cadence_hours !== 168) { a.cadence_hours = 168; n++; }
  return n;
}
// A watching account that is producing: a hit in the last 30 days or an upcoming event on the map (next_event, set by applyEventRule).
export const isActive = (acc, now = new Date()) => acc.status === "watching" && (
  (!!acc.next_event && acc.next_event >= new Date(now).toISOString().slice(0, 10)) ||
  (!!acc.last_post_with_popup && new Date(now) - Date.parse(acc.last_post_with_popup) <= RECENT_HIT_DAYS * DAY));

// A matcha brand whose own name or bio says it does pop-ups (2026-12-29). Many post their dates only as a picture ("January schedule"), which
// the light read does not carry, so they never became active and were read every three to seven days: 110 of them that day, 45 weekly. They get
// the full read once a day, out of calls the hourly runs were leaving unspent (13 to 81 of about 111). Shops and hosts have their own rules.
const POPUP_BRAND_MATCHA = /matcha|hojicha/i;
const POPUP_BRAND_WORDS = /pop[\s-]?ups?|\bcart\b|\bmobile\b|\bschedule\b|farmers? market|\b(?:find|catch) us\b/i;
export const isPopupBrand = (acc) => acc.role !== HOST && !isShopCandidate(acc) && ["watching", "candidate", "quiet"].includes(acc.status)
  && POPUP_BRAND_MATCHA.test([acc.handle, acc.name, acc.bio].join(" ")) && POPUP_BRAND_WORDS.test([acc.name, acc.bio].join(" "));

// 24h for watching with a hit in the last 30 days or an upcoming event on the map, 72h for watching with neither (and candidates), 168h for
// quiet. The priority fast lane (acc.priority, set by markPriority: the Triangle or a top-25 metro): a watching account is read every 24h, and
// every 12h while it is active.
export function cadenceFor(acc, now = new Date()) {
  if (acc.status === "quiet" && isShopCandidate(acc) && !(acc.hits > 0)) return QUIET_SHOP_HOURS;
  if (isPopupBrand(acc)) return acc.priority && isActive(acc, now) ? PRIORITY_ACTIVE_HOURS : 24;
  if (acc.status === "quiet" || acc.status === UNREADABLE || isStaleCandidate(acc)) return 168;
  if (acc.status === "watching" && acc.priority) return isActive(acc, now) ? PRIORITY_ACTIVE_HOURS : 24;
  if (isActive(acc, now)) return 24;
  return 72;
}

// The full Graph read (25 posts with their pictures) only for a watching brand with a hit in the last 30 days or an upcoming event on the map:
// the accounts whose next post is likely a pop-up and whose pictures the map shows. Candidates, hosts, shop candidates and the other watching
// accounts get the light read (12 posts, four fields; ingest/adapters/instagram-graph.js MEDIA_LIGHT), which weighs less in Meta's total_time.
// A priority account that is not active stays on the light read: the fast lane reads it more often, not heavier.
//
// Hosts (Triangle fix 2, 2026-12-12): a watching host, market, organizer or venue in the Triangle, and one in a top-25 metro (acc.priority), gets
// the full read too, so its vendor-list flyers are read by the OCR like a brand's posts (the light read carries no picture, so a flyer naming a
// matcha brand was never seen: 0 hits from the 19 Triangle hosts in four days). The count of Graph calls is unchanged (one a read, the pacer's
// allowance as before); the full read weighs more in Meta's total_time, which the pacer measures (X-App-Usage) and sizes each run by. To give
// that weight back, a quiet shop candidate (637 on 2026-12-12, read weekly: about 91 light reads a day) is read every two weeks (QUIET_SHOP_HOURS),
// about 45 reads a day fewer, more than the 111 priority hosts' reads move from light to full. WATCH_HOST_FULL: "triangle" (Triangle hosts only),
// "priority" (the default: Triangle and top-25 metro hosts), "all" (every watching host), "off" (no host full read).
export const HOST_FULL_MODES = ["off", "triangle", "priority", "all"];
export const hostFullMode = (env = process.env) => (HOST_FULL_MODES.includes(env.WATCH_HOST_FULL) ? env.WATCH_HOST_FULL : "priority");
export function hostFull(acc, mode = hostFullMode()) {
  if (acc.role !== HOST || acc.status !== "watching" || mode === "off") return false;
  return mode === "all" || acc.priority === "triangle" || (mode === "priority" && !!acc.priority);
}
export const graphHeavy = (acc, now = new Date(), mode = hostFullMode()) => (acc.role === HOST ? hostFull(acc, mode) : isActive(acc, now) || isPopupBrand(acc));

// ---- the priority fast lane (capture lane, 2026-12-01) -------------------------------------------------------------------------------------
// Steven, 2026-12-01: catch more pop-ups every day in the major cities and the Triangle. The priority set is every account whose city and state
// (the row's own fields, filled by seedHosts and fillPlaces; nothing guessed) are a Triangle town (TRIANGLE_CITIES, the same list as
// tools/social/plan.js REGIONS.triangle) or a coverage-board city with rank_us PRIORITY_RANK_US or better (data/coverage-board.json). Its watching
// accounts (hosts, markets and brands) are the fast lane: cadence 24h (PRIORITY_ACTIVE_HOURS while active), and graphOrder reads them first;
// ingest/watch.js reads the due ones before the hashtag harvest. It reorders and re-cadences; the run's allowance is the pacer's, unchanged.
export const PRIORITY_RANK_US = 25;
export const PRIORITY_ACTIVE_HOURS = 12;
export const TRIANGLE_STATE = "NC";
export const TRIANGLE_CITIES = ["Raleigh", "Durham", "Chapel Hill", "Cary", "Apex", "Morrisville", "Carrboro", "Wake Forest", "Holly Springs"];
const placeKey = (city, state) => `${String(city || "").trim().toLowerCase()}|${String(state || "").trim().toUpperCase()}`;
// priorityPlaces(board) -> Map "city|ST" -> "triangle" | "metro". board: data/coverage-board.json ({cities: [{name, state, rank_us}]}) or null.
export function priorityPlaces(board = null, { rank = PRIORITY_RANK_US } = {}) {
  const out = new Map();
  for (const c of board?.cities || []) if (c.rank_us != null && c.rank_us <= rank) out.set(placeKey(c.name, c.state), "metro");
  for (const c of TRIANGLE_CITIES) out.set(placeKey(c, TRIANGLE_STATE), "triangle"); // Raleigh and Durham are not top 25; Triangle wins either way
  return out;
}
// Instagram rows only: a TikTok row is checked by a Tavily search, and the fast lane must not spend search credits.
export const priorityOf = (acc, places) => (acc.platform === "instagram" && acc.city && acc.state ? places.get(placeKey(acc.city, acc.state)) || null : null);
export const fastLane = (acc) => !!acc.priority && acc.status === "watching";
// Every run: acc.priority set from the row's place (removed when the place is not in the set), and the cadence of every account in the set (or
// just out of it) recomputed. Returns {triangle, metro, fast, changed}: priority accounts by kind, watching ones among them, cadences changed.
export function markPriority(accounts, places, now = new Date()) {
  const n = { triangle: 0, metro: 0, fast: 0, changed: 0 };
  for (const a of accounts) {
    if (a.status === "dropped") continue;
    const p = priorityOf(a, places), had = a.priority || null;
    if (p) a.priority = p; else delete a.priority;
    if (!p && !had) continue;
    if (p) { n[p]++; if (fastLane(a)) n.fast++; }
    const c = cadenceFor(a, now);
    if (c !== a.cadence_hours) { a.cadence_hours = c; n.changed++; }
  }
  return n;
}

export const GRAPH_RETRY_DAYS = 7;
// "unreadable": Graph answered HTTP 400 "Invalid user id" (a personal account, or one the business_discovery edge cannot see). Never read by Graph
// again; the by-handle Tavily search still checks it, at the quiet cadence. Before 2026-11-23 these were retried every 7 days (327 calls a week).
export const UNREADABLE = "unreadable";
export const isInvalidUserId = (message) => /HTTP 400/.test(String(message)) && /invalid user id/i.test(String(message));
// "Unsupported get request. Object with ID '<our business id>' does not exist": our id failed, not the account (2026-11-26 to 2026-11-29 stamped 589 accounts with it).
export const isOwnIdError = (message) => /Object with ID '\d+' does not exist/i.test(String(message));
// An account Graph said no to is not read again for a week; an unreadable one, never. An own-id failure says nothing about the account.
export const graphSkipped = (acc, now = new Date()) => acc.status === UNREADABLE || (!!acc.graph_error_at && !isOwnIdError(acc.graph_error) && new Date(now) - Date.parse(acc.graph_error_at) < GRAPH_RETRY_DAYS * DAY);
export const needsFirstRead = (acc, graphOn, now = new Date()) => graphOn && acc.platform === "instagram" && acc.status !== "dropped" && !acc.graph_checked_at && !graphSkipped(acc, now);

export function isDue(acc, now = new Date(), { graphOn = false } = {}) {
  if (acc.status === "dropped") return false;
  if (needsFirstRead(acc, graphOn, now)) return true;
  if (!acc.last_checked) return true;
  return new Date(now) - Date.parse(acc.last_checked) >= (acc.cadence_hours || cadenceFor(acc, now)) * HOUR;
}
export function nextCheck(acc, now = new Date()) {
  if (acc.status === "dropped") return null;
  if (!acc.last_checked) return new Date(now).toISOString();
  return new Date(Date.parse(acc.last_checked) + (acc.cadence_hours || cadenceFor(acc, now)) * HOUR).toISOString();
}

// What business_discovery said about the account: name, site, picture, followers. Clears an old graph_error.
export function recordGraph(acc, facts, now = new Date()) {
  acc.graph_checked_at = new Date(now).toISOString();
  delete acc.graph_error; delete acc.graph_error_at;
  if (acc.status === UNREADABLE) { acc.status = acc.unreadable_prior || "candidate"; delete acc.unreadable_prior; delete acc.unreadable_at; }
  if (facts) {
    if (facts.name) acc.name = nameOnly(facts.name); // the account name without bio text after "|" (names.js nameOnly)
    for (const k of ["website", "profile_picture_url", "followers_count"]) if (facts[k] != null) acc[k] = facts[k];
    if (facts.profile_picture_url) acc.profile_picture_at = acc.graph_checked_at; // Meta's url expires in days; the card shows it only while this read is fresh
    if (Array.isArray(facts.recent) && facts.recent.length) acc.recent = facts.recent.slice(0, 3);
    if (facts.biography) acc.bio = String(facts.biography).slice(0, 300); // the harvest reads a home city out of it
  }
  return acc;
}
// Graph answered with an error for this account (not a rate limit): remember it and skip Graph reads of it for a week.
export function recordGraphError(acc, message, now = new Date()) {
  acc.graph_error = String(message).slice(0, 160);
  acc.graph_error_at = new Date(now).toISOString();
  return acc;
}
// Graph said "Invalid user id": keep the error and the date, remember the status it had, stop reading it by Graph.
export function markUnreadable(acc, message, now = new Date()) {
  recordGraphError(acc, message, now);
  if (acc.status !== UNREADABLE) acc.unreadable_prior = acc.status;
  acc.status = UNREADABLE;
  acc.unreadable_at = acc.graph_error_at;
  return acc;
}
// Accounts whose stored graph_error is "Invalid user id" (recorded before the unreadable status existed) become unreadable, dated by their error.
// Returns how many changed. Dropped accounts stay dropped.
export function migrateUnreadable(accounts) {
  let n = 0;
  for (const a of accounts) {
    if (a.platform !== "instagram" || a.status === "dropped" || a.status === UNREADABLE || !isInvalidUserId(a.graph_error)) continue;
    markUnreadable(a, a.graph_error, a.graph_error_at || new Date());
    n++;
  }
  return n;
}
// The Graph read was dead from 2026-11-26 to 2026-11-29 15:22Z (our business id changed when the account was re-linked; fixed in 49158c910).
// Accounts graph-skipped in that window were still checked by search or their website, which stamped last_checked and restarted their cadence
// on no real read (85 watching accounts, among them @amatosweetlover). One-off repair, run with the other migrations: last_checked goes back to
// graph_checked_at (null when Graph never read it) so the account is due now, and the stored own-id error is cleared. Idempotent: a repaired
// account has last_checked equal to graph_checked_at, and no later run stamps inside the window. Returns {stamps, errors}.
export const DEAD_WINDOW = ["2026-11-26T00:00:00Z", "2026-11-29T15:22:00Z"];
export function repairDeadWindow(accounts, [from, to] = DEAD_WINDOW) {
  const lo = Date.parse(from), hi = Date.parse(to);
  let stamps = 0, errors = 0;
  for (const a of accounts) {
    if (a.platform !== "instagram") continue;
    const lc = a.last_checked ? Date.parse(a.last_checked) : NaN, gc = a.graph_checked_at ? Date.parse(a.graph_checked_at) : -Infinity;
    if (lc >= lo && lc <= hi && lc > gc) { a.last_checked = a.graph_checked_at || null; stamps++; }
    if (a.graph_error && isOwnIdError(a.graph_error)) { delete a.graph_error; delete a.graph_error_at; errors++; }
  }
  return { stamps, errors };
}

// ---- events on the map ------------------------------------------------------------------------
// Which accounts have produced an event: data/events.json matched on the event's handle, its source_id (the account's source, the
// "instagram:<handle>" pseudo-source, or the slug a not-yet-promoted account reads under), or the account's own website when exactly one
// source with events has that site (Littlefoot Matcha's source has no handle; Graph says @littlefootmatcha's site is littlefootmatcha.com).
// Events from the hashtag harvest (source "hashtag:<slug>") do not count: their brand is read off a caption, not proven.
const SHARED_HOST = /(?:^|\.)(?:linktr\.ee|linkin\.bio|lnk\.bio|bio\.link|beacons\.ai|campsite\.bio|taplink\.cc|solo\.to|tap\.bio|hoo\.be|stan\.store|msha\.ke|carrd\.co|instagram\.com|facebook\.com|tiktok\.com|youtube\.com|x\.com|twitter\.com|google\.com|forms\.gle|square\.site|squareup\.com|toasttab\.com|myshopify\.com|wixsite\.com|weebly\.com|godaddysites\.com|eventbrite\.com|lu\.ma|ma\.to)$/;
export function siteHost(url) {
  if (!url) return null;
  try {
    const h = new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
    return h && h.includes(".") && !SHARED_HOST.test(h) ? h : null;
  } catch { return null; }
}
// -> {handles, ids, hosts}: Map key -> {next}, next = the first day of the earliest upcoming event (YYYY-MM-DD) or null when all are past.
export function eventIndex(events = [], sources = []) {
  const idx = { handles: new Map(), ids: new Map(), hosts: new Map() };
  const put = (m, k, e) => {
    if (!k) return;
    const v = m.get(k) || { next: null }, day = String(e.start || "").slice(0, 10);
    if (e.status === "upcoming" && day && (!v.next || day < v.next)) v.next = day;
    m.set(k, v);
  };
  for (const e of events) {
    if (!e || String(e.source_id || "").startsWith("hashtag:")) continue;
    put(idx.handles, norm(e.handle).toLowerCase(), e);
    put(idx.ids, e.source_id, e);
  }
  const hostCount = new Map();
  for (const s of sources) { const h = siteHost(s.website); if (h) hostCount.set(h, (hostCount.get(h) || 0) + 1); }
  for (const s of sources) { const h = siteHost(s.website), v = idx.ids.get(s.id); if (h && v && hostCount.get(h) === 1) idx.hosts.set(h, v); }
  return idx;
}
// The account's events on the map -> {next} | null (no event).
export function eventsOf(acc, idx) {
  if (!idx) return null;
  const h = acc.handle.toLowerCase(), host = siteHost(acc.website);
  const found = [idx.handles.get(h), acc.source_id && idx.ids.get(acc.source_id), idx.ids.get(`${acc.platform}:${h}`), !acc.source_id && idx.ids.get(slug(h)), host && idx.hosts.get(host)].filter(Boolean);
  if (!found.length) return null;
  return { next: found.map((v) => v.next).filter(Boolean).sort()[0] || null };
}
// The rule, every run: an Instagram account with an event on the map is "watching" (a candidate or a quiet one is moved up), and while one of
// its events is upcoming it is read every 24 hours (next_event drives cadenceFor). Unreadable and dropped accounts are left alone.
// Returns {promoted:[handles], fast} (fast: accounts whose cadence went to 24 h this run).
export function applyEventRule(accounts, idx, now = new Date()) {
  const promoted = [];
  let fast = 0;
  for (const a of accounts) {
    if (a.platform !== "instagram" || a.status === "dropped" || a.status === UNREADABLE) continue;
    const ev = eventsOf(a, idx);
    if (!ev && !a.next_event) continue;
    if (ev && a.status !== "watching") { a.status = "watching"; promoted.push(a.handle); }
    if (ev?.next) a.next_event = ev.next; else delete a.next_event;
    const c = cadenceFor(a, now);
    if (c !== a.cadence_hours) { if (c === 24) fast++; a.cadence_hours = c; }
  }
  return { promoted, fast };
}

// A candidate whose last 25 posts never mention matcha is dropped; returns true when it was. A shop candidate (found_via "shop") is never
// dropped: recordCheck sends it quiet after SHOP_QUIET_AFTER_READS reads with no dated matcha pop-up.
// The matcha test is the account's own (Triangle fix 1, 2026-12-12): its handle, its Graph name or bio, or the caption that named it popping up
// (acc.quote, set by addPopupMentions) count as well as its posts. Before, a brand another account announced was dropped on its own 12 posts.
export const accountSaysMatcha = (acc, hasMatcha) => /matcha/i.test(String(acc.handle || "")) || hasMatcha(acc.name) || hasMatcha(acc.bio) || hasMatcha(acc.quote);
// Never a host, market, organizer or venue (Triangle fix 3, 2026-12-12): an account behind other people's pop-ups rarely says matcha in its
// own posts (popupraleigh, shoplocalraleigh, trianglepopup and raleighironworks were dropped that way). kind: the account's roster kind.
export const HOST_KINDS = new Set(["host", "market", "organizer", "venue"]);
export const hostLike = (acc, kind = null) => acc.role === HOST || HOST_KINDS.has(kind);
export function dropIfNoMatcha(acc, items, hasMatcha, now = new Date(), posts = 25, { kind = null } = {}) {
  if (acc.status !== "candidate" || isShopCandidate(acc) || hostLike(acc, kind) || !items.length || items.some((m) => hasMatcha(m.text) || hasMatcha(m.ocr_text)) || accountSaysMatcha(acc, hasMatcha)) return false;
  acc.status = "dropped";
  acc.notes = `no matcha in last ${posts} posts`; // 25 on a full read, 12 on a light one
  acc.dropped_at = new Date(now).toISOString();
  return true;
}
// The brand name for a source: its hand-written brand, else the account's own name from Graph, else the handle made readable.
// Only fills auto_name, never brand. Returns true when auto_name changed.
export function setAutoName(source, acc) {
  const handle = cleanHandle(source.instagram || acc.handle);
  if (!acc.name || String(source.brand || "").trim().toLowerCase() !== handle.toLowerCase() && !isHandleShaped(source.brand)) return false;
  const name = displayName(acc.name);
  if (!name || source.auto_name === name) return false;
  source.auto_name = name;
  return true;
}

// Record one finished check. foundCount = dated pop-ups seen this check (drives status); hitCount = the new ones, added to hits; popupAt = ISO of the post that had one.
// Returns the same account object, updated.
export function recordCheck(acc, { now = new Date(), hitCount = 0, foundCount = hitCount, popupAt = null } = {}) {
  const n = new Date(now);
  acc.checks = (acc.checks || 0) + 1;
  acc.last_checked = n.toISOString();
  if (foundCount > 0) {
    acc.hits = (acc.hits || 0) + hitCount;
    acc.last_post_with_popup = popupAt || n.toISOString();
    if (acc.status === "candidate" || acc.status === "quiet") acc.status = "watching";
  } else {
    const since = Date.parse(acc.last_post_with_popup || acc.first_seen);
    if (acc.status === "watching" && n - since > QUIET_AFTER_DAYS * DAY) acc.status = "quiet";
    else if (acc.status === "candidate" && isShopCandidate(acc)) { if (acc.checks >= SHOP_QUIET_AFTER_READS) acc.status = "quiet"; } // a shop: quiet, never dropped
    // A brand whose own profile says matcha and pop-ups is never dropped for a quiet two months: it goes quiet and stays read.
    else if (acc.status === "candidate" && n - Math.max(Date.parse(acc.first_seen), Date.parse(acc.graph_retried_at || "") || 0) > DROP_CANDIDATE_DAYS * DAY) acc.status = isPopupBrand(acc) ? "quiet" : "dropped";
  }
  acc.cadence_hours = cadenceFor(acc, n);
  return acc;
}

// Add a candidate unless the handle is already on the list (any status). Returns the account or null.
export function addCandidate(wl, c, now = new Date()) {
  const h = norm(c.handle);
  if (!h) return null;
  const platform = c.platform || "instagram";
  if (wl.accounts.some((a) => a.platform === platform && a.handle.toLowerCase() === h.toLowerCase())) return null;
  const acc = newAccount({ ...c, handle: h, platform, status: "candidate" }, now);
  wl.accounts.push(acc);
  return acc;
}

// Seed from sources.json: every source with an instagram handle becomes "watching".
export function seedFromSources(sources, wl = { updated: null, accounts: [] }, now = new Date()) {
  for (const s of sources) {
    if (!s.instagram) continue;
    const have = wl.accounts.find((a) => a.platform === "instagram" && a.handle.toLowerCase() === s.instagram.toLowerCase());
    if (have) { have.source_id = have.source_id || s.id; continue; }
    wl.accounts.push(newAccount({ handle: s.instagram, source_id: s.id, status: "watching", found_via: "seed", found_from: "data/sources.json" }, now));
  }
  return wl;
}

// Hosts (data/hosts.json, hand-kept): each joins the list as watching, cadence 72, role "host", and its place and events page are copied onto the
// account every run, so a merge that keeps another copy of data/watchlist.json loses nothing. Returns {added, updated}.
export const HOSTS_FILE = "data/hosts.json";
const HOST_FIELDS = ["city", "state", "address", "website", "schedule_url", "schedule_kind"];
export function loadHosts(file = HOSTS_FILE) { try { return JSON.parse(fs.readFileSync(file, "utf8")).hosts || []; } catch { return []; } }
export function seedHosts(hosts, wl, now = new Date()) {
  let added = 0, updated = 0;
  for (const h of hosts) {
    if (!h.handle) continue;
    let a = wl.accounts.find((x) => x.platform === "instagram" && x.handle.toLowerCase() === h.handle.toLowerCase());
    if (!a) { a = newAccount({ handle: h.handle, status: "watching", found_via: "manual", found_from: h.source_url || h.website || null, notes: `host: ${h.name}` }, now); wl.accounts.push(a); added++; }
    const before = JSON.stringify(a);
    a.role = HOST;
    a.name = a.name || h.name;
    for (const k of HOST_FIELDS) { if (h[k]) a[k] = h[k]; else if (k !== "website") delete a[k]; }
    if (a.status === "candidate" || a.status === "quiet" || a.status === "dropped") { a.status = "watching"; delete a.dropped_at; }
    if (a.status === "watching" && a.cadence_hours > 72) a.cadence_hours = 72;
    if (!a.notes) a.notes = `host: ${h.name}`;
    if (JSON.stringify(a) !== before) updated++;
  }
  return { added, updated: updated - added };
}

// A pseudo source for an account that is not in sources.json yet. Its id is the slug of the handle,
// so events keep the same ids after promotion.
export function pseudoSource(acc) {
  if (acc.role === HOST) {
    // A host reads its own events page too (ics or website adapter); hostItems keeps only the matcha pop-ups that name a brand.
    const kind = acc.schedule_url ? acc.schedule_kind || "website" : "manual";
    return {
      id: acc.source_id || slug(acc.handle), brand: acc.name ? displayName(acc.name) : acc.handle, home_city: acc.city || "", home_state: acc.state || "",
      website: acc.website || null, instagram: acc.handle, tiktok: null, schedule_url: acc.schedule_url || null, schedule_kind: kind,
      adapter: kind === "manual" ? "manual" : kind, active: true, kind: "venue", category: "matcha",
    };
  }
  const mv = readNote(acc.notes); // found on MATO: read its venue page, events keep the id mato:<slug>
  if (mv && acc.platform === "instagram") {
    return {
      id: acc.source_id || `mato:${mv.slug}`, brand: mv.brand || acc.handle, home_city: mv.city, home_state: mv.state,
      website: null, instagram: looksLikeHandle(mv.slug) ? mv.slug : null, tiktok: null,
      schedule_url: `https://ma.to/venue/${mv.slug}`, schedule_kind: "website", adapter: "mato", active: true,
      kind: "popup", category: "matcha",
    };
  }
  return {
    id: acc.source_id || slug(acc.handle), brand: acc.name ? displayName(acc.name) : acc.handle, home_city: "", home_state: "",
    website: null, instagram: acc.platform === "instagram" ? acc.handle : null, tiktok: acc.platform === "tiktok" ? acc.handle : null,
    schedule_url: null, schedule_kind: "manual", adapter: "manual", active: true,
  };
}

// Promotion: accounts that are watching, have a hit and no source_id become source records.
// Returns {sources, promoted:[handles]}; does not touch disk. The caller writes (npm run watch --promote).
export function promote(wl, sources, { now = new Date(), graphOn = false } = {}) {
  const out = sources.slice();
  const promoted = [];
  const day = new Date(now).toISOString().slice(0, 10);
  for (const acc of wl.accounts) {
    if (acc.platform !== "instagram" || acc.source_id || acc.status !== "watching" || !(acc.hits > 0)) continue;
    const mv0 = readNote(acc.notes);
    let id = slug(mv0 ? mv0.slug : acc.handle);
    if (out.some((s) => s.id === id)) id = `${id}-ig`;
    if (out.some((s) => s.instagram && s.instagram.toLowerCase() === acc.handle.toLowerCase())) { acc.source_id = out.find((s) => s.instagram.toLowerCase() === acc.handle.toLowerCase()).id; continue; }
    const mv = readNote(acc.notes);
    if (mv && !mv.state) continue; // the source schema needs a state
    if (mv) {
      // A MATO find: city and state come from the MATO page, its venue page is the schedule.
      out.push({
        id, brand: mv.brand || acc.handle, home_city: mv.city, home_state: mv.state, website: null, instagram: looksLikeHandle(mv.slug) ? mv.slug : null, tiktok: null,
        schedule_url: `https://ma.to/venue/${mv.slug}`, schedule_kind: "website", adapter: "mato", active: true,
        kind: "popup", category: "matcha", kind_note: "Found on MATO; only its matcha events are kept. Classes and meetups are marked per event.",
        notes: `Found on MATO (${acc.found_from}). Brand name and city come from the MATO listing; check them.`,
        added: day, verified: null,
      });
      acc.source_id = id;
      promoted.push(acc.handle);
      continue;
    }
    out.push({
      id, brand: acc.handle, home_city: "", home_state: "", website: null, instagram: acc.handle, tiktok: null,
      schedule_url: null, schedule_kind: "manual", adapter: graphOn ? "instagram-graph" : "manual", active: true,
      kind: "popup", category: "matcha", kind_note: null,
      notes: `Found via ${acc.found_via}${acc.found_from ? ` (${acc.found_from})` : ""}. Brand, city and state need a human edit.`,
      added: day, verified: null,
    });
    acc.source_id = id;
    promoted.push(acc.handle);
  }
  return { sources: out, promoted };
}

// Order for the by-handle search checks (rung 22): accounts that have had a hit first, then "watching", then candidates, then quiet;
// inside a group the oldest last_checked first (never checked first). Returns a new array.
// Guessed handles (a brand hashtag or a name run together, from the hashtag harvest) read last: on 2026-11-22 they were 67 of
// one hour's 108 Graph calls, nearly all "Invalid user id", while real brands waited.
export function priority(acc) {
  if ((acc.hits || 0) > 0) return 0;
  if (acc.status === "watching") return 1;
  if (acc.status === "candidate") return acc.guess ? 3 : 2;
  return 4;
}
export function prioritize(accounts) {
  const t = (a) => (a.last_checked ? Date.parse(a.last_checked) : 0);
  return accounts.slice().sort((a, b) => priority(a) - priority(b) || t(a) - t(b));
}
// Order of the Graph reads, in tiers, and inside a tier the longest since its last Graph read first (never read counts as longest):
//  0 proven: an event on the map (idx, see eventIndex), a hit, or status "watching"
//  1 never read, a real brand: found through a source, a Tavily search, an @mention or by hand
//  2 read before and still a candidate (its last read had matcha in it, or it would have been dropped)
//  3 never read, found by the hashtag harvest
//  4 guessed handles (also capped per run by the caller)
// Before 2026-11-29 never-read accounts went first, so 85 fresh hashtag handles were read before @amatosweetlover (watching, three hits).
// Ahead of every tier: the priority fast lane (fastLane: watching accounts in the Triangle or a top-25 metro, 2026-12-01).
export function readTier(acc, idx = null) {
  if ((acc.hits || 0) > 0 || acc.status === "watching" || eventsOf(acc, idx)) return 0;
  if (acc.guess) return 4;
  if (acc.graph_checked_at) return 2;
  return acc.found_via === "hashtag" ? 3 : 1;
}
// Inside a tier, shop candidates (found_via "shop", rung 3) come after every other account of the tier, by shop_rank (0 tier shop or pop-up words,
// 1 serves, 2 chains): a never-read real brand found by a mention or a search is read before a cafe that merely has matcha on the menu.
const shopKey = (a) => (isShopCandidate(a) && !(a.hits > 0) ? 1 + (a.shop_rank ?? 1) : 0);
export function graphOrder(accounts, idx = null) {
  const read = (a) => (a.graph_checked_at ? Date.parse(a.graph_checked_at) : 0);
  const seen = (a) => (a.last_checked ? Date.parse(a.last_checked) : 0);
  const tier = new Map(accounts.map((a) => [a, readTier(a, idx)]));
  const lane = (a) => (fastLane(a) ? 0 : 1);
  return accounts.slice().sort((a, b) => lane(a) - lane(b) || tier.get(a) - tier.get(b) || shopKey(a) - shopKey(b) || read(a) - read(b) || seen(a) - seen(b));
}
// First reads (2026-12-31): a few calls a run go to real brands never read, before the watched accounts. With about 60 watched accounts
// coming due an hour and 84 calls to spend, the never-read tier got what was left: of 130 pop-up brands added by hand in one evening 9 were
// read in three hours, and the last would have waited most of a day. A brand's first read finds its dated posts at once; a watched account
// read an hour later loses nothing. Guessed handles, hashtag finds and shops keep their place behind. At most a quarter of the allowance.
export const FIRST_READS = 20;
export function firstReads(accounts, now = new Date(), allowance = Infinity) {
  const cap = Math.min(FIRST_READS, Math.floor(allowance / 4));
  if (!(cap > 0)) return [];
  const hand = (a) => (a.found_via === "manual" ? 0 : 1);
  return accounts.filter((a) => a.platform === "instagram" && a.status === "candidate" && !a.graph_checked_at && readTier(a) === 1 && !isShopCandidate(a) && !graphSkipped(a, now))
    .sort((a, b) => hand(a) - hand(b) || String(a.first_seen || "").localeCompare(String(b.first_seen || ""))).slice(0, cap);
}
// Instagram accounts Graph could still read and has never read: the backlog the planner works down. Shop candidates are not a backlog (they are a
// slow drip read behind everything else), so they never shrink the hashtag share (ingest/lib/plan.js hashtagBudget).
export const graphBacklog = (accounts, now = new Date()) => accounts.filter((a) => a.platform === "instagram" && a.status !== "dropped" && !a.graph_checked_at && !graphSkipped(a, now) && !isShopCandidate(a)).length;
// The accounts one search step may check: the due ones of a platform in priority order, at most `cap` (one credit each).
export function pickForSearch(accounts, platform, cap) {
  return prioritize(accounts.filter((a) => a.platform === platform)).slice(0, Math.max(0, cap));
}

// ---- the place of an account (rung 2 of the watch2 lane, 2026-11-29) --------------------------------------------------------------------
// city, state, lat, lng on an account, so the coverage board (tools/coverage-board.js) can assign it to a target city and the hashtag week can
// weigh states. Every value comes from a row in data/: a host's city and state are copied from data/hosts.json by seedHosts (its point is then
// its city's centre); for the others, the account's latest event with a place (data/events.json, matched the way eventIndex matches: handle, source id, "instagram:<handle>", the
// handle's slug), a shop row with its handle (data/shops.json), its source's home city (data/sources.json), or the home city read off its Graph
// biography (homeFromText, the same reading the harvest uses). place_from records which. Only blanks are filled, so a hand edit stays; lat/lng
// for a city-only origin is the city's centre from data/cities.json, the point the writer snaps approximate pins to.
export const PLACE_ORIGINS = ["event", "shop", "source", "bio"];
const r4 = (n) => Math.round(+n * 10000) / 10000;
const okState = (s) => /^[A-Z]{2}$/.test(String(s || ""));
const hasPoint = (o) => !!o && o.lat != null && o.lng != null && Number.isFinite(+o.lat) && Number.isFinite(+o.lng); // +null is 0: a missing point is not a point
const point = (o) => (hasPoint(o) ? { lat: r4(o.lat), lng: r4(o.lng) } : null);
// placeIndex({events, shops, sources, findCity}) -> the lookups fillPlaces reads. findCity(name, state) over data/cities.json (ingest/lib/cities.js).
export function placeIndex({ events = [], shops = [], sources = [], findCity = () => null } = {}) {
  const centre = (city, state) => { const c = findCity(city, state); return c ? point(c) : null; };
  const ev = { handles: new Map(), ids: new Map() };
  const put = (m, k, e) => { if (!k) return; const have = m.get(k); if (!have || String(e.start) > String(have.start)) m.set(k, e); };
  for (const e of events) {
    if (!e || String(e.source_id || "").startsWith("hashtag:") || !e.city || !okState(e.state)) continue;
    put(ev.handles, norm(e.handle).toLowerCase(), e);
    put(ev.ids, e.source_id, e);
  }
  const shop = new Map();
  for (const s of shops) {
    if (!s?.instagram || (s.country || "US") !== "US" || !s.city || !okState(s.state)) continue;
    const h = norm(s.instagram).toLowerCase();
    if (!shop.has(h)) shop.set(h, s); // the first row of a chain stands for it
  }
  const src = new Map(sources.filter((s) => s?.id && s.home_city && okState(s.home_state)).map((s) => [s.id, { city: s.home_city, state: s.home_state }]));
  return { ev, shop, src, centre };
}
// placeOf(acc, idx, home) -> {city, state, lat?, lng?, place_from} | null. home(bio) -> {city, state} | null.
export function placeOf(acc, idx, home = () => null) {
  const h = acc.handle.toLowerCase();
  const withCentre = (p, from) => ({ city: p.city, state: p.state, ...(point(p) || idx.centre(p.city, p.state) || {}), place_from: from });
  const e = idx.ev.handles.get(h) || (acc.source_id && idx.ev.ids.get(acc.source_id)) || idx.ev.ids.get(`${acc.platform}:${h}`) || (!acc.source_id && idx.ev.ids.get(slug(h)));
  if (e) return withCentre(e, "event");
  const s = acc.platform === "instagram" && idx.shop.get(h);
  if (s) return withCentre(s, "shop");
  const so = acc.source_id && idx.src.get(acc.source_id);
  if (so) return withCentre(so, "source");
  const b = acc.bio ? home(acc.bio) : null;
  if (b?.city && okState(b.state)) return withCentre(b, "bio");
  return null;
}
// Fill the blanks on every account that is not dropped. Returns {filled: {origin: n}, points: n} (points: accounts that got lat/lng). Idempotent.
export function fillPlaces(accounts, idx, { home = () => null } = {}) {
  const filled = {};
  let points = 0;
  for (const a of accounts) {
    if (a.status === "dropped") continue;
    const had = !!(a.city && okState(a.state)), hadPoint = !!point(a);
    if (had && hadPoint) continue;
    const p = had ? { city: a.city, state: a.state, ...(idx.centre(a.city, a.state) || {}) } : placeOf(a, idx, home); // a set place keeps its city; only its point is filled
    if (!p) continue;
    if (!had) { a.city = p.city; a.state = p.state; a.place_from = p.place_from; filled[p.place_from] = (filled[p.place_from] || 0) + 1; }
    if (!hadPoint && point(p)) { a.lat = p.lat; a.lng = p.lng; points++; }
  }
  return { filled, points };
}

// ---- shop handles as candidates (rung 3 of the watch2 lane, 2026-11-29) -----------------------------------------------------------------
// Every US shop row (data/shops.json) in or within SHOP_RADIUS_KM of a target city (the 15 largest of each state) whose Instagram handle is not on
// the list joins as a candidate: found_via "shop", found_from the row's own source_url (the shop's site or the public page the row was read from),
// its city, state, lat, lng (place_from "shop"), notes naming the row. One account per handle (a chain's rows share one): the row in the biggest
// target city stands for it. Never a row without a source URL, never one whose source, evidence or URL is Yelp (docs/YELP-TERMS.md: nothing from
// Yelp is written to data; the rule is checked here too). Read order inside the never-read tier: shop_rank 0 = tier "shop", or a name, note or
// site that mentions pop-ups, collabs, markets or events; 1 = tier "serves"; 2 = a chain (SHOP_CHAIN_ROWS rows or more). Cadence 72 h; after two
// reads with no dated matcha pop-up a shop candidate goes quiet (168 h), never dropped: it is a real business that may announce one later.
export const SHOP_RADIUS_KM = 20;
export const SHOP_TARGET_RANK = 15;
export const SHOP_CHAIN_ROWS = 11;
export const SHOP_QUIET_AFTER_READS = 2;
const POPUP_WORDS = /pop[\s-]?ups?|collab|market|event/i;
const YELP = /yelp/i;
const HANDLE_OK = /^[A-Za-z0-9._]{2,30}$/;
const kmBetween = (a, b) => { const t = Math.PI / 180, dl = (b.lat - a.lat) * t, dg = (b.lng - a.lng) * t; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dg / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h))); };
// A row Yelp touched in any way: its source, how it was confirmed, or a yelp.com URL anywhere on it. Such a row never seeds an account.
export const yelpTouched = (row) => YELP.test(String(row.source || "")) || YELP.test(String(row.confirmed_via || "")) || YELP.test(String(row.source_url || "")) || YELP.test(String(row.website || ""));
export const shopRank = (rows) => {
  if (rows.length >= SHOP_CHAIN_ROWS) return 2;
  if (rows.some((r) => r.tier === "shop" || POPUP_WORDS.test(`${r.name || ""} ${r.note || ""} ${r.website || ""}`))) return 0;
  return 1;
};
// shopCandidates(shops, {cities, findCity}) -> [{handle, row, rows, rank, target}] in read order; cities: data/cities.json entries.
export function shopCandidates(shops, { cities = [], findCity = () => null } = {}) {
  const targets = cities.filter((c) => c.rank_in_state <= SHOP_TARGET_RANK && hasPoint(c));
  const buckets = new Map();
  for (const c of targets) { const k = `${Math.floor(c.lat)}|${Math.floor(c.lng)}`; (buckets.get(k) || buckets.set(k, []).get(k)).push(c); }
  const nearest = (p) => {
    let best = null, d = Infinity;
    const la = Math.floor(p.lat), lo = Math.floor(p.lng);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of buckets.get(`${la + i}|${lo + j}`) || []) { const k = kmBetween(c, p); if (k <= SHOP_RADIUS_KM && k < d) { best = c; d = k; } }
    return best;
  };
  const tset = new Set(targets);
  const byHandle = new Map();
  for (const s of shops) {
    if (!s || (s.country || "US") !== "US" || !s.instagram || !HANDLE_OK.test(s.instagram) || !s.source_url || yelpTouched(s)) continue;
    const named = s.city && s.state ? findCity(s.city, s.state, targets) : null;
    const t = (named && tset.has(named) ? named : null) || (hasPoint(s) ? nearest(s) : null);
    if (!t) continue;
    const h = s.instagram.toLowerCase();
    (byHandle.get(h) || byHandle.set(h, []).get(h)).push({ row: s, target: t });
  }
  const out = [];
  for (const [handle, list] of byHandle) {
    list.sort((a, b) => b.target.pop - a.target.pop);
    const rows = list.map((x) => x.row);
    out.push({ handle, row: list[0].row, target: list[0].target, rows, rank: shopRank(rows) });
  }
  // rank first, then the bigger city, then the handle, so two runs give the same order
  return out.sort((a, b) => a.rank - b.rank || b.target.pop - a.target.pop || a.handle.localeCompare(b.handle));
}
// Add every shop candidate not yet on the list (any status, so a dropped or unreadable handle is not re-added). Returns {added, candidates}.
export function seedShops(wl, shops, { cities = [], findCity = () => null, now = new Date() } = {}) {
  const have = new Set(wl.accounts.filter((a) => a.platform === "instagram").map((a) => a.handle.toLowerCase()));
  const cands = shopCandidates(shops, { cities, findCity });
  let added = 0;
  for (const c of cands) {
    if (have.has(c.handle)) continue;
    const r = c.row;
    const acc = newAccount({
      handle: r.instagram, status: "candidate", found_via: "shop", found_from: r.source_url, shop_rank: c.rank,
      city: r.city, state: r.state, ...(hasPoint(r) ? { lat: Math.round(+r.lat * 10000) / 10000, lng: Math.round(+r.lng * 10000) / 10000 } : {}), place_from: "shop",
      notes: `shop: ${r.name}, ${r.city}, ${r.state} (tier ${r.tier || "shop"}${c.rows.length > 1 ? `, ${c.rows.length} rows` : ""})`,
    }, now);
    wl.accounts.push(acc);
    have.add(c.handle);
    added++;
  }
  return { added, candidates: cands.length };
}
export const isShopCandidate = (acc) => acc.found_via === "shop";

// ---- unreadable hygiene (rung 5 of the watch2 lane, 2026-11-29) ---------------------------------------------------------------------------
// All 661 unreadable accounts carry the one reason Graph gives, "Invalid user id" (a personal account, or one business_discovery cannot see).
// They cost nothing: graphSkipped keeps them out of every Graph read, graphOrder's input, the plan's eligible set and so the daily demand
// (ingest/lib/plan.js). One retry, once, for a handle a public non-Instagram page vouches for: the brand's own row in data/sources.json (hand-read
// from its site), a data/shops.json row whose handle came off the shop's own site (never Yelp), or a host's row in data/hosts.json. The account
// goes back to the status it had so the next run reads it once; graph_retried_at says it was tried, and a second "Invalid user id" leaves it
// unreadable for good. Everything else stays unreadable and out of every order.
export function vouchedHandles({ sources = [], shops = [], hosts = [] } = {}) {
  const out = new Set();
  for (const s of sources) if (s?.instagram) out.add(norm(s.instagram).toLowerCase());
  for (const r of shops) if (r?.instagram && r.source_url && !yelpTouched(r)) out.add(norm(r.instagram).toLowerCase());
  for (const h of hosts) if (h?.handle) out.add(norm(h.handle).toLowerCase());
  return out;
}
// retryVouched(accounts, vouched, now) -> the handles given their one retry.
export function retryVouched(accounts, vouched, now = new Date()) {
  const out = [];
  for (const a of accounts) {
    if (a.platform !== "instagram" || a.status !== UNREADABLE || a.graph_retried_at || !vouched.has(a.handle.toLowerCase())) continue;
    a.status = a.unreadable_prior || "candidate";
    delete a.unreadable_prior; delete a.unreadable_at; delete a.graph_error; delete a.graph_error_at;
    a.graph_retried_at = new Date(now).toISOString();
    a.cadence_hours = cadenceFor(a, now);
    out.push(a.handle);
  }
  return out;
}

// ---- spare reads (2026-12-31) ------------------------------------------------------------------------------------------------------------
// Most hourly runs left 40 to 70 of their 84 Graph calls unspent, while a brand on a 72-hour or two-week cadence can announce a pop-up and hold
// it between two reads. What the due accounts leave is spent, up to SPARE_CEILING calls a run in all, on two lists:
//   retryUnreadable: "Invalid user id" is a personal account, and small brands switch to a business account as they grow. An unreadable account
//     is asked again every UNREADABLE_RETRY_DAYS, matcha handles first. A second no puts it back for another month.
//   spareOrder: accounts not due yet, by how long since their last read against how likely the next post is a pop-up.
export const SPARE_CEILING = 70;
export const UNREADABLE_RETRY_DAYS = 28;
export const SPARE_MIN_HOURS = 20;
export function retryUnreadable(accounts, now = new Date(), cap = 0) {
  const at = (a) => Math.max(Date.parse(a.unreadable_at || "") || 0, Date.parse(a.graph_retried_at || "") || 0);
  const pick = accounts.filter((a) => a.platform === "instagram" && a.status === UNREADABLE && !a.guess && new Date(now) - at(a) >= UNREADABLE_RETRY_DAYS * DAY)
    .sort((a, b) => /matcha/i.test(b.handle) - /matcha/i.test(a.handle) || (b.hits > 0) - (a.hits > 0) || at(a) - at(b)).slice(0, Math.max(0, cap));
  for (const a of pick) {
    a.status = a.unreadable_prior || "candidate";
    delete a.unreadable_prior; delete a.unreadable_at; delete a.graph_error; delete a.graph_error_at;
    a.graph_retried_at = new Date(now).toISOString();
  }
  return pick;
}
const spareWeight = (a) => (isShopCandidate(a) && !(a.hits > 0) ? 8 : a.role === HOST ? 3 : a.status === "watching" || isPopupBrand(a) ? 1 : 2);
export function spareOrder(accounts, now = new Date(), { skip = new Set() } = {}) {
  const hours = (a) => (new Date(now) - Date.parse(a.graph_checked_at)) / HOUR;
  return accounts.filter((a) => a.platform === "instagram" && !skip.has(a) && ["watching", "candidate", "quiet"].includes(a.status) && a.graph_checked_at && !graphSkipped(a, now) && hours(a) >= SPARE_MIN_HOURS)
    .sort((a, b) => hours(b) / spareWeight(b) - hours(a) / spareWeight(a));
}
// Dropped accounts whose stored profile says matcha and pop-ups come back once. From 2026-11-26 to 11-29 our own id failed and "guessed handle,
// Graph does not know it" was written on accounts Graph had already read (@happysipshtx, "Specialty Lattes & Matchas, Pop-Ups, Markets").
export function reviveDropped(accounts, now = new Date()) {
  const out = [];
  for (const a of accounts) {
    if (a.platform !== "instagram" || a.status !== "dropped" || a.revived_at || !a.bio || a.role === HOST || !isPopupBrand({ ...a, status: "candidate" })) continue;
    a.status = "candidate"; a.revived_at = a.first_seen = new Date(now).toISOString();
    delete a.dropped_at; delete a.guess; delete a.graph_error; delete a.graph_error_at; a.notes = "";
    a.cadence_hours = cadenceFor(a, now); a.last_checked = null;
    out.push(a.handle);
  }
  return out;
}

// ---- mention candidates (brand-socials lane, round 5) -------------------------------------------------------------------------------
// The @handles a non-host account names in its own pop-up and event posts ("pop-up with @x at @y", "collab with @z", a market's vendor
// list) join the list as candidates (found_via "mention", found_from the post's permalink, notes the caption around the handle). The
// caption rules come from ingest/lib/hashtags.js, passed in by the caller (hashtags.js imports this file): a handle junkReason calls
// short, common or generic, or isGenericTag names, is never one; a "place" verdict is set aside when the handle also carries a brand
// word (@dallasmatcha is a real brand; @texas is not), the way attribute() trusts explicit mentions. Never a handle already on the list (a host included), in sources, our own
// account or the poster itself. The first Graph read of a candidate drops it when its posts carry no matcha (dropIfNoMatcha).
export const MENTIONS_PER_RUN = 20;
export const MENTION_WAIT_FILE = ".cache/mention-wait.json";
export const MENTION_WAIT_DAYS = 14;
const MENTION_RE = /(?<![\w.@/+-])@([A-Za-z0-9][A-Za-z0-9._]{1,28})/g;
const IG_POST = /instagram\.com\/(?:[^/]+\/)?(?:p|reel|tv)\//i;
// A caption that names a place: a street number and street word, "at <Name>", or "@ <Name>".
const PLACE_LIKE = /\b\d{2,6}\s+(?:[NSEW]\.?\s+)?[A-Za-z0-9.' -]{2,40}?\s(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|pl|place|plaza|pkwy|parkway|hwy|ct|sq|square)\b|\b(?:at|@)\s+(?:the\s+)?[A-Z@][\w'&.-]+/;
const excerpt = (text, i, n = 140) => { const t = String(text); const a = Math.max(0, i - 60); return (a ? "..." : "") + t.slice(a, a + n).replace(/\s+/g, " ").trim() + (a + n < t.length ? "..." : ""); };

// One account's items -> [{handle, found_from, notes, score}], one per handle (its best post). rules = {known: Set of lowercase handles,
// own: RegExp of our account, junkReason, isGenericTag, hasMatcha, hasPopupIntent, dated(text) -> bool}. score: 2 for a date in the
// caption, 1 for a place, 1 for a matcha word (the cap takes the best first).
export function mentionsIn(acc, items, rules = {}) {
  const { known = new Set(), own = /^matcha[._]?map/i, junkReason = () => null, isGenericTag = () => false, hasMatcha = () => true, hasPopupIntent = () => true, dated = () => false } = rules;
  const best = new Map();
  const self = String(acc?.handle || "").toLowerCase();
  for (const r of items || []) {
    const text = String(r?.text || "");
    if (!IG_POST.test(String(r?.source_url || "")) || !text.includes("@")) continue;
    const matcha = hasMatcha(text);
    if (!matcha && !hasPopupIntent(text)) continue;
    // A post naming more than five new handles is a vendor or performer list (a holiday market: jewelers, bookshops, DJs): one point less,
    // so a collab post ("with @x at @y") takes the run's cap first. Measured on 157 ma.to pop-up descriptions: one list gave 22 of 29 handles.
    const many = new Set([...text.matchAll(MENTION_RE)].map((m) => m[1].toLowerCase()).filter((h) => !known.has(h))).size > 5;
    const score = Math.max(0, (dated(text) ? 2 : 0) + (PLACE_LIKE.test(text) ? 1 : 0) + (matcha ? 1 : 0) - (many ? 1 : 0));
    for (const m of text.matchAll(MENTION_RE)) {
      const h = m[1].replace(/\.+$/, "").toLowerCase();
      if (h.length < 3 || !/[a-z]/.test(h) || h === self || own.test(h) || known.has(h)) continue;
      // A place word plus a brand word is a real account (@dallasmatcha, @raleighcoffeeco); a bare place (@texas) is not. isGenericTag
      // also names city tags (#dallasmatcha), so it is applied only to handles the place exception does not cover.
      const j = junkReason(h);
      const placeBrand = j === "place" && /matcha|tea|cafe|coffee|bake|boba|sweet|kitchen|creamery|club|co$/.test(h.replace(/[^a-z]/g, ""));
      if (j && !placeBrand) continue;
      if (!placeBrand && isGenericTag(h.replace(/[._]/g, ""))) continue;
      const cur = best.get(h);
      if (cur && cur.score >= score) { cur.posts++; continue; }
      best.set(h, { handle: h, found_from: r.source_url, notes: `mentioned by @${acc.handle}: ${excerpt(text, m.index)}`.slice(0, 300), score, posts: (cur?.posts || 0) + 1, seen: null });
    }
  }
  return [...best.values()];
}

// ---- known matcha brands, for a host's flyer (Triangle fix 2, 2026-12-12) -------------------------------------------------------------
// The brands a host's post or vendor-list flyer may name: every brand record in data/sources.json (not a venue or organizer), every account on
// the watch list that is not a host or a shop and whose handle or name says matcha or that has had a hit, and every roster row of kind brand
// whose handle or name says matcha. -> [{handle, name, keys}]: keys are the handle and, for a name of 6 letters or more that is two words or
// says matcha, the name with accents and punctuation dropped. A host's own handle never names a vendor (hostItems skips it).
export const nameKeyOf = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function matchaBrandIndex({ accounts = [], sources = [], roster = [] } = {}) {
  const by = new Map();
  const put = (handle, name) => {
    const h = norm(handle).toLowerCase();
    if (!h || h.includes("-") || h.length < 3) return;
    const cur = by.get(h) || { handle: h, name: name || null, keys: new Set([h]) };
    if (!cur.name && name) cur.name = name;
    const k = nameKeyOf(name);
    if (k.replace(/ /g, "").length >= 6 && (k.includes(" ") || /matcha/.test(k)) && k !== "matcha") cur.keys.add(k);
    by.set(h, cur);
  };
  for (const s of sources) if (s?.instagram && s.kind !== "venue" && s.kind !== "organizer") put(s.instagram, s.brand);
  for (const a of accounts) {
    if (!a?.handle || a.platform !== "instagram" || a.role === HOST || isShopCandidate(a) || a.status === "dropped" || a.guess) continue;
    if (/matcha/i.test(`${a.handle} ${a.name || ""}`) || a.hits > 0 || a.source_id) put(a.handle, a.name);
  }
  for (const r of roster) if (r?.kind === "brand" && (r.platform || "instagram") === "instagram" && /matcha/i.test(`${r.handle} ${r.name || ""}`)) put(r.handle, r.name);
  return [...by.values()].map((b) => ({ ...b, keys: [...b.keys] }));
}
// The known brands a text names: a handle as a whole token (with or without "@"), or a brand name as whole words. -> [{handle, name, how}].
// A name that ends in "pop" is not named by the words "pop-up": "Sugar Bubs Matcha Pop-Up" is Sugar Bubs, not the Honolulu brand Matcha Pop.
export function brandsNamed(text, brands = []) {
  const t = String(text || "").toLowerCase(), words = ` ${nameKeyOf(text)} `;
  const out = [];
  for (const b of brands) {
    let how = null;
    for (const k of b.keys) {
      if (k === b.handle) { const re = new RegExp(`(?<![\\w.])@?${k.replace(/[.]/g, "\\.")}(?![\\w])`); if (re.test(t)) { how = "handle"; break; } }
      else if (words.includes(` ${k} `) && !(/\bpop$/.test(k) && !words.replace(new RegExp(` ${k} ups?(?= )`, "g"), " ").includes(` ${k} `))) { how = "name"; break; }
    }
    if (how) out.push({ handle: b.handle, name: b.name, how });
  }
  return out;
}

// ---- "X is popping up" accounts (Triangle fix 1, 2026-12-12) -------------------------------------------------------------------------
// A post (an account's own read, a host's or organizer's read, or a hashtag post) that names another account with pop-up intent ("@x is popping
// up", "featuring @x", "vendor lineup: @a @b", "come see @x today"; hashtags.js popupHandles) puts that account on the list as a candidate brand:
// found_via "mention", found_from the post's permalink, quote the caption line. A never-read candidate is due at once (needsFirstRead) and reads
// in tier 1, so the next watch reads it. Queued when the caption or its picture text says matcha, the handle does, or the account announces
// itself ("X is popping up"); a lineup of jewelers without a matcha word is not. Its matcha test is then its own (accountSaysMatcha).
export const POPUPS_PER_RUN = 40;
// One account's items -> [{handle, found_from, quote, why, matcha}]. popupHandles: hashtags.js popupHandles (passed in: hashtags.js imports this file).
export function popupMentionsIn(acc, items, { known = new Set(), popupHandles = () => [], hasMatcha = () => false } = {}) {
  const self = String(acc?.handle || "").toLowerCase(), out = [];
  for (const r of items || []) {
    if (!IG_POST.test(String(r?.source_url || ""))) continue;
    const text = String(r?.text || "");
    for (const m of popupHandles(text)) {
      if (m.handle === self || known.has(m.handle)) continue;
      out.push(popupFind(m, { text, ocr: r.ocr_text, found_from: r.source_url, hasMatcha }));
    }
  }
  return out;
}
// The matcha word is read with the @handles taken out ("@kumo.matcha" says nothing about the next vendor). A lineup entry needs it on its own line
// (or in its handle): a market's list of thirty makers queues only the matcha ones.
const noHandles = (t) => String(t || "").replace(/@?[A-Za-z0-9_][A-Za-z0-9._]*[._][A-Za-z0-9._]*|@[A-Za-z0-9_][A-Za-z0-9._]*/g, " ");
export function popupFind(m, { text = "", ocr = "", found_from = null, hasMatcha = () => false, tagMatcha = false } = {}) {
  return { ...m, found_from, matcha: tagMatcha || hasMatcha(noHandles(text)) || hasMatcha(ocr), line_matcha: hasMatcha(noHandles(m.quote)) };
}
export const popupQueueable = (f) => /matcha/i.test(f.handle) || (f.why === "lineup" ? !!f.line_matcha : !!f.matcha || f.why === "announce");
// -> {added: [handles], skipped}. Never a handle already on the list (any status).
export function addPopupMentions(wl, finds, { now = new Date(), cap = POPUPS_PER_RUN } = {}) {
  const added = [];
  let skipped = 0;
  const order = (f) => (f.why === "announce" ? 0 : f.why === "featuring" ? 1 : 2) - (f.matcha ? 3 : 0);
  for (const f of finds.slice().sort((a, b) => order(a) - order(b))) {
    if (!popupQueueable(f)) { skipped++; continue; }
    if (added.length >= cap) { skipped++; continue; }
    const acc = addCandidate(wl, { handle: f.handle, found_via: "mention", found_from: f.found_from, notes: `popping up (${f.why}) in ${f.found_from}: ${f.quote}`.slice(0, 300) }, now);
    if (!acc) continue;
    acc.quote = String(f.quote || "").slice(0, 200);
    added.push(acc.handle);
  }
  return { added, skipped };
}

// Add a run's mentions, at most `cap` (WATCH_MENTION_CAP overrides), best score first, the rest waiting in `file` for later runs (dropped
// after MENTION_WAIT_DAYS or once the list knows them). write: false (a dry run) reads the waiting list and writes nothing.
// -> {added: [handles], waited, considered}
export function addMentions(wl, found, { now = new Date(), cap = +(process.env.WATCH_MENTION_CAP ?? MENTIONS_PER_RUN), file = MENTION_WAIT_FILE, write = true } = {}) {
  const nowIso = new Date(now).toISOString();
  const onList = new Set(wl.accounts.filter((a) => a.platform === "instagram").map((a) => a.handle.toLowerCase()));
  let waiting = [];
  try { waiting = JSON.parse(fs.readFileSync(file, "utf8")).waiting || []; } catch { /* none yet */ }
  const byHandle = new Map();
  for (const f of [...waiting, ...found.map((f) => ({ ...f, seen: f.seen || nowIso }))]) {
    if (onList.has(f.handle) || Date.parse(f.seen) < new Date(now).getTime() - MENTION_WAIT_DAYS * 86400000) continue;
    const cur = byHandle.get(f.handle);
    if (!cur || f.score > cur.score) byHandle.set(f.handle, { ...f, posts: (cur?.posts || 0) + (f.posts || 1), seen: cur?.seen && cur.seen < f.seen ? cur.seen : f.seen });
    else cur.posts += f.posts || 1;
  }
  const all = [...byHandle.values()].sort((a, b) => b.score - a.score || b.posts - a.posts || a.seen.localeCompare(b.seen));
  const added = [];
  for (const f of all.slice(0, Math.max(0, cap))) if (addCandidate(wl, { handle: f.handle, found_via: "mention", found_from: f.found_from, notes: f.notes }, now)) added.push(f.handle);
  const rest = all.slice(Math.max(0, cap));
  if (write) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ note: "mention candidates over the run cap (ingest/lib/watchlist.js addMentions)", waiting: rest }, null, 1)); } catch { /* cache only */ } }
  return { added, waited: rest.length, considered: all.length };
}
