// node ingest/roster.js: the pop-up roster (docs/ROSTER.md), data/roster.json. No model, no Graph call, no Meta or TikTok host.
//   --seed                 sync the roster from the watch list, data/hosts.json, data/sources.json and the brand-socials records, and write it
//   --plan [metro|all]     today's check list: every active, quiet, candidate and unreadable account (dropped ones monthly) with its channels
//                          and when each was last checked, Triangle first, then the longest unchecked; then the accounts with no channel to read
//   --check [metro|all]    read the due accounts' non-Graph channels through the existing finders (own site, Linktree or Beacons, Luma ICS,
//                          ma.to, venue and market pages, ICS feeds), write every dated find through the same pipeline and publish gate as the
//                          watch (validated or written validated: false with its hold), and stamp each channel's last check
//   --apply <file>         the sweep's proposals (roster rows, watch-list candidates, events with the quoted line that proves date and place):
//                          validated through ingest/lib/validate.js, merged, logged to data/sweeps/<date>.json and data/sweeps/log.md
//   --rotation [YYYY-MM-DD] the five metros of the sweep's rotation for a day
// Flags: --limit N (rows a plan prints, default 60), --accounts N (non-Triangle accounts a check reads, default ROSTER_ACCOUNTS_PER_RUN or 150),
// --dry (read and print, write nothing), --no-fetch (cache only), --from YYYY-MM-DD --to YYYY-MM-DD (the window of the events --check lists).
// The daily run (ingest/daily.js) runs `--check all` as its roster-check step, after watch and before ingest.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createFetcher } from "./lib/fetch.js";
import { createGeocoder } from "./lib/geocode.js";
import { processItems, finalize } from "./lib/pipeline.js";
import { readEvents, eventId, asClassIfClass } from "./lib/write.js";
import { validated } from "./lib/validated.js";
import { VFIELDS } from "./lib/validate.js";
import { hostItems } from "./lib/hashtags.js";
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
  const ctx = { fetcher, now, dry, existing, sources, ownsitesState };
  const all = [], byRow = new Map(), chStats = {};
  let candidates = 0;
  const stamp = new Date(now).toISOString();
  for (const row of due) {
    const base = baseSource(row, srcById);
    const host = row.kind !== "brand" && row.kind !== "organizer";
    const mine = [];
    for (const ch of R.readable(row)) {
      const r = await readChannel(ch, row, base, ctx);
      const c = row.channels[ch.type];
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
        const hi = hostItems(acc, r.items, { known, names });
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
    log(`  @${row.handle.padEnd(28)} ${row.kind.padEnd(7)} ${R.readable(row).map((c) => `${c.type}: ${row.channels[c.type].last_status}`).join(" | ")}${mine.length ? ` -> ${mine.length} dated` : ""}`);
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

export async function runApply(file, { now = new Date(), dry = false, geocoder = null, log = say, lockRoot = ROOT, wait = {} } = {}) {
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
    const roster = loadRoster();
    const inp = inputs();
    R.sync(roster, { ...inp, now });
    const rows = R.mergeRows(roster, input.roster || [], { now, placeOf });
    // New Instagram handles (rows and the file's candidates) join the watch list as candidates, through the watch list's own path.
    const wl = wlib.load();
    const addedCands = [];
    const cand = (c) => { const a = wlib.addCandidate(wl, { handle: c.handle, found_via: "sweep", found_from: c.found_from || "sweep", notes: String(c.notes || "").slice(0, 160) }, now); if (a) addedCands.push(a.handle); };
    for (const h of rows.added) { const r = roster.accounts.find((x) => x.handle === h); if (r && r.platform === "instagram") cand({ handle: h, found_from: r.found_from, notes: `${r.kind}${r.kind !== "brand" ? `: ${r.name}` : ""}; ${r.notes || ""}` }); }
    for (const c of input.candidates || []) if (c && c.handle && /^[A-Za-z0-9._]{2,30}$/.test(R.keyOf(c.handle))) cand(c);
    // Events.
    const results = [], cands = [];
    for (const ev of input.events || []) {
      const r = await eventCandidate(ev, { sources: inp.sources, roster, now });
      if (r.rejected) { results.push({ ...ev, result: "rejected", why: r.rejected }); continue; }
      cands.push(r.candidate);
      results.push({ ...ev, id: r.candidate.id, hold: r.candidate.hold || null });
    }
    const before = new Set(inp.events.map((e) => e.id));
    let merged = { events: inp.events };
    if (cands.length) ({ merged } = await finalize(cands, { now, geocoder: geocoder || createGeocoder({}), fetcher: null, liveSourceIds: [], dry, sourceIds: null }));
    const byId = new Map(merged.events.map((e) => [e.id, e]));
    for (const r of results) {
      if (r.result === "rejected") continue;
      const e = byId.get(r.id);
      r.result = !e ? "dropped by the writer's rules" : validated(e) ? "validated" : "unconfirmed";
      if (e && !validated(e)) r.hold = e.hold || r.hold;
      if (e && !before.has(e.id)) {
        const row = roster.accounts.find((x) => x.handle === R.keyOf(r.handle));
        if (row) { row.events_found = (row.events_found || 0) + 1; const d = String(e.start).slice(0, 10); if (!row.last_event_found || d > row.last_event_found) row.last_event_found = d; }
      }
    }
    const t = ET(new Date(now));
    const n = (k) => results.filter((r) => r.result === k).length;
    const summary = { at: t.at, metros: input.metros || [], checked: (input.checked || []).length, newAccounts: rows.added.length, candidates: addedCands.length, validated: n("validated"), unconfirmed: n("unconfirmed"), rejected: results.filter((r) => r.result === "rejected" || r.result === "dropped by the writer's rules").length };
    const run = { at: new Date(now).toISOString(), file: path.basename(file), ...summary, roster: rows, watchlist_candidates: addedCands, events: results, holes: input.holes || [] };
    if (!dry) {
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

// ---- main -----------------------------------------------------------------------------------------------------------------------------
const argOf = (argv, f, fb = null) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fb; };

async function main() {
  const argv = process.argv.slice(2);
  noModel();
  const now = new Date();
  const dry = argv.includes("--dry"), noFetch = argv.includes("--no-fetch");
  const limit = +argOf(argv, "--limit", 60);
  const metroArg = (f) => { const m = String(argOf(argv, f, "all")).toLowerCase(); if (m !== "all" && !R.METRO_IDS.includes(m) && !["other", "unknown"].includes(m)) { console.error(`unknown metro "${m}". Metros: all, ${R.METRO_IDS.join(", ")}, other, unknown`); process.exit(2); } return m; };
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
    for (const e of run.events) say(`  ${e.result.padEnd(11)} ${e.start || "?"} ${e.brand || "?"} @ ${e.venue || e.city || "?"}${e.hold ? ` (${e.hold})` : e.why ? ` (${e.why})` : ""}`);
    if (dry) say("(dry: nothing written)");
    return;
  }
  const roster = loadRoster();
  const s = R.sync(roster, { ...inputs(), now });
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
  console.error("usage: node ingest/roster.js --seed | --plan [metro|all] | --check [metro|all] | --apply <file> | --rotation [YYYY-MM-DD]");
  process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error("roster crashed:", e); process.exit(1); });
