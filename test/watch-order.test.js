// Rung 1 of the watcher lane (2026-11-29): read order, the dead-window repair, the event rule and honest pacing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as wl from "../ingest/lib/watchlist.js";
import { planWatch, pace, createPacer, GUARD_MS, SPARE, MIN_RUN_CALLS } from "../ingest/lib/plan.js";
import { createRate, HOURLY_LIMIT, WINDOW_MS, COOLDOWN_MS, graph, Stop } from "../ingest/adapters/instagram-graph.js";

const NOW = new Date("2026-11-29T16:25:00Z");
const H = 3600000, D = 24 * H;
const iso = (ms) => new Date(ms).toISOString();
const acc = (handle, o = {}) => ({ handle, platform: "instagram", source_id: null, status: "candidate", found_via: "hashtag", found_from: null, first_seen: "2026-11-20T00:00:00Z", last_checked: null, last_post_with_popup: null, hits: 0, checks: 0, cadence_hours: 72, notes: "", graph_checked_at: null, ...o });

// ---- (a) order ---------------------------------------------------------------------------------
test("the 11-29 case: proven accounts read before 85 fresh hashtag finds; real never-read brands next; guessed last", () => {
  const amato = acc("amatosweetlover", { status: "watching", hits: 3, cadence_hours: 24, found_via: "seed", source_id: "amato-raleigh", graph_checked_at: "2026-11-24T02:16:21Z", last_checked: "2026-11-24T02:16:21Z" });
  const littlefoot = acc("littlefootmatcha", { found_via: "search", graph_checked_at: "2026-11-23T10:33:15Z", last_checked: "2026-11-23T10:33:15Z", website: "http://littlefootmatcha.com" });
  const mention = acc("realbrand", { found_via: "mention" });
  const reread = acc("readonce", { graph_checked_at: "2026-11-20T00:00:00Z", last_checked: "2026-11-20T00:00:00Z" });
  const fresh = Array.from({ length: 85 }, (_, i) => acc(`tag${i}`));
  const guessed = acc("runtogether", { guess: true });
  const events = [{ source_id: "littlefoot-matcha", handle: null, start: "2026-12-03T16:00:00-05:00", status: "upcoming" }];
  const sources = [{ id: "littlefoot-matcha", website: "https://littlefootmatcha.com", instagram: null }];
  const idx = wl.eventIndex(events, sources);
  const order = wl.graphOrder([...fresh, guessed, reread, mention, littlefoot, amato], idx).map((a) => a.handle);
  assert.deepEqual(order.slice(0, 4), ["littlefootmatcha", "amatosweetlover", "realbrand", "readonce"]); // littlefoot's Graph read is older
  assert.equal(order.at(-1), "runtogether");
  assert.equal(order[4], "tag0");
  // In the plan with room for 3 reads, the hashtag finds wait.
  const p = planWatch({ accounts: [...fresh, guessed, reread, mention, littlefoot, amato], now: NOW, used: 177, idx, all: true });
  assert.deepEqual(p.reads.map((a) => a.handle), ["littlefootmatcha", "amatosweetlover", "realbrand"]);
  assert.deepEqual(p.tiers, [2, 1, 0, 0, 0]);
});

test("readTier: events, hits or watching = 0; never-read real = 1; re-read candidate = 2; hashtag find = 3; guessed = 4", () => {
  const idx = wl.eventIndex([{ source_id: "instagram:evt", handle: "", status: "past", start: "2026-11-01" }], []);
  assert.equal(wl.readTier(acc("evt"), idx), 0);
  assert.equal(wl.readTier(acc("h", { hits: 1, guess: true }), idx), 0);
  assert.equal(wl.readTier(acc("w", { status: "watching" }), idx), 0);
  for (const fv of ["seed", "search", "mention", "manual", "overture"]) assert.equal(wl.readTier(acc("r", { found_via: fv }), idx), 1, fv);
  assert.equal(wl.readTier(acc("rr", { graph_checked_at: "2026-11-20T00:00:00Z" }), idx), 2);
  assert.equal(wl.readTier(acc("t"), idx), 3);
  assert.equal(wl.readTier(acc("g", { guess: true }), idx), 4);
});

