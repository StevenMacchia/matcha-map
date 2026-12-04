// The pop-up roster (docs/ROSTER.md): the schema of data/roster.json, the plan's order, --check on fixture pages, --apply (lock, dedupe,
// validation, sweep log) and the daily step. No network: every read goes through a fake fetcher.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "../ingest/lib/roster.js";
import { runCheck, runApply, guardFetcher, saveRoster } from "../ingest/roster.js";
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
    for (const t of Object.keys(r.channels)) assert.ok(R.CHANNELS.includes(t), `${r.handle} channel ${t}`);
    for (const c of R.readable(r)) assert.ok(!R.forbidden(c.url || c.ics), `${r.handle} ${c.type} ${c.url}`);
    if (r.status === "dropped") assert.ok(r.dropped_reason, `${r.handle} dropped with a reason`);
  }
  const tri = roster.accounts.filter((r) => r.metro === "triangle");
  assert.ok(tri.length >= 60, "the Triangle rows are there");
  assert.ok(tri.every((r) => r.checked_by_hand), "every Triangle row was checked by hand");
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
test("--plan: Triangle first, then the longest unchecked; dropped rows monthly; rows with no readable channel listed apart", () => {
  const row = (handle, metro, status, checked, extra = {}) => ({ ...R.newRow({ handle, status, metro }), metro, channels: { ownsite: { url: `https://${handle}.test/`, last_checked: checked } }, ...extra });
  const roster = { accounts: [
    row("other-new", "atlanta", "active", ago(30)),
    row("other-never", "atlanta", "quiet", null),
    row("other-old", "atlanta", "unreadable", ago(200)),
    row("tri", "triangle", "candidate", ago(25)),
    row("fresh", "triangle", "active", ago(2)),
    row("drop-recent", "atlanta", "dropped", ago(240), { dropped_reason: "x" }),
    row("drop-old", "atlanta", "dropped", ago(800), { dropped_reason: "x" }),
    { ...R.newRow({ handle: "graph-only", status: "active" }), metro: "atlanta", channels: { graph: { readable: true, last_checked: ago(1) } } },
  ] };
  const p = R.plan(roster, { now: NOW });
  assert.deepEqual(p.due.map((r) => r.handle), ["tri", "other-never", "drop-old", "other-old", "other-new"]);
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
      roster: [{ handle: "trianglepopup", name: "Triangle Pop-Up", kind: "organizer", city: "Raleigh", state: "NC", how_found: "market page", channels: { venue_page: "https://www.trianglepopup.com/events", mato: "https://ma.to/venue/trianglepopup" } }, { handle: "@TrianglePopUp", name: "dup" }, { handle: "matchaco", channels: { linktree: "https://linktr.ee/matchaco" } }],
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
    assert.deepEqual([summary.validated, summary.unconfirmed, summary.rejected, summary.newAccounts], [1, 1, 1, 1]);
    assert.equal(run.events.find((e) => e.brand === "No State").why, "no state");
    const day = JSON.parse(fs.readFileSync("data/sweeps/2026-12-05.json", "utf8"));
    assert.equal(day.runs.length, 1);
    const log = fs.readFileSync("data/sweeps/log.md", "utf8");
    assert.match(log, /- 2026-12-05 07:00 ET: triangle; 2 accounts checked, 1 new accounts, 2 new watch-list candidates, events 1 validated and 1 unconfirmed, 1 not writable/);
    // A daily run holding the lock stops the apply before anything is written.
    fs.writeFileSync(".cache/daily.lock", JSON.stringify({ pid: 2, started: new Date().toISOString() }));
    await assert.rejects(runApply(file, { now: NOW, geocoder, lockRoot: sb.dir, log: () => {}, wait: { maxMs: 30, stepMs: 10 } }), /daily run still holds the lock/);
    assert.equal(JSON.parse(fs.readFileSync("data/sweeps/2026-12-05.json", "utf8")).runs.length, 1);
  } finally { sb.done(); }
});

test("quoteProof: the quoted line must print the day and name the place", () => {
  const ev = { start: "2026-12-12T11:00:00-05:00", venue: "Raleigh Iron Works", address: "1101 E Whitaker Mill Rd" };
  assert.equal(R.quoteProof({ ...ev, quote: "Sat Dec 12, 11-4 at Raleigh Iron Works" }), null);
  assert.equal(R.quoteProof({ ...ev, quote: "12/12 at 1101 E Whitaker Mill Rd" }), null);
  assert.match(R.quoteProof({ ...ev, quote: "This Saturday at Raleigh Iron Works" }), /does not print/);
  assert.match(R.quoteProof({ ...ev, quote: "Dec 12, 11-4" }), /does not name the place/);
  assert.match(R.quoteProof({ ...ev }), /no quoted line/);
});

// ---- the daily run ----------------------------------------------------------------------------------------------------------------
test("daily: roster-check runs after watch and before ingest, with no model, and its files are committed", () => {
  assert.ok(STEP_NAMES.indexOf("roster-check") === STEP_NAMES.indexOf("watch") + 1);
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
