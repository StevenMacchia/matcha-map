// City pages send visitors into the map at the right spot, and say which page sent them (docs/METRICS.md, "City pages to the map").
// Reads the committed pages under site/city/: every link into the map carries from=city:<this page's slug>, opens something the app
// can open (site/deeplink.js), and every shop card and mini-map dot has its link.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ctx = { window: {}, URLSearchParams };
vm.runInNewContext(fs.readFileSync("site/deeplink.js", "utf8"), ctx);
const DL = ctx.window.MatchaDeepLink;
const pages = [];
for (const st of fs.readdirSync("site/city")) for (const c of fs.readdirSync(path.join("site/city", st))) {
  const f = path.join("site/city", st, c, "index.html");
  if (fs.existsSync(f)) pages.push({ slug: `${c}-${st}`, html: fs.readFileSync(f, "utf8") });
}

test("every link from a city page into the map is tagged with that page and opens a city, an event or a shop", () => {
  assert.ok(pages.length > 2000, `city pages: ${pages.length}`);
  const bad = [];
  for (const { slug, html } of pages) {
    for (const m of html.matchAll(/href="(\/\?[^"]*)"/g)) {
      const u = m[1].replace(/&amp;/g, "&"), q = new URLSearchParams(u.slice(2)), d = DL.parse(u.slice(1));
      if (q.get("from") !== `city:${slug}`) bad.push(`${slug}: ${u} (tag)`);
      if (!(d.city || d.event || d.shop)) bad.push(`${slug}: ${u} (opens nothing)`);
    }
    if (bad.length > 10) break;
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test("each shop has See on the map, the hero opens this city on the map (the crop, or every dot of the drawn map), and so does the header", () => {
  const bad = [];
  for (const { slug, html } of pages) {
    const shops = (html.match(/<(?:li class="cafe"|article class="feature)/g) || []).length, links = (html.match(/<a href="\/\?shop=[^"]*" data-tomap data-boiler>See on the map<\/a>/g) || []).length;
    if (shops !== links) bad.push(`${slug}: ${shops} shops, ${links} links`);
    const svg = (/<svg class="cv-mapsvg"[\s\S]*?<\/svg>/.exec(html) || [""])[0];
    const dots = (svg.match(/<g transform="translate\(/g) || []).length, linked = (svg.match(/<a href="\/\?(?:shop|event)=[^"]*" data-tomap aria-label=/g) || []).length;
    if (dots !== linked) bad.push(`${slug}: ${dots} dots, ${linked} linked`);
    const crop = /<a class="hero-map" href="\/\?city=([^&"]+)&amp;from=city:\1"[^>]*><img src="\/city-crops\/[a-z]{2}\/[a-z0-9-]+\.webp\?v=[0-9a-f]{10}"/.exec(html);
    if (crop && crop[1] !== slug) bad.push(`${slug}: hero crop opens ${crop[1]}`);
    if (!crop && svg && !linked && !/class="hero-map drawn"/.test(html)) bad.push(`${slug}: hero`);
    if (!html.includes(`<a class="topmap" href="/?city=${slug}&amp;from=city:${slug}">Open the map</a>`)) bad.push(`${slug}: header button`);
    if (bad.length > 10) break;
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test("every city with a crop on disk shows it as the hero; the others keep the drawn map", () => {
  const crops = JSON.parse(fs.readFileSync("data/city-crops.json", "utf8"));
  let withCrop = 0, drawn = 0;
  for (const { slug, html } of pages) {
    const [st] = slug.match(/[a-z]{2}$/), city = slug.slice(0, -3), k = `${st}/${city}`;
    const has = /<a class="hero-map"[^>]*><img src="\/city-crops\//.test(html);
    if (crops[k] && fs.existsSync(`site/city-crops/${k}.webp`)) { assert.ok(has, `${k}: crop not shown`); assert.ok(html.includes(`/city-crops/${k}.webp?v=${crops[k].hash}`), k); withCrop++; }
    else { assert.ok(!has, `${k}: crop shown without one on disk`); if (/class="hero-map drawn"/.test(html)) drawn++; }
  }
  assert.ok(withCrop >= 80, `${withCrop} heroes from crops`); assert.ok(drawn > 500, `${drawn} drawn heroes`);
});

test("every brand a city page links to has its page (or a 301), and every drink drawing a page shows is on disk", () => {
  const brands = new Set(fs.readdirSync("site/brand").filter((b) => fs.existsSync(`site/brand/${b}/index.html`)));
  const redirects = fs.readFileSync("site/_redirects", "utf8");
  const bad = [];
  for (const { slug, html } of pages) {
    for (const m of html.matchAll(/href="\/brand\/([^/"]+)\/"/g)) if (!brands.has(m[1]) && !redirects.includes(`/brand/${m[1]}/ `)) bad.push(`${slug}: /brand/${m[1]}/`);
    for (const m of html.matchAll(/src="\/city-assets\/drinks\/([0-9a-f]+\.svg)"/g)) if (!fs.existsSync(`site/city-assets/drinks/${m[1]}`)) bad.push(`${slug}: drink ${m[1]}`);
    if (bad.length > 10) break;
  }
  assert.deepEqual(bad.slice(0, 10), []);
});
