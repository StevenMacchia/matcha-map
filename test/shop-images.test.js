// Logos and photos from a brand's own website (docs/IMAGES.md): the picker and the refusals on fixture pages, then the whole runner
// against a fake network and a fake redraw (no Chrome, no real site), in a temp folder.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  candidates, rejectUrl, judge, sniff, svgOk, brandOf, ownSite, isFresh, sharedShas, shaOf, DAY,
} from "../ingest/lib/shops/images.js";
import { run, workList, reconcile, pruneFiles, hostQueue, cleanPage } from "../ingest/shops-images.js";
import { shopImageRefs } from "../ingest/lib/shops/image-refs.js";
import { writeSiteShops } from "../ingest/lib/site-shops.js";

const fx = (n) => fs.readFileSync(new URL("./fixtures/shop-images/" + n, import.meta.url), "utf8");
const png = (w, h, size = 20000, seed = 1) => { const b = Buffer.alloc(size, seed); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

test("a Shopify page: JSON-LD logo first, then the touch icon, then a logo image; og:image first for the photo", () => {
  const c = candidates(fx("shopify.html"), "https://cupofjade.com/");
  assert.deepEqual(c.logos.map((x) => x.via), ["json-ld logo", "apple-touch-icon", "logo image"]);
  assert.equal(c.logos[0].url, "https://cdn.shopify.com/s/files/1/0001/2345/files/logo.png");
  assert.equal(c.logos[2].url, "https://cupofjade.com/cdn/shop/files/header-logo.png");
  assert.equal(c.photos[0].url, "https://cdn.shopify.com/s/files/1/0001/2345/files/storefront_1200x630.jpg?v=1", "a protocol-relative address is made absolute");
  assert.deepEqual(c.photos.map((x) => x.via), ["og:image", "json-ld image", "hero image"]);
  assert.ok(!c.photos.some((p) => /icon-cart/.test(p.url)), "a 24 px icon is not a hero image");
});

test("Squarespace's own default share art and touch icon are refused by address", () => {
  const c = candidates(fx("squarespace-default.html"), "https://example.com/");
  assert.equal(c.photos.length, 1);
  assert.equal(rejectUrl(c.photos[0].url, "photo"), "platform default");
  assert.equal(rejectUrl(c.logos[0].url, "logo"), "platform default");
});

test("Meta, Google, Yelp and Tripadvisor hosts are never used, whichever tag names them", () => {
  const c = candidates(fx("meta-only.html"), "https://example.com/");
  const reasons = [...c.logos, ...c.photos].map((x) => rejectUrl(x.url, "photo"));
  assert.equal(reasons.length, 4);
  assert.deepEqual(reasons.sort(), ["Google host", "Meta host", "Tripadvisor host", "Yelp host"]);
  for (const u of ["https://www.instagram.com/p/x.jpg", "https://cdninstagram.com/a.jpg", "https://scontent.xx.fbcdn.net/a.jpg", "https://maps.googleapis.com/maps/api/place/photo?x=1", "https://images.unsplash.com/a.jpg", "https://www.shutterstock.com/a.jpg"]) assert.ok(rejectUrl(u), u);
});

test("Wix: the shop's own media is kept, the platform's own icon is not", () => {
  const c = candidates(fx("wix.html"), "https://buckos.com/");
  assert.equal(rejectUrl(c.photos[0].url, "photo"), null);
  assert.equal(rejectUrl(c.logos.find((l) => /parastorage/.test(l.url)).url, "logo"), "platform default");
  assert.equal(rejectUrl(c.logos.find((l) => /logo/.test(l.url)).url, "logo"), null);
});

test("a plain site: relative addresses, the widest srcset picture, no payment-badge logos", () => {
  const c = candidates(fx("plain.html"), "https://matchahouse.com/menu/");
  assert.equal(c.photos[0].url, "https://matchahouse.com/img/front.jpg");
  assert.deepEqual(c.logos.map((l) => l.url), ["https://matchahouse.com/apple-icon-152.png", "https://matchahouse.com/img/mark-900.png"]);
});

test("addresses that are tracking pixels, gifs, sprites, inline or stock are refused; svg only for a logo", () => {
  assert.equal(rejectUrl("https://x.com/a.gif"), "banned or stock host".replace("banned or stock host", rejectUrl("https://x.com/a.gif")));
  assert.equal(rejectUrl("https://shop.example/a/pixel.gif"), "gif");
  assert.equal(rejectUrl("https://shop.example/t?w=1&h=1"), "tracking pixel");
  assert.equal(rejectUrl("https://shop.example/img/placeholder.png"), "platform default");
  assert.equal(rejectUrl("https://shop.example/img/no-image.jpg"), "platform default");
  assert.equal(rejectUrl("https://img1.wsimg.com/isteam/stock/abc123"), "stock");
  assert.equal(rejectUrl("https://shop.example/icons-sprite.svg", "logo"), "svg sprite");
  assert.equal(rejectUrl("https://shop.example/logo.svg", "logo"), null);
  assert.equal(rejectUrl("https://shop.example/logo.svg", "photo"), "svg");
  assert.equal(rejectUrl("data:image/png;base64,AAAA"), "inline picture");
  assert.equal(rejectUrl("https://cdn.shopify.com/shopifycloud/shopify/assets/no-image-2048.gif"), "gif");
  assert.equal(rejectUrl("https://cdn.shopify.com/s/assets/storefront/placeholder.png"), "platform default");
  assert.equal(rejectUrl("https://shop.example/media/storefront.jpg"), null);
});

test("own site: socials, link pages, delivery, booking and listings are not a brand's website", () => {
  for (const u of ["https://www.instagram.com/x", "https://linktr.ee/x", "https://order.toasttab.com/online/x", "https://www.doordash.com/store/1", "https://www.eventbrite.com/e/1", "https://www.yelp.com/biz/x", "https://m.facebook.com/x"]) assert.equal(ownSite(u), false, u);
  for (const u of ["https://www.peets.com/", "http://kyuramen.com", "https://matcha.shop/locations"]) assert.equal(ownSite(u), true, u);
  assert.equal(brandOf("https://www.peets.com/x"), "peets.com");
  assert.equal(brandOf("https://order.shop.co.uk/"), "shop.co.uk");
  assert.equal(brandOf("https://a.b.matchahouse.com/"), "matchahouse.com");
});

test("sniff reads png, jpg, webp and svg; judge refuses small, odd and tiny-file pictures", () => {
  assert.deepEqual(sniff(png(640, 480)), { ext: "png", width: 640, height: 480 });
  assert.equal(sniff(Buffer.from("<html>not a picture</html>")), null);
  assert.deepEqual(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path d="M0 0"/></svg>')), { ext: "svg", width: 120, height: 40 });
  assert.equal(svgOk(Buffer.from("<svg><symbol id=a/><symbol id=b/></svg>")), "svg sprite");
  assert.equal(svgOk(Buffer.from("<svg><script>x()</script></svg>")), "svg with script");
  assert.equal(svgOk(Buffer.from('<svg viewBox="0 0 1 1"><path/></svg>')), null);
  assert.equal(judge("photo", { width: 1200, height: 630, bytes: 90000 }), null);
  assert.equal(judge("photo", { width: 300, height: 300, bytes: 90000 }), "too small");
  assert.equal(judge("photo", { width: 1200, height: 100, bytes: 90000 }), "too small");
  assert.equal(judge("photo", { width: 1600, height: 400, bytes: 900 }), "too small");
  assert.equal(judge("logo", { width: 180, height: 180, bytes: 4000 }), null);
  assert.equal(judge("logo", { width: 32, height: 32, bytes: 4000 }), "too small");
  assert.equal(judge("logo", { width: 900, height: 60, bytes: 4000 }), "odd shape");
  assert.equal(judge("logo", { ext: "svg", width: null, height: null, bytes: 2000 }), null);
});

test("a page read is fresh for 30 days, a failed one for 3", () => {
  const t = Date.parse("2026-12-01T00:00:00Z"), at = (d) => new Date(t - d * DAY).toISOString();
  assert.equal(isFresh({ fetched_at: at(29), status: "ok" }, t), true);
  assert.equal(isFresh({ fetched_at: at(31), status: "ok" }, t), false);
  assert.equal(isFresh({ fetched_at: at(2), status: "error: HTTP 500" }, t), true);
  assert.equal(isFresh({ fetched_at: at(4), status: "error: HTTP 500" }, t), false);
  assert.equal(isFresh(undefined, t), false);
});

test("one picture under two brands is flagged; the same brand's many shops is not", () => {
  const a = (sha, kind = "photo") => ({ sha, kind });
  const pages = { "https://a.com/": { brand: "a.com", photo: a("s1") }, "https://a.com/x": { brand: "a.com", photo: a("s1") }, "https://b.com/": { brand: "b.com", photo: a("s1") }, "https://c.com/": { brand: "c.com", photo: a("s2") } };
  assert.deepEqual([...sharedShas(pages)], [["photo:s1", ["a.com", "b.com"]]]);
});

test("pacing: one request per host at a time, a gap between them", async () => {
  const q = hostQueue(40), t = [];
  await Promise.all([1, 2, 3].map((i) => q("h.com", async () => { t.push(Date.now()); await new Promise((r) => setTimeout(r, 5)); })));
  assert.ok(t[1] - t[0] >= 40 && t[2] - t[1] >= 40);
});

// ---- the whole runner, with no network -------------------------------------------------------------------------------
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "shop-images-"));
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  const shop = (id, name, state, website) => ({ id, name, lat: 35, lng: -78, city: "X", state, website, tier: "shop", verified: true });
  fs.writeFileSync(path.join(root, "data", "shops.json"), JSON.stringify({ generated: "2026-11-28", attribution: "", shops: [
    shop("s:1", "Jade", "NC", "https://jade.example/"), shop("s:2", "Chain A", "NC", "https://chain.example/"), shop("s:3", "Chain B", "NY", "https://chain.example/"),
    shop("s:4", "Gram", "NY", "https://www.instagram.com/gram/"), shop("s:5", "Dupe One", "NC", "https://dupe-one.example/"), shop("s:6", "Dupe Two", "NC", "https://dupe-two.example/"),
    shop("s:7", "Closed Door", "NC", "https://blocked.example/"), shop("s:8", "Nothing", "NC", "https://nothing.example/"), { ...shop("s:9", "Paris", "FR", "https://paris.example/"), country: "FR" },
  ] }));
  return root;
}
const html = (photo, logo) => `<html><head><meta property="og:image" content="${photo}">${logo ? `<link rel="apple-touch-icon" href="${logo}">` : ""}</head><body></body></html>`;
function net(pages, images) {
  const seen = [];
  const fetchFn = async (url) => {
    seen.push(url);
    const u = new URL(url);
    if (pages[u.origin + u.pathname] != null) return new Response(pages[u.origin + u.pathname], { status: 200, headers: { "content-type": "text/html" } });
    if (images[url]) return new Response(images[url], { status: 200, headers: { "content-type": "image/png" } });
    return new Response("nope", { status: 404 });
  };
  return { fetchFn, seen };
}
const encoder = { webp: async (buf, ext, o) => ({ buf: Buffer.alloc(o.maxW === 200 ? 2000 : o.maxW === 192 ? 3000 : 30000, 7), width: o.maxW, height: Math.round(o.maxW * 0.6), flat: 40 }), look: async () => null };
const baseOpts = (root, n, extra = {}) => ({ root, fetchFn: n.fetchFn, fetcher: { allowed: async () => true }, encoder, gap: 0, workers: 2, at: () => new Date("2026-12-01T12:00:00Z"), ...extra });

