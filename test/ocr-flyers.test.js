// OCR on every post picture (ocr-yield lane, 2026-12-05): the flyer's brand, dates, times, venue and street, with the row that printed each.
// Picture fixtures: test/fixtures/ocr/flyers/*.png, composed by tools/ocr-flyer-fixtures.js (plain type on a plain ground, made-up names and
// streets; no Instagram picture is in the repo). The other tests build readings by hand, so they run without tesseract.js.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createOcr, createPostOcr, ocrAvailable, FLYER_PLAN, textless, datesFromReading, placeFromReading, usableRows, cleanRow, normalizeDates, applyFlyer, DATE_AND_MENU, CAPTION_DATED } from "../ingest/lib/ocr.js";
import { flyerFields, knownIndex, inferRange, timeForDay, timeText, compactFields } from "../ingest/lib/flyer.js";
import { openSample, compactReading, rehydrate } from "../ingest/lib/ocr-sample.js";
import { itemToCandidates, flyerHints } from "../ingest/lib/pipeline.js";
import { validationFor, HOLD } from "../ingest/lib/validate.js";
import { mapBusinessDiscovery, imagesOf } from "../ingest/adapters/instagram-graph.js";
import { funnel } from "../ingest/ocr-funnel.js";

process.env.MATCHA_NO_MODEL = "1";
const REF = { y: 2026, mo: 12, d: 3 };
const POSTED = "2026-12-03T18:00:00+0000";
// A reading from rows of text: each row one line, each word read at the given confidence (95 unless the word is [text, conf]).
const W = (t, conf = 95) => (Array.isArray(t) ? { text: t[0], conf: t[1] } : { text: t, conf });
function reading(...rows) {
  const lines = rows.map((r, i) => {
    const words = (Array.isArray(r) ? r : String(r).split(" ")).map((w) => W(w));
    const text = words.map((w) => w.text).join(" ");
    const chars = words.reduce((n, w) => n + w.text.length, 0) || 1;
    return { text, conf: Math.round(words.reduce((n, w) => n + w.conf * w.text.length, 0) / chars), box: { x0: 10, y0: i * 60, x1: 900, y1: i * 60 + 40 }, size: 40, words };
  });
  return { lines, rows: lines.map((l) => ({ text: l.text, conf: l.conf, y: l.box.y0, lines: [l] })), conf: 90 };
}
const fields = (rows, ctx = {}) => flyerFields([reading(...rows)], { ref: REF, published_at: POSTED, index: null, ...ctx });

// ---- the confidence rule ----------------------------------------------------------------------------------------------------------------
test("a date read at 95 is kept when a flourish beside it read at 40", () => {
  const r = reading([["✿", 30], "SAT", "DEC", "12", ["ee", 35]]);
  assert.ok(r.rows[0].conf < 80, "the row as a whole is under LINE_CONF");
  assert.deepEqual(cleanRow(r.rows[0]), { text: "SAT DEC 12", conf: 95 });
  assert.equal(usableRows(r).length, 1);
  assert.deepEqual(datesFromReading(r, REF)[0].dates.map((d) => `${d.mo}/${d.d}`), ["12/12"]);
});
test("a real word read low in the middle of a row is not dropped, and the row stays out", () => {
  const r = reading(["at", "Blue", ["Bottle", 40], "Cafe"]);
  assert.equal(cleanRow(r.rows[0]).text, "at Blue Bottle Cafe");
  assert.equal(usableRows(r).length, 0); // "at Blue" alone would be a wrong venue
  const end = reading(["@", "MAPLE", "ROOM", ["Lounge", 40]]); // a long word at the end is a word, not a flourish
  assert.equal(usableRows(end).length, 0);
});

