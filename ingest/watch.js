// npm run watch: the hourly pass. First the priority fast lane (due watching accounts in the Triangle and the top-25 metros, ingest/lib/watchlist.js
// fastLane), then the hashtag harvest (ingest/lib/hashtags.js), then every other account on data/watchlist.json that is due: past its cadence,
// or an Instagram account the Graph API has never read.
// Graph calls per run are capped at HOURLY_LIMIT - 20 (the fast lane first, then hashtags, then accounts in read-tier order, ingest/lib/watchlist.js
// graphOrder: accounts with events, hits or status watching first). When fixed hashtag tags are due (every 6 h), their first reads are held
// before the fast lane starts (hashtags.js slotReserve, plan.js slotHold), so the fast lane cannot starve a due slot; fast-lane accounts held
// back that way are read after the hashtags if calls are left, else they wait for the next hour; accounts past the cap stay due and are not marked checked, and a Meta rate limit
// ends the Graph reads cleanly. The pacer (ingest/lib/plan.js createPacer) gives each hourly run the full allowance and waits up to 5 minutes
// for the last run's calls to leave the rolling hour; WATCH_NO_WAIT=1 turns the wait off.
// Flags: --all (ignore cadence) | --handle <h> | --dry or --plan (plan only, no network, no Graph call; --at <ISO time> plans the run that starts then) | --promote | --no-fetch | --verbose
// Instagram accounts go through the Graph adapter when the token exists. Otherwise (or as well) the
// source's own schedule_url is read by its non-Instagram adapter. Events go through the same
// extractor, geocoder and writer as `npm run ingest`.
import "./lib/env.js";
import fs from "node:fs";
import { createFetcher } from "./lib/fetch.js";
import { createGeocoder } from "./lib/geocode.js";
import { processItems, dedupeCandidates, finalize } from "./lib/pipeline.js";
import { readEvents, writeEvents, passesWatchRule, hasPopupIntent, hasEventIntent, asClassIfClass } from "./lib/write.js";
import { harvest, RUN_CALLS, funnelLine, loadConfig, planTags, tagDue, slotReserve, retireJunk, candidateFunnel, candidateLine, hostItems, homeFromText, popupHandles, rotationPool, loadCoverage, stateOfTag, everyWeek, topYield, junkReason, isGenericTag } from "./lib/hashtags.js";
import { findDates, refDate } from "./lib/extract.js";
import { findCity, loadCities } from "./lib/cities.js";
import { planWatch, formatPlan, hashtagBudget, slotHold, pace, createPacer, skipLine, usageLine, estimate, MIN_RUN_CALLS, DEFAULT_COST, USAGE_WAIT_MS } from "./lib/plan.js";
import { hasMatcha } from "./adapters/mato.js";
import { setVerbose, warn, info } from "./lib/log.js";
import * as wlib from "./lib/watchlist.js";
import { bioItems, dropCoveredBios } from "./lib/bio.js";
import mato from "./adapters/mato.js";
import luma from "./adapters/luma.js";
import eventbrite from "./adapters/eventbrite.js";
import ics from "./adapters/ics.js";
import website from "./adapters/website.js";
import marketspread from "./adapters/marketspread.js";
import manual from "./adapters/manual.js";
import { recheckTiktok, recheckInstagram, loadBudget, saveBudget, budgetLine, planRechecks, recheckCap } from "./lib/sites/social-search.js";
import graph, { creds, createRate, probeUsage, USAGE_CLEAR, OWN_HANDLE } from "./adapters/instagram-graph.js";
import { brandOf } from "./lib/names.js";
import { buildBrands, writeBrands } from "./lib/enrich/brands.js";
import { readLock, acquire } from "./lib/runlock.js";
import { openSample, addCounts } from "./lib/ocr-sample.js";

const ADAPTERS = [mato, luma, eventbrite, marketspread, ics, website, manual];
const pad = (s, n) => String(s).padEnd(n).slice(0, n);
let releaseLock = null; // .cache/watch.lock (ingest/lib/runlock.js), released when main ends

