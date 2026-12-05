// Country in the model (international lane, rung 1). See docs/INTERNATIONAL.md.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { COUNTRY_CODES, normCountry, countryOf, shardKey, withCountry } from "../ingest/lib/country.js";
import { slimRow, shardName, writeSiteShops } from "../ingest/lib/site-shops.js";
import { checkRow, STATES } from "../ingest/lib/shops/curated.js";
import { clean, keepEvent } from "../ingest/lib/write.js";
import luma, { entryToRaw } from "../ingest/adapters/luma.js";
import { extract } from "../ingest/lib/extract.js";

const shops = JSON.parse(fs.readFileSync("data/shops.json", "utf8")).shops;
const events = JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;

test("every shop and event row has a valid ISO 3166-1 alpha-2 country", () => {
  for (const [what, rows] of [["shop", shops], ["event", events]]) {
    const bad = rows.filter((r) => !COUNTRY_CODES.has(r.country)).map((r) => r.id + " " + r.country);
    assert.deepEqual(bad.slice(0, 5), [], `${what} rows with a missing or invalid country`);
  }
});

test("US rows carry a US state; rows elsewhere may have none", () => {
  for (const r of [...shops, ...events]) {
    if (r.country === "US") assert.ok(!r.state || STATES.has(r.state), `${r.id}: ${r.state} is not a US state`);
    else assert.ok(r.state == null || typeof r.state === "string");
  }
});

test("normCountry takes only a two-letter code; rows with no country are US", () => {
  assert.equal(normCountry("gb"), "GB");
  assert.equal(normCountry(" nl "), "NL");
  assert.equal(normCountry("United States"), null);
  assert.equal(normCountry("UK"), null, "the ISO code for the United Kingdom is GB");
  assert.equal(normCountry(null), null);
  assert.equal(countryOf({}), "US");
  assert.equal(countryOf({ country: "xx" }), "US");
  assert.equal(countryOf({ country: "FR" }), "FR");
});

test("withCountry puts country right after state and leaves a row that has one alone", () => {
  const r = { id: "a", state: "NC", zip: "27701" };
  assert.deepEqual(Object.keys(withCountry(r)), ["id", "state", "country", "zip"]);
  const g = { id: "b", country: "GB" };
  assert.equal(withCountry(g), g);
});

test("shard files: US by state, every other country under intl/ (Canada never collides with California)", () => {
  assert.equal(shardKey({ state: "CA" }), "CA");
  assert.equal(shardKey({ state: "CA", country: "US" }), "CA");
  assert.equal(shardKey({ country: "CA", state: "ON" }), "intl/CA");
  assert.equal(shardKey({ country: "GB" }), "intl/GB");
  assert.equal(shardKey({}), "_");
  assert.equal(shardName("NC"), "NC");
  assert.equal(shardName({ country: "NL", city: "Amsterdam" }), "intl/NL");
});

test("slim rows: a US row is exactly what it was (no country key); a non-US row carries its country", () => {
  const us = slimRow({ id: "a", name: "A", lat: 35.1, lng: -78.9, city: "Cary", state: "NC", country: "US", tier: "shop" });
  assert.ok(!("country" in us));
  const uk = slimRow({ id: "b", name: "B", lat: 51.5, lng: -0.12, city: "London", country: "GB", tier: "shop" });
  assert.equal(uk.country, "GB");
  assert.ok(!("state" in uk));
});

