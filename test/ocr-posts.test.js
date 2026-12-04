// Rung 2: a pop-up post whose caption names no date has its picture read inside the full Graph read, with no extra Graph call.
// Fixture: test/fixtures/ocr/slc-matcha-event-date.jpg, a crop (date, goods, place) of the "SLC Matcha Event" flyer that Long An Market and
// Yummy Tummy published on wanyenslc.com/events (the organizer's own site; not a Meta picture). It prints "August 9th, 2026".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import igAdapter from "../ingest/adapters/instagram-graph.js";
import { postOcrReason, createPostOcr, ocrAvailable, DATE_AND_MENU, CAPTION_DATED, MENU_ONLY, RECAP_POST } from "../ingest/lib/ocr.js";
import { findDates } from "../ingest/lib/extract.js";

const FLYER = fs.readFileSync("test/fixtures/ocr/slc-matcha-event-date.jpg");
const NOW = new Date("2026-07-25T12:00:00Z");
const ref = { y: 2026, mo: 7, d: 20 };
const post = (caption, extra = {}) => ({ source_url: "https://www.instagram.com/p/DSLC1/", text: caption, published_at: "2026-07-20T18:00:00+0000", handle: "brandhandle", media_type: "IMAGE", image_url: "https://scontent.cdninstagram.example/flyer.jpg", posts: {}, ...extra });

// Since 2026-12-05 (ocr-yield lane) every picture post is read: the caption only decides what the picture's date may do.
test("which post pictures are read", () => {
  const at = { now: NOW, ref };
  assert.equal(postOcrReason(post("Our first SLC matcha pop-up! Details on the flyer"), at), DATE_AND_MENU);
  assert.equal(postOcrReason(post("Catch us at Long An Market this weekend"), at), DATE_AND_MENU); // a relative day: the picture may print the date
  assert.equal(postOcrReason(post("Pop-up Aug 9, 11am-4pm at Long An Market"), at), CAPTION_DATED); // read for its time, place and drinks; the date stays the caption's
  assert.equal(postOcrReason(post("Thank you everyone for coming to the pop-up!"), at), RECAP_POST); // read; its dates are never used
  assert.equal(postOcrReason(post("see flyer"), at), DATE_AND_MENU); // no pop-up word at all: the flyer may say everything
  assert.equal(postOcrReason(post("Pop-up! See flyer", { image_url: null }), at), null); // the light read has no picture
  assert.equal(postOcrReason(post("Pop-up! See flyer", { media_type: "VIDEO" }), at), null); // a video: only a frame
  assert.equal(postOcrReason(post("Pop-up! See flyer", { published_at: "2026-05-01T00:00:00+0000" }), at), null); // too old
});

// A Graph answer for one account, and counters for each kind of request.
function harness(caption, { light = false } = {}) {
  const calls = { graph: 0, image: 0 };
  const media = { caption, permalink: "https://www.instagram.com/p/DSLC1/", timestamp: "2026-07-20T18:00:00+0000", media_type: "IMAGE", id: "1", ...(light ? {} : { media_url: "https://scontent.cdninstagram.example/flyer.jpg" }) };
  const http = async (url) => { calls.graph++; assert.match(url, /^https:\/\/graph\.facebook\.com\//); return { ok: true, status: 200, headers: new Map(), json: async () => ({ business_discovery: { name: "Brand", media: { data: [media] } } }) }; };
  const imageHttp = async (url) => { calls.image++; assert.equal(url, media.media_url); return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => FLYER.buffer.slice(FLYER.byteOffset, FLYER.byteOffset + FLYER.length) }; };
  const rate = { take: () => true, now: () => Date.now() };
  const ctx = { env: { INSTAGRAM_TOKEN: "T", INSTAGRAM_BUSINESS_ID: "99" }, http, imageHttp, rate, fetcher: {} };
  ctx.postOcr = createPostOcr({ http: imageHttp, now: () => NOW, limits: { idleMs: 10 } });
  return { calls, ctx };
}

test("the full read: the flyer's date becomes raw.ocr_text with validation ocr, and no Graph call is added", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  const { calls, ctx } = harness("Our first SLC matcha pop-up with Long An Market! All the details on the flyer");
  const items = await igAdapter.fetch({ instagram: "brandhandle", home_city: "Salt Lake City", home_state: "UT" }, ctx);
  await ctx.postOcr.close();
  assert.equal(calls.graph, 1); // the business_discovery read, nothing more
  assert.equal(calls.image, 1); // the picture, from the media_url that answer carried
  assert.equal(items.length, 1);
  const it = items[0];
  assert.equal(it.validation, "ocr");
  assert.match(it.ocr_text, /August 9th, 2026/);
  assert.match(it.ocr_text, /Long An Market/);
  assert.deepEqual(it.ocr.dates, ["2026-08-09"]);
  assert.equal(it.image_url, "https://scontent.cdninstagram.example/flyer.jpg"); // the address only; no picture bytes are kept on the item
  assert.ok(!Object.values(it).some((v) => Buffer.isBuffer(v)));
  // The extractor's own date reader parses what was handed over.
  assert.ok(findDates(it.ocr_text, ref).some((g) => g.kind === "md" && g.dates[0].mo === 8 && g.dates[0].d === 9));
  assert.deepEqual(ctx.postOcr.stats.dated, 1);
});

