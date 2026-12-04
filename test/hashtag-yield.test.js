// The hashtag keep funnel (hashtag-yield lane, 2026-12-04): a brand's own hashtag post with a date and a place is a pop-up, places come from
// known hosts, shops and the venue the caption prints, short and dotted dates resolve against the post, a host's own post is a finder read
// for its vendor, and every post's stage is counted per tag. Every caption here is invented; brands, shops and handles are made up except the
// Raleigh Night Market host row, which is copied from data/hosts.json.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyze, settle, harvestCtx, usPlace, venueFromCaption, shopIndex, harvest, postStage, ANNOUNCE } from "../ingest/lib/hashtags.js";
import { processItems } from "../ingest/lib/pipeline.js";
import { findDates } from "../ingest/lib/extract.js";
import { kindFor, validationFor } from "../ingest/lib/validate.js";
import { validated, evidenceClass } from "../ingest/lib/validated.js";
import { clean } from "../ingest/lib/write.js";
import { createRate } from "../ingest/adapters/instagram-graph.js";

process.env.MATCHA_NO_MODEL = "1";
const now = new Date("2026-12-04T15:00:00Z"); // a Friday
const posted = "2026-12-03T14:00:00+0000"; // the Thursday before
const RNM = { name: "Raleigh Night Market", handle: "theraleighnightmarket", city: "Raleigh", state: "NC", address: "306 Parham St, Raleigh, NC 27601", aliases: ["Raleigh Night Market"] };
const SHOPS = [{ name: "Jade Room Tea", city: "Durham", state: "NC", country: "US", address: "12 Fake Alley, Durham, NC 27701", instagram: "jaderoomtea" }];
const wl = { accounts: [
  { handle: "kumomatcha.co", platform: "instagram", status: "watching", found_via: "manual", name: "Kumo Matcha Co" },
  { handle: "moss.and.whisk", platform: "instagram", status: "unreadable", found_via: "seed", source_id: "moss-and-whisk", name: "Moss & Whisk Matcha" },
  { handle: "dumpling.lab", platform: "instagram", status: "watching", found_via: "manual" },
  { handle: "fernfoldmatcha", platform: "instagram", status: "watching", found_via: "manual", recent: [{ permalink: "https://www.instagram.com/p/FERN0001/", caption: "pop-up" }] },
  { handle: "theraleighnightmarket", platform: "instagram", status: "watching", found_via: "manual", role: "host", name: "Raleigh Night Market" },
] };
const sources = [{ id: "moss-and-whisk", brand: "Moss & Whisk Matcha", instagram: "moss.and.whisk", home_city: "Raleigh", home_state: "NC" }];
const ctx = harvestCtx({ wl, sources, hosts: [RNM], shops: SHOPS, queried: ["raleighmatcha", "raleighpopup"] });
let n = 0;
const post = (caption, extra = {}) => ({ caption, permalink: `https://www.instagram.com/p/TEST${String(++n).padStart(4, "0")}/`, timestamp: posted, media_type: "IMAGE", ...extra });

// The harvest's way through one post: analyze -> extract -> settle, as harvest() does it.
async function read(p, tag = "raleighmatcha") {
  const a = analyze(p, tag, ctx);
  if (!a.item) return { a, stage: postStage(a, p), cands: [] };
  const { candidates } = await processItems([a.item.raw], a.item.source, { now, handle: a.item.source.instagram });
  const cands = settle(candidates, { now, placeFrom: a.item.placeFrom, item: a.item });
  return { a, cands, stage: !candidates.length ? "no date" : !cands.length ? "date passed" : "kept" };
}

