// Dry planner for `npm run watch -- --dry`: which Instagram accounts the next run would read through the Graph API, in what order,
// how many calls that costs, and how long the whole list takes at the hourly cap. Pure: no network, no writes.
import * as wlib from "./watchlist.js";
import { runAllowance, HOURLY_LIMIT, HASHTAG_LIMIT, WINDOW_MS, USAGE_KEYS, usagePct, usageTop, USAGE_START_MAX, USAGE_PLAN_MAX, APP_USAGE_STOP, USAGE_CLEAR, CLEAN_RUNS } from "../adapters/instagram-graph.js";

export const RUNS_PER_DAY = 24; // the Windows scheduled task runs `npm run watch` at :25 every hour (the daily run's own watch step takes one slot)
export const PACING = "hourly at :25; a 62-minute window, capped at 180; the last hourly run's calls leave within 5 minutes and the run waits for them once, up front; under 40 calls the run skips Graph; a probe reads Meta's usage first (the run plans on X-App-Usage; X-Business-Use-Case-Usage can only lower the plan or stop the run; a regain time Meta gives holds Graph at least that long): at 70% or more no Graph work, else the run is sized to keep the highest number under 85% and ends its Graph work at a 75% reading; Meta's stop (or an 85% reading) holds Graph until the next hourly run, a usage stop until a probe reads under 60%; the cost of a call is the highest measured in the last day, and after a stop the plan is halved until two runs in a row end without one; the full read (25 posts, pictures) only for watching brands with a recent hit or an upcoming event, 12 posts and four fields for the rest; the daily run's watch step reads no Graph";

