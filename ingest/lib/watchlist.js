// The watch list: accounts the map keeps checking (data/watchlist.json, see data/schema/watchlist.schema.json).
// Pure functions plus load/save. Cadence and status rules live here so they are testable.
import fs from "node:fs";
import path from "node:path";
import { readNote, looksLikeHandle } from "./mato-city.js";
import { displayName, isHandleShaped, cleanHandle } from "./names.js";

export const FILE = "data/watchlist.json";
// role "host": a market, park, food hall or district that hosts pop-ups; its posts are credited to the brands they name (ingest/lib/hashtags.js hostItems).
export const HOST = "host";
const HOUR = 3600000, DAY = 86400000;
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
  };
}

// 24h for watching with a hit in the last 30 days or an upcoming event on the map (next_event, set by applyEventRule), 72h for watching
// with neither (and candidates), 168h for quiet.
export function cadenceFor(acc, now = new Date()) {
  if (acc.status === "quiet" || acc.status === UNREADABLE) return 168;
  if (acc.status === "watching" && acc.next_event && acc.next_event >= new Date(now).toISOString().slice(0, 10)) return 24;
  if (acc.status === "watching" && acc.last_post_with_popup && new Date(now) - Date.parse(acc.last_post_with_popup) <= RECENT_HIT_DAYS * DAY) return 24;
  return 72;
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
    if (facts.name) acc.name = facts.name;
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

// A candidate whose last 25 posts never mention matcha is dropped; returns true when it was.
export function dropIfNoMatcha(acc, items, hasMatcha, now = new Date()) {
  if (acc.status !== "candidate" || !items.length || items.some((m) => hasMatcha(m.text))) return false;
  acc.status = "dropped";
  acc.notes = "no matcha in last 25 posts";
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
    else if (acc.status === "candidate" && n - Date.parse(acc.first_seen) > DROP_CANDIDATE_DAYS * DAY) acc.status = "dropped";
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
export function readTier(acc, idx = null) {
  if ((acc.hits || 0) > 0 || acc.status === "watching" || eventsOf(acc, idx)) return 0;
  if (acc.guess) return 4;
  if (acc.graph_checked_at) return 2;
  return acc.found_via === "hashtag" ? 3 : 1;
}
export function graphOrder(accounts, idx = null) {
  const read = (a) => (a.graph_checked_at ? Date.parse(a.graph_checked_at) : 0);
  const seen = (a) => (a.last_checked ? Date.parse(a.last_checked) : 0);
  const tier = new Map(accounts.map((a) => [a, readTier(a, idx)]));
  return accounts.slice().sort((a, b) => tier.get(a) - tier.get(b) || read(a) - read(b) || seen(a) - seen(b));
}
// Instagram accounts Graph could still read and has never read: the backlog the planner works down.
export const graphBacklog = (accounts, now = new Date()) => accounts.filter((a) => a.platform === "instagram" && a.status !== "dropped" && !a.graph_checked_at && !graphSkipped(a, now)).length;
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
const point = (o) => (o && Number.isFinite(+o.lat) && Number.isFinite(+o.lng) ? { lat: r4(o.lat), lng: r4(o.lng) } : null);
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
