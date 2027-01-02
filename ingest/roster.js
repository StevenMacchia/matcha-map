// node ingest/roster.js: the pop-up roster (docs/ROSTER.md), data/roster.json. No model, no Graph call, no Meta or TikTok host.
//   --seed                 sync the roster from the watch list, data/hosts.json, data/sources.json and the brand-socials records, and write it
//   --plan [metro|all]     today's check list: every active, quiet, candidate and unreadable account (dropped ones weekly) with its channels
//                          and when each was last checked, Triangle first, then the longest unchecked; then the accounts with no channel to read
//   --check [metro|all]    read the due accounts' non-Graph channels through the existing finders (own site, Linktree or Beacons, Luma ICS,
//                          ma.to, venue and market pages, ICS feeds), write every dated find through the same pipeline and publish gate as the
//                          watch (validated or written validated: false with its hold), and stamp each channel's last check
//   --apply <file>         the sweep's proposals (roster rows, watch-list candidates, events with the quoted line that proves date and place):
//                          validated through ingest/lib/validate.js, merged, logged to data/sweeps/<date>.json and data/sweeps/log.md.
//                          Each event is written, merged into <id>, reproved (already on file: a note, never new provenance),
//                          unconfirmed (why) or rejected (why). The same file applied twice changes nothing the second time.
//   --rotation [YYYY-MM-DD] the five metros of the sweep's rotation for a day
//   --follow-list [metro|all] the handles the tray account follows, one a line (every Instagram row but dropped ones and placeholders)
//   --seed-mentions [--cache dir] one-off: the cached captions of the last 14 days (hashtag posts, picture reads) put the accounts they name
//                          popping up on the watch list as mention candidates (no network)
//   --merge-placeholders   every hyphenated key (a placeholder: no Instagram handle has a hyphen) whose name matches one proved row is
//                          merged into that row and removed; the rest are marked graph_readable: false, "no handle proved; key is a placeholder"
// Flags: --limit N (rows a plan prints, default 60), --accounts N (non-Triangle accounts a check reads, default ROSTER_ACCOUNTS_PER_RUN or 150),
// --dry (read and print, write nothing), --no-fetch (cache only), --from YYYY-MM-DD --to YYYY-MM-DD (the window of the events --check lists).
// The daily run (ingest/daily.js) runs `--check all` as its roster-check step, after watch and before ingest.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createFetcher } from "./lib/fetch.js";
import { createGeocoder } from "./lib/geocode.js";
import { processItems, finalize } from "./lib/pipeline.js";
import { isDuplicate } from "./lib/dedupe.js";
import { readEvents, writeEvents, eventId, asClassIfClass, keepEvent, endMs, KEEP_PAST_DAYS } from "./lib/write.js";
import { validated, refusedSite } from "./lib/validated.js";
import { VFIELDS } from "./lib/validate.js";
import { hostItems, popupHandles } from "./lib/hashtags.js";
import { hasMatcha } from "./adapters/mato.js";
import { findCity, loadCities } from "./lib/cities.js";
import { acquire, waitFor } from "./lib/runlock.js";
import * as wlib from "./lib/watchlist.js";
import * as ownsites from "./lib/sites/ownsites.js";
import * as linktree from "./lib/sites/linktree.js";
import * as markets from "./lib/sites/markets.js";
import icsAdapter from "./adapters/ics.js";
import matoAdapter from "./adapters/mato.js";
import websiteAdapter from "./adapters/website.js";
import * as R from "./lib/roster.js";
import { readSeries, writeSeries, weeklyRule, seriesRow, mergeStands, seriesBlocked, SERIES_PATH } from "./lib/series.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODEL_KEYS = ["CLAUDE_API_KEY", "ANTHROPIC_API_KEY"];
const rd = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };
const say = (m) => console.log(m);

// No model in this file, ever (owner's rule for the daily run, kept here for standalone runs too): the pipeline's model helper stays off.
export function noModel(env = process.env) { for (const k of MODEL_KEYS) delete env[k]; env.MATCHA_NO_MODEL = "1"; return env; }

// The fetcher every read goes through: robots.txt and one request a second per host (ingest/lib/fetch.js), and a refusal for every Meta
// and TikTok host before any request is made.
export function guardFetcher(fetcher) {
  const refuse = { ok: false, status: 0, text: "", blocked: true, fromCache: false, error: "Meta or TikTok host: never opened" };
  return {
    ...fetcher,
    get: (url, opts) => (R.forbidden(url) ? Promise.resolve(refuse) : fetcher.get(url, opts)),
    allowed: (url) => (R.forbidden(url) ? Promise.resolve(false) : fetcher.allowed(url)),
  };
}

export function loadRoster(file = R.FILE) {
  return rd(file, null) || { note: "The pop-up roster: one row per account behind pop-ups, checked daily through every allowed channel (docs/ROSTER.md). Written by ingest/roster.js.", updated: null, accounts: [] };
}
export function saveRoster(roster, { file = R.FILE, now = new Date() } = {}) {
  roster.updated = new Date(now).toISOString();
  const counts = {};
  for (const r of roster.accounts) { const k = `${r.metro}`; counts[k] = counts[k] || {}; counts[k][r.status] = (counts[k][r.status] || 0) + 1; }
  roster.counts = counts;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(roster, null, 1) + "\n");
}

let CITIES = null;
const placeOf = (city, state) => { try { CITIES = CITIES || loadCities(); const c = findCity(city, state, CITIES); return c && c.lat != null ? { lat: c.lat, lng: c.lng } : null; } catch { return null; } };

// Everything sync reads, from the files.
export function inputs() {
  return {
    watchlist: rd("data/watchlist.json", { accounts: [] }).accounts || [],
    hosts: wlib.loadHosts(),
    sources: rd("data/sources.json", []),
    socials: rd("data/brand-socials.json", { brands: [] }).brands || [],
    events: readEvents(),
    placeOf,
  };
}

