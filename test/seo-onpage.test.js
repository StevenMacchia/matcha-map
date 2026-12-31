// On-page SEO fixes of 2026-12-10 (audit: internal links, shop-only city pages, ended event pages, titles, share images, neighbouring
// city pages, the home page). Small fixtures, like test/pages.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSite, makeCityLocator, eventLd } from "../tools/gen-pages.js";
import { buildEventPages } from "../tools/gen-event-pages.js";

const cities = [
  { name: "Raleigh", state: "NC", pop: 500000, lat: 35.8, lng: -78.6, slug: "raleigh", tz: "America/New_York" },
  { name: "Cary", state: "NC", pop: 180000, lat: 35.79, lng: -78.78, slug: "cary", tz: "America/New_York" },
  { name: "Tinyville", state: "NC", pop: 900, lat: 36.9, lng: -80.1, slug: "tinyville", tz: "America/New_York" },
  { name: "Shopburg", state: "NC", pop: 800, lat: 35.2, lng: -80.8, slug: "shopburg", tz: "America/New_York" },
  { name: "Quietton", state: "NC", pop: 700, lat: 34.0, lng: -79.0, slug: "quietton", tz: "America/New_York" },
];
const NOW = new Date("2026-11-25T15:00:00Z"); // a Wednesday; the weekend is Nov 28 and 29
let n = 0;
export const ev = (o) => ({ id: "bbbbbb" + String(++n).padStart(6, "0"), brand: "Moonbee", source_id: "moonbee", handle: "moonbeematcha", title: "Moonbee pop-up", start: "2026-11-28T11:00:00-05:00", end: "2026-11-28T15:00:00-05:00", tz: "America/New_York", all_day: false, venue: "Books & Co", address: "1 Main St", city: "Raleigh", state: "NC", lat: 35.8, lng: -78.6, approx: false, confidence: "likely", status: "upcoming", menu: ["strawberry matcha"], posts: { instagram: "https://www.instagram.com/p/XYZ/" }, via: "mato", ...o });
const SOURCES = [{ id: "moonbee", brand: "Moonbee", instagram: "moonbeematcha", home_city: "Tinyville", home_state: "NC", kind: "popup", website: "https://moonbee.example" }];
const data = (events, extra = {}) => ({ now: NOW, generated: "2026-11-25T14:00:00Z", cities, events, sources: SOURCES, shops: [], watchlist: { accounts: [] }, ...extra });
const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1].replace(/\\u003c/g, "<")));

test("internal links: brand pages link each pop-up's own page by brand and day, never /?event= for one that has a page", () => {
  const up = ev({}), past = ev({ start: "2026-11-20T11:00:00-05:00", end: "2026-11-20T15:00:00-05:00" }), old = ev({ start: "2026-07-01T11:00:00-04:00", end: "2026-07-01T15:00:00-04:00" });
  const out = buildSite(data([up, past, old]));
  const b = out.files.get("brand/moonbeematcha/index.html");
  assert.match(b, new RegExp(`<a href="/e/${up.id}/">Moonbee, Sat Nov 28</a>`));
  assert.match(b, new RegExp(`<a href="/e/${past.id}/">Moonbee, Fri Nov 20</a>`), "an ended pop-up within 120 days is linked from Past pop-ups");
  assert.ok(!b.includes(`/?event=${up.id}`) && !b.includes(`/?event=${past.id}`), "no /?event= link for a pop-up with a page");
  assert.ok(!b.includes(`/e/${old.id}/`) && b.includes(`/?event=${old.id}`), "a pop-up past 120 days has no page and keeps the map link");
  // the city page: each row links the pop-up's page by brand and day; no link reads "Details"
  for (const v2 of [null, true]) {
    const c = buildSite({ ...data([up, ev({ city: "Cary", lat: 35.79, lng: -78.78 })]), v2 }).files.get("city/nc/raleigh/index.html");
    assert.match(c, new RegExp(`<a href="/e/${up.id}/">Moonbee, Sat Nov 28</a>`), `v2 ${v2}`);
    assert.doesNotMatch(c, />Details</);
  }
});