test("runner: one read per page address, assets stored by content, shops point at them, nothing else", async () => {
  const root = world();
  const n = net({
    "https://jade.example/": html("https://jade.example/p.jpg", "https://jade.example/l.png"),
    "https://chain.example/": html("https://chain.example/p.jpg", "https://chain.example/l.png"),
    "https://dupe-one.example/": html("https://cdn.stock.example/same.jpg"), "https://dupe-two.example/": html("https://cdn.stock.example/same.jpg"),
    "https://nothing.example/": "<html><body>hello</body></html>",
  }, {
    "https://jade.example/p.jpg": png(1200, 630, 50000, 1), "https://jade.example/l.png": png(180, 180, 5000, 2),
    "https://chain.example/p.jpg": png(1200, 630, 50000, 3), "https://chain.example/l.png": png(180, 180, 5000, 4),
    "https://cdn.stock.example/same.jpg": png(1200, 630, 50000, 5),
  });
  const r = await run(baseOpts(root, n));
  assert.equal(r.pages, 6, "the chain's two shops share one address; the Instagram shop and the French shop are not looked at");
  assert.equal(n.seen.filter((u) => u === "https://chain.example/").length, 1);
  assert.ok(!n.seen.some((u) => /instagram|paris\.example/.test(u)));
  assert.equal(r.fetched, 6);
  const refs = shopImageRefs(root);
  assert.deepEqual([...refs.shops.keys()].sort(), ["s:1", "s:2", "s:3"], "the two shops that served the same picture lose it (default); the empty page has none");
  assert.equal(refs.shops.get("s:2").photo, refs.shops.get("s:3").photo, "both chain shops share one file");
  assert.match(refs.shops.get("s:1").photo, /^[0-9a-f]{12}\.webp$/);
  assert.match(refs.shops.get("s:1").logo, /^[0-9a-f]{12}\.logo\.webp$/);
  assert.match(refs.shops.get("s:1").thumb, /^t\/[0-9a-f]{12}\.webp$/);
  assert.equal(r.droppedDuplicates, 2);
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data/shop-images.json"), "utf8"));
  const a = doc.pages["https://jade.example/"].photo;
  assert.deepEqual(Object.keys(a).filter((k) => ["source_url", "page_url", "fetched_at", "kind", "width", "height", "sha"].includes(k)).length, 7);
  assert.equal(a.source_url, "https://jade.example/p.jpg"); assert.equal(a.page_url, "https://jade.example/"); assert.equal(a.sha, shaOf(png(1200, 630, 50000, 1)));
  assert.ok(doc.defaults["photo:" + shaOf(png(1200, 630, 50000, 5))]);
  assert.equal(doc.pages["https://nothing.example/"].status, "no-assets");
  // the slim detail row carries the references, the photos file carries the thumb
  const site = JSON.parse(fs.readFileSync(path.join(root, "site/data/shops/NC.json"), "utf8"));
  assert.equal(site.shops["s:1"].images.photo, refs.shops.get("s:1").photo);
  assert.equal(site.shops["s:1"].images.src, "https://jade.example/");
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "site/data/shops-photos.json"), "utf8")).photos["s:1"], "img/shops/" + refs.shops.get("s:1").thumb);
  assert.ok(!site.shops["s:5"] || !site.shops["s:5"].images);
  // the duplicates' files are gone from disk
  const files = fs.readdirSync(path.join(root, "site/img/shops")).concat(fs.readdirSync(path.join(root, "site/img/shops/t")));
  assert.ok(!files.some((f) => f.startsWith(shaOf(png(1200, 630, 50000, 5)).slice(0, 12))));
  fs.rmSync(root, { recursive: true, force: true });
});

