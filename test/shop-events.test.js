import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as shop from "../ingest/lib/sites/shop-events.js";
import * as own from "../ingest/lib/sites/ownsites.js";

const NOW = new Date("2026-11-25T15:00:00Z");
const brand = { id: "newbery-st", brand: "Newbery St. Matcha", kind: "popup", home_city: "Boston", home_state: "MA", website: "https://newberyst.com/", instagram: "newberyst", active: true };

// The shape of a real Shopify /products.json (rocky's matcha, read 2026-11-29), with made-up products.
const PRODUCTS = JSON.stringify({ products: [
  { id: 1, title: "Matcha Pop-Up at Trident Booksellers, Dec 6", handle: "pop-up-trident-dec-6", body_html: "<p>Join us Saturday Dec 6 from 10am to 2pm.</p><p>338 Newbury St, Boston</p><p>Free entry, drinks from $6.</p>", published_at: "2026-11-20T10:00:00-05:00", updated_at: "2026-11-21T10:00:00-05:00", product_type: "Event", tags: ["pop-up"], variants: [{ price: "0.00", available: true }] },
  { id: 2, title: "Matcha Tasting Ticket - Dec 13", handle: "tasting-dec-13", body_html: "<p>7pm at our studio, 12 Harrison Ave</p>", published_at: "2026-11-22T10:00:00-05:00", updated_at: "2026-11-22T10:00:00-05:00", product_type: "", tags: [], variants: [] },
  { id: 3, title: "Ceremonial Blend 20g", handle: "ceremonial-20g", body_html: "<p>Harvested May 2026.</p>", published_at: "2026-11-01T10:00:00-05:00", updated_at: "2026-11-25T10:00:00-05:00", product_type: "Matcha", tags: ["matcha"], variants: [] },
  { id: 4, title: "Holiday Pop-Up Dec 20", handle: "old-pop-up", body_html: "", published_at: "2025-12-01T10:00:00-05:00", updated_at: "2025-12-02T10:00:00-05:00", product_type: "Event", tags: [], variants: [] },
  { id: 5, title: "Pop-Up Bundle", handle: "pop-up-bundle", body_html: "<p>Dec 6 pop-up exclusive</p>", published_at: "2026-11-20T10:00:00-05:00", updated_at: "2026-11-20T10:00:00-05:00", product_type: "Bundle", tags: ["pop-up"], variants: [] },
  { id: 6, title: "Whisk Dec 2024 Edition", handle: "whisk", body_html: "", published_at: "2026-11-20T10:00:00-05:00", updated_at: "2026-11-24T10:00:00-05:00", product_type: "Utensil", tags: [], variants: [] },
] });

test("platform: Shopify from its CDN or theme markers, Square Online from its host or editmysite assets, else nothing", () => {
  assert.equal(shop.platform('<link href="//newberyst.com/cdn/shop/t/8/assets/base.css">', "https://newberyst.com/"), "shopify");
  assert.equal(shop.platform('<script>Shopify.theme = {}</script>', "https://x.com/"), "shopify");
  assert.equal(shop.platform("<html></html>", "https://caffeine-depot.square.site/"), "square");
  assert.equal(shop.platform('<script src="https://cdn3.editmysite.com/app/website/js/runtime.js"></script><script>window.APP_URL="https://square.online"</script>', "https://cafe.example/"), "square");
  assert.equal(shop.platform('<script src="https://static.wixstatic.com/x.js"></script>', "https://x.com/"), null);
  assert.equal(shop.productsUrl("https://newberyst.com/pages/about"), "https://newberyst.com/products.json?limit=250");
  assert.ok(shop.isEventsPath("https://x.com/pages/events") && shop.isEventsPath("https://x.com/pop-ups/") && !shop.isEventsPath("https://x.com/pages/find-us"));
});

