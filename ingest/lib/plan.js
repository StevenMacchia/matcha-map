// Dry planner for `npm run watch -- --dry`: which Instagram accounts the next run would read through the Graph API, in what order,
// how many calls that costs, and how long the whole list takes at the hourly cap. Pure: no network, no writes.
import * as wlib from "./watchlist.js";
import { runAllowance, HOURLY_LIMIT, HASHTAG_LIMIT, WINDOW_MS } from "../adapters/instagram-graph.js";

export const RUNS_PER_DAY = 24; // the Windows scheduled task runs `npm run watch` at :25 every hour (the daily run's own watch step takes one slot)
export const PACING = "hourly at :25; a 62-minute window, capped at 180; the last hourly run's calls leave within 5 minutes and the run waits for them once, up front; under 40 calls the run skips Graph; Meta's stop or 90% app usage cools Graph down for 15 minutes; the daily run's watch step reads no Graph";

// ---- pacing -----------------------------------------------------------------------------------
// Meta allows HOURLY_LIMIT (200) calls in a rolling hour; we keep SPARE (20) for hand runs, so no window may hold more than 180. A window is
// WINDOW_MS, an hour plus a 2-minute guard: on 2026-11-29 18:25Z Meta refused (code 4) the first call after our 60-minute count said there was room.
// The hourly run starts at :25 and spends its calls in about two minutes, so the last hourly run's calls are still in the window when the next
// one starts, about to leave. A run's allowance counts the calls younger than WINDOW_MS - GUARD_MS (57 minutes); the older ones leave within
// GUARD_MS, and the run waits for them once, up front, before its first call. A run whose allowance would still be under MIN_RUN_CALLS skips its
// Graph reads with one log line instead of spending a few calls into a refusal. Meta's stop (code 4, 17, 80002) or an X-App-Usage reading of
// 90% sets a 15-minute cooldown that every run honours. The daily run's own watch step (MATCHA_DAILY_CHILD) reads no Graph when any run called
// Graph in the last hour: it starts at :00 between two hourly runs, so it would read nothing the :25 run does not read 25 minutes later, and on
// 11-29 its 96 calls at 18:10Z are what filled the window.
export const SPARE = 20;
export const GUARD_MS = 5 * 60000;
export const MIN_RUN_CALLS = 40;
const HOUR = 3600000;
// pace(calls, start) -> {used, recent, expiring, waitMs, allowance}: calls are the window's timestamps (rate.calls()). waitMs: until the
// expiring calls (57 to 62 minutes old) have left the window, at most GUARD_MS.
export function pace(calls = [], start = Date.now()) {
  const live = calls.filter((t) => t <= start && start - t < WINDOW_MS);
  const recent = live.filter((t) => start - t < WINDOW_MS - GUARD_MS).length;
  const old = live.filter((t) => start - t >= WINDOW_MS - GUARD_MS);
  const waitMs = old.length ? Math.max(0, Math.max(...old) + WINDOW_MS - start + 1000) : 0;
  return { used: live.length, recent, expiring: old.length, waitMs, allowance: runAllowance(recent) };
}
// The run's view of the rate counter (ingest/adapters/instagram-graph.js createRate): the same counter with this run's allowance and a call count.
// await prepare() before the first call: it decides skip ("cooldown" | "daily" | "busy" | null), waits waitMs when that is worth it, and fixes
// the allowance from the window as it is after the wait. take() also says no whenever the window holds 180, whoever spent them.
// wait: false (WATCH_NO_WAIT=1) never sleeps: the allowance counts the whole window. daily: this is the daily run's watch step.
export function createPacer(rate, { start = Date.now(), now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), wait = true, daily = false } = {}) {
  const p = pace(rate.calls(), start);
  const cap = HOURLY_LIMIT - SPARE;
  let spent = 0, waited = 0, allowance = 0, skip = null;
  return {
    ...rate, ...p,
    get allowance() { return allowance; },
    get spent() { return spent; },
    get waited() { return waited; },
    get skip() { return skip; },
    async prepare() {
      if (rate.cooldownUntil?.()) { skip = "cooldown"; return this; }
      if (daily && rate.used(HOUR) > 0) { skip = "daily"; return this; }
      const best = wait ? p.allowance : runAllowance(p.used);
      if (best < MIN_RUN_CALLS) { skip = "busy"; return this; }
      if (wait && p.waitMs > 0) { await sleep(p.waitMs); waited += p.waitMs; }
      allowance = runAllowance(rate.used());
      if (allowance < MIN_RUN_CALLS) { skip = "busy"; allowance = 0; }
      return this;
    },
    room: () => spent < allowance,
    take() {
      if (spent >= allowance || rate.used() >= cap) return false;
      const ok = rate.take();
      if (ok) spent++;
      return ok;
    },
  };
}
export const skipLine = (pc) => ({
  cooldown: `Instagram Graph: skipped this run, Meta's stop holds until ${new Date(pc.cooldownUntil?.() || 0).toISOString()} (cooldown_until in .cache/ig-rate.json)`,
  daily: "Instagram Graph: skipped in the daily run's watch step, an hourly run called Graph within the hour (it reads the same accounts at :25)",
  busy: `Instagram Graph: skipped this run, ${pc.recent} calls in the last ${(WINDOW_MS - GUARD_MS) / 60000} minutes leave under ${MIN_RUN_CALLS} of the ${HOURLY_LIMIT - SPARE}`,
}[pc.skip] || "");