// ---- dates: lists, ranges, deadlines, relative days ------------------------------------------------------------------------------------
test("date lists and ranges as flyers print them", () => {
  assert.equal(normalizeDates("12/6-12/9"), "12/6-9");
  assert.equal(normalizeDates("11/30-12/2"), "11/30 & 12/2");
  assert.equal(normalizeDates("Dec 3, 10 and 17"), "Dec 3, Dec 10 and Dec 17");
  assert.equal(normalizeDates("DEC 5TH, 6TH & 7TH"), "DEC 5TH, DEC 6TH & DEC 7TH");
  const days = (rows) => fields(rows).dates.map((d) => d.day);
  assert.deepEqual(days(["DEC 12 & 13"]), ["2026-12-12", "2026-12-13"]);
  assert.deepEqual(days(["12/12-12/13"]), ["2026-12-12", "2026-12-13"]);
  assert.deepEqual(days(["SAT DEC 12 | SUN DEC 13"]), ["2026-12-12", "2026-12-13"]);
  assert.deepEqual(days(["DEC 12, 19 AND 26"]), ["2026-12-12", "2026-12-19", "2026-12-26"]);
  assert.ok(fields(["12/12-12/15"]).dates.every((d) => d.range), "four days in a range are a span (the gate holds them)");
  assert.deepEqual(days(["SUNDAY, DEC 12"]), [], "the printed weekday must agree (Dec 12 2026 is a Saturday)");
  assert.deepEqual(days(["SAT 11AM-5PM", "DEC12 LACKAWANNA STATION", "SUN 11AM-5PM", "DEC 15 LACKAWANNA STATION"]), ["2026-12-12"], "a weekday on the next row must agree too");
});
test("a deadline or a sale is not a pop-up day", () => {
  assert.deepEqual(fields(["HOLIDAY KITS", "PRE-ORDERS CLOSE 12/10"]).dates, []);
  assert.deepEqual(fields(["BUY A GIFT CARD", "PROMO VALID THROUGH 12/4"]).dates, []);
  assert.ok(fields(["BUY A GIFT CARD", "PROMO VALID THROUGH 12/4"]).notEvent);
  assert.deepEqual(fields(["CLOSED DEC 24 & 25"]).dates, []);
  assert.equal(fields(["MATCHA POP-UP", "DEC 12", "@ CEDAR HALL"]).dates.length, 1);
});
test("a relative day only with the post's own day, and only when nothing prints a date", () => {
  const f = fields(["THIS SATURDAY", "@ HARBOR HALL"]);
  assert.deepEqual(f.dates.map((d) => [d.day, d.relative, d.quote]), [["2026-12-05", true, "THIS SATURDAY (posted 2026-12-03)"]]);
  assert.deepEqual(fields(["THIS SATURDAY"], { published_at: null }).dates, []);
  assert.deepEqual(fields(["THIS SATURDAY"], { caption: "Pop-up Dec 12!" }).dates, []); // the caption prints the date: it rules
  assert.deepEqual(fields(["SATURDAYS 9-1"]).dates, []); // a bare weekday is hours, not a day
});

// ---- times ----------------------------------------------------------------------------------------------------------------------------
test("times and ranges, am/pm inferred only on a dated flyer", () => {
  assert.deepEqual(inferRange(11, 0, 3, 0), { start: { h: 11, mi: 0 }, end: { h: 15, mi: 0 } });
  assert.deepEqual(inferRange(9, 0, 11, 0), { start: { h: 9, mi: 0 }, end: { h: 11, mi: 0 } });
  assert.deepEqual(inferRange(6, 0, 9, 0), { start: { h: 18, mi: 0 }, end: { h: 21, mi: 0 } });
  assert.deepEqual(inferRange(12, 0, 6, 0), { start: { h: 12, mi: 0 }, end: { h: 18, mi: 0 } });
  const t = (rows) => fields(rows).times.map((x) => timeText(x) + (x.inferred ? "*" : ""));
  assert.deepEqual(t(["DEC 12 & 13", "10-2"]), ["10am–2pm*"]);
  assert.deepEqual(t(["10-2"]), []); // no date on the flyer: "10-2" could be anything
  assert.deepEqual(t(["DEC 12", "11A - 3P"]), ["11am–3pm"]);
  assert.deepEqual(t(["SAT DEC 12 11AM-4PM"]), ["11am–4pm"]);
  assert.deepEqual(t(["DEC 12", "$5-7"]), []); // a price
  const f = fields(["DEC 05 SEPHORA", "10AM - 4PM", "DEC 06 FAHERTY", "11AM- 3PM"]);
  assert.equal(timeText(timeForDay(f, "2026-12-05")), "10am–4pm");
  assert.equal(timeText(timeForDay(f, "2026-12-06")), "11am–3pm");
});

