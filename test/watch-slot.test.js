// Hashtag slot protection (2026-12-05). On 2026-12-04 the eight Triangle tags went unread from 17:25Z. Two causes: at 23:25Z the harvest
// logged "0 read, 13 not due yet" (the reads were stamped 17:25:02.624Z, a moment after the next run's start: SLOT_SLACK_MS fixes that edge),
// and a run whose fast lane is long can spend every call before the harvest ("graph: 80 of 80", 88 due, no hashtag line). The due fixed
// tags' first reads are now held ahead of the fast lane, and inside the harvest a tag's extra pages and top_media wait until every later due
// fixed tag has had its first read. The 117-account, 52-call case below is the one asked for.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { planWatch, slotHold, HASHTAG_SHARE } from "../ingest/lib/plan.js";
import { harvest, slotReserve, slotCost, planTags, loadConfig, everyWeek, tagDue, TRIANGLE, RUN_CALLS } from "../ingest/lib/hashtags.js";
import { createRate } from "../ingest/adapters/instagram-graph.js";

const NOW = new Date("2026-12-04T23:25:00Z");
const LAST = "2026-12-04T17:25:02.624Z"; // the slot before: every fixed tag read then, due again at 23:25
const GENERAL = ["matchapopup", "matchaevent", "matchabar", "matchafest", "matchamarket"];
const FIXED = [...GENERAL, ...TRIANGLE]; // 5 + 8 = 13 tags, every id cached
const tmp = (n) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "slot-")), n);
const env = { INSTAGRAM_TOKEN: "T", INSTAGRAM_BUSINESS_ID: "99" };
const cfgFor = () => ({ general: GENERAL, triangle: TRIANGLE, cities: [], missing: [], ids: Object.fromEntries(FIXED.map((t) => [t, "H" + t])), stats: Object.fromEntries(FIXED.map((t) => [t, { runs: 20, posts: 200, kept: 1, accounts: 0, last_run: LAST, last_top: "2026-12-04T04:25:03.034Z" }])) });

test("slot edge: tags stamped 17:25:02.624Z are due at the 23:25:00Z run (they logged 'not due yet' tonight), not at 23:10Z", () => {
  const cfg = cfgFor();
  assert.ok(FIXED.every((t) => tagDue(cfg, t, NOW)));
  assert.ok(FIXED.every((t) => !tagDue(cfg, t, new Date("2026-12-04T23:10:00Z"))));
  assert.ok(FIXED.every((t) => !tagDue(cfg, t, new Date("2026-12-04T22:25:00Z"))), "the run an hour earlier still skips them");
});

// 117 due watching accounts in the fast lane (read before, a day ago), like the 23:25Z run.
const fastLane = Array.from({ length: 117 }, (_, i) => ({ handle: `fast${i}`, platform: "instagram", status: "watching", priority: i < 26 ? "triangle" : "metro", cadence_hours: 24, hits: 1, last_checked: "2026-12-03T20:00:00Z", graph_checked_at: "2026-12-03T20:00:00Z" }));

test("slot protection: a due slot's 13 fixed tags are reserved ahead of 117 due fast-lane accounts in a 52-call run", () => {
  const cfg = cfgFor();
  const slot = slotReserve(cfg, everyWeek(cfg), NOW);
  assert.equal(slot.fixed.length, 13);
  assert.equal(slot.calls, 13, "ids cached: one recent_media page each");
  assert.equal(slotHold(52, slot.calls, HASHTAG_SHARE), 13);
  assert.equal(slotHold(0, slot.calls, HASHTAG_SHARE), 0, "Meta's hold or cooldown: no allowance, nothing held");
  const p = planWatch({ accounts: fastLane, now: NOW, used: 128, tags: everyWeek(cfg), hashtagCalls: RUN_CALLS, reserve: slot.calls });
  assert.equal(p.allowance, 52);
  assert.equal(p.reserved, 13);
  assert.ok(p.hashtagCalls >= 13, `hashtags get ${p.hashtagCalls}`);
  assert.equal(p.fast.due, 117);
  assert.ok(p.fast.reads <= 39, `the fast lane reads ${p.fast.reads}`);
  assert.equal(p.hashtagCalls + p.accountCalls, 52);
  // Without the reservation (before 2026-12-05) the fast lane took all 52 and the hashtags none.
  assert.equal(planWatch({ accounts: fastLane, now: NOW, used: 128, tags: everyWeek(cfg), hashtagCalls: RUN_CALLS }).hashtagCalls, 0);
  // A tag search not cached costs one more call.
  assert.equal(slotCost({ ids: {} }, "newtag"), 2);
});

