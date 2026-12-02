import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tecToRaw, tecSearchUrl, icsCalendarRaws, citykitSlugs, parseCitykitEvent, citykitRaws, matchaOnly, discover } from "../ingest/lib/sites/markets.js";

const now = new Date("2026-12-01T15:00:00Z");
const columbus = { id: "downtown-columbus", kind: "tec", name: "Downtown Columbus Inc", city: "Columbus", state: "OH", address: "", pages: ["https://downtowncolumbus.com"] };

// The Events Calendar REST answer as downtowncolumbus.com served it on 2026-12-01 (search=market, fields trimmed to the ones read).
const tec = JSON.parse(fs.readFileSync(new URL("./fixtures/calendars/tec-downtowncolumbus.json", import.meta.url), "utf8"));

test("the TEC search URL asks the calendar for matcha from today", () => {
  assert.equal(tecSearchUrl("https://downtowncolumbus.com/", now), "https://downtowncolumbus.com/wp-json/tribe/events/v1/events?search=matcha&start_date=2026-12-01&per_page=50");
});

test("a TEC event gives its own day, time, venue and street, entities decoded, the state from the calendar when the venue has none", () => {
  const r = tecToRaw(tec.events[0], columbus, now);
  assert.equal(r.hints.title, "Shuck & Sip: An Oyster Shucking Class by Hank’s");
  assert.equal(r.hints.start, "2026-12-19T13:00:00-05:00");
  assert.equal(r.hints.all_day, false);
  assert.equal(r.hints.venue, "Hank’s Low Country Seafood & Raw Bar");
  assert.equal(r.hints.address, "6 W Gay St, Columbus, OH 43215");
  assert.equal(r.hints.city, "Columbus");
  assert.equal(r.hints.state, "OH");
  // the organizer is not the calendar's own organization, so it is the brand
  assert.equal(r.organizer.name, "Hank’s Low Country Seafood");
});

test("a TEC event the calendar's own organization runs takes its title as the brand; past and far-off events give nothing", () => {
  const own = { ...tec.events[0], title: "Matcha Pop-Up with Kumo Tea", organizer: [{ organizer: "Downtown Columbus, Inc." }] };
  assert.equal(tecToRaw(own, columbus, now).organizer.name, "Matcha Pop-Up with Kumo Tea");
  assert.equal(tecToRaw({ ...own, start_date: "2026-11-20 10:00:00", end_date: "2026-11-20 12:00:00" }, columbus, now), null);
  assert.equal(tecToRaw({ ...own, start_date: "2027-08-20 10:00:00", end_date: "2027-08-20 12:00:00" }, columbus, now), null);
  const allDay = tecToRaw({ ...own, all_day: true, start_date: "2026-12-12 00:00:00", end_date: "2026-12-12 23:59:59" }, columbus, now);
  assert.equal(allDay.hints.all_day, true);
  assert.equal(allDay.hints.end, null);
});

test("an ICS calendar gives its matcha events only (the Durham Central Park feed has none)", () => {
  const ics = fs.readFileSync(new URL("./fixtures/durhamcentralpark.ics", import.meta.url), "utf8");
  const dcp = { id: "dcp", kind: "ics", name: "Durham Central Park", city: "Durham", state: "NC", pages: ["https://durhamcentralpark.org/?post_type=tribe_events&ical=1"] };
  assert.equal(icsCalendarRaws(ics, dcp, now).length, 0);
  // the same feed with one event renamed to a matcha pop-up
  const one = ics.replace("SUMMARY:DFM Winter Market", "SUMMARY:Matcha Pop-Up with Saiko Matcha House");
  const got = icsCalendarRaws(one, dcp, now);
  assert.equal(got.length, 1);
  assert.equal(got[0].hints.start, "2026-12-05T09:00:00-05:00");
  assert.equal(got[0].hints.end, "2026-12-05T12:00:00-05:00");
  assert.equal(got[0].organizer.name, "Matcha Pop-Up with Saiko Matcha House");
});

const fx = (f) => fs.readFileSync(new URL(`./fixtures/calendars/${f}`, import.meta.url), "utf8");

