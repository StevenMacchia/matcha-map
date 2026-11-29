// Dry planner for `npm run watch -- --dry`: which Instagram accounts the next run would read through the Graph API, in what order,
// how many calls that costs, and how long the whole list takes at the hourly cap. Pure: no network, no writes.
import * as wlib from "./watchlist.js";
import { runAllowance, HOURLY_LIMIT, HASHTAG_LIMIT } from "../adapters/instagram-graph.js";

export const RUNS_PER_DAY = 24; // the Windows scheduled task runs `npm run watch` at :25 every hour (the daily run's own watch step takes one slot)
export const PACING = "hourly at :25; the last run's calls leave the rolling hour as this one starts, so the run waits for them (at most 5 minutes) instead of losing them; a run ends when its calls are spent, the hour's counter says stop, or Meta answers code 4, 17 or 80002";

// ---- pacing -----------------------------------------------------------------------------------
// Meta allows HOURLY_LIMIT (200) calls in any rolling hour; we keep SPARE (20) of them for hand runs, so no rolling hour may hold more than 180.
// The hourly run starts at :25 and spends its calls in about two minutes, so when the next run starts, all of the last run's calls are still
// inside the rolling hour, about to leave it. Counting them (before 2026-11-29) gave back-to-back runs 163 and then 18 calls.
// Now a run's allowance counts only the calls younger than an hour less GUARD_MS (from runs that started within the last 55 minutes, such as a
// hand run or the daily run's watch step); the older ones are gone within GUARD_MS of the start, and the pacer waits for each to leave
// before it spends the call that would replace it. The cap itself is checked call by call: take() says no at 180 in the rolling hour.
export const SPARE = 20;
export const GUARD_MS = 5 * 60000;
const HOUR = 3600000;
// pace(calls, start) -> {used, recent, expiring, allowance}: calls are the rolling hour's timestamps (rate.calls()).
export function pace(calls = [], start = Date.now()) {
  const live = calls.filter((t) => t <= start && start - t < HOUR);
  const recent = live.filter((t) => start - t < HOUR - GUARD_MS).length;
  return { used: live.length, recent, expiring: live.length - recent, allowance: runAllowance(recent) };
}
// The run's view of the rate counter (ingest/adapters/instagram-graph.js createRate): the same counter, with this run's allowance, a call count,
// and ready(), which graph() awaits before every call. ready() sleeps while the rolling hour holds HOURLY_LIMIT - SPARE calls and its oldest call
// leaves the hour within GUARD_MS of the run's start; otherwise take() refuses and the run stops cleanly (graph() throws Stop).
// wait: false (WATCH_NO_WAIT=1) counts every call in the rolling hour, as before, and never sleeps.
export function createPacer(rate, { start = Date.now(), now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), wait = true } = {}) {
  const p = pace(rate.calls(), start);
  const allowance = wait ? p.allowance : runAllowance(p.used);
  const cap = HOURLY_LIMIT - SPARE;
  let spent = 0, waited = 0;
  return {
    ...rate, ...p, allowance,
    get spent() { return spent; },
    get waited() { return waited; },
    room: () => spent < allowance,
    take() {
      if (spent >= allowance || rate.used() >= cap) return false;
      const ok = rate.take();
      if (ok) spent++;
      return ok;
    },
    async ready() {
      while (wait && rate.used() >= cap) {
        const oldest = rate.calls()[0];
        if (oldest === undefined || oldest + HOUR > start + GUARD_MS + 1000) return; // a call that stays in the hour: take() says no
        const ms = Math.max(1, oldest + HOUR - now() + 50);
        await sleep(ms);
        waited += ms;
      }
    },
  };
}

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
// expiring: calls of the last hourly run that leave the rolling hour within GUARD_MS (shown, not counted).
export function planWatch({ accounts, now = new Date(), used = 0, expiring = 0, tags = [], hashtagCalls = 0, graphOn = true, guessCap = 15, all = false, idx = null }) {
  const allowance = runAllowance(used);
  const ig = (a) => a.platform === "instagram" && a.status !== "dropped" && !wlib.graphSkipped(a, now);
  const due = accounts.filter((a) => (all ? a.status !== "dropped" : wlib.isDue(a, now, { graphOn })));
  const backlogCount = wlib.graphBacklog(accounts, now);
  hashtagCalls = Math.min(hashtagCalls, hashtagBudget(backlogCount, hashtagCalls));
  const room = Math.max(0, allowance - Math.min(allowance, hashtagCalls));
  const reads = [];
  let guesses = 0, waitingGuess = 0, waitingBudget = 0;
  const tiers = [0, 0, 0, 0, 0];
  for (const a of wlib.graphOrder(due, idx)) {
    if (!(graphOn && ig(a))) continue;
    if (a.guess) { if (guesses >= guessCap) { waitingGuess++; continue; } guesses++; }
    if (reads.length >= room) { waitingBudget++; continue; }
    reads.push(a);
    tiers[wlib.readTier(a, idx)]++;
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
    now, allowance, used, expiring, tags, hashtagCalls, accountCalls: reads.length, room, reads, tiers, idx,
    due: due.length, eligible: eligible.length, waiting: { budget: waitingBudget, guessed: waitingGuess },
    slotRoom, unreadable: accounts.filter((a) => a.status === wlib.UNREADABLE).length,
    backlog: { count: backlogCount, cap: backlogCount >= BACKLOG_LIMIT ? HASHTAG_SHARE : null, runsNow, runsFresh: runsNeeded },
    firstRead: { accounts: never.length, real: neverReal, guessed: neverGuess, runs: runsNeeded, days: runsNeeded / RUNS_PER_DAY },
    steady: { readsPerDay: Math.round(demand), capacityPerDay: slotRoom * RUNS_PER_DAY },
  };
}

