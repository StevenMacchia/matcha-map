// Rung 6 of the watcher lane (2026-11-29): pace Graph on Meta's X-App-Usage header, not only on our own count.
// From 19:25Z that day every hourly run was stopped by Meta at 52 to 124 calls of our count; the last stop read 92%, the time number.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import graphAdapter, { createRate, graph, probeUsage, Stop, appUsageAll, usageTop, usagePct, USAGE_KEYS, nextRunStart, stopMs, COOLDOWN_MS, USAGE_START_MAX, USAGE_PLAN_MAX, APP_USAGE_STOP, USAGE_CLEAR, MEDIA_LIGHT, MEDIA_FULL } from "../ingest/adapters/instagram-graph.js";
import { createPacer, usageLine, skipLine, DEFAULT_COST, planWatch, formatPlan } from "../ingest/lib/plan.js";
import * as wl from "../ingest/lib/watchlist.js";

const C = { id: "17840000000000000", token: "test-token" };
const headersOf = (u) => ({ get: (k) => (k === "x-app-usage" && u ? JSON.stringify(u) : null) });
const ok = (u, body = { id: C.id }) => ({ ok: true, status: 200, headers: headersOf(u), json: async () => body });
const refused = (code = 4) => ({ ok: false, status: 400, headers: headersOf(null), json: async () => ({ error: { code, message: "Application request limit reached" } }) });

const setup = (name, t0 = "2026-11-29T19:25:00Z") => {
  const file = path.join(os.tmpdir(), `ig-usage-${process.pid}-${name}.json`);
  fs.rmSync(file, { force: true });
  const clock = { t: Date.parse(t0) };
  return { file, clock, rate: createRate({ file, now: () => clock.t }) };
};
// Meta's answers, one per call, from a list: a usage object ({call_count, total_time, total_cputime}), "refuse" (code 4), or null (no header).
const sequence = (list) => { let i = 0; const http = async () => { const x = list[Math.min(i++, list.length - 1)]; return x === "refuse" ? refused() : ok(x); }; http.calls = () => i; return http; };
const u = (call_count, total_time, total_cputime = 0) => ({ call_count, total_time, total_cputime });

// One run: prepare (the probe goes through `http`), then account reads through graph() until the pacer says no.
async function run(s, at, http, { step = 2000 } = {}) {
  s.clock.t = Date.parse(at);
  const pc = createPacer(s.rate, { start: s.clock.t, now: () => s.clock.t, sleep: async (ms) => { s.clock.t += ms; }, probe: () => probeUsage(C, s.rate, http) });
  await pc.prepare();
  let stop = null;
  while (!pc.skip && pc.room()) {
    try { await graph(`https://graph.facebook.com/v21.0/${C.id}?fields=x`, pc, http); } catch (e) { if (e instanceof Stop) { stop = e.message; break; } throw e; }
    s.clock.t += step;
  }
  pc.finish();
  return { pc, stop, line: usageLine(pc, s.rate) };
}

test("all three X-App-Usage numbers are kept in ig-rate.json and the run's log line names the highest", async () => {
  assert.deepEqual(appUsageAll(headersOf(u(31, 62, 58))), u(31, 62, 58));
  assert.equal(usageTop(u(31, 62, 58)), "total_time");
  assert.equal(appUsageAll(headersOf(null)), null);
  const s = setup("three");
  const r = await run(s, "2026-11-29T19:25:00Z", sequence([u(10, 30, 20), ...Array.from({ length: 200 }, (_, i) => u(10 + i * 0.5, 30 + i * 0.5, 20 + i * 0.25))]));
  const saved = JSON.parse(fs.readFileSync(s.file, "utf8")).app_usage;
  assert.deepEqual(Object.keys(saved).sort(), ["at", "call_count", "pct", "sent", "seq", "top", "total_cputime", "total_time"]);
  assert.equal(saved.top, "total_time");
  assert.match(r.line, /^app usage: last reading call_count [\d.]+%, total_time [\d.]+%, total_cputime [\d.]+%, highest total_time at \d\d:\d\dZ; probe read 30%/);
});

