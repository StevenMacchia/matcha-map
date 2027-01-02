// The other doors of ingest/mentions.js: the tray (a folder of phone screenshots of stories), pictures sent by direct message, and the site's
// flyer form. Every picture is composed here with sharp from an SVG (no Meta picture); every request is stubbed; the run works in a temporary
// folder with its own data/. The screenshots look like a phone's: a dark story, the account and the story's age at the top left, the flyer,
// and the reply bar.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { runFromDir, runWebhook, runIntake, NO_OWNER } from "../ingest/mentions.js";
import { parseHeader, matchAccount, loose, ageMs } from "../ingest/lib/screenshot.js";
import { extractMentions } from "../functions/_lib/mentions.js";
import { ocrAvailable } from "../ingest/lib/ocr.js";
import { followList, howFound } from "../ingest/lib/roster.js";
import { evidenceClass, validated } from "../ingest/lib/validated.js";
import { keepEvent } from "../ingest/lib/write.js";

const skip = !ocrAvailable() && "tesseract.js not installed";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const lines = (ls, y0, size = 62, fill = "#1d3b1f") => ls.map((l, i) => `<text x="540" y="${y0 + i * Math.round(size * 1.6)}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="bold" fill="${fill}" text-anchor="middle">${esc(l)}</text>`).join("");
// The handle is set a little wide: with the fonts on the GitHub runner the "b" of "testbrand" touched the "r" and was read as "testborand" (2027-01-02).
// A phone screenshot of a story: 1080 x 2340, the header at the top left, the flyer on a card, the reply bar at the bottom.
async function phone(handle, age, flyer) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="2340"><rect width="100%" height="100%" fill="#26302a"/>
<rect x="40" y="30" width="1000" height="6" rx="3" fill="#ffffff" opacity="0.9"/><circle cx="90" cy="150" r="42" fill="#8fbf7a"/>
<text x="150" y="166" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="bold" letter-spacing="2" fill="#ffffff">${esc(handle)}</text>
<text x="${150 + handle.length * 26 + 30}" y="166" font-family="Arial, Helvetica, sans-serif" font-size="44" fill="#e0e0e0">${esc(age)}</text>
<rect x="60" y="560" width="960" height="1100" rx="30" fill="#f3f7e9"/>${lines(flyer, 900)}
<rect x="40" y="2190" width="820" height="100" rx="50" fill="none" stroke="#ffffff" stroke-width="3"/><text x="90" y="2255" font-family="Arial, Helvetica, sans-serif" font-size="40" fill="#ffffff">Send message</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
// A plain flyer (a post, not a screenshot): 1080 x 1350.
const card = (flyer) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="100%" height="100%" fill="#f3f7e9"/>${lines(flyer, 400)}</svg>`)).png().toBuffer();

const RELATIVE = ["MATCHA POP-UP", "THIS SATURDAY", "11AM - 3PM", "LUCKY TREE COFFEE", "1104 BROAD ST, DURHAM, NC"];
const EXPLICIT = ["MATCHA POP-UP", "SATURDAY, DECEMBER 12", "10AM - 2PM", "BULL CITY MARKET", "212 MAIN ST, RALEIGH, NC"];
const UNDATED = ["MATCHA POP-UP", "NEW FLAVORS", "COMING SOON"];

const HOME = process.cwd();
test.afterEach(() => process.chdir(HOME));
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-doors-"));
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/events.json"), JSON.stringify({ generated: null, events: [] }));
  process.chdir(dir);
  return dir;
}
const events = () => JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;
const ledger = () => JSON.parse(fs.readFileSync("data/mentions.json", "utf8")).mentions;
const geocoder = { geocode: async (c) => ({ ...c, lat: 35.99, lng: -78.9, geocode_source: "test" }), save() {} };
const ROSTER_ROW = { handle: "testbrand", name: "Test Brand", platform: "instagram", kind: "brand", metro: "triangle", city: "Durham", state: "NC", status: "active", how_found: "hand" };
const state = () => ({ sources: [], wl: { updated: null, accounts: [] }, roster: { note: "", updated: null, accounts: [{ ...ROSTER_ROW }] } });
const quiet = () => {};

test("the tray: story screenshots read for the account, the story's day and the flyer; merged, new, undated and duplicate ones; files to done/", { skip }, async () => {
  const dir = sandbox();
  const tray = path.join(dir, "tray");
  fs.mkdirSync(tray);
  // Thursday 2026-12-03 16:00Z; "20h" puts the story on Wednesday evening, so THIS SATURDAY is 2026-12-05.
  const shot = new Date("2026-12-03T16:00:00Z");
  const put = async (name, bytes, at = shot) => { fs.writeFileSync(path.join(tray, name), bytes); fs.utimesSync(path.join(tray, name), at, at); };
  const a = await phone("testbrand", "20h", RELATIVE);
  await put("a-story.png", a);
  await put("b-same-story-later.png", await phone("testbrand", "21h", RELATIVE), new Date(shot.getTime() + 3600e3));
  await put("c-new-account.png", await phone("newmatcha.co", "1h", EXPLICIT));
  await put("d-undated.png", await phone("testbrand", "3h", UNDATED));
  await put("e-copy.png", a);
  const out = await runFromDir({ dir: tray, now: shot, geocoder, state: state(), log: quiet });
  const byFile = Object.fromEntries(ledger().map((r) => [r.file, r]));
  // a: the roster account, the relative day against the story's own day, validated by the flyer
  const ea = events().find((e) => e.handle === "testbrand");
  assert.equal(byFile["a-story.png"].outcome, "written");
  assert.equal(byFile["a-story.png"].handle, "testbrand");
  assert.equal(byFile["a-story.png"].account_by, "handle");
  assert.equal(byFile["a-story.png"].posted, "2026-12-02T20:00:00.000Z");
  assert.equal(ea.start.slice(0, 10), "2026-12-05");
  assert.equal(ea.via, "tray");
  assert.equal(ea.validated_by, "ocr");
  assert.equal(ea.validated, true);
  assert.equal(ea.source_url, "https://www.instagram.com/stories/testbrand/");
  assert.match(ea.read_from.owner, /tray screenshot a-story\.png/);
  assert.equal(ea.read_from.date_on, "flyer");
  assert.equal(ea.image_url, null);
  assert.equal(evidenceClass(ea), "image");
  // b: the same story screenshotted again an hour later: merged into a's event
  assert.equal(byFile["b-same-story-later.png"].outcome, "merged");
  assert.deepEqual(byFile["b-same-story-later.png"].events, byFile["a-story.png"].events);
  // c: an account on no list: written from its own flyer, and added to the roster and watch list as found in the tray
  assert.equal(byFile["c-new-account.png"].outcome, "written");
  assert.equal(byFile["c-new-account.png"].date, "2026-12-12");
  const r = JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts.find((x) => x.handle === "newmatcha.co");
  assert.equal(r.how_found, "tray");
  assert.equal(JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts.find((x) => x.handle === "newmatcha.co").found_via, "tray");
  // d: no date; e: the same bytes as a
  assert.equal(byFile["d-undated.png"].outcome, "not written");
  assert.equal(byFile["d-undated.png"].reason, "no date printed on the picture");
  assert.equal(byFile["e-copy.png"].outcome, "not written");
  assert.match(byFile["e-copy.png"].reason, /^duplicate: the same picture as a-story\.png/);
  assert.equal(events().length, 2);
  // one line per picture; every file moved to done/ with what was read beside it; nothing of the picture in the data
  assert.equal(out.lines.length, 5);
  assert.match(out.lines.find((l) => l.startsWith("a-story.png")), /@testbrand {2}\| {2}written {2}\| {2}2026-12-05 {2}\| {2}Lucky Tree Coffee/i);
  assert.deepEqual(fs.readdirSync(tray).filter((f) => f !== "done"), []);
  const done = fs.readdirSync(path.join(tray, "done")).sort();
  assert.equal(done.filter((f) => f.endsWith(".png")).length, 5);
  const side = JSON.parse(fs.readFileSync(path.join(tray, "done", "a-story.png.json"), "utf8"));
  assert.equal(side.header, "testbrand 20h");
  assert.equal(side.outcome, "written");
  assert.ok(side.read_at);
  for (const f of ["data/events.json", "data/mentions.json", "data/roster.json"]) assert.ok(!fs.readFileSync(f, "utf8").includes("PNG"), f);
  // a second run over an empty tray does nothing
  assert.equal((await runFromDir({ dir: tray, now: shot, geocoder, state: state(), log: quiet })).lines.length, 0);
});

test("the tray --dry reads and prints but writes and moves nothing", { skip }, async () => {
  const dir = sandbox();
  const tray = path.join(dir, "tray");
  fs.mkdirSync(tray);
  fs.writeFileSync(path.join(tray, "a.png"), await phone("testbrand", "2h", EXPLICIT));
  const out = await runFromDir({ dir: tray, now: new Date("2026-12-05T16:00:00Z"), dry: true, geocoder, state: state(), log: quiet });
  assert.equal(out.lines.length, 1);
  assert.deepEqual(fs.readdirSync(tray), ["a.png"]);
  assert.equal(events().length, 0);
  assert.ok(!fs.existsSync("data/mentions.json"));
});

// ---- direct messages ------------------------------------------------------------------------------------------------------------------------
const DM = JSON.parse(fs.readFileSync("test/fixtures/webhooks/ig-dm-share.json", "utf8"));
const ENV = { INTAKE_URL: "https://matchamap.test", INTAKE_TOKEN: "T", INSTAGRAM_TOKEN: "USER-TOKEN", INSTAGRAM_BUSINESS_ID: "99" };
const res = (j, status = 200) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
const bytesRes = (b) => ({ ok: true, status: 200, headers: new Map(), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) });

test("direct messages: a known sender's picture is written via dm; a stranger's share goes to review uncredited; a reel is recorded", { skip }, async () => {
  sandbox();
  const pics = { "18000000000000501": await card(EXPLICIT), "18000000000000503": await card(RELATIVE) }; // string keys: these ids are past 2^53
  const senders = { "dm-picture-and-words": "testbrand", "dm-shared-post": "somefan" };
  const calls = { graph: [], image: 0, read: [] };
  const http = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.host === "matchamap.test") { if ((opts.method || "GET") === "POST") { calls.read.push(JSON.parse(opts.body)); return res({ ok: true }); } return res({ ok: true, mentions: [{ id: "d".repeat(24), received: "2026-12-05T15:00:01.000Z", mentions: extractMentions(DM) }] }); }
    assert.equal(u.host, "graph.facebook.com", url);
    calls.graph.push(url);
    if (u.pathname.endsWith("/me/accounts")) return res({ data: [{ access_token: "PAGE-TOKEN", instagram_business_account: { id: "99" } }] });
    if (u.searchParams.get("fields") === "from") return res({ from: { username: senders[decodeURIComponent(u.pathname.split("/").pop())] } });
    throw new Error(`unexpected ${url}`);
  };
  const imageHttp = async (url) => { calls.image++; return bytesRes(pics[new URL(url).searchParams.get("asset_id")]); };
  await runWebhook({ env: ENV, now: new Date("2026-12-05T16:00:00Z"), http, imageHttp, geocoder, rate: { take: () => true, now: () => Date.now() }, state: state(), log: quiet });
  const rows = Object.fromEntries(ledger().map((r) => [r.attachment, r]));
  assert.equal(rows.image.outcome, "written");
  assert.equal(rows.image.handle, "testbrand");
  assert.equal(rows.image.account_by, "the sender");
  assert.equal(rows.ig_post.outcome, "held for review");
  assert.equal(rows.ig_post.reason, NO_OWNER);
  assert.equal(rows.ig_post.handle, null); // never credited to the fan who shared it
  assert.equal(rows.ig_reel.outcome, "not written");
  assert.match(rows.ig_reel.reason, /reel: no picture to read/);
  const [e] = events();
  assert.equal(events().length, 1);
  assert.equal(e.via, "dm");
  assert.equal(e.validated_by, "ocr");
  assert.equal(e.start.slice(0, 10), "2026-12-12");
  assert.equal(e.source_url, "https://www.instagram.com/testbrand/");
  assert.equal(e.image_url, null);
  assert.equal(calls.image, 2); // the reel's address is never fetched
  assert.ok(!JSON.stringify(ledger()).includes("my friend's"));
  const review = fs.readdirSync("data/review").filter((f) => f.endsWith(".json"));
  assert.match(fs.readFileSync(path.join("data/review", review[0]), "utf8"), /no account to credit/);
  assert.equal(calls.read.length, 1);
  assert.ok(!fs.existsSync("data/roster.json") || !fs.readFileSync("data/roster.json", "utf8").includes("somefan")); // the known sender is already on the roster; the fan is never added
});

// ---- the site's flyer form ------------------------------------------------------------------------------------------------------------------
test("the flyer form: a story screenshot finds its own account, a plain flyer uses the handle typed with it; both via intake; done deletes", { skip }, async () => {
  sandbox();
  const shots = { f1: await phone("testbrand", "2h", EXPLICIT), f2: await card(RELATIVE) };
  const list = [{ id: "f1", at: "2026-12-05T15:00:00.000Z", name: "IMG_0001.PNG", type: "image/png", handle: null }, { id: "f2", at: "2026-12-05T15:00:00.000Z", name: "flyer.png", type: "image/png", handle: "newbrand", url: "https://www.instagram.com/p/NEWBRAND1/" }];
  const done = [];
  const http = async (url, opts = {}) => {
    const u = new URL(url);
    assert.equal(u.host, "matchamap.test");
    assert.equal(opts.headers.authorization, "Bearer T");
    if ((opts.method || "GET") === "POST") { done.push(JSON.parse(opts.body)); return res({ ok: true }); }
    const id = u.searchParams.get("id");
    return id ? bytesRes(shots[id]) : res({ ok: true, flyers: list });
  };
  await runIntake({ env: ENV, now: new Date("2026-12-05T16:00:00Z"), http, geocoder, state: state(), log: quiet });
  const rows = Object.fromEntries(ledger().map((r) => [r.id, r]));
  assert.equal(rows["intake:f1"].handle, "testbrand");
  assert.equal(rows["intake:f1"].account_by, "handle");
  assert.equal(rows["intake:f1"].outcome, "written");
  assert.equal(rows["intake:f2"].handle, "newbrand");
  assert.equal(rows["intake:f2"].account_by, "given with the picture");
  const e2 = events().find((e) => e.handle === "newbrand");
  assert.equal(e2.via, "intake");
  assert.equal(e2.source_url, "https://www.instagram.com/p/NEWBRAND1/");
  assert.equal(e2.start.slice(0, 10), "2026-12-05"); // THIS SATURDAY, read against the day it was sent
  assert.match(e2.read_from.owner, /matchamap\.app\/add\/ \(flyer\.png\)/);
  assert.equal(JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts.find((r) => r.handle === "newbrand").how_found, "intake");
  assert.deepEqual(done.map((d) => d.id).sort(), ["f1", "f2"]);
  assert.ok(done.every((d) => d.result.outcome));
  assert.equal((await runIntake({ env: {}, log: quiet })).off, true);
});

test("header words, account matching, the follow list and the evidence of every door", () => {
  assert.deepEqual(parseHeader([{ text: "© testbrand 5h" }]), { handle: "testbrand", age: "5h", age_ms: 5 * 3600e3, row: "© testbrand 5h" });
  assert.equal(parseHeader([{ text: "the.matcha_co ✓ 23m" }]).handle, "the.matcha_co");
  assert.equal(parseHeader([{ text: "testbrand Just now" }]).age_ms, 0);
  assert.equal(parseHeader([{ text: "MATCHA POP-UP 12PM" }]), null);
  assert.equal(parseHeader([{ text: "SATURDAY 3D" }]), null); // "3d" after a weekday word: not a header (no handle shape before it fails? a weekday is a word)
  assert.equal(ageMs("1w"), 7 * 86400e3);
  const st = { sources: [{ instagram: "Src.Brand", brand: "Source Brand" }], wl: { accounts: [{ platform: "instagram", handle: "watched_one", name: "Watched One" }] }, roster: { accounts: [{ handle: "mattie.tea", name: "Mattie Tea", platform: "instagram" }, { handle: "no-handle-yet", name: "Placeholder", platform: "instagram" }] } };
  assert.deepEqual(matchAccount("src.brand", st), { handle: "src.brand", by: "handle" });
  assert.deepEqual(matchAccount("watchedone", st), { handle: "watched_one", by: "handle, read loosely" });
  assert.deepEqual(matchAccount("matt1e.tea", st), { handle: "mattie.tea", by: "handle, read loosely" });
  assert.deepEqual(matchAccount("mattietea", st), { handle: "mattie.tea", by: "handle, read loosely" });
  assert.deepEqual(matchAccount("sourcebrand", st), { handle: "src.brand", by: "name" });
  assert.equal(matchAccount("nobody", st), null);
  assert.equal(loose("Ma.tt1e_0"), "mattleo");
  const roster = { accounts: [{ handle: "b", platform: "instagram", status: "active", metro: "triangle" }, { handle: "a", platform: "instagram", status: "unreadable", metro: "triangle" }, { handle: "c", platform: "instagram", status: "dropped", metro: "triangle" }, { handle: "d-placeholder", platform: "instagram", status: "candidate", metro: "triangle" }, { handle: "e", platform: "web", status: "active", metro: "triangle" }, { handle: "f", platform: "instagram", status: "quiet", metro: "atlanta" }] };
  assert.deepEqual(followList(roster, "triangle"), ["a", "b"]);
  assert.deepEqual(followList(roster), ["a", "b", "f"]);
  for (const v of ["tray", "dm", "intake"]) assert.equal(howFound({ found_via: v }), v);
  const base = { venue: "Lucky Tree", address: "1104 Broad St", start: "2026-12-05T11:00:00-05:00", read_from: { date_on: "flyer" } };
  for (const via of ["mention", "dm", "intake", "tray"]) {
    assert.equal(evidenceClass({ ...base, via }), "image", via);
    assert.equal(keepEvent({ ...base, via, id: "x", title: "someone pop-up", description: "", state: "NC", source_id: "someone" }, { sourceIds: new Set() }), true, via);
  }
  assert.equal(validated({ ...base, via: "tray", hold: "flyer prints a date but no place" }), false);
});
