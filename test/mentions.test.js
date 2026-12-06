// The mention reader (ingest/mentions.js): a story mention from the webhook's queue, read through the watch's own OCR, extract, validate and
// write path into data/events.json; the other outcomes (no date, no place, expired, a comment, a caption mention, Graph off), each with its
// ledger row; and the screenshot path (--from-file) as a hand proof. Every request is stubbed: no Graph call, no CDN fetch, no instagram.com.
// The flyers are composed here with sharp from an SVG (no Meta picture). The test runs in a temporary folder with its own data/.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { runWebhook, runFromFile, resolveAccount, outcomeOf, handleFromStoryLink, UNKNOWN_HOLD, NO_STATE } from "../ingest/mentions.js";
import { extractMentions } from "../functions/_lib/mentions.js";
import { ocrAvailable } from "../ingest/lib/ocr.js";
import { HOLD } from "../ingest/lib/validate.js";
import { evidenceClass, validated, whyNot } from "../ingest/lib/validated.js";
import { keepEvent } from "../ingest/lib/write.js";

const STORY = JSON.parse(fs.readFileSync("test/fixtures/webhooks/ig-story-mention.json", "utf8"));
const CAPTION = JSON.parse(fs.readFileSync("test/fixtures/webhooks/ig-caption-mention.json", "utf8"));
const NOW = new Date("2026-12-05T16:00:00Z"); // the fixture story was posted at 14:59:59Z
const LINK = "https://www.instagram.com/stories/testbrand/3500000000000000001/";
const skip = !ocrAvailable() && "tesseract.js not installed";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function composeFlyer(lines, { width = 1080, height = 1350, size = 64 } = {}) {
  const gap = Math.round(size * 1.6), top = Math.round((height - gap * (lines.length - 1)) / 2);
  const text = lines.map((l, i) => `<text x="${width / 2}" y="${top + i * gap}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="bold" fill="#1d3b1f" text-anchor="middle">${esc(l)}</text>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f3f7e9"/>${text}</svg>`)).png().toBuffer();
}
const FULL = ["MATCHA POP-UP", "SATURDAY, DECEMBER 12", "11AM - 3PM", "LUCKY TREE COFFEE", "1104 BROAD ST, DURHAM, NC"];
const NO_PLACE = ["MATCHA POP-UP", "SATURDAY, DECEMBER 12", "11AM - 3PM", "SEE YOU THERE"];
const NO_DATE = ["MATCHA POP-UP", "NEW FLAVORS", "COMING SOON"];

// A fresh folder with an empty data/ for each run; the process works there (finalize writes data/events.json, site/data, data/review).
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-mentions-"));
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/events.json"), JSON.stringify({ generated: null, events: [] }));
  process.chdir(dir);
  return dir;
}
const HOME = process.cwd();
test.afterEach(() => process.chdir(HOME));
const events = () => JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;
const ledger = () => JSON.parse(fs.readFileSync("data/mentions.json", "utf8")).mentions;
const geocoder = { geocode: async (c) => ({ ...c, lat: 35.9940, lng: -78.8986, geocode_source: "test" }), save() {} };
const rate = { take: () => true, now: () => Date.now() };
const state = (o = {}) => ({ sources: [], wl: { updated: null, accounts: [] }, roster: { note: "", updated: null, accounts: [] }, ...o });
const record = (payload, id = "a".repeat(24)) => ({ id, received: "2026-12-05T15:00:01.000Z", object: "instagram", mentions: extractMentions(payload) });