test("a CityKit sitemap gives the /do/ event pages whose slug names matcha (downtownraleigh.org, read 2026-12-01)", () => {
  assert.deepEqual(citykitSlugs(fx("citykit-raleigh-sitemap.xml"), "https://downtownraleigh.org"), [
    "https://downtownraleigh.org/do/frame-x-iris-matcha-pop-up",
    "https://downtownraleigh.org/do/matcha-workshop-with-kiko-cafe",
  ]);
  assert.deepEqual(citykitSlugs(fx("citykit-raleigh-sitemap.xml"), "https://rinoartdistrict.org"), [], "another site's pages are never read");
});

test("a CityKit event page gives its title, day and hours, venue, street and the @handle its text prints (rinoartdistrict.org)", () => {
  const p = parseCitykitEvent(fx("citykit-rino-event.html"), "https://rinoartdistrict.org/do/matchasanya-pop-up-at-point-creative-supplies");
  assert.equal(p.title, "MatchaSanya pop-up at Point Creative Supplies");
  assert.deepEqual(p.days.map((d) => [d.y, d.mo, d.d, d.time.start.h, d.time.end.h]), [[2025, 12, 14, 11, 14]]);
  assert.equal(p.venue, "Point Creative Supplies");
  assert.equal(p.street, "3377 Blake St");
  assert.equal(p.handle, "matcha.sanya");
  assert.equal(p.past, true);
  const rino = { id: "rino", kind: "citykit", name: "RiNo Art District", city: "Denver", state: "CO", pages: ["https://rinoartdistrict.org/visit/events-calendar"] };
  assert.deepEqual(citykitRaws(p, rino, now), [], "a past day gives no event");
  const r = citykitRaws(p, rino, new Date("2025-12-10T12:00:00Z"));
  assert.equal(r.length, 1);
  assert.equal(r[0].hints.start, "2025-12-14T11:00:00-07:00");
  assert.equal(r[0].hints.end, "2025-12-14T14:00:00-07:00");
  assert.equal(r[0].hints.address, "3377 Blake St, Denver, CO");
  assert.equal(r[0].handle, "matcha.sanya");
});

test("the other CityKit template (Location block with a map link) gives the full street address (downtownraleigh.org)", () => {
  const p = parseCitykitEvent(fx("citykit-raleigh-event.html"), "https://downtownraleigh.org/do/matcha-workshop-with-kiko-cafe");
  assert.equal(p.title, "Matcha Workshop with Kiko Cafe");
  assert.deepEqual(p.days.map((d) => [d.y, d.mo, d.d, d.time.start.h, d.time.start.mi, d.time.end.h, d.time.end.mi]), [[2026, 8, 16, 8, 0, 9, 30]]);
  assert.equal(p.venue, "The Bike Library");
  assert.equal(p.address, "600 W Cabarrus St, Raleigh, NC 27603");
  const r = citykitRaws(p, { id: "dra", kind: "citykit", name: "Downtown Raleigh Alliance", city: "Raleigh", state: "NC", pages: ["https://downtownraleigh.org/events"] }, new Date("2026-08-01T12:00:00Z"));
  assert.equal(r[0].hints.start, "2026-08-16T08:00:00-04:00");
  assert.equal(r[0].hints.city, "Raleigh");
  assert.equal(r[0].organizer.name, "Matcha Workshop with Kiko Cafe");
});

