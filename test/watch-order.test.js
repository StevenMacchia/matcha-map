// Rung 1 of the watcher lane (2026-11-29): read order, the dead-window repair, the event rule and honest pacing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as wl from "../ingest/lib/watchlist.js";
import { planWatch, pace, createPacer, GUARD_MS, SPARE } from "../ingest/lib/plan.js";
import { createRate, HOURLY_LIMIT } from "../ingest/adapters/instagram-graph.js";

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

// ---- (d) pacing ----------------------------------------------------------------------------------
const clockRate = (name) => {
  const file = path.join(os.tmpdir(), `ig-pace-${process.pid}-${name}.json`);
  fs.rmSync(file, { force: true });
  const clock = { t: Date.parse("2026-11-29T15:25:00Z") };
  return { clock, rate: createRate({ file, now: () => clock.t }) };
};
// One watch run: spends until the pacer says no, one call every 700 ms (the hourly run spends ~104 calls in two minutes).
// After every call the rolling hour is measured; returns {spent, maxInHour, waited}.
async function runOnce({ clock, rate }, { wait = true, cap = Infinity, step = 700 } = {}) {
  const p = createPacer(rate, { start: clock.t, now: () => clock.t, sleep: async (ms) => { clock.t += ms; }, wait });
  let maxInHour = 0;
  while (p.room() && p.spent < cap) {
    await p.ready();
    if (!p.take()) break;
    maxInHour = Math.max(maxInHour, rate.used());
    clock.t += step;
  }
  return { spent: p.spent, allowance: p.allowance, maxInHour, waited: p.waited };
}

test("two hourly runs 60 minutes apart each get the whole allowance and never hold more than 180 calls in a rolling hour", async () => {
  const r = clockRate("two");
  const first = await runOnce(r);
  assert.equal(first.spent, HOURLY_LIMIT - SPARE);
  r.clock.t = Date.parse("2026-11-29T16:25:00Z");
  const second = await runOnce(r);
  assert.equal(second.allowance, 180);
  assert.equal(second.spent, 180);
  assert.ok(second.waited <= GUARD_MS, `waited ${second.waited}`); // at the same pace the last run's calls leave as fast as this one spends
  assert.ok(first.maxInHour <= 180 && second.maxInHour <= 180, `${first.maxInHour} / ${second.maxInHour}`);
  // and a third, an hour on: the pattern holds, no drift
  r.clock.t = Date.parse("2026-11-29T17:25:00Z");
  const third = await runOnce(r);
  assert.deepEqual([third.spent, third.maxInHour <= 180], [180, true]);
  // a faster run waits for the old calls instead (at most GUARD_MS), and still never passes 180
  r.clock.t = Date.parse("2026-11-29T18:25:00Z");
  const fast = await runOnce(r, { step: 50 });
  assert.equal(fast.spent, 180);
  assert.ok(fast.waited > 0 && fast.waited <= GUARD_MS, `waited ${fast.waited}`);
  assert.ok(fast.maxInHour <= 180);
});

test("a hand run 30 minutes before counts in full; the cap still holds", async () => {
  const r = clockRate("hand");
  await runOnce(r); // 15:25, 180 calls
  r.clock.t = Date.parse("2026-11-29T15:55:00Z");
  const hand = await runOnce(r, { cap: 50 }); // half an hour on, inside the rolling hour: nothing ages out in 5 minutes, it is refused
  assert.equal(hand.spent, 0);
  r.clock.t = Date.parse("2026-11-29T16:23:00Z");
  const hand2 = await runOnce(r, { cap: 50 }); // 58 minutes on: it waits for the first run's calls to leave, then spends
  assert.equal(hand2.spent, 50);
  assert.ok(hand2.maxInHour <= 180);
  r.clock.t = Date.parse("2026-11-29T16:30:00Z");
  const next = await runOnce(r);
  assert.equal(next.allowance, 130); // the hand run 5 minutes back counts in full
  assert.ok(next.maxInHour <= 180);
});

test("without the wait (WATCH_NO_WAIT=1) back-to-back runs alternate, as before, and still stay under the cap", async () => {
  const r = clockRate("nowait");
  await runOnce(r, { wait: false, cap: 163 });
  r.clock.t = Date.parse("2026-11-29T16:25:00Z");
  const second = await runOnce(r, { wait: false });
  assert.ok(second.allowance <= 18, String(second.allowance)); // 163 then 17 or 18: the old alternation
  assert.ok(second.maxInHour <= 180);
});

test("pace: calls younger than 55 minutes count, older ones are expiring", () => {
  const start = Date.parse("2026-11-29T16:25:00Z");
  const calls = [start - 59 * 60000, start - 58 * 60000, start - 30 * 60000, start - 61 * 60000];
  assert.deepEqual(pace(calls, start), { used: 3, recent: 1, expiring: 2, allowance: 179 });
});
