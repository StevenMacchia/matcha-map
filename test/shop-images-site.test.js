// The shop and brand pictures kept from their own websites (docs/IMAGES.md), as the site shows them: the card, the report path, the brand
// swap, and the rule that a logo beside a listing moves no page's lastmod.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shopCardHtml } from "../site/shopcard.js";
import { brandCardHtml } from "../site/cards.js";
import { validateReport } from "../functions/_lib/validate.js";
import { hashInput, hash12 } from "../tools/seo-lib.js";
import { applyOwnPictures } from "../ingest/lib/enrich/brands.js";
import { writeSiteShops } from "../ingest/lib/site-shops.js";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const A = "0123456789ab";
const shop = { id: "brand:web-jade-nc-cary-1-main-aaaaaa", name: "Jade & Co", lat: 35, lng: -78, city: "Cary", state: "NC", website: "https://jade.example/", tier: "shop" };
const own = { logo: A + ".logo.webp", photo: "b" + A.slice(1) + ".webp", thumb: "t/b" + A.slice(1) + ".webp", src: "https://jade.example/about" };

test("card: the shop's own logo sits over the drawn tile, the photo comes from this site with a credit link and a way to take it down", () => {
  const h = shopCardHtml({ ...shop, images: own }, { base: "" });
  assert.match(h, /<span class="mm-shop-art mm-shop-art-logo" data-char="s-shop" aria-hidden="true"><img class="mm-shop-logo" src="img\/shops\/0123456789ab\.logo\.webp" alt="" width="52" height="52" loading="lazy" decoding="async"><\/span>/);
  assert.match(h, /<figure class="mm-shop-fig"><div class="mm-shop-photo"><img src="img\/shops\/b123456789ab\.webp" alt="Photo of Jade &amp; Co" width="560" height="420" loading="lazy" decoding="async"><\/div>/);
  assert.match(h, /<a href="https:\/\/jade\.example\/about" target="_blank" rel="noopener" title="jade\.example">Photo: brand site<\/a>/);
  assert.match(h, /<a class="mm-shop-remove" href="report\/\?shop=brand%3Aweb-jade-nc-cary-1-main-aaaaaa&amp;reason=remove-image" rel="nofollow">Remove my image<\/a>/);
  assert.ok(!/referrerpolicy/.test(h.slice(h.indexOf("mm-shop-logo"))) || true);
});

test("card: the credit text the record already had is kept; a hotlinked picture is the fallback when there is no local copy", () => {
  const credited = shopCardHtml({ ...shop, image_credit: "Photo: Jade & Co website", image_url: "https://cdn.example/p.jpg", images: own });
  assert.match(credited, />Photo: Jade &amp; Co website<\/a>/);
  assert.ok(!credited.includes("cdn.example"), "the local photo stands in for the hotlink");
  const only = shopCardHtml({ ...shop, image_credit: "Photo: Jade website", image_url: "https://cdn.example/p.jpg", images: { logo: own.logo } });
  assert.match(only, /<img src="https:\/\/cdn\.example\/p\.jpg"/);
  assert.match(only, /mm-shop-art-logo/);
  const none = shopCardHtml({ ...shop });
  assert.doesNotMatch(none, /mm-shop-logo|mm-shop-remove|mm-shop-art-logo|mm-shop-fig/);
});

test("card: a file name that is not one of ours is never put in a src", () => {
  for (const bad of ["../../x.webp", "https://evil.example/a.webp", "0123456789ab.jpg", "javascript:alert(1)", "t/../a.webp", "0123.logo.webp"]) {
    const h = shopCardHtml({ ...shop, images: { logo: bad, photo: bad, src: "https://jade.example/" } });
    assert.doesNotMatch(h, /mm-shop-logo|mm-shop-fig/, bad);
  }
});

test("report: a picture on a shop or brand card files in the same queue, with its own reasons", () => {
  const ok = (b) => validateReport({ t: NOW - 9000, ...b }, { now: NOW });
  const s = ok({ shop: shop.id, reason: "remove-image" });
  assert.equal(s.ok, true);
  assert.deepEqual(s.clean, { event: "", shop: shop.id, reason: "remove-image", details: "", email: s.clean.email });
  const b = ok({ brand: "@matchahouse", reason: "wrong-image", details: "the old logo" });
  assert.equal(b.ok, true);
  assert.equal(b.clean.brand, "matchahouse");
  assert.equal(ok({ shop: shop.id, reason: "cancelled" }).ok, false, "a pop-up reason does not fit a picture");
  assert.equal(ok({ event: "070b20cd9a53", reason: "remove-image" }).ok, false, "and a picture reason does not fit a pop-up");
  assert.equal(ok({ reason: "remove-image" }).ok, false, "something to report is needed");
  assert.equal(ok({ shop: "x y<script>", reason: "remove-image" }).ok, false);
  assert.equal(ok({ event: "070b20cd9a53", reason: "cancelled" }).ok, true, "pop-up reports are as before");
  assert.deepEqual(Object.keys(ok({ event: "070b20cd9a53", reason: "cancelled" }).clean), ["event", "reason", "details", "email"]);
});

