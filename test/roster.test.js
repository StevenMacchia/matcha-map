// The pop-up roster (docs/ROSTER.md): the schema of data/roster.json, the plan's order, --check on fixture pages, --apply (lock, dedupe,
// validation, sweep log) and the daily step. No network: every read goes through a fake fetcher.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "../ingest/lib/roster.js";
import { runCheck, runApply, applyLine, guardFetcher, saveRoster, weeklySeries } from "../ingest/roster.js";
import { STEP_NAMES, COMMIT_PATHS, childEnv } from "../ingest/daily.js";
import { classify, stateKind, linesUnion } from "../tools/sync-checkout.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOW = new Date("2026-12-05T12:00:00Z");
const ago = (h) => new Date(NOW.getTime() - h * 3600e3).toISOString();

// ---- schema -----------------------------------------------------------------------------------------------------------------------
test("data/roster.json: one row per handle, every field in its set, no Meta or TikTok page among the channels --check reads", () => {
  const roster = JSON.parse(fs.readFileSync(path.join(ROOT, "data/roster.json"), "utf8"));
  assert.ok(roster.accounts.length > 1000, "seeded from the watch list, hosts, sources and brand-socials");
  const seen = new Set();
  for (const r of roster.accounts) {
    assert.ok(r.handle && !seen.has(r.handle), `unique handle ${r.handle}`);
    seen.add(r.handle);
    for (const k of ["handle", "name", "kind", "metro", "city", "state", "how_found", "found_on", "channels", "graph_readable", "last_event_found", "events_found", "status", "notes"]) assert.ok(k in r, `${r.handle} has ${k}`);
    assert.ok(R.KINDS.includes(r.kind), `${r.handle} kind ${r.kind}`);
    assert.ok(R.STATUSES.includes(r.status), `${r.handle} status ${r.status}`);
    assert.ok(R.HOW_FOUND.includes(r.how_found), `${r.handle} how_found ${r.how_found}`);
    assert.ok([true, false, null].includes(r.graph_readable));
    assert.ok([...R.METRO_IDS, "other", "unknown"].includes(r.metro), `${r.handle} metro ${r.metro}`);
    for (const t of Object.keys(r.channels)) assert.ok(R.CHANNELS.includes(R.channelType(t)) && /^[a-z_]+(#\d+)?$/.test(t), `${r.handle} channel ${t}`);
    for (const c of R.readable(r)) assert.ok(!R.forbidden(c.url || c.ics), `${r.handle} ${c.type} ${c.url}`);
    if (r.status === "dropped") assert.ok(r.dropped_reason, `${r.handle} dropped with a reason`);
  }
  const tri = roster.accounts.filter((r) => r.metro === "triangle");
  assert.ok(tri.length >= 60, "the Triangle rows are there");
  // Checked by hand, or added by the sweep's --apply with a quoted proof from a source page: then the date is the apply's day and
  // checked_note names the page (never a made-up date).
  for (const r of tri) {
    assert.match(String(r.checked_by_hand), /^\d{4}-\d{2}-\d{2}$/, `${r.handle} was checked by hand or by the sweep with a quoted proof`);
    if (r.checked_note) assert.match(r.checked_note, /^sweep --apply: quoted proof on https?:\/\/\S+: ".+"$/, `${r.handle} checked_note names the page and the quote`);
  }
});

test("metros: the Triangle by its cities or its radius, the 25 metros by the nearest centre, a five-a-day rotation that covers all 25", () => {
  assert.equal(R.metroOf({ city: "Carrboro", state: "NC" }), "triangle");
  assert.equal(R.metroOf({ city: "Somewhere", state: "NC", lat: 35.91, lng: -79.05 }), "triangle");
  assert.equal(R.metroOf({ city: "Irvine", state: "CA", lat: 33.68, lng: -117.83 }), "los-angeles");
  assert.equal(R.metroOf({ city: "San Jose", state: "CA", lat: 37.34, lng: -121.89 }), "bay-area");
  assert.equal(R.metroOf({ city: "Greensboro", state: "NC", lat: 36.07, lng: -79.79 }), "other");
  assert.equal(R.metroOf({}), "unknown");
  const days = ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"].map((d) => R.rotation(d));
  for (const d of days) assert.equal(d.length, 5);
  assert.equal(new Set(days.flat()).size, 25);
  assert.deepEqual(R.rotation("2026-12-10"), R.rotation("2026-12-05"));
});

test("channels: own site, link pages, Luma ICS, ma.to, finder pages; Meta and TikTok never; one URL one channel", () => {
  assert.equal(R.channelOf("https://saikomatchahouse.com/").type, "ownsite");
  assert.equal(R.channelOf("https://linktr.ee/x").type, "linktree");
  assert.equal(R.channelOf("https://beacons.ai/x").type, "beacons");
  assert.equal(R.channelOf("https://api.lu.ma/ics/get?entity=calendar&id=cal-1").ics, "https://api.lu.ma/ics/get?entity=calendar&id=cal-1");
  assert.equal(R.channelOf("https://ma.to/venue/abc").type, "mato");
  assert.equal(R.channelOf("https://www.eventbrite.com/o/x-123").type, "eventbrite");
  assert.equal(R.channelOf("https://durhamfoodhall.com/events/", "venue").type, "venue_page");
  assert.equal(R.channelOf("https://durhamfoodhall.com/", "venue").type, "ownsite");
  assert.equal(R.channelOf("https://makrs.com/events", "market").type, "market_page");
  assert.equal(R.channelOf("https://example.org/?post_type=tribe_events&ical=1").type, "ics");
  for (const u of ["https://www.instagram.com/x/", "https://www.tiktok.com/@x", "https://facebook.com/x", "https://g.co/kgs/abc", "https://onelink.to/x"]) assert.equal(R.channelOf(u), null, u);
  const row = R.newRow({ handle: "x" });
  assert.equal(R.addChannel(row, { type: "ownsite", url: "https://x.com/" }), true);
  assert.equal(R.addChannel(row, { type: "venue_page", url: "http://www.x.com" }), false, "the same page is not a second channel");
  R.addChannel(row, { type: "luma", url: "https://luma.com/x", ics: null });
  assert.equal(R.readable(row).map((c) => c.type).join(), "ownsite", "a Luma page with no ICS is not read");
  R.addChannel(row, { type: "luma", ics: "https://api.lu.ma/ics/get?entity=calendar&id=cal-1" });
  assert.equal(R.readable(row).length, 2);
  // The sweep's pages: the type the apply file names is kept (an organizer's market page stays a market page), and a second page of
  // the same type is a second channel, not dropped.
  assert.deepEqual(R.applyChannel("market_page", "https://shoplocalraleigh.org/holidays-at-the-hollow/", "organizer"), { type: "market_page", url: "https://shoplocalraleigh.org/holidays-at-the-hollow/" });
  assert.equal(R.applyChannel("venue_page", "https://raleighironworks.com/events/", "host").type, "venue_page");
  assert.equal(R.applyChannel("ownsite", "https://linktr.ee/x", "brand").type, "linktree", "a link page is known by its host");
  assert.equal(R.applyChannel("website", "https://x.org/events", "organizer").type, "venue_page", "an undocumented key falls back to the URL's own type");
  assert.equal(R.applyChannel("market_page", "https://www.instagram.com/x/", "organizer"), null);
  const org = R.newRow({ handle: "org", kind: "organizer" });
  assert.equal(R.addChannel(org, R.applyChannel("market_page", "https://org.test/jolly/", "organizer"), "sweep", { multi: true }), true);
  assert.equal(R.addChannel(org, R.applyChannel("market_page", "https://org.test/hollow/", "organizer"), "sweep", { multi: true }), true);
  assert.equal(R.addChannel(org, R.applyChannel("market_page", "https://www.org.test/hollow", "organizer"), "sweep", { multi: true }), false, "the same page twice is one channel");
  assert.deepEqual(Object.keys(org.channels), ["market_page", "market_page#2"]);
  assert.deepEqual(R.readable(org).map((c) => [c.key, c.type, c.url]), [["market_page", "market_page", "https://org.test/jolly/"], ["market_page#2", "market_page", "https://org.test/hollow/"]]);
  assert.match(R.channelLine(org), /market_page org\.test\/jolly.*\| market_page org\.test\/hollow/);
  assert.equal(R.addChannel(org, { type: "market_page", url: "https://org.test/other/" }), false, "outside --apply the first page of a type still wins");
});

test("sync: the watch's state on every row (quiet, unreadable, dropped with its reason), hand-set kind and status kept", () => {
  const roster = { accounts: [] };
  const watchlist = [
    { handle: "q", platform: "instagram", status: "quiet", found_via: "hashtag", first_seen: ago(500), last_post_with_popup: "2026-08-01T00:00:00Z", graph_checked_at: ago(10), city: "Raleigh", state: "NC", website: "https://q.com" },
    { handle: "u", platform: "instagram", status: "unreadable", found_via: "seed", first_seen: ago(500), graph_error: "Graph API HTTP 400: Invalid user id", city: "Durham", state: "NC" },
    { handle: "d", platform: "instagram", status: "dropped", found_via: "mention", found_from: "@host", first_seen: ago(500), notes: "no matcha in last 12 posts", graph_checked_at: ago(100) },
  ];
  R.sync(roster, { watchlist, now: NOW });
  const by = Object.fromEntries(roster.accounts.map((r) => [r.handle, r]));
  assert.equal(by.q.status, "quiet");
  assert.equal(by.q.quiet_since, "2026-08-01");
  assert.equal(by.q.how_found, "hashtag");
  assert.equal(by.q.channels.ownsite.url, "https://q.com");
  assert.equal(by.u.status, "unreadable");
  assert.equal(by.u.graph_readable, false);
  assert.equal(by.d.status, "dropped");
  assert.equal(by.d.dropped_reason, "no matcha in last 12 posts");
  assert.equal(by.d.how_found, "host lineup");
  by.d.hand = { status: "active", kind: "organizer", why: "a market organizer" };
  R.sync(roster, { watchlist, now: NOW });
  assert.equal(by.d.status, "active");
  assert.equal(by.d.kind, "organizer");
});

// ---- plan -------------------------------------------------------------------------------------------------------------------------
test("--plan: Triangle first, then the longest unchecked; dropped rows weekly (was monthly until 2026-12-12); rows with no readable channel listed apart", () => {
  const row = (handle, metro, status, checked, extra = {}) => ({ ...R.newRow({ handle, status, metro }), metro, channels: { ownsite: { url: `https://${handle}.test/`, last_checked: checked } }, ...extra });
  const roster = { accounts: [
    row("other-new", "atlanta", "active", ago(30)),
    row("other-never", "atlanta", "quiet", null),
    row("other-old", "atlanta", "unreadable", ago(200)),
    row("tri", "triangle", "candidate", ago(25)),
    row("fresh", "triangle", "active", ago(2)),
    row("drop-recent", "atlanta", "dropped", ago(120), { dropped_reason: "x" }),
    row("drop-week", "atlanta", "dropped", ago(170), { dropped_reason: "x" }),
    row("drop-old", "atlanta", "dropped", ago(800), { dropped_reason: "x" }),
    { ...R.newRow({ handle: "graph-only", status: "active" }), metro: "atlanta", channels: { graph: { readable: true, last_checked: ago(1) } } },
  ] };
  const p = R.plan(roster, { now: NOW });
  assert.deepEqual(p.due.map((r) => r.handle), ["tri", "other-never", "drop-old", "other-old", "drop-week", "other-new"]);
  assert.deepEqual(p.waiting.map((r) => r.handle).sort(), ["drop-recent", "fresh"]);
  assert.deepEqual(p.noChannel.map((r) => r.handle), ["graph-only"]);
  assert.deepEqual(R.plan(roster, { metro: "triangle", now: NOW }).due.map((r) => r.handle), ["tri"]);
  assert.match(R.planLines(p).join("\n"), /@tri .*ownsite tri\.test/);
});

// ---- check and apply on fixtures --------------------------------------------------------------------------------------------------
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "roster-"));
  for (const d of ["data", "site/data", ".cache"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const w = (f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o));
  w("data/events.json", { events: [] });
  w("data/sources.json", [{ id: "matcha-co", brand: "Matcha Co", kind: "popup", category: "matcha", home_city: "Raleigh", home_state: "NC", website: "https://matchaco.test/", instagram: "matchaco", active: true }]);
  w("data/watchlist.json", { updated: null, accounts: [{ handle: "matchaco", platform: "instagram", source_id: "matcha-co", status: "unreadable", found_via: "seed", found_from: "x", first_seen: ago(100), last_checked: null, last_post_with_popup: null, hits: 0, checks: 0, cadence_hours: 168, notes: "", city: "Raleigh", state: "NC", website: "https://matchaco.test/" }] });
  w("data/hosts.json", { hosts: [] });
  w("data/brand-socials.json", { brands: [] });
  w("data/overrides.json", {});
  const prev = process.cwd();
  process.chdir(dir);
  return { dir, done: () => process.chdir(prev) };
}
const PAGES = {
  "https://matchaco.test/": `<html><body><h1>Matcha Co</h1><h2>Upcoming Events</h2><p>Dec 12, 10am-2pm: Matcha pop-up at Raleigh Iron Works, 1101 E Whitaker Mill Rd, Raleigh, NC 27608</p><p>Dec 19-21, 10am-4pm: Matcha pop-up at Fenton, Cary</p><h2>About</h2><p>We whisk.</p></body></html>`,
};
function fakeFetcher(pages = PAGES) {
  const calls = [];
  const get = async (url) => { calls.push(url); if (/robots\.txt$/.test(url)) return { ok: false, status: 404, text: "" }; const t = pages[url]; return t ? { ok: true, status: 200, text: t } : { ok: false, status: 404, text: "" }; };
  return { get, allowed: async () => true, noFetch: false, calls };
}
const geocoder = { geocode: async (c) => ({ ...c, lat: 35.8, lng: -78.6, geocode_source: "test" }), save() {} };

