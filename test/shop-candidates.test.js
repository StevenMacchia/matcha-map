// Rung 3 of the watch2 lane (2026-11-29): shop handles in the 15 largest cities of every state join the watch list as candidates (found_via "shop").
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as wl from "../ingest/lib/watchlist.js";
import { planWatch, hashtagBudget, BACKLOG_LIMIT } from "../ingest/lib/plan.js";
import { findCity } from "../ingest/lib/cities.js";

const NOW = new Date("2026-11-29T22:00:00Z");
const CITIES = [
  { name: "Phoenix", state: "AZ", pop: 1650000, lat: 33.5722, lng: -112.0892, slug: "phoenix", rank_in_state: 1, rank_us: 5 },
  { name: "Mesa", state: "AZ", pop: 511000, lat: 33.4017, lng: -111.7178, slug: "mesa", rank_in_state: 3, rank_us: 37 },
  { name: "Milwaukee", state: "WI", pop: 561000, lat: 43.0633, lng: -87.9667, slug: "milwaukee", rank_in_state: 1, rank_us: 31 },
  { name: "Smalltown", state: "AZ", pop: 9000, lat: 35.0, lng: -110.0, slug: "smalltown", rank_in_state: 40, rank_us: 3000 },
];
const shop = (o) => ({ name: "Cafe", city: "Phoenix", state: "AZ", country: "US", lat: 33.58, lng: -112.08, tier: "serves", source: "web", source_url: "https://cafe.example/menu", website: "https://cafe.example", confirmed_via: "own-site", note: null, ...o });
const SHOPS = [
  shop({ name: "Kokoro Matcha", instagram: "kokoro.matcha", tier: "shop" }),
  shop({ name: "Bean Bar", instagram: "beanbar", note: "Pop-up window at the market" }),
  shop({ name: "Plain Serves", instagram: "plainserves" }),
  shop({ name: "Mesa Serves", instagram: "mesaserves", city: "Mesa", lat: 33.41, lng: -111.72 }),
  ...Array.from({ length: 12 }, (_, i) => shop({ name: "Big Chain", instagram: "BigChain", city: i ? "Mesa" : "Phoenix", lat: 33.41 + i / 1000, lng: -111.72 })), // a chain: 12 rows, one handle, the Phoenix row stands
  shop({ name: "By name only", instagram: "byname", lat: null, lng: null, city: "Milwaukee", state: "WI" }), // no point: the city name places it
  shop({ name: "Far away", instagram: "faraway", city: "Smalltown", lat: 35.0, lng: -110.0 }), // not a target city
  shop({ name: "Abroad", instagram: "abroad", country: "JP", city: "Tokyo", state: null }),
  shop({ name: "No handle", instagram: null }),
  shop({ name: "Bad handle", instagram: "has space" }),
  shop({ name: "No source", instagram: "nosource", source_url: null }),
  shop({ name: "Yelp source", instagram: "yelpsrc", source: "yelp" }),
  shop({ name: "Yelp confirmed", instagram: "yelpconf", confirmed_via: "yelp" }),
  shop({ name: "Yelp url", instagram: "yelpurl", source_url: "https://www.yelp.com/biz/x" }),
  shop({ name: "Already watched", instagram: "Already" }),
];

test("shopCandidates: one per handle in a target city with a non-Yelp source URL; rank: shop tier or pop-up words, serves, chains; bigger city first", () => {
  const c = wl.shopCandidates(SHOPS, { cities: CITIES, findCity });
  assert.deepEqual(c.map((x) => [x.handle, x.rank, x.target.name]), [
    ["beanbar", 0, "Phoenix"], ["kokoro.matcha", 0, "Phoenix"],
    ["already", 1, "Phoenix"], ["plainserves", 1, "Phoenix"], ["byname", 1, "Milwaukee"], ["mesaserves", 1, "Mesa"],
    ["bigchain", 2, "Phoenix"],
  ]);
  assert.equal(c.find((x) => x.handle === "bigchain").rows.length, 12);
  for (const h of ["faraway", "abroad", "nosource", "yelpsrc", "yelpconf", "yelpurl"]) assert.ok(!c.some((x) => x.handle === h), h);
  assert.ok(wl.yelpTouched({ website: "https://yelp.com/biz/q" }) && !wl.yelpTouched(shop({})));
});