// ---- --check --------------------------------------------------------------------------------------------------------------------------
const OWNSITES_STATE = ownsites.STATE_FILE; // shared with npm run discover, so both see each other's reads of a host
const FINDER_OF = { ownsite: "ownsites", linktree: "linktree", beacons: "beacons", luma: "ics", mato: "mato", venue_page: "website", market_page: "markets", ics: "ics" };

// The source a row's finds are written under: its data/sources.json record, else the pseudo source the watch uses for the account
// (id = the handle's slug), so a page read here and a Graph read there give the same event ids.
export function baseSource(row, srcById) {
  const real = row.source_id && srcById.get(row.source_id);
  if (real) return { ...real, _real: true };
  return { id: R.sourceIdFor(row.platform === "web" ? null : row.handle, row.name), brand: row.name || row.handle, home_city: row.city || "", home_state: row.state || "", website: null, instagram: row.platform === "instagram" ? row.handle : null, tiktok: null, schedule_url: null, schedule_kind: "manual", adapter: "manual", active: true, kind: row.kind === "brand" ? "popup" : "venue", category: "matcha" };
}

// One channel of one row -> {items, status, leads, candidates}. Page and feed items are marked as the finder's (they print the date; a
// relative day on them is held by the gate) and as explicit-date readings (noRelative).
export async function readChannel(ch, row, src, ctx) {
  const { fetcher, now, existing = [], sources = [] } = ctx;
  const finder = FINDER_OF[ch.type];
  const mark = (items) => items.filter(Boolean).map((r) => ({ ...r, validation: "finder", noRelative: true }));
  try {
    if (ch.type === "ownsite") {
      const s = { ...src, website: ch.url, schedule_url: null, active: true };
      const r = await ownsites.discover({ fetcher, now, sources: [s], watchlist: [], beaconsSites: {}, perRun: 1, minAgeHours: 0, stateFile: ctx.ownsitesState || OWNSITES_STATE, persist: !ctx.dry, series: [] });
      const st = r.stats || {};
      const host = R.hostOf(ch.url);
      const rec = ownsites.loadState(ctx.ownsitesState || OWNSITES_STATE).hosts[host] || {};
      const status = st.skipped ? `skipped: ${st.skipped}` : (st.skippedHosts || []).length ? st.skippedHosts.join("; ") : rec.status ? `HTTP ${rec.status}` : `ok, ${st.pages || 0} pages, ${r.items.length} dated lines`;
      return { items: mark(r.items), status, leads: r.leads || [], finder };
    }
    if (ch.type === "linktree" || ch.type === "beacons") {
      const s = { ...src, website: ch.url, schedule_url: null, active: true };
      const r = await linktree.discover({ fetcher, now, sources: [s] });
      const st = r.stats || {};
      const status = st.skipped ? `skipped: ${st.skipped}` : (st.skippedHosts || []).length ? st.skippedHosts.join("; ") : `ok, ${st.pages || 0} page, ${r.items.length} dated lines, ${(r.leads || []).length} schedule links`;
      return { items: mark(r.items), status, leads: r.leads || [], finder: ch.type };
    }
    if (ch.type === "market_page") {
      const m = { id: `roster-${row.handle}`, name: row.name || row.handle, city: row.city || "", state: row.state || "", address: row.address || "", pages: [ch.url] };
      const r = await markets.discover({ fetcher, now, sources, markets: [m], existing });
      const st = r.stats || {};
      const status = (st.skippedHosts || []).length ? st.skippedHosts.join("; ") : `ok, ${st.pages || 0} pages, ${r.items.length} matcha items, ${st.vendors || 0} vendors named`;
      return { items: r.items, status, candidates: r.candidates || [], finder, credited: true };
    }
    const url = ch.type === "luma" ? ch.ics : ch.url;
    const s = { ...src, schedule_url: url, schedule_kind: ch.type === "venue_page" ? "website" : ch.type === "mato" ? "website" : "ics", adapter: ch.type === "mato" ? "mato" : ch.type === "venue_page" ? "website" : "ics" };
    const ad = ch.type === "mato" ? matoAdapter : ch.type === "venue_page" ? websiteAdapter : icsAdapter;
    const items = await ad.fetch(s, { fetcher, now, env: process.env });
    return { items: mark(items), status: `ok, ${items.length} dated items`, finder };
  } catch (e) {
    return { items: [], status: `failed: ${String(e.message || e).slice(0, 120)}`, finder };
  }
}

