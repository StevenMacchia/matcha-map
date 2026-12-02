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

test("each shop card has See on the map, each mini-map dot is a link, and the header's Open the map goes to this city", () => {
  const bad = [];
  for (const { slug, html } of pages) {
    const cards = (html.match(/<li class="cv-shop">/g) || []).length, links = (html.match(/<a class="cv-tomap" href="\/\?shop=/g) || []).length;
    if (cards !== links) bad.push(`${slug}: ${cards} shop cards, ${links} links`);
    const svg = (/<svg class="cv-mapsvg"[\s\S]*?<\/svg>/.exec(html) || [""])[0];
    const dots = (svg.match(/<g transform="translate\(/g) || []).length, linked = (svg.match(/<a href="\/\?(?:shop|event)=[^"]*" data-tomap aria-label=/g) || []).length;
    if (dots !== linked) bad.push(`${slug}: ${dots} dots, ${linked} linked`);
    if (!html.includes(`<a class="pg-map" href="/?city=${slug}&amp;from=city:${slug}">Open the map</a>`)) bad.push(`${slug}: header button`);
    if (bad.length > 10) break;
  }
  assert.deepEqual(bad.slice(0, 10), []);
});