// ---- places ---------------------------------------------------------------------------------------------------------------------------
test("the venue after @, at, Location:, over the street; the street and the city", () => {
  const f = fields(["SATURDAY, DEC 12", "@ BLUE HERON COFFEE", "1201 E MAIN ST", "DURHAM, NC 27701"]);
  assert.deepEqual([f.venue.name, f.venue.how], ["Blue Heron Coffee", "@"]);
  assert.deepEqual([f.address.address, f.address.city, f.address.state, f.address.zip], ["1201 E Main St", "Durham", "NC", "27701"]);
  assert.deepEqual([f.city.city, f.city.state], ["Durham", "NC"]);
  assert.equal(fields(["DEC 12", "AT THE GREEN FERN MARKET"]).venue.name, "Green Fern Market"); // "Market" is not "Mar"
  assert.equal(fields(["DEC 12", "LOCATION: CEDAR HALL"]).venue.how, "location");
  const above = fields(["SUNDAY, DEC 13", "Kingfisher Cafe", "210 W Main St", "Carrboro, NC 27510"]);
  assert.deepEqual([above.venue.name, above.venue.how, above.address.city], ["Kingfisher Cafe", "above the street", "Carrboro"]);
  assert.equal(fields(["DEC 12", "AT 5PM"]).venue, null); // never a time
  assert.equal(fields(["DEC 12", "@kumowhisk"]).venue, null); // a handle is not a venue
  const host = knownIndex({ hosts: [{ name: "Durham Central Park", handle: "durhamcentralpark", city: "Durham", state: "NC", address: "501 Foster St, Durham, NC 27701" }] });
  const h = fields(["DEC 12", "@DURHAMCENTRALPARK"], { index: host });
  assert.deepEqual([h.venue.name, h.venue.how], ["Durham Central Park", "host"]);
  assert.deepEqual(flyerHints(compactFields(h)), { venue: "Durham Central Park", address: "501 Foster St, Durham, NC 27701", city: "Durham", state: "NC" });
  const sched = fields(["DEC 05 SEPHORA", "10AM - 4PM", "DEC 06 FAHERTY", "11AM- 3PM"]);
  assert.deepEqual(Object.values(sched.dateVenues).map((v) => v.name), ["Sephora", "Faherty"]);
  assert.equal(sched.multi, true);
  // a venue alone on its own line, named by a place noun; an event's own name is not a venue
  assert.deepEqual([fields(["KINSCO X", "12/06/26", "1PM - 5PM", "HOMEFLOUR MARKET"]).venue.name, fields(["KINSCO X", "12/06/26", "HOMEFLOUR MARKET"]).venue.how], ["Homeflour Market", "own line"]);
  assert.equal(fields(["WINTER MARKET", "DEC 12"]).venue, null);
  assert.equal(fields(["WHERE YOU CAN FIND", "JOON", "DEC 12"]).venue, null); // "where" leads a venue only with ":" or "?"
  assert.equal(fields(["WHERE: CEDAR HALL", "DEC 12"]).venue.name, "Cedar Hall");
  const glued = fields(["DEC 6", "2891E Dublin Granville Rd, Columbus OH, 43231"]); // "2891E" is "2891 E"
  assert.deepEqual([glued.address.address, glued.address.city, glued.address.state], ["2891 E Dublin Granville Rd", "Columbus", "OH"]);
  assert.deepEqual(fields(["Open Invite", "December 12-13", "Interested? Email"]).dates, []); // a vendor call
});
test("a venue the extractor reads only off the flyer's date row is dropped", async () => {
  const it = item("", ["RIDAY, DECEMBER 12", "5:45 AM MEETUP"]);
  const [c] = await itemToCandidates(it, SOURCE, new Date("2026-12-04T12:00:00Z"), "kumowhisk");
  assert.equal(c.venue, "");
  assert.equal(c.hold, HOLD.ocrPlace);
});

