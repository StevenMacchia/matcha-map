// Rung 5 of the watch2 lane (2026-11-29): unreadable accounts cost no Graph call and sit in no order or demand; one retry only for a handle a
// public non-Instagram page vouches for. The inbox brand-name match (ingest/adapters/manual.js matchSource) is checked on the Dream Tea files.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as wl from "../ingest/lib/watchlist.js";
import { planWatch } from "../ingest/lib/plan.js";
import { readInbox, matchSource } from "../ingest/adapters/manual.js";

const NOW = new Date("2026-11-30T15:25:00Z");
const acc = (handle, o = {}) => ({ handle, platform: "instagram", source_id: null, status: "candidate", found_via: "hashtag", found_from: null, first_seen: "2026-11-20T00:00:00Z", last_checked: null, last_post_with_popup: null, hits: 0, checks: 0, cadence_hours: 72, notes: "", ...o });
const bad = (handle, o = {}) => acc(handle, { status: "unreadable", unreadable_prior: "candidate", unreadable_at: "2026-11-23T00:00:00Z", graph_error: "Graph API HTTP 400: Invalid user id", graph_error_at: "2026-11-23T00:00:00Z", cadence_hours: 168, ...o });

test("unreadable accounts: no Graph read, not in the order, not in the eligible set, not in the daily demand, zero backlog", () => {
  const list = [acc("ok", { found_via: "mention" }), bad("p1"), bad("p2", { unreadable_prior: "watching", hits: 1 }), bad("p3", { found_via: "seed", source_id: "x" })];
  for (const a of list.slice(1)) { assert.ok(wl.graphSkipped(a, NOW), a.handle); assert.ok(!wl.needsFirstRead(a, true, NOW), a.handle); }
  const p = planWatch({ accounts: list, now: NOW, all: true });
  assert.deepEqual(p.reads.map((a) => a.handle), ["ok"]);
  assert.deepEqual([p.eligible, p.unreadable, p.backlog.count, p.steady.readsPerDay], [1, 3, 1, 0]); // the one eligible account at 72 h rounds to 0 a day
  assert.equal(wl.graphBacklog(list, NOW), 1);
  // the live list: every unreadable account carries the one reason, and none is eligible
  const live = wl.load(new URL("../data/watchlist.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")).accounts;
  const u = live.filter((a) => a.status === wl.UNREADABLE);
  assert.ok(u.length > 600, `${u.length} unreadable`);
  assert.ok(u.every((a) => wl.isInvalidUserId(a.graph_error) && wl.graphSkipped(a, NOW)));
  const lp = planWatch({ accounts: live, now: NOW, all: true });
  assert.equal(lp.unreadable, u.length);
  assert.ok(lp.reads.every((a) => a.status !== wl.UNREADABLE));
});

test("one retry only, for a handle a public page vouches for: a source row, a shop's own site (never Yelp), a host; the rest stay unreadable", () => {
  const vouched = wl.vouchedHandles({
    sources: [{ id: "s1", instagram: "Saikomatchahouse" }, { id: "s2", instagram: null }],
    shops: [{ instagram: "jap_matcha_panda", source_url: "https://shop.example/", source: "web" }, { instagram: "yelpy", source_url: "https://www.yelp.com/biz/x" }, { instagram: "nosrc", source_url: null }],
    hosts: [{ handle: "theraleighnightmarket" }],
  });
  assert.deepEqual([...vouched].sort(), ["jap_matcha_panda", "saikomatchahouse", "theraleighnightmarket"]);
  const list = [bad("saikomatchahouse", { unreadable_prior: "watching", found_via: "seed", source_id: "s1" }), bad("jap_matcha_panda"), bad("theraleighnightmarket", { unreadable_prior: "watching" }), bad("yelpy"), bad("nosrc"), bad("stranger"), bad("twice", { graph_retried_at: "2026-11-25T00:00:00Z" }), acc("fine", { found_via: "mention" })];
  const r = wl.retryVouched(list, new Set([...vouched, "twice"]), NOW);
  assert.deepEqual(r, ["saikomatchahouse", "jap_matcha_panda", "theraleighnightmarket"]);
  const by = Object.fromEntries(list.map((a) => [a.handle, a]));
  assert.deepEqual([by.saikomatchahouse.status, by.saikomatchahouse.cadence_hours, by.saikomatchahouse.graph_error, by.saikomatchahouse.unreadable_prior, by.saikomatchahouse.graph_retried_at], ["watching", 72, undefined, undefined, NOW.toISOString()]);
  assert.equal(by.jap_matcha_panda.status, "candidate");
  assert.ok(wl.needsFirstRead(by.jap_matcha_panda, true, NOW), "due for its one read now");
  for (const h of ["yelpy", "nosrc", "stranger", "twice"]) assert.equal(by[h].status, wl.UNREADABLE, h);
  assert.equal(by.fine.status, "candidate");
  // the retry fails again: unreadable for good, and a second pass does nothing
  wl.markUnreadable(by.jap_matcha_panda, "Graph API HTTP 400: Invalid user id", new Date(NOW.getTime() + 3600000));
  assert.deepEqual(wl.retryVouched(list, vouched, new Date(NOW.getTime() + 86400000)), []);
  assert.equal(by.jap_matcha_panda.status, wl.UNREADABLE);
  assert.ok(wl.graphSkipped(by.jap_matcha_panda, new Date("2027-06-01T00:00:00Z")), "never retried again");
});

test("the inbox brand-name match: the Dream Tea files match their source by brand, with no handle anywhere", () => {
  const sources = JSON.parse(fs.readFileSync(new URL("../data/sources.json", import.meta.url), "utf8"));
  const dream = sources.find((s) => s.id === "dream-tea-nyc");
  assert.ok(dream && !dream.instagram, "the source has no handle: only the brand can match");
  const files = readInbox(new URL("../data/inbox", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")).filter((x) => /dream-tea/.test(x.file));
  assert.ok(files.length >= 3);
  for (const x of files) assert.equal(matchSource(x.raw, sources, { file: x.file })?.source.id, "dream-tea-nyc", x.file);
  assert.equal(matchSource({ text: "Dream Tea NYC pops up Saturday", source_url: null }, sources)?.source.id, "dream-tea-nyc", "by the brand in the text alone");
  assert.equal(matchSource({ text: "a matcha morning", source_url: null }, sources, { file: "x.txt" }), null);
});