// ---- (b) the dead-window repair -----------------------------------------------------------------
test("repairDeadWindow: a check stamped in the window without a Graph read goes back to the Graph read; own-id errors cleared; idempotent", () => {
  const own = "Graph API HTTP 400: Unsupported get request. Object with ID '17841409304705072' does not exist, cannot be loaded";
  const list = [
    acc("amato", { status: "watching", graph_checked_at: "2026-11-24T02:16:21.878Z", last_checked: "2026-11-28T23:25:02.487Z", graph_error: own, graph_error_at: "2026-11-28T23:25:02.487Z" }),
    acc("never", { last_checked: "2026-11-27T10:00:00Z" }), // never Graph read: due now
    acc("before", { graph_checked_at: "2026-11-20T00:00:00Z", last_checked: "2026-11-25T23:59:59Z" }), // before the window
    acc("after", { graph_checked_at: "2026-11-20T00:00:00Z", last_checked: "2026-11-29T16:00:00Z" }), // after the fix: a real check
    acc("real", { graph_checked_at: "2026-11-27T05:00:00Z", last_checked: "2026-11-27T05:00:00Z" }), // a Graph read inside the window
    acc("tt", { platform: "tiktok", last_checked: "2026-11-27T10:00:00Z" }),
    acc("other", { graph_error: "Graph API HTTP 400: Invalid user id", graph_error_at: "2026-11-27T00:00:00Z" }),
  ];
  assert.deepEqual(wl.repairDeadWindow(list), { stamps: 2, errors: 1 });
  const by = Object.fromEntries(list.map((a) => [a.handle, a]));
  assert.equal(by.amato.last_checked, "2026-11-24T02:16:21.878Z");
  assert.equal(by.amato.graph_error, undefined);
  assert.equal(by.amato.graph_error_at, undefined);
  assert.equal(by.never.last_checked, null);
  assert.equal(by.before.last_checked, "2026-11-25T23:59:59Z");
  assert.equal(by.after.last_checked, "2026-11-29T16:00:00Z");
  assert.equal(by.real.last_checked, "2026-11-27T05:00:00Z");
  assert.equal(by.tt.last_checked, "2026-11-27T10:00:00Z");
  assert.equal(by.other.graph_error, "Graph API HTTP 400: Invalid user id");
  assert.ok(wl.isDue(by.amato, NOW, { graphOn: true }), "cadence 72 from 11-24: due now");
  assert.deepEqual(wl.repairDeadWindow(list), { stamps: 0, errors: 0 });
});

// ---- (c) the event rule ---------------------------------------------------------------------------
test("applyEventRule: an event on the map makes a candidate watching, read every 24 h while one is upcoming", () => {
  const events = [
    { source_id: "instagram:upnext", handle: "", start: "2026-12-05T13:00:00-05:00", status: "upcoming" },
    { source_id: "plain-source", handle: "", start: "2026-12-12T11:00:00-05:00", status: "upcoming" },
    { source_id: "plain-source", handle: "", start: "2026-12-03T16:00:00-05:00", status: "upcoming" },
    { source_id: "x", handle: "@byhandle", start: "2026-11-01T10:00:00-05:00", status: "past" },
    { source_id: "hashtag:market", handle: "market", start: "2026-12-06T00:00:00-08:00", status: "upcoming" }, // a caption guess: not proof
    { source_id: "linktree-src", handle: "", start: "2026-12-06T00:00:00-08:00", status: "upcoming" },
  ];
  const sources = [{ id: "plain-source", website: "https://www.site-brand.com/" }, { id: "linktree-src", website: "https://linktr.ee/somebody" }];
  const idx = wl.eventIndex(events, sources);
  const list = [
    acc("upnext"), acc("sitebrand", { website: "http://site-brand.com" }), acc("byhandle", { status: "quiet", cadence_hours: 168 }),
    acc("market"), acc("somebody", { website: "https://linktr.ee/somebody" }), acc("gone", { status: "unreadable", source_id: "plain-source" }),
    acc("stale", { status: "watching", next_event: "2026-11-20", cadence_hours: 24 }),
  ];
  const r = wl.applyEventRule(list, idx, NOW);
  const by = Object.fromEntries(list.map((a) => [a.handle, a]));
  assert.deepEqual(r.promoted.sort(), ["byhandle", "sitebrand", "upnext"]);
  assert.deepEqual([by.upnext.status, by.upnext.cadence_hours, by.upnext.next_event], ["watching", 24, "2026-12-05"]);
  assert.deepEqual([by.sitebrand.status, by.sitebrand.cadence_hours, by.sitebrand.next_event], ["watching", 24, "2026-12-03"]); // the earliest upcoming
  assert.deepEqual([by.byhandle.status, by.byhandle.cadence_hours, by.byhandle.next_event], ["watching", 72, undefined]); // past only
  assert.equal(by.market.status, "candidate");
  assert.equal(by.somebody.status, "candidate"); // a shared link host proves nothing
  assert.equal(by.gone.status, "unreadable");
  assert.deepEqual([by.stale.cadence_hours, by.stale.next_event], [72, undefined]); // the event went by
  assert.equal(r.fast, 2);
  // a 24 h account is due a day after its read; recordCheck keeps the 24 h cadence while the event is upcoming
  wl.recordCheck(by.upnext, { now: NOW });
  assert.equal(by.upnext.cadence_hours, 24);
  assert.ok(wl.isDue(by.upnext, new Date(NOW.getTime() + 24 * H)));
  assert.ok(!wl.isDue(by.upnext, new Date(NOW.getTime() + 23 * H)));
  // the rule is stable: a second pass changes nothing
  assert.deepEqual(wl.applyEventRule(list, idx, NOW), { promoted: [], fast: 0 });
});