test("--check: a page that prints the date and the place gives a validated event via the finder; a date range gives an unconfirmed row", async () => {
  const sb = sandbox();
  try {
    const roster = { accounts: [] };
    R.sync(roster, { watchlist: JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts, sources: JSON.parse(fs.readFileSync("data/sources.json", "utf8")), now: NOW });
    const row = roster.accounts.find((r) => r.handle === "matchaco");
    assert.equal(row.metro, "triangle");
    assert.equal(row.status, "unreadable", "the watch's state");
    const f = fakeFetcher();
    const r = await runCheck(roster, { metro: "triangle", now: NOW, fetcher: guardFetcher(f), geocoder, sources: JSON.parse(fs.readFileSync("data/sources.json", "utf8")), ownsitesState: ".cache/ownsites-state.json", log: () => {} });
    assert.equal(r.checked, 1);
    const events = JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;
    const ok = events.find((e) => e.start.startsWith("2026-12-12"));
    assert.ok(ok, "the dated, placed line is written");
    assert.equal(ok.validated, true);
    assert.equal(ok.via, "ownsites");
    assert.equal(ok.validated_by, "finder");
    assert.equal(ok.validated_from, "https://matchaco.test/");
    const held = events.filter((e) => e.start >= "2026-12-19");
    assert.ok(held.length >= 1, "the range is written, not dropped");
    for (const e of held) { assert.equal(e.validated, false); assert.ok(e.hold); }
    assert.ok(row.channels.ownsite.last_checked, "the channel is stamped");
    assert.match(row.channels.ownsite.last_status, /^ok/);
    assert.ok(row.events_found >= 2);
    assert.equal(row.last_event_found >= "2026-12-12", true);
    assert.ok(f.calls.every((u) => !R.forbidden(u)));
  } finally { sb.done(); }
});

