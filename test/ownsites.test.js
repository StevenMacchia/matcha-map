import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as own from "../ingest/lib/sites/ownsites.js";
import { NAMES, SITES } from "../ingest/lib/sites/index.js";
import { SITE_ORDER } from "../ingest/lib/sites/common.js";
import { isPseudoId } from "../ingest/lib/write.js";

const NOW = new Date("2026-11-25T15:00:00Z");
const saiko = { id: "saiko-matcha-house", brand: "Saikō Matcha House", kind: "popup", home_city: "Raleigh", home_state: "NC", website: "https://www.saikomatchahouse.com/", instagram: "saikomatchahouse", active: true };

const PAGE = `<html><body><header><nav><a href="/">Home</a> <a href="/events">Events</a> <a href="/shop">Shop</a></nav></header>
<h1>Saikō Matcha House</h1><p>Ceremonial first-harvest matcha, made in Raleigh.</p>
<h2>Upcoming Events</h2>
<p>Nov 27, 10am-2pm</p><p>MODE, The Village District, 1832 Cameron St, Raleigh</p>
<p>Nov 28, 11am-3pm</p><p>Maeve, The Village District, Raleigh</p>
<h2>About</h2><p>Founded in 2024. Our spring sale ends Dec 31.</p>
<footer>Posted Oct 3 on the journal. Copyright 2026</footer></body></html>`;

const tmpState = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ownsites-")), "state.json");

test("an Upcoming Events block gives one item per dated line, with the venue line and the brand's handle; dates outside the block are not events", () => {
  const items = own.readOwnPage(PAGE, saiko, "https://www.saikomatchahouse.com/", NOW);
  assert.equal(items.length, 2);
  assert.match(items[0].text, /Nov 27, 10am-2pm/);
  assert.match(items[0].text, /MODE, The Village District/);
  assert.match(items[1].text, /Nov 28/);
  assert.match(items[1].text, /Maeve/);
  assert.ok(items.every((i) => i.handle === "saikomatchahouse" && i.source_hint === saiko && i.maxAheadDays === 60));
  assert.ok(!items.some((i) => /Dec 31|Oct 3|Copyright/.test(i.text)));
});

test("a page with no events heading, or a heading with nothing dated under it, gives nothing", () => {
  assert.deepEqual(own.readOwnPage("<h1>Shop</h1><p>Order by Nov 30 for holiday delivery</p>", saiko, "https://x.com/", NOW), []);
  assert.deepEqual(own.readOwnPage("<h2>Upcoming Events</h2><p>Nothing scheduled right now. Follow us for news.</p><h2>About</h2><p>Nov 30 we opened</p>", saiko, "https://x.com/", NOW), []);
});

test("which sites count as a brand's own, and which links lead to an events page", () => {
  assert.equal(own.ownSiteUrl(saiko), "https://www.saikomatchahouse.com/");
  assert.equal(own.ownSiteUrl({ ...saiko, schedule_kind: "website", schedule_url: "https://www.saikomatchahouse.com/" }), null);
  assert.equal(own.ownSiteUrl({ ...saiko, website: "https://linktr.ee/saiko" }), null);
  assert.equal(own.ownSiteUrl({ ...saiko, website: "https://www.instagram.com/saiko/" }), null);
  assert.equal(own.ownSiteUrl({ ...saiko, active: false }), null);
  assert.equal(own.ownSiteUrl({ ...saiko, website: null }), null);
  for (const u of ["https://beacons.ai/x", "http://hoo.be/x", "https://forms.gle/abc", "https://maps.app.goo.gl/abc", "https://order.toasttab.com/x", "https://www.eventbrite.com/o/x", "https://venmo.com/u/x", "https://a.co/d/x", "ftp://brand.com/", "not a url"]) assert.equal(own.siteUrl(u), null, u);
  assert.equal(own.siteUrl("http://www.rockysmatcha.com"), "http://www.rockysmatcha.com/");
  assert.equal(own.siteUrl("https://caffeine-depot.square.site/"), "https://caffeine-depot.square.site/"); // a Square Online store is the brand's own
  assert.deepEqual(own.eventLinks(PAGE, "https://www.saikomatchahouse.com/"), ["https://www.saikomatchahouse.com/events"]);
  assert.deepEqual(own.eventLinks('<a href="https://other.com/events">Events</a><a href="/logo.png">Events</a>', "https://x.com/"), []);
});