// ---- (a) the brand's own post ------------------------------------------------------------------------------------------------------
test("(a) a brand's own announcement with a relative day and a printed venue is caption evidence; the day keeps what it was read against", async () => {
  const { a, cands } = await read(post("We'll be popping up at Jade Room this Saturday 10am-2pm! Come say hi kumomatcha.co 🍵 #raleighmatcha #matcha\n📍 Oak Hall Market, Raleigh"));
  assert.deepEqual(a.owner, { by: "brand", from: "known brand" });
  assert.equal(cands.length, 1);
  const c = cands[0];
  assert.equal(c.start.slice(0, 10), "2026-12-05", "this Saturday from a Thursday post");
  assert.equal(c.validated_by, "caption");
  assert.equal(c.validated_quote, "this Saturday (posted 2026-12-03)");
  assert.equal(c.via, "graph");
  assert.deepEqual(c.read_from, { owner: "brand's own post (known brand)", date: "relative", posted: "2026-12-03", place: "caption venue" });
  assert.ok(c.venue, "a printed venue");
  assert.ok(validated(clean({ ...c, id: "x", source_id: c.source_id })), "the gate's predicate passes it");
  assert.equal(evidenceClass(clean({ ...c, id: "x" })), "caption");
});
test("(a) the same words from a fan are a hashtag sighting: the relative day is held, the row is written unconfirmed", async () => {
  const { a, cands } = await read(post("Can't wait for kumomatcha.co at Jade Room this Saturday in Raleigh!! #raleighmatcha #matcha"));
  assert.equal(a.owner, null);
  assert.equal(cands.length, 1);
  assert.equal(cands[0].validated_by, undefined);
  assert.equal(cands[0].hold, "hashtag post with no printed date");
  assert.equal(cands[0].read_from.owner, "hashtag sighting");
  assert.equal(validated(clean({ ...cands[0], id: "x" })), false);
});
test("(a) an own post with a date and only a city is written unconfirmed, never validated: a place must be printed or known", async () => {
  const { a, cands } = await read(post("Find us this Sunday! fernleaf.matcha is back in Durham with a holiday menu 🎄 #durhammatcha #matcha"));
  assert.equal(a.owner?.by, "brand");
  assert.equal(cands.length, 1);
  assert.equal(cands[0].hold, "hashtag post with no printed place");
});
test("(a) the account in the venue slot is where the pop-up is, not whose post it is", () => {
  const a = analyze(post("We'll be at kumomatcha.co this Saturday with our new pastries! #raleighpopup #matcha"), "raleighpopup", ctx);
  assert.equal(a.owner, null, "'at <account>' names the venue");
  assert.ok(ANNOUNCE.test("catch us at the market") && !ANNOUNCE.test("we loved the matcha at the market"));
});
test("(a) a post a watched account's own read listed is that account's, whatever the caption names", async () => {
  const { a, cands } = await read(post("Saturday Dec 5 we are at Raleigh Night Market, 5-10pm 🍵 #raleighmatcha", { permalink: "https://www.instagram.com/p/FERN0001/" }));
  assert.equal(a.who.handle, "fernfoldmatcha");
  assert.deepEqual(a.owner, { by: "brand", from: "watched account's own post" });
  assert.equal(cands[0].validated_by, "caption");
  assert.equal(cands[0].venue, "Raleigh Night Market");
  assert.equal(cands[0].address, "306 Parham St");
});
test("(a) a known brand named in words maps to its account (an unreadable personal account's own post)", async () => {
  const { a, cands } = await read(post("Moss & Whisk Matcha here! Catch us Sun 12.6 at Raleigh Night Market from noon 🍵 #raleighmatcha"));
  assert.equal(a.who.handle, "moss.and.whisk");
  assert.equal(a.owner?.by, "brand");
  assert.equal(cands[0].start.slice(0, 10), "2026-12-06");
  assert.equal(cands[0].validated_by, "caption");
  assert.equal(cands[0].read_from.place, "host");
});