test("seedShops: adds candidates with the row's place and source URL; a second run adds nothing; a handle on the list in any status is skipped", () => {
  const list = { updated: null, accounts: [wl.newAccount({ handle: "already", found_via: "search", status: "dropped" }, NOW)] };
  const r = wl.seedShops(list, SHOPS, { cities: CITIES, findCity, now: NOW });
  assert.deepEqual(r, { added: 6, candidates: 7 });
  const by = Object.fromEntries(list.accounts.map((a) => [a.handle.toLowerCase(), a]));
  const k = by["kokoro.matcha"];
  assert.deepEqual([k.status, k.found_via, k.found_from, k.city, k.state, k.lat, k.lng, k.place_from, k.shop_rank, k.cadence_hours], ["candidate", "shop", "https://cafe.example/menu", "Phoenix", "AZ", 33.58, -112.08, "shop", 0, 72]);
  assert.equal(k.notes, "shop: Kokoro Matcha, Phoenix, AZ (tier shop)");
  assert.equal(by.bigchain.notes, "shop: Big Chain, Phoenix, AZ (tier serves, 12 rows)");
  assert.equal(by.bigchain.handle, "BigChain", "the handle keeps the row's spelling");
  assert.deepEqual([by.byname.city, by.byname.lat], ["Milwaukee", undefined]);
  assert.equal(by.already.status, "dropped");
  assert.deepEqual(wl.seedShops(list, SHOPS, { cities: CITIES, findCity, now: NOW }), { added: 0, candidates: 7 });
  assert.equal(list.accounts.length, 7);
  // the live data: every shop candidate carries a source URL that is not Yelp, a city and a state; a second seeding adds nothing
  const live = wl.load(new URL("../data/watchlist.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const shopsLive = JSON.parse(fs.readFileSync(new URL("../data/shops.json", import.meta.url), "utf8")).shops;
  const citiesLive = JSON.parse(fs.readFileSync(new URL("../data/cities.json", import.meta.url), "utf8")).cities;
  const mine = live.accounts.filter(wl.isShopCandidate);
  assert.ok(mine.length >= 600, `${mine.length} shop candidates on the list`);
  assert.ok(mine.every((a) => /^https?:\/\//.test(a.found_from) && !/yelp/i.test(a.found_from) && a.city && /^[A-Z]{2}$/.test(a.state) && [0, 1, 2].includes(a.shop_rank)));
  assert.equal(wl.seedShops(live, shopsLive, { cities: citiesLive, findCity, now: NOW }).added, 0, "idempotent on the live list");
});

test("a shop candidate reads at 72 h, goes quiet after two reads with no dated pop-up, is never dropped, and wakes on a hit", () => {
  const a = wl.newAccount({ handle: "plainserves", found_via: "shop", shop_rank: 1, status: "candidate" }, NOW);
  assert.equal(wl.cadenceFor(a, NOW), 72);
  assert.equal(wl.dropIfNoMatcha(a, [{ text: "latte art" }], () => false, NOW), false);
  wl.recordCheck(a, { now: NOW });
  assert.deepEqual([a.status, a.cadence_hours, a.checks], ["candidate", 72, 1]);
  wl.recordCheck(a, { now: new Date(NOW.getTime() + 72 * 3600000) });
  assert.deepEqual([a.status, a.cadence_hours], ["quiet", wl.QUIET_SHOP_HOURS]); // every two weeks since 2026-12-12 (Triangle fix 2)
  // the plain candidate rule would have dropped it after 60 days; a shop never is
  const old = wl.newAccount({ handle: "oldshop", found_via: "shop", status: "candidate" }, new Date("2026-08-01T00:00:00Z"));
  wl.recordCheck(old, { now: NOW }); wl.recordCheck(old, { now: NOW });
  assert.equal(old.status, "quiet");
  wl.recordCheck(a, { now: new Date(NOW.getTime() + 10 * 86400000), hitCount: 1 });
  assert.deepEqual([a.status, a.cadence_hours, a.hits], ["watching", 24, 1]);
});

test("graphOrder: shop candidates read after proven accounts and never-read real brands, by rank; they are not backlog, so hashtags keep 90 calls", () => {
  const acc = (handle, o = {}) => ({ handle, platform: "instagram", source_id: null, status: "candidate", found_via: "search", found_from: null, first_seen: "2026-11-20T00:00:00Z", last_checked: null, last_post_with_popup: null, hits: 0, checks: 0, cadence_hours: 72, notes: "", ...o });
  const shops = Array.from({ length: 120 }, (_, i) => acc(`shop${i}`, { found_via: "shop", shop_rank: i % 3 }));
  const list = [...shops, acc("reread", { graph_checked_at: "2026-11-20T00:00:00Z", last_checked: "2026-11-20T00:00:00Z" }), acc("tagfind", { found_via: "hashtag" }), acc("brand", { found_via: "mention" }), acc("proven", { status: "watching", found_via: "seed" }), acc("hitshop", { found_via: "shop", hits: 2, status: "watching" })];
  const order = wl.graphOrder(list).map((a) => a.handle);
  assert.deepEqual(order.slice(0, 3), ["proven", "hitshop", "brand"]); // a shop with a hit is proven like any other
  assert.equal(order[3], "shop0"); // rank 0 shops first, inside tier 1, after the never-read real brand
  assert.ok(order.indexOf("shop1") > order.indexOf("shop99")); // rank 1 after every rank 0 (shop99 has rank 0)
  assert.ok(order.indexOf("shop2") > order.indexOf("shop118")); // rank 2 after every rank 1
  assert.ok(order.indexOf("reread") > order.indexOf("shop119") && order.indexOf("tagfind") > order.indexOf("reread"));
  assert.equal(wl.graphBacklog(list, NOW), 3); // proven, brand and tagfind; 120 never-read shops are not a backlog
  assert.ok(120 > BACKLOG_LIMIT && hashtagBudget(wl.graphBacklog(list, NOW), 90) === 90);
  const p = planWatch({ accounts: list, now: NOW, tags: ["matchapopup"], hashtagCalls: 90, graphOn: true });
  assert.equal(p.hashtagCalls, 90);
  assert.equal(p.accountCalls, 90);
  assert.deepEqual([p.shops.total, p.shops.never, p.shops.reads, p.shops.readsPerDay], [121, 121, 88, 40]); // hitshop is never read too; 121 at 72 h
  assert.equal(p.backlog.count, 3);
});