async function main() {
  const argv = process.argv.slice(2);
  setVerbose(argv.includes("--verbose"));
  const has = (f) => argv.includes(f);
  const only = argv.includes("--handle") ? wlib.norm(argv[argv.indexOf("--handle") + 1]).toLowerCase() : null;
  const dry = has("--dry") || has("--plan"), all = has("--all"), noFetch = has("--no-fetch");
  const env = process.env;
  const now = dry && has("--at") ? new Date(argv[argv.indexOf("--at") + 1]) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error("--at needs an ISO time, such as 2026-11-29T18:25:00-05:00");
  // One run at a time in this checkout (ingest/lib/runlock.js): while the daily run holds .cache/daily.lock this hourly pass skips, since the
  // daily run has its own watch step and both write data/watchlist.json and site/data/brands.json. The daily run's own child carries MATCHA_DAILY_CHILD.
  if (!dry && env.MATCHA_DAILY_CHILD !== "1") {
    const d = readLock(process.cwd(), "daily");
    if (d) { info(`daily run in progress (pid ${d.pid}, started ${d.started}); this hourly watch is skipped`); return; }
  }
  if (!dry) releaseLock = acquire(process.cwd(), "watch");
  const igOn = !!creds(env);
  if (!igOn) info("Instagram Graph: off (set INSTAGRAM_TOKEN and INSTAGRAM_BUSINESS_ID; see docs/INSTAGRAM-SETUP.md)");

  const sources = JSON.parse(fs.readFileSync("data/sources.json", "utf8"));
  const wl = wlib.load();
  wlib.seedFromSources(sources, wl, now); // new Instagram sources join the list as "watching"
  const hostSeed = wlib.seedHosts(wlib.loadHosts(), wl, now); // data/hosts.json: Triangle markets, parks, food halls, districts
  if (hostSeed.added || hostSeed.updated) info(`hosts: ${hostSeed.added} added to the watch list, ${hostSeed.updated} updated (data/hosts.json)`);
  // Shops in the 15 largest cities of every state whose handle is not on the list join as candidates (found_via shop; ingest/lib/watchlist.js seedShops).
  const shops0 = (() => { try { return JSON.parse(fs.readFileSync("data/shops.json", "utf8")).shops || []; } catch { return []; } })();
  const shopSeed = wlib.seedShops(wl, shops0, { cities: loadCities(), findCity, now });
  if (shopSeed.added) info(`shops: ${shopSeed.added} shop handles in target cities added as candidates (${shopSeed.candidates} qualify in all)`);
  const migrated = wlib.migrateUnreadable(wl.accounts); // an old "Invalid user id" error becomes status "unreadable" (saved with the list on a real run)
  if (migrated) info(`${migrated} accounts with an old "Invalid user id" error are now unreadable: no more Graph reads of them`);
  // An unreadable handle a public page vouches for (its source row, a shop's own site, a host) gets one Graph retry; the rest stay unreadable, cost nothing.
  const retried = wlib.retryVouched(wl.accounts, wlib.vouchedHandles({ sources, shops: shops0, hosts: wlib.loadHosts() }), now);
  if (retried.length) info(`unreadable: ${retried.length} handles a public page vouches for get one Graph retry (${retried.slice(0, 12).map((h) => "@" + h).join(", ")}${retried.length > 12 ? ", ..." : ""})`);
  const revived = wlib.reviveDropped(wl.accounts, now);
  if (revived.length) info(`dropped: ${revived.length} matcha brands that say they pop up are back on the list (${revived.slice(0, 12).map((h) => "@" + h).join(", ")})`);
  // One-off: accounts stamped checked while our Graph id was dead (2026-11-26 to 2026-11-29) are due again, and the own-id error is cleared.
  const repaired = wlib.repairDeadWindow(wl.accounts);
  if (repaired.stamps || repaired.errors) info(`dead-window repair: ${repaired.stamps} accounts checked without a Graph read between ${wlib.DEAD_WINDOW.join(" and ")} are due again, ${repaired.errors} own-id errors cleared`);
  // Never-read hashtag candidates the caption rules would not propose now (guessed handles, places, common words) are dropped unread.
  const cfg0 = loadConfig(), queried0 = [...new Set([...(cfg0.general || []), ...(cfg0.cities || []), ...[...rotationPool(loadCities(), loadCoverage()).values()].flatMap((e) => e.tags)])];
  const retired = retireJunk(wl.accounts, { now, queried: queried0 });
  if (retired.length) info(`caption rules: ${retired.length} never-read hashtag candidates dropped unread (${retired.slice(0, 12).map((h) => "@" + h).join(", ")}${retired.length > 12 ? ", ..." : ""})`);
  // Accounts with an event on the map are watching, read every 24 h while one is upcoming.
  const events0 = readEvents();
  const evIdx = wlib.eventIndex(events0, sources);
  // city, state, lat, lng on every account the data knows a place for (a host, its latest event, a shop row, its source, its biography): the
  // coverage board assigns accounts to target cities by them. Blanks only, so a run after a merge fills what the other copy lacked.
  const places = wlib.fillPlaces(wl.accounts, wlib.placeIndex({ events: events0, shops: shops0, sources, findCity }), { home: homeFromText });
  if (Object.keys(places.filled).length || places.points) info(`places: ${Object.entries(places.filled).map(([k, n]) => `${n} from ${k}`).join(", ") || "no new city"}; ${places.points} accounts got a point`);
  const rule = wlib.applyEventRule(wl.accounts, evIdx, now);
  // The priority fast lane (capture lane, 2026-12-01): accounts in the Triangle or a top-25 metro (data/coverage-board.json rank_us) get
  // acc.priority; the watching ones are read every 24 h (12 h while active) and before the hashtags.
  const stale = wlib.demoteStale(wl.accounts);
  if (stale) info(`stale candidates: ${stale} read ${wlib.STALE_CANDIDATE_CHECKS} times or more with no hit move to a weekly read (168 h)`);
  const prio = wlib.markPriority(wl.accounts, wlib.priorityPlaces(loadCoverage()), now);
  info(`priority: ${prio.triangle} accounts in the Triangle, ${prio.metro} in the top-${wlib.PRIORITY_RANK_US} metros, ${prio.fast} of them watching (the fast lane)${prio.changed ? `; ${prio.changed} cadences changed` : ""}`);
  if (rule.promoted.length || rule.fast) info(`event rule: ${rule.promoted.length} accounts with an event on the map are now watching${rule.promoted.length ? ` (${rule.promoted.slice(0, 10).map((h) => "@" + h).join(", ")}${rule.promoted.length > 10 ? ", ..." : ""})` : ""}; ${rule.fast} moved to a 24-hour read while an event is upcoming`);
  if (dry) {
    // Plan only: reads the local watch list, hashtag config and rate file; no Meta, Tavily or other network call, nothing written.
    const rate0 = createRate({ now: () => now.getTime() }), cfg = loadConfig(), pc = pace(rate0.calls(), now.getTime());
    const noWait = env.WATCH_NO_WAIT === "1";
    const last0 = rate0.lastUsage();
    // The last reading as it would stand at the planned time: less what our calls that left Meta's hour since then took (plan.js estimate),
    // plus the credit for ours that leave during the run. The real run probes first, so this is an estimate either way.
    const cost0 = rate0.usageCost() || DEFAULT_COST;
    const calls2h = rate0.calls(2 * 3600000), est0 = last0 ? estimate(last0, calls2h, now.getTime()) : null;
    const usage0 = last0 ? { ...last0, top: last0.top || "unknown (an older record kept only the highest)", cost: cost0, read: last0.pct, pct: Math.max(0, Math.round(est0 * 10) / 10), credit: Math.floor((est0 - estimate(last0, calls2h, now.getTime() + USAGE_WAIT_MS)) / cost0), halve: rate0.halve() } : rate0.halve() ? { halve: rate0.halve(), cost: cost0 } : null;
    const skip0 = rate0.cooldownUntil() > now.getTime() ? "cooldown" : rate0.usageHold() && (!last0 || est0 >= USAGE_CLEAR) ? "hold" : env.MATCHA_DAILY_CHILD === "1" && rate0.used(3600000) > 0 ? "daily" : (noWait ? 180 - pc.used : pc.allowance) < MIN_RUN_CALLS ? "busy" : null;
    if (skip0 === "cooldown") info(`Instagram Graph: Meta's stop (${rate0.cooldownWhy() || "rate limit"}) holds until ${new Date(rate0.cooldownUntil()).toISOString()}${rate0.usageHold() ? `, then a probe must read under ${USAGE_CLEAR}%` : ""}`);
    const tags = planTags(cfg, rate0, now);
    // Tags not due (fixed ones read within 6 h, rotation ones within the week) are skipped by the harvest; with none due the whole allowance goes to accounts.
    const dueTags = tags.filter((t) => tagDue(cfg, t, now));
    const fixedNow = new Set([...everyWeek(cfg), ...topYield(cfg, now)]), rot = tags.filter((t) => !fixedNow.has(t)).map((t) => [t, stateOfTag(t)]);
    info(`tags: ${everyWeek(cfg).length} fixed (${cfg.general ? "general and Triangle" : "general"}), ${topYield(cfg, now).length} by yield (${topYield(cfg, now).join(", ") || "none"}), ${rot.length} from the state rotation${rot.length ? `: ${rot.map(([t, s]) => `${t} (${s || "?"})`).join(", ")}` : ""}`);
    const p = planWatch({ accounts: wl.accounts, now, used: env.WATCH_NO_WAIT === "1" ? pc.used : pc.recent, expiring: env.WATCH_NO_WAIT === "1" ? 0 : pc.expiring, tags, hashtagCalls: dueTags.length ? RUN_CALLS : 0, reserve: slotReserve(cfg, tags, now).calls, graphOn: true, guessCap: +(env.WATCH_GUESS_CAP ?? 15), all, idx: evIdx, skip: skip0, usage: usage0 });
    info(formatPlan(p));
    // The caption funnel's account step, replayed over the captions that put hashtag accounts on the list in the last 7 days (their notes).
    const known0 = new Set([...wl.accounts.filter((a) => a.found_via !== "hashtag").map((a) => a.handle.toLowerCase()), ...sources.map((s) => (s.instagram || "").toLowerCase()).filter(Boolean)]);
    const recent = wl.accounts.filter((a) => a.found_via === "hashtag" && a.notes && now - Date.parse(a.first_seen) < 7 * 86400000).map((a) => a.notes.replace(/^retired by the caption rules ([^)]*): /, ""));
    info(`caption replay over ${recent.length} hashtag finds of the last 7 days (first 160 characters each): ${candidateLine(candidateFunnel(recent, { known: known0, queried: queried0 }))}`);
    info(igOn ? "token: present in the environment" : "token: not in the environment (a real run would skip Graph)");
    return;
  }
  const fetcher = createFetcher({ noFetch });
  const geocoder = createGeocoder({ noFetch });

  // Graph budget for this run: HOURLY_LIMIT - 20 (runAllowance), less what runs that started in the last 55 minutes used (plan.js pace).
  // `counted` is the pacer over the rate counter: it counts what this run takes, so hashtags and account reads share one allowance, never lets
  // the rolling hour pass 180 calls, and waits (graph() awaits ready()) for the last hourly run's calls to leave the hour.
  const rate = createRate();
  // Before any Graph work the pacer asks Meta for its X-App-Usage reading with one probe call (our own id, fields=id) and sizes the run on it.
  const igCreds = creds(env);
  const counted = createPacer(rate, { start: Date.now(), wait: env.WATCH_NO_WAIT !== "1", daily: env.MATCHA_DAILY_CHILD === "1", probe: igCreds ? () => probeUsage(igCreds, rate) : null });
  if (igOn && !noFetch && counted.expiring && !counted.skip && env.WATCH_NO_WAIT !== "1") info(`pacing: ${counted.expiring} calls of the last hourly run leave the 62-minute window within 5 minutes; this run waits ${Math.round(counted.waitMs / 1000)} s for them`);
  if (igOn && !noFetch) await counted.prepare();
  if (counted.skip) info(skipLine(counted));
  const allowance = counted.allowance;
  const room = counted.room;
  // The local OCR sample (.cache/ocr-posts.jsonl, 14 days): pictures read before are replayed, not read again; one writer a run.
  const ctx = { fetcher, now, env, rate: counted, ocrSample: dry ? null : openSample(undefined, now) };
  const stat = { instagram: { checked: 0, posts: 0, events: 0, credits: 0 }, tiktok: { checked: 0, posts: 0, events: 0, credits: 0 } };
  const sourceIds = new Set(sources.map((s) => s.id));

  const candidates = [], live = [], notes = new Map();
  let tagStats = null;
  const isDueNow = (a) => (only ? a.handle.toLowerCase() === only : all ? a.status !== "dropped" : wlib.isDue(a, now, { graphOn: igOn }));
  const due0 = wl.accounts.filter(isDueNow);
  if (only && !due0.length) warn(`no account "${only}" on the watch list`);

  // Search checks cost one Tavily credit each. Paced (social-search.js "Tavily pacing", 2026-12-05): this run takes at most what is left of
  // today's allowance (the month's remainder over the days left) and never more than per_run; the Triangle first, then the top-25 metros'
  // fast lane, then the rest, and inside each lane accounts with a hit, then watching, then candidates, oldest last_checked first. Caps per
  // platform (env WATCH_IG_CAP / WATCH_TT_CAP, default 60 / 40). Accounts past the cap stay due; a spent month or day is one line a run.
  // Picked from the accounts due at the start of the run (the hashtag finds of this run are read by Graph, not searched).
  const budget = loadBudget(undefined, now);
  budget.per_run = recheckCap(budget);
  const caps = { instagram: +(env.WATCH_IG_CAP ?? 60), tiktok: +(env.WATCH_TT_CAP ?? 40) };
  const rechecks = planRechecks(noFetch || !env.TAVILY_API_KEY ? [] : due0, budget, { now, caps });
  if (rechecks.due) info(rechecks.line);
  const queue = new Set(rechecks.queue);
  const known = new Set(readEvents().map((e) => e.id));
  const knownHandles = new Set([...wl.accounts.map((a) => a.handle.toLowerCase()), ...sources.map((s) => (s.instagram || "").toLowerCase()).filter(Boolean)]);
  const nameMap = new Map(wl.accounts.filter((a) => a.name).map((a) => [a.handle.toLowerCase(), a.name]));
  // Known matcha brands a host's post or vendor-list flyer may name (Triangle fix 2): sources, the watch list's matcha brands, the roster's.
  const rosterRows = (() => { try { return JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts || []; } catch { return []; } })();
  const matchaBrands = wlib.matchaBrandIndex({ accounts: wl.accounts, sources, roster: rosterRows });
  // Roster kinds: a host, market, organizer or venue is never dropped for "no matcha" (Triangle fix 3).
  const rosterKind = new Map(rosterRows.filter((r) => r.handle && r.kind).map((r) => [String(r.handle).toLowerCase(), r.kind]));
  // Mention candidates: @handles in non-host accounts' own pop-up and event posts, added capped at the end of the run (wlib.addMentions).
  const mentionFinds = [];
  // "X is popping up" accounts named in any read (a brand's, a host's, a hashtag post): queued for their own Graph read (wlib.addPopupMentions).
  const popupFinds = [];
  const today0 = refDate(now, "America/New_York");
  const mentionRules = { known: knownHandles, own: OWN_HANDLE, junkReason, isGenericTag, hasMatcha, hasPopupIntent: hasEventIntent, dated: (t) => findDates(t, today0).length > 0 };
  let waiting = 0, graphErrors = 0, unreadable = 0, dropped = 0, namesSet = 0, inGraph = false, guessReads = 0;
  const GUESS_CAP = +(env.WATCH_GUESS_CAP ?? 15); // guessed handles read per run; the rest wait so real brands get the hour's calls
  // Slot protection: while the fast lane reads, Graph reads stop at `ceiling` (the allowance less the calls held for the due fixed tags);
  // accounts stopped there go to `held` and are tried again after the hashtags.
  let ceiling = Infinity;
  const held = [];
  // Where a venue's own account is, for a bio that names it by handle only: the watch list's place for it, else the hosts file's.
  const handlePlace = new Map();
  for (const h of [...wlib.loadHosts(), ...wl.accounts]) if (h.city && h.state) handlePlace.set(h.handle.toLowerCase(), { city: h.city, state: h.state });
  for (const e of readEvents()) if (/^@/.test(e.venue || "") && e.city && e.state) { const h = e.venue.slice(1).toLowerCase(); if (!handlePlace.has(h)) handlePlace.set(h, { city: e.city, state: e.state }); }
  const placeOfHandle = (h) => handlePlace.get(h) || null;
  let bioDates = 0;
  async function check(acc) {
    const real = sources.find((s) => s.id === acc.source_id);
    let source = real || wlib.pseudoSource(acc);
    let wantsGraph = acc.platform === "instagram" && igOn && !noFetch && !wlib.graphSkipped(acc, now);
    if (wantsGraph && !ctx.rateStopped && counted.spent >= ceiling) { held.push(acc); return; }
    if (wantsGraph && acc.guess) { if (guessReads >= GUESS_CAP) { waiting++; return; } guessReads++; }
    // Past the Graph budget, or Meta said stop: the account stays due and is not marked checked.
    if (wantsGraph && (ctx.rateStopped || !room())) { waiting++; return; }
    let items = [], ran = false, searchOnly = false, facts = null;
    try {
      const search = !noFetch && queue.has(acc) && (acc.platform === "tiktok" || acc.platform === "instagram");
      if (search) {
        // Never opened: a Tavily query `"<handle>" matcha` over the platform's domain (1 credit), plus TikTok's open oEmbed.
        const before = budget.used_run;
        const found = await (acc.platform === "tiktok" ? recheckTiktok : recheckInstagram)(acc, { now, env, sources, budget });
        const st = stat[acc.platform];
        st.credits += budget.used_run - before;
        if (found) { st.checked++; st.posts += found.seen || 0; st.events += found.length; items = items.concat(found); ran = true; searchOnly = true; if (found[0]?.source_hint) source = found[0].source_hint; }
      }
      if (wantsGraph) {
        inGraph = true;
        const got = await graph.fetch(wlib.graphHeavy(acc, now) ? source : { ...source, graph_light: true }, ctx);
        inGraph = false;
        if (ctx.rateStopped) { waiting++; return; }
        facts = got.facts || null;
        items = items.concat(got);
        ran = true; searchOnly = false;
      }
      const adapter = source.schedule_url ? ADAPTERS.find((x) => x.matches(source)) : null;
      if (adapter && adapter !== manual) { items = items.concat(await adapter.fetch(source, ctx)); ran = true; searchOnly = false; }
    } catch (e) {
      // Meta answered no for this account (personal, deleted, renamed): remember it and leave Graph alone for a week.
      // "Invalid user id" (HTTP 400): the business_discovery edge cannot read this account, so it is marked unreadable and never retried by Graph.
      if (inGraph && e.api && wlib.isInvalidUserId(e.message) && !acc.guess) { wlib.markUnreadable(acc, e.message, now); unreadable++; notes.set(acc.handle, `unreadable by Graph: ${e.message}`); inGraph = false; return; }
      if (inGraph && e.api) { wlib.recordGraphError(acc, e.message, now); graphErrors++; if (acc.guess) { acc.status = "dropped"; acc.dropped_at = new Date(now).toISOString(); acc.notes = "guessed handle, Graph does not know it"; } notes.set(acc.handle, `graph error: ${e.message}`); inGraph = false; return; }
      inGraph = false;
      warn(`${acc.handle}: ${e.message}`); notes.set(acc.handle, `failed: ${e.message}`); return;
    }
    if (wantsGraph && ran && acc.platform === "instagram") popupFinds.push(...wlib.popupMentionsIn(acc, items, { known: knownHandles, popupHandles, hasMatcha }));
    if (wantsGraph && ran) {
      wlib.recordGraph(acc, facts, now);
      if (real && wlib.setAutoName(real, acc)) namesSet++;
      if (wlib.dropIfNoMatcha(acc, items, hasMatcha, now, wlib.graphHeavy(acc, now) ? 25 : 12, { kind: rosterKind.get(acc.handle.toLowerCase()) })) { dropped++; notes.set(acc.handle, acc.notes); return; }
    }
    if (!real && acc.name) source = { ...source, brand: brandOf({ brand: source.brand, handle: acc.handle, auto_name: acc.name }) };
    else if (real) source = { ...source, brand: brandOf({ brand: real.brand, handle: real.instagram, auto_name: real.auto_name }) };
    if (!ran) { notes.set(acc.handle, queue.has(acc) ? "search failed or cap reached" : igOn ? "nothing to check" : "over the search cap or no source"); return; }
    if (!searchOnly) live.push(source.id); // search snippets are not a full listing: a missing post must not decay its events
    if (acc.role === wlib.HOST) {
      // A host (market, park, food hall, district): only its matcha pop-up posts, each credited to the brand its caption names, placed at the host.
      const hi = hostItems(acc, items, { known: knownHandles, names: nameMap, brands: matchaBrands });
      let found = 0, fresh = 0, popupAt = null;
      const brands = [];
      for (const it of hi.items) {
        const { candidates: cs0, popupAt: pa } = await processItems([it.raw], it.source, { now, handle: it.source.instagram });
        const cs = cs0.filter((c) => passesWatchRule([c.title, c.description], c)).map(asClassIfClass); // a class post comes in as kind class
        const ids = dedupeCandidates(cs, now).map((c) => c.id);
        if (!ids.length) continue;
        found += ids.length; fresh += ids.filter((id) => !known.has(id)).length; brands.push(it.who.brand);
        if (pa && (!popupAt || Date.parse(pa) > Date.parse(popupAt))) popupAt = pa;
        candidates.push(...cs);
        if (it.who.candidate) wlib.addCandidate(wl, { handle: it.who.candidate.handle, found_via: "mention", found_from: `@${acc.handle}`, notes: String(it.raw.text || "").slice(0, 160) }, now);
      }
      wlib.recordCheck(acc, { now, hitCount: fresh, foundCount: found, popupAt: found ? popupAt : null });
      notes.set(acc.handle, `host: ${items.length} items, ${found} dated pop-ups (${brands.join(", ") || "none"}), ${hi.unnamed} matcha posts naming no brand`);
      return;
    }
    // The @handles this account's pop-up and event posts name (collected here, added capped before the save).
    if (acc.platform === "instagram" && !searchOnly) mentionFinds.push(...wlib.mentionsIn(acc, items, mentionRules));
    // An account that is not a source is written only when a post has a matcha term, pop-up intent (or class words) and a place. A post
    // with class words and no pop-up words (a class, workshop, tasting, fitness session or social event) comes in as kind "class" from
    // any account (data/KINDS.md: shown on its own day only); it is pinned on the map only when validated, like every event (the pages list it either way, unconfirmed when not validated).
    const watchOnly = !real && !wlib.readNote(acc.notes);
    if (watchOnly) items = items.filter((r) => hasMatcha(r.text) && hasEventIntent(r.text));
    let { candidates: cs, popupAt } = await processItems(items, source, { now, handle: source.instagram ?? (wlib.readNote(acc.notes) ? null : acc.handle) });
    if (watchOnly) cs = cs.filter((c) => passesWatchRule([c.title, c.description], c));
    cs = cs.map(asClassIfClass);
    // The dates the brand prints in its bio (ingest/lib/bio.js): the read above already carried it, so this costs no call.
    if (facts?.biography) {
      const said = bioItems({ ...acc, bio: facts.biography }, { now, cityOf: placeOfHandle, brand: source.brand });
      if (said.length) {
        const { candidates: bc } = await processItems(said, source, { now, handle: acc.handle });
        bioDates += bc.length;
        cs = cs.concat(dropCoveredBios(bc.map(asClassIfClass), cs));
        popupAt ||= new Date(now).toISOString();
      }
    }
    // No post picture: the account's profile picture stands in.
    if (acc.profile_picture_url) for (const c of cs) if (!c.image_url && !c.image) c.image_url = acc.profile_picture_url;
    const ids = new Set(dedupeCandidates(cs, now).map((c) => c.id));
    const fresh = [...ids].filter((id) => !known.has(id)).length;
    candidates.push(...cs);
    wlib.recordCheck(acc, { now, hitCount: fresh, foundCount: ids.size, popupAt: ids.size ? popupAt : null });
    notes.set(acc.handle, `${items.length} items, ${ids.size} dated`);
  }

  // Step 0: hashtag slot protection (2026-12-05). An earlier run on 2026-12-04 had 88 fast-lane accounts due and spent its whole 80 calls on
  // them ("graph: 80 of 80", no hashtag line); a due slot would have read nothing. (At 23:25Z the tags logged "not due yet" instead: the
  // slot-edge fix is SLOT_SLACK_MS in hashtags.js tagDue.) The due fixed tags' first reads (general and Triangle sets) are held out of the fast lane's share. Meta's hold or cooldown leaves
  // no allowance, so nothing is held then.
  const harvestOn = igOn && !noFetch && !only;
  const hashCap = harvestOn ? hashtagBudget(wlib.graphBacklog(wl.accounts, now), RUN_CALLS) : 0;
  let slot = { due: [], fixed: [], calls: 0 };
  if (harvestOn && !counted.skip) { try { const cfgH = loadConfig(); slot = slotReserve(cfgH, planTags(cfgH, counted, now), now); } catch (e) { warn(`hashtag slot: ${e.message}`); } }
  const reserve = slotHold(allowance, slot.calls, hashCap);

  // Step 1: the priority fast lane, before anything else spends the run's calls: due watching accounts in the Triangle and the top-25 metros,
  // in read order (graphOrder), up to the allowance less the held calls. Same allowance, same pacer: this only puts them first.
  const fast = only ? [] : wlib.graphOrder(due0.filter(wlib.fastLane), evIdx);
  ceiling = reserve ? allowance - reserve : Infinity;
  // Before it, a few never-read real brands (wlib.firstReads), so new brands do not wait behind accounts read every day.
  const first = only || all || !igOn || noFetch || counted.skip ? [] : wlib.firstReads(due0, now, allowance);
  const done = new Set([...first, ...fast]);
  for (const acc of first) await check(acc);
  if (first.length) info(`first reads: ${first.length} brands never read before, ${counted.spent} Graph calls`);
  for (const acc of fast) await check(acc);
  ceiling = Infinity;
  const fastSpent = counted.spent;
  if (fast.length) info(`priority fast lane: ${fast.length} due (${fast.filter((a) => a.priority === "triangle").length} Triangle, ${fast.filter((a) => a.priority === "metro").length} metro), read first: ${fastSpent} Graph calls${reserve ? `; ${reserve} calls held for ${slot.fixed.length} due fixed hashtag tags${held.length ? `, ${held.length} fast-lane accounts read after them if calls are left` : ""}` : ""}`);

  // Step 2: hashtag posts become events and their brands join the watch list, so the account reads below pick them up.
  if (harvestOn && !ctx.rateStopped && room()) {
    // Hashtags take a small share of the run (HASHTAG_SHARE calls) while the never-read backlog is large; accounts get the rest. The share is
    // counted from where the fast lane left off, so the fast lane does not shrink it; the allowance caps both. left() lets the harvest keep
    // the due fixed tags' first reads ahead of extra pages and other tags.
    const hashEnd = Math.min(allowance, fastSpent + hashCap);
    const h = await harvest({ now, env, rate: counted, room: () => counted.spent < hashEnd, left: () => hashEnd - counted.spent, wl, sources, events: readEvents(), dry, ocrSample: ctx.ocrSample });
    tagStats = h.stats;
    candidates.push(...h.candidates);
    // Before the hashtag accounts: an account a post says is popping up joins as a mention (found_from the post), not as a hashtag find.
    const hp = wlib.addPopupMentions(wl, h.popups || [], { now });
    for (const x of hp.added) knownHandles.add(x.toLowerCase());
    if ((h.popups || []).length) info(`popping-up mentions in hashtag posts: ${h.popups.length} named, ${hp.added.length} queued for a Graph read${hp.added.length ? ` (${hp.added.map((x) => "@" + x).join(", ")})` : ""}`);
    for (const a of h.accounts) if (wlib.addCandidate(wl, { handle: a.handle, found_via: a.found_via, found_from: a.found_from, notes: a.evidence, guess: a.guess }, now)) knownHandles.add(a.handle.toLowerCase());
  }

  // Step 3: the fast-lane accounts held back for the hashtags, then every other due account, in read tier order (graphOrder: events, hits or
  // watching first, longest since their last read first).
  for (const acc of held.splice(0)) await check(acc);
  const rest = wl.accounts.filter((a) => !done.has(a) && isDueNow(a));
  const order = new Map(wlib.graphOrder(rest, evIdx).map((a, k) => [a, k]));
  rest.sort((a, b) => order.get(a) - order.get(b));
  const due = [...first, ...fast, ...rest];
  info(`${due.length} of ${wl.accounts.length} accounts to check`);
  for (const acc of rest) await check(acc);

  // Step 4: the calls the due accounts left (wlib "spare reads"): accounts marked unreadable a month ago first, up to half, then the accounts
  // that are not due yet. The pacer still decides whether each call is made.
  if (harvestOn && !all && !counted.skip && !ctx.rateStopped) {
    const spare = () => Math.min(allowance, wlib.SPARE_CEILING) - counted.spent;
    const before = counted.spent;
    ceiling = Math.min(allowance, wlib.SPARE_CEILING);
    const again = wlib.retryUnreadable(wl.accounts, now, Math.ceil(spare() / 2));
    for (const acc of again) await check(acc);
    const back = again.filter((a) => a.graph_checked_at && Date.parse(a.graph_checked_at) >= now.getTime());
    const readNow = new Set([...due, ...again]);
    let reread = 0;
    for (const acc of wlib.spareOrder(wl.accounts, now, { skip: readNow })) { if (spare() <= 0 || !room() || ctx.rateStopped) break; await check(acc); reread++; }
    ceiling = Infinity; held.length = 0;
    info(`spare reads: ${counted.spent - before} calls; ${again.length} unreadable accounts asked again, ${back.length} now readable${back.length ? ` (${back.map((a) => "@" + a.handle).join(", ")})` : ""}; ${reread} accounts read ahead of their turn`);
  }

  saveBudget(budget, undefined, now); // credits are spent even on --dry
  const { merged } = await finalize(candidates, { now, geocoder, fetcher, liveSourceIds: live, dry, sourceIds });
  for (const k of ["instagram", "tiktok"]) info(`by-handle ${k}: ${stat[k].checked} accounts checked, ${stat[k].posts} posts of theirs seen, ${stat[k].events} dated events, ${stat[k].credits} credits`);
  info(`bios: ${bioDates} dated pop-ups read from account bios`);
  info(`graph: ${counted.spent} of ${allowance} calls this run${counted.waited ? ` (waited ${Math.round(counted.waited / 1000)} s for the last run's calls to leave the hour)` : ""}${harvestOn ? ` (hashtags: ${tagStats?.tags ?? 0} of ${tagStats?.due ?? slot.due.length} due tags read, ${tagStats?.fixedRead ?? 0} of ${tagStats?.fixedDue ?? slot.fixed.length} fixed, ${reserve} calls held for them${tagStats ? `; ${funnelLine(tagStats.funnel)}` : ""})` : ""}; ${unreadable} newly unreadable (Invalid user id, never retried), ${graphErrors} other accounts with a Graph error (skipped for ${wlib.GRAPH_RETRY_DAYS} days), ${dropped} dropped for no matcha, ${namesSet} names set`);
  if (ctx.postOcr) { const o = ctx.postOcr.stats; info(`post pictures (OCR): ${o.considered} picture posts, ${o.images} pictures (${o.read} read now, ${o.cached} from the sample), ${o.text} printed text, ${o.dated} a date, ${o.timed} a time, ${o.places} a place, ${o.brands} the brand, ${o.menus} drinks; ${o.failed} failed, ${o.capped} over the run cap${o.unavailable ? `, ${o.unavailable} not read (tesseract.js not installed: npm install)` : ""}, ${Math.round(o.ms / 1000)} s`); }
  if (tagStats?.ocr) { const o = tagStats.ocr; info(`hashtag pictures (OCR): ${o.images} pictures (${o.read} read now, ${o.cached} from the sample), ${o.text} printed text, ${o.dated} a date, ${o.places} a place, ${o.brands} the brand; ${o.failed} failed, ${o.capped} over the run cap, ${Math.round(o.ms / 1000)} s`); }
  if (!dry && ctx.ocrSample) { ctx.ocrSample.save(); addCounts(ctx.postOcr?.stats?.byFrom, { now }); }
  if (igOn && !noFetch) { counted.finish(); info(usageLine(counted, rate)); }
  // Our own Instagram id is gone: no account was read. Say so loudly and exit non-zero so the daily report lists "watch" under Failures
  // (2026-11-26 to 2026-11-29 this went by as "Failures: none" while no post was read for five days).
  if (ctx.ownIdGone) { warn("Instagram Graph: NO account was read this run, our business id is unreachable (see the line above)"); process.exitCode = 3; }
  if (waiting) info(`${waiting} accounts wait for the next hour`);
  info(budgetLine(budget));
  info(`${candidates.length} candidates, ${merged.events.length} events total (+${merged.stats.added} new, ${merged.stats.updated} updated)`);

  if (has("--promote")) {
    const { sources: next, promoted } = wlib.promote(wl, sources, { now, graphOn: igOn });
    info(`promote: ${promoted.length} account(s) -> sources.json${promoted.length ? ` (${promoted.join(", ")})` : ""}`);
    if (!dry && promoted.length) fs.writeFileSync("data/sources.json", JSON.stringify(next, null, 2) + "\n");
  }

  info(`\n${pad("handle", 28)} ${pad("status", 9)} ${pad("hits", 5)} ${pad("next check", 17)} note`);
  for (const a of due.slice(0, 60)) info(`${pad("@" + a.handle, 28)} ${pad(a.status, 9)} ${pad(a.hits, 5)} ${pad((wlib.nextCheck(a, now) || "-").slice(0, 16).replace("T", " "), 17)} ${notes.get(a.handle) || ""}`);
  if (due.length > 60) info(`... and ${due.length - 60} more`);
  { // "X is popping up" accounts first: they are named as the pop-up, so they take the list before the plain mentions
    const pm = wlib.addPopupMentions(wl, popupFinds, { now });
    info(`popping-up mentions: ${popupFinds.length} named this run, ${pm.added.length} queued for a Graph read${pm.added.length ? ` (${pm.added.map((h) => "@" + h).join(", ")})` : ""}, ${pm.skipped} not queued (no matcha word, or over the cap)`);
  }
  { // mention candidates, capped (a dry run counts them and writes nothing)
    const m = wlib.addMentions(wl, mentionFinds, { now, write: !dry });
    info(`mentions: ${mentionFinds.length} new @handles in pop-up posts this run, ${m.added.length} added as candidates${m.added.length ? ` (${m.added.map((h) => "@" + h).join(", ")})` : ""}, ${m.waited} waiting for a later run`);
  }
  if (dry) { info("(dry run: nothing written)"); return; }
  wlib.save(wl, { now });
  if (namesSet) fs.writeFileSync("data/sources.json", JSON.stringify(sources, null, 2) + "\n");
  info("wrote data/watchlist.json");
  // Brand socials (docs/BRAND-SOCIALS.md): the records follow the profile fields this run stored. No Graph call; only brands that are new
  // or whose Graph website or bio changed are read (own site, link-in-bio, finder pages) and a finder they prove is wired. Soft.
  try { const { refresh } = await import("../tools/brand-socials.js"); info((await refresh({ now, noFetch })).line); }
  catch (e) { warn(`brand-socials refresh skipped: ${e.message}`); }
  // Brand facts for the cards (site/data/brands.json). Card enrichment from review sites is off for good (docs, terms note).
  const brandData = buildBrands(wl, sources, now);
  writeBrands(brandData);
  info(`wrote site/data/brands.json (${brandData.brands.length} accounts)`);
}

main().finally(() => { if (releaseLock) releaseLock(); }).catch((e) => { console.error("watch crashed:", e); process.exit(1); });