const WL = [
  { handle: "rockysmatcha", status: "watching", source_id: "rockys-matcha", website: "http://www.rockysmatcha.com", name: "rocky's matcha" },
  { handle: "matelnabakes", status: "watching", source_id: null, website: "https://www.matelnabakes.com/bunbarrental", name: "Marris & Melissa | Matelna Bakes 🇵🇭" },
  { handle: "silhouette.coffee", status: "watching", source_id: null, website: "https://linktr.ee/silhouettecoffee", name: "SILHOUETTE COFFEE" },
  { handle: "durhamfarmersmarket", status: "watching", source_id: null, website: "https://durhamfarmersmarket.com/", role: "host", city: "Durham", state: "NC" },
  { handle: "saikomatchahouse", status: "watching", source_id: "saiko-matcha-house", website: "https://www.saikomatchahouse.com/" },
  { handle: "gone", status: "dropped", source_id: null, website: "https://gonebrand.com/" },
  { handle: "cand", status: "candidate", source_id: null, website: "https://candbrand.com/" },
  { handle: "twin", status: "watching", source_id: null, website: "https://www.saikomatchahouse.com/pages/x" },
];
const SOURCES = [
  saiko,
  { id: "rockys-matcha", brand: "rocky's matcha", home_city: "Los Angeles", home_state: "CA", website: "https://rockysmatcha.com/", instagram: "rockysmatcha", active: true },
  { id: "read-already", brand: "Read Already", website: "https://readalready.com/", schedule_url: "https://www.readalready.com/events", schedule_kind: "website", active: true },
  { id: "on-mato", brand: "On Mato", website: "https://onmato.com/", schedule_url: "https://ma.to/venue/on-mato", schedule_kind: "website", adapter: "mato", active: true },
  { id: "off", brand: "Off", website: "https://offbrand.com/", active: false },
  { id: "linkpage", brand: "Link Page", website: "https://linktr.ee/linkpage", active: true },
];

test("candidates: sources and watching accounts with a site of their own, one entry per host, hosts other adapters read and host accounts left out", () => {
  const list = own.candidates({ sources: SOURCES, watchlist: WL });
  const hosts = list.map((c) => c.host);
  assert.deepEqual(hosts, ["saikomatchahouse.com", "rockysmatcha.com", "onmato.com", "matelnabakes.com"]);
  assert.equal(list[0].source, saiko); // the source record wins over the watch-list copy of the same host
  assert.equal(list[1].from, "source");
  const pseudo = list[3];
  assert.equal(pseudo.from, "watchlist");
  assert.equal(pseudo.source.id, "ownsites:matelnabakes");
  assert.equal(pseudo.source.brand, "Matelna Bakes"); // the segment of the profile name that names the brand, emoji gone
  assert.equal(pseudo.source.instagram, "matelnabakes");
  assert.ok(isPseudoId(pseudo.source.id) && SITE_ORDER.includes("ownsites"), "ownsites finds are pseudo-source finds for the writer");
  assert.equal(own.brandName({ handle: "h", name: "Jane | matcha cart" }), "matcha cart");
  assert.equal(own.brandName({ handle: "h", name: "🍵🍵" }), "h");
  assert.deepEqual(own.candidates({ sources: [], watchlist: [] }), []);
});

test("plan: the longest-unread hosts first, never more than the cap, and nothing fetched or written", () => {
  const stateFile = tmpState();
  fs.writeFileSync(stateFile, JSON.stringify({ hosts: { "saikomatchahouse.com": { read: "2026-11-20T00:00:00Z" }, "rockysmatcha.com": { read: "2026-11-24T00:00:00Z" } } }));
  const p = own.plan({ sources: SOURCES, watchlist: WL, stateFile, perRun: 3, now: NOW });
  assert.equal(p.qualify, 4);
  assert.deepEqual(p.batch.map((c) => c.host), ["matelnabakes.com", "onmato.com", "saikomatchahouse.com"]); // never read (alphabetical), then the oldest read
  assert.equal(p.pagesMax, 3 * (own.PAGES_PER_HOST + 1));
  assert.equal(p.neverRead, 2);
  assert.match(own.planLines(p)[0], /4 hosts qualify .*3 this run \(cap 3\), at most 15 fetches/);
  assert.equal(own.plan({ sources: SOURCES, watchlist: WL, stateFile, env: { OWNSITES_HOSTS_PER_RUN: "1" } }).batch.length, 1);
  // A host read in the last 72 hours waits, however short the batch: rockysmatcha.com (read Nov 24) is not in a Nov 25 plan of 4.
  assert.deepEqual(own.plan({ sources: SOURCES, watchlist: WL, stateFile, perRun: 4, now: NOW }).batch.map((c) => c.host), ["matelnabakes.com", "onmato.com", "saikomatchahouse.com"]);
  assert.equal(own.plan({ sources: SOURCES, watchlist: WL, stateFile, perRun: 4, now: NOW, minAgeHours: 0 }).batch.length, 4);
  assert.equal(JSON.parse(fs.readFileSync(stateFile, "utf8")).hosts["matelnabakes.com"], undefined, "a plan writes no state");
});