// runCheck(roster, opts) -> {checked, channels: {status: n}, events: [{row, event, isNew}], candidates: n}. Writes data/events.json
// (through finalize), data/watchlist.json (only when a host page names a new brand handle) and updates the rows in memory.
export async function runCheck(roster, { metro = "all", now = new Date(), dry = false, noFetch = false, accounts = 150, fetcher = null, geocoder = null, sources = rd("data/sources.json", []), ownsitesState = OWNSITES_STATE, log = say } = {}) {
  const p = R.plan(roster, { metro, now });
  const tri = p.due.filter((r) => r.metro === "triangle"), rest = p.due.filter((r) => r.metro !== "triangle");
  const due = [...tri, ...rest.slice(0, Math.max(0, accounts))];
  fetcher = fetcher || guardFetcher(createFetcher({ noFetch }));
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const existing = readEvents();
  const wl = dry ? { accounts: [] } : wlib.load();
  const known = new Set([...wl.accounts.map((a) => a.handle.toLowerCase()), ...sources.map((s) => String(s.instagram || "").toLowerCase()).filter(Boolean)]);
  const names = new Map(wl.accounts.filter((a) => a.name).map((a) => [a.handle.toLowerCase(), a.name]));
  const brands = wlib.matchaBrandIndex({ accounts: (dry ? wlib.load() : wl).accounts, sources, roster: roster.accounts || [] });
  const ctx = { fetcher, now, dry, existing, sources, ownsitesState };
  const all = [], byRow = new Map(), chStats = {};
  let candidates = 0;
  const stamp = new Date(now).toISOString();
  for (const row of due) {
    const base = baseSource(row, srcById);
    // A host, market, venue or organizer (Triangle fix 3: organizers too): its lines are credited to the brand they name, never to itself.
    const host = row.kind !== "brand";
    const mine = [];
    for (const ch of R.readable(row)) {
      const r = await readChannel(ch, row, base, ctx);
      const c = row.channels[ch.key];
      c.last_checked = stamp;
      c.last_status = r.status;
      const key = r.status.startsWith("ok") ? "answered" : /robots|never opened/.test(r.status) ? "blocked" : r.status.startsWith("skipped") ? "skipped" : "failed";
      chStats[key] = (chStats[key] || 0) + 1;
      // A Linktree or Beacons page's schedule links become channels of the row (a Luma calendar, an ma.to venue, an Eventbrite organizer).
      for (const l of r.leads || []) { const lc = R.channelOf(l.url); if (lc && ["luma", "mato", "eventbrite"].includes(lc.type)) R.addChannel(row, lc, `${ch.type} ${ch.url}`); }
      // Vendors a market page names with no date: watch-list candidates through the existing path.
      for (const cand of r.candidates || []) if (!dry && cand.handle && wlib.addCandidate(wl, { handle: cand.handle, found_via: "search", found_from: `market page ${ch.url}`, notes: cand.evidence }, now)) candidates++;
      let groups;
      if (r.credited) groups = r.items.map((raw) => ({ raw, source: raw.source_hint || base }));
      else if (host) {
        const acc = { handle: row.handle, name: row.name, city: row.city, state: row.state, address: row.address || null };
        const hi = hostItems(acc, r.items, { known, names, brands });
        groups = hi.items.map((it) => ({ raw: { ...it.raw, validation: "finder", noRelative: true }, source: it.source, who: it.who }));
        for (const it of hi.items) if (!dry && it.who?.candidate && wlib.addCandidate(wl, { handle: it.who.candidate.handle, found_via: "mention", found_from: `@${row.handle}`, notes: String(it.raw.text || "").slice(0, 160) }, now)) candidates++;
      } else {
        // A brand with a record in data/sources.json is a matcha brand record; any other account's page line must say matcha (or the account does).
        const matchaRow = base._real || hasMatcha(`${row.name} ${row.handle}`);
        groups = r.items.filter((raw) => matchaRow || hasMatcha(raw.text)).map((raw) => ({ raw, source: { ...base, adapter: r.finder } }));
      }
      for (const g of groups) {
        const { candidates: cs } = await processItems([g.raw], g.source, { now, handle: g.source.instagram || null });
        for (const c0 of cs) { const c = { ...asClassIfClass(c0), _site: r.finder }; c.id = eventId(c); mine.push(c); }
      }
    }
    byRow.set(row, mine);
    all.push(...mine);
    log(`  @${row.handle.padEnd(28)} ${row.kind.padEnd(7)} ${R.readable(row).map((c) => `${c.key}: ${row.channels[c.key].last_status}`).join(" | ")}${mine.length ? ` -> ${mine.length} dated` : ""}`);
  }
  const before = new Set(existing.map((e) => e.id));
  let merged = { events: existing, stats: {} };
  if (all.length) ({ merged } = await finalize(all, { now, geocoder: geocoder || createGeocoder({ noFetch }), fetcher: null, liveSourceIds: [], dry, sourceIds: null }));
  const byId = new Map(merged.events.map((e) => [e.id, e]));
  const events = [];
  for (const [row, mine] of byRow) {
    // A find the writer merged into an event it already had (same source and day, another id) is that event.
    const slot = new Set(mine.map((c) => `${c.source_id}|${String(c.start).slice(0, 10)}`));
    const merged2 = merged.events.filter((e) => slot.has(`${e.source_id}|${String(e.start).slice(0, 10)}`) && e.last_seen && Date.parse(e.last_seen) >= new Date(now).getTime() - 60e3).map((e) => e.id);
    const ids = [...new Set([...mine.map((c) => c.id), ...merged2])].filter((id) => byId.has(id));
    const fresh = ids.filter((id) => !before.has(id));
    row.events_found = (row.events_found || 0) + fresh.length;
    for (const id of ids) {
      const e = byId.get(id);
      const d = String(e.start).slice(0, 10);
      if (!row.last_event_found || d > row.last_event_found) row.last_event_found = d;
      events.push({ row: row.handle, event: e, isNew: !before.has(id) });
    }
  }
  if (!dry && candidates) wlib.save(wl, { now });
  // Finds the writer did not keep (long past, a better source's copy, the junk rules): counted, so a report never hides them.
  const kept = new Set(events.map((x) => `${x.event.source_id}|${String(x.event.start).slice(0, 10)}`));
  const unwritten = all.filter((c) => !byId.has(c.id) && !kept.has(`${c.source_id}|${String(c.start).slice(0, 10)}`)).map((c) => ({ start: c.start, title: c.title, source_id: c.source_id, via: c._site, past: Date.parse(c.end || c.start) < new Date(now).getTime() }));
  return { checked: due.length, dueTotal: p.due.length, channels: chStats, events, candidates, unwritten, written: !dry && all.length > 0 };
}

export function eventLine(x) {
  const e = x.event;
  const v = validated(e) ? "validated" : `unconfirmed (${e.hold || "no validator"})`;
  const proof = e.validated_quote || String(e.source_text || e.description || e.title || "").replace(/\s+/g, " ").slice(0, 140);
  return `  ${String(e.start).slice(0, 16).replace("T", " ")}  ${e.brand || "?"}: ${e.title || ""} @ ${[e.venue, e.city].filter(Boolean).join(", ")}  [${v}, via ${e.via || "?"}${x.isNew ? ", new" : ""}]  proof: "${proof}" (${e.validated_from || e.source_url})`;
}