test("internal links: every event page, ended ones too, carries a trail to its state hub and city page and a BreadcrumbList", () => {
  const up = ev({}), past = ev({ start: "2026-11-20T11:00:00-05:00", end: "2026-11-20T15:00:00-05:00" });
  const known = { states: new Set(["nc"]), cities: new Set(["nc/raleigh"]), brands: new Set(["moonbeematcha"]), locate: makeCityLocator(cities) };
  const out = buildEventPages({ events: [up, past], sources: SOURCES, now: NOW, known, cap: "2026-11-25" });
  for (const e of [up, past]) {
    const h = out.files.get(`e/${e.id}/index.html`);
    assert.match(h, /<nav class="pg-crumb" aria-label="Breadcrumb"><a href="\/">Matcha Map<\/a> <span aria-hidden="true">›<\/span> <a href="\/state\/nc\/">North Carolina<\/a> <span aria-hidden="true">›<\/span> <a href="\/city\/nc\/raleigh\/">Raleigh, NC<\/a>/);
    assert.ok(h.includes('href="/brand/moonbeematcha/"'), "the brand page");
    const crumb = ldOf(h).find((x) => x["@type"] === "BreadcrumbList");
    assert.deepEqual(crumb.itemListElement.map((x) => x.item), ["https://matchamap.app/", "https://matchamap.app/state/nc/", "https://matchamap.app/city/nc/raleigh/", `https://matchamap.app/e/${e.id}/`]);
  }
  // no city page: the trail skips it
  const cary = ev({ city: "Cary", lat: 35.79, lng: -78.78 });
  const h = buildEventPages({ events: [cary], sources: SOURCES, now: NOW, known, cap: "2026-11-25" }).files.get(`e/${cary.id}/index.html`);
  assert.deepEqual(ldOf(h).find((x) => x["@type"] === "BreadcrumbList").itemListElement.length, 3);
});

// three verified shops within 25 km of Shopburg and no pop-up: the page earns its index on shops (rule 1)
const SHOPS3 = [{ id: "s1", name: "Green Cup", lat: 35.21, lng: -80.8, address: "5 Oak St", verified: true }, { id: "s3", name: "Leaf House", lat: 35.22, lng: -80.82, address: "7 Elm St", verified: true }, { id: "s4", name: "Whisk Room", lat: 35.19, lng: -80.79, address: "9 Pine St", verified: true }];
const headOf = (h) => ({ title: /<title>(.*?)<\/title>/.exec(h)[1], desc: /<meta name="description" content="(.*?)">/.exec(h)[1], h1: /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(h)[1].replace(/<[^>]+>/g, ""), lead: /<p class="pg-lead">(.*?)<\/p>/.exec(h)[1] });