test("siteHost: the host without www, null for link-in-bio and social hosts", () => {
  assert.equal(wl.siteHost("http://www.LittlefootMatcha.com/shop"), "littlefootmatcha.com");
  assert.equal(wl.siteHost("littlefootmatcha.com"), "littlefootmatcha.com");
  for (const u of ["https://linktr.ee/x", "https://www.instagram.com/x", "https://brand.square.site", "", null, "not a url"]) assert.equal(wl.siteHost(u), null, String(u));
});


// ---- (d) pacing, rung 5: a 62-minute window, one wait up front, a floor of 40, Meta's cooldown, no daily burst ----------------------
const clockRate = (name, t0 = "2026-11-29T15:25:00Z") => {
  const file = path.join(os.tmpdir(), `ig-pace-${process.pid}-${name}.json`);
  fs.rmSync(file, { force: true });
  const clock = { t: Date.parse(t0) };
  return { clock, rate: createRate({ file, now: () => clock.t }), all: [] };
};
// One watch run at `at`: prepare, then spend one call every `step` ms until the pacer says no or `cap` is reached. Every call is kept in r.all.
async function runAt(r, at, { wait = true, daily = false, cap = Infinity, step = 700 } = {}) {
  r.clock.t = Date.parse(at);
  const p = createPacer(r.rate, { start: r.clock.t, now: () => r.clock.t, sleep: async (ms) => { r.clock.t += ms; }, wait, daily });
  await p.prepare();
  while (p.room() && p.spent < cap) {
    if (!p.take()) break;
    r.all.push(r.clock.t);
    r.clock.t += step;
  }
  return { spent: p.spent, allowance: p.allowance, waited: p.waited, skip: p.skip };
}
// The most calls any WINDOW_MS window ever held.
const maxInWindow = (all, ms = WINDOW_MS) => { const a = all.slice().sort((x, y) => x - y); let m = 0, j = 0; for (let i = 0; i < a.length; i++) { while (a[i] - a[j] >= ms) j++; m = Math.max(m, i - j + 1); } return m; };

test("three runs at :25, :00 (the daily run's watch step) and :25 across two hours never hold more than 180 calls in a 62-minute window", async () => {
  const r = clockRate("three");
  const a = await runAt(r, "2026-11-29T15:25:00Z");
  const d = await runAt(r, "2026-11-29T16:00:00Z", { daily: true });
  const b = await runAt(r, "2026-11-29T16:25:00Z");
  assert.deepEqual([a.spent, d.skip, d.spent], [180, "daily", 0]); // the daily step reads nothing the :25 run does not read 25 minutes later
  assert.equal(b.spent, 180); // the :25 run waited for the 15:25 calls to leave the 62-minute window
  assert.ok(b.waited > 0 && b.waited <= GUARD_MS + 1000, `waited ${b.waited}`);
  assert.ok(maxInWindow(r.all) <= HOURLY_LIMIT - SPARE, `max ${maxInWindow(r.all)}`);
  // the next hours: an hourly run with too little room skips, and then the daily step at :00 finds the hour empty and reads; the window never passes 180
  const later = [];
  for (const at of ["2026-11-29T17:00:00Z", "2026-11-29T17:25:00Z", "2026-11-29T18:00:00Z", "2026-11-29T18:25:00Z", "2026-11-29T19:25:00Z", "2026-11-29T20:25:00Z"]) later.push(await runAt(r, at, { daily: at.endsWith(":00:00Z") }));
  assert.ok(maxInWindow(r.all) <= 180, `max ${maxInWindow(r.all)}`);
  assert.deepEqual(later.map((x) => x.skip || x.spent), ["daily", "busy", 180, "busy", 180, 180]);
});