test("the guarded fetcher refuses Meta and TikTok hosts before any request", async () => {
  const f = fakeFetcher();
  const g = guardFetcher(f);
  for (const u of ["https://www.instagram.com/p/x/", "https://scontent.cdninstagram.com/a.jpg", "https://www.tiktok.com/@x", "https://m.facebook.com/x"]) {
    const r = await g.get(u);
    assert.equal(r.ok, false);
    assert.equal(r.blocked, true);
  }
  assert.equal(f.calls.length, 0);
});

test("--apply: waits for the watch lock, dedupes rows by handle, validates every event through validate.js, writes the sweep file and log", async () => {
  const sb = sandbox();
  try {
    fs.writeFileSync(".cache/watch.lock", JSON.stringify({ pid: 1, started: new Date().toISOString() }));
    const file = path.join(sb.dir, "apply.json");
    fs.writeFileSync(file, JSON.stringify({
      metros: ["triangle"], checked: ["matchaco", "trianglepopup"],
      roster: [{ handle: "trianglepopup", name: "Triangle Pop-Up", kind: "organizer", city: "Raleigh", state: "NC", how_found: "market page", found_from: "https://www.trianglepopup.com/events", quote: "Triangle Pop-Up presents the Holiday Market, Saturday Dec 12", channels: { venue_page: "https://www.trianglepopup.com/events", mato: "https://ma.to/venue/trianglepopup" } }, { handle: "@TrianglePopUp", name: "dup" }, { handle: "matchaco", channels: { linktree: "https://linktr.ee/matchaco" } },
        { handle: "shoplocalraleigh", name: "Shop Local Raleigh", kind: "organizer", city: "Raleigh", state: "NC", how_found: "market page", found_from: "https://shoplocalraleigh.org/holidays-at-the-hollow/", channels: { market_page: ["https://shoplocalraleigh.org/jolly-raleigh-holiday-market-2", "https://shoplocalraleigh.org/holidays-at-the-hollow/"] } },
        { handle: "noproof", name: "No Proof", kind: "brand", city: "Raleigh", state: "NC", found_from: "https://noproof.test/", channels: { ownsite: "https://noproof.test/" } }],
      candidates: [{ handle: "matchavendor", found_from: "https://www.trianglepopup.com/events", notes: "vendor list" }],
      events: [
        { brand: "Matcha Co", handle: "matchaco", start: "2026-12-12T11:00:00-05:00", end: "2026-12-12T16:00:00-05:00", venue: "Raleigh Iron Works", address: "1101 E Whitaker Mill Rd", city: "Raleigh", state: "NC", source_url: "https://www.trianglepopup.com/events", quote: "Holiday Market at Raleigh Iron Works, Saturday Dec 12, 11am to 4pm, with Matcha Co", validated_by: "sweep", validated_from: "https://www.trianglepopup.com/events" },
        { brand: "Matcha Co", handle: "matchaco", start: "2026-12-13T11:00:00-05:00", venue: "Fenton", city: "Cary", state: "NC", source_url: "https://fenton.test/events", quote: "Matcha Co at Fenton this weekend", validated_by: "sweep", validated_from: "https://fenton.test/events" },
        { brand: "No State", start: "2026-12-14T11:00:00-05:00", city: "Raleigh", quote: "Dec 14", source_url: "https://x.test/" },
      ],
    }));
    const logs = [];
    const { summary, run } = await runApply(file, { now: NOW, geocoder, lockRoot: sb.dir, log: (m) => logs.push(m), wait: { maxMs: 30, stepMs: 10 } });
    assert.ok(logs.some((l) => /waiting for the watch run/.test(l)), "it waited for the watch");
    assert.ok(!fs.existsSync(".cache/daily.lock"), "the lock it held is released");
    const roster = JSON.parse(fs.readFileSync("data/roster.json", "utf8"));
    assert.equal(roster.accounts.filter((r) => r.handle === "trianglepopup").length, 1, "no duplicate by handle");
    const tp = roster.accounts.find((r) => r.handle === "trianglepopup");
    assert.equal(tp.kind, "organizer");
    assert.equal(tp.channels.venue_page.url, "https://www.trianglepopup.com/events");
    assert.equal(roster.accounts.find((r) => r.handle === "matchaco").channels.linktree.url, "https://linktr.ee/matchaco");
    // Channel types as the file names them, both market pages kept.
    const slr = roster.accounts.find((r) => r.handle === "shoplocalraleigh");
    assert.deepEqual(Object.entries(slr.channels).map(([k, c]) => [k, c.url]), [["market_page", "https://shoplocalraleigh.org/jolly-raleigh-holiday-market-2"], ["market_page#2", "https://shoplocalraleigh.org/holidays-at-the-hollow/"]]);
    // A row with a quoted proof and a source page counts as checked, on the apply's day, with the page as the note; one without does not.
    assert.equal(tp.checked_by_hand, "2026-12-05");
    assert.equal(tp.checked_note, 'sweep --apply: quoted proof on https://www.trianglepopup.com/events: "Triangle Pop-Up presents the Holiday Market, Saturday Dec 12"');
    assert.equal(roster.accounts.find((r) => r.handle === "matchaco").checked_by_hand, "2026-12-05", "proved by its event's quote in the same file");
    assert.match(roster.accounts.find((r) => r.handle === "matchaco").checked_note, /trianglepopup\.com\/events: "Holiday Market at Raleigh Iron Works/);
    assert.equal(roster.accounts.find((r) => r.handle === "noproof").checked_by_hand, undefined, "no quote, no check");
    assert.equal(slr.checked_by_hand, undefined);
    const wl = JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts;
    for (const h of ["trianglepopup", "matchavendor"]) assert.equal(wl.find((a) => a.handle === h)?.status, "candidate", `${h} on the watch list as a candidate`);
    const events = JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;
    const ok = events.find((e) => e.start.startsWith("2026-12-12"));
    assert.equal(ok.validated, true);
    assert.equal(ok.validated_by, "manual");
    assert.equal(ok.via, "sweep");
    assert.equal(ok.validated_from, "https://www.trianglepopup.com/events");
    const weak = events.find((e) => e.start.startsWith("2026-12-13"));
    assert.ok(weak, "a row that fails is written, not dropped");
    assert.equal(weak.validated, false);
    assert.match(weak.hold, /does not print 2026-12-13/);
    assert.deepEqual([summary.written, summary.merged, summary.reproved, summary.unconfirmed, summary.rejected, summary.newAccounts], [1, 0, 0, 1, 1, 3]);
    assert.equal(run.events.find((e) => e.brand === "No State").why, "no state");
    assert.deepEqual(run.events.map((e) => e.result), ["written", "unconfirmed", "rejected"]);
    const day = JSON.parse(fs.readFileSync("data/sweeps/2026-12-05.json", "utf8"));
    assert.equal(day.runs.length, 1);
    const log = fs.readFileSync("data/sweeps/log.md", "utf8");
    assert.match(log, /- 2026-12-05 07:00 ET: triangle; 2 accounts checked, 3 new accounts, 4 new watch-list candidates, events 1 written, 0 merged, 0 reproved, 1 unconfirmed, 1 rejected\n$/);
    // The same file again: nothing changes, and it says so.
    const files = ["data/roster.json", "data/events.json", "data/watchlist.json", "data/sweeps/2026-12-05.json", "data/sweeps/log.md"];
    const snap = () => files.map((f) => fs.readFileSync(f, "utf8"));
    const was = snap();
    const again = await runApply(file, { now: new Date(NOW.getTime() + 3600e3), geocoder, lockRoot: sb.dir, log: () => {}, wait: { maxMs: 30, stepMs: 10 } });
    assert.equal(again.summary.unchanged, true);
    assert.deepEqual(again.run.events.map((e) => e.result), ["reproved", "unconfirmed", "rejected"]);
    assert.equal(again.run.events[0].why, "already on file, nothing new");
    assert.match(again.run.events[1].why, /^matches [0-9a-f]{12} on file/);
    assert.deepEqual(snap(), was, "a second apply of the same file writes nothing");
    assert.match(R.logLine(again.summary), /nothing changed \(already applied\)$/);
    // A daily run holding the lock stops the apply before anything is written.
    fs.writeFileSync(".cache/daily.lock", JSON.stringify({ pid: 2, started: new Date().toISOString() }));
    await assert.rejects(runApply(file, { now: NOW, geocoder, lockRoot: sb.dir, log: () => {}, wait: { maxMs: 30, stepMs: 10 } }), /daily run still holds the lock/);
    assert.equal(JSON.parse(fs.readFileSync("data/sweeps/2026-12-05.json", "utf8")).runs.length, 1);
  } finally { sb.done(); }
});

test("--apply on events already on file: reproved (a note, the finder's provenance kept), merged into the record on file, idempotent", async () => {
  const sb = sandbox();
  try {
    // The finder's reading first: matchaco.test prints Dec 12 at Raleigh Iron Works (validated, via ownsites).
    const roster = { accounts: [] };
    const sources = JSON.parse(fs.readFileSync("data/sources.json", "utf8"));
    R.sync(roster, { watchlist: JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts, sources, now: NOW });
    await runCheck(roster, { metro: "triangle", now: NOW, fetcher: guardFetcher(fakeFetcher()), geocoder, sources, ownsitesState: ".cache/ownsites-state.json", log: () => {} });
    const read = () => JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;
    const finder = read().find((e) => e.start.startsWith("2026-12-12"));
    assert.equal(finder.via, "ownsites");
    const prov = ["via", "validated_by", "validated_from", "validated_quote", "source_url", "source_text", "description", "extracted_by", "first_seen", "last_seen"];
    const was = Object.fromEntries(prov.map((k) => [k, finder[k]]));
    const count = read().length;
    const file = path.join(sb.dir, "apply.json");
    const page = "https://www.trianglepopup.com/events";
    fs.writeFileSync(file, JSON.stringify({ metros: ["triangle"], checked: ["matchaco"], events: [
      // The same pop-up from the market's page (same brand, day and venue): reproved.
      { brand: "Matcha Co", handle: "matchaco", start: "2026-12-12T11:00:00-05:00", end: "2026-12-12T16:00:00-05:00", venue: "Raleigh Iron Works", address: "1101 E Whitaker Mill Rd", city: "Raleigh", state: "NC", source_url: page, quote: "Holiday Market at Raleigh Iron Works, Saturday Dec 12, 11am to 4pm, with Matcha Co", validated_by: "sweep", validated_from: page },
      // The same pop-up under the market's own name at the same street: the writer's rule folds it, so it is merged into the record on file.
      { brand: "Matcha Co", handle: "matchaco", start: "2026-12-12T11:00:00-05:00", venue: "RIW Holiday Market", address: "1101 E Whitaker Mill Rd", city: "Raleigh", state: "NC", source_url: "https://riw.test/market", quote: "RIW Holiday Market, Dec 12, 1101 E Whitaker Mill Rd: Matcha Co", validated_by: "sweep", validated_from: "https://riw.test/market" },
    ] }));
    const opts = { now: NOW, geocoder, lockRoot: sb.dir, log: () => {}, wait: { maxMs: 30, stepMs: 10 } };
    const { summary, run } = await runApply(file, opts);
    assert.deepEqual(run.events.map((e) => [e.result, e.into || e.id]), [["reproved", finder.id], ["merged", finder.id]]);
    assert.deepEqual([summary.written, summary.merged, summary.reproved, summary.unconfirmed, summary.rejected], [0, 1, 1, 0, 0]);
    assert.equal(applyLine(run.events[0]), `  reproved    2026-12-12T11:00:00-05:00 Matcha Co @ Raleigh Iron Works = ${finder.id} (note from ${page})`);
    assert.equal(applyLine(run.events[1]), `  merged      2026-12-12T11:00:00-05:00 Matcha Co @ RIW Holiday Market into ${finder.id} (note from https://riw.test/market)`);
    const after = read();
    assert.equal(after.length, count, "no second record");
    const e = after.find((x) => x.id === finder.id);
    assert.deepEqual(Object.fromEntries(prov.map((k) => [k, e[k]])), was, "the finder's provenance is not overwritten");
    assert.equal(e.validated, true);
    assert.deepEqual(e.reproved, [
      { on: "2026-12-05", source_url: page, quote: "Holiday Market at Raleigh Iron Works, Saturday Dec 12, 11am to 4pm, with Matcha Co" },
      { on: "2026-12-05", source_url: "https://riw.test/market", quote: "RIW Holiday Market, Dec 12, 1101 E Whitaker Mill Rd: Matcha Co" },
    ]);
    // A field that was empty on file is filled; nothing else.
    const r2 = (await import("../ingest/roster.js")).reproof({ ...finder, end: null, price: null }, { ...finder, end: "2026-12-12T16:00:00-05:00", price: "$6", via: "sweep", validated_from: page, description: "other words" }, { quote: "x" }, { day: "2026-12-05" });
    assert.deepEqual(r2.filled, ["end", "price"]);
    assert.equal(r2.patch.via, undefined);
    assert.equal(r2.patch.description, undefined);
    const log1 = fs.readFileSync("data/sweeps/log.md", "utf8");
    assert.match(log1, /events 0 written, 1 merged, 1 reproved, 0 unconfirmed, 0 rejected\n$/);
    // Applied again: nothing changes, and the run says so.
    const files = ["data/roster.json", "data/events.json", "data/sweeps/2026-12-05.json", "data/sweeps/log.md"];
    const snap = files.map((f) => fs.readFileSync(f, "utf8"));
    const again = await runApply(file, opts);
    assert.equal(again.summary.unchanged, true);
    assert.deepEqual(again.run.events.map((x) => [x.result, x.why]), [["reproved", "already on file, nothing new"], ["merged", "already on file, nothing new"]]);
    assert.deepEqual(files.map((f) => fs.readFileSync(f, "utf8")), snap);
    // The sweep file keeps the same counts the output prints.
    const day = JSON.parse(fs.readFileSync("data/sweeps/2026-12-05.json", "utf8")).runs.at(-1);
    assert.deepEqual([day.written, day.merged, day.reproved, day.unconfirmed, day.rejected], [0, 1, 1, 0, 0]);
    assert.deepEqual(day.events.map((x) => x.result), ["reproved", "merged"]);
  } finally { sb.done(); }
});

test("quoteProof: the quoted line must print the day and name the place", () => {
  const ev = { start: "2026-12-12T11:00:00-05:00", venue: "Raleigh Iron Works", address: "1101 E Whitaker Mill Rd" };
  assert.equal(R.quoteProof({ ...ev, quote: "Sat Dec 12, 11-4 at Raleigh Iron Works" }), null);
  assert.equal(R.quoteProof({ ...ev, quote: "12/12 at 1101 E Whitaker Mill Rd" }), null);
  assert.match(R.quoteProof({ ...ev, quote: "This Saturday at Raleigh Iron Works" }), /does not print/);
  assert.match(R.quoteProof({ ...ev, quote: "Dec 12, 11-4" }), /does not name the place/);
  assert.match(R.quoteProof({ ...ev }), /no quoted line/);
  const lf = { venue: "Day Drinkers", start: "2027-01-09T10:00:00-05:00", tz: "America/New_York" };
  assert.equal(R.quoteProof({ ...lf, quote: "01.09.27 greenville, sc pop up @ day drinkers 10am - 2pm" }), null, "01.09.27 is a printed date");
  assert.match(R.quoteProof({ ...lf, quote: "01.10.27 greenville, sc pop up @ day drinkers" }), /does not print/);
  assert.equal(R.quoteProof({ ...lf, start: "2027-01-31T11:00:00-05:00", venue: "Union Market - Dock 5", quote: "01.30.27 - 01.31.27 winter clubhouse union market - dock 5" }), null);
});

// ---- the daily run ----------------------------------------------------------------------------------------------------------------
test("daily: roster-check runs after watch and before ingest, with no model, and its files are committed", () => {
  // right after the watch has stamped the Graph state; only the mentions reader (docs/STORY-MENTIONS.md, which adds mention accounts to the
  // roster) may sit between them
  const between = STEP_NAMES.slice(STEP_NAMES.indexOf("watch") + 1, STEP_NAMES.indexOf("roster-check"));
  assert.ok(STEP_NAMES.indexOf("roster-check") > STEP_NAMES.indexOf("watch"));
  assert.deepEqual(between, ["mentions"]);
  assert.ok(STEP_NAMES.indexOf("roster-check") < STEP_NAMES.indexOf("ingest"));
  assert.ok(COMMIT_PATHS.includes("data/roster.json") && COMMIT_PATHS.includes("data/sweeps"));
  const src = fs.readFileSync(path.join(ROOT, "ingest/daily.js"), "utf8");
  assert.match(src, /"roster-check": \["ingest\/roster\.js", "--check", "all"\]/);
  assert.equal(childEnv({ ANTHROPIC_API_KEY: "k" }).MATCHA_NO_MODEL, "1");
  const roster = fs.readFileSync(path.join(ROOT, "ingest/roster.js"), "utf8") + fs.readFileSync(path.join(ROOT, "ingest/lib/roster.js"), "utf8");
  assert.doesNotMatch(roster, /instagram-graph|llm\.js|askLlm/, "the roster never imports the Graph adapter or the model helper");
});

test("the pull step unions the sweep files instead of stopping on them", () => {
  assert.equal(classify("data/roster.json"), "state");
  assert.equal(stateKind("data/sweeps/2026-12-05.json"), "plain");
  assert.equal(stateKind("data/sweeps/log.md"), "lines");
  assert.equal(classify("data/sweeps/log.md"), "state");
  assert.equal(linesUnion("# h\n- a\n- c\n", "# h\n- a\n- b\n"), "# h\n- a\n- b\n- c\n");
});

void saveRoster;

// ---- placeholders (hyphenated keys) ------------------------------------------------------------------------------------------------
const placeholderRoster = () => ({ accounts: [
  { ...R.newRow({ handle: "mazay-ka-matcha", name: "Mazay ka Matcha", platform: "web", city: "Morrisville", state: "NC", lat: 35.8364, lng: -78.839, how_found: "hand", found_on: "2026-11-22", found_from: "data/sources.json", source_id: "mazay-ka-matcha", status: "active", notes: "handle not proved by a page" }, NOW), from: ["sources"], hand: { date: "2026-12-05", why: "Hayaa Hyder's matcha cart" }, checked_by_hand: "2026-12-05" },
  { ...R.newRow({ handle: "mazaykamatcha", name: "Mazay Ka Matcha", city: "Morrisville", state: "NC", lat: 35.8364, lng: -78.839, how_found: "own site", found_on: "2026-12-05", found_from: "https://mazaykamatcha.com/", notes: "site links the handle" }, NOW), channels: { ownsite: { url: "https://mazaykamatcha.com/", from: "sweep", last_checked: null } }, from: ["sweep"], checked_by_hand: "2026-12-05", checked_note: 'sweep --apply: quoted proof on https://mazaykamatcha.com/: "Mazay Ka Matcha"' },
  { ...R.newRow({ handle: "muni-cafe", name: "Muni Cafe", platform: "web", city: "Seattle", state: "WA", lat: 47.6193, lng: -122.3515, found_on: "2026-11-22", source_id: "muni-cafe", status: "active" }, NOW), channels: { eventbrite: { url: "https://www.eventbrite.com/o/muni-1", last_checked: "2026-12-01T00:00:00Z" } }, from: ["sources"] },
  // Same squashed handle, another account (dropped by the watch): not a proved row, never a merge target.
  { ...R.newRow({ handle: "muni_cafe", name: "Mhiz Janet", status: "dropped", dropped_reason: "no matcha", graph_readable: true }, NOW), from: ["watchlist"] },
  { ...R.newRow({ handle: "drinkmuni", name: "Muni Cafe", city: "Seattle", state: "WA", lat: 47.6193, lng: -122.3515, how_found: "finder", found_on: "2026-12-05", found_from: "https://ma.to/venue/drinkmuni" }, NOW), channels: { mato: { url: "https://ma.to/venue/drinkmuni", slug: "drinkmuni", last_checked: null } }, from: ["sweep"], checked_by_hand: "2026-12-05" },
  // A generic word read through Graph only, with no place: not the Dallas brand of that name.
  { ...R.newRow({ handle: "koicha-dfw", name: "Koicha", platform: "web", city: "Dallas", state: "TX", lat: 32.78, lng: -96.8, source_id: "koicha-dfw", status: "active" }, NOW), from: ["sources"] },
  { ...R.newRow({ handle: "koicha", name: "KOICHA Bubble Tea", status: "candidate", graph_readable: true }, NOW), from: ["watchlist"] },
] });

test("placeholders: a hyphenated key merges into the one proved row its name matches; the rest stay, marked graph_readable false", () => {
  const roster = placeholderRoster();
  for (const r of roster.accounts) r.metro = R.metroOf(r);
  assert.ok(R.isPlaceholder("mazay-ka-matcha") && !R.isPlaceholder("mazaykamatcha") && !R.isPlaceholder("12.matcha"));
  const res = R.mergePlaceholders(roster, { now: NOW, mark: true });
  assert.deepEqual(res.merged, [{ from: "mazay-ka-matcha", into: "mazaykamatcha", by: "handle" }, { from: "muni-cafe", into: "drinkmuni", by: "name" }]);
  assert.deepEqual(res.marked, ["koicha-dfw"]);
  const keys = roster.accounts.map((r) => r.handle);
  assert.ok(!keys.includes("mazay-ka-matcha") && !keys.includes("muni-cafe"), "merged placeholders are removed");
  assert.ok(keys.includes("muni_cafe"), "the other account is untouched");
  const mz = roster.accounts.find((r) => r.handle === "mazaykamatcha");
  assert.equal(mz.found_on, "2026-11-22", "the earlier found_on");
  assert.equal(mz.how_found, "hand");
  assert.equal(mz.found_from, "data/sources.json");
  assert.match(mz.notes, /site links the handle/);
  assert.match(mz.notes, /handle not proved by a page/);
  assert.match(mz.notes, /also found by: own site/);
  assert.match(mz.notes, /placeholder row mazay-ka-matcha merged in 2026-12-05/);
  assert.equal(mz.checked_by_hand, "2026-12-05");
  assert.equal(mz.hand.why, "Hayaa Hyder's matcha cart");
  assert.equal(mz.source_id, "mazay-ka-matcha");
  assert.deepEqual(mz.merged_keys, ["mazay-ka-matcha"]);
  assert.deepEqual(mz.from, ["sweep", "sources"]);
  const dm = roster.accounts.find((r) => r.handle === "drinkmuni");
  assert.deepEqual(Object.keys(dm.channels).sort(), ["eventbrite", "mato"], "union of channels");
  assert.equal(dm.channels.eventbrite.last_checked, "2026-12-01T00:00:00Z", "a channel keeps its last check");
  assert.equal(dm.checked_by_hand, "2026-12-05");
  const k = roster.accounts.find((r) => r.handle === "koicha-dfw");
  assert.equal(k.graph_readable, false);
  assert.match(k.notes, /no handle proved; key is a placeholder/);
  // Idempotent: a second pass merges and marks nothing.
  assert.deepEqual(R.mergePlaceholders(roster, { now: NOW, mark: true }), { merged: [], ambiguous: [], marked: [] });
  // A later sync of the same source finds the real row through merged_keys and does not seed the placeholder again.
  const s = R.sync(roster, { sources: [{ id: "mazay-ka-matcha", brand: "Mazay ka Matcha", kind: "popup", home_city: "Morrisville", home_state: "NC", active: true }, { id: "muni-cafe", brand: "Muni Cafe", kind: "popup", home_city: "Seattle", home_state: "WA", active: true }], socials: [{ source_id: "muni-cafe", brand: "Muni Cafe", channels: {} }], now: NOW });
  assert.equal(s.added, 0);
  assert.ok(!roster.accounts.some((r) => ["mazay-ka-matcha", "muni-cafe"].includes(r.handle)));
});

test("placeholders, --apply: a proved row merges its placeholder; a proposal keyed by a placeholder takes a channel", async () => {
  const sb = sandbox();
  try {
    const w = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
    w("data/sources.json", [
      { id: "mazay-ka-matcha", brand: "Mazay ka Matcha", kind: "popup", category: "matcha", home_city: "Morrisville", home_state: "NC", instagram: null, active: true, added: "2026-11-22" },
      { id: "balancedaf-wellness", brand: "BalancedAF Wellness", kind: "organizer", category: "matcha", home_city: "Raleigh", home_state: "NC", instagram: null, active: true, added: "2026-11-22" },
    ]);
    w("data/watchlist.json", { updated: null, accounts: [] });
    const file = path.join(sb.dir, "apply.json");
    w(file, { metros: ["triangle"], roster: [
      { handle: "mazaykamatcha", name: "Mazay Ka Matcha", city: "Morrisville", state: "NC", how_found: "own site", found_from: "https://mazaykamatcha.com/", quote: "Mazay Ka Matcha", channels: { ownsite: "https://mazaykamatcha.com/" } },
      { handle: "balancedaf-wellness", channels: { venue_page: "https://balancedaf.test/events" } },
    ] });
    const logs = [];
    const { run } = await runApply(file, { now: NOW, geocoder, lockRoot: sb.dir, log: (m) => logs.push(m), wait: { maxMs: 30, stepMs: 10 } });
    assert.deepEqual(run.roster.placeholders, [{ from: "mazay-ka-matcha", into: "mazaykamatcha", by: "handle" }]);
    assert.ok(logs.some((l) => /placeholder mazay-ka-matcha merged into mazaykamatcha/.test(l)));
    const roster = JSON.parse(fs.readFileSync("data/roster.json", "utf8"));
    const keys = roster.accounts.map((r) => r.handle);
    assert.ok(!keys.includes("mazay-ka-matcha"), "the placeholder is gone");
    const mz = roster.accounts.find((r) => r.handle === "mazaykamatcha");
    assert.equal(mz.source_id, "mazay-ka-matcha");
    assert.equal(mz.found_on, "2026-11-22");
    assert.equal(mz.channels.ownsite.url, "https://mazaykamatcha.com/");
    const bw = roster.accounts.find((r) => r.handle === "balancedaf-wellness");
    assert.equal(bw.channels.venue_page.url, "https://balancedaf.test/events", "a placeholder row takes a channel");
    assert.ok(!JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts.some((a) => a.handle === "balancedaf-wellness"), "a placeholder key never joins the watch list");
    // The next apply's sync does not seed the placeholder again.
    const again = await runApply(file, { now: new Date(NOW.getTime() + 3600e3), geocoder, lockRoot: sb.dir, log: () => {}, wait: { maxMs: 30, stepMs: 10 } });
    assert.equal(again.summary.unchanged, true);
    assert.ok(!JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts.some((r) => r.handle === "mazay-ka-matcha"));
  } finally { sb.done(); }
});

test("weeklySeries: an apply event with a weekly rule and no date is a series row, read from the quote, on the brand's own page only", () => {
  const roster = { accounts: [{ handle: "drinkmasmatcha", platform: "instagram", name: "Drink Mas Matcha", channels: { ownsite: { type: "ownsite", url: "https://drinkmasmatcha.com" } } }] };
  const ev = { brand: "Drink Mas Matcha", handle: "drinkmasmatcha", weekly: { weekdays: ["sat"], hours: "9am-1pm" }, venue: "Yorba Linda Farmers Market", address: "5091 Mountain View Ave", city: "Yorba Linda", state: "CA", source_url: "https://drinkmasmatcha.com/location", quote: "Yorba Linda Farmers Market Hours: Every Saturday 9am-1pm Address: 5091 Mountain View Ave, Yorba Linda, CA 92886" };
  const of = (o) => weeklySeries({ ...ev, ...o }, { roster, now: NOW });
  const { row } = of({});
  assert.deepEqual([row.id, row.weekdays, row.start_time, row.end_time, row.confirmed, row.validated_from], ["drinkmasmatcha-yorba-linda-farmers-market-sat", [6], "09:00", "13:00", "2026-12-05", "https://drinkmasmatcha.com/location"]);
  assert.match(of({ weekly: { weekdays: ["sun"] } }).why, /other weekdays/);
  assert.match(of({ quote: "Every Saturday 9am-1pm" }).why, /does not name the place/);
  assert.match(of({ quote: "Yorba Linda Farmers Market" }).why, /every-week rule/);
  // Mō Matcha and Mori: a round-up or a creator's post says the weekday, not the brand's page
  assert.match(of({ source_url: "https://dfw-roundup.test/matcha" }).why, /brand's own page/);
  assert.match(of({ source_url: "https://www.tiktok.com/@x/video/1" }).why, /brand's own/);
});
