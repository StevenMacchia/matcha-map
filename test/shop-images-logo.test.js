// A logo is not a photo (docs/IMAGES.md): 42 & Lawrence set its logo inside a thick black frame as og:image, and the card showed it as a hero.
// The picker refuses a "photo" that is the logo (same address or sha), that looks like a logo (few colours, uniform edge bands) or that is a small
// square (tried last), and `recheckPhotos` applies the same rules to the pictures already kept, with no network.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { logoLike, squareSmall, isFresh, sniff } from "../ingest/lib/shops/images.js";
import { run, recheckPhotos } from "../ingest/shops-images.js";

const png = (w, h, size = 20000, seed = 1) => { const b = Buffer.alloc(size, seed); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
// 64 x 64 samples: a photo (every pixel its own colour), a framed logo (white with a thick black frame), a photo with black bars either side
const sampleOf = (fn) => { const data = Buffer.alloc(64 * 64 * 3); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) data.set(fn(x, y), (y * 64 + x) * 3); return { w: 64, h: 64, data }; };
const pix = (x, y) => [(x * 4 + y * 3) % 256, (x * 7 + y * 5 + 40) % 256, (x * 2 + y * 9 + 90) % 256];
const PHOTO = sampleOf(pix);
const FRAMED = sampleOf((x, y) => (x < 8 || x >= 56 || y < 8 || y >= 56 ? [0, 0, 0] : [255, 255, 255]));
const BARS = sampleOf((x, y) => (x < 10 || x >= 54 ? [0, 0, 0] : pix(x, y)));

test("logoLike: a framed logo and black bars are logos; a photo is not; a bottle on white is not", () => {
  assert.equal(logoLike(FRAMED), "looks like a logo", "white with a thick black frame (the 42 & Lawrence picture)");
  assert.equal(logoLike(BARS), "looks like a logo", "black bars either side");
  assert.equal(logoLike(PHOTO), null);
  const product = sampleOf((x, y) => (Math.hypot(x - 32, y - 32) < 20 ? [(x * 9) % 256, (y * 7 + 60) % 256, (x * 3 + y * 3) % 256] : [250, 250, 250]));
  assert.equal(logoLike(product), null, "the ground is one colour, the bottle is many");
  assert.equal(logoLike(null), null);
  assert.equal(logoLike({ w: 64, h: 64, data: Buffer.alloc(64 * 64 * 3, 255) }), "looks like a logo", "one flat colour");
});

test("squareSmall: square or nearly square and under 800 px wide", () => {
  assert.equal(squareSmall({ width: 400, height: 400 }), true);
  assert.equal(squareSmall({ width: 700, height: 640 }), true);
  assert.equal(squareSmall({ width: 800, height: 800 }), false);
  assert.equal(squareSmall({ width: 1200, height: 630 }), false);
  assert.equal(squareSmall({ width: 600, height: 400 }), false);
});

test("the real 42 & Lawrence picture kept on disk is read as a logo by the Chrome redraw, and photos are not all flagged", { skip: !fs.existsSync(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe") || !fs.existsSync("site/img/shops/f8b8c7bc24d8.webp") }, async () => {
  const { openShrinker } = await import("../tools/shrink-images.js");
  const enc = await openShrinker();
  try {
    assert.equal(logoLike(await enc.look(fs.readFileSync("site/img/shops/f8b8c7bc24d8.webp"), "webp")), "looks like a logo");
    const photos = fs.readdirSync("site/img/shops").filter((f) => /^[0-9a-f]{12}\.webp$/.test(f) && f !== "f8b8c7bc24d8.webp").slice(0, 25);
    let flagged = 0;
    for (const f of photos) if (logoLike(await enc.look(fs.readFileSync("site/img/shops/" + f), "webp"))) flagged++;
    assert.ok(flagged < photos.length / 2, `${flagged} of ${photos.length} kept photos flagged`);
  } finally { await enc.close(); }
});

// ---- the runner, with no network ----------------------------------------------------------------------------------------
function world(hosts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "shop-images-logo-"));
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  const shops = hosts.map((h, i) => ({ id: "s:" + i, name: "S" + i, lat: 35, lng: -78, city: "X", state: "NC", website: "https://" + h + "/", tier: "shop", verified: true }));
  fs.writeFileSync(path.join(root, "data", "shops.json"), JSON.stringify({ generated: "x", attribution: "", shops }));
  return root;
}
function net(pages, images) {
  return async (url) => {
    const u = new URL(url);
    if (pages[u.origin + u.pathname] != null) return new Response(pages[u.origin + u.pathname], { status: 200, headers: { "content-type": "text/html" } });
    if (images[url]) return new Response(images[url], { status: 200, headers: { "content-type": "image/png" } });
    return new Response("nope", { status: 404 });
  };
}
const encoder = { webp: async (buf, ext, o) => ({ buf: Buffer.alloc(o.maxW === 200 ? 2000 : o.maxW === 192 ? 3000 : 30000, 7), width: o.maxW, height: Math.round(o.maxW * 0.6), flat: 40, sample: PHOTO }), look: async (buf) => (buf.length === 11 ? FRAMED : PHOTO) };
const opts = (root, fetchFn) => ({ root, fetchFn, fetcher: { allowed: async () => true }, encoder, gap: 0, workers: 2, at: () => new Date("2026-12-01T12:00:00Z") });