// Until the never-read backlog is under BACKLOG_LIMIT accounts, hashtag reads get HASHTAG_SHARE calls of the run, not their usual 90:
// the run's calls go to accounts nobody has read yet. Past that the harvest gets its full budget back.
export const BACKLOG_LIMIT = 50;
export const HASHTAG_SHARE = 30;
export const hashtagBudget = (backlog, full = Infinity) => (backlog >= BACKLOG_LIMIT ? Math.min(full, HASHTAG_SHARE) : full);

// Runs the never-read accounts need: real brands fill the room a run has beside the guessed cap, guessed handles go guessCap a run.
const runsFor = (real, guessed, room, guessCap) => Math.max(Math.ceil(real / Math.max(1, room - Math.min(guessCap, room))), guessed ? Math.ceil(guessed / Math.max(1, guessCap)) : 0);

// accounts: the watch list rows. tags: the hashtag tags this slot would read. hashtagCalls: the harvest's share of the run budget.
// -> { allowance, hashtagCalls, accountCalls, reads[], waiting, firstReadRuns, firstReadDays, steady }
// idx: wlib.eventIndex(events, sources), so accounts with an event on the map read first. used: calls the allowance counts (pace().recent);
// expiring: calls of the last hourly run that leave the window within GUARD_MS (shown, not counted). skip: the pacer's reason to read no Graph
// this run ("cooldown" | "daily" | "busy"), which makes the allowance 0.
export function planWatch({ accounts, now = new Date(), used = 0, expiring = 0, tags = [], hashtagCalls = 0, graphOn = true, guessCap = 15, all = false, idx = null, skip = null }) {
  const allowance = skip ? 0 : runAllowance(used);
  const ig = (a) => a.platform === "instagram" && a.status !== "dropped" && !wlib.graphSkipped(a, now);
  const due = accounts.filter((a) => (all ? a.status !== "dropped" : wlib.isDue(a, now, { graphOn })));
  const backlogCount = wlib.graphBacklog(accounts, now);
  hashtagCalls = Math.min(hashtagCalls, hashtagBudget(backlogCount, hashtagCalls));
  const room = Math.max(0, allowance - Math.min(allowance, hashtagCalls));
  const reads = [];
  let guesses = 0, waitingGuess = 0, waitingBudget = 0, shopReads = 0;
  const tiers = [0, 0, 0, 0, 0];
  for (const a of wlib.graphOrder(due, idx)) {
    if (!(graphOn && ig(a))) continue;
    if (a.guess) { if (guesses >= guessCap) { waitingGuess++; continue; } guesses++; }
    if (reads.length >= room) { waitingBudget++; continue; }
    reads.push(a);
    tiers[wlib.readTier(a, idx)]++;
    if (wlib.isShopCandidate(a)) shopReads++;
  }
  const eligible = accounts.filter(ig);
  const never = eligible.filter((a) => !a.graph_checked_at);
  // Coverage is figured for a full slot: the pacer gives every hourly run the whole allowance (calls from a run 55+ minutes back do not count).
  const slotRoom = Math.max(1, runAllowance(0) - Math.min(runAllowance(0), hashtagCalls));
  const neverGuess = never.filter((a) => a.guess).length, neverReal = never.length - neverGuess;
  const runsNeeded = runsFor(neverReal, neverGuess, slotRoom, guessCap);
  const runsNow = runsFor(neverReal, neverGuess, Math.max(1, room), guessCap); // at the allowance this run actually has
  // Steady state: reads a day the cadences ask for (24 h = 1, 72 h = 1/3, 168 h = 1/7) against what the cap allows.
  const demand = eligible.reduce((s, a) => s + 24 / (a.cadence_hours || wlib.cadenceFor(a, now)), 0);
  return {
    now, allowance, used, expiring, skip, tags, hashtagCalls, accountCalls: reads.length, room, reads, tiers, idx,
    due: due.length, eligible: eligible.length, waiting: { budget: waitingBudget, guessed: waitingGuess },
    slotRoom, unreadable: accounts.filter((a) => a.status === wlib.UNREADABLE).length,
    // shop candidates (rung 3): never a backlog, read behind the tier's other accounts; their share of this run's reads and of the daily demand
    shops: { reads: shopReads, never: never.filter(wlib.isShopCandidate).length, total: eligible.filter(wlib.isShopCandidate).length, readsPerDay: Math.round(eligible.filter(wlib.isShopCandidate).reduce((s, a) => s + 24 / (a.cadence_hours || wlib.cadenceFor(a, now)), 0)) },
    backlog: { count: backlogCount, cap: backlogCount >= BACKLOG_LIMIT ? HASHTAG_SHARE : null, runsNow, runsFresh: runsNeeded },
    firstRead: { accounts: never.length, real: neverReal, guessed: neverGuess, runs: runsNeeded, days: runsNeeded / RUNS_PER_DAY },
    steady: { readsPerDay: Math.round(demand), capacityPerDay: slotRoom * RUNS_PER_DAY },
  };
}