// ---- brand, handles, notes, menu -----------------------------------------------------------------------------------------------------
test("the brand: the posting account, or an account we know that the flyer prints", () => {
  const idx = knownIndex({ sources: [{ instagram: "kumowhisk", brand: "Kumo Whisk Matcha" }], watch: [{ handle: "mossmilk", name: "Moss & Milk Matcha" }] });
  assert.equal(fields(["KUMO WHISK MATCHA", "DEC 12"], { account: { handle: "kumowhisk", name: "Kumo Whisk Matcha" }, index: idx }).brand.how, "posting account, printed on the flyer");
  assert.equal(fields(["DEC 12"], { account: { handle: "kumowhisk", name: "Kumo Whisk Matcha" }, index: idx }).brand.how, "posting account");
  assert.equal(fields(["@MOSSMILK X @NEWBRAND", "DEC 12"], { index: idx }).brand.handle, "mossmilk");
  assert.equal(fields(["MOSS & MILK MATCHA", "DEC 12"], { index: idx }).brand.how, "name on the flyer (watch list)");
  assert.equal(fields(["SOMEONE NEW", "DEC 12"], { index: idx }).brand, null); // a raw read is never a brand
  const c = fields(["KUMO WHISK X @SUNNYBAKES", "DEC 12", "@ CEDAR HALL"], { account: { handle: "kumowhisk", name: "Kumo Whisk" }, index: idx });
  assert.deepEqual(c.collaborators, ["sunnybakes"]);
  const m = fields(["SUN DEC 13", "STRAWBERRY MATCHA LATTE", "UBE MATCHA LATTE", "HOJICHA LATTE", "WHILE SUPPLIES LAST", "CASH ONLY"]);
  assert.deepEqual(m.notes, ["while supplies last", "cash only"]);
  assert.ok(m.menu.includes("strawberry matcha latte") || m.menu.includes("strawberry matcha"), JSON.stringify(m.menu));
});

