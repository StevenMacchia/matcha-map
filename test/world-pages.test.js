// World pages (international lane, rung 3): /world/<cc>/<slug>/, the country hubs, /world/, the index rule, the sitemap rows and the lastmod rule.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildWorld, groupWorld, worldBlock } from "../tools/gen-world-pages.js";
import { worldIndexable, worldPath, slugOfCity, parseWorldSeo, countryName, WORLD_HUB_MIN_CITIES } from "../tools/world-lib.js";
import { seoParts } from "../tools/seo-lib.js";
import { extraPaths } from "../tools/gen-sitemap-extras.js";

const shop = (o) => ({ id: "brand:web-" + o.name.toLowerCase().replace(/\W+/g, "-") + "-" + (o.country || "gb"), city: "London", country: "GB", lat: 51.5, lng: -0.12, tier: "shop", address: "1 High St", verified: false, ...o });
const fixture = () => [
  shop({ name: "Alpha Matcha", verified: true }), shop({ name: "Beta Matcha", lat: 51.51, opening_hours: "Mo-Fr 08:00-17:00", website: "https://beta.example/" }),
  shop({ name: "Solo Matcha", city: "Cork", country: "IE", lat: 51.9, lng: -8.47 }),
  shop({ name: "Duo One", city: "Vienna", country: "AT", lat: 48.2, lng: 16.37 }), shop({ name: "Duo Two", city: "Vienna", country: "AT", lat: 48.21, lng: 16.38 }),
  shop({ name: "Verified Alone", city: "Lyon", country: "FR", lat: 45.76, lng: 4.83, verified: true }),
  shop({ name: "Skyline", city: "Toronto", country: "CA", lat: 43.65, lng: -79.38 }), shop({ name: "Skyline Two", city: "Toronto", country: "CA", lat: 43.66, lng: -79.39 }),
  shop({ name: "Ottawa One", city: "Ottawa", country: "CA", lat: 45.42, lng: -75.7 }), shop({ name: "Ottawa Two", city: "Ottawa", country: "CA", lat: 45.43, lng: -75.69 }),
  shop({ name: "US shop", city: "Raleigh", country: "US", state: "NC", lat: 35.8, lng: -78.6 }),
];
const out = buildWorld({ shops: fixture(), prev: {}, day: "2026-11-28" });

test("the world rule: a pop-up, two shops, or one shop confirmed on its own site; one unconfirmed shop is noindex", () => {
  assert.ok(worldIndexable({ ups: 1 }).indexable);
  assert.ok(worldIndexable({ shops: 2 }).indexable);
  assert.ok(worldIndexable({ shops: 1, verified: 1 }).indexable);
  assert.ok(!worldIndexable({ shops: 1 }).indexable);
  assert.ok(!worldIndexable({}).indexable);
});

test("one page per city outside the US, a hub per country, an index; US shops get none", () => {
  const keys = out.pages.map((p) => p.key).sort();
  assert.deepEqual(keys, ["world", "world/at", "world/at/vienna", "world/ca", "world/ca/ottawa", "world/ca/toronto", "world/fr", "world/fr/lyon", "world/gb", "world/gb/london", "world/ie", "world/ie/cork"]);
  assert.ok(!out.files.has("world/us/raleigh/index.html"));
  assert.equal(slugOfCity("Düsseldorf"), "dusseldorf");
  assert.equal(worldPath("GB", "london"), "world/gb/london/");
});