// The queue and Graph, stubbed. Every url is recorded; any host other than ours and graph.facebook.com fails the test.
function stubs({ records, username = "testbrand", link = LINK, flyer = null, mediaUser = "anotherbrand" }) {
  const calls = { queue: 0, read: [], graph: [], image: 0 };
  const res = (j, status = 200) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
  const http = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.host === "matchamap.test" && u.pathname === "/api/mentions") {
      if ((opts.method || "GET") === "POST") { calls.read.push(JSON.parse(opts.body)); return res({ ok: true }); }
      calls.queue++; return res({ ok: true, mentions: records, more: false });
    }
    assert.equal(u.host, "graph.facebook.com", url);
    calls.graph.push(url);
    if (u.pathname.endsWith("/me/accounts")) return res({ data: [{ id: "PAGE1", access_token: "PAGE-TOKEN", instagram_business_account: { id: "99" } }] });
    if (u.searchParams.get("fields") === "from,story") { assert.equal(u.searchParams.get("access_token"), "PAGE-TOKEN"); return res({ id: "m", from: { id: "1234567890123456", username }, story: { mention: { link, id: "3500000000000000001" } } }); }
    if (/mentioned_media/.test(u.searchParams.get("fields") || "")) return res({ mentioned_media: { username: mediaUser, caption: "pop-up with @matcha.map.app", media_type: "IMAGE", media_url: "https://scontent.example/x.jpg", timestamp: "2026-12-05T14:00:00+0000", id: "18000000000000222" }, id: "99" });
    throw new Error(`unexpected Graph call ${url}`);
  };
  const imageHttp = async (url) => { calls.image++; assert.match(url, /^https:\/\/lookaside\.fbsbx\.com\//); return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => flyer.buffer.slice(flyer.byteOffset, flyer.byteOffset + flyer.length) }; };
  return { calls, http, imageHttp };
}
const ENV = { INTAKE_URL: "https://matchamap.test", INTAKE_TOKEN: "T", INSTAGRAM_TOKEN: "USER-TOKEN", INSTAGRAM_BUSINESS_ID: "99" };
const quiet = () => {};

test("a story mention with a full flyer: written validated by ocr, via mention, from the story's own link; account added; queue marked read", { skip }, async () => {
  sandbox();
  const s = stubs({ records: [record(STORY)], flyer: await composeFlyer(FULL) });
  const st = state();
  const out = await runWebhook({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, rate, state: st, log: quiet });
  assert.equal(s.calls.graph.length, 2); // the Page token, then the message's from and story
  assert.equal(s.calls.image, 1);
  assert.equal(out.written.length, 1);
  const [e] = events();
  assert.equal(e.via, "mention");
  assert.equal(e.validated_by, "ocr");
  assert.equal(e.validated_from, LINK);
  assert.equal(e.source_url, LINK);
  assert.equal(e.validated, true);
  assert.equal(e.start.slice(0, 10), "2026-12-12");
  assert.match(e.start, /T11:00:00/);
  assert.equal(e.city, "Durham");
  assert.equal(e.state, "NC");
  assert.match(e.address, /1104 Broad St/i);
  assert.equal(e.image_url, null); // the story's picture address dies with the story; never kept
  assert.equal(e.image, null);
  assert.equal(e.read_from.date_on, "flyer");
  assert.equal(e.read_from.time, "flyer");
  assert.match(e.read_from.owner, /own story/);
  assert.equal(evidenceClass(e), "image");
  assert.ok(!JSON.stringify(events()).includes("lookaside"));
  // the ledger, the watch list and the roster
  const [row] = ledger();
  assert.equal(row.outcome, "written");
  assert.equal(row.handle, "testbrand");
  assert.deepEqual(row.events, [e.id]);
  assert.equal(row.link_from, "story.mention.link");
  assert.ok(!JSON.stringify(ledger()).includes("lookaside") && !JSON.stringify(ledger()).includes("1234567890123456"));
  const acc = JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts.find((a) => a.handle === "testbrand");
  assert.equal(acc.found_via, "mention");
  assert.equal(acc.status, "candidate");
  const r = JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts.find((x) => x.handle === "testbrand");
  assert.equal(r.how_found, "mention");
  assert.equal(r.city, "Durham");
  assert.equal(s.calls.read.length, 1);
  assert.equal(s.calls.read[0].id, "a".repeat(24));
  assert.equal(s.calls.read[0].result[0].outcome, "written");
  // the hourly watch's merge (sourceIds set) keeps it, though the account is no source and the title may name no matcha
  assert.equal(keepEvent({ ...e, title: "testbrand pop-up", description: "" }, { sourceIds: new Set() }), true);
  // a second run: the same delivery (Meta retries) is not read twice
  const again = await runWebhook({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, rate, state: st, log: quiet });
  assert.equal(again.readings.length, 0);
  assert.equal(s.calls.image, 1);
});

test("a flyer with a date and no place: an account with a home city gets an unconfirmed row with the reason; an unknown one goes to review", { skip }, async () => {
  sandbox();
  const flyer = await composeFlyer(NO_PLACE);
  const src = { id: "test-brand", brand: "Test Brand", instagram: "testbrand", home_city: "Raleigh", home_state: "NC", kind: "popup", category: "matcha" };
  let s = stubs({ records: [record(STORY)], flyer });
  await runWebhook({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, rate, state: state({ sources: [src] }), log: quiet });
  const [e] = events();
  assert.equal(e.validated, false);
  assert.equal(e.validated_by, undefined);
  assert.equal(e.hold, HOLD.ocrPlace);
  assert.equal(ledger()[0].outcome, "written unconfirmed");
  assert.equal(ledger()[0].reason, HOLD.ocrPlace);
  sandbox();
  s = stubs({ records: [record(STORY)], flyer, username: "somebodynew" });
  await runWebhook({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, rate, state: state(), log: quiet });
  assert.equal(events().length, 0);
  const row = ledger()[0];
  assert.equal(row.outcome, "held for review");
  assert.match(row.reason, new RegExp(NO_STATE.slice(0, 30)));
  const review = fs.readdirSync("data/review").filter((f) => f.endsWith(".json"));
  assert.equal(review.length, 1);
  assert.match(fs.readFileSync(path.join("data/review", review[0]), "utf8"), /no state/);
});

test("no date on the flyer, an expired story, a comment and a caption mention: each recorded, nothing invented", { skip }, async () => {
  sandbox();
  const late = record(STORY, "b".repeat(24));
  const s = stubs({ records: [record(STORY), record(CAPTION, "c".repeat(24))], flyer: await composeFlyer(NO_DATE) });
  await runWebhook({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, rate, state: state(), log: quiet });
  assert.equal(events().length, 0);
  const rows = Object.fromEntries(ledger().map((r) => [r.kind, r]));
  assert.equal(rows.story.outcome, "not written");
  assert.equal(rows.story.reason, "no date printed on the picture");
  assert.equal(rows.comment.outcome, "not written");
  assert.match(rows.comment.reason, /comment/);
  assert.equal(rows.caption.handle, "anotherbrand");
  assert.match(rows.caption.reason, /the watch reads the post/);
  assert.equal(JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts.find((a) => a.handle === "anotherbrand").found_via, "mention");
  assert.equal(s.calls.read.length, 2);
  // a day later the story has ended: expired, no Graph call, no picture read
  sandbox();
  const s2 = stubs({ records: [late], flyer: await composeFlyer(FULL) });
  await runWebhook({ env: ENV, now: new Date("2026-12-06T16:00:00Z"), http: s2.http, imageHttp: s2.imageHttp, geocoder, rate, state: state(), log: quiet });
  assert.equal(s2.calls.graph.length + s2.calls.image, 0);
  assert.equal(ledger()[0].outcome, "not written");
  assert.match(ledger()[0].reason, /^expired/);
});

test("Graph off or no Page token: the mention waits in the queue (not marked read) with the reason; the reader is off without INTAKE_URL", async () => {
  sandbox();
  const s = stubs({ records: [record(STORY)], flyer: Buffer.alloc(0) });
  await runWebhook({ env: { INTAKE_URL: ENV.INTAKE_URL, INTAKE_TOKEN: "T" }, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, rate, state: state(), log: quiet });
  assert.equal(s.calls.read.length, 0);
  assert.equal(ledger()[0].outcome, "waiting");
  assert.match(ledger()[0].reason, /Graph is off/);
  const off = await runWebhook({ env: {}, now: NOW, http: s.http, log: quiet });
  assert.equal(off.off, true);
  assert.equal(s.calls.queue, 1);
});

test("--from-file: a screenshot of a story through the same reader and writer, as a hand proof with the flyer's date row as the quote", { skip }, async () => {
  const png = await composeFlyer(FULL);
  sandbox();
  fs.writeFileSync("story.png", png);
  await runFromFile({ file: "story.png", handle: "@TestBrand", posted: "2026-12-05T10:30:00-05:00", now: NOW, geocoder, state: state(), log: quiet });
  const [e] = events();
  assert.equal(e.via, "mention");
  assert.equal(e.validated_by, "manual");
  assert.equal(e.validated_from, "https://www.instagram.com/stories/testbrand/");
  assert.match(e.validated_quote, /DECEMBER 12/i);
  assert.equal(e.validated, true);
  assert.equal(e.start.slice(0, 10), "2026-12-12");
  assert.equal(e.image_url, null);
  assert.match(e.read_from.owner, /screenshot/);
  const [row] = ledger();
  assert.equal(row.via, "screenshot");
  assert.equal(row.outcome, "written");
  assert.equal(JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts[0].how_found, "mention");
  // --url names the story; --dry writes nothing
  sandbox();
  fs.writeFileSync("story.png", png);
  const dry = await runFromFile({ file: "story.png", handle: "testbrand", posted: "2026-12-05T10:30:00-05:00", url: LINK, now: NOW, geocoder, state: state(), dry: true, log: quiet });
  assert.equal(dry.readings[0].row.link, LINK);
  assert.equal(events().length, 0);
  assert.ok(!fs.existsSync("data/mentions.json"));
  await assert.rejects(runFromFile({ file: "story.png", handle: "testbrand", posted: "yesterday", log: quiet }), /ISO time/);
});

test("evidence class, account resolution and outcome lines", () => {
  const base = { via: "mention", venue: "Lucky Tree", address: "1104 Broad St", start: "2026-12-12T11:00:00-05:00" };
  assert.equal(whyNot({ ...base, read_from: { date_on: "flyer" } }), null);
  assert.equal(evidenceClass({ ...base, read_from: { date_on: "flyer" } }), "image");
  assert.equal(evidenceClass({ ...base, read_from: { date_on: "caption" } }), "caption");
  assert.equal(evidenceClass({ ...base, validated_by: "manual" }), "finder");
  assert.equal(validated({ ...base, hold: UNKNOWN_HOLD }), false);
  const st = state({ sources: [{ id: "s1", brand: "Src Brand", instagram: "SrcBrand", home_city: "Austin", home_state: "TX" }], wl: { accounts: [{ handle: "watched", platform: "instagram", source_id: null, name: "Watched Co" }] }, roster: { accounts: [{ handle: "rostered", name: "Rostered Tea", city: "Durham", state: "NC" }] } });
  assert.deepEqual([resolveAccount("srcbrand", st).source.id, resolveAccount("srcbrand", st).known], ["s1", true]);
  assert.equal(resolveAccount("watched", st).on[0], "watch list");
  assert.deepEqual([resolveAccount("rostered", st).source.brand, resolveAccount("rostered", st).source.home_state], ["Rostered Tea", "NC"]);
  assert.equal(resolveAccount("nobody", st).known, false);
  assert.equal(handleFromStoryLink(LINK), "testbrand");
  assert.equal(handleFromStoryLink("https://www.instagram.com/p/abc/"), null);
  assert.deepEqual(outcomeOf({ why: "x" }), { outcome: "not written", reason: "x" });
  assert.equal(outcomeOf({ events: [{ validated_by: "ocr" }] }).outcome, "written");
  assert.equal(outcomeOf({ events: [{ hold: "h" }] }).reason, "h");
});

test("the hourly run: watch, then mentions, then connected stories, all with no model and without the daily-child mark", async () => {
  const { STEPS, hourlyEnv } = await import("../ingest/hourly.js");
  assert.deepEqual(STEPS.map(([n]) => n), ["watch", "mentions", "connected"]);
  assert.deepEqual(STEPS[1][1], ["ingest/mentions.js"]);
  const e = hourlyEnv({ CLAUDE_API_KEY: "k", ANTHROPIC_API_KEY: "k", MATCHA_DAILY_CHILD: "1", INTAKE_URL: "u" });
  assert.equal(e.CLAUDE_API_KEY, undefined);
  assert.equal(e.ANTHROPIC_API_KEY, undefined);
  assert.equal(e.MATCHA_NO_MODEL, "1");
  assert.equal(e.MATCHA_DAILY_CHILD, undefined); // the hourly children still skip while the daily run holds its lock
  assert.equal(e.INTAKE_URL, "u");
});