test("shop-only city pages: title, H1, description and lead name the shops, not the pop-up the page lacks", () => {
  for (const v2 of [null, true]) {
    const h = buildSite({ ...data([], { shops: SHOPS3 }), v2 }).files.get("city/nc/shopburg/index.html");
    assert.doesNotMatch(h, /name="robots" content="noindex/);
    const x = headOf(h);
    assert.match(x.title, /^Matcha shops in Shopburg, NC: hours and pop-ups$/);
    assert.match(x.h1, /Matcha shops in\s+Shopburg, NC/);
    assert.match(x.desc, /^3 matcha shops in Shopburg, NC: Green Cup, Whisk Room and Leaf House\. Pop-ups appear here when a brand posts one\.$/);
    assert.match(x.lead, /^3 matcha shops in Shopburg, NC: /);
    assert.ok(x.desc.length <= 158);
  }
  // a page with a pop-up keeps the pop-up title
  const r = headOf(buildSite(data([ev({})], { shops: SHOPS3 })).files.get("city/nc/raleigh/index.html"));
  assert.match(r.title, /^Matcha pop-ups in Raleigh, NC: this weekend and upcoming$/);
});

test("ended event pages: description and first paragraph say Ended with the year and name the brand's next date; the title holds", () => {
  const past = ev({ start: "2026-11-20T11:00:00-05:00", end: "2026-11-20T15:00:00-05:00" }), next = ev({ city: "Cary", lat: 35.79, lng: -78.78 }), lone = ev({ handle: "solo", source_id: "solo", brand: "Solo Tea", start: "2026-11-21T11:00:00-05:00", end: "2026-11-21T15:00:00-05:00" });
  const out = buildEventPages({ events: [past, next, lone], sources: SOURCES, now: NOW, cap: "2026-11-25" });
  const h = out.files.get(`e/${past.id}/index.html`);
  const desc = /<meta name="description" content="(.*?)">/.exec(h)[1];
  assert.match(desc, /^Moonbee matcha pop-up at Books &amp; Co, Raleigh, NC\. Ended November 20, 2026\. Next from Moonbee: Sat Nov 28 in Cary, NC\.$/);
  assert.match(h, /<p>Ended November 20, 2026\. This pop-up was on Friday, Nov 20 in Raleigh, NC\. The next Moonbee pop-up is on Sat Nov 28 in Cary, NC\.<\/p>/);
  assert.match(/<title>(.*?)<\/title>/.exec(h)[1], /^Moonbee matcha pop-up, Fri Nov 20, Raleigh/);
  const l = out.files.get(`e/${lone.id}/index.html`);
  assert.match(/<meta name="description" content="(.*?)">/.exec(l)[1], /Ended November 21, 2026\.$/);
  assert.match(l, /No next date from Solo Tea is posted yet\./);
  assert.doesNotMatch(out.files.get(`e/${next.id}/index.html`), /Ended /);
});

// emoji, pictographs and symbols that must never reach a title, og:title or H1
const SYMBOL = /[\p{Extended_Pictographic}\p{So}\p{Sk}\u2122\u00ae\u00a9]/u;
test("titles: no doubled matcha, no emoji or symbols in title, og:title or H1, a placeholder brand gives way", async () => {
  const { titleName, withMatcha } = await import("../tools/gen-pages.js");
  assert.equal(withMatcha(titleName("Glimpse Matcha"), "pop-ups"), "Glimpse Matcha pop-ups");
  assert.equal(withMatcha(titleName("Daily Dosa Cafe Matcha Pop-Up"), "pop-ups"), "Daily Dosa Cafe Matcha pop-ups");
  assert.equal(titleName("AIRBRUSH PHONE CASES ☆"), "Airbrush Phone Cases");
  assert.equal(titleName("The HUB 🦬"), "The HUB");
  assert.equal(titleName("Kumo (@kumo.tea)"), "Kumo");
  assert.equal(withMatcha("333Matcha", "pop-ups"), "333Matcha pop-ups");
  assert.equal(titleName("Sunspire Cafe™ Bayonne"), "Sunspire Cafe Bayonne");
  const sources = [{ id: "g", brand: "Glimpse Matcha ✨", instagram: "glimpsematcha", kind: "popup" }, { id: "h", brand: "The HUB 🦬 | Bison Cafe", instagram: "thehub", kind: "popup" }];
  const evs = [ev({ brand: "Glimpse Matcha ✨", source_id: "g", handle: "glimpsematcha" }), ev({ brand: "The HUB 🦬 | Bison Cafe", source_id: "h", handle: "thehub" }), ev({ brand: "Event", source_id: "hashtag:event", handle: null, venue: "Corner Cafe ☕" })];
  const site = buildSite({ ...data(evs), sources });
  const g = site.files.get("brand/glimpsematcha/index.html");
  assert.match(g, /<title>Glimpse Matcha pop-ups: dates and places<\/title>/);
  const pages = buildEventPages({ events: evs, sources, now: NOW, cap: "2026-11-25" });
  const titles = [...pages.files.values()].map((h) => /<title>(.*?) \| Matcha Map<\/title>/.exec(h)[1]);
  assert.deepEqual(titles.map((t) => t.split(",")[0]).sort(), ["Corner Cafe matcha pop-up", "Glimpse Matcha pop-up", "The HUB matcha pop-up"]);
  for (const h of [...pages.files.values(), g, site.files.get("brand/thehub/index.html")]) {
    for (const re of [/<title>(.*?)<\/title>/, /property="og:title" content="(.*?)"/, /<h1[^>]*>([\s\S]*?)<\/h1>/]) assert.doesNotMatch(re.exec(h)[1], SYMBOL, re.exec(h)[1]);
  }
});

const CDN = /(cdninstagram\.com|fbcdn\.net)/;
test("share images: an event page's og:image is a file on this site, in order photo, scene, brand picture, city card, site card", async () => {
  const { ogImage } = await import("../tools/gen-event-pages.js");
  const e = ev({ image: { url: "https://scontent.cdninstagram.com/v/x.jpg?oe=1" }, image_url: "https://x.fbcdn.net/y.jpg" });
  assert.equal(ogImage(e), "https://matchamap.app/og.png");
  assert.equal(ogImage(e, { cityOg: () => "og/city-raleigh-nc.png" }), "https://matchamap.app/og/city-raleigh-nc.png");
  assert.equal(ogImage(e, { brandPic: () => "img/shops/abc.webp", cityOg: () => "og/city-raleigh-nc.png" }), "https://matchamap.app/img/shops/abc.webp");
  // 2026-12-10, later: the scene as a PNG card goes first; the SVG is never first (Facebook and X do not draw it)
  assert.equal(ogImage(e, { hasArt: () => true, brandPic: () => "img/shops/abc.webp" }), "https://matchamap.app/img/shops/abc.webp");
  assert.equal(ogImage(e, { hasArt: () => true, png: () => true, brandPic: () => "img/shops/abc.webp" }), `https://matchamap.app/og/e/${e.id}.png`);
  assert.equal(ogImage({ ...e, image: { local: "img/events/z.webp" } }, { hasArt: () => true }), "https://matchamap.app/img/events/z.webp");
});

test("share images: no page built from today's data points og:image or twitter:image at an Instagram or Facebook CDN", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const { eventInputs } = await import("../tools/gen-event-pages.js");
  const bad = [];
  // every event page, built in memory from the data on file (the committed site/e/ may predate this rule until the next npm run pages)
  for (const [p, h] of buildEventPages(eventInputs()).files) if (CDN.test((/property="og:image" content="([^"]*)"/.exec(h) || [])[1] || "") || CDN.test((/name="twitter:image" content="([^"]*)"/.exec(h) || [])[1] || "")) bad.push(p);
  // and every other built page on disk
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const x of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, x.name); if (x.isDirectory()) walk(f); else if (x.name === "index.html" && CDN.test((/property="og:image" content="([^"]*)"/.exec(fs.readFileSync(f, "utf8")) || [])[1] || "")) bad.push(f); } };
  for (const t of ["city", "state", "brand", "weekend", "world"]) walk(path.join("site", t));
  assert.deepEqual(bad.slice(0, 10), []);
});

