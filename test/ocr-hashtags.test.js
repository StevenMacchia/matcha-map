// Round 4: hashtag posts' pictures read inside the harvest (date, place, drinks), with no extra Graph call.
// Fixture: test/fixtures/ocr/ponderosa-peppermint-matcha.jpg, the "Peppermint Matcha Workshop" flyer of the Ponderosa Joint-Use Library
// (Anaheim) as allevents.in lists it (a finder's picture, not a Meta one). It prints "240 E. Orangewood Ave., Anaheim, CA 92802" and
// "Tuesday, December 1st at 5:00pm".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { harvest } from "../ingest/lib/hashtags.js";
import { createRate } from "../ingest/adapters/instagram-graph.js";
import { hashtagOcrReason, placeFromReading, createPostOcr, ocrAvailable, DATE_AND_MENU, PLACE_ONLY, MENU_ONLY, CAPTION_DATED, RECAP_POST } from "../ingest/lib/ocr.js";

const FLYER = fs.readFileSync("test/fixtures/ocr/ponderosa-peppermint-matcha.jpg");
const NOW = new Date("2026-11-26T12:00:00Z");
const tmp = (n) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ocrh-")), n);
const post = (caption, extra = {}) => ({ text: caption, image_url: "https://scontent.cdninstagram.example/p.jpg", published_at: "2026-11-25T18:00:00+0000", source_url: "https://www.instagram.com/p/DPOND1/", ...extra });

test("which hashtag posts are read, and for what", () => {
  const at = { now: NOW };
  assert.equal(hashtagOcrReason(post("Peppermint matcha workshop with @ponderosalibrary"), at), DATE_AND_MENU);
  assert.equal(hashtagOcrReason(post("Matcha workshop Dec 1 with @ponderosalibrary"), { ...at, placeSoft: true }), PLACE_ONLY);
  assert.equal(hashtagOcrReason(post("Matcha workshop Dec 1 at 240 E Orangewood Ave, Anaheim, CA"), { ...at, placeSoft: true }), CAPTION_DATED); // read since 2026-12-05 for its time and drinks
  assert.equal(hashtagOcrReason(post("Matcha pop-up Dec 1 in Anaheim, swipe for the menu"), at), MENU_ONLY);
  assert.equal(hashtagOcrReason(post("Thank you everyone for coming!"), at), RECAP_POST); // read, its dates never used
  assert.equal(hashtagOcrReason(post("Matcha workshop", { image_url: null }), at), null); // a reel: no picture in hashtag media
  assert.equal(hashtagOcrReason(post("Matcha workshop", { published_at: "2026-09-01T00:00:00+0000" }), at), null);
});

test("the place a picture prints: street, grid address, city line, venue lead; never a time", () => {
  const R = (...t) => ({ rows: t.map((x, i) => ({ text: x, conf: 95, y: i * 10, lines: [] })) });
  assert.deepEqual(placeFromReading(R("2454 SOUTH BERETANIA STREET 1ST FLOOR COURTYARD")), { line: "2454 SOUTH BERETANIA STREET 1ST FLOOR COURTYARD", address: "2454 South Beretania Street", city: undefined, state: undefined, zip: undefined });
  assert.equal(placeFromReading(R("240 E. Orangewood Ave.,", "Anaheim, CA 92802")).line, "240 E. Orangewood Ave., Anaheim, CA 92802");
  assert.deepEqual(placeFromReading(R("Long An Market", "125W 7200S. Midvale. UT 84047")), { line: "125W 7200S. Midvale. UT 84047", city: "Midvale", state: "UT", zip: "84047" });
  assert.equal(placeFromReading(R("@ EXPERIENCE 113")).venue, "EXPERIENCE 113");
  assert.equal(placeFromReading(R("at 5pm sharp", "Saturday at the market")), null);
  assert.equal(placeFromReading({ rows: [{ text: "1000 Darrington Dr, Cary, NC 27513", conf: 60, lines: [] }] }), null); // under LINE_CONF
});

// A Graph that answers one hashtag search and one page of recent_media holding one photo post; counts every call.
function fakeGraph(caption) {
  const calls = [];
  const media = { caption, permalink: "https://www.instagram.com/p/DPOND1/", timestamp: "2026-11-25T18:00:00+0000", media_type: "IMAGE", media_url: "https://scontent.cdninstagram.example/p.jpg", id: "1" };
  const http = async (u) => {
    calls.push(u);
    const j = (o) => ({ ok: true, status: 200, headers: new Map(), json: async () => o });
    if (/ig_hashtag_search/.test(u)) return j({ data: [{ id: "H1" }] });
    if (/\/H1\/recent_media/.test(u)) return j({ data: [media] });
    return j({ data: [] });
  };
  return { http, calls };
}
const env = { INSTAGRAM_TOKEN: "T", INSTAGRAM_BUSINESS_ID: "99" };
async function run(caption, { ocr = true, tag = "matchapopup" } = {}) {
  const file = tmp("hashtags.json");
  fs.writeFileSync(file, JSON.stringify({ active: [tag], rotation: [], ids: {}, stats: {} }));
  const g = fakeGraph(caption), images = [];
  const imageHttp = async (u) => { images.push(u); return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => FLYER.buffer.slice(FLYER.byteOffset, FLYER.byteOffset + FLYER.length) }; };
  const seen = [];
  let p = ocr ? createPostOcr({ http: imageHttp, now: () => NOW, limits: { idleMs: 10, perAccount: 1 } }) : null;
  if (p) { const apply = p.apply; p.apply = async (items, s, o) => { const r = await apply(items, s, o); seen.push(...items); return r; }; }
  const rate = createRate({ file: tmp("rate.json"), now: () => NOW.getTime() });
  const r = await harvest({ now: NOW, env, http: g.http, rate, file, wl: { accounts: [] }, sources: [], imageHttp, postOcr: p ?? null, dry: true });
  return { r, graph: g.calls.length, images, seen };
}

test("harvest: a hashtag post's flyer gives the date (validation ocr), the place and no extra Graph call", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  const caption = "Peppermint matcha workshop with @ponderosalibrary in Anaheim! Teens and adults welcome #matchapopup";
  const off = await run(caption, { ocr: false });
  const on = await run(caption);
  assert.equal(on.graph, off.graph, "the same Graph calls with and without the picture read");
  assert.equal(off.images.length, 0);
  assert.equal(on.images.length, 1);
  const it = on.seen[0];
  assert.equal(it.validation, "ocr");
  assert.ok(it.ocr.dates.includes("2026-12-01"), JSON.stringify(it.ocr));
  assert.match(it.ocr_text, /December 1st/);
  assert.equal(it.ocr_place, "240 E. Orangewood Ave., Anaheim, CA 92802");
  assert.equal(on.r.stats.ocr.read, 1);
});

test("harvest: a dated caption with a hashtag-only place gets the printed place and no validation", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  const on = await run("Peppermint matcha workshop Dec 1 with @ponderosalibrary #matchaanaheim", { tag: "matchaanaheim" });
  const it = on.seen[0];
  assert.ok(it, "the post became an item");
  assert.equal(it.ocr_place, "240 E. Orangewood Ave., Anaheim, CA 92802");
  assert.equal(it.validation, undefined);
  assert.equal(it.ocr, undefined);
});
