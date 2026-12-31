// MATO venue pages: only the venue's own events are read (ingest/adapters/mato.js).
import test from "node:test";
import assert from "node:assert/strict";
import mato, { eventLinks, hostPage } from "../ingest/adapters/mato.js";
const a = (s) => `<a href="/event/${s}">x</a>`;
const page = (name, own, others) => `<meta property="og:title" content="${name}, New York: Events | MATO"><h1>${name}</h1>${own.length ? `<h2>What's on</h2>${own.map(a).join("")}` : ""}<section class="sec"><div><h2>Also happening in New York</h2></div>${others.map(a).join("")}</section><h2>About the place</h2>`;
const ev = (name, description) => `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name, description, startDate: "2027-01-02T21:00:00-05:00", location: { name: "@x, New York, NY" } })}</script>`;
const run = (source, pages) => mato.fetch(source, { now: new Date("2026-12-31T12:00:00Z"), fetcher: { get: async (u) => ({ ok: true, status: 200, text: pages[u.split("/").pop()] }) } });
test("events of other places on a venue page are not the venue's", async () => {
  assert.deepEqual(eventLinks(page("Partea NYC", ["own-one"], ["yalla-nye"])), ["own-one"]);
  const items = await run({ id: "partea-nyc", kind: "popup", brand: "Partea NYC", instagram: "partea.nyc", schedule_url: "https://ma.to/venue/partea.nyc" }, { "partea.nyc": page("Partea NYC", [], ["yalla-nye"]), "yalla-nye": ev("Yalla! NYE Bash", "A dance party.") });
  assert.equal(items.length, 0);
});
test("a brand's own page keeps every event; a host's page only what says matcha or names the brand", async () => {
  const pages = { p: page("Gather", ["wine", "tasting", "tenzo"], []), wine: ev("Let's Gather & Play", "Food and wine."), tasting: ev("Matcha tasting", "Whisk with us."), tenzo: ev("Morning with Tenzo Matcha", "Come by.") };
  const src = { id: "tenzo-matcha", kind: "tea-brand", brand: "Tenzo Matcha", instagram: null, schedule_url: "https://ma.to/venue/gather_les" };
  const get = (s, name) => run(s, { ...pages, [s.schedule_url.split("/").pop()]: page(name, ["wine", "tasting", "tenzo"], []) });
  assert.equal(hostPage(src, "Gather"), true);
  assert.deepEqual((await get(src, "Gather")).map((i) => i.hints.title), ["Matcha tasting", "Morning with Tenzo Matcha"]);
  assert.equal((await get({ ...src, schedule_url: "https://ma.to/venue/tenzomatcha" }, "Tenzo")).length, 3);
});