test("discover reads the home page and the events page it links, honours robots.txt, records the read per host, and registers as a site", async () => {
  const pages = {
    "https://www.saikomatchahouse.com/robots.txt": "User-agent: *\nAllow: /\n",
    "https://www.saikomatchahouse.com/": `<a href="/events">Events</a><p>Welcome</p>`,
    "https://www.saikomatchahouse.com/events": PAGE,
  };
  const asked = [];
  const fetcher = { get: async (u) => { asked.push(u); return pages[u] != null ? { ok: true, status: 200, text: pages[u] } : { ok: false, status: 404, text: "" }; } };
  const stateFile = tmpState();
  const out = await own.discover({ fetcher, sources: [saiko, { ...saiko, id: "x", website: "https://linktr.ee/x" }], watchlist: [], now: NOW, stateFile });
  assert.equal(out.items.length, 2);
  assert.equal(out.stats.hosts, 1);
  assert.equal(out.stats.qualify, 1);
  assert.deepEqual(asked, ["https://www.saikomatchahouse.com/robots.txt", "https://www.saikomatchahouse.com/", "https://www.saikomatchahouse.com/events"]);
  const st = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  assert.equal(st.hosts["saikomatchahouse.com"].read, NOW.toISOString());
  assert.equal(st.hosts["saikomatchahouse.com"].pages, 2);
  assert.equal(st.hosts["saikomatchahouse.com"].items, 2);
  // The next run passes over the host just read when another is waiting, and a host that answers 404 is still stamped as read.
  const two = await own.discover({ fetcher, sources: [saiko, { ...saiko, id: "y", website: "https://nothing-here.test/" }], watchlist: [], now: new Date("2026-11-26T15:00:00Z"), stateFile, perRun: 1, minAgeHours: 0 });
  assert.equal(two.stats.hosts, 1);
  assert.equal(JSON.parse(fs.readFileSync(stateFile, "utf8")).hosts["nothing-here.test"].status, 404);
  const closed = await own.discover({ fetcher: { get: async (u) => (/robots/.test(u) ? { ok: true, status: 200, text: "User-agent: *\nDisallow: /\n" } : { ok: true, status: 200, text: PAGE }) }, sources: [saiko], watchlist: [], now: NOW, stateFile: tmpState() });
  assert.equal(closed.items.length, 0);
  assert.equal(closed.stats.skippedHosts.length, 1);
  const none = await own.discover({ fetcher, sources: [], watchlist: [], now: NOW, stateFile: tmpState() });
  assert.ok(none.stats.skipped);
  assert.ok(NAMES.includes("ownsites") && SITES.find((s) => s.name === "ownsites").plan, "registered, with a plan for --plan");
});

test("a brand site's own calendar JSON: each stop with its printed start, end and place; cancelled, private, placeless and far entries left out (Hami Cafe, 2026-12-24)", async () => {
  const hami = { id: "hami-cafe", brand: "Hami Cafe", kind: "popup", home_city: "Nashville", home_state: "TN", website: "https://thehamicafe.com", instagram: "thehamicafe", active: true, calendar_url: "https://thehamicafe.com/.netlify/functions/calendar-events" };
  const at = (d, h) => ({ dateTime: `${d}T${h}:00:00-06:00`, timeZone: "America/Chicago" });
  const json = JSON.stringify({ events: [
    { id: "a", summary: "Midnight Lady x Hami", location: "1205 Linden Ave, Nashville, TN 37212, USA", start: at("2026-12-26", "08"), end: at("2026-12-26", "16") },
    { id: "b", summary: "The Gulch", location: "601 9th Ave S, Nashville, TN 37203", start: at("2026-12-28", "07"), end: at("2026-12-28", "16") },
    { id: "c", summary: "Germantown", location: "Modera Germantown, 1420 Adams St, Nashville, TN 37208, USA", start: { dateTime: "2027-01-01T13:00:00Z" }, end: { dateTime: "2027-01-01T22:00:00Z" } },
    { id: "d", summary: "Private event", location: "1 Main St, Nashville, TN 37203", start: at("2026-12-29", "07") },
    { id: "e", summary: "The Gulch", location: "601 9th Ave S, Nashville, TN 37203", start: at("2027-03-22", "07") },
    { id: "f", summary: "Somewhere", start: at("2026-12-30", "07") },
    { id: "g", summary: "The Gulch", status: "cancelled", location: "601 9th Ave S, Nashville, TN 37203", start: at("2026-12-31", "07") },
  ] });
  const now = new Date("2026-12-24T12:00:00Z");
  const items = own.readCalendarJson(json, hami, hami.calendar_url, now);
  assert.deepEqual(items.map((i) => [i.hints.title, i.hints.venue, i.hints.address, i.hints.start, i.hints.end]), [
    ["Midnight Lady x Hami", "1205 Linden Ave", "1205 Linden Ave", "2026-12-26T08:00:00-06:00", "2026-12-26T16:00:00-06:00"],
    ["Hami Cafe at The Gulch", "The Gulch", "601 9th Ave S", "2026-12-28T07:00:00-06:00", "2026-12-28T16:00:00-06:00"],
    ["Hami Cafe at Germantown", "Modera Germantown", "1420 Adams St", "2027-01-01T07:00:00-06:00", "2027-01-01T16:00:00-06:00"],
  ]);
  assert.deepEqual(own.readCalendarJson("<html>", hami, hami.calendar_url, now), []);
  // only an address on the brand's own host, and only when robots.txt allows the path
  assert.equal(own.calendarUrl({ ...hami, calendar_url: "https://calendar.google.com/x.json" }, "thehamicafe.com"), null);
  const run = async (robots) => {
    const asked = [];
    const fetcher = { get: async (u) => { asked.push(u); return /robots/.test(u) ? { ok: true, status: 200, text: robots } : u === hami.calendar_url ? { ok: true, status: 200, text: json } : { ok: true, status: 200, text: "<p>hami</p>" }; } };
    const out = await own.discover({ fetcher, sources: [hami], watchlist: [], now, stateFile: tmpState() });
    return { n: out.items.length, asked: asked.includes(hami.calendar_url) };
  };
  assert.deepEqual(await run("User-agent: *\nAllow: /\n"), { n: 3, asked: true });
  assert.deepEqual(await run("User-agent: *\nDisallow: /.netlify/\n"), { n: 0, asked: false });
});

