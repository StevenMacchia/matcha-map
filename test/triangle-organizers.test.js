// Triangle miss fixes (2026-12-12), fix 3: hosts, markets, organizers and venues are never dropped for "no matcha in the last 12 posts"; the four
// Triangle organizers and hosts the watch had dropped are back as hosts; a dropped roster row's pages are read weekly, not monthly.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as wl from "../ingest/lib/watchlist.js";
import * as R from "../ingest/lib/roster.js";
import { hasMatcha } from "../ingest/adapters/mato.js";

const NOW = new Date("2026-12-12T15:00:00Z");
const hosts = JSON.parse(fs.readFileSync(new URL("../data/hosts.json", import.meta.url), "utf8")).hosts;
const READ = [{ text: "holiday market this weekend" }, { text: "vendor applications open" }];

test("fix 3: a candidate host, market, organizer or venue is never dropped for no matcha; a brand candidate still is", () => {
  const cand = (o = {}) => ({ ...wl.newAccount({ handle: "somemarket", found_via: "hashtag" }, NOW), ...o });
  for (const kind of ["host", "market", "organizer", "venue"]) assert.equal(wl.dropIfNoMatcha(cand(), READ, hasMatcha, NOW, 12, { kind }), false, kind);
  assert.equal(wl.dropIfNoMatcha(cand({ role: "host" }), READ, hasMatcha, NOW, 12), false);
  const brand = cand();
  assert.equal(wl.dropIfNoMatcha(brand, READ, hasMatcha, NOW, 12, { kind: "brand" }), true);
  assert.equal(brand.status, "dropped");
});

test("fix 3: popupraleigh, shoplocalraleigh, trianglepopup and raleighironworks are hosts again, and seedHosts re-admits them as watching", () => {
  const four = ["popupraleigh", "shoplocalraleigh", "trianglepopup", "raleighironworks"];
  for (const h of four) {
    const row = hosts.find((x) => x.handle === h);
    assert.ok(row, h);
    assert.equal(row.state, "NC");
    assert.ok(row.schedule_url && !/instagram\.com|facebook\.com/.test(row.schedule_url + row.source_url), h);
  }
  const list = { accounts: four.map((h) => ({ ...wl.newAccount({ handle: h, status: "dropped" }, NOW), notes: "no matcha in last 12 posts", dropped_at: "2026-12-01T00:00:00Z" })) };
  wl.seedHosts(hosts.filter((h) => four.includes(h.handle)), list, NOW);
  for (const a of list.accounts) { assert.equal(a.status, "watching", a.handle); assert.equal(a.role, "host"); assert.equal(a.dropped_at, undefined); }
  // Triangle hosts get the full read (fix 2)
  wl.markPriority(list.accounts, wl.priorityPlaces(null), NOW);
  assert.ok(list.accounts.every((a) => a.priority === "triangle" && wl.graphHeavy(a, NOW, "triangle")));
});

test("fix 3: a dropped roster row's pages are due after a week, not a month", () => {
  assert.equal(R.DROPPED_DAYS, 7);
  const row = (h) => ({ ...R.newRow({ handle: "x", status: "dropped", metro: "triangle" }), channels: { venue_page: { url: "https://example.org/events", last_checked: new Date(NOW - h * 3600e3).toISOString() } } });
  assert.equal(R.isDue(row(6 * 24), NOW), false);
  assert.equal(R.isDue(row(7 * 24), NOW), true);
});