test("the country is in the URL and in every title; titles are unique", () => {
  const p = seoParts(out.files.get("world/gb/london/index.html"));
  assert.match(p.title, /^Matcha shops in London, United Kingdom/);
  const html = out.files.get("world/at/vienna/index.html");
  assert.match(html, /<h1>Matcha shops in Vienna, Austria<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/[^"]+\/world\/at\/vienna\/">/);
  assert.equal(countryName("GB"), "United Kingdom");
  const titles = new Set();
  for (const [f, h] of out.files) if (f.endsWith(".html")) { const t = /<title>([^<]*)/.exec(h)[1]; assert.ok(!titles.has(t), "duplicate title " + t); titles.add(t); }
});

test("noindex pages say so and carry their counts; indexable ones do not", () => {
  const noidx = (f) => /<meta name="robots" content="noindex,follow">/.test(out.files.get(f));
  assert.ok(noidx("world/ie/cork/index.html"), "one unconfirmed shop");
  assert.ok(!noidx("world/fr/lyon/index.html"), "one verified shop");
  assert.ok(!noidx("world/at/vienna/index.html"), "two shops");
  assert.ok(noidx("world/gb/index.html"), "a hub with one indexable city is noindex");
  assert.ok(!noidx("world/index.html"), "five indexable cities: the index earns its place");
  assert.ok(noidx("world/ca/index.html"), "two indexable cities in Canada: still a hub of fewer than three");
  assert.deepEqual(parseWorldSeo(/data-seo="([^"]*)"/.exec(out.files.get("world/gb/london/index.html"))[1]), { ups: 0, shops: 2, verified: 1 });
  assert.equal(WORLD_HUB_MIN_CITIES, 3);
});

test("lastmod moves only when the page does", () => {
  const again = buildWorld({ shops: fixture(), prev: out.stamps, day: "2026-12-05" });
  assert.deepEqual(again.stamps, out.stamps, "same shops, a later day: no stamp moves");
  const more = fixture().concat(shop({ name: "Gamma Matcha", lat: 51.52 }));
  const changed = buildWorld({ shops: more, prev: out.stamps, day: "2026-12-05" });
  assert.equal(changed.stamps["world/gb/london"][1], "2026-12-05", "a new shop moves London");
  assert.equal(changed.stamps["world/at/vienna"][1], "2026-11-28", "Vienna did not change");
});

test("every shop on a page has a Directions link, an address and structured data; hours only when printed", () => {
  const html = out.files.get("world/gb/london/index.html");
  assert.equal((html.match(/class="cv-go"/g) || []).length, 2);
  assert.match(html, /Hours: Mon-Fri 8 AM-5 PM/);
  const ld = seoParts(html).ld.join(" ");
  assert.match(ld, /"addressCountry":"GB"/);
  assert.match(ld, /"@type":"BreadcrumbList"/);
});

test("data/world.json lists the countries (box and count) and cities for the live map", () => {
  const w = JSON.parse(out.files.get("data/world.json"));
  assert.deepEqual(w.countries.map((c) => c.cc).sort(), ["AT", "CA", "FR", "GB", "IE"]);
  const lon = w.cities.find((c) => c.slug === "london");
  assert.equal(lon.cc, "GB");
  assert.equal(lon.n, 2);
  assert.equal(w.countries.find((c) => c.cc === "GB").bbox.length, 4);
});

test("the sitemap lists only world pages that earned an index", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "world-"));
  for (const [f, h] of out.files) if (f.endsWith(".html")) { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, h); }
  const got = extraPaths(root).filter((p) => p.startsWith("/world"));
  assert.ok(got.includes("/world/fr/lyon/") && got.includes("/world/at/vienna/") && got.includes("/world/ca/toronto/"));
  assert.ok(!got.includes("/world/ie/cork/") && !got.includes("/world/gb/") && !got.includes("/world/ca/") && got.includes("/world/"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("the home page's world links sit between markers", () => {
  const { countries } = groupWorld(fixture());
  const b = worldBlock(countries);
  assert.match(b, /^<!-- world:start -->/);
  assert.match(b, /<a href="\/world\/gb\/">United Kingdom<\/a>/);
  assert.ok(fs.readFileSync("site/index.html", "utf8").includes("<!-- world:start -->"));
});

test("committed world pages: a title with the country, and in the sitemap exactly when indexable", () => {
  const sm = fs.readFileSync("site/sitemap.xml", "utf8");
  const dirs = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name);
  let n = 0, indexable = 0;
  for (const cc of dirs("site/world")) for (const slug of dirs(`site/world/${cc}`)) {
    n++;
    const html = fs.readFileSync(`site/world/${cc}/${slug}/index.html`, "utf8");
    assert.match(/<title>([^<]*)/.exec(html)[1], /, [A-Z][A-Za-z .]+:/, `${cc}/${slug} title carries the country`);
    const inMap = sm.includes(`/world/${cc}/${slug}/`);
    assert.equal(inMap, !/name="robots" content="noindex/.test(html), `${cc}/${slug}: in the sitemap exactly when indexable`);
    if (inMap) indexable++;
  }
  assert.ok(n > 50 && indexable > 20, `${n} city pages, ${indexable} indexable`);
});

test("plurals read right: cities and countries, never citys", () => {
  const all = [...out.files.values()].filter((h) => typeof h === "string").join(" ");
  assert.doesNotMatch(all, /\bcitys\b|\bcountrys\b/);
  assert.match(out.files.get("world/index.html"), /5 countries/);
});

test("the confirmed-shops sentence agrees in number", () => {
  const html = [...out.files.values()].join(" ");
  assert.doesNotMatch(html, /\b[2-9] shops was\b/);
  const two = buildWorld({ shops: [shop({ name: "A", verified: true }), shop({ name: "B", verified: true }), shop({ name: "C" })], prev: {}, day: "2026-11-28" }).files.get("world/gb/london/index.html");
  assert.match(two, /2 shops were confirmed on the shop/);
});

test("no sticky button covers a listing on a world page; the lead card already has Open on the map", () => {
  for (const [f, h] of out.files) if (f.endsWith(".html")) assert.doesNotMatch(h, /cv-sticky/, f);
  assert.match(out.files.get("world/gb/london/index.html"), /Open London on the map/);
});

test("the live map says kilometres outside the US and the UK, and City or postcode abroad", () => {
  const app = fs.readFileSync("site/app.js", "utf8");
  assert.match(app, /function useKm\(\) \{ if \(!WORLD \|\| map\.isPre\) return false;/, "kilometres only in the world view");
  assert.match(app, /c\.lat > 49\.8 && c\.lat < 61 && c\.lng > -8\.7 && c\.lng < 1\.9/, "the UK keeps miles");
  assert.match(app, /distText: d != null \? distStr\(d\) : ""/);
  assert.doesNotMatch(app, /" mi<\/span>"|\+ " mi\."/, "no hard-coded miles left in the list and the nearest line");
  assert.match(app, /abroad \? "City or postcode" : "Zip or city"/);
});

test("a visible World button: on the opening view, the whole world with every shop, and back to the United States", () => {
  const app = fs.readFileSync("site/app.js", "utf8"), html = fs.readFileSync("site/index.html", "utf8");
  assert.match(html, /<button type="button" id="world" class="geo geo-world" hidden>World<\/button>/);
  assert.match(app, /function showWorld\(\)/);
  assert.match(app, /b\.textContent = WORLD \? "United States" : "World"/);
  assert.match(app, /if \(String\(v\)\.toLowerCase\(\) === "all"\) \{ showWorld\(\); return; \}/, "?world=all opens the world");
  assert.match(app, /btn\.hidden = WORLD \|\| !hawaiiHas/, "Hawaii steps aside in the world view");
  const dl = JSON.parse(JSON.stringify({}));
  void dl;
});

test("the deep link parser takes ?world= as all, a country, or a country and a city", async () => {
  const vm = await import("node:vm");
  const ctx = { window: {}, URLSearchParams };
  vm.runInNewContext(fs.readFileSync("site/deeplink.js", "utf8"), ctx);
  const DL = ctx.window.MatchaDeepLink;
  assert.equal(DL.parse("?world=ALL").world, "all");
  assert.equal(DL.parse("?world=GB/London").world, "gb/london");
  assert.equal(DL.parse("?world=gb").world, "gb");
  assert.equal(DL.parse("?world=../x").world, "");
  assert.equal(DL.parse("").world, "");
});