test("the 18:25Z case: 104 calls at 17:25 and 96 at 18:10; the run waits for the 17:25 calls to leave the window, then spends 84", async () => {
  const r = clockRate("1825");
  await runAt(r, "2026-11-29T17:25:00Z", { cap: 104 });
  r.clock.t = Date.parse("2026-11-29T18:10:00Z"); // 96 calls at 18:10, as the daily run spent them that day (more than this counter would allow now)
  for (let i = 0; i < 96; i++) { r.rate.take(); r.all.push(r.clock.t); r.clock.t += 700; }
  const before = r.all.length;
  const run = await runAt(r, "2026-11-29T18:25:13Z");
  assert.equal(run.allowance, 84);
  assert.ok(run.waited > 0);
  // the first call comes after the last 17:25 call is 62 minutes old, so no 62-minute window that holds one of this run's calls passes 180
  // (17:25 and 18:10 together already held 200 inside one window: that was the state Meta refused, before this run)
  const a = r.all.slice().sort((x, y) => x - y), mine = r.all.slice(before);
  for (const t of mine) assert.ok(a.filter((x) => x <= t && t - x < WINDOW_MS).length <= 180, new Date(t).toISOString());
});

test("under 40 calls of room, the run skips Graph instead of spending a few calls into a refusal", async () => {
  const r = clockRate("floor");
  await runAt(r, "2026-11-29T15:25:00Z", { cap: 150 });
  const next = await runAt(r, "2026-11-29T15:55:00Z");
  assert.deepEqual([next.skip, next.spent, next.allowance], ["busy", 0, 0]);
  const ok = await runAt(r, "2026-11-29T16:00:00Z", { cap: 10 }); // still busy: the 150 are 35 minutes old
  assert.equal(ok.skip, "busy");
  assert.ok(MIN_RUN_CALLS === 40);
});

test("Meta's stop (code 4) holds Graph until the next hourly run, at least 15 minutes; an X-App-Usage reading of 85% does the same (rung 6)", async () => {
  const r = clockRate("cool");
  const http4 = async () => ({ ok: false, status: 400, headers: new Map(), json: async () => ({ error: { code: 4, message: "limit" } }) });
  await assert.rejects(graph("https://graph.facebook.com/x", r.rate, http4), (e) => e instanceof Stop && /code 4/.test(e.message));
  assert.equal(r.rate.cooldownUntil(), Date.parse("2026-11-29T16:24:00Z")); // a minute before the 16:25 run
  assert.ok(r.rate.cooldownUntil() - r.clock.t >= COOLDOWN_MS);
  const during = await runAt(r, new Date(r.clock.t + 10 * 60000).toISOString());
  assert.deepEqual([during.skip, during.spent], ["cooldown", 0]);
  assert.equal(r.rate.take(), false, "every caller of the counter is held, not only the watch");
  const after = await runAt(r, "2026-11-29T16:25:00Z", { cap: 5 });
  assert.deepEqual([after.skip, after.spent], [null, 5]);
  // 91% app usage: the answer is kept, and the next call is refused
  const busyHeaders = { get: (k) => (k === "x-app-usage" ? JSON.stringify({ call_count: 91, total_time: 20, total_cputime: 10 }) : null) };
  const http90 = async () => ({ ok: true, status: 200, headers: busyHeaders, json: async () => ({ data: [1] }) });
  assert.deepEqual(await graph("https://graph.facebook.com/y", r.rate, http90), { data: [1] });
  assert.deepEqual([r.rate.lastUsage().pct, r.rate.lastUsage().top], [91, "call_count"]);
  await assert.rejects(graph("https://graph.facebook.com/z", r.rate, http90), (e) => e instanceof Stop && /cooling down/.test(e.message));
});

test("without the wait (WATCH_NO_WAIT=1) the whole window counts and nothing sleeps", async () => {
  const r = clockRate("nowait");
  await runAt(r, "2026-11-29T15:25:00Z", { wait: false, cap: 120 });
  const second = await runAt(r, "2026-11-29T16:25:00Z", { wait: false });
  assert.deepEqual([second.allowance, second.waited], [60, 0]);
  assert.ok(maxInWindow(r.all) <= 180);
});

test("pace: calls younger than 57 minutes count, the 57 to 62 minute ones are waited for, older ones are gone", () => {
  const start = Date.parse("2026-11-29T16:25:00Z");
  const calls = [start - 61 * 60000, start - 58 * 60000, start - 30 * 60000, start - 63 * 60000];
  const p = pace(calls, start);
  assert.deepEqual([p.used, p.recent, p.expiring, p.allowance], [3, 1, 2, 179]);
  assert.equal(p.waitMs, 4 * 60000 + 1000); // until the 58-minute-old call is 62 minutes old
});