export const TIER_NAMES = ["proven", "real, first read", "re-read", "hashtag, first read", "guessed"]; // wlib.readTier 0..4; proven = an event on the map, a hit or status watching

export const hoursToCover = (n, perHour = HOURLY_LIMIT - 20) => n / perHour;

export function formatPlan(p, { limit = 40 } = {}) {
  const L = [];
  L.push(`dry plan (no network, nothing written)`);
  L.push(`Graph budget this run: ${p.allowance} calls (cap ${HOURLY_LIMIT}/hour less ${SPARE} spare; ${p.used} used by runs that started in the last 55 minutes${p.expiring ? `, ${p.expiring} more from the last hourly run leave the rolling hour within ${GUARD_MS / 60000} minutes and the run waits for them` : ""})`);
  L.push(`hashtags: ${p.tags.length} tags in this slot's week list (${HASHTAG_LIMIT} unique per 7 days), up to ${p.hashtagCalls} calls: ${p.tags.slice(0, 12).join(", ")}${p.tags.length > 12 ? ", ..." : ""}`);
  L.push(`accounts: ${p.accountCalls} Graph reads (1 call each) of ${p.due} due; ${p.waiting.budget} wait for budget, ${p.waiting.guessed} guessed handles wait past the cap`);
  L.push(`total calls this run: ${Math.min(p.allowance, p.hashtagCalls) + p.accountCalls} of ${p.allowance}`);
  L.push(`pacing: ${PACING}`);
  L.push(`backlog: ${p.backlog.count} never-read accounts; ${p.backlog.runsNow} runs at this run's ${p.room} account reads (${p.backlog.runsFresh} on a fresh slot); hashtag reads ${p.backlog.cap ? `capped at ${p.backlog.cap} calls until the backlog is under ${BACKLOG_LIMIT}` : `back to the full budget (backlog under ${BACKLOG_LIMIT})`}; ${p.unreadable} accounts unreadable by Graph (never retried)`);
  L.push(`never read by Graph: ${p.firstRead.accounts} of ${p.eligible} Instagram accounts; ${p.firstRead.runs} runs = ${p.firstRead.days.toFixed(1)} days (${p.firstRead.real} real, ${p.firstRead.guessed} guessed) at ${RUNS_PER_DAY} runs a day, ${p.slotRoom} account reads a fresh run`);
  L.push(`steady state: cadences ask for about ${p.steady.readsPerDay} reads a day, the cap gives ${p.steady.capacityPerDay}`);
  L.push(`read order by tier: ${TIER_NAMES.map((n, i) => `${p.tiers?.[i] || 0} ${n}`).join(", ")}`);
  L.push("order:");
  const ago = (t) => (t ? `, Graph read ${((new Date(p.now ?? Date.now()) - Date.parse(t)) / 86400000).toFixed(1)} days ago` : "");
  p.reads.slice(0, limit).forEach((a, i) => L.push(`  ${String(i + 1).padStart(3)}. @${a.handle} (${a.status}${a.guess ? ", guessed" : ""}, ${TIER_NAMES[wlib.readTier(a, p.idx)]}${wlib.eventsOf(a, p.idx) ? ", events on the map" : ""}${ago(a.graph_checked_at)})`));
  if (p.reads.length > limit) L.push(`  ... and ${p.reads.length - limit} more`);
  return L.join("\n");
}