test("no picture is read for the light read or with WATCH_OCR=0; a dated caption's picture is read but its date stays the caption's", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  for (const [caption, opts, env, images] of [["Pop-up Aug 9, 11am-4pm at Long An Market", {}, {}, 1], ["Pop-up! Details on the flyer", { light: true }, {}, 0], ["Pop-up! Details on the flyer", {}, { WATCH_OCR: "0" }, 0]]) {
    const { calls, ctx } = harness(caption, opts);
    Object.assign(ctx.env, env);
    const items = await igAdapter.fetch({ instagram: "brandhandle", ...(opts.light ? { graph_light: true } : {}) }, ctx);
    await ctx.postOcr.close();
    assert.equal(calls.graph, 1);
    assert.equal(calls.image, images, caption);
    assert.equal(items[0].validation, undefined);
  }
});

test("the run caps hold: pictures per account and per run", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  let reads = 0;
  const fake = async () => ({ read: async () => { reads++; return { lines: [], rows: [], conf: 0, ms: 1, passes: ["grey"] }; }, close: async () => {} });
  const imageHttp = async () => ({ ok: true, status: 200, headers: new Map(), arrayBuffer: async () => FLYER.buffer.slice(FLYER.byteOffset, FLYER.byteOffset + FLYER.length) });
  const p = createPostOcr({ http: imageHttp, now: () => NOW, makeOcr: fake, limits: { perAccount: 2, perRun: 3, idleMs: 10 } });
  const many = () => [1, 2, 3, 4].map((i) => post(`Pop-up ${i}! Details on the flyer`, { source_url: `https://www.instagram.com/p/D${i}/` }));
  await p.apply(many(), {});
  await p.apply(many(), {});
  await p.close();
  assert.equal(reads, 3);
  assert.equal(p.stats.read, 3);
  assert.ok(p.stats.capped >= 1);
});

// Rung 4: a flyer that prints the pop-up's drinks gives the event its menu (raw.ocr_menu). Fixture: test/fixtures/ocr/matcha-darlin-drinks.jpg,
// the drinks block of the menu picture Matcha Darlin' Cafe (Tempe) publishes on matchadarlin.com/menu; not a Meta picture.
const DRINKS = fs.readFileSync("test/fixtures/ocr/matcha-darlin-drinks.jpg");
function drinksHarness(caption) {
  const calls = { graph: 0, image: 0 };
  const media = { caption, permalink: "https://www.instagram.com/p/DMD1/", timestamp: "2026-07-20T18:00:00+0000", media_type: "IMAGE", id: "1", media_url: "https://scontent.cdninstagram.example/drinks.jpg" };
  const http = async () => { calls.graph++; return { ok: true, status: 200, headers: new Map(), json: async () => ({ business_discovery: { name: "Brand", media: { data: [media] } } }) }; };
  const imageHttp = async () => { calls.image++; return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => DRINKS.buffer.slice(DRINKS.byteOffset, DRINKS.byteOffset + DRINKS.length) }; };
  const ctx = { env: { INSTAGRAM_TOKEN: "T", INSTAGRAM_BUSINESS_ID: "99" }, http, imageHttp, rate: { take: () => true, now: () => Date.now() }, fetcher: {} };
  ctx.postOcr = createPostOcr({ http: imageHttp, now: () => NOW, limits: { idleMs: 10 } });
  return { calls, ctx };
}

test("which dated posts are read for their drinks", () => {
  const at = { now: NOW, ref };
  assert.ok(postOcrReason(post("Pop-up Aug 9 at Long An Market! Menu on the last slide"), at)); // dated, points at a menu it does not list
  assert.equal(postOcrReason(post("Pop-up Aug 9 at Long An Market! Menu on the last slide"), at), MENU_ONLY);
  assert.equal(postOcrReason(post("Pop-up Aug 9 at Long An Market! Menu: strawberry matcha, ube latte"), at), CAPTION_DATED); // the caption lists it
  assert.equal(postOcrReason(post("Pop-up Aug 9 at Long An Market, 11am-4pm"), at), CAPTION_DATED); // no menu pointer
});

test("a dated caption that points at the menu: the picture's drinks become raw.ocr_menu, the date stays the caption's", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  const { calls, ctx } = drinksHarness("Pop-up this Saturday Aug 9 at Long An Market! Swipe for the menu");
  const items = await igAdapter.fetch({ instagram: "brandhandle", home_city: "Tempe", home_state: "AZ" }, ctx);
  await ctx.postOcr.close();
  assert.equal(calls.graph, 1);
  assert.equal(calls.image, 1);
  const it = items[0];
  assert.ok(it.ocr_menu.length >= 5, JSON.stringify(it.ocr_menu));
  for (const n of ["classic cowgirl matcha latte", "strawberry matcha dream", "golden cowgirl matcha latte"]) assert.ok(it.ocr_menu.includes(n), n);
  assert.ok(it.ocr_menu.every((n) => n === n.toLowerCase() && n.length <= 40) && it.ocr_menu.length <= 8);
  assert.equal(it.validation, undefined); // the date came from the caption
  assert.equal(it.ocr, undefined);
  assert.equal(ctx.postOcr.stats.menus, 1);
});