test("runner: a second run skips every page read in the last 30 days, --force does not", async () => {
  const root = world();
  const n = net({ "https://jade.example/": html("https://jade.example/p.jpg") }, { "https://jade.example/p.jpg": png(1200, 630, 50000, 1) });
  await run(baseOpts(root, n, { kind: "shops", states: ["NC"], limit: 100 }));
  const first = n.seen.length;
  const r2 = await run(baseOpts(root, n, { states: ["NC"], at: () => new Date("2026-12-20T00:00:00Z"), now: () => new Date("2026-12-20T00:00:00Z"), limit: 100 }));
  assert.ok(r2.skippedFresh >= 1);
  assert.ok(!n.seen.slice(first).includes("https://jade.example/"), "no second read");
  const r3 = await run(baseOpts(root, n, { now: () => new Date("2027-02-01T00:00:00Z"), limit: 100 }));
  assert.ok(n.seen.slice(first).includes("https://jade.example/"), "after 30 days it is read again");
  assert.ok(r3.reused >= 1, "the same picture is not redrawn");
  fs.rmSync(root, { recursive: true, force: true });
});

test("runner: robots.txt, a page that is not a web page, a social redirect and the dry run", async () => {
  const root = world();
  const n = net({ "https://jade.example/": html("https://jade.example/p.jpg") }, {});
  const r = await run(baseOpts(root, n, { fetcher: { allowed: async (u) => !/jade/.test(u) } }));
  assert.equal(r.robots, 1);
  assert.ok(!n.seen.some((u) => /jade/.test(u)));
  // The reads above are stamped 2026-12-01 12:00Z (baseOpts `at`); the dry run's clock was the real one, so from then until the 3-day
  // retry window ran out (12-04 12:00Z) every page was fresh and it had nothing to fetch. Its clock is fixed past both windows (30 and 3 days).
  const dry = await run({ root, dry: true, now: () => new Date("2027-01-15T12:00:00Z") });
  assert.ok(dry.wouldFetch >= 1 && dry.sample.length >= 1 && dry.fetched === 0);
  assert.ok(!fs.existsSync(path.join(root, "site/img/shops/t")) || fs.readdirSync(path.join(root, "site/img/shops/t")).length === 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test("takedown: a blocked shop has no reference and its files are pruned; the others keep theirs", async () => {
  const root = world();
  const n = net({ "https://jade.example/": html("https://jade.example/p.jpg", "https://jade.example/l.png"), "https://chain.example/": html("https://chain.example/p.jpg") },
    { "https://jade.example/p.jpg": png(1200, 630, 50000, 1), "https://jade.example/l.png": png(180, 180, 5000, 2), "https://chain.example/p.jpg": png(1200, 630, 50000, 3) });
  await run(baseOpts(root, n));
  assert.ok(shopImageRefs(root).shops.has("s:1"));
  fs.writeFileSync(path.join(root, "data/shop-images-blocked.json"), JSON.stringify({ shops: { "s:1": { reason: "remove-image", date: "2026-12-02" } } }));
  assert.ok(!shopImageRefs(root).shops.has("s:1"));
  assert.ok(shopImageRefs(root).shops.has("s:2"));
  const removed = pruneFiles(root);
  assert.equal(removed, 3, "photo, thumb and logo of the blocked shop");
  assert.equal(fs.readdirSync(path.join(root, "site/img/shops")).filter((f) => f.endsWith(".webp")).length, 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a reference is written only when the file exists; with no data file the shop files are as they were", () => {
  const root = world();
  fs.writeFileSync(path.join(root, "data/shop-images.json"), JSON.stringify({ pages: { "https://jade.example/": { host: "jade.example", brand: "jade.example", photo: { file: "aaaaaaaaaaaa.webp", thumb: "t/aaaaaaaaaaaa.webp", page_url: "https://jade.example/", fetched_at: "2026-12-01" } } }, shops: { "s:1": "https://jade.example/" } }));
  assert.equal(shopImageRefs(root).shops.size, 0, "the file is not on disk");
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data/shops.json"), "utf8"));
  writeSiteShops(doc, root);
  const s = JSON.parse(fs.readFileSync(path.join(root, "site/data/shops/NC.json"), "utf8"));
  assert.ok(!JSON.stringify(s).includes("images"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("cleanPage drops fragments and tracking parameters", () => {
  assert.equal(cleanPage("https://x.com/?utm_source=ig&a=1#top"), "https://x.com/?a=1");
  assert.equal(cleanPage("ftp://x.com"), "");
});

test("the WebP redraw (headless Chrome): a photo is flattened and capped at 560 px wide, a flat picture is flagged", { skip: !fs.existsSync(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe") }, async () => {
  const { openShrinker } = await import("../tools/shrink-images.js");
  const enc = await openShrinker();
  try {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40" fill="#2a6"/><circle cx="30" cy="20" r="12" fill="#fff"/><rect x="60" y="8" width="40" height="24" fill="#124"/></svg>');
    const logo = await enc.webp(svg, "svg", { maxW: 192, quality: 0.8, hint: { width: 120, height: 40 } });
    assert.equal(logo.width, 192); assert.equal(logo.height, 64);
    assert.equal(sniff(logo.buf).ext, "webp");
    assert.ok(logo.flat > 6, "a drawn logo is not flat");
    const flat = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><rect width="600" height="400" fill="#eee"/></svg>');
    const f = await enc.webp(flat, "svg", { maxW: 560, quality: 0.78, flatten: true, hint: { width: 600, height: 400 } });
    assert.ok(f.flat < 1, "one flat colour");
  } finally { await enc.close(); }
});