test("the planner sizes the run on the highest number: room to 85% at the cost of a call, learned from each run's last reading", async () => {
  const s = setup("size");
  // the probe reads 40% (total_time); every call then adds half a point
  const seq = [u(5, 40, 30), ...Array.from({ length: 300 }, (_, i) => u(5 + (i + 1) * 0.5, 40 + (i + 1) * 0.5, 30))];
  const a = await run(s, "2026-11-29T19:25:00Z", sequence(seq));
  assert.equal(a.pc.cost, DEFAULT_COST); // nothing learned yet
  assert.equal(a.pc.byUsage, Math.floor((APP_USAGE_STOP - 40) / DEFAULT_COST)); // 60
  assert.deepEqual([a.pc.allowance, a.pc.spent, a.stop, a.pc.stopped], [60, 60, null, null]); // 40 + 60 x 0.5 = 70, under the 75 stop
  // 70% over our 61 calls in the hour (the probe and the 60): 1.15 points a call, more than the half point each call added, since the
  // 40% the run started from is charged to our calls too; an unknown spender on the token makes the plan smaller, never larger
  assert.equal(s.rate.usageCost(), 1.148);
  assert.match(a.line, /this run 40% to 70% over 60 calls; 70% over our 61 calls in Meta's hour is 1\.15 points a call, planning cost now 1\.15 \(the highest of the last day\)/);
  // two hours on (none of our calls in the window): the next run plans on the learned cost, (85 - 50) / 1.148 = 30 calls
  const b = await run(s, "2026-11-29T21:25:00Z", sequence([u(5, 50, 30), ...Array.from({ length: 300 }, (_, i) => u(5, 50 + (i + 1) * 0.3, 30))]));
  assert.deepEqual([b.pc.cost, b.pc.credit, b.pc.allowance, b.pc.spent], [1.148, 0, 30, 30]);
  assert.equal(s.rate.usageCost(), Math.round((59 / 31) * 1000) / 1000); // the high end: 59% over 31 calls, not the mean with 1.148
});

test("a reading of 75% during the run ends its Graph work; a probe at 70% or more starts none", async () => {
  const s = setup("stop75");
  // one point a call against the default 0.75 estimate: the plan says 60 calls, the readings say stop after 35
  const a = await run(s, "2026-11-29T19:25:00Z", sequence([u(5, 40), ...Array.from({ length: 100 }, (_, i) => u(5, 40 + (i + 1)))]));
  assert.deepEqual([a.pc.allowance, a.pc.spent, a.pc.stopped?.pct], [60, 35, 75]);
  assert.equal(a.pc.room(), false);
  assert.equal(a.pc.take(), false);
  assert.match(a.pc.stopWhy(), /app usage read 75% \(total_time\), at or over 75%/);
  assert.equal(s.rate.cooldownUntil(), 0, "75 is the run's own stop, not Meta's: the next run is free to probe");
  const s2 = setup("gate");
  const http = sequence([u(20, USAGE_START_MAX, 40)]);
  const g = await run(s2, "2026-11-29T19:25:00Z", http);
  assert.deepEqual([g.pc.skip, g.pc.spent, http.calls(), s2.rate.used()], ["usage", 0, 1, 1]); // only the probe
  assert.match(skipLine(g.pc), /app usage read 70% \(total_time\), at or over 70%/);
});

test("a usage stop (85%) holds Graph until the next hourly run, then until a probe reads under 60%", async () => {
  const s = setup("hold");
  // the probe reads 30%, then a jump: the 10th answer reads 86% (another spender on the token)
  const a = await run(s, "2026-11-29T19:25:00Z", sequence([u(5, 30), ...Array.from({ length: 9 }, () => u(5, 35)), u(40, 86, 50), u(40, 86, 50)]));
  assert.equal(a.pc.spent, 10);
  assert.ok(a.stop === null || /app usage/.test(a.stop));
  assert.equal(s.rate.cooldownUntil(), Date.parse("2026-11-29T20:24:00Z")); // a minute before the 20:25 run starts
  assert.equal(s.rate.usageHold(), true);
  assert.equal(s.rate.take(), false, "every caller of the counter is held");
  s.clock.t = Date.parse("2026-11-29T20:30:00Z");
  assert.equal(s.rate.take(), false, "after cooldown_until the hold stays until a probe clears it");
  // 21:25: the probe reads 65%: still held, nothing else is called
  const http1 = sequence([u(20, 65, 40)]);
  const b = await run(s, "2026-11-29T21:25:00Z", http1);
  assert.deepEqual([b.pc.skip, b.pc.spent, http1.calls()], ["hold", 0, 1]);
  assert.match(skipLine(b.pc), /held after an app-usage stop: the probe read 65% \(total_time\), not under 60%/);
  // 22:25: the probe reads 55%: the hold is lifted and the run is sized from that reading
  const c = await run(s, "2026-11-29T22:25:00Z", sequence([u(20, 55, 40), ...Array.from({ length: 100 }, () => u(20, 56, 40))]));
  assert.equal(s.rate.usageHold(), false);
  // the 19:25 jump (30% to 86% in 10 calls) taught a high cost, capped at 3 points a call
  // and the 19:25 stop halves the plan (rung 7): 10 calls of room, 5 planned
  assert.deepEqual([c.pc.skip, c.pc.cost, c.pc.halved?.from, c.pc.allowance], [null, 3, Math.floor((APP_USAGE_STOP - 55) / 3) + c.pc.credit, Math.floor((Math.floor((APP_USAGE_STOP - 55) / 3) + c.pc.credit) / 2)]);
  assert.ok(USAGE_CLEAR === 60 && USAGE_PLAN_MAX === 75);
});

test("Meta's code 4 holds Graph until the next hourly run (at least 15 minutes), and that run probes first", async () => {
  assert.equal(nextRunStart(Date.parse("2026-11-29T19:27:10Z")), Date.parse("2026-11-29T20:25:00Z"));
  assert.equal(nextRunStart(Date.parse("2026-11-29T19:25:00Z")), Date.parse("2026-11-29T20:25:00Z"));
  assert.equal(nextRunStart(Date.parse("2026-11-29T19:10:00Z")), Date.parse("2026-11-29T19:25:00Z"));
  assert.equal(stopMs(Date.parse("2026-11-29T20:20:00Z")), COOLDOWN_MS); // a stop just before a run holds the full 15 minutes
  const s = setup("code4");
  const a = await run(s, "2026-11-29T19:25:00Z", sequence([u(5, 20), u(5, 21), u(5, 22), "refuse"]));
  assert.equal(a.pc.spent, 3);
  assert.match(a.stop, /code 4/);
  assert.equal(s.rate.cooldownUntil(), Date.parse("2026-11-29T20:24:00Z"));
  assert.equal(s.rate.usageHold(), false);
  const mid = await run(s, "2026-11-29T20:00:00Z", sequence([u(5, 20)]));
  assert.equal(mid.pc.skip, "cooldown");
  assert.match(skipLine(mid.pc), /Meta's stop \(code 4\) holds until 2026-11-29T20:24:00/);
  const next = await run(s, "2026-11-29T20:25:00Z", sequence([u(5, 10), ...Array.from({ length: 200 }, () => u(5, 10))]));
  assert.deepEqual([next.pc.skip, next.pc.first.pct], [null, 10]);
  assert.ok(next.pc.spent > 0);
});

test("no X-App-Usage header: the run is paced on our own count, and the log line says so", async () => {
  const s = setup("nohdr");
  const a = await run(s, "2026-11-29T19:25:00Z", sequence([null]));
  assert.deepEqual([a.pc.first, a.pc.allowance, a.pc.spent], [null, 179, 179]); // 180 less the probe
  assert.match(a.line, /no X-App-Usage reading \(Meta usage headers on the probe's answer: none\); the run was paced on our own count/);
});

// A fake Meta: every call adds `weight` points of total_time and half a point of call_count over a rolling window (63 minutes, what its header
// showed on 2026-11-30, see plan.js rung 7), and refuses (code 4) at 100.
function fakeMeta(clock, weightOf = () => 0.74, windowMs = 63 * 60000) {
  const log = [];
  let refusals = 0, peak = 0;
  const reading = () => {
    const live = log.filter((x) => clock.t - x.t < windowMs);
    return u(Math.round(live.length * 0.5 * 10) / 10, Math.round(live.reduce((s, x) => s + x.w, 0) * 10) / 10, Math.round(live.reduce((s, x) => s + x.w * 0.6, 0) * 10) / 10);
  };
  const http = async (url) => {
    const now = reading();
    if (now.total_time >= 100) { refusals++; return refused(); }
    log.push({ t: clock.t, w: /fields=id&/.test(url) ? 0.05 : weightOf(url) });
    const after = reading();
    peak = Math.max(peak, after.total_time);
    return ok(after);
  };
  return { http, stats: () => ({ refusals, peak, calls: log.length }) };
}

test("on a fake Meta that charges 0.74 points of total_time a call (the 11-29 evening), six hourly runs are never refused and never pass 85%", async () => {
  const s = setup("replay", "2026-11-29T19:25:00Z");
  const meta = fakeMeta(s.clock);
  // something else spends on the token as well: 40 heavy calls at 18:50, which our counter never sees
  s.clock.t = Date.parse("2026-11-29T18:50:00Z");
  for (let i = 0; i < 40; i++) { await meta.http("https://graph.facebook.com/other"); s.clock.t += 1000; }
  const spent = [];
  for (const at of ["19:25", "20:25", "21:25", "22:25", "23:25", "00:25"]) {
    const day = at < "12" ? "2026-11-30" : "2026-11-29";
    const r = await run(s, `${day}T${at}:00Z`, meta.http);
    spent.push(r.pc.skip || r.pc.spent);
  }
  const st = meta.stats();
  assert.equal(st.refusals, 0);
  assert.ok(st.peak < APP_USAGE_STOP, `peak ${st.peak}`);
  assert.ok(spent.every((x) => typeof x === "number" && x >= 40), JSON.stringify(spent));
});

test("light reads: 12 posts and four fields for candidates, hosts, shops and quiet-ish watching accounts; 25 and the pictures for the hot ones", async () => {
  const now = new Date("2026-11-29T19:00:00Z");
  const hot = { status: "watching", last_post_with_popup: "2026-11-20T00:00:00Z" };
  const evt = { status: "watching", next_event: "2026-12-05" };
  assert.equal(wl.graphHeavy(hot, now), true);
  assert.equal(wl.graphHeavy(evt, now), true);
  for (const a of [{ status: "candidate" }, { status: "watching" }, { status: "watching", last_post_with_popup: "2026-09-01T00:00:00Z" }, { ...evt, role: "host" }, { status: "candidate", found_via: "shop" }, { status: "watching", next_event: "2026-11-01" }]) assert.equal(wl.graphHeavy(a, now), false, JSON.stringify(a));
  const urls = [];
  const http = async (url) => { urls.push(decodeURIComponent(url)); return ok(u(1, 1), { business_discovery: { media: { data: [{ caption: "matcha", permalink: "https://www.instagram.com/p/A/", timestamp: "2026-11-29T00:00:00+0000" }] } } }); };
  const s = setup("light");
  const env = { INSTAGRAM_TOKEN: "t", INSTAGRAM_BUSINESS_ID: "1" };
  await graphAdapter.fetch({ instagram: "brand", graph_light: true }, { env, rate: s.rate, http });
  await graphAdapter.fetch({ instagram: "brand" }, { env, rate: s.rate, http });
  assert.ok(urls[0].includes(MEDIA_LIGHT) && !urls[0].includes("media_url") && !urls[0].includes("thumbnail_url"));
  assert.ok(urls[1].includes(MEDIA_FULL));
  assert.match(MEDIA_LIGHT, /^media\.limit\(12\)\{caption,permalink,timestamp,media_type\}$/);
  const c = { status: "candidate", platform: "instagram" };
  assert.ok(wl.dropIfNoMatcha(c, [{ text: "lunch" }], (t) => /matcha/.test(t), now, 12));
  assert.equal(c.notes, "no matcha in last 12 posts");
});

test("dry plan: the last reading caps the allowance, and 70% or more plans no Graph work", () => {
  const now = new Date("2026-11-29T23:50:00Z");
  const accounts = Array.from({ length: 300 }, (_, i) => ({ ...wl.newAccount({ handle: `brand${i}`, status: i < 50 ? "watching" : "candidate" }), last_post_with_popup: i < 20 ? "2026-11-25T00:00:00Z" : null }));
  const p = planWatch({ accounts, now, usage: { ...u(20, 40, 30), pct: 40, top: "total_time", at: now.getTime() - 10 * 60000, cost: 0.75 } });
  assert.deepEqual([p.byUsage, p.allowance, p.accountCalls], [60, 60, 60]);
  assert.equal(p.heavy, 20);
  const text = formatPlan(p);
  assert.match(text, /app usage: last reading call_count 20%, total_time 40%, total_cputime 30%, highest total_time, 10 minutes before this plan's time; at 0.75 points a call that leaves 60 calls under 85%; the real run probes first/);
  assert.match(text, /60 Graph reads \(1 call each\) of \d+ due, 20 full \(25 posts, pictures\) and 40 light/);
  const busy = planWatch({ accounts, now, usage: { ...u(20, 72, 30), pct: 72, top: "total_time", at: now.getTime(), cost: 0.75 } });
  assert.deepEqual([busy.skip, busy.allowance, busy.accountCalls], ["usage", 0, 0]);
});

// ---- rung 7 (2026-11-30): the 00:25Z and 01:25Z runs as fixtures ----------------------------------------------------------------------
// From .cache/ig-rate.json and .cache/watch.log: the 00:25Z run took its probe at 00:25:02 and 147 calls from 00:27:05 to 00:31:04, and stopped on
// call_count 57, total_time 85 at 00:31:04; the 01:25Z run took its probe at 01:25:02 and 40 calls from 01:30:03 to 01:30:30, and stopped on
// call_count 63, total_time 85 at 01:30:31. Neither probe's answer carried X-App-Usage. (The calls are spread evenly over each run's minutes here.)
const T = (hms) => Date.parse(`2026-11-30T${hms}Z`);
const spread = (n, from, to) => Array.from({ length: n }, (_, i) => Math.round(from + ((to - from) * i) / Math.max(1, n - 1)));
const RUN_0025 = [T("00:25:02"), ...spread(147, T("00:27:05"), T("00:31:04"))];
const RUN_0125 = [T("01:25:02"), ...spread(40, T("01:30:03"), T("01:30:30"))];
const READ_0031 = { ...u(57, 85, 0), at: T("00:31:04") };
const READ_0130 = { ...u(63, 85, 0), at: T("01:30:31") };
// A fake Meta fitted to both readings: its header holds a call 63 minutes (plan.js rung 7), call_count is 0.375 points a call (57% over about
// 150), total_time 0.578 a call for the 00:25Z run's full reads (85 over 147) and 0.231 for the 01:25Z run's light reads (131 of the evenly
// spread 00:25Z calls are still in at 01:30:31, 127 in the real record: 131 x 0.578 + 40 x 0.231 is the 85). The probe's answer carries no
// header unless probeHeader; with every = k only every k-th answer carries one. peak: the highest total_time an answer of Graph work saw.
function meta1130(clock, { probeHeader = false, weight = (t) => (t < T("01:00:00") ? 0.578 : 0.231), every = 1 } = {}) {
  const W = 63 * 60000, log = [];
  let peak = 0, refusals = 0, n = 0;
  const reading = () => {
    const live = log.filter((x) => clock.t - x.t < W);
    return u(Math.round(live.length * 0.375 * 10) / 10, Math.round(live.reduce((s, x) => s + x.w, 0) * 10) / 10, 0);
  };
  const add = (t, w) => log.push({ t, w });
  const http = async (url) => {
    if (reading().total_time >= 100) { refusals++; return refused(); }
    const probe = /fields=id&/.test(url);
    add(clock.t, probe ? 0.05 : weight(clock.t));
    const r = reading();
    if (!probe) peak = Math.max(peak, r.total_time);
    n++;
    return ok(probe && !probeHeader ? null : !probe && n % every ? null : r);
  };
  return { http, add, reading, stats: () => ({ peak, refusals }) };
}
// The scheduled checkout's state after a run: our calls, the last reading, and the stop it wrote (rung 6 wrote no halve).
const seed = (s, calls, last, stop = null) => fs.writeFileSync(s.file, JSON.stringify({ calls, app_usage: { ...last, pct: usagePct(last), top: usageTop(last) }, ...(stop ? { cooldown_until: stop.until, cooldown_why: "app usage 85% (total_time)", cooldown_kind: stop.kind } : {}) }));
const history = (m) => RUN_0025.forEach((t, i) => m.add(t, i ? 0.578 : 0.05));

test("fixture: the fake Meta gives back both readings of 2026-11-30 from the two runs' calls", () => {
  const clock = { t: 0 };
  const m = meta1130(clock);
  history(m);
  clock.t = READ_0031.at;
  const near = (r, want) => USAGE_KEYS.every((k) => Math.abs(r[k] - want[k]) <= 2) && Math.abs(r.total_time - want.total_time) <= 0.5;
  assert.ok(near(m.reading(), READ_0031), JSON.stringify(m.reading()));
  RUN_0125.forEach((t, i) => m.add(t, i ? 0.231 : 0.05));
  clock.t = READ_0130.at;
  assert.ok(near(m.reading(), READ_0130), JSON.stringify(m.reading()));
  // Meta's header still held most of the 00:25Z run at 01:30:31; rung 6's 61 minutes counted 57 of the 131
  assert.equal(RUN_0025.filter((t) => READ_0130.at - t < 63 * 60000).length, 131);
  assert.equal(RUN_0025.filter((t) => READ_0130.at - t < 61 * 60000).length, 57);
});

test("fixture 01:25Z: with no probe reading the run plans on the 00:31Z reading as it stands, and the usage stop holds (rung 6 ran 40 calls to 85%)", async () => {
  const s = setup("f0125");
  seed(s, RUN_0025, READ_0031, { until: T("01:24:00"), kind: "usage" });
  const m = meta1130(s.clock);
  history(m);
  const r = await run(s, "2026-11-30T01:25:02Z", m.http);
  // nothing of the 00:25Z run has left Meta's hour at 01:25: 85% stands, not under 60, so only the probe is called
  assert.deepEqual([r.pc.skip, r.pc.first.stored, r.pc.first.pct, r.pc.spent, s.rate.used()], ["hold", true, 85, 0, 149]);
  assert.match(skipLine(r.pc), /held after an app-usage stop: the probe had no reading and the last one \(85% at 00:31Z\) stands at about 85% \(total_time\), not under 60%/);
  assert.deepEqual(s.rate.lastProbe().headers, []);
});

test("fixture 01:25Z after a code stop: the run waits for the 00:25Z calls to leave, plans half, and Meta's reading stays under 75%", async () => {
  const s = setup("f0125code");
  seed(s, RUN_0025, READ_0031, { until: T("01:24:00"), kind: "code" });
  const m = meta1130(s.clock, { weight: () => 0.578 }); // full reads all the way, heavier than the real 01:25Z run
  history(m);
  const r = await run(s, "2026-11-30T01:25:02Z", m.http, { step: 700 });
  assert.equal(r.pc.skip, null);
  assert.ok(r.pc.usageWait > 5 * 60000 && r.pc.usageWait < 8 * 60000, `waited ${r.pc.usageWait}`); // until about 00:28 + 64 minutes
  assert.ok(r.pc.first.stored && r.pc.first.pct < USAGE_START_MAX - 4, JSON.stringify(r.pc.first));
  assert.equal(r.pc.allowance, Math.floor(r.pc.halved.from / 2)); // the rung-6 stop counts: half the plan
  assert.ok(r.pc.spent >= 20, `spent ${r.pc.spent}`);
  const st = m.stats();
  assert.deepEqual([st.refusals, r.stop], [0, null]);
  assert.ok(st.peak < USAGE_PLAN_MAX, `peak ${st.peak}`);
  assert.match(r.line, /probe had no reading \(Meta usage headers on its answer: none\), so the run planned on the last reading, 85% at 00:31Z, about [\d.]+% by then/);
  assert.match(r.line, /plan halved after the stop at 00:31Z .*1 of 2 runs without a stop/);
});

test("fixture 01:31:30Z: no probe reading and none stored, the first answer's reading counts and the projection ends the run before 75%", async () => {
  const s = setup("f0130");
  fs.writeFileSync(s.file, JSON.stringify({ calls: RUN_0025 }));
  const m = meta1130(s.clock, { weight: () => 0.578 });
  history(m);
  // rung 6 with no first reading let every answer's reading go unread up to 85%; here the 00:25Z calls are leaving as the run spends
  const r = await run(s, "2026-11-30T01:31:30Z", m.http, { step: 675 });
  assert.equal(r.pc.first, null);
  assert.ok(r.pc.stopped?.projected, JSON.stringify(r.pc.stopped));
  assert.ok(m.stats().peak < USAGE_PLAN_MAX, `peak ${m.stats().peak}`);
  assert.equal(s.rate.cooldownUntil(), 0, "the projection is the run's own end, not a stop");
  assert.ok(r.pc.spent > 20, `spent ${r.pc.spent}`);
  assert.match(r.pc.stopWhy(), /projected [\d.]+% \(total_time\): the last reading, [\d.]+%, as it stands now, plus 1 calls at 0.75 points would reach 75%/);
});

test("the projection counts the calls answered with no reading since the last one", async () => {
  const s = setup("proj");
  // the probe reads 60%; no answer after it carries a header: 60 + 0.75 x (n + 1) reaches 75 at n = 19, so 19 calls are made
  const r = await run(s, "2026-11-29T19:25:00Z", sequence([u(5, 60), ...Array.from({ length: 100 }, () => null)]));
  assert.deepEqual([r.pc.spent, r.pc.stopped?.projected, r.pc.stopped?.after], [19, true, 19]);
  // readings on every fifth answer only, Meta at 0.7 a call: never past 75
  const s2 = setup("proj5");
  const m = meta1130(s2.clock, { probeHeader: true, weight: () => 0.7, every: 5 });
  const r2 = await run(s2, "2026-11-29T19:25:00Z", m.http, { step: 500 });
  assert.ok(r2.pc.spent > 50 && m.stats().peak < USAGE_PLAN_MAX, `${r2.pc.spent} calls, peak ${m.stats().peak}`);
});

test("cost: the highest per-call measure of the last day, not the mean; the two runs of 2026-11-30 give 0.574 and 0.506", () => {
  const s = setup("cost", "2026-11-30T00:31:04Z");
  assert.equal(s.rate.usageCost(), null);
  s.rate.addUsageCost(85 / 148, 147); // 00:25Z: 85% over our 148 calls in Meta's hour
  s.clock.t = T("01:30:31");
  s.rate.addUsageCost(85 / 168, 40); // 01:25Z: 85% over our 168 calls younger than 63 minutes
  assert.equal(s.rate.usageCost(), 0.574);
  assert.deepEqual(s.rate.costSamples().map((x) => x.per_call), [0.574, 0.506]);
  s.clock.t = T("00:31:05") + 24 * 3600000;
  assert.equal(s.rate.usageCost(), 0.506, "the 00:25Z measure is a day old");
});

test("halving: a stop halves the next runs' plans until two runs in a row end without one; a stop between starts the count again", async () => {
  const s = setup("halve");
  const quiet = () => sequence([u(5, 10), ...Array.from({ length: 300 }, () => u(5, 10))]);
  await run(s, "2026-11-29T19:25:00Z", sequence([u(5, 10), u(5, 11), "refuse"]));
  assert.equal(s.rate.halve().clean, 0);
  const a = await run(s, "2026-11-29T20:25:00Z", quiet());
  // (85 - 10) / 0.75 = 100, plus the credit for the 19:25 calls leaving Meta's hour during the run
  assert.deepEqual([a.pc.halved.from, a.pc.allowance, s.rate.halve().clean], [100 + a.pc.credit, Math.floor((100 + a.pc.credit) / 2), 1]);
  const b = await run(s, "2026-11-29T21:25:00Z", sequence([u(5, 10), u(5, 10), "refuse"]));
  assert.deepEqual([b.pc.allowance, s.rate.halve().clean], [Math.floor(b.pc.halved.from / 2), 0], "a stop in between starts the count again");
  await run(s, "2026-11-29T22:25:00Z", quiet());
  const c = await run(s, "2026-11-29T23:25:00Z", quiet());
  assert.equal(s.rate.halve(), null);
  assert.match(c.line, /lifted: 2 runs in a row without a stop/);
  const d = await run(s, "2026-11-30T00:25:00Z", quiet());
  assert.equal(d.pc.halved, null);
  assert.ok(d.pc.allowance >= 100, `allowance ${d.pc.allowance}`); // whole again: (85 - 10) / 0.75 and the credit, as far as the count's 180 allows
});

test("dry plan: a halving after a stop shows, and the plan is half", () => {
  const now = new Date("2026-11-30T02:25:30Z");
  const accounts = Array.from({ length: 200 }, (_, i) => wl.newAccount({ handle: `brand${i}`, status: "candidate" }));
  const p = planWatch({ accounts, now, usage: { ...READ_0130, pct: 18.4, read: 85, top: "total_time", cost: 0.75, credit: 24, halve: { since: READ_0130.at, clean: 0 } } });
  assert.deepEqual([p.full, p.allowance], [112, 56]);
  assert.match(formatPlan(p), /halved: Meta stopped a run at 01:30Z, so this run plans 56 of 112 calls \(0 of 2 runs in a row without a stop so far\)/);
});