// ---- pacing -----------------------------------------------------------------------------------
// Meta allows HOURLY_LIMIT (200) calls in a rolling hour; we keep SPARE (20) for hand runs, so no window may hold more than 180. A window is
// WINDOW_MS, an hour plus a 2-minute guard: on 2026-11-29 18:25Z Meta refused (code 4) the first call after our 60-minute count said there was room.
// The hourly run starts at :25 and spends its calls in about two minutes, so the last hourly run's calls are still in the window when the next
// one starts, about to leave. A run's allowance counts the calls younger than WINDOW_MS - GUARD_MS (57 minutes); the older ones leave within
// GUARD_MS, and the run waits for them once, up front, before its first call. A run whose allowance would still be under MIN_RUN_CALLS skips its
// Graph reads with one log line instead of spending a few calls into a refusal. Meta's stop (code 4, 17, 80002) or an X-App-Usage reading of
// 85% holds Graph until the next hourly run, for every caller of the counter (rung 6 below adds the usage probe and hold). The daily run's own watch step (MATCHA_DAILY_CHILD) reads no Graph when any run called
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
// ---- app usage, rung 6 (2026-11-29) ----------------------------------------------------------------
// From 19:25Z every hourly run was stopped by Meta at 52 to 124 calls of our own count: the bound was X-App-Usage's total_time (92% at 124 calls),
// the processing time of business_discovery reads, not the call count. So a run asks Meta first: one probe call (our own id, fields=id) reads
// the header, and the run is sized on the highest of the three numbers. At USAGE_START_MAX (70) or more no Graph work starts; otherwise the
// run gets floor((APP_USAGE_STOP - highest) / cost) calls, cost being the points one call adds to the highest number (learned from each run's
// last reading over our calls in the hour before it, DEFAULT_COST until then); a reading of USAGE_PLAN_MAX (75) during the run ends its Graph
// work, and one of APP_USAGE_STOP (85) is a usage stop that holds until a later probe reads under USAGE_CLEAR (60). The last reading is kept (rung 7: every one, usage_log).
export const DEFAULT_COST = 0.75; // 124 calls to 92% on 2026-11-29 23:25Z, all full reads: 0.74 points a call
export const MIN_USAGE_CALLS = 10; // fewer than this by usage: skip, the probe was the run's only call
export const LEARN_MIN_CALLS = 10; // a run this short says little about the cost of a call
// Our own calls leave Meta's hour while a run spends: a run that starts at :25 finds the last run's calls 53 to 60 minutes old, still in the
// reading, and they leave as it goes. The pacer counts on that instead of waiting for all of them before it starts (waiting made each run start
// later than the last, and in the replay of 11-29 the drift reached the wait's ceiling within four hours): the run's room is the reading's room
// plus our calls that leave Meta's hour (META_WINDOW_MS, 64 minutes since rung 7) within USAGE_WAIT_MS, and near USAGE_PLAN_MAX each call
// waits (ready(), awaited by graph() before it takes a call) until one of ours has left. A probe at USAGE_START_MAX or over waits once, until the
// reading less what our leaving calls took is USAGE_MARGIN under it, and probes again. The waits of a run together stay within USAGE_WAIT_MS.
// ---- rung 7 (2026-11-30): why 40 calls took the 01:25Z run to 85% ---------------------------------------------------------------------
// The record is .cache/ig-rate.json and .cache/watch.log; rung 6 kept only the last reading, so the per-answer readings of the run are gone (usage_log
// keeps them from rung 7 on). What it holds: the 00:25Z run took its probe at 00:25:02, waited 123 s, made 147 calls from 00:27:05 to 00:31:04 and
// stopped on 85% (call_count 57, total_time 85). The 01:25Z run took its probe at 01:25:02, waited 301 s on the count, made 40 calls in 27 s
// (01:30:03 to 01:30:30) and stopped on 85% (call_count 63, total_time 85) at 01:30:31. Neither log line has a "probe read" part: both probes came
// back with no X-App-Usage, and at 01:25Z, under the usage hold, a probe that failed would have kept the hold, so its answer came without the header.
// With no probe reading rung 6 had no `first`, and everything it built on `first` was off: no usage sizing (the 70 was the count's, 180 less the
// 00:25Z calls still in our 62 minutes after the wait), no cost learned (usage_cost was never written; DEFAULT_COST stood), no ready() pacing, and
// no 75% end, since lastThisRun() only took readings at or after `first`. Only graph()'s own check at 85% was left, and that is what stopped both
// runs. Why 40 calls were enough: Meta still counted the 00:25Z calls at 01:30:31. call_count went from 57% over about 150 of our calls to 63%,
// which at the same 0.38 points a call is about 166 calls: the 40 new ones and about 126 of the 147, whose youngest was 59 and oldest 63 minutes
// old. Our calls younger than 63 minutes at 01:30:31 number 168, younger than 60 only 68, so Meta's hour, as its header shows it, ran about 63
// minutes, not the 61 rung 6 assumed. total_time 85 over those 168 is about 0.5 points a call (0.57 at 00:31Z). Had the probe read, it would have
// read 75 to 84% at 01:25:02 (148 calls at 0.51 to 0.57, none of them gone yet), and the run would have held. So a cost learned from the mean of a heavy run was
// not the fault (no cost was learned at all), and readings arriving on only some answers was not either (graph() noted every answer's reading;
// the 75% end looked at none of them): the probe gave nothing to start from, the 75% end ignored the answers' readings, and the last run's calls
// stay in Meta's hour longer than we thought. So META_WINDOW_MS is 64 minutes (63 seen and a minute of margin), and (step 3) a probe with no reading
// leaves the run the last stored reading, as it stands by estimate(), every reading of the run counts, and the run's Graph work ends at 75% by
// projection: once the latest reading (as it stands now, after a wait), plus the cost of our calls taken since the call that carried it (in flight, or answered
// with no reading) and of the next one would reach USAGE_PLAN_MAX, ready() waits for one of our calls to leave Meta's hour (within the wait
// budget) or the run stops there, without waiting for a reading over 75. take() checks the same projection for callers that skip ready().
export const META_WINDOW_MS = 64 * 60000;
// The 63 minutes themselves: the cost of a call is measured over our calls this young (finish), since the minute of margin above would count calls
// Meta has let go and make the cost come out low.
export const META_SEEN_MS = 63 * 60000;
export const USAGE_WAIT_MS = 10 * 60000;
export const USAGE_MARGIN = 5;
// Our calls in Meta's hour at `at` that leave it within ms.
export const leavingWithin = (calls, at, ms) => calls.filter((t) => at - t < META_WINDOW_MS && at - t + ms >= META_WINDOW_MS).length;
// The reading u as it stands at `at`: its share of our calls in it (younger than META_SEEN_MS when it was read, so surely in it) that have not
// left by `at` (older than META_WINDOW_MS, so surely gone): Meta's hour is somewhere between the two, and either way this errs high (rung 7; rung 6 took a
// cost off for each call that left, and with the high-end cost of step 2 that would let a reading fall faster than it does). A reading with none
// of our calls in it stands until an hour after it was read. calls: rate.calls(2 h), since a reading's calls can be two hours old by now.
export function estimate(u, calls, at) {
  const pct = u.pct ?? usagePct(u);
  const inIt = calls.filter((t) => t <= u.at && u.at - t < META_SEEN_MS);
  if (!inIt.length) return at - u.at < META_WINDOW_MS ? pct : 0;
  return (pct * inIt.filter((t) => at - t < META_WINDOW_MS).length) / inIt.length;
}
// ms until the next of our calls leaves Meta's hour, or null.
const nextLeave = (calls, at) => { const l = calls.filter((t) => t + META_WINDOW_MS > at).map((t) => t + META_WINDOW_MS - at); return l.length ? Math.min(...l) : null; };
// The wait (<= budget) until the reading u, as our calls leave Meta's hour (estimate), is under bar; null when no wait within the budget gets there.
export function usageWaitMs(calls, at, u, bar = USAGE_START_MAX - USAGE_MARGIN, budget = USAGE_WAIT_MS) {
  const live = calls.filter((t) => at - t < META_WINDOW_MS).sort((x, y) => x - y);
  for (let i = 0; i < live.length; i++) {
    const ms = live[i] + META_WINDOW_MS - at + 1000;
    if (ms > budget) break;
    if (estimate(u, calls, at + ms) < bar) return Math.max(0, ms);
  }
  return null;
}
const clampCost = (c) => Math.min(3, Math.max(0.2, c));
const fmtUsage = (u) => USAGE_KEYS.map((k) => `${k} ${+u[k] || 0}%`).join(", ");
const r1 = (x) => Math.round(x * 10) / 10;

