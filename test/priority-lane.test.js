// The priority fast lane (capture lane, 2026-12-01): accounts in the Triangle or a top-25 metro are read first and more often, inside the same
// allowance (ingest/lib/watchlist.js markPriority, cadenceFor, graphOrder; ingest/lib/plan.js planWatch).
import test from "node:test";
import assert from "node:assert/strict";
import * as wl from "../ingest/lib/watchlist.js";
import { planWatch, formatPlan } from "../ingest/lib/plan.js";

const NOW = new Date("2026-12-01T21:25:00Z");
const H = 3600000, D = 24 * H;
const iso = (ms) => new Date(ms).toISOString();
const acc = (handle, o = {}) => ({ handle, platform: "instagram", source_id: null, status: "watching", found_via: "manual", found_from: null, first_seen: "2026-11-20T00:00:00Z", last_checked: null, last_post_with_popup: null, hits: 0, checks: 0, cadence_hours: 72, notes: "", graph_checked_at: null, ...o });
const BOARD = { cities: [
  { name: "New York", state: "NY", rank_us: 1 }, { name: "Dallas", state: "TX", rank_us: 9 }, { name: "Boston", state: "MA", rank_us: 25 },
  { name: "Portland", state: "OR", rank_us: 26 }, { name: "Raleigh", state: "NC", rank_us: 41 }, { name: "Durham", state: "NC", rank_us: 76 },
] };
const places = wl.priorityPlaces(BOARD);

test("priorityPlaces: rank_us 25 or better is a metro, 26 is not; every Triangle town is in, whatever its rank", () => {
  assert.equal(places.get("new york|NY"), "metro");
  assert.equal(places.get("boston|MA"), "metro");
  assert.equal(places.has("portland|OR"), false);
  for (const c of wl.TRIANGLE_CITIES) assert.equal(places.get(`${c.toLowerCase()}|NC`), "triangle", c);
  assert.equal(places.has("raleigh|TX"), false);
});

test("markPriority: the row's own city and state (any case), Instagram only; watching 24 h, 12 h while active; candidates and quiet keep theirs", () => {
  const list = [
    acc("host", { role: "host", city: "Durham", state: "NC" }),
    acc("brand", { city: "DALLAS", state: "TX" }),
    acc("hot", { city: "Raleigh", state: "NC", last_post_with_popup: iso(NOW - 5 * D), cadence_hours: 24 }),
    acc("next", { city: "New York", state: "NY", next_event: "2026-12-05", cadence_hours: 24 }),
    acc("cand", { status: "candidate", city: "Cary", state: "NC" }),
    acc("quiet", { status: "quiet", city: "Boston", state: "MA", cadence_hours: 168 }),
    acc("tt", { platform: "tiktok", city: "Raleigh", state: "NC" }),
    acc("far", { city: "Portland", state: "OR" }),
    acc("noplace"),
    acc("gone", { status: "dropped", city: "Raleigh", state: "NC" }),
  ];
  const n = wl.markPriority(list, places, NOW);
  const by = Object.fromEntries(list.map((a) => [a.handle, a]));
  assert.deepEqual(n, { triangle: 3, metro: 3, fast: 4, changed: 4 });
  assert.deepEqual(["host", "brand", "hot", "next", "cand", "quiet"].map((h) => [by[h].priority, by[h].cadence_hours]),
    [["triangle", 24], ["metro", 24], ["triangle", 12], ["metro", 12], ["triangle", 72], ["metro", 168]]);
  for (const h of ["tt", "far", "noplace", "gone"]) assert.equal(by[h].priority, undefined, h);
  assert.equal(by.far.cadence_hours, 72);
  // idempotent; and a row that leaves the set goes back to the ordinary cadence
  assert.equal(wl.markPriority(list, places, NOW).changed, 0);
  by.brand.city = "Portland"; by.brand.state = "OR";
  wl.markPriority(list, places, NOW);
  assert.equal(by.brand.priority, undefined);
  assert.equal(by.brand.cadence_hours, 72);
  // recordCheck keeps the lane's cadence
  wl.recordCheck(by.host, { now: NOW });
  assert.equal(by.host.cadence_hours, 24);
  wl.recordCheck(by.host, { now: NOW, hitCount: 1, foundCount: 1, popupAt: iso(NOW - H) });
  assert.equal(by.host.cadence_hours, 12);
  assert.ok(wl.isDue({ ...by.host, last_checked: iso(NOW - 13 * H) }, NOW));
  assert.ok(!wl.isDue({ ...by.host, last_checked: iso(NOW - 11 * H) }, NOW));
});

test("graphHeavy: the fast lane reads more often, not heavier; active brands keep the full read, Triangle hosts too (Triangle fix 2, 2026-12-12)", () => {
  const list = [acc("idle", { city: "Raleigh", state: "NC" }), acc("hot", { city: "Raleigh", state: "NC", last_post_with_popup: iso(NOW - 2 * D) }), acc("hosthot", { role: "host", city: "Raleigh", state: "NC", last_post_with_popup: iso(NOW - 2 * D) })];
  wl.markPriority(list, places, NOW);
  assert.deepEqual(list.map((a) => wl.graphHeavy(a, NOW)), [false, true, true]);
  assert.equal(wl.graphHeavy(list[2], NOW, "off"), false);
  // outside the lane the rule is the old one: watching, not a host, and 24 h by a recent hit or an upcoming event
  assert.equal(wl.graphHeavy(acc("x", { last_post_with_popup: iso(NOW - 2 * D) }), NOW), true);
  assert.equal(wl.graphHeavy(acc("y", { next_event: "2026-11-30" }), NOW), false);
  assert.equal(wl.graphHeavy(acc("z", { status: "candidate", last_post_with_popup: iso(NOW - 2 * D) }), NOW), false);
});

