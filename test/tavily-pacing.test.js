// Tavily pacing (2026-12-05): the month's 900 credits were spent by Dec 5 and every recheck after that logged its own "monthly cap reached,
// skipped". The month is now spread as a daily allowance (left / days left), a run's rechecks take at most that and never more than per_run,
// the Triangle first, then the top-25 metros' fast lane, then the rest; a spent month is one summary line a run.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as ss from "../ingest/lib/sites/social-search.js";

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tv-")), "tavily-budget.json");
const budgetAt = (o, now) => { const f = tmp(); fs.writeFileSync(f, JSON.stringify({ per_run: 120, per_month: 900, month: "2026-12", ...o })); return { f, b: ss.loadBudget(f, now) }; };
const ig = (handle, o = {}) => ({ handle, platform: "instagram", status: "watching", hits: 0, last_checked: "2026-12-01T00:00:00Z", ...o });
// 20 other, 20 metro fast lane, 20 Triangle by priority, 5 TikTok rows with a Triangle city: listed with the Triangle last, so order must come from the lanes.
const accounts = [
  ...Array.from({ length: 20 }, (_, i) => ig(`other${i}`, { hits: 3, last_checked: "2026-11-20T00:00:00Z" })),
  ...Array.from({ length: 20 }, (_, i) => ig(`metro${i}`, { priority: "metro" })),
  ...Array.from({ length: 20 }, (_, i) => ig(`tri${i}`, { priority: "triangle" })),
  ...Array.from({ length: 5 }, (_, i) => ({ handle: `tt${i}`, platform: "tiktok", status: "candidate", hits: 0, city: "Durham", state: "NC" })),
];
const tavily = () => { const calls = []; return { calls, http: async (u, opts) => { calls.push(JSON.parse(opts.body).query); return { ok: true, json: async () => ({ results: [] }) }; } }; };

test("tavily pacing: with the month spent (used_month 900) nothing is spent and one summary line says how many were skipped and when it resets", async () => {
  const now = new Date("2026-12-05T00:25:00Z");
  const { b } = budgetAt({ used_month: 900 }, now);
  assert.equal(b.per_day, 0);
  assert.equal(ss.recheckCap(b), 0);
  const plan = ss.planRechecks(accounts, b, { now });
  assert.equal(plan.queue.length, 0);
  assert.equal(plan.skipped, 65);
  assert.equal(plan.line, "Tavily rechecks: monthly allowance spent (900 of 900); 65 rechecks skipped this run, the budget resets 2027-01-01 00:00Z");
  assert.ok(!plan.line.includes("\n"), "one line");
  const { calls, http } = tavily();
  for (const a of plan.queue) await ss.recheckInstagram(a, { now, env: { TAVILY_API_KEY: "k" }, http, budget: b });
  assert.equal(calls.length, 0);
  assert.equal(ss.canSpend(b), "monthly cap");
});

test("tavily pacing: 300 left with 10 days to go is 30 today; a run spends at most 30, the Triangle first, then the metro fast lane", async () => {
  const now = new Date("2026-12-22T05:25:00Z");
  assert.equal(ss.daysLeft(now), 10);
  const { f, b } = budgetAt({ used_month: 600 }, now);
  assert.equal(b.per_day, 30);
  b.per_run = ss.recheckCap(b);
  assert.equal(b.per_run, 30);
  const plan = ss.planRechecks(accounts, b, { now });
  assert.equal(plan.queue.length, 30);
  assert.deepEqual(plan.byLane, [25, 5, 0]);
  assert.ok(plan.queue.slice(0, 25).every((a) => /^(tri|tt)/.test(a.handle)), "Triangle handles first (priority or a Triangle city)");
  assert.ok(plan.queue.slice(25).every((a) => a.handle.startsWith("metro")));
  assert.match(plan.line, /^Tavily rechecks: 30 of 65 due this run \(25 Triangle, 5 top-25 metro fast lane, 0 other\); today's allowance 30 \(300 left this month over 10 days\), 0 spent today, 35 wait$/);
  const { calls, http } = tavily();
  const env = { TAVILY_API_KEY: "k" };
  for (const a of [...plan.queue, ...accounts]) await (a.platform === "tiktok" ? ss.recheckTiktok : ss.recheckInstagram)(a, { now, env, http, budget: b });
  assert.equal(calls.length, 30, "never past today's allowance");
  assert.equal(b.used_run, 30);
  assert.equal(b.used_day, 30);
  ss.saveBudget(b, f, now);
  // The next hourly run the same day: today's allowance is spent, one line, nothing queued.
  const later = new Date("2026-12-22T06:25:00Z");
  const b2 = ss.loadBudget(f, later);
  assert.deepEqual([b2.used_day, b2.per_day, ss.recheckCap(b2)], [30, 30, 0]);
  const p2 = ss.planRechecks(accounts, b2, { now: later });
  assert.equal(p2.queue.length, 0);
  assert.equal(p2.line, "Tavily rechecks: today's allowance spent (30 of 30); 65 rechecks wait for tomorrow (270 credits left this month, 10 days)");
  // The next day: 270 over 9 days, 30 again.
  const b3 = ss.loadBudget(f, new Date("2026-12-23T00:25:00Z"));
  assert.deepEqual([b3.used_day, b3.per_day], [0, 30]);
  assert.equal(JSON.parse(fs.readFileSync(f, "utf8")).per_month, 900, "per_month is never raised");
});

test("tavily pacing: never more than per_run in a run, and a platform cap still holds", () => {
  const now = new Date("2026-12-02T00:25:00Z"); // 900 over 30 days: 30 a day
  const { b } = budgetAt({ used_month: 0, per_run: 12 }, now);
  assert.equal(ss.recheckCap(b), 12);
  const p = ss.planRechecks(accounts, b, { now });
  assert.equal(p.queue.length, 12);
  assert.ok(p.queue.every((a) => a.handle.startsWith("tri")));
  const { b: b2 } = budgetAt({ used_month: 0 }, now);
  const p2 = ss.planRechecks(accounts, b2, { now, caps: { instagram: 60, tiktok: 2 } });
  assert.equal(p2.queue.length, 30);
  assert.equal(p2.queue.filter((a) => a.platform === "tiktok").length, 2);
  assert.deepEqual(p2.byLane, [22, 8, 0]);
});
