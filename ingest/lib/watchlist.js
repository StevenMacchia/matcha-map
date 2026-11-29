// The watch list: accounts the map keeps checking (data/watchlist.json, see data/schema/watchlist.schema.json).
// Pure functions plus load/save. Cadence and status rules live here so they are testable.
import fs from "node:fs";
import path from "node:path";
import { readNote, looksLikeHandle } from "./mato-city.js";
import { displayName, isHandleShaped, cleanHandle } from "./names.js";

export const FILE = "data/watchlist.json";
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

// 24h for watching with a hit in the last 30 days, 72h for watching with none (and candidates), 168h for quiet.
export function cadenceFor(acc, now = new Date()) {
  if (acc.status === "quiet" || acc.status === UNREADABLE) return 168;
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

// A pseudo source for an account that is not in sources.json yet. Its id is the slug of the handle,
// so events keep the same ids after promotion.
export function pseudoSource(acc) {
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
// Order of the Graph reads: accounts Graph has never read first (real before guessed, then the usual priority, longest-unchecked first),
// then the ones read before, longest since their last Graph read first. The hourly budget goes to the backlog before it goes to re-reads.
export function graphOrder(accounts) {
  const read = (a) => (a.graph_checked_at ? Date.parse(a.graph_checked_at) : a.last_checked ? Date.parse(a.last_checked) : 0);
  return accounts.slice().sort((a, b) => !b.graph_checked_at - !a.graph_checked_at
    || (!a.graph_checked_at ? priority(a) - priority(b) || read(a) - read(b) : read(a) - read(b) || priority(a) - priority(b)));
}
// Instagram accounts Graph could still read and has never read: the backlog the planner works down.
export const graphBacklog = (accounts, now = new Date()) => accounts.filter((a) => a.platform === "instagram" && a.status !== "dropped" && !a.graph_checked_at && !graphSkipped(a, now)).length;
// The accounts one search step may check: the due ones of a platform in priority order, at most `cap` (one credit each).
export function pickForSearch(accounts, platform, cap) {
  return prioritize(accounts.filter((a) => a.platform === platform)).slice(0, Math.max(0, cap));
}