// The run's view of the rate counter (ingest/adapters/instagram-graph.js createRate): the same counter with this run's allowance and a call count.
// await prepare() before the first call: it decides skip ("cooldown" | "hold" | "daily" | "busy" | "usage" | null), probes Meta's usage, waits
// when that is worth it, and fixes the allowance from the window and from the reading. ready() (graph() awaits it) paces calls near
// USAGE_PLAN_MAX. take() says no whenever the window holds 180, whoever spent them, and once a reading this run reaches USAGE_PLAN_MAX.
// finish() learns the cost of a call. wait: false (WATCH_NO_WAIT=1) never sleeps: the allowance counts the whole window. daily: this is the
// daily run's watch step. probe: async () => the X-App-Usage reading or null (instagram-graph.js probeUsage); none: the count alone paces the run.
export function createPacer(rate, { start = Date.now(), now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), wait = true, daily = false, probe = null } = {}) {
  const p = pace(rate.calls(), start);
  const cap = HOURLY_LIMIT - SPARE;
  let spent = 0, waited = 0, allowance = 0, skip = null, first = null, byUsage = null, cost = null, probeError = null, stopped = null, learned = null;
  let usageWait = 0, credit = 0, paced = 0, probed = false, probeInfo = null, halved = null, cleanAfter = undefined;
  const answers = {};
  let bucFirst = null, bucRoom = null, byBuc = false;
  const ours = () => rate.calls(2 * HOUR); // a reading's calls can be up to two hours old
  cost = rate.usageCost?.() || DEFAULT_COST;
  let napAt = 0; // when the run last woke from a wait
  const nap = async (ms) => { await sleep(ms); waited += ms; napAt = now(); };
  // The latest reading taken by this run (the probe's or an answer's): every reading since the run started counts, whether or not the probe had one
  // (rung 6 took only those at or after the probe's, so with no probe reading it looked at none, and the 01:25Z run of 2026-11-30 ran to 85%).
  const lastThisRun = () => { const u = rate.lastUsage?.(); return u && u.at >= start ? u : null; };
  // No probe reading: the last stored one (rate.lastUsage, the last 62 minutes), as it stands now by estimate(); null when there is none.
  const stored = () => {
    const l = rate.lastUsage?.();
    if (!l) return null;
    return { ...l, top: l.top || usageTop(l), pct: r1(Math.max(0, estimate(l, ours(), now()))), at: now(), sent: now(), seq: rate.seq?.(), stored: true, read: usagePct(l), readAt: l.at };
  };
  // The projection at the next call: the latest reading as it stands now, plus cost for each of our calls taken after the call that carried it
  // and for the next one.
  const projection = () => {
    const u = lastThisRun() || first, calls = ours(), t = now();
    if (!u || cost == null) return null;
    // by the call count when there is one (seq), else by time
    const after = u.seq != null && rate.seq ? Math.max(0, rate.seq() - u.seq) : calls.filter((x) => x > (u.sent ?? u.at) && x <= t).length;
    // The reading as Meta gave it; less what our leaving calls took (estimate) only once the run has waited for them since: our 64 minutes are a
    // minute longer than Meta's, so between readings estimate() can let a reading fall before Meta's does.
    const est = napAt > (u.at ?? 0) ? estimate(u, calls, t) : u.pct ?? usagePct(u);
    return { u, est, after, pct: est + cost * (after + 1) };
  };
  const projStop = (pr) => { if (!stopped) stopped = { ...pr.u, pct: r1(pr.pct), read: usagePct(pr.u), after: pr.after, top: pr.u.top || usageTop(pr.u), projected: true }; };
  // Rung 9: the business-use-case reading this run (the probe's, so far): a check apart from x-app-usage that can only lower the plan or stop the
  // run. On 2026-11-30 03:25Z the probe's read 1% while x-app-usage stood at about 18%; rung 8 took the 1% as the start (265 calls of room).
  const bucNow = () => { const b = rate.lastBuc?.(); return b && b.at >= start ? b : null; };
  const usageStop = () => {
    const u = lastThisRun(), b = bucNow();
    if (u && usagePct(u) >= USAGE_PLAN_MAX && !stopped) stopped = { ...u, pct: usagePct(u) };
    if (b && b.pct >= USAGE_PLAN_MAX && !stopped) stopped = { ...b, buc: true };
    return !!stopped;
  };
  async function readUsage() {
    if (!probe || probed) return null;
    probed = true;
    try {
      const u = await probe();
      probeInfo = rate.lastProbe?.() || null;
      return u ? { ...u, pct: usagePct(u), top: usageTop(u), at: rate.lastUsage?.()?.at ?? now(), sent: rate.lastUsage?.()?.sent, seq: rate.lastUsage?.()?.seq } : null;
    } catch (e) { probeError = e.message; return null; }
  }
  return {
    ...rate, ...p,
    get allowance() { return allowance; },
    get spent() { return spent; },
    get waited() { return waited; },
    get skip() { return skip; },
    get first() { return first; },
    get byUsage() { return byUsage; },
    get cost() { return cost; },
    get probeError() { return probeError; },
    get stopped() { return stopped; },
    get learned() { return learned; },
    get usageWait() { return usageWait; },
    get paced() { return paced; },
    get credit() { return credit; },
    get probeInfo() { return probeInfo; },
    get answers() { return answers; },
    get bucFirst() { return bucFirst; },
    get bucRoom() { return bucRoom; },
    get byBuc() { return byBuc; },
    // Each answer's usage headers, tallied for the run's log line (rung 8), and passed on to the rate file's per-kind record.
    noteAnswer(kind, names) { const key = `${kind}: ${names.join(" + ") || "none"}`; answers[key] = (answers[key] || 0) + 1; rate.noteAnswer?.(kind, names); },
    get halved() { return halved; },
    get cleanAfter() { return cleanAfter; },
    async prepare() {
      rate.fixHalve?.();
      if (rate.cooldownUntil?.()) { skip = "cooldown"; return this; }
      if (rate.usageHold?.()) {
        // A usage stop holds until a probe reads under USAGE_CLEAR. A failed probe keeps it; an answer with no header at all cannot be judged and lifts it.
        const u = (await readUsage()) || (probeError ? null : stored());
        if (rate.cooldownUntil?.()) { skip = "cooldown"; return this; } // the probe itself was refused (code 4) or read APP_USAGE_STOP
        const b = bucNow();
        if ((u && u.pct >= USAGE_CLEAR) || (b && b.pct >= USAGE_CLEAR) || (!u && !b && (probeError || !probe))) { first = u; bucFirst = b; skip = "hold"; return this; }
        rate.clearHold();
        first = u;
      }
      if (daily && rate.used(HOUR) > 0) { skip = "daily"; return this; }
      const best = wait ? p.allowance : runAllowance(p.used);
      if (best < MIN_RUN_CALLS) { skip = "busy"; return this; }
      if (!first) first = (await readUsage()) || stored();
      if (rate.cooldownUntil?.()) { skip = "cooldown"; return this; }
      if (first && wait && first.pct >= USAGE_START_MAX) {
        const ms = usageWaitMs(ours(), now(), first);
        if (ms != null) {
          await nap(ms); usageWait = ms;
          probed = false;
          first = (await readUsage()) || stored() || first;
          if (rate.cooldownUntil?.()) { skip = "cooldown"; return this; }
        }
      }
      bucFirst = bucNow();
      if (bucFirst && bucFirst.pct >= USAGE_START_MAX) { skip = "usage"; return this; }
      if (first) {
        if (first.pct >= USAGE_START_MAX) { skip = "usage"; return this; }
        // credit: the calls' worth of points that our calls leaving Meta's hour within what is left of the wait budget free (ready() waits for them)
        credit = wait ? Math.floor((first.pct - estimate(first, ours(), now() + Math.max(0, USAGE_WAIT_MS - usageWait))) / cost) : 0;
        byUsage = Math.max(0, Math.floor((APP_USAGE_STOP - first.pct) / cost)) + credit;
      }
      // the business-use-case check: its room at the same cost, taken only when it is the smaller
      if (bucFirst) {
        bucRoom = Math.max(0, Math.floor((APP_USAGE_STOP - bucFirst.pct) / cost));
        if (byUsage == null || bucRoom < byUsage) { byUsage = bucRoom; byBuc = true; }
      }
      // The count wait (rung 5) only when the whole window, counted now, leaves less than the run would spend.
      const target = Math.min(byUsage ?? Infinity, p.allowance);
      const left = start + p.waitMs - now();
      if (wait && left > 0 && runAllowance(rate.used()) < target) await nap(left);
      allowance = Math.min(runAllowance(rate.used()), byUsage ?? Infinity);
      if (runAllowance(rate.used()) < MIN_RUN_CALLS) { skip = "busy"; allowance = 0; return this; }
      if ((first || bucFirst) && allowance < MIN_USAGE_CALLS) { skip = "usage"; allowance = 0; return this; }
      // After a stop, half the plan until CLEAN_RUNS runs in a row end without one (rung 7 step 2). After the checks above, so a halved run still
      // reads, and can count toward lifting it.
      const h = rate.halve?.();
      if (h) { halved = { from: allowance, clean: +h.clean || 0, since: h.since }; allowance = Math.max(1, Math.floor(allowance / 2)); }
      return this;
    },
    // Before each call: near USAGE_PLAN_MAX, wait for one of our calls to leave Meta's hour (within what is left of USAGE_WAIT_MS); no such
    // call, or the wait spent: the run's Graph work ends here.
    async ready() {
      if (stopped || skip) return;
      for (;;) {
        const pr = projection();
        if (!pr || pr.pct < USAGE_PLAN_MAX) return;
        const nl = nextLeave(ours(), now());
        if (!wait || nl == null || usageWait + paced + nl + 1000 > USAGE_WAIT_MS) { projStop(pr); return; }
        await nap(nl + 1000); paced += nl + 1000;
      }
    },
    room: () => spent < allowance && !usageStop(),
    take() {
      if (spent >= allowance || rate.used() >= cap || usageStop()) return false;
      const pr = projection();
      if (pr && pr.pct >= USAGE_PLAN_MAX) { projStop(pr); return false; }
      const ok = rate.take();
      if (ok) spent++;
      return ok;
    },
    stopWhy: () => (stopped ? `Instagram Graph: app usage ${stopped.projected ? `projected ${stopped.pct}% (${stopped.top}): the last reading, ${r1(stopped.read)}%, as it stands now, plus ${stopped.after + 1} calls at ${cost} points would reach ${USAGE_PLAN_MAX}%, and no wait within the run's budget gets under it` : `read ${stopped.pct}% (${stopped.top}), at or over ${USAGE_PLAN_MAX}%`}; no more Graph work this run` : null),
    // After the run: the points of the highest number one call adds, from the run's last reading over our calls in the hour before it (blended
    // with what was known). A first-to-last delta would come out low, since our calls leave the hour during a run; anything else that spends on
    // the token makes this one high, which errs the safe way.
    // Halving: a run that read Graph with the halving on and ended without a stop counts toward lifting it (rate.stop() resets the count).
    finish() {
      const h = rate.halve?.();
      if (h && spent > 0 && h.since < start) cleanAfter = rate.noteCleanRun?.() ?? null;
      const last = lastThisRun();
      if (!first || !last || !(last.at > first.at) || spent < LEARN_MIN_CALLS) return null;
      const inHour = ours().filter((t) => t <= last.at && last.at - t < META_SEEN_MS).length;
      if (inHour < LEARN_MIN_CALLS) return null;
      const measured = clampCost(usagePct(last) / inHour);
      rate.addUsageCost?.(measured, spent);
      const next = rate.usageCost?.() ?? measured;
      learned = { measured, next, last, inHour };
      return learned;
    },
  };
}
export const skipLine = (pc) => ({
  cooldown: `Instagram Graph: skipped this run, Meta's stop (${pc.cooldownWhy?.() || "rate limit"}) holds until ${new Date(pc.cooldownUntil?.() || 0).toISOString()} (cooldown_until in .cache/ig-rate.json)`,
  hold: `Instagram Graph: skipped this run, held after an app-usage stop: ${pc.first?.stored ? `the probe had no x-app-usage and the last one (${pc.first.read}% at ${new Date(pc.first.readAt).toISOString().slice(11, 16)}Z) stands at about` : "the probe read"} ${pc.first?.pct}% (${pc.first?.top}), not under ${USAGE_CLEAR}%`,
  daily: "Instagram Graph: skipped in the daily run's watch step, an hourly run called Graph within the hour (it reads the same accounts at :25)",
  busy: `Instagram Graph: skipped this run, ${pc.recent} calls in the last ${(WINDOW_MS - GUARD_MS) / 60000} minutes leave under ${MIN_RUN_CALLS} of the ${HOURLY_LIMIT - SPARE}`,
  usage: pc.bucFirst && pc.bucFirst.pct >= USAGE_START_MAX ? `Instagram Graph: skipped this run, the business-use-case header read ${pc.bucFirst.pct}% (${pc.bucFirst.top}), at or over ${USAGE_START_MAX}% (it can only lower the plan or stop the run)` : `Instagram Graph: skipped this run, ${pc.first?.stored ? `the probe had no x-app-usage and the last one (${pc.first.read}% at ${new Date(pc.first.readAt).toISOString().slice(11, 16)}Z) stands at about` : "app usage read"} ${pc.first?.pct}% (${pc.first?.top})${pc.first?.pct >= USAGE_START_MAX ? `, at or over ${USAGE_START_MAX}%${pc.usageWait ? ` after a ${Math.round(pc.usageWait / 1000)} s wait` : ""}` : `, room for under ${MIN_USAGE_CALLS} calls at ${pc.cost} points a call`}`,
}[pc.skip] || "");
// One line a run: the last reading, all three numbers, which is highest; how the run was sized on it; what it cost.
export function usageLine(pc, rate = pc) {
  const last = rate.lastUsage?.();
  if (!last && !pc.first) return `app usage: no X-App-Usage reading${pc.probeError ? ` (probe failed: ${pc.probeError})` : pc.probeInfo && !pc.probeInfo.reading ? ` (Meta usage headers on the probe's answer: ${pc.probeInfo.headers?.join(", ") || "none"})` : ""}; the run was paced on our own count`;
  const u = last || pc.first;
  const parts = [`app usage: last reading ${fmtUsage(u)}, highest ${u.top || usageTop(u)} at ${new Date(u.at).toISOString().slice(11, 16)}Z`];
  if (pc.first) parts.push(`${pc.usageWait ? `waited ${Math.round(pc.usageWait / 1000)} s for our last run's calls to leave Meta's hour, then the ` : ""}${pc.first.stored ? `probe had no x-app-usage (usage headers on its answer: ${pc.probeInfo?.headers?.join(", ") || "none"}), so the run planned on the last x-app-usage reading, ${pc.first.read}% at ${new Date(pc.first.readAt).toISOString().slice(11, 16)}Z, about` : "probe read"} ${pc.first.pct}%${pc.first.stored ? " by then" : ""}${pc.byUsage != null ? `, ${pc.byUsage} calls of usage room at ${pc.cost} points a call${pc.credit ? ` (${pc.credit} of them for our calls that leave Meta's hour during the run)` : ""}` : ""}`);
  if (!pc.first && pc.probeInfo && !pc.probeInfo.reading) parts.push(`the probe's answer carried no X-App-Usage (Meta usage headers on it: ${pc.probeInfo.headers?.join(", ") || "none"})`);
  if (pc.bucFirst) parts.push(`business-use-case check: the probe's x-business-use-case-usage read ${pc.bucFirst.pct}% (${pc.bucFirst.top})${pc.bucRoom != null ? `, room for ${pc.bucRoom} calls, ${pc.byBuc ? "which lowered the plan" : "not lower than the plan (it never raises it)"}` : ""}`);
  if (pc.answers && Object.keys(pc.answers).length) parts.push(`usage headers on the run's answers: ${Object.entries(pc.answers).map(([k, n]) => `${k} ${n}`).join("; ")}`);
  if (pc.paced) parts.push(`paced ${Math.round(pc.paced / 1000)} s near ${USAGE_PLAN_MAX}%`);
  if (pc.stopped) parts.push(`stopped ${pc.stopped.projected ? `by projection at ${pc.stopped.pct}% (last reading ${r1(pc.stopped.read)}%)` : `at ${pc.stopped.pct}%`} after ${pc.spent} calls`);
  if (pc.halved) parts.push(`plan halved after the stop at ${new Date(pc.halved.since).toISOString().slice(11, 16)}Z (${pc.halved.from} to ${Math.floor(pc.halved.from / 2)} calls; ${pc.cleanAfter === undefined ? "this run does not count toward lifting it" : pc.cleanAfter === null ? `lifted: ${CLEAN_RUNS} runs in a row without a stop` : `${pc.cleanAfter.clean} of ${CLEAN_RUNS} runs without a stop`})`);
  if (pc.learned) parts.push(`this run ${pc.first.pct}% to ${usagePct(pc.learned.last)}% over ${pc.spent} calls; ${usagePct(pc.learned.last)}% over our ${pc.learned.inHour} calls in Meta's hour is ${pc.learned.measured.toFixed(2)} points a call, planning cost now ${pc.learned.next.toFixed(2)} (the highest of the last day)`);
  return parts.join("; ");
}

// Until the never-read backlog is under BACKLOG_LIMIT accounts, hashtag reads get HASHTAG_SHARE calls of the run, not their usual 90:
// the run's calls go to accounts nobody has read yet. Past that the harvest gets its full budget back.
export const BACKLOG_LIMIT = 50;
export const HASHTAG_SHARE = 30;
export const hashtagBudget = (backlog, full = Infinity) => (backlog >= BACKLOG_LIMIT ? Math.min(full, HASHTAG_SHARE) : full);
// Slot protection: the calls held for the due fixed tags ahead of the fast lane: what their first reads cost (hashtags.js slotReserve), never more
// than the harvest's share or the run's allowance. A run Meta holds or cools down has no allowance, so it holds nothing.
export const slotHold = (allowance, reserve, share = Infinity) => Math.max(0, Math.min(reserve, share, allowance));

// Runs the never-read accounts need: real brands fill the room a run has beside the guessed cap, guessed handles go guessCap a run.
const runsFor = (real, guessed, room, guessCap) => Math.max(Math.ceil(real / Math.max(1, room - Math.min(guessCap, room))), guessed ? Math.ceil(guessed / Math.max(1, guessCap)) : 0);

// accounts: the watch list rows. tags: the hashtag tags this slot would read. hashtagCalls: the harvest's share of the run budget.
// -> { allowance, hashtagCalls, accountCalls, reads[], waiting, firstReadRuns, firstReadDays, steady }
// idx: wlib.eventIndex(events, sources), so accounts with an event on the map read first. used: calls the allowance counts (pace().recent);
// expiring: calls of the last hourly run that leave the window within GUARD_MS (shown, not counted). skip: the pacer's reason to read no Graph
// this run ("cooldown" | "daily" | "busy"), which makes the allowance 0.
// usage: {pct, top, at, cost} from the last X-App-Usage reading (dry run: the real run probes first, and a reading only falls with time, so this is a floor
// on what the run gets); the allowance is then also floor((APP_USAGE_STOP - pct) / cost).
// reserve: the calls the due fixed hashtag tags need for their first read (hashtags.js slotReserve().calls); they are held ahead of the fast lane.
export function planWatch({ accounts, now = new Date(), used = 0, expiring = 0, tags = [], hashtagCalls = 0, reserve = 0, graphOn = true, guessCap = 15, all = false, idx = null, skip = null, usage = null }) {
  const byUsage = usage?.pct != null && !skip ? Math.max(0, Math.floor((APP_USAGE_STOP - usage.pct) / usage.cost)) + (usage.credit || 0) : null;
  if (usage?.pct != null && !skip && usage.pct >= USAGE_START_MAX) skip = "usage";
  const full = skip ? 0 : byUsage != null ? Math.min(runAllowance(used), byUsage) : runAllowance(used);
  const allowance = usage?.halve && !skip ? Math.floor(full / 2) : full;
  const ig = (a) => a.platform === "instagram" && a.status !== "dropped" && !wlib.graphSkipped(a, now);
  const due = accounts.filter((a) => (all ? a.status !== "dropped" : wlib.isDue(a, now, { graphOn })));
  const backlogCount = wlib.graphBacklog(accounts, now);
  hashtagCalls = Math.min(hashtagCalls, hashtagBudget(backlogCount, hashtagCalls));
  const share = hashtagCalls; // the harvest share of a slot, before this run's fast lane takes its reads
  // The priority fast lane (watchlist.js fastLane) reads first, before the hashtags (ingest/watch.js); the hashtags then get their share of what is
  // left, and the rest of the accounts what is left after that. The allowance is the pacer's either way: this orders the run, it adds no call.
  const order = wlib.graphOrder(due, idx).filter((a) => graphOn && ig(a));
  const fastDue = order.filter(wlib.fastLane);
  // Slot protection (2026-12-05): a due slot's fixed tags keep their first reads; the fast lane gets the allowance less that reservation.
  const reserved = slotHold(allowance, reserve, hashtagCalls);
  const fastReads = Math.min(allowance - reserved, fastDue.filter((a) => !a.guess).length);
  hashtagCalls = Math.max(reserved, Math.min(hashtagCalls, Math.max(0, allowance - fastReads)));
  const room = Math.max(0, allowance - Math.min(allowance, hashtagCalls));
  const reads = [];
  let guesses = 0, waitingGuess = 0, waitingBudget = 0, shopReads = 0, heavy = 0;
  const tiers = [0, 0, 0, 0, 0];
  for (const a of order) {
    if (a.guess) { if (guesses >= guessCap) { waitingGuess++; continue; } guesses++; }
    if (reads.length >= room) { waitingBudget++; continue; }
    reads.push(a);
    tiers[wlib.readTier(a, idx)]++;
    if (wlib.isShopCandidate(a)) shopReads++;
    if (wlib.graphHeavy(a, now)) heavy++;
  }
  const eligible = accounts.filter(ig);
  const never = eligible.filter((a) => !a.graph_checked_at);
  // Coverage is figured for a full slot: the pacer gives every hourly run the whole allowance (calls from a run 55+ minutes back do not count).
  const slotRoom = Math.max(1, runAllowance(0) - Math.min(runAllowance(0), share));
  const neverGuess = never.filter((a) => a.guess).length, neverReal = never.length - neverGuess;
  const runsNeeded = runsFor(neverReal, neverGuess, slotRoom, guessCap);
  const runsNow = runsFor(neverReal, neverGuess, Math.max(1, room), guessCap); // at the allowance this run actually has
  // Steady state: reads a day the cadences ask for (24 h = 1, 72 h = 1/3, 168 h = 1/7) against what the cap allows.
  const perDay = (list) => list.reduce((s, a) => s + 24 / (a.cadence_hours || wlib.cadenceFor(a, now)), 0);
  const demand = perDay(eligible);
  const fastAll = eligible.filter(wlib.fastLane);
  const fastIn = reads.filter(wlib.fastLane);
  const kinds = (list) => ({ triangle: list.filter((a) => a.priority === "triangle").length, metro: list.filter((a) => a.priority === "metro").length });
  const cad = (list) => list.reduce((m, a) => { const c = a.cadence_hours || wlib.cadenceFor(a, now); m[c] = (m[c] || 0) + 1; return m; }, {});
  return {
    now, allowance, full, used, expiring, skip, tags, hashtagCalls, reserved, accountCalls: reads.length, room, reads, tiers, idx, usage, byUsage, heavy,
    due: due.length, eligible: eligible.length, waiting: { budget: waitingBudget, guessed: waitingGuess },
    slotRoom, unreadable: accounts.filter((a) => a.status === wlib.UNREADABLE).length,
    // shop candidates (rung 3): never a backlog, read behind the tier's other accounts; their share of this run's reads and of the daily demand
    shops: { reads: shopReads, never: never.filter(wlib.isShopCandidate).length, total: eligible.filter(wlib.isShopCandidate).length, readsPerDay: Math.round(eligible.filter(wlib.isShopCandidate).reduce((s, a) => s + 24 / (a.cadence_hours || wlib.cadenceFor(a, now)), 0)) },
    backlog: { count: backlogCount, cap: backlogCount >= BACKLOG_LIMIT ? HASHTAG_SHARE : null, runsNow, runsFresh: runsNeeded },
    firstRead: { accounts: never.length, real: neverReal, guessed: neverGuess, runs: runsNeeded, days: runsNeeded / RUNS_PER_DAY },
    steady: { readsPerDay: Math.round(demand), capacityPerDay: slotRoom * RUNS_PER_DAY },
    // the fast lane: this run's reads of it (all ahead of the hashtags and every other account), the due ones, and the whole lane's daily reads
    fast: { reads: fastIn.length, readsKinds: kinds(fastIn), due: fastDue.length, waiting: fastDue.length - fastIn.length, accounts: fastAll.length, kinds: kinds(fastAll), cadence: cad(fastAll), readsPerDay: Math.round(perDay(fastAll) * 10) / 10 },
  };
}

export const TIER_NAMES = ["proven", "real, first read", "re-read", "hashtag, first read", "guessed"]; // wlib.readTier 0..4; proven = an event on the map, a hit or status watching; shop candidates sit last inside their tier

export const hoursToCover = (n, perHour = HOURLY_LIMIT - 20) => n / perHour;

export function formatPlan(p, { limit = 40 } = {}) {
  const L = [];
  L.push(`dry plan (no network, nothing written)`);
  L.push(`Graph budget this run: ${p.allowance} calls (cap ${HOURLY_LIMIT} a ${WINDOW_MS / 60000}-minute window less ${SPARE} spare; ${p.used} used in the last ${(WINDOW_MS - GUARD_MS) / 60000} minutes${p.expiring ? `, ${p.expiring} more leave the window within ${GUARD_MS / 60000} minutes and the run waits for them` : ""}${p.skip ? `; Graph skipped: ${p.skip}` : ""})`);
  L.push(`hashtags: ${p.tags.length} tags in this slot's week list (${HASHTAG_LIMIT} unique per 7 days), up to ${p.hashtagCalls} calls: ${p.tags.slice(0, 12).join(", ")}${p.tags.length > 12 ? ", ..." : ""}`);
  if (p.usage?.pct != null) L.push(`app usage: last reading ${USAGE_KEYS.every((k) => p.usage[k] == null) ? `${p.usage.read ?? p.usage.pct}%` : USAGE_KEYS.map((k) => `${k} ${+p.usage[k] || 0}%`).join(", ")}, highest ${p.usage.top}${p.usage.read != null ? ` (${p.usage.read}%)` : ""}, ${Math.round((new Date(p.now ?? Date.now()) - p.usage.at) / 60000)} minutes before this plan's time${p.usage.read != null && p.usage.read !== p.usage.pct ? `; about ${p.usage.pct}% by then, after our calls that leave Meta's hour` : ""}; at ${p.usage.cost} points a call that leaves ${p.byUsage ?? 0} calls under ${APP_USAGE_STOP}%${p.usage.credit ? ` (${p.usage.credit} of them for our calls that leave during the run)` : ""}; the real run probes first`);
  else L.push("app usage: no reading in the last 62 minutes; the run probes first and sizes itself on that");
  if (p.usage?.halve && !p.skip) L.push(`halved: Meta stopped a run at ${new Date(p.usage.halve.since).toISOString().slice(11, 16)}Z, so this run plans ${p.allowance} of ${p.full} calls (${p.usage.halve.clean || 0} of ${CLEAN_RUNS} runs in a row without a stop so far)`);
  L.push(`accounts: ${p.accountCalls} Graph reads (1 call each) of ${p.due} due, ${p.heavy ?? 0} full (25 posts, pictures) and ${p.accountCalls - (p.heavy ?? 0)} light (12 posts, four fields); ${p.waiting.budget} wait for budget, ${p.waiting.guessed} guessed handles wait past the cap`);
  if (p.fast) L.push(`priority fast lane (Triangle and top-${wlib.PRIORITY_RANK_US} metros, watching): ${p.fast.reads} reads first, before the hashtags (${p.fast.readsKinds.triangle} Triangle, ${p.fast.readsKinds.metro} metro) of ${p.fast.due} due${p.fast.waiting ? `, ${p.fast.waiting} wait for budget` : ""}; ${p.fast.accounts} accounts in the lane (${p.fast.kinds.triangle} Triangle, ${p.fast.kinds.metro} metro), cadences ${Object.entries(p.fast.cadence).sort(([a], [b]) => a - b).map(([c, n]) => `${n} at ${c} h`).join(", ") || "none"}, about ${p.fast.readsPerDay} reads a day${p.reserved ? `; ${p.reserved} calls held ahead of it for the due fixed hashtag tags` : ""}`);
  L.push(`total calls this run: ${Math.min(p.allowance, p.hashtagCalls) + p.accountCalls} of ${p.allowance}`);
  L.push(`pacing: ${PACING}`);
  L.push(`backlog: ${p.backlog.count} never-read accounts; ${p.backlog.runsNow} runs at this run's ${p.room} account reads (${p.backlog.runsFresh} on a fresh slot); hashtag reads ${p.backlog.cap ? `capped at ${p.backlog.cap} calls until the backlog is under ${BACKLOG_LIMIT}` : `back to the full budget (backlog under ${BACKLOG_LIMIT})`}; ${p.unreadable} accounts unreadable by Graph (never retried)`);
  L.push(`never read by Graph: ${p.firstRead.accounts} of ${p.eligible} Instagram accounts; ${p.firstRead.runs} runs = ${p.firstRead.days.toFixed(1)} days (${p.firstRead.real} real, ${p.firstRead.guessed} guessed) at ${RUNS_PER_DAY} runs a day, ${p.slotRoom} account reads a fresh run`);
  L.push(`steady state: cadences ask for about ${p.steady.readsPerDay} reads a day, the cap gives ${p.steady.capacityPerDay}`);
  if (p.shops) L.push(`shop candidates: ${p.shops.total} on the list (${p.shops.never} never read, not counted as backlog), ${p.shops.reads} of this run's reads, about ${p.shops.readsPerDay} reads a day at their cadences`);
  L.push(`read order by tier: ${TIER_NAMES.map((n, i) => `${p.tiers?.[i] || 0} ${n}`).join(", ")}`);
  L.push("order:");
  const ago = (t) => (t ? `, Graph read ${((new Date(p.now ?? Date.now()) - Date.parse(t)) / 86400000).toFixed(1)} days ago` : "");
  p.reads.slice(0, limit).forEach((a, i) => L.push(`  ${String(i + 1).padStart(3)}. @${a.handle} (${a.status}${wlib.fastLane(a) ? `, priority ${a.priority}, ${a.cadence_hours} h` : ""}${wlib.graphHeavy(a, p.now) ? ", full read" : ""}${a.guess ? ", guessed" : ""}${wlib.isShopCandidate(a) ? `, shop rank ${a.shop_rank ?? 1}` : ""}, ${TIER_NAMES[wlib.readTier(a, p.idx)]}${wlib.eventsOf(a, p.idx) ? ", events on the map" : ""}${ago(a.graph_checked_at)})`));
  if (p.reads.length > limit) L.push(`  ... and ${p.reads.length - limit} more`);
  return L.join("\n");
}