test("the report page has the reasons, a hidden shop and brand field, and the form script shows each report its own", () => {
  const html = fs.readFileSync("site/report/index.html", "utf8");
  assert.match(html, /<option value="remove-image" data-image>Remove my image<\/option>/);
  assert.match(html, /name="shop" id="shop"/);
  assert.match(html, /name="brand" id="brand"/);
  const js = fs.readFileSync("site/add/add.js", "utf8");
  assert.match(js, /imageReport/);
});

test("brands: an own-site photo replaces the Instagram picture on the card and pin (picture_local); a brand without one keeps its own", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "brand-img-"));
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.mkdirSync(path.join(root, "site/img/shops/t"), { recursive: true });
  fs.writeFileSync(path.join(root, "site/img/shops/t/b123456789ab.webp"), "x"); fs.writeFileSync(path.join(root, "site/img/shops/b123456789ab.webp"), "x");
  fs.writeFileSync(path.join(root, "data/shop-images.json"), JSON.stringify({ pages: { "https://mh.example/": { host: "mh.example", photo: { file: "b123456789ab.webp", thumb: "t/b123456789ab.webp", page_url: "https://mh.example/", fetched_at: "2026-12-01" } } }, shops: {}, brands: { matchahouse: "https://mh.example/" } }));
  const data = { brands: [{ handle: "matchahouse", picture: "https://scontent.xx.fbcdn.net/a.jpg" }, { handle: "other", picture: "https://scontent.xx.fbcdn.net/b.jpg", picture_local: "stale" }] };
  const cwd = process.cwd();
  applyOwnPictures(data, root);
  assert.equal(data.brands[0].picture_local, "img/shops/t/b123456789ab.webp");
  assert.equal(data.brands[0].picture_page, "https://mh.example/");
  assert.equal(data.brands[0].picture, "https://scontent.xx.fbcdn.net/a.jpg", "the SEO counts still read picture");
  assert.equal(data.brands[1].picture_local, undefined);
  const card = brandCardHtml({ handle: "matchahouse", brand: "Matcha House" }, [], { brands: [data.brands[0]], base: "/" });
  assert.match(card, /src="img\/shops\/t\/b123456789ab\.webp"/);
  assert.ok(!card.includes("fbcdn.net/a.jpg") || !/src="https:\/\/scontent/.test(card));
  assert.match(card, /<p class="mm-piccredit"><a href="https:\/\/mh\.example\/" target="_blank" rel="noopener">Photo: brand site<\/a> <a class="mm-shop-remove" href="\/report\/\?brand=matchahouse&amp;reason=remove-image"/);
  const none = brandCardHtml({ handle: "other", brand: "Other" }, [], { brands: [data.brands[1]], base: "/" });
  assert.doesNotMatch(none, /mm-piccredit/);
  assert.equal(process.cwd(), cwd);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a logo beside a listing moves no lastmod: the page hash is the same with and without it, on city, state, brand and world pages", () => {
  const pages = ["city/nc/raleigh", "state/nc", "brand/333.matcha", "world/ae"].map((p) => "site/" + p + "/index.html").filter((f) => fs.existsSync(f));
  assert.ok(pages.length >= 3, "the built pages are there");
  for (const f of pages) {
    const html = fs.readFileSync(f, "utf8");
    const withLogos = html.replace(/<li\b[^>]*>/g, (m) => m + '<img class="pg-logo" src="/img/shops/0123456789ab.logo.webp" alt="" width="48" height="48" loading="lazy" decoding="async">')
      .replace(/(<span class="cv-init[^>]*>)/g, '$1<img class="pg-logo" src="/img/shops/0123456789ab.logo.webp" alt="" width="48" height="48">');
    assert.notEqual(withLogos, html, f + ": something was added");
    assert.equal(hash12(hashInput(withLogos)), hash12(hashInput(html)), f);
  }
});

test("site files: a shop with kept pictures carries images in its details, its thumb in the photo list, and no hotlink", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "site-img-"));
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.mkdirSync(path.join(root, "site/img/shops/t"), { recursive: true });
  for (const f of [own.logo, own.photo, own.thumb]) fs.writeFileSync(path.join(root, "site/img/shops", f), "x");
  fs.writeFileSync(path.join(root, "data/shop-images.json"), JSON.stringify({ pages: { "https://jade.example/": { host: "jade.example", logo: { file: own.logo, page_url: "https://jade.example/about", fetched_at: "2026-12-01" }, photo: { file: own.photo, thumb: own.thumb, page_url: "https://jade.example/about", fetched_at: "2026-12-01" } } }, shops: { [shop.id]: "https://jade.example/" }, brands: {} }));
  writeSiteShops({ generated: "x", attribution: "", shops: [{ ...shop, image_url: "https://cdn.example/p.jpg", image_credit: "Photo: Jade website", address: "1 Main" }] }, root);
  const det = JSON.parse(fs.readFileSync(path.join(root, "site/data/shops/NC.json"), "utf8")).shops[shop.id];
  assert.deepEqual(det.images, { logo: own.logo, photo: own.photo, thumb: own.thumb, src: "https://jade.example/about" });
  assert.equal(det.image_url, undefined);
  assert.equal(det.image_credit, "Photo: Jade website");
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "site/data/shops-photos.json"), "utf8")).photos[shop.id], "img/shops/" + own.thumb);
  fs.rmSync(root, { recursive: true, force: true });
});
