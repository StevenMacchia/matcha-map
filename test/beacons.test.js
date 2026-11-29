import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as bc from "../ingest/lib/sites/beacons.js";
import * as own from "../ingest/lib/sites/ownsites.js";
import { NAMES, REVIEW_ONLY } from "../ingest/lib/sites/index.js";

const NOW = new Date("2026-11-25T15:00:00Z");
const himori = { id: "himori-cafe", brand: "Himori Cafe", home_city: "Houston", home_state: "TX", website: "https://beacons.ai/himoricafe", instagram: "himoricafe.htx", active: true };
const WL = [
  { handle: "himoricafe.htx", status: "watching", source_id: "himori-cafe", website: "https://beacons.ai/himoricafe" },
  { handle: "newberyst", status: "watching", source_id: null, website: "http://beacons.ai/newberyst", name: "Newbery St. Matcha" },
  { handle: "linky", status: "watching", source_id: null, website: "https://linktr.ee/linky" },
  { handle: "cand", status: "candidate", source_id: null, website: "https://beacons.ai/cand" },
];
// Beacons pages are client-rendered: plain anchors are all that can be read (the Linktree reader's fallback).
const PAGE = `<html><body><h1>Newbery St. Matcha</h1>
<a href="https://newberystmatcha.com/">our website</a>
<a href="https://newberystmatcha.com/pages/events">events</a>
<a href="https://ma.to/venue/newbery-st">pop-up calendar</a>
<a href="https://calendar.google.com/calendar/ical/abc/public/basic.ics">add our dates</a>
<a href="https://www.instagram.com/newberyst/">instagram</a>
<a href="https://order.toasttab.com/online/newbery">order</a>
<a href="https://www.eventbrite.com/e/matcha-pop-up-dec-6-tickets-1">Matcha pop-up Dec 6, 10am-2pm</a>
</body></html>`;
const tmp = (n) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "beacons-")), n);

test("candidates: sources and watching accounts on beacons.ai, one entry per page, Linktree and candidates left out", () => {
  const list = bc.candidates({ sources: [himori], watchlist: WL });
  assert.deepEqual(list.map((c) => [c.url, c.source.id, c.from]), [["https://beacons.ai/himoricafe", "himori-cafe", "source"], ["http://beacons.ai/newberyst", "ownsites:newberyst", "watchlist"]]);
  assert.equal(list[1].source.brand, "Newbery St. Matcha");
  assert.deepEqual(bc.candidates({}), []);
});

test("a page's links: own site and ICS feed kept, social, ordering and schedule leads left to their readers", () => {
  const parsed = { links: [...PAGE.matchAll(/href="([^"]+)"/g)].map((m) => ({ title: "x", url: m[1] })) };
  const links = bc.ownLinks(parsed);
  assert.deepEqual(links.sites, ["https://newberystmatcha.com/"]); // /pages/events is a shopify-events lead (scheduleKind), read through the lead
  assert.deepEqual(links.ics, ["https://calendar.google.com/calendar/ical/abc/public/basic.ics"]);
});

test("discover: a dated pop-up line is an item, schedule and ICS links are leads, own-site links reach the ownsites candidates; a 403 stops the run and is counted", async () => {
  const pages = { "https://beacons.ai/robots.txt": "User-agent: *\n", "http://beacons.ai/newberyst": PAGE };
  const asked = [];
  const fetcher = { get: async (u) => { asked.push(u); return pages[u] != null ? { ok: true, status: 200, text: pages[u] } : { ok: false, status: 404, text: "" }; } };
  const sitesFile = tmp("sites.json");
  const out = await bc.discover({ fetcher, sources: [], watchlist: WL, now: NOW, sitesFile });
  assert.deepEqual(asked, ["https://beacons.ai/robots.txt", "https://beacons.ai/himoricafe", "http://beacons.ai/newberyst"]); // himori: watching, no source record passed, so a pseudo source; its page 404s here
  assert.equal(out.items.length, 1);
  assert.match(out.items[0].text, /Dec 6, 10am-2pm/);
  assert.equal(out.items[0].source_hint.id, "ownsites:newberyst");
  assert.deepEqual(out.leads.map((l) => l.kind).sort(), ["eventbrite", "ics", "mato", "shopify-events"]);
  assert.equal(out.stats.ownSites, 1);
  const sites = JSON.parse(fs.readFileSync(sitesFile, "utf8")).sites;
  assert.equal(sites.newberyst.url, "https://newberystmatcha.com/");
  assert.equal(sites.newberyst.brand, "Newbery St. Matcha");
  // ownsites picks the host up on its next plan, under the same pseudo source.
  const p = own.plan({ sources: [], watchlist: [], beaconsSites: sites, stateFile: tmp("state.json") });
  assert.deepEqual(p.batch.map((c) => [c.host, c.source.id, c.from]), [["newberystmatcha.com", "ownsites:newberyst", "beacons"]]);
  assert.equal(p.fromBeacons, 1);
  // Cloudflare's 403 (what beacons.ai answered on 2026-11-29): the first blocked page stops the run; nothing is read around it.
  const blocked = await bc.discover({ fetcher: { get: async (u) => (/robots/.test(u) ? { ok: true, status: 200, text: "User-agent: *\n" } : { ok: false, status: 403, text: "Sorry, you have been blocked" }) }, sources: [himori], watchlist: WL, now: NOW, sitesFile: tmp("s.json") });
  assert.equal(blocked.items.length, 0);
  assert.equal(blocked.stats.stopped, 403);
  assert.equal(blocked.stats.tried, 1); // the first page; robots.txt is the one page that answered
  assert.equal(blocked.stats.answered, 0);
  const none = await bc.discover({ fetcher, sources: [], watchlist: [], now: NOW });
  assert.ok(none.stats.skipped);
  assert.ok(NAMES.includes("beacons") && REVIEW_ONLY.has("beacons"));
});