test("neighbouring city pages: each leads with its own shops, puts the rest under Nearby, and marks up only its own", () => {
  // Shopburg's three shops sit in Shopburg; Westburg is 12 km away and lists the same three within 25 km, none its own
  const two = [...cities, { name: "Westburg", state: "NC", pop: 600, lat: 35.2, lng: -80.93, slug: "westburg", tz: "America/New_York" }];
  const shops = SHOPS3.map((s) => ({ ...s, city: "Shopburg", state: "NC" }));
  for (const v2 of [null, true]) {
    const out = buildSite({ ...data([], { shops, cities: two }), v2 });
    const a = out.files.get("city/nc/shopburg/index.html"), b = out.files.get("city/nc/westburg/index.html");
    assert.match(a, /data-seo="u0 s3 /); assert.match(b, /data-seo="u0 s3 /); // counts and index unchanged
    assert.doesNotMatch(b, /name="robots" content="noindex/);
    assert.match(headOf(b).title, /^Matcha shops near Westburg, NC/);
    assert.match(headOf(b).lead, /^3 matcha shops near Westburg, NC, none in Westburg itself: Leaf House in Shopburg, Green Cup in Shopburg and Whisk Room in Shopburg\./);
    assert.match(b, /<p class="pg-intro">The closest is Leaf House in Shopburg, \d+ miles? away; Westburg is one of \d+ cities in North Carolina with a matcha shop listed\.<\/p>/);
    assert.match(b, /<h3 class="(pg-day|town)">Nearby<\/h3>/);
    assert.equal(ldOf(a).filter((x) => x["@type"] === "CafeOrCoffeeShop").length, 3, "its own shops");
    assert.equal(ldOf(b).filter((x) => x["@type"] === "CafeOrCoffeeShop").length, 0, "not its neighbour's");
    assert.notEqual(headOf(a).desc, headOf(b).desc);
  }
});

test("home page: a plain intro, links to the weekend and state hubs, only indexable cities ranked by pop-ups, a real Last updated line", async () => {
  const { patchIndex, CITIES_START, CITIES_END } = await import("../tools/gen-pages.js");
  const out = buildSite(data([ev({}), ev({}), ev({ city: "Cary", lat: 35.79, lng: -78.78 })]));
  const html = `<head><title>x</title>\n<meta name="description" content="y"></head><body><nav class="home-index">${CITIES_START}\nold\n${CITIES_END}</nav><p id="updated" class="credit">Last updated unknown.</p></body>`;
  const h = patchIndex(html, cities, { ranked: out.homeCities, generated: "2026-12-10T09:00:00Z" });
  assert.match(h, /<p class="hix-intro">Matcha Map is a free map of matcha pop-ups and matcha shops across America/);
  assert.ok(h.includes('<a href="/weekend/">') && h.includes('<a href="/state/">') && h.includes('<a href="/brand/">'));
  const linked = [...h.matchAll(/<li><a href="\/city\/nc\/([a-z-]+)\/">/g)].map((m) => m[1]);
  assert.deepEqual(linked, ["raleigh", "cary"], "indexable only, most pop-ups first");
  assert.match(h, /<p id="updated" class="credit">Last updated Dec 10, 2026\.<\/p>/);
  assert.equal(patchIndex(h, cities, { ranked: out.homeCities, generated: "2026-12-10T09:00:00Z" }), h, "idempotent");
});

test("the brand index: brands with a date first, soonest first, then the rest; only pages that earned an index", async () => {
  const { brandsIndexPage } = await import("../tools/gen-pages.js");
  const past = { start: "2026-11-20T11:00:00-05:00", end: "2026-11-20T15:00:00-05:00" };
  const out = buildSite(data([ev({}), ev({ start: "2026-12-05T11:00:00-05:00", end: "2026-12-05T15:00:00-05:00" }), ev({ brand: "Aoko <b>", handle: "aoko", source_id: "aoko", ...past })], { sources: [...SOURCES, { id: "aoko", brand: "Aoko <b>", instagram: "aoko" }] }));
  assert.deepEqual(out.brandRows.map((r) => [r.slug, r.ups, r.past]), [["aoko", 0, 1], ["moonbeematcha", 2, 0]]);
  const h = brandsIndexPage(out.brandRows);
  const linked = [...h.matchAll(/<li><a href="\/brand\/([^/"]+)\/">/g)].map((m) => m[1]);
  assert.deepEqual(linked, ["moonbeematcha", "aoko"]);
  for (const s of linked) assert.ok(!/noindex/.test(out.files.get(`brand/${s}/index.html`)));
  assert.match(h, /Sat Nov 28, Raleigh, NC, and 1 more/);
  assert.ok(!h.includes("Aoko <b>"), "names are escaped");
  assert.match(h, /<link rel="canonical" href="https:\/\/matchamap\.app\/brand\/">/);
  assert.ok(/<meta name="description" content="(.*?)">/.exec(h)[1].length <= 158);
  assert.ok(!out.files.has("brand/index.html") && !out.urls.some((u) => u.loc.endsWith("/brand/")), "run() and gen-sitemap-extras.js add it");
});

test("brand pages tie each Event block to the pop-up's own page; the shop answer gives the closest shop's hours", () => {
  const up = ev({});
  const out = buildSite(data([up], { shops: SHOPS3.map((s, i) => (i === 0 ? { ...s, opening_hours: "Mo-Fr 08:00-17:00" } : s)) }));
  const evLd = ldOf(out.files.get("brand/moonbeematcha/index.html")).filter((x) => x["@type"] === "Event");
  assert.deepEqual(evLd.map((x) => x.url), [`https://matchamap.app/e/${up.id}/`]);
  const faq = ldOf(out.files.get("city/nc/shopburg/index.html")).find((x) => x["@type"] === "FAQPage");
  assert.match(faq.mainEntity[1].acceptedAnswer.text, /The closest is Green Cup, open Mon-Fri 8 AM-5 PM\.$/);
});

test("share images: no event page's first og:image is an SVG; the scene follows as a second og:image and twitter:image is the PNG", async () => {
  const { eventInputs, ogImages } = await import("../tools/gen-event-pages.js");
  const e = ev({});
  assert.deepEqual(ogImages(e, { hasArt: () => true, png: () => true }), [`https://matchamap.app/og/e/${e.id}.png`, `https://matchamap.app/art/events/${e.id}.svg`]);
  assert.deepEqual(ogImages(e, { hasArt: () => true }), ["https://matchamap.app/og.png", `https://matchamap.app/art/events/${e.id}.svg`]);
  const h = buildEventPages({ events: [e], sources: SOURCES, now: NOW, hasArt: () => true, pngs: new Set([e.id]), cap: "2026-11-25" }).files.get(`e/${e.id}/index.html`);
  assert.deepEqual([...h.matchAll(/property="og:image" content="([^"]*)"/g)].map((m) => m[1]), [`https://matchamap.app/og/e/${e.id}.png`, `https://matchamap.app/art/events/${e.id}.svg`]);
  assert.equal(/name="twitter:image" content="([^"]*)"/.exec(h)[1], `https://matchamap.app/og/e/${e.id}.png`);
  // every indexable event page built from the data on file, with no PNG drawn (the case where the SVG could slip to the front)
  const inp = eventInputs(), bad = [];
  for (const [p, x] of buildEventPages({ ...inp, pngs: new Set() }).files) {
    if (/<meta name="robots" content="noindex/.test(x)) continue;
    if (/\.svg(\?|$)/i.test((/property="og:image" content="([^"]*)"/.exec(x) || [])[1] || "") || /\.svg(\?|$)/i.test((/name="twitter:image" content="([^"]*)"/.exec(x) || [])[1] || "")) bad.push(p);
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test("past pop-ups here: an ended pop-up whose page no brand page links is listed on its city page, closed, by brand and day", () => {
  const lone = ev({ id: "cccccc000001", brand: "Pop Shop ✨", source_id: "nobody", handle: "", start: "2026-11-20T11:00:00-05:00", end: "2026-11-20T15:00:00-05:00" });
  const linked = ev({ start: "2026-11-21T11:00:00-05:00", end: "2026-11-21T15:00:00-05:00" }); // Moonbee has a brand page
  const old = ev({ id: "cccccc000002", brand: "Pop Shop", source_id: "nobody", handle: "", start: "2026-06-01T11:00:00-04:00", end: "2026-06-01T15:00:00-04:00" }); // past 120 days: no page
  for (const v2 of [null, true]) {
    const c = buildSite({ ...data([ev({}), lone, linked, old]), v2 }).files.get("city/nc/raleigh/index.html");
    assert.match(c, /<details><summary>Past pop-ups here \(1\)<\/summary>/, `v2 ${v2}`);
    assert.ok(c.includes(`<li><a href="/e/${lone.id}/">Pop Shop, Fri Nov 20</a></li>`), `v2 ${v2}`);
    assert.ok(!c.includes(`/e/${linked.id}/`) && !c.includes(`/e/${old.id}/`), "the brand page links it, or it has no page");
  }
  assert.doesNotMatch(buildSite(data([ev({})])).files.get("city/nc/raleigh/index.html"), /Past pop-ups here/, "nothing to list, no section");
});

test("past pop-ups here: every ended event page built from the data on file has a link from another page", async () => {
  const { loadData, isUpcoming } = await import("../tools/gen-pages.js");
  const { eventInputs } = await import("../tools/gen-event-pages.js");
  const d = loadData({ now: new Date() });
  const site = buildSite({ ...d, prevPages: {}, gatePages: {} }), inp = eventInputs(), evs = buildEventPages(inp);
  const to = new Set();
  for (const [p, h] of [...site.files, ...evs.files]) { if (!/index\.html$/.test(p)) continue; const self = (/^e\/([^/]+)\//.exec(p) || [])[1]; for (const m of h.matchAll(/href="\/e\/([a-z0-9]+)\/"/gi)) if (m[1] !== self) to.add(m[1]); }
  // the ended ones (an upcoming pop-up is also linked from its weekend page, which gen-weekend.js builds and this test does not)
  const ended = new Set(inp.events.filter((e) => !isUpcoming(e, inp.now.getTime())).map((e) => e.id));
  const orphans = [...evs.files.keys()].map((p) => p.split("/")[1]).filter((id) => ended.has(id) && !to.has(id));
  assert.deepEqual(orphans.slice(0, 10), [], `${orphans.length} event pages with no inbound link`);
});

test("brand pages with none upcoming: the description says how many on file, the last date with its year, where, and to follow on Instagram", () => {
  const a = ev({ start: "2026-11-20T11:00:00-05:00", end: "2026-11-20T15:00:00-05:00", venue: "Books & Co" });
  const b = ev({ start: "2026-11-14T11:00:00-05:00", end: "2026-11-14T15:00:00-05:00", venue: "Lucky Bean", city: "Cary", lat: 35.79, lng: -78.78 });
  const h = buildSite(data([a, b])).files.get("brand/moonbeematcha/index.html");
  const desc = /<meta name="description" content="(.*?)">/.exec(h)[1].replace(/&amp;/g, "&");
  assert.equal(desc, "Moonbee, Tinyville, NC: 2 past matcha pop-ups on file, the last on November 20, 2026, at Books & Co and Lucky Bean. Follow on Instagram for the next date.");
  assert.ok(desc.length <= 158);
  assert.match(h, /<p class="pg-lead">Matcha pop-up brand based in Tinyville, NC\. No upcoming pop-up is posted right now; the last was on November 20, 2026\. Follow on Instagram for the next date\.<\/p>/);
  assert.match(h, /<title>Moonbee matcha pop-ups: dates and places<\/title>/, "the title holds");
  // one upcoming: the description is as it was
  const u = buildSite(data([ev({})])).files.get("brand/moonbeematcha/index.html");
  assert.match(/<meta name="description" content="(.*?)">/.exec(u)[1], /^Moonbee, Tinyville, NC: 1 upcoming matcha pop-up\./);
});

test("noindex brand titles: no doubled matcha, no emoji, the same way as the indexable ones", () => {
  const watchlist = { accounts: [{ handle: "aokomatcha", name: "Aoko Matcha 🍵", platform: "instagram" }, { handle: "plainleaf", name: "Plain Leaf", platform: "instagram" }, { handle: "twin.a", name: "Twin Matcha", platform: "instagram" }, { handle: "twin.b", name: "Twin Matcha", platform: "instagram" }] };
  const out = buildSite(data([ev({})], { watchlist }));
  const t = (slug) => /<title>(.*?)<\/title>/.exec(out.files.get(`brand/${slug}/index.html`))[1];
  assert.equal(t("aokomatcha"), "Aoko Matcha pop-ups: dates and places");
  assert.equal(t("plainleaf"), "Plain Leaf matcha pop-ups: dates and places");
  assert.equal(t("twin.a"), "Twin Matcha pop-ups (@twin.a): dates and places");
  assert.match(out.files.get("brand/aokomatcha/index.html"), /<meta name="robots" content="noindex/);
});

test("event JSON-LD: url, the PNG card as the first image, eventStatus, and offers only from a posted price or free", () => {
  const priced = ev({ price: "$8" }), range = ev({ price: "$5–10" }), from = ev({ price: "from $18" }), vague = ev({ price: "pay what you can" }), free = ev({ price: "free" }), none = ev({});
  const all = [priced, range, from, vague, free, none];
  const out = buildEventPages({ events: all, sources: SOURCES, now: NOW, hasArt: () => ({ width: 640, height: 400 }), pngs: new Set(all.map((e) => e.id)), cap: "2026-11-25" });
  const ldFor = (e) => ldOf(out.files.get(`e/${e.id}/index.html`)).find((x) => x["@type"] === "Event");
  for (const e of all) {
    const ld = ldFor(e);
    assert.equal(ld.url, `https://matchamap.app/e/${e.id}/`);
    assert.equal(ld.eventStatus, "https://schema.org/EventScheduled");
    assert.deepEqual(ld.image[0], { "@type": "ImageObject", url: `https://matchamap.app/og/e/${e.id}.png`, width: 1200, height: 630 });
  }
  assert.deepEqual(ldFor(priced).offers, { "@type": "Offer", price: "8", priceCurrency: "USD", url: `https://matchamap.app/e/${priced.id}/` });
  assert.deepEqual(ldFor(range).offers, { "@type": "AggregateOffer", lowPrice: "5", priceCurrency: "USD", highPrice: "10", url: `https://matchamap.app/e/${range.id}/` });
  assert.equal(ldFor(from).offers.lowPrice, "18");
  assert.equal(ldFor(free).offers.price, "0");
  assert.equal(ldFor(vague).offers, undefined, "no offer from a price that is not a number");
  assert.equal(ldFor(none).offers, undefined);
  // a cancelled pop-up has no page; its JSON-LD elsewhere says so
  assert.equal(eventLd(ev({ status: "cancelled" }), { brand: "Moonbee" }).eventStatus, "https://schema.org/EventCancelled");
});
