// Readers built 2026-12-24: MarketSpread's new page layout and its vendor sitemap, a site's own calendar JSON (Hami Cafe), Shopify ticket
// variants (Kettl), and every printed date of an AllEvents page (Yu-Yubu). The markup is cut down from the pages read that day.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ms, { parseUpcoming, parseVendor, parseEvent } from "../ingest/adapters/marketspread.js";
import * as msite from "../ingest/lib/sites/marketspread.js";
import * as ae from "../ingest/lib/sites/allevents.js";
import gcal, { calendarToRaw } from "../ingest/adapters/gcaljson.js";
import shopify from "../ingest/adapters/shopify.js";
import { roundupSignal } from "../ingest/shops-liveness.js";
import { findDates, parseAddress, refDate } from "../ingest/lib/extract.js";

const NOW = new Date("2026-12-24T15:00:00Z"), BASE = "https://marketspread.com";
const MK = "/market/34419/the-farmers-market-at-lakewood-ranch";
const VENDOR = `<div class="mp-hero__type vp-type"><span>Vendor \u00b7 Sarasota, FL</span></div><h1 class="mp-hero__name" id="vp-name">Kita Matcha</h1>
<div class="vp-next"><a class="vp-next__day" href="${MK}/events/76236/">Sunday, Dec 27</a><ul class="vp-later__list"><li><a href="${MK}/events/103195/">Jan 3</a></li></ul></div>
<ul class="mp-card vp-where"><li class="vp-where__row"><a href="${MK}/events/76236/">The Farmers&#x27; Market at Lakewood Ranch</a></li><li class="vp-where__row"><a href="/market/29168/ranch-nite-wednesday/">Ranch Nite</a><span>No upcoming dates</span></li></ul>
<section class="vp-more-wrap"><a href="/market/1/other/events/9/">other vendor</a></section><footer><a href="https://www.instagram.com/marketspread/">ig</a></footer>`;
const day = (d, vendors) => `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Event","name":"The Farmers' Market at Lakewood Ranch","startDate":"${d}T10:00:00-05:00","endDate":"${d}T14:00:00-05:00","eventStatus":"https://schema.org/EventScheduled","location":{"@type":"Place","name":"The Farmers' Market at Lakewood Ranch","address":{"streetAddress":"1560 Lakefront Drive","addressLocality":"Sarasota","addressRegion":"FL","postalCode":"34240"}}}]}</script><body>${vendors.map((v) => `<a class="me-vrow" href="/vendor/${v}/x/">x</a>`).join("")}</body>`;
const PAGES = {
  [`${BASE}/robots.txt`]: "User-agent: *\nDisallow:\n",
  [`${BASE}/sitemap.xml`]: `<sitemapindex><sitemap><loc>${BASE}/sitemap-vendors.xml</loc></sitemap><sitemap><loc>${BASE}/sitemap-vendors.xml?p=2</loc></sitemap></sitemapindex>`,
  [`${BASE}/sitemap-vendors.xml`]: `<urlset><url><loc>${BASE}/vendor/229354/kita-matcha/</loc></url><url><loc>${BASE}/vendor/1/soap/</loc></url></urlset>`,
  [`${BASE}/sitemap-vendors.xml?p=2`]: `<urlset><url><loc>${BASE}/vendor/202500/uma-matcha/</loc></url></urlset>`,
  [`${BASE}/vendor/229354/kita-matcha/`]: VENDOR,
  [`${BASE}${MK}/events/76236/`]: day("2026-12-27", ["210725", "229354"]),
  [`${BASE}${MK}/events/103195/`]: day("2027-01-03", ["210725"]), // the vendor is not among those attending
};
const fetcher = (pages, asked = []) => ({ asked, get: async (u) => { asked.push(u); return pages[u] !== undefined ? { ok: true, status: 200, text: pages[u] } : { ok: false, status: 404, text: "" }; } });

