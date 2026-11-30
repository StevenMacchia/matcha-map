// Rung 6 of the watcher lane (2026-11-29): pace Graph on Meta's X-App-Usage header, not only on our own count.
// From 19:25Z that day every hourly run was stopped by Meta at 52 to 124 calls of our count; the last stop read 92%, the time number.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import graphAdapter, { createRate, graph, probeUsage, Stop, appUsageAll, usageTop, nextRunStart, stopMs, COOLDOWN_MS, USAGE_START_MAX, USAGE_PLAN_MAX, APP_USAGE_STOP, USAGE_CLEAR, MEDIA_LIGHT, MEDIA_FULL } from "../ingest/adapters/instagram-graph.js";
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
  assert.deepEqual(Object.keys(saved).sort(), ["at", "call_count", "pct", "sent", "top", "total_cputime", "total_time"]);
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