// ---- --apply --------------------------------------------------------------------------------------------------------------------------
const ET = (d) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, at: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ET` }; };

// One proposed event -> a candidate written through the pipeline, its validation from validate.js (a hand entry with a cited page is
// "manual"; a pasted social post is held), and held instead when the quoted line does not print the day or name the place. Returns
// {candidate} or {rejected: reason} when nothing can be written (no date, no state: the writer has nowhere to put it).
export async function eventCandidate(ev, { sources = [], roster = null, now = new Date() } = {}) {
  const start = String(ev.start || "");
  if (!/^\d{4}-\d{2}-\d{2}/.test(start) || Number.isNaN(Date.parse(start))) return { rejected: "no start date" };
  if (!ev.state) return { rejected: "no state" };
  const url = ev.validated_from || ev.source_url;
  const handle = R.keyOf(ev.handle);
  const real = sources.find((s) => handle && String(s.instagram || "").toLowerCase() === handle) || null;
  const row = roster && handle ? roster.accounts.find((r) => r.handle === handle) : null;
  const src = real || { id: R.sourceIdFor(handle || null, ev.brand), brand: ev.brand || row?.name || handle, home_city: ev.city || "", home_state: ev.state || "", website: null, instagram: handle || null, tiktok: null, schedule_url: null, schedule_kind: "manual", adapter: "manual", active: true, kind: "popup", category: "matcha" };
  const title = ev.title || `${ev.brand || src.brand}${ev.venue ? ` at ${ev.venue}` : ""}`;
  const raw = { source_url: url, text: `${title}. ${ev.quote || ""}`.trim(), manual: true, noRelative: true, handle: handle || null, evidence: [ev.source_url, ev.validated_from].filter(Boolean), hints: { start, end: ev.end || null, title, venue: ev.venue || null, address: ev.address || null, city: ev.city || null, state: ev.state || null, ...(ev.tz ? { tz: ev.tz } : {}) } };
  const { candidates } = await processItems([raw], src, { now, handle: handle || null });
  const c0 = candidates.find((c) => String(c.start).slice(0, 10) === start.slice(0, 10)) || candidates[0];
  if (!c0) return { rejected: "the extractor made no event of it" };
  const c = { ...c0, brand: ev.brand || c0.brand, extracted_by: "sweep", _site: "sweep" };
  const why = R.quoteProof(ev);
  if (why) { for (const k of VFIELDS) delete c[k]; c.hold = why; }
  else if (c.validated_by) c.validated_quote = String(ev.quote).replace(/\s+/g, " ").trim().slice(0, 80);
  if (ev.quote) c.source_text = String(ev.quote).slice(0, 400);
  c.id = eventId(c);
  return { candidate: c };
}

// A proposed event with a weekly rule instead of a date ({weekly: {weekdays, hours}}, no start) -> {row}, a row of data/series.json, or
// {why}. The rule, the hours and the place are read from the quoted line, never from the file's own fields: the line must print the
// weekdays the file names and the place, and the page must be the brand's own (its website or its own-site channel), since a guide or a
// post that says "Mondays at X" is not the brand's schedule. No event is made here; the dates come from the series expansion.
const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function weeklySeries(ev, { sources = [], roster = null, now = new Date() } = {}) {
  if (!ev.state || !ev.city) return { why: "no city or state" };
  const url = String(ev.validated_from || ev.source_url || "");
  const host = R.hostOf(url);
  if (!host || R.forbidden(url)) return { why: "no page of the brand's own is cited" };
  const handle = R.keyOf(ev.handle);
  const real = sources.find((s) => handle && String(s.instagram || "").toLowerCase() === handle) || null;
  const row = roster && handle ? roster.accounts.find((r) => r.handle === handle) : null;
  const filed = !real && row?.source_id ? sources.find((s) => s.id === row.source_id) : null;
  const src = real || filed;
  const own = new Set([src?.website, ...Object.entries(row?.channels || {}).filter(([k]) => R.channelType(k) === "ownsite").map(([, c]) => c?.url)].filter(Boolean).map((u) => R.hostOf(u)));
  if (!own.has(host)) return { why: `a weekly rule counts only from the brand's own page; ${host} is not on file as its site` };
  const quote = String(ev.quote || "").replace(/\s+/g, " ").trim();
  const rule = weeklyRule(quote, { listed: true });
  if (!rule) return { why: "the quoted line does not print one every-week rule" };
  const asked = (ev.weekly.weekdays || []).map((d) => (typeof d === "number" ? d : WEEK.indexOf(String(d).slice(0, 3).toLowerCase()))).sort((a, b) => a - b);
  if (asked.length && asked.join() !== rule.weekdays.join()) return { why: "the quoted line prints other weekdays than the file names" };
  // The place test is quoteProof's; it also asks for the day, so it is given one, and only the place is left to fail.
  const place = R.quoteProof({ ...ev, start: "2027-01-06", quote: `${quote} 2027-01-06` });
  if (place) return { why: place };
  const venue = ev.venue && ev.venue !== ev.address ? ev.venue : "";
  const source = { ...(src || {}), id: src?.id || R.sourceIdFor(handle || null, ev.brand), brand: ev.brand || src?.brand || row?.name || handle, instagram: src?.instagram || (row?.platform === "instagram" ? handle : null), home_city: ev.city, home_state: ev.state };
  return { row: seriesRow({ weekdays: rule.weekdays, start_time: rule.start_time, end_time: rule.end_time, venue, address: ev.address || "", city: ev.city, state: ev.state, zip: ev.zip || null, quote, menu: Array.isArray(ev.menu) ? ev.menu : [] }, source, url, now) };
}