// ---- (b) places -----------------------------------------------------------------------------------------------------------------
test("(b) a known host beats 'City, ST' when they agree, and gives its name and street; a host alias in another state is not that host", () => {
  const p = usPlace("Raleigh Night Market, Raleigh, NC tonight", "", null, [RNM]);
  assert.deepEqual([p.from, p.venue, p.address], ["host", "Raleigh Night Market", "306 Parham St, Raleigh, NC 27601"]);
  const elsewhere = usPlace("Raleigh Night Market, Austin, TX tonight", "", null, [RNM]);
  assert.equal(elsewhere.from, "city-state");
  assert.equal(elsewhere.city, "Austin");
});
test("(b) a shop on data/shops.json is the venue when named in a venue slot in its own city, or by its handle", () => {
  const idx = shopIndex(SHOPS);
  const named = usPlace("Matcha pop-up at Jade Room Tea in Durham this Sunday", "durhammatcha", null, [], idx);
  assert.deepEqual([named.from, named.venue, named.address], ["shop", "Jade Room Tea", "12 Fake Alley, Durham, NC 27701"]);
  assert.equal(usPlace("Jade Room Tea is my favourite in Durham", "", null, [], idx).from, "city", "a name outside a venue slot is not a venue");
  assert.equal(usPlace("Matcha pop-up at Jade Room Tea in Austin", "", null, [], idx).from, "city", "another city's shop name is not that shop");
  assert.equal(usPlace("popping up with jaderoomtea Sunday", "", null, [], idx).from, "shop", "the shop's bare handle");
});
test("(b) the venue the caption prints: the pin line, else 'at the ...'; never a city, a link or a day", () => {
  assert.equal(venueFromCaption("come through!\n📍 Oak Hall Market, 22 Fake St\n⏰ 10-2"), "Oak Hall Market");
  assert.equal(venueFromCaption("📍 thaiyoandfriends x makersyard ⏰ 11am"), "thaiyoandfriends x makersyard");
  assert.equal(venueFromCaption("Find us at the Winter Makers Market on Saturday"), "The Winter Makers Market");
  assert.equal(venueFromCaption("📍 Raleigh, NC"), null);
  assert.equal(venueFromCaption("📍 Durham"), null);
  assert.equal(venueFromCaption("📍 link in bio"), null);
  assert.equal(venueFromCaption("see you at Christmas"), null);
});

// ---- (c) dates ------------------------------------------------------------------------------------------------------------------
test("(c) 'this Sat', 'next Fri', 'Sat 12/6', 'Sat 12.6', 'on 12.6', 'Dec 6th' resolve against the post day; prices and sizes do not", () => {
  const ref = { y: 2026, mo: 12, d: 3 };
  const day = (t) => findDates(t, ref).flatMap((g) => g.dates.map((d) => `${d.mo}/${d.d}`));
  assert.deepEqual(day("catch us this Sat"), ["12/5"]);
  assert.deepEqual(day("next Fri at the park"), ["12/11"]);
  assert.deepEqual(day("Sat 12/6"), ["12/6"]);
  assert.deepEqual(day("Sat 12.6 at the market"), ["12/6"]);
  assert.deepEqual(day("on 12.6 from 10-2"), ["12/6"]);
  assert.deepEqual(day("Dec 6th"), ["12/6"]);
  assert.deepEqual(day("tomorrow"), ["12/4"]);
  assert.deepEqual(day("this weekend"), ["12/5"]);
  assert.deepEqual(day("a 12.5 oz cup"), []);
  assert.deepEqual(day("we sat 4.5 hours in line"), []);
});

// ---- (d) the host's own post -----------------------------------------------------------------------------------------------------
test("(d) a market's own post naming its matcha vendor is a finder read for that vendor, placed at the market", async () => {
  const { a, cands } = await read(post("This week's vendor lineup ✨ dumplings from dumpling.lab, ceremonial matcha from kumomatcha.co and more. Sat Dec 5, 5-10pm at Raleigh Night Market #raleighpopup"), "raleighpopup");
  assert.deepEqual(a.owner, { by: "host", host: "theraleighnightmarket" });
  assert.equal(a.who.candidate.handle, "kumomatcha.co", "the vendor nearest the matcha word");
  assert.equal(cands.length, 1);
  assert.equal(cands[0].validated_by, "finder");
  assert.equal(cands[0].venue, "Raleigh Night Market");
  assert.equal(cands[0].read_from.owner, "host's own post (@theraleighnightmarket)");
  assert.equal(kindFor({ host_post: "x" }, { id: "hashtag:kumo" }).kind, "finder");
});
test("(d) a host post's relative day is held like any finder's: a finder prints its dates", async () => {
  const { cands } = await read(post("Meet our vendors for this Saturday! Matcha by kumomatcha.co at Raleigh Night Market #raleighpopup"), "raleighpopup");
  assert.equal(cands[0].validated_by, undefined);
  assert.equal(cands[0].hold, "relative day with no trusted post date");
});
test("(d) a vendor's own post that names the market is the vendor's, not the market's", () => {
  const a = analyze(post("We'll be at Raleigh Night Market Sat Dec 5 with matcha! Our vendor lineup buddies dumpling.lab too kumomatcha.co #raleighpopup"), "raleighpopup", ctx);
  assert.notEqual(a.owner?.by, "host");
});