test("writeSiteShops writes US shards and intl shards, and removes an intl shard that lost its last row", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "intl-"));
  const row = (id, extra) => ({ id, name: id, lat: 1, lng: 1, city: "X", tier: "shop", address: "1 A St", website: "https://x.example/", ...extra });
  writeSiteShops({ shops: [row("us1", { state: "NC", country: "US" }), row("gb1", { country: "GB" }), row("ca1", { country: "CA", state: "ON" }), row("ca2", { country: "US", state: "CA" })] }, root);
  const sd = path.join(root, "site", "data", "shops");
  assert.deepEqual(fs.readdirSync(sd).sort(), ["CA.json", "NC.json", "intl"]);
  assert.deepEqual(fs.readdirSync(path.join(sd, "intl")).sort(), ["CA.json", "GB.json"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(sd, "intl", "GB.json"), "utf8")).country, "GB");
  assert.ok(JSON.parse(fs.readFileSync(path.join(sd, "CA.json"), "utf8")).shops.ca2, "California stays in CA.json");
  writeSiteShops({ shops: [row("us1", { state: "NC" })] }, root);
  assert.deepEqual(fs.readdirSync(path.join(sd, "intl")), []);
  fs.rmSync(root, { recursive: true, force: true });
});

test("curated rows: a US row is held as before; a non-US row needs no state and no leading street number", () => {
  const base = { name: "Matcha Place", city: "London", source_url: "https://x.example/", read: "2026-11-28", confirmed_via: "own-site" };
  assert.equal(checkRow({ ...base, address: "Old Compton St 12" }).held, "no street address", "US rule unchanged: the number leads, and there is no state");
  const us = checkRow({ ...base, address: "12 Main St", city: "Cary", state: "NC" });
  assert.equal(us.shop.country, "US");
  assert.match(us.shop.id, /^brand:web-matcha-place-nc-cary-/);
  const gb = checkRow({ ...base, country: "GB", region: "ENG", address: "12 Old Compton St", zip: "W1D 4TQ" });
  assert.equal(gb.shop.country, "GB");
  assert.equal(gb.shop.state, null);
  assert.equal(gb.shop.region, "ENG");
  assert.equal(gb.shop.zip, "W1D 4TQ");
  assert.match(gb.shop.id, /^brand:web-matcha-place-gb-london-/);
  assert.ok(checkRow({ ...base, country: "NL", address: "Prinsengracht 12" }).shop, "a number after the street name is a street number too");
  assert.match(checkRow({ ...base, country: "UK", address: "12 Old Compton St" }).held, /ISO/);
  assert.equal(checkRow({ ...base, country: "GB", address: "Old Compton St" }).held, "no street address");
});

test("events: country defaults to US on write, and a non-US event with no state is kept", () => {
  assert.equal(clean({ id: "x", state: "NC" }).country, "US");
  assert.equal(clean({ id: "x", country: "gb" }).country, "GB");
  assert.ok(!("region" in clean({ id: "x", state: "NC" })));
  const ev = { id: "e1", source_id: "s", brand: "Cup", title: "Cup matcha pop-up", description: "matcha", venue: "V", city: "London", start: "2026-12-01", source_url: "https://x.example/" };
  assert.equal(keepEvent({ ...ev, country: "US" }), false, "a US event with no state is still dropped");
  assert.equal(keepEvent({ ...ev, country: "GB" }), true);
  // A place abroad filed as a US row (2026-12-05, 4d303b34a68e: "London, England" from a Brooklyn organizer's Luma calendar) is dropped.
  assert.equal(keepEvent({ ...ev, country: "US", state: "England" }), false, "a US row's state must be a US state");
  assert.equal(keepEvent({ ...ev, country: "US", state: "NY", city: "New York" }), true);
  assert.equal(keepEvent({ ...ev, country: "US", state: "DC", city: "Washington" }), true, "DC is a US state here");
});