// ---- evidence through the pipeline and the gate --------------------------------------------------------------------------------------
const SOURCE = { id: "kumo-whisk", brand: "Kumo Whisk", instagram: "kumowhisk", home_city: "Durham", home_state: "NC", kind: "popup", category: "matcha" };
function item(caption, rows, reason = DATE_AND_MENU) {
  const r = reading(...rows);
  const ref = REF;
  const it = { source_url: "https://www.instagram.com/p/DKUMO1/", text: caption, published_at: POSTED, handle: "kumowhisk", media_type: "IMAGE", image_url: "https://scontent.example/p.jpg", posts: { instagram: "https://www.instagram.com/p/DKUMO1/" } };
  const f = flyerFields([r], { ref, caption, published_at: POSTED, account: { handle: "kumowhisk", name: "Kumo Whisk" }, index: null });
  return applyFlyer(it, f, { reason, readings: [r], ref });
}
test("a flyer that prints a date and a venue validates by ocr when the caption says only 'see flyer', with every field's source", async () => {
  const it = item("see flyer ✨", ["KUMO WHISK", "SATURDAY, DEC 12", "11AM - 3PM", "@ BLUE HERON COFFEE", "1201 E MAIN ST", "DURHAM, NC 27701", "WHILE SUPPLIES LAST"]);
  assert.equal(it.validation, "ocr");
  const [c, ...more] = await itemToCandidates(it, SOURCE, new Date("2026-12-04T12:00:00Z"), "kumowhisk");
  assert.equal(more.length, 0);
  assert.equal(c.validated_by, "ocr");
  assert.equal(c.validated_quote, "DEC 12"); // the date as printed (validate.js ocrRow)
  assert.equal(c.start, "2026-12-12T11:00:00-05:00");
  assert.equal(c.end, "2026-12-12T15:00:00-05:00");
  assert.equal(c.venue, "Blue Heron Coffee");
  assert.equal(c.address, "1201 E Main St");
  assert.equal(c.hours, "11am–3pm, while supplies last");
  assert.deepEqual(c.read_from, { date: "explicit", date_on: "flyer", time: "flyer", place: "flyer street", brand: "posting account, printed on the flyer" });
  assert.deepEqual(c.flyer.notes, ["while supplies last"]);
  assert.ok(c.flyer.rows.includes("SATURDAY, DEC 12") && c.flyer.rows.includes("@ BLUE HERON COFFEE"));
});
test("the caption's date with the flyer's time and street: read_from says which is which", async () => {
  const it = item("Pop-up at Blue Heron Coffee Dec 12!", ["11AM - 3PM", "1201 E MAIN ST", "DURHAM, NC 27701"], CAPTION_DATED);
  assert.equal(it.validation, undefined);
  const [c] = await itemToCandidates(it, SOURCE, new Date("2026-12-04T12:00:00Z"), "kumowhisk");
  assert.equal(c.validated_by, "caption");
  assert.equal(c.start, "2026-12-12T11:00:00-05:00");
  assert.equal(c.address, "1201 E Main St");
  assert.equal(c.read_from.date_on, "caption");
  assert.equal(c.read_from.time, "flyer");
  assert.equal(c.read_from.place, "flyer street");
});
test("a flyer with a date and no place is an unconfirmed row with the reason", async () => {
  const it = item("", ["DECEMBER 12TH"]);
  const [c] = await itemToCandidates(it, SOURCE, new Date("2026-12-04T12:00:00Z"), "kumowhisk");
  assert.equal(c.validated_by, undefined);
  assert.equal(c.hold, HOLD.ocrPlace);
  assert.equal(validationFor(it, SOURCE, { ...c, venue: "Cedar Hall" }).validated_by, "ocr");
});
test("a schedule slide: each day gets its own venue and time", async () => {
  const it = item("December schedule!", ["CELESTE", "DEC 12 SEPHORA", "10AM - 4PM", "DEC 13 FAHERTY", "11AM- 3PM"]);
  const cs = await itemToCandidates(it, SOURCE, new Date("2026-12-04T12:00:00Z"), "kumowhisk");
  const by = Object.fromEntries(cs.map((c) => [c.start.slice(0, 10), c]));
  assert.equal(by["2026-12-12"].venue, "Sephora");
  assert.equal(by["2026-12-12"].start, "2026-12-12T10:00:00-05:00");
  assert.equal(by["2026-12-13"].venue, "Faherty");
  assert.equal(by["2026-12-13"].start, "2026-12-13T11:00:00-05:00");
  assert.ok(cs.every((c) => c.validated_by === "ocr" && c.read_from.place === "flyer venue"));
});
test("a relative flyer day: validated with the post's day in the quote", async () => {
  const it = item("", ["THIS SATURDAY", "@ HARBOR HALL", "11AM - 4PM"]);
  const [c] = await itemToCandidates(it, SOURCE, new Date("2026-12-04T12:00:00Z"), "kumowhisk");
  assert.equal(c.start, "2026-12-05T11:00:00-05:00");
  assert.equal(c.validated_by, "ocr");
  assert.equal(c.validated_quote, "THIS SATURDAY (posted 2026-12-03)");
});