test("a market whose text names a matcha vendor gives that vendor on that day; a passing matcha mention gives nothing (real TEC answers, 2026-12-01)", async () => {
  const chicago = JSON.parse(fx("tec-choosechicago-matcha.json")), ponce = JSON.parse(fx("tec-poncecity-matcha.json"));
  const cc = { id: "choose-chicago", kind: "tec", name: "Choose Chicago", city: "Chicago", state: "IL", pages: ["https://www.choosechicago.com"] };
  const pc = { id: "ponce", kind: "tec", name: "Ponce City Market", city: "Atlanta", state: "GA", pages: ["https://poncecitymarket.com"] };
  const fetcher = { noFetch: false, async get(url) {
    if (url.endsWith("/robots.txt")) return { ok: true, status: 200, text: "User-agent: *\nDisallow: /wp-admin/\n" };
    if (url.startsWith("https://www.choosechicago.com/wp-json/")) return { ok: true, status: 200, text: JSON.stringify(chicago) };
    if (url.startsWith("https://poncecitymarket.com/wp-json/")) return { ok: true, status: 200, text: JSON.stringify(ponce) };
    return { ok: false, status: 404, text: "" };
  } };
  const out = await discover({ fetcher, now, sources: [], existing: [], markets: [cc, pc] });
  assert.deepEqual(out.items.map((x) => [x.hints.title, x.hints.start, x.source_hint.brand]), [
    ["Matcha Moo at Wicker Park’s Indoor Farmer’s Market", "2026-12-06T10:00:00-06:00", "Matcha Moo"],
    ["Matcha Moo at Wicker Park’s Indoor Farmer’s Market", "2026-12-13T10:00:00-06:00", "Matcha Moo"],
  ]);
  assert.equal(out.items[0].hints.venue, "Royal Palms Shuffleboard Club");
  assert.ok(out.items.every((x) => x.validation === "finder"), "a community calendar validates its events");
  assert.equal(out.items[0].hints.address, "1750 N. Milwaukee Ave, Chicago, IL 60614");
  // the vendor is a known Chicago source: the events are filed under it, and no candidate is proposed
  const known = [{ id: "matcha-moo-tea", brand: "Matcha Moo Tea", instagram: "matchamootea", home_city: "Chicago", home_state: "IL" }];
  const again = await discover({ fetcher, now, sources: known, existing: [], markets: [cc] });
  assert.equal(again.items[0].source_hint.id, "matcha-moo-tea");
  assert.equal(again.candidates.length, 0);
  // a different brand that also starts with "Matcha" on that day is not taken for Matcha Moo
  const other = await discover({ fetcher, now, sources: known, existing: [{ brand: "Matcha Mama", city: "Chicago", start: "2026-12-06T10:00:00-06:00" }], markets: [cc] });
  assert.equal(other.items.length, 2);
});

test("a dish named in a class is not a vendor", () => {
  const raw = { text: "Gluten Free Asian Flavors. Menu: Pork Dumplings, Sesame Noodles, Matcha Brownies", hints: { title: "Gluten Free Asian Flavors" }, organizer: { name: null } };
  assert.deepEqual(matchaOnly(raw), []);
});

test("discover reads a tec calendar through the fetcher and keeps only new matcha events", async () => {
  const answer = { events: [
    { ...tec.events[0], title: "Holiday Matcha Pop-Up", organizer: [{ organizer: "Kumo Tea" }] },
    tec.events[0],
  ] };
  const fetcher = { noFetch: false, async get(url) {
    if (url.endsWith("/robots.txt")) return { ok: true, status: 200, text: "User-agent: *\nDisallow: /wp-admin/\n" };
    if (url.includes("/wp-json/tribe/events/v1/events?search=matcha")) return { ok: true, status: 200, text: JSON.stringify(answer) };
    return { ok: false, status: 404, text: "" };
  } };
  const out = await discover({ fetcher, now, sources: [], existing: [], markets: [columbus] });
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].hints.title, "Holiday Matcha Pop-Up");
  assert.equal(out.items[0].source_hint.brand, "Kumo Tea");
  assert.equal(out.items[0].source_hint.id, "markets:kumo-tea");
  // the same brand on the same day already in our data: not given again
  const again = await discover({ fetcher, now, sources: [], existing: [{ brand: "Kumo Tea", city: "Columbus", start: "2026-12-19T13:00:00-05:00" }], markets: [columbus] });
  assert.equal(again.items.length, 0);
});