test("runner: a photo at the logo's own address is skipped and the logo kept; a small square og:image yields to the next candidate", async () => {
  const root = world(["logo-as-og.example", "square.example", "squareonly.example"]);
  const ld = (img) => `<script type="application/ld+json">{"@type":"Restaurant","image":"${img}"}</script>`;
  const fetchFn = net({
    "https://logo-as-og.example/": `<html><head><meta property="og:image" content="https://logo-as-og.example/brand.png"><link rel="apple-touch-icon" href="https://logo-as-og.example/brand.png"></head></html>`,
    "https://square.example/": `<html><head><meta property="og:image" content="https://square.example/sq.png">${ld("https://square.example/wide.jpg")}</head></html>`,
    "https://squareonly.example/": `<html><head><meta property="og:image" content="https://squareonly.example/sq.png"></head></html>`,
  }, {
    "https://logo-as-og.example/brand.png": png(500, 500, 30000, 1),
    "https://square.example/sq.png": png(400, 400, 30000, 2), "https://square.example/wide.jpg": png(1200, 630, 50000, 3),
    "https://squareonly.example/sq.png": png(400, 400, 30000, 4),
  });
  const r = await run(opts(root, fetchFn));
  assert.equal(r.fetched, 3);
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data/shop-images.json"), "utf8"));
  const a = doc.pages["https://logo-as-og.example/"];
  assert.ok(a.logo && !a.photo, "same address as the logo: no photo, the logo stays");
  assert.ok(a.rejected.some((x) => x.kind === "photo" && x.reason === "photo is the logo"));
  const b = doc.pages["https://square.example/"];
  assert.equal(b.photo.source_url, "https://square.example/wide.jpg", "the wide picture goes first");
  assert.equal(b.photo.src_width, 1200); assert.equal(b.photo.src_height, 630);
  const c = doc.pages["https://squareonly.example/"];
  assert.equal(c.photo.source_url, "https://squareonly.example/sq.png", "with nothing else, the small square one stays when it passes");
  fs.rmSync(root, { recursive: true, force: true });
});

test("runner: a photo that looks like a logo (the Chrome sample says so) is refused and the page has no photo", async () => {
  const root = world(["framed.example"]);
  const fetchFn = net({ "https://framed.example/": `<html><head><meta property="og:image" content="https://framed.example/hero.png"></head></html>` }, { "https://framed.example/hero.png": png(1200, 630, 30000, 9) });
  const r = await run({ ...opts(root, fetchFn), encoder: { ...encoder, webp: async (buf, ext, o) => ({ ...(await encoder.webp(buf, ext, o)), sample: FRAMED }) } });
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data/shop-images.json"), "utf8"));
  assert.equal(doc.pages["https://framed.example/"].photo, null);
  assert.equal(r.rejected["looks like a logo"], 1);
  assert.equal(fs.existsSync(path.join(root, "site/img/shops")) ? fs.readdirSync(path.join(root, "site/img/shops")).filter((f) => f.endsWith(".webp")).length : 0, 0, "no file written for it");
  fs.rmSync(root, { recursive: true, force: true });
});