// ---- carousel children, the sample, the caps -----------------------------------------------------------------------------------------
test("the full read's carousel: every photo, never a video", () => {
  const m = { caption: "Pop-up!", permalink: "https://www.instagram.com/p/DCAR1/", timestamp: POSTED, media_type: "CAROUSEL_ALBUM", media_url: "https://x/1.jpg", children: { data: [{ media_type: "IMAGE", media_url: "https://x/1.jpg" }, { media_type: "VIDEO", media_url: "https://x/v.mp4" }, { media_type: "IMAGE", media_url: "https://x/2.jpg" }] } };
  assert.deepEqual(imagesOf(m), ["https://x/1.jpg", "https://x/2.jpg"]);
  const [it] = mapBusinessDiscovery({ business_discovery: { media: { data: [m] } } }, "kumowhisk");
  assert.deepEqual(it.images, ["https://x/1.jpg", "https://x/2.jpg"]);
  assert.deepEqual(imagesOf({ media_type: "VIDEO", media_url: "https://x/v.mp4" }), []);
});
const PNG = fs.readFileSync("test/fixtures/ocr/flyers/deadline.png");
const imageHttp = (log) => async (u) => { log.push(u); return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.length) }; };
const fakeOcr = (r, n) => async () => ({ read: async () => { n.reads++; return { ...r, ms: 5, passes: ["grey"] }; }, close: async () => {} });
const post = (i, extra = {}) => ({ source_url: `https://www.instagram.com/p/DP${i}/`, text: "see flyer", published_at: POSTED, handle: "kumowhisk", media_type: "IMAGE", image_url: `https://scontent.example/${i}.jpg`, posts: {}, ...extra });
test("the time cap: pictures per run and seconds per run hold; a carousel reads each photo up to perPost", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  const n = { reads: 0 }, log = [];
  const r = reading("SATURDAY, DEC 12", "@ CEDAR HALL");
  const p = createPostOcr({ http: imageHttp(log), now: () => new Date("2026-12-04T12:00:00Z"), makeOcr: fakeOcr(r, n), limits: { perRun: 3, perPost: 2, idleMs: 10 } });
  await p.apply([post(1, { images: ["https://a/1.jpg", "https://a/2.jpg", "https://a/3.jpg"] }), post(2), post(3)], SOURCE);
  await p.close();
  assert.equal(n.reads, 3);
  assert.deepEqual(log.slice(0, 2), ["https://a/1.jpg", "https://a/2.jpg"]); // perPost 2: the third photo is not read
  assert.equal(p.stats.capped, 1);
  assert.equal(p.stats.dated, 2);
  const slow = createPostOcr({ http: imageHttp([]), now: () => new Date("2026-12-04T12:00:00Z"), makeOcr: async () => ({ read: async () => { await new Promise((res) => setTimeout(res, 30)); return { ...r, ms: 30, passes: ["grey"] }; }, close: async () => {} }), limits: { runMs: 20, idleMs: 10 } });
  await slow.apply([post(1), post(2), post(3)], SOURCE);
  await slow.close();
  assert.equal(slow.stats.read, 1); // the first read passes the 20 ms; nothing more starts
  assert.equal(slow.stats.capped, 2);
});
test("the sample keeps the text, never the picture, and a picture read once is replayed, not fetched again", { skip: !ocrAvailable() && "tesseract.js not installed" }, async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ocrs-")), "ocr-posts.jsonl");
  const n = { reads: 0 }, log = [];
  const r = reading("SATURDAY, DEC 12", "@ CEDAR HALL");
  const s1 = openSample(file, new Date("2026-12-04T12:00:00Z"));
  const p1 = createPostOcr({ http: imageHttp(log), now: () => new Date("2026-12-04T12:00:00Z"), makeOcr: fakeOcr(r, n), sample: s1, limits: { idleMs: 10 } });
  await p1.apply([post(1)], SOURCE);
  await p1.close();
  s1.save();
  const line = fs.readFileSync(file, "utf8").trim();
  assert.ok(!/scontent|\.jpg/.test(line), "no picture address and no bytes in the sample");
  const row = JSON.parse(line);
  assert.equal(row.key, "DP1#0");
  assert.equal(row.caption, "see flyer");
  assert.deepEqual(row.reading.lines[0].w[0], ["SATURDAY,", 95]);
  const s2 = openSample(file, new Date("2026-12-04T13:00:00Z"));
  const p2 = createPostOcr({ http: imageHttp(log), now: () => new Date("2026-12-04T13:00:00Z"), makeOcr: fakeOcr(r, n), sample: s2, limits: { idleMs: 10 } });
  const it = post(1);
  await p2.apply([it], SOURCE);
  await p2.close();
  assert.equal(n.reads, 1);
  assert.equal(log.length, 1);
  assert.equal(p2.stats.cached, 1);
  assert.deepEqual(it.ocr.dates, ["2026-12-12"]);
  // ...and the funnel replays it offline
  const out = await funnel(s2.rows(), { now: new Date("2026-12-04T12:00:00Z"), index: null });
  assert.equal(out.total.date, 1);
  assert.equal(out.total["validated by ocr"], 1);
  const back = rehydrate(compactReading(r));
  assert.deepEqual(back.rows.map((x) => x.text), r.rows.map((x) => x.text));
});