// Every edge answers a full page with a next cursor, so a tag would take 3 recent_media pages and top_media if nothing stopped it.
async function runHarvest({ protect }) {
  const file = tmp("hashtags.json");
  const cfg = cfgFor();
  cfg.stats.raleighmatcha.last_top = "2026-12-03T11:25:02.485Z"; // top_media due for one Triangle tag
  fs.writeFileSync(file, JSON.stringify(cfg));
  const rate = createRate({ file: tmp("rate.json"), now: () => NOW.getTime() });
  for (const t of FIXED) rate.hashtagUsed(t); // all 13 already hold a slot of the 30
  const allowance = 52, reserve = 13, fastSpent = allowance - reserve; // the fast lane stopped at its ceiling
  const hashEnd = Math.min(allowance, fastSpent + HASHTAG_SHARE);
  let calls = 0;
  const http = async (u) => {
    calls++;
    const data = Array.from({ length: 50 }, (_, i) => ({ caption: "a quiet cup", permalink: `https://www.instagram.com/p/C${calls}x${i}/`, timestamp: "2026-12-04T20:00:00+0000", media_type: "IMAGE" }));
    return { ok: true, status: 200, headers: new Headers(), json: async () => ({ data, paging: { next: `https://graph.facebook.com/next?${calls}` } }) };
  };
  const spent = () => fastSpent + calls;
  const r = await harvest({ now: NOW, env, http, rate, file, room: () => spent() < hashEnd, ...(protect ? { left: () => hashEnd - spent() } : {}), wl: { accounts: [] }, sources: [], postOcr: null, record: null });
  return { r, calls, saved: JSON.parse(fs.readFileSync(file, "utf8")) };
}

test("slot protection: with 13 calls left after the fast lane, the harvest reads every due fixed tag once (Triangle and general)", async () => {
  const { r, calls, saved } = await runHarvest({ protect: true });
  assert.ok(r.stats.due >= 13, `${r.stats.due} due (the rotation fills the rest of the 30)`);
  assert.equal(r.stats.fixedDue, 13);
  assert.equal(r.stats.fixedRead, 13);
  assert.equal(r.stats.tags, 13);
  assert.ok(calls <= 13, `${calls} calls`);
  for (const t of FIXED) assert.equal(saved.stats[t].last_run, NOW.toISOString(), `#${t} read`);
  // Before: the first tags took their extra pages and the Triangle tags at the end of the list went unread.
  const before = await runHarvest({ protect: false });
  assert.ok(before.r.stats.tags < 13, `${before.r.stats.tags} tags without protection`);
  assert.ok(TRIANGLE.some((t) => before.saved.stats[t].last_run === LAST));
});

test("slot protection: extras come back once every fixed tag has its first read", async () => {
  const file = tmp("hashtags.json");
  fs.writeFileSync(file, JSON.stringify(cfgFor()));
  const rate = createRate({ file: tmp("rate.json"), now: () => NOW.getTime() });
  for (const t of FIXED) rate.hashtagUsed(t);
  let calls = 0;
  const http = async () => { calls++; return { ok: true, status: 200, headers: new Headers(), json: async () => ({ data: Array.from({ length: 50 }, (_, i) => ({ caption: "x", permalink: `https://www.instagram.com/p/D${calls}y${i}/` })), paging: { next: "n" } }) }; };
  const cap = 20; // 13 first reads, then 7 extra pages
  const r = await harvest({ now: NOW, env, http, rate, file, room: () => calls < cap, left: () => cap - calls, wl: { accounts: [] }, sources: [], postOcr: null, record: null });
  assert.equal(r.stats.fixedRead, 13);
  assert.equal(calls, 20);
});

test("slot protection on the real config: the hashtag file's fixed tags at 23:25Z on 2026-12-04", () => {
  const cfg = loadConfig(new URL("../data/hashtags.json", import.meta.url));
  const stub = { hashtagsCounted: () => [...everyWeek(cfg)], hashtagFree: () => 30 - everyWeek(cfg).length };
  const slot = slotReserve(cfg, planTags(cfg, stub, NOW), NOW);
  assert.ok(slot.fixed.length <= everyWeek(cfg).length);
  assert.ok(slot.calls >= slot.fixed.length && slot.calls <= 2 * slot.fixed.length);
  assert.ok(slot.calls <= HASHTAG_SHARE, "the reservation fits the harvest's share");
});