test("shopify products: a dated event product is an item with its page URL and the body's time and place; no date, no event word, or a stale listing is not", () => {
  const items = shop.shopifyItems(PRODUCTS, brand, "https://newberyst.com/", NOW);
  assert.deepEqual(items.map((i) => i.source_url), ["https://newberyst.com/products/pop-up-trident-dec-6", "https://newberyst.com/products/tasting-dec-13"]);
  assert.match(items[0].text, /^Matcha Pop-Up at Trident Booksellers, Dec 6\. Join us Saturday Dec 6 from 10am to 2pm\. 338 Newbury St, Boston/);
  assert.ok(!/Free entry/.test(items[0].text));
  assert.match(items[1].text, /7pm at our studio, 12 Harrison Ave/);
  assert.ok(items.every((i) => i.source_hint === brand && i.handle === "newberyst" && i.maxAheadDays === 60));
  assert.deepEqual(shop.shopifyItems("not json", brand, "https://newberyst.com/", NOW), []);
  assert.deepEqual(shop.shopifyItems('{"products": "x"}', brand, "https://newberyst.com/", NOW), []);
});

test("a store's events page: every dated, timed line counts, navigation lines and date-only lines do not", () => {
  const page = `<nav><a href="/">Home</a><a href="/pages/events">Events</a></nav><h1>Events</h1>
<div class="card"><h3>Trident Booksellers</h3><p>Dec 6, 10am-2pm</p><p>338 Newbury St</p></div>
<div class="card"><h3>SoWa Winter Festival</h3><p>Dec 13 and 14</p><p>Noon to 6pm, 500 Harrison Ave</p></div>
<p>Last updated Nov 1</p><footer><a href="/pages/events">Events</a></footer>`;
  const items = shop.readEventsPage(page, brand, "https://newberyst.com/pages/events", NOW);
  assert.equal(items.length, 2);
  assert.match(items[0].text, /Trident Booksellers Dec 6, 10am-2pm 338 Newbury St/);
  assert.match(items[1].text, /SoWa Winter Festival Dec 13 and 14 Noon to 6pm, 500 Harrison Ave/);
});

test("ownsites reads a Shopify store's products.json and its linked events page, counts a Square store and reads nothing more from it", async () => {
  const pages = {
    "https://newberyst.com/robots.txt": "User-agent: *\nDisallow: /cart\n",
    "https://newberyst.com/": '<link href="//newberyst.com/cdn/shop/t/8/assets/base.css"><a href="/pages/events">Events</a><p>Welcome</p>',
    "https://newberyst.com/products.json?limit=250": PRODUCTS,
    "https://newberyst.com/pages/events": "<h1>Events</h1><p>Winter market</p><p>Dec 13, 11am-4pm</p><p>500 Harrison Ave, Boston</p>",
    "https://cafe.square.site/robots.txt": "User-agent: *\n",
    "https://cafe.square.site/": '<script src="https://cdn3.editmysite.com/app/website/js/runtime.js"></script>',
  };
  const asked = [];
  const fetcher = { get: async (u) => { asked.push(u); return pages[u] != null ? { ok: true, status: 200, text: pages[u] } : { ok: false, status: 404, text: "" }; } };
  const stateFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shop-")), "state.json");
  const square = { id: "cafe", brand: "Cafe", website: "https://cafe.square.site/", active: true, home_city: "Austin", home_state: "TX" };
  const out = await own.discover({ fetcher, sources: [brand, square], watchlist: [], now: NOW, stateFile, beaconsSites: {} });
  assert.deepEqual(asked, ["https://cafe.square.site/robots.txt", "https://cafe.square.site/", "https://newberyst.com/robots.txt", "https://newberyst.com/", "https://newberyst.com/products.json?limit=250", "https://newberyst.com/pages/events"]); // never-read hosts in name order
  assert.equal(out.stats.shopify, 1);
  assert.equal(out.stats.square, 1);
  assert.equal(out.stats.products, 2);
  assert.equal(out.items.length, 3);
  assert.match(out.items[2].text, /Winter market Dec 13, 11am-4pm 500 Harrison Ave, Boston/);
  const st = JSON.parse(fs.readFileSync(stateFile, "utf8")).hosts;
  assert.equal(st["newberyst.com"].platform, "shopify");
  assert.equal(st["newberyst.com"].products, 2);
  assert.equal(st["cafe.square.site"].platform, "square");
  assert.equal(own.plan({ sources: [brand], watchlist: [], beaconsSites: {}, stateFile }).pagesMax, 5);
});