export const TIER_NAMES = ["proven", "real, first read", "re-read", "hashtag, first read", "guessed"]; // wlib.readTier 0..4; proven = an event on the map, a hit or status watching; shop candidates sit last inside their tier

export const hoursToCover = (n, perHour = HOURLY_LIMIT - 20) => n / perHour;

export function formatPlan(p, { limit = 40 } = {}) {
  const L = [];
  L.push(`dry plan (no network, nothing written)`);
  L.push(`Graph budget this run: ${p.allowance} calls (cap ${HOURLY_LIMIT} a ${WINDOW_MS / 60000}-minute window less ${SPARE} spare; ${p.used} used in the last ${(WINDOW_MS - GUARD_MS) / 60000} minutes${p.expiring ? `, ${p.expiring} more leave the window within ${GUARD_MS / 60000} minutes and the run waits for them` : ""}${p.skip ? `; Graph skipped: ${p.skip}` : ""})`);
  L.push(`hashtags: ${p.tags.length} tags in this slot's week list (${HASHTAG_LIMIT} unique per 7 days), up to ${p.hashtagCalls} calls: ${p.tags.slice(0, 12).join(", ")}${p.tags.length > 12 ? ", ..." : ""}`);
  L.push(`accounts: ${p.accountCalls} Graph reads (1 call each) of ${p.due} due; ${p.waiting.budget} wait for budget, ${p.waiting.guessed} guessed handles wait past the cap`);
  L.push(`total calls this run: ${Math.min(p.allowance, p.hashtagCalls) + p.accountCalls} of ${p.allowance}`);
  L.push(`pacing: ${PACING}`);
  L.push(`backlog: ${p.backlog.count} never-read accounts; ${p.backlog.runsNow} runs at this run's ${p.room} account reads (${p.backlog.runsFresh} on a fresh slot); hashtag reads ${p.backlog.cap ? `capped at ${p.backlog.cap} calls until the backlog is under ${BACKLOG_LIMIT}` : `back to the full budget (backlog under ${BACKLOG_LIMIT})`}; ${p.unreadable} accounts unreadable by Graph (never retried)`);
  L.push(`never read by Graph: ${p.firstRead.accounts} of ${p.eligible} Instagram accounts; ${p.firstRead.runs} runs = ${p.firstRead.days.toFixed(1)} days (${p.firstRead.real} real, ${p.firstRead.guessed} guessed) at ${RUNS_PER_DAY} runs a day, ${p.slotRoom} account reads a fresh run`);
  L.push(`steady state: cadences ask for about ${p.steady.readsPerDay} reads a day, the cap gives ${p.steady.capacityPerDay}`);
  if (p.shops) L.push(`shop candidates: ${p.shops.total} on the list (${p.shops.never} never read, not counted as backlog), ${p.shops.reads} of this run's reads, about ${p.shops.readsPerDay} reads a day at their cadences`);
  L.push(`read order by tier: ${TIER_NAMES.map((n, i) => `${p.tiers?.[i] || 0} ${n}`).join(", ")}`);
  L.push("order:");
  const ago = (t) => (t ? `, Graph read ${((new Date(p.now ?? Date.now()) - Date.parse(t)) / 86400000).toFixed(1)} days ago` : "");
  p.reads.slice(0, limit).forEach((a, i) => L.push(`  ${String(i + 1).padStart(3)}. @${a.handle} (${a.status}${a.guess ? ", guessed" : ""}${wlib.isShopCandidate(a) ? `, shop rank ${a.shop_rank ?? 1}` : ""}, ${TIER_NAMES[wlib.readTier(a, p.idx)]}${wlib.eventsOf(a, p.idx) ? ", events on the map" : ""}${ago(a.graph_checked_at)})`));
  if (p.reads.length > limit) L.push(`  ... and ${p.reads.length - limit} more`);
  return L.join("\n");
}