test("a market's dated vendor list gives a matcha vendor that day and hours only (millcityfarmersmarket.org, read 2026-12-01)", async () => {
  const { dayRosters } = await import("../ingest/lib/sites/markets.js");
  const { htmlToLines } = await import("../ingest/lib/html.js");
  const b = dayRosters(htmlToLines(fx("dayroster-millcity.html")), now);
  assert.equal(b.length, 1);
  assert.equal(b[0].heading, "SATURDAY\u2019S VENDORS 12/5");
  assert.deepEqual(b[0].vendors, [{ name: "Caphin Minneapolis", note: "pandan, ube, matcha & more" }]);
  assert.deepEqual(b[0].days.map((d) => [d.y, d.mo, d.d, d.time.start.h, d.time.end.h]), [[2026, 12, 5, 9, 13]]);
  const mill = { id: "mill-city", kind: "dayroster", name: "Mill City Farmers Market", city: "Minneapolis", state: "MN", address: "750 S 2nd St., Minneapolis, MN 55401", pages: ["https://www.millcityfarmersmarket.org/weekly-vendor-list"] };
  const fetcher = { noFetch: false, async get(url) {
    if (url.endsWith("/robots.txt")) return { ok: true, status: 200, text: "User-agent: *\nDisallow: /wp-admin/\n" };
    if (url === mill.pages[0]) return { ok: true, status: 200, text: fx("dayroster-millcity.html") };
    return { ok: false, status: 404, text: "" };
  } };
  const out = await discover({ fetcher, now, sources: [], existing: [], markets: [mill] });
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].hints.start, "2026-12-05T09:00:00-06:00");
  assert.equal(out.items[0].hints.end, "2026-12-05T13:00:00-06:00");
  assert.equal(out.items[0].hints.address, "750 S 2nd St., Minneapolis, MN 55401");
  assert.equal(out.items[0].validation, "finder");
  assert.match(out.items[0].text, /pandan, ube, matcha/);
});

test("weekend blocks each give their own days; a season roster under a list of dates gives nothing (White Lotus, Falls Park)", async () => {
  const { dayRosters } = await import("../ingest/lib/sites/markets.js");
  const { htmlToLines } = await import("../ingest/lib/html.js");
  const wl = dayRosters(htmlToLines(fx("dayroster-whitelotus.html")), new Date("2026-06-01T12:00:00Z"));
  assert.deepEqual(wl.map((b) => [b.heading, b.vendors.map((v) => v.name), b.days.map((d) => `${d.mo}-${d.d}`)]), [
    ["Weekend 3 \u2014 June 20 & 21, 2026", ["Fuel Matcha"], ["6-20", "6-21"]],
    ["Weekend 4 \u2014 June 27 & 28, 2026", ["Fuel Matcha"], ["6-27", "6-28"]],
  ]);
  assert.deepEqual(dayRosters(htmlToLines(fx("dayroster-whitelotus.html")), now), [], "past weekends give nothing");
  assert.deepEqual(dayRosters(htmlToLines(fx("dayroster-fallspark.html")), now), []);
});

test("Localist search answers: a matcha title, or a pop-up sentence naming matcha with its @handle; a body-only mention without a pop-up gives nothing (UT Dallas, Visit Plano)", async () => {
  const { localistRaws, localistSearchUrl } = await import("../ingest/lib/sites/markets.js");
  assert.equal(localistSearchUrl("https://calendar.utdallas.edu/"), "https://calendar.utdallas.edu/api/2/events?keyword=matcha&days=180&pp=50");
  const utd = { id: "utd", kind: "localist", name: "UT Dallas Comet Calendar", city: "Richardson", state: "TX", pages: ["https://calendar.utdallas.edu"] };
  const plano = { id: "plano", kind: "localist", name: "Visit Plano", city: "Plano", state: "TX", pages: ["https://events.visitplano.com"] };
  const u = localistRaws(JSON.parse(fx("localist-utdallas-matcha.json")), utd, new Date("2025-11-01T12:00:00Z"));
  assert.equal(u.length, 1);
  assert.equal(u[0].hints.title, "Matcha Pop-Up at Chess Plaza");
  assert.equal(u[0].hints.start, "2025-11-10T12:00:00-06:00");
  assert.equal(u[0].hints.venue, "Chess Plaza");
  assert.equal(u[0].hints.address, "800 West Campbell Road, Richardson, TX 75080");
  assert.equal(localistRaws(JSON.parse(fx("localist-utdallas-matcha.json")), utd, now).length, 0, "past");
  const p = localistRaws(JSON.parse(fx("localist-visitplano-matcha.json")), plano, new Date("2026-02-01T12:00:00Z"));
  const kept = p.flatMap(matchaOnly);
  assert.deepEqual(kept.map((x) => [x.hints.title, x.handle]), [["Albion Fit - Cha Cha Cup Pop-Up", "chachacup"]]);
  assert.equal(kept[0].hints.address, "7601 Windrose Avenue, Plano, TX 75024");
});

