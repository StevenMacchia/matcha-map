// Two listing pages that print a date which is not the event's: a fair's old vendor list under next year's dates, and a market day that
// carries the end of the whole season (ingest/lib/sites/markets.js, 2026-12-31).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as markets from "../ingest/lib/sites/markets.js";

const page = (roster) => `<html><head><title>Renegade Craft — Seattle Spring</title></head><body>
<div>05/22/2027 11:00 am</div><div>05/22/2027 5:00 pm</div>
<p>Renegade Craft @,</p><p>Hangar 30 @ Magnuson Park,</p><p>6310 NE 74th St.,</p><p>Seattle, WA 98115</p>
<h3 class="section-title black dark-bg">${roster}</h3><h4 class="artist-title">VALE MATCHA AND COFFEE</h4></body></html>`;
const run = (html) => {
  const url = "https://www.renegadecraft.com/event/seattle-spring/";
  const pages = { "https://www.renegadecraft.com/robots.txt": "", "https://www.renegadecraft.com/": `<a href="${url}">x</a>`, [url]: html };
  const fetcher = { seen: [], noFetch: false, get: async (u) => (u in pages ? { ok: true, status: 200, text: pages[u], url: u } : { ok: false, status: 404, text: "", url: u }) };
  return markets.discover({ fetcher, now: new Date("2027-01-01T12:00:00Z"), sources: [], existing: [], markets: [{ id: "renegade", name: "Renegade Craft Fair", city: "Chicago", state: "IL", address: "", pages: ["https://www.renegadecraft.com/"] }] });
};

test("a fair's vendor list counts only for the year it is headed with", async () => {
  assert.equal((await run(page("2026 Roster"))).items.length, 0);
  assert.equal((await run(page("2027 Roster"))).items.length, 1);
  assert.equal((await run(page("Our makers"))).items.length, 1, "a list with no year is read as before");
});

test("one day of a weekly market ends that day, not at the end of the season", () => {
  const fx = JSON.parse(fs.readFileSync(new URL("./fixtures/calendars/tec-choosechicago-matcha.json", import.meta.url), "utf8"));
  const ev = fx.events[0], chicago = { id: "choose-chicago", kind: "tec", name: "Choose Chicago", city: "Chicago", state: "IL", address: "", pages: ["https://www.choosechicago.com"] };
  const now = new Date("2026-12-02T12:00:00Z");
  const one = markets.tecToRaw(ev, chicago, now);
  assert.equal(one.hints.start, "2026-12-06T10:00:00-06:00");
  assert.equal(one.hints.end, "2026-12-06T18:00:00-06:00");
  // a real run of several days, its address without a day, keeps its end
  assert.equal(markets.tecToRaw({ ...ev, url: "https://www.choosechicago.com/event/fest/", end_date: "2026-12-08 18:00:00" }, chicago, now).hints.end, "2026-12-08T18:00:00-06:00");
});
