// Shop Local Raleigh's community events calendar (capture lane, 2026-12-01): a GeoDirectory list read by ingest/lib/sites/markets.js geodirCards.
// Fixtures: the real pages read 2026-12-01 (test/fixtures/shoplocalraleigh/), trimmed. On that day no card and no vendor said matcha, so the
// positive cases below add one matcha card and one matcha vendor to copies of the real pages, and say so.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { geodirCards, slugCity, cardDay, vendorPageOf, rosterVendors, discover, MARKETS } from "../ingest/lib/sites/markets.js";
import { htmlToLines } from "../ingest/lib/html.js";

const fx = (n) => fs.readFileSync(new URL(`./fixtures/shoplocalraleigh/${n}`, import.meta.url), "utf8");
const EVENTS = fx("events.html"), JOLLY = fx("jolly-event.html"), VENDORS = fx("jolly-vendors.html");
const NOW = new Date("2026-12-01T22:00:00Z");
const SLR = MARKETS.find((m) => m.id === "shop-local-raleigh");
const JOLLY_URL = "https://shoplocalraleigh.org/events/raleigh-nc/pop-up-market-1/jolly-raleigh-holiday-market-at-raleigh-iron-works-2026/";
const VENDOR_URL = "https://shoplocalraleigh.org/jolly-raleigh-holiday-market-2/";

test("geodirCards: every card of the real list with its title, page, start and end (the one-digit offset fixed), blurb, place and category", () => {
  const cards = geodirCards(EVENTS);
  assert.equal(cards.length, 6);
  const j = cards.find((c) => /Jolly/.test(c.title));
  assert.deepEqual({ ...j, blurb: j.blurb.slice(0, 40) }, {
    title: "Jolly Raleigh Holiday Market at The Exchange Raleigh Presented by 400H", url: JOLLY_URL,
    start: "2026-12-05T11:00:00-05:00", end: "2026-12-05T17:00:00-05:00", blurb: "Celebrate Small Businesses This Holiday ", location: "raleigh-nc", category: "pop-up-market-1",
  });
  assert.equal(cards[0].start, "2026-12-03T19:00:00-05:00");
  assert.ok(cards.every((c) => !Number.isNaN(Date.parse(c.start))));
  assert.equal(cards.filter((c) => /matcha/i.test(c.title + c.blurb)).length, 0, "nothing on the real page says matcha today");
});

test("slugCity, cardDay and the vendor page named by the event's JSON-LD", () => {
  assert.equal(slugCity("raleigh-nc"), "Raleigh");
  assert.equal(slugCity("raleigh-1"), "Raleigh");
  assert.equal(slugCity("chapel-hill"), "Chapel Hill");
  assert.equal(slugCity(null), null);
  assert.deepEqual(cardDay({ start: "2026-12-05T11:00:00-05:00", end: "2026-12-05T17:00:00-05:00" }), { y: 2026, mo: 12, d: 5, time: { start: { h: 11, mi: 0 }, end: { h: 17, mi: 0 } } });
  assert.equal(vendorPageOf(JOLLY, JOLLY_URL), VENDOR_URL);
  assert.equal(vendorPageOf("<html></html>", JOLLY_URL), null);
});

test("the real 2026 vendor list has no matcha vendor: a name alone (Amato by Oh My Cake) is not read as matcha", () => {
  const lines = htmlToLines(VENDORS);
  assert.ok(lines.includes("Amato by Oh My Cake"));
  assert.ok(lines.length > 100);
  assert.deepEqual(rosterVendors(lines), []);
});

const fakeFetcher = (pages) => {
  const asked = [];
  return { asked, get: async (u) => { asked.push(u); return pages[u] != null ? { ok: true, status: 200, text: pages[u] } : u.endsWith("/robots.txt") ? { ok: true, status: 200, text: "User-agent: *\nDisallow: /wp-admin/\n" } : { ok: false, status: 404, text: "" }; } };
};
const run = (pages, existing = []) => discover({ fetcher: fakeFetcher(pages), now: NOW, markets: [SLR], existing, sources: [] });