test("recheck: kept photos are judged again with no network; logos in disguise are set aside, the logo stays, the page is flagged to be read again", async () => {
  const root = world(["a.example", "b.example", "c.example", "d.example"]);
  const dir = path.join(root, "site/img/shops"); fs.mkdirSync(path.join(dir, "t"), { recursive: true });
  const put = (f, len) => fs.writeFileSync(path.join(dir, f), Buffer.alloc(len, 5));
  const asset = (kind, file, over = {}) => ({ source_url: "https://x/" + file, page_url: "p", fetched_at: "2026-11-28", kind, width: 560, height: 315, bytes: 100, sha: file, file, ...over });
  put("aaaaaaaaaaaa.webp", 11); put("t/aaaaaaaaaaaa.webp", 4); put("bbbbbbbbbbbb.webp", 12); put("t/bbbbbbbbbbbb.webp", 4); put("cccccccccccc.webp", 12); put("t/cccccccccccc.webp", 4); put("dddddddddddd.webp", 12); put("t/dddddddddddd.webp", 4); put("llllllllllll.logo.webp", 5);
  const page = (host, logo, photo) => ({ host, brand: host, status: "ok", rejected: [], logo, photo });
  const doc = { pages: {
    "https://a.example/": page("a.example", asset("logo", "llllllllllll.logo.webp"), asset("photo", "aaaaaaaaaaaa.webp", { thumb: "t/aaaaaaaaaaaa.webp" })), // the sample says logo (11-byte file)
    "https://b.example/": page("b.example", null, asset("photo", "bbbbbbbbbbbb.webp", { width: 400, height: 400, thumb: "t/bbbbbbbbbbbb.webp" })), // near-square and under 560 px: certain
    "https://c.example/": page("c.example", asset("logo", "llllllllllll.logo.webp", { source_url: "https://x/same" }), asset("photo", "cccccccccccc.webp", { source_url: "https://x/same", thumb: "t/cccccccccccc.webp" })), // the logo's own address
    "https://d.example/": page("d.example", null, asset("photo", "dddddddddddd.webp", { width: 560, height: 560, thumb: "t/dddddddddddd.webp" })), // square at 560 px: undetermined
  }, shops: { "s:0": "https://a.example/", "s:1": "https://b.example/", "s:2": "https://c.example/", "s:3": "https://d.example/" }, brands: {}, defaults: {} };
  const file = path.join(root, "data/shop-images.json");
  fs.writeFileSync(file, JSON.stringify(doc));
  const dry = await recheckPhotos({ root, dry: true, encoder });
  assert.equal(dry.demoted, 3); assert.equal(dry.undetermined, 1);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).pages["https://a.example/"].photo.file, "aaaaaaaaaaaa.webp", "a dry run changes nothing");
  const r = await recheckPhotos({ root, encoder });
  assert.deepEqual(r.byReason, { "looks like a logo": 1, "near-square and small": 1, "photo is the logo": 1 });
  assert.deepEqual(r.byState, { NC: { pages: 3, shops: 3 } });
  const after = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(after.pages["https://a.example/"].photo, null);
  assert.ok(after.pages["https://a.example/"].logo, "the logo stays");
  assert.equal(after.pages["https://a.example/"].retry, true);
  assert.equal(after.pages["https://b.example/"].status, "no-assets");
  assert.ok(after.pages["https://d.example/"].photo && after.pages["https://d.example/"].retry, "undetermined: kept and flagged for a re-read");
  assert.equal(isFresh(after.pages["https://a.example/"], Date.parse("2026-11-29")), false, "a flagged page is read again");
  const left = fs.readdirSync(dir).concat(fs.readdirSync(path.join(dir, "t")));
  assert.ok(!left.includes("aaaaaaaaaaaa.webp") && !left.includes("bbbbbbbbbbbb.webp") && !left.includes("cccccccccccc.webp"), "the demoted photos' files are pruned");
  assert.ok(left.includes("dddddddddddd.webp") && left.includes("llllllllllll.logo.webp"));
  assert.equal(sniff(Buffer.alloc(3)), null);
  fs.rmSync(root, { recursive: true, force: true });
});