test("graphOrder: the fast lane first, ahead of accounts with events, hits or status watching elsewhere; candidates in the set are not in the lane", () => {
  const list = [
    acc("elsewhere", { hits: 9, graph_checked_at: "2026-11-01T00:00:00Z" }),
    acc("tricand", { status: "candidate", city: "Durham", state: "NC" }),
    acc("tri", { city: "Durham", state: "NC", graph_checked_at: "2026-11-30T00:00:00Z" }),
    acc("nyc", { city: "New York", state: "NY", graph_checked_at: "2026-11-29T00:00:00Z" }),
  ];
  wl.markPriority(list, places, NOW);
  assert.deepEqual(wl.graphOrder(list).map((a) => a.handle), ["nyc", "tri", "elsewhere", "tricand"]);
});

test("planWatch: fast-lane reads come before the hashtags, which get what is left; the run's total stays the allowance", () => {
  const fast = Array.from({ length: 30 }, (_, i) => acc(`tri${i}`, { city: "Raleigh", state: "NC", graph_checked_at: "2026-11-28T00:00:00Z", last_checked: "2026-11-28T00:00:00Z" }));
  const other = Array.from({ length: 60 }, (_, i) => acc(`w${i}`, { graph_checked_at: "2026-11-27T00:00:00Z", last_checked: "2026-11-27T00:00:00Z" }));
  const list = [...other, ...fast];
  wl.markPriority(list, places, NOW);
  // 40 calls of room (140 used of 180): the 30 fast-lane reads first, then 10 for the hashtags, nothing left for the rest
  const p = planWatch({ accounts: list, now: NOW, used: 140, tags: ["matchapopup"], hashtagCalls: 90 });
  assert.equal(p.allowance, 40);
  assert.equal(p.fast.reads, 30);
  assert.equal(p.fast.due, 30);
  assert.equal(p.hashtagCalls, 10);
  assert.equal(p.accountCalls, 30);
  assert.ok(p.reads.every((a) => a.priority === "triangle"));
  assert.equal(p.hashtagCalls + p.accountCalls, p.allowance);
  // a full slot: the fast lane, the hashtags' full share, the rest after
  const q = planWatch({ accounts: list, now: NOW, tags: ["matchapopup"], hashtagCalls: 90 });
  assert.equal(q.hashtagCalls + q.accountCalls, 180);
  assert.deepEqual(q.reads.slice(0, 30).map((a) => a.priority), Array(30).fill("triangle"));
  assert.equal(q.accountCalls, 90);
  // the lane's daily reads at its cadences: 30 accounts at 24 h
  assert.deepEqual(q.fast.cadence, { 24: 30 });
  assert.equal(q.fast.readsPerDay, 30);
  const text = formatPlan(q);
  assert.match(text, /priority fast lane \(Triangle and top-25 metros, watching\): 30 reads first, before the hashtags \(30 Triangle, 0 metro\) of 30 due; 30 accounts in the lane \(30 Triangle, 0 metro\), cadences 30 at 24 h, about 30 reads a day/);
  assert.match(text, /@tri\d+ \(watching, priority triangle, 24 h/);
});

test("stale candidates: 4 reads or more and no hit move to a weekly read; the drop rule is unchanged; a hit or a shop's quiet rule still wins", () => {
  const stale = acc("stale", { status: "candidate", checks: 4, first_seen: "2026-11-22T00:00:00Z" });
  const three = acc("three", { status: "candidate", checks: 3 });
  const hit = acc("hit", { status: "candidate", checks: 6, hits: 1 });
  const watching = acc("w", { checks: 9 });
  assert.equal(wl.isStaleCandidate(stale), true);
  assert.deepEqual([stale, three, hit, watching].map((a) => wl.cadenceFor(a, NOW)), [168, 72, 72, 72]);
  assert.equal(wl.demoteStale([stale, three, hit, watching]), 1);
  assert.equal(stale.cadence_hours, 168);
  assert.equal(wl.demoteStale([stale]), 0, "idempotent");
  assert.ok(!wl.isDue({ ...stale, last_checked: iso(NOW - 100 * H) }, NOW));
  assert.ok(wl.isDue({ ...stale, last_checked: iso(NOW - 169 * H) }, NOW));
  // a fifth read with nothing keeps it weekly; past 60 days the drop rule takes it as before
  wl.recordCheck(stale, { now: NOW });
  assert.deepEqual([stale.status, stale.cadence_hours], ["candidate", 168]);
  wl.recordCheck(stale, { now: new Date("2027-01-25T00:00:00Z") });
  assert.equal(stale.status, "dropped");
  // a candidate that finds a pop-up is watching and off the weekly read
  const back = acc("back", { status: "candidate", checks: 5 });
  wl.recordCheck(back, { now: NOW, hitCount: 1, foundCount: 1, popupAt: iso(NOW - H) });
  assert.deepEqual([back.status, back.cadence_hours], ["watching", 24]);
});