test("a Localist calendar is read through its tag query and its 21-day list pages (robots.txt disallows the full-text search), each event once", async () => {
  const { localistListUrl } = await import("../ingest/lib/sites/markets.js");
  const utd = { id: "utd", kind: "localist", name: "UT Dallas Comet Calendar", city: "Richardson", state: "TX", pages: ["https://calendar.utdallas.edu"] };
  const answer = JSON.parse(fx("localist-utdallas-matcha.json"));
  const asked = [];
  const fetcher = { noFetch: false, async get(url) {
    asked.push(url);
    if (url.endsWith("/robots.txt")) return { ok: true, status: 200, text: "User-agent: *\nDisallow: /*/search\n" };
    if (url.includes("keyword=matcha")) return { ok: true, status: 200, text: JSON.stringify(answer) };
    if (url.includes("/api/2/events?days=21")) return { ok: true, status: 200, text: JSON.stringify({ ...answer, page: { current: 1, total: 1 } }) };
    return { ok: false, status: 404, text: "" };
  } };
  const out = await discover({ fetcher, now: new Date("2025-11-01T12:00:00Z"), sources: [], existing: [], markets: [utd] });
  assert.equal(out.items.length, 1, "the tag answer and the list page carry the same event: kept once");
  assert.equal(out.items[0].validation, "finder");
  assert.ok(asked.includes(localistListUrl("https://calendar.utdallas.edu", 1)));
  assert.ok(!asked.some((u) => u.includes("/search")));
});

test("a market organizer's own market page: its printed days and hours, its place, and a vendor whose own description says it serves matcha (Vibe Artisan Markets, Austin)", async () => {
  const { readEventPage } = await import("../ingest/lib/sites/markets.js");
  const { htmlToLines } = await import("../ingest/lib/html.js");
  const p = readEventPage(htmlToLines(fx("eventpage-vibe-austin.html")), now);
  assert.deepEqual(p.days.map((d) => [d.mo, d.d, d.time.start.h, d.time.end.h]), [[12, 5, 11, 17], [12, 6, 11, 17]], "the date is not read as the hours");
  assert.equal(p.venue, "Distribution Hall");
  assert.equal(p.address, "1500 E 4th St, Austin, TX 78702");
  assert.deepEqual(p.vendors.map((v) => v.name), ["slo burn collective"], "a chocolatier with a matcha fudge flavor is not a matcha vendor");
  const vibe = { id: "vibe", kind: "eventpages", name: "Vibe Artisan Markets", city: "Austin", state: "TX", pages: ["https://vibeartisanmarkets.com/events/"] };
  const fetcher = { noFetch: false, async get(url) {
    if (url.endsWith("/robots.txt")) return { ok: true, status: 200, text: "User-agent: *\nDisallow: /wp-admin/\n" };
    if (url === vibe.pages[0]) return { ok: true, status: 200, text: fx("eventpage-vibe-list.html") };
    if (url === "https://vibeartisanmarkets.com/event/holiday-vibe-market-austin-2/") return { ok: true, status: 200, text: fx("eventpage-vibe-austin.html") };
    return { ok: false, status: 404, text: "" };
  } };
  const out = await discover({ fetcher, now, sources: [], existing: [], markets: [vibe] });
  assert.deepEqual(out.items.map((x) => [x.hints.start, x.hints.end, x.hints.venue, x.hints.city]), [
    ["2026-12-05T11:00:00-06:00", "2026-12-05T17:00:00-06:00", "Distribution Hall", "Austin"],
    ["2026-12-06T11:00:00-06:00", "2026-12-06T17:00:00-06:00", "Distribution Hall", "Austin"],
  ]);
  assert.ok(out.items.every((x) => x.validation === "finder" && /matcha concept/.test(x.text)));
});