test("marketspread: the vendor page's booked days, read on their event pages, only where the vendor is listed", async () => {
  assert.deepEqual(parseUpcoming(VENDOR), [`${BASE}${MK}/events/76236/`, `${BASE}${MK}/events/103195/`]);
  assert.deepEqual(parseVendor(VENDOR), { name: "Kita Matcha", city: "Sarasota", state: "FL", handle: null });
  assert.equal(parseEvent(day("2026-12-27", ["1"])).address.address, "1560 Lakefront Drive");
  const got = await ms.fetch({ id: "kita", brand: "Kita Matcha", home_city: "Sarasota", home_state: "FL", schedule_url: `${BASE}/vendor/229354/kita-matcha/products/` }, { fetcher: fetcher(PAGES), now: NOW });
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].hints.start, got[0].hints.end, got[0].hints.venue, got[0].hints.city], ["2026-12-27T10:00:00-05:00", "2026-12-27T14:00:00-05:00", "The Farmers' Market at Lakewood Ranch", "Sarasota"]);
});

test("marketspread site: matcha vendors from the sitemap, kept for a week; a vendor with its own source row is left to the adapter", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ms-")), "v.json"), f = fetcher(PAGES);
  const sources = [{ id: "uma", active: true, schedule_url: `${BASE}/vendor/202500/uma-matcha/products/` }];
  const r = await msite.discover({ fetcher: f, now: NOW, sources, file });
  assert.deepEqual(r.items.map((i) => [i.source_hint.id, i.hints.start]), [["marketspread:kita-matcha", "2026-12-27T10:00:00-05:00"]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).vendors.length, 2);
  assert.ok(!f.asked.includes(`${BASE}/vendor/202500/uma-matcha/`));
  const g = fetcher(PAGES);
  await msite.discover({ fetcher: g, now: new Date("2026-12-26T15:00:00Z"), sources, file });
  assert.ok(!g.asked.some((u) => /sitemap/.test(u)));
});

test("allevents: a listing with several dates gives one event per printed date", async () => {
  const url = "https://allevents.in/chicago/matcha-tasting-with-chef-kyu/4700031302485805";
  const ld = [{ "@type": "Event", name: "Matcha Tasting with Chef KYu", startDate: "2027-01-02", endDate: "2027-01-16", url, location: { "@type": "Place", name: "Yu-Yubu", address: { "@type": "PostalAddress", addressLocality: "Chicago", addressRegion: "IL" } }, organizer: [{ name: "Yu-Yubu" }] }];
  const slot = (l) => `<button class="slot-box slot track" aria-label="Select date" data-slot-label="${l}"></button>`;
  const page = slot("Sat, 02 Jan, 2027 at 10:00 AM") + slot("Sat, 09 Jan, 2027 at 10:00 AM") + slot("Sat, 16 Jan, 2027 at 10:00 AM") + slot("Sat, 16 Jan, 2027 at 10:00 AM");
  assert.equal(ae.slotDates(page).length, 3);
  const pages = { "https://allevents.in/robots.txt": "User-agent: *\n", "https://allevents.in/chicago/matcha": `<script type="application/ld+json">${JSON.stringify(ld)}</script>`, [url]: page };
  const r = await ae.discover({ fetcher: fetcher(pages), now: NOW, only: [{ name: "Chicago", state: "IL", slug: "chicago", pop: 2600000 }], persist: false });
  assert.deepEqual(r.items.map((i) => i.hints.start), ["2027-01-02T10:00:00-06:00", "2027-01-09T10:00:00-06:00", "2027-01-16T10:00:00-06:00"]);
  assert.ok(r.items.every((i) => i.source_url === url && !("spansDays" in i)));
});

test("gcaljson: a site's own calendar JSON (Hami Cafe): name, street with its direction, start and end", () => {
  const src = { id: "hami-cafe", brand: "Hami Cafe", category: "matcha", home_city: "Nashville", home_state: "TN", website: "https://thehamicafe.com", schedule_url: "https://thehamicafe.com/.netlify/functions/calendar-events", adapter: "gcaljson" };
  assert.ok(gcal.matches(src));
  const at = (d, h) => ({ dateTime: `${d}T${h}:00:00-06:00`, timeZone: "America/Chicago" });
  const got = calendarToRaw({ events: [
    { summary: "Midnight Lady x Hami", location: "1205 Linden Ave, Nashville, TN 37212, USA", start: at("2026-12-26", "08"), end: at("2026-12-26", "16") },
    { summary: "The Gulch", location: "601 9th Ave S, Nashville, TN 37203", start: at("2026-12-28", "07"), end: at("2026-12-28", "16") },
    { summary: "Germantown", location: "Modera Germantown, 1420 Adams St, Nashville, TN 37208, USA", start: at("2027-01-01", "07"), end: at("2027-01-01", "16") },
    { summary: "No place yet", start: at("2027-01-02", "07") }, { summary: "Far", location: "1 A St", start: at("2027-03-22", "07") },
  ] }, src, NOW);
  assert.deepEqual(got.map((x) => [x.hints.venue, x.hints.address, x.hints.start]), [["Midnight Lady", "1205 Linden Ave", "2026-12-26T08:00:00-06:00"], ["The Gulch", "601 9th Ave S", "2026-12-28T07:00:00-06:00"], ["Modera Germantown", "1420 Adams St", "2027-01-01T07:00:00-06:00"]]);
});

