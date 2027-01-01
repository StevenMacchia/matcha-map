// A few reads a run go to real brands never read (ingest/lib/watchlist.js firstReads, 2026-12-31).
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstReads, FIRST_READS } from "../ingest/lib/watchlist.js";

const now = new Date("2027-01-01T02:00:00Z");
const acc = (handle, o = {}) => ({ handle, platform: "instagram", status: "candidate", found_via: "manual", first_seen: "2026-12-31T22:00:00Z", hits: 0, ...o });

test("never-read real brands only, the ones added by hand first, then the longest waiting", () => {
  const list = [acc("search", { found_via: "search", first_seen: "2026-12-01T00:00:00Z" }), acc("late", { first_seen: "2026-12-31T23:00:00Z" }), acc("early"),
    acc("watched", { status: "watching" }), acc("read", { graph_checked_at: "2026-12-30T00:00:00Z" }), acc("guess", { guess: true }), acc("tag", { found_via: "hashtag" }),
    acc("shop", { found_via: "shop" }), acc("tt", { platform: "tiktok" }), acc("gone", { status: "dropped" })];
  assert.deepEqual(firstReads(list, now, 84).map((a) => a.handle), ["early", "late", "search"]);
});

test("at most FIRST_READS, and never more than a quarter of the run's calls", () => {
  const many = Array.from({ length: 60 }, (_, i) => acc("b" + i));
  assert.equal(firstReads(many, now, 84).length, FIRST_READS);
  assert.equal(firstReads(many, now, 42).length, 10);
  assert.equal(firstReads(many, now, 0).length, 0);
});
