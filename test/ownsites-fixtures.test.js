// Four real brand pages, fetched 2026-11-29 and saved with scripts, styles and attributes stripped (test/fixtures/ownsites/), one per shape
// the own-site reader meets: a heading with a standing-day line (HerCafe), a "find us" section of venue cards with hours and dated pop-ups
// (Littlefoot Matcha), a calendar widget that prints each date one token a line (Cafe Monet), and a Shopify page that prints only
// opening hours (Blue Willow Teaspot).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as own from "../ingest/lib/sites/ownsites.js";
import { judge } from "../ingest/lib/quality.js";

const NOW = new Date("2026-11-29T15:00:00Z");
const fx = (n) => fs.readFileSync(new URL(`./fixtures/ownsites/${n}.html`, import.meta.url), "utf8");
const hercafe = { id: "hercafe-kc", brand: "HerCafe", kind: "popup", home_city: "Kansas City", home_state: "MO", website: "https://hercafekc.com/", instagram: "hercafekc", active: true };
const littlefoot = { id: "littlefoot-matcha", brand: "Littlefoot Matcha", kind: "popup", home_city: "Greensboro", home_state: "NC", website: "https://www.littlefootmatcha.com/", instagram: "littlefootmatcha", active: true };
const monet = { id: "ownsites:cafe-monet-studio", brand: "Cafe Monet Art & Clay Studio", kind: "popup", home_city: "", home_state: "", website: "https://cafemonet.org/", instagram: "cafe.monet.studio", active: true };
const bluewillow = { id: "ownsites:bluewillowteaspot", brand: "Blue Willow Teaspot", kind: "popup", home_city: "", home_state: "", website: "https://www.bluewillowtea.com/", instagram: "bluewillowteaspot", active: true };

test("HerCafe home: an 'Upcoming Pop-Ups' heading over a standing-day line gives no dated event and one series lead, none when data/series.json already has it", () => {
  const leads = [];
  const items = own.readOwnPage(fx("hercafekc-home"), hercafe, "https://hercafekc.com/", NOW, { leads, series: [] });
  assert.deepEqual(items, []);
  assert.equal(leads.length, 1);
  assert.equal(leads[0].kind, "series");
  assert.deepEqual(leads[0].weekdays, [6]);
  assert.match(leads[0].evidence, /^Overland Park Farmers Market \| 8am-12pm \| Every Saturday \(weekly on sat;/);
  const known = [];
  own.readOwnPage(fx("hercafekc-home"), hercafe, "https://hercafekc.com/", NOW, { leads: known, series: [{ id: "hercafe-overland-park", source_id: "hercafe-kc", active: true, venue: "Overland Park Farmers Market, Clock Tower Landing", recheck: { url: "https://hercafekc.com", pattern: "Overland Park" } }] });
  assert.deepEqual(known, []);
});

test("Littlefoot find-us: venue cards under a 'find us irl' heading; the two dated pop-ups are items with their address line, the storefronts' weekday hours are not", () => {
  const items = own.readOwnPage(fx("littlefoot-find-us"), littlefoot, "https://littlefootmatcha.com/pages/find-us", NOW);
  assert.equal(items.length, 2);
  assert.match(items[0].text, /small business saturday @ north hills saturday november 28th 10am - 2pm 540 st albans dr/);
  assert.match(items[1].text, /study hall thursday, december 3rd 4-7pm free matcha @ the alumni center/);
  assert.ok(!items.some((i) => /monday - friday|thursday - saturday/.test(i.text)), "opening hours are not events");
  assert.ok(items.every((i) => i.source_hint === littlefoot && i.handle === "littlefootmatcha"));
});

test("Cafe Monet events: a calendar widget prints 'Dec' / '6' / 'Sun' / '2:00 pm' one token a line; the cards come back whole, with title, venue and address, and the quality rule drops them as classes", () => {
  const items = own.readOwnPage(fx("cafemonet-austin-events"), monet, "https://cafemonet.org/austin/events/", NOW);
  assert.ok(items.length >= 6, `${items.length} cards`);
  const set = items.find((i) => /Matcha Set! 12\/06/.test(i.text));
  assert.ok(set, "the Dec 6 card");
  assert.match(set.text, /Dec 6 Sun 2:00 pm - 4:00 pm/);
  assert.match(set.text, /4477 S Lamar Blvd #560, Austin, TX/); // the studio's name repeats under every card and is left to the brand; its street comes along
  assert.ok(!/Get Tickets|\$85/.test(set.text), "buttons and prices are not part of the card");
  assert.ok(items.every((i) => i.source_url === "https://cafemonet.org/austin/events/"));
  // A pottery class that paints a matcha set is not a matcha pop-up: the quality rule keeps it off the map.
  assert.equal(judge({ title: "Matcha Set! 12/06", description: "Come create and decorate your own matcha set! 1 ticket purchase will gain admittance for 1 person.", venue: "Cafe Monet", brand: monet.brand, source_id: monet.id }).keep, false);
});

test("Blue Willow calendar: a Shopify page that prints opening hours and no dated event gives nothing", () => {
  assert.deepEqual(own.readOwnPage(fx("bluewillow-calendar"), bluewillow, "https://www.bluewillowtea.com/pages/calendar", NOW), []);
});

test("map links: the place a Google or Apple Maps link carries travels with a line that names the link's text", () => {
  const html = '<h2>Upcoming Events</h2><p>Dec 6, 10am-2pm</p><p><a href="https://www.google.com/maps/search/?api=1&query=338+Newbury+St+Boston+MA">Trident Booksellers</a></p><p>Dec 7, 11am</p><p><a href="https://maps.apple.com/?q=Boston+Public+Market&ll=42.36,-71.05">Boston Public Market</a></p><h2>About</h2>';
  const maps = own.mapLinks(html);
  assert.deepEqual(maps, [{ text: "Trident Booksellers", place: "338 Newbury St Boston MA" }, { text: "Boston Public Market", place: "Boston Public Market" }]);
  const items = own.readOwnPage(html, littlefoot, "https://x.com/", NOW);
  assert.equal(items[0].text, "Dec 6, 10am-2pm Trident Booksellers, 338 Newbury St Boston MA");
  assert.equal(items[1].text, "Dec 7, 11am Boston Public Market"); // the place is the text itself: nothing appended; the first card's title is not borrowed twice
  assert.deepEqual(own.mapLinks('<a href="https://maps.app.goo.gl/abc">map</a><a href="https://www.google.com/maps/@42.3,-71.0,15z">pin</a>'), [{ text: "map", place: null }, { text: "pin", place: null }]);
});

test("a dated line that carries only a weekday is not an event; weekdays of a recurrence read in series order", () => {
  assert.deepEqual(own.readOwnPage("<h2>Events</h2><p>Saturday 10am-2pm at the market</p><h2>About</h2>", littlefoot, "https://x.com/", NOW), []);
  assert.deepEqual(own.weekdaysOf("Every Saturday and Sunday, Tuesdays too"), [0, 2, 6]);
  assert.equal(own.seriesLead("Sundays 9am-1pm at the farmers market", littlefoot, "https://x.com/pages/find-us", []).weekdays[0], 0);
  assert.equal(own.seriesLead("Every Saturday, see you there", littlefoot, "https://x.com/", []), null, "no time, no lead");
  assert.equal(own.seriesLead("Dec 6 10am-2pm", littlefoot, "https://x.com/", []), null, "a dated line is an event, not a series");
});
