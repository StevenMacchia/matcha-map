// Events outside the US (international lane, rung 4): country on the candidate and the event, no state, the source's own clock.
import test from "node:test";
import assert from "node:assert/strict";
import { extract } from "../ingest/lib/extract.js";
import { readOwnPage } from "../ingest/lib/sites/ownsites.js";
import { vendorEvents } from "../ingest/lib/sites/markets.js";
import { clean, keepEvent, mergeEvents } from "../ingest/lib/write.js";
import { sourceTz } from "../ingest/lib/country.js";
import { summarizeCountries, countryLine } from "../ingest/daily.js";

const now = new Date("2026-11-28T12:00:00Z");
const ukSource = { id: "uk-cup", brand: "Cup of Matcha", home_city: "London", home_state: "", home_country: "GB", instagram: "cupofmatcha", website: "https://cup.example/" };

test("a source abroad: the candidate carries its country, no state, and the clock of the country", () => {
  const raw = { source_url: "https://cup.example/events", text: "Cup of Matcha pop-up at Borough Market, London on Dec 6 from 10am to 4pm", maxAheadDays: 60 };
  const [c] = extract(raw, { source: ukSource, now });
  assert.ok(c, "a candidate");
  assert.equal(c.country, "GB");
  assert.equal(c.state, null);
  assert.equal(c.tz, "Europe/London");
  assert.match(c.start, /^2026-12-06T10:00:00(\+00:00|Z)$/, "10 am London time, which is UTC in December");
});

test("a US source is unchanged: country US, a state, an American zone", () => {
  const raw = { source_url: "https://x.example/", text: "Matcha pop-up at Mueller, Austin, TX on Dec 6 from 10am to 4pm", maxAheadDays: 60 };
  const [c] = extract(raw, { source: { id: "a", brand: "A", home_city: "Austin", home_state: "TX" }, now });
  assert.equal(c.country, "US");
  assert.equal(c.state, "TX");
  assert.equal(c.tz, "America/Chicago");
});

test("the own-site reader tags an item from a source abroad and reads year-less dates on its clock", () => {
  const html = "<html><body><h2>Upcoming Events</h2><p>Dec 6, 10am-4pm: Borough Market, London</p></body></html>";
  const items = readOwnPage(html, ukSource, "https://cup.example/", now);
  assert.equal(items.length, 1);
  assert.equal(items[0].hints.country, "GB");
  const us = readOwnPage(html, { ...ukSource, home_country: undefined, home_state: "NY", home_city: "New York" }, "https://cup.example/", now);
  assert.ok(!us[0].hints, "US items carry no country hint");
});

test("the host-venue adapter takes a market abroad: country, no state, the country's zone", () => {
  const market = { id: "borough", name: "Borough Market", city: "London", country: "GB", address: "8 Southwark St, London SE1 1TL" };
  const [r] = vendorEvents(["Cup of Matcha"], [{ y: 2026, mo: 12, d: 6, time: { start: { h: 10, mi: 0 }, end: { h: 16, mi: 0 } } }], market, "https://boroughmarket.example/");
  assert.equal(r.hints.country, "GB");
  assert.equal(r.hints.state, null);
  assert.match(r.hints.start, /^2026-12-06T10:00:00(\+00:00|Z)$/);
  const [u] = vendorEvents(["A"], [{ y: 2026, mo: 12, d: 6, time: null }], { id: "x", name: "Mueller", city: "Austin", state: "TX" }, "https://x.example/");
  assert.equal(u.hints.state, "TX");
  assert.ok(!("country" in u.hints), "US markets are unchanged");
});

test("sourceTz: the source's own tz, else the country's zone, else the coordinates for a big country", () => {
  assert.equal(sourceTz({ tz: "Europe/Berlin" }, "DE"), "Europe/Berlin");
  assert.equal(sourceTz({}, "NL"), "Europe/Amsterdam");
  assert.equal(sourceTz({ home_lat: 49.28, home_lng: -123.12 }, "CA"), "America/Vancouver");
  assert.equal(sourceTz({}, "CA"), null);
});

test("an event abroad is kept with no state, written with its country, and merged", () => {
  const raw = { source_url: "https://cup.example/events", text: "Cup of Matcha pop-up at Borough Market, London on Dec 6 from 10am to 4pm", maxAheadDays: 60 };
  const [c] = extract(raw, { source: ukSource, now });
  const cand = { ...c, id: undefined, source_id: ukSource.id, brand: ukSource.brand, kind: "popup", category: "matcha", handle: "cupofmatcha", lat: 51.505, lng: -0.09, geocode_source: "nominatim", confidence: "confirmed", description: "matcha" };
  assert.equal(keepEvent({ ...cand, id: "e1" }), true);
  const e = clean(cand);
  assert.equal(e.country, "GB");
  assert.equal(e.state, null);
  const r = mergeEvents([], [cand], { now });
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].country, "GB");
});

test("the daily report counts shops and events per country", () => {
  const events = [{ status: "upcoming", country: "US", city: "A", state: "NC" }, { status: "upcoming", country: "GB", city: "London" }, { status: "past", country: "GB", city: "London" }];
  const shops = [{ verified: true, country: "US" }, { country: "GB" }, { country: "GB", verified: true }, { country: "NL" }];
  const s = summarizeCountries({ events, shops });
  assert.deepEqual(s.GB, { shops: 2, events: 2, upcoming: 1 });
  assert.deepEqual(s.US, { shops: 1, events: 1, upcoming: 1 });
  assert.match(countryLine(s), /^- By country: .*GB shops 2, events 2 \(1 upcoming\)/);
  assert.equal(countryLine({ US: { shops: 5, events: 1, upcoming: 1 } }), "");
});

test("daily-status reads the By country line back", async () => {
  const { parseCountries } = await import("../tools/daily-status.js");
  const line = countryLine({ US: { shops: 3893, events: 713, upcoming: 380 }, GB: { shops: 32, events: 1, upcoming: 1 } });
  assert.deepEqual(parseCountries("x\n" + line + "\ny"), { US: { shops: 3893, events: 713, upcoming: 380 }, GB: { shops: 32, events: 1, upcoming: 1 } });
  assert.deepEqual(parseCountries("no such line"), {});
});

test("Event JSON-LD names the event's own country; a US event still says US", async () => {
  const { eventLd } = await import("../tools/gen-pages.js");
  const base = { id: "abc123def456", title: "Matcha pop-up", start: "2026-12-06T10:00:00+00:00", end: null, tz: "Europe/London", venue: "Borough Market", address: "8 Southwark St", city: "London", lat: 51.5, lng: -0.09, confidence: "confirmed", status: "upcoming" };
  const uk = eventLd({ ...base, country: "GB", zip: "SE1 1TL", state: null }, { brand: "Cup" });
  assert.equal(uk.location.address.addressCountry, "GB");
  assert.equal(uk.location.address.postalCode, "SE1 1TL");
  assert.ok(!("addressRegion" in uk.location.address));
  const us = eventLd({ ...base, state: "NC", city: "Raleigh", zip: "27601" }, { brand: "Cup" });
  assert.equal(us.location.address.addressCountry, "US");
  assert.equal(us.location.address.postalCode, "27601");
});