// An event already on file that a proposed event is: the same id, the same source and day and place, or the same brand, start day and
// venue (or street address). -> the event on file, or null.
const normWords = (s) => String(s || "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();
const dayOf = (s) => String(s || "").slice(0, 10);
const placeKey = (e) => normWords(e.venue || e.address);
const samePlace = (a, b) => { const x = placeKey(a), y = placeKey(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
export function onFile(c, events) {
  return events.find((e) => e.id === c.id)
    || events.find((e) => e.source_id === c.source_id && dayOf(e.start) === dayOf(c.start) && samePlace(e, c))
    || events.find((e) => normWords(e.brand) && normWords(e.brand) === normWords(c.brand) && dayOf(e.start) === dayOf(c.start) && samePlace(e, c))
    || null;
}

// What a re-proof may add to an event on file: a note {on, source_url, quote} in `reproved`, the fields that were empty, and the sweep's
// validation when the event on file has none. Its provenance (via, validated_by, validated_from, validated_quote, source_url,
// source_text, description, extracted_by, evidence) is never replaced. -> {patch: {field: value}, note, filled: [field]} (patch empty
// when nothing would change).
const FILLABLE = ["end", "title", "zip", "handle", "price", "hours"];
export function reproof(e, c, ev, { day }) {
  const patch = {}, filled = [];
  for (const k of FILLABLE) {
    if (k === "end" && e.all_day) continue;
    const v = c[k];
    if (v != null && v !== "" && (e[k] == null || e[k] === "")) { patch[k] = v; filled.push(k); }
  }
  if ((!Array.isArray(e.menu) || !e.menu.length) && Array.isArray(c.menu) && c.menu.length) { patch.menu = c.menu; filled.push("menu"); }
  const proved = !c.hold && !!c.validated_by;
  if (proved && !validated(e) && !e.validated_by) {
    for (const k of VFIELDS) if (c[k] != null) patch[k] = c[k];
    patch.hold = null;
    filled.push("validation");
  }
  const url = String(c.validated_from || c.source_url || "").split("#")[0];
  const quote = String(ev.quote || "").replace(/\s+/g, " ").trim().slice(0, 200);
  // The event's own proof (the page and the words it was written from) is not a re-proof of itself.
  const own = [e.validated_from, e.source_url].some((u) => String(u || "").split("#")[0] === url) && [e.source_text, e.validated_quote].some((t) => t && String(t).replace(/\s+/g, " ").trim().startsWith(quote.slice(0, 60)));
  let note = null;
  if (proved && url && quote && !own) {
    const list = Array.isArray(e.reproved) ? e.reproved : [];
    if (!list.some((r) => r.on === day && r.source_url === url && r.quote === quote)) { note = { on: day, source_url: url, quote }; patch.reproved = [...list, note].slice(-10); }
  }
  return { patch, note, filled };
}

// Why the writer kept no record of a candidate (for "rejected (why)").
function notKeptWhy(c, merged, now) {
  if (new Date(now).getTime() - endMs(c) > KEEP_PAST_DAYS * 86400000) return `ended more than ${KEEP_PAST_DAYS} days ago`;
  if (refusedSite(c.source_url)) return "its page is on a site whose terms forbid automated reading (docs/LANES.md): cite the brand's own account or the venue's page";
  if (!keepEvent(c)) return "the writer's noise rules (no matcha signal, a generic title or no state)";
  const h = (merged.held || []).find((x) => x.event?.id === c.id);
  if (h) return `held by the publish gate: ${h.reason}`;
  return "the writer kept no record of it";
}

// The record a candidate the writer did not keep under its own id was folded into: an event written or touched this run with the same
// source and day, or the same brand, day and place.
function mergedInto(c, events, nowIso) {
  const sameDay = events.filter((e) => dayOf(e.start) === dayOf(c.start));
  return sameDay.find((e) => e.source_id === c.source_id && e.last_seen === nowIso)
    || sameDay.find((e) => normWords(e.brand) === normWords(c.brand) && (samePlace(e, c) || (normWords(e.city) && normWords(e.city) === normWords(c.city))) && e.last_seen === nowIso)
    || sameDay.find((e) => normWords(e.brand) === normWords(c.brand) && samePlace(e, c))
    || null;
}

export async function runApply(file, { now = new Date(), dry = false, geocoder = null, log = say, lockRoot = ROOT, wait = {}, seriesFile = SERIES_PATH } = {}) {
  const input = rd(file, null);
  if (!input || typeof input !== "object") throw new Error(`${file}: not a JSON object`);
  let release = () => {};
  if (!dry && process.env.MATCHA_DAILY_CHILD !== "1") {
    // One writer at a time (ingest/lib/runlock.js): wait for a running hourly watch (five minutes, as the daily run does) and for a running
    // daily run (up to an hour); then hold the daily lock, so the hourly watch skips while this writes.
    const w = await waitFor(lockRoot, "watch", { log: (m) => log(`lock: ${m}`), ...wait });
    if (w) log(`lock: the watch run is still going after 5 minutes (pid ${w.pid}); going on, as the daily run does`);
    const d = await waitFor(lockRoot, "daily", { maxMs: 60 * 60e3, log: (m) => log(`lock: ${m}`), ...wait });
    if (d) throw new Error(`the daily run still holds the lock after an hour (pid ${d.pid}); nothing applied, try again after it`);
    release = acquire(lockRoot, "daily");
  }
  try {
    const t = ET(new Date(now));
    const nowIso = new Date(now).toISOString();
    const roster = loadRoster();
    const inp = inputs();
    R.sync(roster, { ...inp, now });
    // Rows: merged by handle, the channel types the file names kept, rows with a quoted proof from a source page marked checked.
    const rows = R.mergeRows(roster, input.roster || [], { now, placeOf, events: input.events || [], checkedOn: t.day });
    // New Instagram handles (rows and the file's candidates) join the watch list as candidates, through the watch list's own path.
    const wl = wlib.load();
    const addedCands = [];
    const cand = (c) => { const a = wlib.addCandidate(wl, { handle: c.handle, found_via: "sweep", found_from: c.found_from || "sweep", notes: String(c.notes || "").slice(0, 160) }, now); if (a) addedCands.push(a.handle); };
    for (const h of rows.added) { const r = roster.accounts.find((x) => x.handle === h); if (r && r.platform === "instagram") cand({ handle: h, found_from: r.found_from, notes: `${r.kind}${r.kind !== "brand" ? `: ${r.name}` : ""}; ${r.notes || ""}` }); }
    for (const c of input.candidates || []) if (c && c.handle && /^[A-Za-z0-9._]{2,30}$/.test(R.keyOf(c.handle))) cand(c);
    // Events: an event already on file (same id, or the same brand, start day and venue) is reproved: a note and its empty fields, never
    // new provenance. One the writer would fold into an event on file (ingest/lib/dedupe.js isDuplicate: same brand and day, same street,
    // or the same place within 200 m) is merged into it the same way, so the record on file keeps its own provenance and a second apply
    // finds nothing new. Every other one goes through the writer.
    const geo = geocoder || createGeocoder({});
    const results = [], cands = [], patches = new Map();
    const seriesList = readSeries(seriesFile);
    let seriesTouched = false;
    const addNote = (e, c, ev) => {
      if (c.hold) return { changed: false, what: "" };
      const p = reproof({ ...e, ...(patches.get(e.id) || {}) }, c, ev, { day: t.day });
      const changed = Object.keys(p.patch).length > 0;
      if (changed) patches.set(e.id, { ...(patches.get(e.id) || {}), ...p.patch });
      return { changed, what: [p.note ? `note from ${p.note.source_url}` : null, p.filled.length ? `filled ${p.filled.join(", ")}` : null].filter(Boolean).join("; ") };
    };
    for (const ev of input.events || []) {
      if (ev.weekly && !ev.start) {
        const w = weeklySeries(ev, { sources: inp.sources, roster, now });
        if (!w.row) { results.push({ ...ev, result: "rejected", why: w.why, changed: false }); continue; }
        const m = mergeStands(seriesList, [w.row]);
        const changed = m.added.length + m.confirmed.length > 0;
        seriesTouched = seriesTouched || changed;
        const why = m.added.length ? "a new weekly row; its dates are held until a source prints them" : m.confirmed.length ? "on file, confirmed again today" : seriesBlocked(w.row) ? "dropped by hand in data/overrides.json" : "already on file, nothing new";
        results.push({ ...ev, series_id: m.added[0]?.id || m.confirmed[0] || w.row.id, result: "series", why, changed });
        continue;
      }
      const r = await eventCandidate(ev, { sources: inp.sources, roster, now });
      if (r.rejected) { results.push({ ...ev, result: "rejected", why: r.rejected, changed: false }); continue; }
      const c = r.candidate;
      const e = onFile(c, inp.events);
      if (e) {
        if (c.hold) { results.push({ ...ev, id: e.id, result: "unconfirmed", why: `matches ${e.id} on file, which is kept as it is; this quote does not prove it again: ${c.hold}`, changed: false }); continue; }
        const a = addNote(e, c, ev);
        results.push({ ...ev, id: e.id, result: "reproved", why: a.changed ? a.what : "already on file, nothing new", changed: a.changed });
        continue;
      }
      const placed = c.lat != null ? c : await geo.geocode({ ...c });
      const dup = inp.events.find((x) => { try { return isDuplicate({ ...placed, id: c.id }, x); } catch { return false; } });
      if (dup) {
        const a = addNote(dup, c, ev);
        results.push({ ...ev, id: c.id, into: dup.id, result: "merged", why: a.changed ? a.what : c.hold ? `kept as it is on file; this quote does not prove it: ${c.hold}` : "already on file, nothing new", changed: a.changed });
        continue;
      }
      cands.push(c);
      results.push({ ...ev, id: c.id, hold: c.hold || null });
    }
    const before = new Set(inp.events.map((x) => x.id));
    let merged = { events: inp.events, held: [] };
    if (cands.length) ({ merged } = await finalize(cands, { now, geocoder: geo, fetcher: null, liveSourceIds: [], dry, sourceIds: null }));
    const byId = new Map(merged.events.map((e) => [e.id, e]));
    const credit = (handle, e) => {
      const row = roster.accounts.find((x) => x.handle === R.keyOf(handle));
      if (row) { row.events_found = (row.events_found || 0) + 1; const d = dayOf(e.start); if (!row.last_event_found || d > row.last_event_found) row.last_event_found = d; }
    };
    for (const r of results) {
      if (r.result) continue;
      const c = cands.find((x) => x.id === r.id);
      const e = byId.get(r.id);
      if (e) {
        r.result = validated(e) ? "written" : "unconfirmed";
        if (!validated(e)) r.why = e.hold || r.hold || "no validator";
        r.changed = true;
        if (!before.has(e.id)) credit(r.handle, e);
        continue;
      }
      const into = c && mergedInto(c, merged.events, nowIso);
      if (into) { r.result = "merged"; r.into = into.id; r.why = "folded by the writer"; r.changed = true; if (!before.has(into.id)) credit(r.handle, into); continue; }
      r.result = "rejected";
      r.why = c ? notKeptWhy(c, merged, now) : "the writer kept no record of it";
      r.changed = false;
    }
    // Re-proofs are written onto the events on file (after the writer, so they land on its output).
    if (patches.size) {
      const evs = dry ? merged.events : readEvents();
      let n = 0;
      for (const e of evs) {
        const p = patches.get(e.id);
        if (!p) continue;
        for (const [k, v] of Object.entries(p)) { if (v === null) delete e[k]; else e[k] = v; }
        n++;
      }
      if (!dry && n) writeEvents(evs, { now });
    }
    if (seriesTouched && !dry) writeSeries(seriesList, seriesFile);
    const n = (k) => results.filter((r) => r.result === k).length;
    for (const m of rows.placeholders || []) log(`placeholder ${m.from} merged into ${m.into} (matched by ${m.by})`);
    const changed = rows.added.length + rows.updated.length + rows.checked.length + (rows.placeholders || []).length + addedCands.length + results.filter((r) => r.changed).length > 0;
    const summary = { at: t.at, metros: input.metros || [], checked: (input.checked || []).length, newAccounts: rows.added.length, candidates: addedCands.length, written: n("written"), merged: n("merged"), reproved: n("reproved"), unconfirmed: n("unconfirmed"), rejected: n("rejected"), series: n("series"), unchanged: !changed };
    const run = { at: nowIso, file: path.basename(file), ...summary, roster: rows, watchlist_candidates: addedCands, events: results, holes: input.holes || [] };
    // A file applied before changes nothing: nothing is written, not even the sweep log.
    if (!dry && changed) {
      saveRoster(roster, { now });
      if (addedCands.length) wlib.save(wl, { now });
      fs.mkdirSync(R.SWEEP_DIR, { recursive: true });
      const f = path.join(R.SWEEP_DIR, `${t.day}.json`);
      const prev = rd(f, { date: t.day, runs: [] });
      prev.runs.push(run);
      fs.writeFileSync(f, JSON.stringify(prev, null, 1) + "\n");
      const logText = fs.existsSync(R.SWEEP_LOG) ? fs.readFileSync(R.SWEEP_LOG, "utf8") : "# Roster sweeps\n\nOne line per `node ingest/roster.js --apply` run (docs/ROSTER.md).\n\n";
      fs.writeFileSync(R.SWEEP_LOG, (logText.endsWith("\n") ? logText : logText + "\n") + R.logLine(summary) + "\n");
    }
    return { summary, run };
  } finally { release(); }
}

// --merge-placeholders: merge every placeholder of the roster file into the one proved row its name matches, mark the rest, write the
// file. No sync: the file as it is (the next --check or --apply syncs, and merged_keys keeps the placeholders from coming back).
export function runMergePlaceholders({ now = new Date(), dry = false, file = R.FILE, roster = null } = {}) {
  const ro = roster || loadRoster(file);
  const res = R.mergePlaceholders(ro, { now, mark: true });
  if (!dry) saveRoster(ro, { file, now });
  return { ...res, roster: ro };
}

// One printed line per event of an apply (the outcomes: written, merged into <id>, reproved, unconfirmed (why), rejected (why)).
export function applyLine(e) {
  if (e.result === "series") return `  series      ${weeklyRule(e.quote, { listed: true })?.weekdays.map((d) => WEEK[d]).join(", ") || "weekly"} ${e.brand || "?"} @ ${e.venue || e.address || e.city} -> ${e.series_id} (${e.why})`;
  const what = `${e.start || (e.weekly ? "weekly" : "?")} ${e.brand || "?"} @ ${e.venue || e.city || "?"}`;
  if (e.result === "written") return `  written     ${what} -> ${e.id}`;
  if (e.result === "merged") return `  merged      ${what} into ${e.into} (${e.why})`;
  if (e.result === "reproved") return `  reproved    ${what} = ${e.id} (${e.why})`;
  return `  ${String(e.result).padEnd(11)} ${what} (${e.why || e.hold || "no reason given"})`;
}

// ---- main -----------------------------------------------------------------------------------------------------------------------------
// ---- --seed-mentions (Triangle fix 1, 2026-12-12) -------------------------------------------------------------------------------------
// One-off replay: the captions cached in the last 14 days (.cache/hashtag-posts.jsonl from the hashtag harvest, .cache/ocr-posts.jsonl from the
// account and hashtag picture reads) go through the "X is popping up" rule (hashtags.js popupHandles), and the accounts they name join the watch
// list as mention candidates (watchlist.js addPopupMentions), due for a Graph read on the next watch. No network, no Graph call: cache files only.
export const SEED_DAYS = 14;
export function readJsonl(file) { try { return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return null; } }
export function seedMentions({ cacheDir = ".cache", now = new Date(), wl = wlib.load(), cap = 200 } = {}) {
  const cut = new Date(now).getTime() - SEED_DAYS * 86400e3;
  const tags = readJsonl(path.join(cacheDir, "hashtag-posts.jsonl")), pics = readJsonl(path.join(cacheDir, "ocr-posts.jsonl"));
  if (!tags && !pics) return { readable: false, posts: 0, finds: [], added: [], skipped: 0 };
  const known = new Set(wl.accounts.map((a) => a.handle.toLowerCase()));
  const posts = new Map(); // permalink -> {caption, bare, poster, ocr}
  for (const r of tags || []) if (r.permalink && Date.parse(r.at || r.timestamp) >= cut) posts.set(r.permalink, { caption: r.caption, bare: true, poster: null, ocr: "" });
  for (const r of pics || []) {
    if (!r.permalink || !(Date.parse(r.timestamp || r.at) >= cut)) continue;
    const p = posts.get(r.permalink) || { caption: r.caption, bare: String(r.from || "").startsWith("tag:"), poster: r.handle ? String(r.handle).toLowerCase() : null, ocr: "" };
    if (!p.poster && r.handle && !String(r.from || "").startsWith("tag:")) p.poster = String(r.handle).toLowerCase();
    p.ocr += " " + (r.reading?.text || "");
    posts.set(r.permalink, p);
  }
  const finds = [];
  for (const [permalink, p] of posts) {
    for (const m of popupHandles(p.caption, { bare: p.bare })) {
      if (m.handle === p.poster || known.has(m.handle)) continue;
      finds.push(wlib.popupFind(m, { text: p.caption, ocr: p.ocr, found_from: permalink, hasMatcha, tagMatcha: p.bare && /#\w*matcha/i.test(String(p.caption || "")) }));
    }
  }
  const { added, skipped } = wlib.addPopupMentions(wl, finds, { now, cap });
  return { readable: true, posts: posts.size, finds, added, skipped, wl };
}

const argOf = (argv, f, fb = null) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fb; };

async function main() {
  const argv = process.argv.slice(2);
  noModel();
  const now = new Date();
  const dry = argv.includes("--dry"), noFetch = argv.includes("--no-fetch");
  const limit = +argOf(argv, "--limit", 60);
  const metroArg = (f) => { const m = String(argOf(argv, f, "all")).toLowerCase(); if (m !== "all" && !R.METRO_IDS.includes(m) && !["other", "unknown"].includes(m)) { console.error(`unknown metro "${m}". Metros: all, ${R.METRO_IDS.join(", ")}, other, unknown`); process.exit(2); } return m; };
  if (argv.includes("--follow-list")) { // handles only, one a line: what the tray account follows (docs/STORY-MENTIONS.md)
    const metro = /^--/.test(argOf(argv, "--follow-list", "all") || "") ? "all" : metroArg("--follow-list");
    for (const h of R.followList(loadRoster(), metro)) console.log(h);
    return;
  }
  if (argv.includes("--rotation")) {
    const d = argOf(argv, "--rotation", ET(now).day);
    say(`sweep metros for ${d}: triangle (every day), ${R.rotation(d).join(", ")}`);
    return;
  }
  if (argv.includes("--apply")) {
    const file = argOf(argv, "--apply");
    if (!file) { console.error("--apply needs a JSON file"); process.exit(2); }
    const { summary, run } = await runApply(file, { now, dry });
    say(R.logLine(summary));
    for (const e of run.events) say(applyLine(e));
    if (summary.unchanged) say(`nothing changed: everything in ${path.basename(file)} is already on file; nothing written`);
    if (dry) say("(dry: nothing written)");
    return;
  }
  if (argv.includes("--seed-mentions")) {
    const cacheDir = argOf(argv, "--cache", ".cache");
    const r = seedMentions({ cacheDir, now });
    if (!r.readable) { say(`seed-mentions: no cached captions under ${cacheDir} (.cache/hashtag-posts.jsonl, .cache/ocr-posts.jsonl); nothing queued`); return; }
    say(`seed-mentions: ${r.posts} cached posts of the last ${SEED_DAYS} days, ${r.finds.length} accounts named popping up, ${r.added.length} queued for a Graph read${r.added.length ? ` (${r.added.map((h) => "@" + h).join(", ")})` : ""}, ${r.skipped} not queued`);
    for (const f of r.finds) say(`  @${f.handle.padEnd(28)} ${f.why.padEnd(9)} ${f.matcha ? "matcha" : "      "} ${f.found_from}  "${f.quote.slice(0, 90)}"`);
    if (dry) { say("(dry: nothing written)"); return; }
    if (r.added.length) {
      wlib.save(r.wl, { now });
      const roster = loadRoster();
      R.sync(roster, { ...inputs(), now });
      saveRoster(roster, { now });
      say(`wrote data/watchlist.json and ${R.FILE}`);
    }
    return;
  }
  const roster = loadRoster();
  const s = R.sync(roster, { ...inputs(), now });
  if (argv.includes("--merge-placeholders")) { // works on the file as it is; the sync above is not saved
    const res = runMergePlaceholders({ now, dry });
    for (const m of res.merged) say(`merged   ${m.from} -> ${m.into} (by ${m.by})`);
    for (const a of res.ambiguous) say(`left     ${a.key}: matches ${a.candidates.join(", ")}; more than one proved row, not merged`);
    say(`${res.merged.length} placeholders merged, ${res.ambiguous.length} ambiguous, ${res.marked.length} marked "${R.PLACEHOLDER_NOTE}"${dry ? " (dry: nothing written)" : ""}`);
    return;
  }
  if (argv.includes("--seed")) {
    if (!dry) saveRoster(roster, { now });
    const p = R.plan(roster, { metro: "all", now });
    say(`roster: ${roster.accounts.length} accounts (${s.added} new this sync); ${JSON.stringify(p.counts.byStatus)}; ${dry ? "dry, not written" : `wrote ${R.FILE}`}`);
    return;
  }
  if (argv.includes("--plan")) {
    const metro = metroArg("--plan");
    for (const l of R.planLines(R.plan(roster, { metro, now }), { metro, limit })) say(l);
    say("(plan: nothing fetched, nothing written)");
    return;
  }
  if (argv.includes("--check")) {
    const metro = metroArg("--check");
    let release = () => {};
    if (!dry && process.env.MATCHA_DAILY_CHILD !== "1") {
      const w = await waitFor(ROOT, "watch", { log: (m) => say(`lock: ${m}`) });
      if (w) say(`lock: the watch run is still going after 5 minutes (pid ${w.pid}); going on`);
      const d = await waitFor(ROOT, "daily", { maxMs: 60 * 60e3, log: (m) => say(`lock: ${m}`) });
      if (d) { console.error(`the daily run still holds the lock after an hour (pid ${d.pid}); nothing checked`); process.exit(3); }
      release = acquire(ROOT, "daily");
    }
    try {
      const accounts = +argOf(argv, "--accounts", process.env.ROSTER_ACCOUNTS_PER_RUN || 150);
      say(`roster check ${metro}${dry ? " (dry)" : ""}: reading due accounts' non-Graph channels (Triangle first, then up to ${accounts} more)`);
      const r = await runCheck(roster, { metro, now, dry, noFetch, accounts });
      const from = argOf(argv, "--from"), to = argOf(argv, "--to");
      const win = r.events.filter((x) => (!from || String(x.event.start).slice(0, 10) >= from) && (!to || String(x.event.start).slice(0, 10) <= to));
      const v = win.filter((x) => validated(x.event)).length;
      say(`\nroster check: ${r.checked} accounts checked (${r.dueTotal} were due); channels ${Object.entries(r.channels).map(([k, n]) => `${n} ${k}`).join(", ") || "none read"}; ${r.events.length} dated events from them${from || to ? `, ${win.length} in ${from || "..."} to ${to || "..."}` : ""}: ${v} validated, ${win.length - v} unconfirmed; ${r.candidates} new watch-list candidates`);
      for (const x of win.sort((a, b) => String(a.event.start).localeCompare(String(b.event.start)))) say(eventLine(x));
      if (r.unwritten.length) say(`${r.unwritten.length} dated finds not written (past, or the writer's rules dropped them): ${r.unwritten.slice(0, 12).map((u) => `${String(u.start).slice(0, 10)} ${u.title} (${u.via}${u.past ? ", past" : ""})`).join("; ")}`);
      if (!dry) { saveRoster(roster, { now }); say(`wrote ${R.FILE}${r.written ? " and data/events.json" : ""}`); } else say("(dry: nothing written)");
    } finally { release(); }
    return;
  }
  console.error("usage: node ingest/roster.js --seed | --plan [metro|all] | --check [metro|all] | --apply <file> | --seed-mentions [--cache dir] | --merge-placeholders | --rotation [YYYY-MM-DD] | --follow-list [metro|all]");
  process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error("roster crashed:", e); process.exit(1); });