test("shopify: a class sold by the day, each open variant at the address in its text; one class a room a day; no address, no event", async () => {
  const p = (title, body, variants, handle = "c") => ({ title, handle, body_html: `<p>${body}</p>`, product_type: "class", tags: ["class"], updated_at: "2026-12-24T08:00:00-05:00", variants: variants.map(([t, available], i) => ({ id: i + 1, title: t, available })) });
  const products = [
    p("Class | Los Angeles: An Introduction to Matcha", "The class will be held at Kettl Los Feliz 4677 Hollywood Blvd, Los Angeles, CA 90027", [["01/02 Sat 10:00am", true], ["12/27 Sun 1:30pm", false], ["03/20 Sat 10:00am", true]], "la"),
    p("Class | Crafting the Perfect Matcha Latte", "The class will be held at 38 Norman Ave Unit B, Brooklyn, NY 11222", [["01/08 Fri 4:00pm", true], ["01/08 Fri 10:00am", true]], "bk"),
    p("Class | Matcha at home", "On a video call.", [["01/08 Fri 10:00am", true]], "zoom"),
    p("Digital Class Voucher", "A matcha class at 38 Norman Ave Unit B, Brooklyn, NY 11222", [["Digital Class Voucher", true]], "v"),
  ];
  const src = { id: "kettl", brand: "Kettl", home_city: "New York", home_state: "NY", schedule_url: "https://kettl.co/products.json?limit=250", adapter: "shopify" };
  const got = await shopify.fetch(src, { fetcher: fetcher({ [src.schedule_url]: JSON.stringify({ products }) }), now: NOW });
  assert.deepEqual(got.map((x) => [x.hints.start, x.hints.city, x.hints.venue]), [["2027-01-02T10:00:00-08:00", "Los Angeles", "Kettl Hollywood Blvd"], ["2027-01-08T10:00:00-05:00", "Brooklyn", "Kettl Norman Ave"]]);
});

test("extract: 01/02 with a leading zero or a weekday is a date, 1/2 of a cup is not; an address keeps its quadrant", () => {
  const ref = refDate(NOW, "America/New_York"), days = (t) => findDates(t, ref).length;
  assert.deepEqual([days("01/02 Sat 10:00am"), days("1/8 Fri 4pm"), days("1/2 cup of oat milk"), days("1/4 matcha, 3/4 milk")], [1, 1, 0, 0]);
  assert.equal(parseAddress("300 Morgan St NE, Atlanta, GA 30312").city, "Atlanta");
  assert.equal(parseAddress("601 9th Ave S, Nashville, TN 37203").address, "601 9th Ave S");
  assert.equal(parseAddress("628 N Ave 64, Los Angeles, CA 90042").address, "628 N Ave 64", "an avenue named by its number");
});

test("a closure line flags a shop only by its whole name and only in the outlet's own state", () => {
  const at = (line, state) => [{ line, state, source: "x" }];
  const answering = "A message on the restaurant\u2019s answering machines said the restaurant was permanently closed.";
  assert.equal(roundupSignal({ name: "In\u00e8s Matcha House", state: "GA" }, at("The machines matcha house closed its doors", "GA")), null);
  assert.equal(roundupSignal({ name: "In\u00e8s", state: "NY" }, at(answering, "GA")), null);
  assert.equal(roundupSignal({ name: "The Cafe", state: "FL" }, at("The owner announced they closed the cafe for good.", "MD")), null);
  assert.equal(roundupSignal({ name: "Cadet Coffee", state: "NY" }, at("Sadly, one year later, Collins has closed Cadet Coffee.", "NY")).kind, "roundup");
});