test("Luma calendars: the entry's country rides as a hint, and a US source's calendar leaves out events abroad", async () => {
  const entry = (cc, city, region) => ({ event: { name: "Matcha pop-up", start_at: "2026-12-12T13:30:00Z", end_at: null, timezone: cc === "GB" ? "Europe/London" : "America/New_York", url: `ev-${cc}`, location_type: "offline", geo_address_info: { city, region_short: region, country_code: cc, full_address: `${city}` } } });
  assert.equal(entryToRaw(entry("GB", "London", "England")).hints.country, "GB");
  const html = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { initialData: { data: { upcoming: { entries: [entry("GB", "London", "England"), entry("US", "Brooklyn", "NY")] } } } } } })}</script>`;
  const ctx = { fetcher: { get: async () => ({ ok: true, status: 200, text: html }) }, now: new Date("2026-12-05T12:00:00Z") };
  const us = await luma.fetch({ id: "s", schedule_url: "https://luma.com/cal" }, ctx);
  assert.deepEqual(us.map((r) => r.hints.city), ["Brooklyn"], "a US source keeps only its US events");
  const gb = await luma.fetch({ id: "s", schedule_url: "https://luma.com/cal", home_country: "GB" }, ctx);
  assert.deepEqual(gb.map((r) => r.hints.city), ["London"], "a source abroad keeps its own country's");
  // extract() files a hinted country under that country, with no state.
  const c = extract({ ...us[0], hints: { ...entryToRaw(entry("GB", "London", "England")).hints } }, { source: { id: "s", brand: "Cup", home_city: "Brooklyn", home_state: "NY" }, now: ctx.now });
  assert.equal(c[0].country, "GB");
  assert.equal(c[0].state, null);
});

test("app.js reads the shard from the row's country, with no US assumption", () => {
  const app = fs.readFileSync("site/app.js", "utf8");
  assert.match(app, /var c = s\.country \|\| "US"; if \(c !== "US"\) return "intl\/" \+ c;/);
});

test("a shop outside the US reads its own clock from tz, not the visitor's", async () => {
  const { hoursTodayHtml } = await import("../site/shopcard.js");
  const shop = { opening_hours: "Mo-Su 09:00-17:00", country: "GB", tz: "Europe/London" };
  // 12:00 UTC on a Tuesday is noon in London: open. 03:00 UTC is 3 am there: closed, whatever the machine's zone is.
  assert.match(hoursTodayHtml(shop, new Date("2026-12-01T12:00:00Z")), /mm-shop-open/);
  assert.match(hoursTodayHtml(shop, new Date("2026-12-01T03:00:00Z")), /mm-shop-shut/);
  const sg = { ...shop, country: "SG", tz: "Asia/Singapore" };
  assert.match(hoursTodayHtml(sg, new Date("2026-12-01T03:00:00Z")), /mm-shop-open/, "3:00 UTC is 11 am in Singapore");
});

test("tzOf: one-zone countries map straight, big countries by band, US rows have none", async () => {
  const { tzOf } = await import("../ingest/lib/country.js");
  assert.equal(tzOf({ country: "NL" }), "Europe/Amsterdam");
  assert.equal(tzOf({ country: "CA", lat: 49.28, lng: -123.12 }), "America/Vancouver");
  assert.equal(tzOf({ country: "CA", lat: 43.65, lng: -79.38 }), "America/Toronto");
  assert.equal(tzOf({ country: "AU", lat: -33.87, lng: 151.2 }), "Australia/Sydney");
  assert.equal(tzOf({ country: "US", state: "NC" }), null);
  assert.equal(tzOf({ country: "BR", lat: -23, lng: -46 }), null);
});

test("the map lifts its US lock for a place abroad and puts it back over the US", () => {
  const app = fs.readFileSync("site/app.js", "utf8");
  assert.match(app, /if \(tc && outsideUS\(tc\.lng, tc\.lat\)\) openWorld\(\);/, "moveMap opens the world for a target outside the US");
  assert.match(app, /if \(!outsideUS\(c\.lng, c\.lat\)\) closeWorld\(\)/, "the lock comes back once the view is over the US");
  assert.match(app, /if \(WORLD\) return null;/, "no maxBounds in the world view (a full-world box clamps the longitude to 180)");
  assert.doesNotMatch(app, /setMaxBounds\(\[\[-180/, "never a full-world maxBounds");
});