// ---- the composed flyers, read for real ------------------------------------------------------------------------------------------------
const EXPECT = {
  "date-time-venue-street": { dates: ["2026-12-12"], time: "11am–3pm", venue: "Blue Heron Coffee", street: "1201 E Main St", city: "Durham" },
  "date-list-bare-time": { dates: ["2026-12-12", "2026-12-13"], time: "10am–2pm", venue: "Green Fern Market", city: "Raleigh" },
  "numeric-range": { dates: ["2026-12-12", "2026-12-13"], time: "9am–1pm", venue: "Cedar Hall", street: "44 Oak Ave", city: "Cary" },
  "weekday-bar": { dates: ["2026-12-12", "2026-12-13"], time: "12pm–5pm", venue: "Riverside Plaza" },
  "carousel-schedule": { dates: ["2026-12-12", "2026-12-19", "2026-12-20"], street: "210 W Main St", multi: true },
  "flourish-date": { dates: ["2026-12-12"], time: "10am–2pm", venue: "Maple Room" },
  "deadline": { dates: [] },
  "relative-day": { dates: ["2026-12-05"], time: "11am–4pm", venue: "Harbor Hall" },
  "venue-above-street": { dates: ["2026-12-13"], venue: "Kingfisher Cafe", street: "210 W Main St", city: "Carrboro" },
  "light-on-dark": { dates: ["2026-12-18"], time: "6pm–9pm", venue: "The Lantern Room", street: "301 W Franklin St", city: "Chapel Hill" },
  "menu-supplies": { dates: ["2026-12-13"], venue: "Blue Heron Coffee", notes: ["while supplies last"], menu: ["strawberry matcha latte", "ube matcha latte", "hojicha latte"] },
  "month-list": { dates: ["2026-12-12", "2026-12-19", "2026-12-26"], time: "10am–2pm", venue: "Pine Street Market" },
};
test("the twelve composed flyers: every field the layout prints", { skip: !ocrAvailable() && "tesseract.js not installed", timeout: 180000 }, async () => {
  const o = await createOcr();
  try {
    for (const [name, want] of Object.entries(EXPECT)) {
      const r = await o.read(fs.readFileSync(`test/fixtures/ocr/flyers/${name}.png`), { plan: FLYER_PLAN, bands: true, textless, until: (x) => datesFromReading(x, REF).length > 0 && !!placeFromReading(x) });
      const f = flyerFields([r], { ref: REF, published_at: POSTED, index: null });
      assert.deepEqual(f.dates.map((d) => d.day), want.dates, name);
      if (want.time) assert.equal(timeText(f.times[0]), want.time, name);
      if (want.venue) assert.equal(f.venue?.name, want.venue, name);
      if (want.street) assert.equal(f.address?.address, want.street, name);
      if (want.city) assert.equal(f.city?.city, want.city, name);
      if (want.multi) assert.equal(f.multi, true, name);
      if (want.notes) assert.deepEqual(f.notes, want.notes, name);
      if (want.menu) assert.deepEqual(f.menu, want.menu, name);
    }
  } finally { await o.close(); }
});