// ---- (e) never dropped silently, and the funnel per tag -------------------------------------------------------------------------
test("(e) a dated hashtag sighting with only a tag's city is written unconfirmed; validation needs a place", () => {
  const v = validationFor({ source_url: "https://www.instagram.com/p/X1/", published_at: posted }, { id: "hashtag:a" }, { date_from: "explicit", date_quote: "Dec 5", venue: "", address: "" });
  assert.equal(v.hold, "hashtag post with no printed place");
  const own = validationFor({ source_url: "https://www.instagram.com/p/X1/", published_at: posted, own_post: "named account" }, { id: "hashtag:a" }, { date_from: "explicit", date_quote: "Dec 5", venue: "", address: "" });
  assert.equal(own.hold, "hashtag post with no printed place", "an own post needs a place too");
});

const tmp = (f) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hy-")), f);
const env = { INSTAGRAM_TOKEN: "T", INSTAGRAM_BUSINESS_ID: "99" };
test("harvest: every post's stage is counted per tag, a post the tag showed before is counted once, and each new caption is kept for replay", async () => {
  const file = tmp("hashtags.json");
  fs.writeFileSync(file, JSON.stringify({ general: [], triangle: ["raleighmatcha"], ids: { raleighmatcha: "H1" }, stats: {}, missing: [] }));
  const posts = [
    post("We'll be popping up this Saturday! 📍 Oak Hall Market, Raleigh — kumomatcha.co #raleighmatcha #matcha"),
    post("Iced oat latte kind of morning #raleighmatcha #matcha"),
    post("Vintage finds all weekend #raleighpopup"),
  ];
  const http = async (u) => ({ ok: true, status: 200, json: async () => (/recent_media/.test(u) ? { data: posts } : { data: [] }) });
  const record = { seenFile: tmp("seen.json"), postsFile: tmp("posts.jsonl") };
  const rate = createRate({ file: tmp("rate.json"), now: () => now.getTime() });
  const r = await harvest({ now, env, http, rate, file, wl, sources, record, shops: SHOPS });
  const st = JSON.parse(fs.readFileSync(file, "utf8")).stats.raleighmatcha;
  assert.equal(st.funnel.read, 3);
  assert.equal(st.funnel.validated, 1);
  assert.equal(st.funnel["no brand"], 1, "the latte post names no brand");
  assert.equal(st.funnel["no matcha"], 1);
  assert.equal(r.stats.funnel.own, 1);
  const lines = fs.readFileSync(record.postsFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.stage).sort(), ["no brand", "no matcha", "validated"]);
  assert.ok(lines.every((l) => l.tag === "raleighmatcha" && l.caption && l.permalink));
  // seven hours on, the same three posts again: read, counted as seen before, their stages not counted twice
  const later = new Date(now.getTime() + 7 * 3600000);
  await harvest({ now: later, env, http, rate: createRate({ file: tmp("rate2.json"), now: () => later.getTime() }), file, wl, sources, record, shops: SHOPS });
  const st2 = JSON.parse(fs.readFileSync(file, "utf8")).stats.raleighmatcha;
  assert.equal(st2.funnel.read, 6);
  assert.equal(st2.funnel["seen in an earlier read"], 3);
  assert.equal(st2.funnel.validated, 1);
  assert.equal(fs.readFileSync(record.postsFile, "utf8").trim().split("\n").length, 3, "a post is kept for replay once");
});