test("discover writes a weekly stand on the brand's own page to the series file, once, and never on a dry run", async () => {
  const ruma = { id: "ruma-latte", brand: "Ruma Latte", kind: "popup", home_city: "Tustin", home_state: "CA", website: "https://rumalatte.com/", instagram: "rumalatte", active: true };
  const html = "<h1>Premium Matcha</h1><h2>Upcoming Events</h2><p>OLD TOWN TUSTIN FARMERS MARKET</p><p>SATURDAYS 9AM - 1PM</p><p>245 El Camino Real, Tustin, CA 92780</p>";
  const fetcher = { get: async (u) => (/robots/.test(u) ? { ok: true, status: 200, text: "User-agent: *\nAllow: /\n" } : { ok: true, status: 200, text: html }) };
  const stateFile = tmpState(), seriesFile = path.join(path.dirname(stateFile), "series.json");
  fs.writeFileSync(seriesFile, JSON.stringify({ series: [] }));
  const run = (o) => own.discover({ fetcher, sources: [ruma], watchlist: [], now: new Date("2026-12-24T15:00:00Z"), stateFile, seriesFile, minAgeHours: 0, ...o });
  const dry = await run({ persist: false });
  assert.equal(dry.weekly.length, 1);
  assert.equal(dry.items.length, 0, "no date is printed, so no event");
  assert.equal(own.readSeries(seriesFile).length, 0);
  await run();
  const [row] = own.readSeries(seriesFile);
  assert.deepEqual([row.id, row.weekdays, row.start_time, row.venue, row.address, row.city], ["ruma-latte-old-town-tustin-farmers-market-sat", [6], "09:00", "Old Town Tustin Farmers Market", "245 El Camino Real", "Tustin"]);
  assert.deepEqual(row.menu, ["matcha"], "the page says matcha, the brand does not");
  assert.equal((await run()).weekly.length, 0);
  assert.equal(own.readSeries(seriesFile).length, 1);
});

test("dates written 01.09.27 on a US brand's page are read (Littlefoot Matcha, 2027-01-01)", () => {
  const src = { id: "littlefoot", brand: "Littlefoot Matcha", home_city: "Raleigh", home_state: "NC" }, at = new Date("2027-01-01T12:00:00Z");
  const html = ["pop ups & events", "01.09.27", "greenville, sc", "pop up @ day drinkers", "10am - 2pm", "2903 old buncombe rd", "02.13.27", "north bethesda, md", "pop up @ filo cafe", "11am - 2pm"].map((l) => `<p>${l}</p>`).join("");
  const url = "https://littlefootmatcha.com/pages/find-us";
  const got = own.readOwnPage(html, src, url, at).map((i) => i.text);
  assert.equal(got.length, 2);
  assert.match(got[0], /1\/0?9\/2027.*day drinkers.*10am - 2pm/i);
  assert.match(got[1], /0?2\/13\/2027.*filo cafe/i);
  assert.equal(own.readOwnPage(html, { ...src, home_country: "GB" }, url, at).length, 0, "day and month order is not known abroad");
  assert.equal(own.readOwnPage("<p>app v1.2.26 updated 10am</p><p>file 192.1.2.26 10am</p>", src, url, at).length, 0);
});