test("discover on the real pages: the cards are read, the market's vendor page is followed, and nothing is invented", async () => {
  const f = fakeFetcher({ "https://shoplocalraleigh.org/events/": EVENTS, [JOLLY_URL]: JOLLY, [VENDOR_URL]: VENDORS });
  const r = await discover({ fetcher: f, now: NOW, markets: [SLR], existing: [], sources: [] });
  assert.equal(r.items.length, 0);
  assert.equal(r.stats.cards, 6);
  assert.ok(f.asked.includes(VENDOR_URL), "the Jolly Raleigh vendor page is read");
  assert.ok(f.asked.filter((u) => /burning-coal|champagne/.test(u)).length === 0, "event pages are read only for matcha cards and markets");
});

test("discover: a matcha vendor gets the market's own day and hours, a matcha card its own day; known days are skipped (copies of the real pages, edited)", async () => {
  const vendors = VENDORS.replace("<p>Albo Books</p>", "<p>Albo Books</p>\n<p>Kissa Matcha Bar</p>");
  const card = EVENTS.split(/(?=<li class="geodir-post\b)/)[1].replace(/30th Annual Champagne and Sparking Wine Tasting Event at Seaboard Wine/g, "Matcha Pop-Up at Seaboard Wine").replace(/30th-annual-champagne-and-sparking-wine-tasting-event-at-seaboard-wine/g, "matcha-pop-up-at-seaboard-wine");
  const events = EVENTS.replace("</ul>", `${card}</ul>`);
  const r = await run({ "https://shoplocalraleigh.org/events/": events, [JOLLY_URL]: JOLLY, [VENDOR_URL]: vendors });
  const byTitle = Object.fromEntries(r.items.map((i) => [i.hints.title, i.hints]));
  const v = byTitle["Kissa Matcha Bar at Jolly Raleigh Holiday Market at The Exchange Raleigh Presented by 400H"];
  assert.ok(v, Object.keys(byTitle).join(" | "));
  assert.equal(v.start, "2026-12-05T11:00:00-05:00");
  assert.equal(v.end, "2026-12-05T17:00:00-05:00");
  assert.equal(v.city, "Raleigh");
  const c = byTitle["Matcha Pop-Up at Seaboard Wine"];
  assert.ok(c);
  assert.equal(c.start, "2026-12-03T19:00:00-05:00");
  assert.equal(r.items.length, 2, "no other card and no other day");
  // the same matcha card on a day our data already holds for that brand in that city gives nothing
  const known = await run({ "https://shoplocalraleigh.org/events/": events }, [{ brand: "Matcha Pop-Up", city: "Raleigh", start: "2026-12-03T19:00:00-05:00" }]);
  assert.equal(known.items.filter((i) => /Seaboard/.test(i.hints.title)).length, 0);
});

test("the real find of 2026-12-01: Saiko Matcha House on the Holidays at the Hollow vendor list gets that market's day, hours and street", async () => {
  const HOLLOW_URL = "https://shoplocalraleigh.org/events/raleigh-1/shop-local-raleigh-events/holidays-at-the-hollow/";
  const HOLLOW_VENDORS = "https://shoplocalraleigh.org/holidays-at-the-hollow/";
  const r = await run({ "https://shoplocalraleigh.org/events/": EVENTS, [HOLLOW_URL]: fx("hollow-event.html"), [HOLLOW_VENDORS]: fx("hollow-vendors.html"), [JOLLY_URL]: JOLLY, [VENDOR_URL]: VENDORS });
  assert.equal(r.items.length, 1);
  const h = r.items[0].hints;
  assert.equal(h.title, "Saiko Matcha House at Holidays at the Hollow");
  assert.equal(h.start, "2026-12-04T17:00:00-05:00");
  assert.equal(h.end, "2026-12-04T20:30:00-05:00");
  assert.deepEqual([h.venue, h.city, h.state], ["Holidays at the Hollow", "Raleigh", "NC"]);
  assert.match(h.address, /421 N Harrington St/);
  assert.equal(r.items[0].organizer.name, "Saiko Matcha House");
  // a day our data already holds for the brand is not given again
  const again = await run({ "https://shoplocalraleigh.org/events/": EVENTS, [HOLLOW_URL]: fx("hollow-event.html"), [HOLLOW_VENDORS]: fx("hollow-vendors.html") }, [{ brand: "Saiko Matcha House", city: "Raleigh", start: "2026-12-04T17:00:00-05:00" }]);
  assert.equal(again.items.length, 0);
});
