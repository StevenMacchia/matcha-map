import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadRegulars, liveRegulars, daysText, whenText, regularsOfCity, regularsOfBrand, regularsHtml, notYetDated } from "../tools/regulars.js";
import { loadCities, buildSite } from "../tools/gen-pages.js";

const ROW = { brand: "Brand <b>", handle: "brand.x", weekdays: [6], start_time: "09:00", end_time: "13:00", venue: "Town Market", city: "Raleigh", state: "NC", source_url: "https://www.instagram.com/brand.x/", read: "2027-01-02" };

test("data/regulars.json: every row names a brand, its own Instagram, its days, a place and a city page that exists", () => {
  const rows = loadRegulars("."), pages = new Set(loadCities(".").map((c) => `${c.name}|${c.state}`));
  assert.ok(rows.length > 0);
  for (const r of rows) {
    assert.ok(r.brand && r.handle && r.venue && r.city && r.state, JSON.stringify(r));
    assert.match(r.source_url, /^https:\/\/www\.instagram\.com\//);
    assert.match(r.read, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.weekdays.length && r.weekdays.every((d) => d >= 0 && d <= 6));
    for (const t of [r.start_time, r.end_time]) assert.ok(!t || /^\d\d:\d\d$/.test(t));
    assert.ok(pages.has(`${r.page || r.city}|${r.state}`), `${r.brand}: no page for ${r.page || r.city}, ${r.state}`);
  }
});

test("a stale or ended regular is not shown", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  assert.equal(liveRegulars([ROW, { ...ROW, read: "2026-11-01" }, { ...ROW, until: "2027-01-09" }, { ...ROW, until: "2027-01-10" }], now).length, 2);
});

test("days and hours in words", () => {
  assert.equal(daysText([6]), "Saturdays");
  assert.equal(daysText([6, 0]), "Saturdays and Sundays");
  assert.equal(daysText([2, 3, 4, 5, 6]), "Tuesdays to Saturdays");
  assert.equal(daysText([1, 3, 5]), "Mondays, Wednesdays and Fridays");
  assert.equal(whenText(ROW), "Saturdays · 9 AM to 1 PM");
  assert.equal(whenText({ ...ROW, start_time: "07:30", from: "2027-01-14", until: "2027-02-28" }, "2027-01-02"), "Saturdays · 7:30 AM to 1 PM, Jan 14 to Feb 28");
});

test("the section says it is not confirmed, escapes what it prints, and links no event page and no map pin", () => {
  const html = regularsHtml([ROW], { now: "2027-01-02T12:00:00Z", brandHref: (h) => `/brand/${h}/` });
  assert.match(html, /Usually here, not confirmed/);
  assert.match(html, /check before you go/);
  assert.match(html, /Brand &lt;b&gt;/);
  assert.doesNotMatch(html, /\/e\/|\?event=|application\/ld\+json/);
  assert.equal(regularsHtml([], { now: "2027-01-02" }), "");
  assert.equal(regularsOfCity([ROW, { ...ROW, city: "Apex", page: "Raleigh" }], { name: "Raleigh", state: "NC" }).length, 2);
  assert.equal(regularsOfBrand([ROW], "Brand.X").length, 1);
});

test("a regular whose next date is confirmed is not listed twice; an unconfirmed date or another day leaves it", () => {
  const now = "2027-01-04T12:00:00Z", e = { handle: "brand.x", city: "Raleigh", state: "NC", start: "2027-01-09T09:00:00-05:00", validated: true };
  assert.equal(notYetDated([ROW], [e], now).length, 0);
  assert.equal(notYetDated([ROW], [{ ...e, validated: false }], now).length, 1);
  assert.equal(notYetDated([ROW], [{ ...e, start: "2027-01-10T09:00:00-05:00" }], now).length, 1);
  assert.equal(notYetDated([ROW], [{ ...e, handle: null, venue: "Town Market, north lot" }], now).length, 0);
});

test("a city page lists its regulars apart from its pop-ups: no count, no markup, no index from them", () => {
  const city = loadCities(".").find((c) => c.name === "Raleigh" && c.state === "NC");
  const base = { now: new Date("2027-01-02T12:00:00Z"), generated: "2027-01-02T12:00:00Z", cities: [city], events: [], sources: [], shops: [], watchlist: { accounts: [] }, v2: true };
  const page = (o) => { const m = buildSite(o).files || buildSite(o).pages || buildSite(o); const g = (k) => (m instanceof Map ? m.get(k) : m[k]); return String(g("city/nc/raleigh/index.html") || g("city/nc/raleigh") || ""); };
  const without = page(base), html = page({ ...base, regulars: [ROW] });
  assert.ok(html, "page built");
  assert.match(html, /Usually here, not confirmed/);
  assert.doesNotMatch(without, /Usually here/);
  const head = (h) => h.slice(0, h.indexOf("</head>"));
  assert.equal(head(html), head(without), "title, description, robots and markup are as they were");
});
