import test from "node:test";
import assert from "node:assert/strict";
import { extract, parseAddress, findTime, splitPlace, findDates } from "../ingest/lib/extract.js";
import { tzFor, zonedIso, isoLocal } from "../ingest/lib/tz.js";

const source = { brand: "X Matcha", home_city: "Los Angeles", home_state: "CA", instagram: "xmatcha", tiktok: null };
const now = "2026-11-22T20:00:00Z"; // Sunday
const ex = (text, extra = {}) => extract({ source_url: "https://e.com/p", text, ...extra }, { source, now });

test("explicit date, time range, @venue and address", () => {
  const [e] = ex("Sat Nov 28, 11am-3pm at @sunnybooks 123 Main St, Los Angeles, CA 90012");
  assert.equal(e.start, "2026-11-28T11:00:00-08:00");
  assert.equal(e.end, "2026-11-28T15:00:00-08:00");
  assert.equal(e.venue, "@sunnybooks");
  assert.equal(e.address, "123 Main St");
  assert.equal(e.zip, "90012");
  assert.equal(e.confidence, "confirmed");
  assert.equal(e.extracted_by, "rule");
});
test("numeric date and bare time", () => {
  const [e] = ex("11/29 at 4");
  assert.equal(e.start, "2026-11-29T16:00:00-08:00");
});
test("day-month form", () => {
  const [e] = ex("29 Nov 2pm");
  assert.equal(e.start, "2026-11-29T14:00:00-08:00");
});
test("long weekday form is date-only", () => {
  const [e] = ex("Saturday, November 28th");
  assert.equal(e.start, "2026-11-28T00:00:00-08:00");
  assert.equal(e.all_day, true);
});
test("date range makes one event per day", () => {
  const r = ex("Nov 29-30 11:00 AM to 3 PM");
  assert.deepEqual(r.map((x) => x.start.slice(0, 10)), ["2026-11-29", "2026-11-30"]);
  assert.equal(r[1].end, "2026-11-30T15:00:00-08:00");
});
test("list with ampersand keeps just two days", () => {
  const r = ex("Dec 5 & 7 from 10 until sold out");
  assert.deepEqual(r.map((x) => x.start.slice(0, 10)), ["2026-12-05", "2026-12-07"]);
  assert.equal(r[0].start.slice(11, 16), "10:00");
  assert.equal(r[0].end, null);
});
test("multiple dates in one caption", () => {
  const r = ex("Pop-ups: Dec 6 11am-2pm and Dec 13 noon-3pm");
  assert.equal(r.length, 2);
  assert.equal(r[1].start, "2026-12-13T12:00:00-08:00");
});
test("relative words resolve against the post date; with none (a paste, a page) they place nothing", () => {
  const p = { published_at: now };
  assert.equal(ex("tomorrow 10am", p)[0].start, "2026-11-23T10:00:00-08:00");
  assert.equal(ex("this Saturday 11-3pm", p)[0].start, "2026-11-28T11:00:00-08:00");
  assert.equal(ex("next Saturday", p)[0].start.slice(0, 10), "2026-12-05");
  assert.equal(ex("this weekend", p)[0].start.slice(0, 10), "2026-11-22");
  for (const t of ["tomorrow 10am", "this Saturday 11-3pm", "next Saturday", "this weekend"]) assert.equal(ex(t).length, 0, t);
});
test("relative words resolve against published_at when given", () => {
  const [e] = ex("tomorrow 10am", { published_at: "2026-12-01T18:00:00Z" });
  assert.equal(e.start.slice(0, 10), "2026-12-02");
});
test("recurring talk is not an event", () => {
  assert.equal(ex("we are here every Saturday").length, 0);
});
test("year inference: next occurrence, never past", () => {
  assert.equal(ex("Jan 10 11am")[0].start.slice(0, 4), "2027");
  assert.equal(ex("Dec 6 11am")[0].start.slice(0, 4), "2026");
  assert.equal(ex("Nov 22 11am")[0].start.slice(0, 4), "2026"); // today stays this year
});
test("explicit year may be past", () => {
  assert.equal(ex("Nov 29, 2025 11am")[0].start.slice(0, 10), "2025-11-29");
});
test("times", () => {
  assert.deepEqual(findTime("11am-3pm").start, { h: 11, mi: 0 });
  assert.deepEqual(findTime("11-3pm").start, { h: 11, mi: 0 });
  assert.deepEqual(findTime("11-3pm").end, { h: 15, mi: 0 });
  assert.deepEqual(findTime("from 10").start, { h: 10, mi: 0 });
  assert.equal(findTime("noon").start.h, 12);
  assert.equal(findTime("until sold out 10am").untilSoldOut, true);
  assert.equal(findTime("no time here"), null);
  // a compact time ("630am", "1030pm") is read as 6:30am, 10:30pm; before, "630am-Midnight" kept only "12am" and started the event at midnight
  assert.deepEqual(findTime("Only on Thirsty Tuesday 11/24 from 630am-Midnight!").start, { h: 6, mi: 30 });
  assert.deepEqual(findTime("Only on Thirsty Tuesday 11/24 from 630am-Midnight!").end, { h: 0, mi: 0 });
  assert.deepEqual(findTime("doors 1030pm").start, { h: 22, mi: 30 });
  assert.equal(findTime("Nov 24 2026 pm"), null);
});
test("address with suite, city, state, zip", () => {
  const a = parseAddress("Matcha & Creme, 10455 N Central Expy Ste 106, Dallas, TX 75230, USA");
  assert.equal(a.address, "10455 N Central Expy Ste 106");
  assert.equal(a.city, "Dallas");
  assert.equal(a.state, "TX");
  assert.equal(a.zip, "75230");
  assert.equal(parseAddress("no address here"), null);
});
test("place split", () => {
  assert.deepEqual(splitPlace("@citycovestudios, Fredericksburg, VA"), { venue: "@citycovestudios", city: "Fredericksburg", state: "VA" });
});
test("city and timezone come from the address, not the brand home", () => {
  const [e] = ex("Dec 6 11am-2pm 500 Elm St, Dallas, TX 75201");
  assert.equal(e.city, "Dallas");
  assert.equal(e.tz, "America/Chicago");
  assert.equal(e.start, "2026-12-06T11:00:00-06:00");
});
test("no address falls back to home city and unsure", () => {
  const [e] = ex("Dec 6 11am");
  assert.equal(e.city, "Los Angeles");
  assert.equal(e.confidence, "unsure");
});
test("structured date and time with a named venue is likely", () => {
  const [e] = extract({ source_url: "u", text: "Cookie night", hints: { start: "2026-12-14T17:00:00-05:00", venue: "@citycove, Fredericksburg, VA" } }, { source, now });
  assert.equal(e.confidence, "likely");
  assert.equal(e.state, "VA");
  assert.equal(e.tz, "America/New_York");
});
test("website stale guard drops far-ahead year-less dates", () => {
  assert.equal(ex("Feb 1 10am", { maxAheadDays: 60 }).length, 0);
  assert.equal(ex("Dec 12 10am", { maxAheadDays: 60 }).length, 1);
});

test("tz lookup", () => {
  assert.equal(tzFor({ state: "HI" }), "Pacific/Honolulu");
  assert.equal(tzFor({ city: "El Paso", state: "TX" }), "America/Denver");
  assert.equal(tzFor({ city: "Dallas", state: "TX" }), "America/Chicago");
  assert.equal(tzFor({ state: "ZZ" }), null);
  assert.equal(zonedIso("America/New_York", 2026, 7, 4, 12, 0), "2026-07-04T12:00:00-04:00");
  assert.equal(zonedIso("America/New_York", 2026, 12, 4, 12, 0), "2026-12-04T12:00:00-05:00");
  assert.equal(isoLocal("2026-11-22T19:00:00Z", "America/Chicago"), "2026-11-22T13:00:00-06:00");
});

// ---- menu, price, description -------------------------------------------------------------
import { menuFromText, priceFromText, descriptionFromText, postsFrom, richFields } from "../ingest/lib/extract.js";
import { parsePaste } from "../ingest/adapters/manual.js";
import { offerPrice, eventToRaw } from "../ingest/adapters/mato.js";
import { readHeader } from "../ingest/lib/images.js";
import { migrateEvent, clean } from "../ingest/lib/write.js";

test("menu: no menu words returns []", () => {
  assert.deepEqual(menuFromText("Pop-up this Saturday 11am-3pm at Sunny Books, 123 Main St. See you there!"), []);
  assert.deepEqual(menuFromText(""), []);
  assert.deepEqual(menuFromText(null), []);
});
test("menu: a Menu: list, in source order", () => {
  assert.deepEqual(menuFromText("Menu: strawberry matcha, ube latte & hojicha. Come by!"), ["strawberry matcha", "ube latte", "hojicha"]);
});
test("menu: mango matcha latte and mochi are found", () => {
  const m = menuFromText("We are pouring mango matcha latte and serving soft serve with mochi.");
  assert.deepEqual(m, ["mango matcha latte", "soft serve", "mochi"]);
});
test("menu: x and + combos become 'flavor matcha'", () => {
  assert.deepEqual(menuFromText("strawberry x matcha is back"), ["strawberry matcha"]);
  assert.deepEqual(menuFromText("ube + matcha all weekend"), ["ube matcha"]);
  assert.deepEqual(menuFromText("matcha x yuzu"), ["yuzu matcha"]);
});
test("menu: plural and spelling variants map to one name", () => {
  assert.deepEqual(menuFromText("Strawberries, houjicha and Einspänner"), ["strawberry", "hojicha", "einspanner"]);
  assert.deepEqual(menuFromText("cookies + softserve"), ["cookie", "soft serve"]);
});
test("menu: emoji-led list lines count when they name an item; address lines do not", () => {
  const t = "Saturday!\n🍓 strawberry cloud matcha\n🥥 coconut latte\n📍 123 Main St, Los Angeles";
  assert.deepEqual(menuFromText(t), ["strawberry cloud matcha", "coconut latte"]);
});
test("menu: bullet list after a header on its own line", () => {
  assert.deepEqual(menuFromText("On the menu:\n- hojicha latte\n- black sesame soft serve\n- yuzu tonic\n\nDM us!"), ["hojicha latte", "black sesame soft serve", "yuzu tonic"]);
});
test("menu: dedupes and keeps the longer item", () => {
  assert.deepEqual(menuFromText("ube latte, ube latte, latte"), ["ube latte"]);
});
test("menu: lowercase, never title case, capped at 8", () => {
  const m = menuFromText("Menu: Strawberry, Mango, Ube, Coconut, Yuzu, Lavender, Peach, Banana, Pistachio, Honey");
  assert.equal(m.length, 8);
  assert.ok(m.every((x) => x === x.toLowerCase() && x.length <= 40));
  assert.equal(m[0], "strawberry");
});
test("menu: words that need a partner are ignored alone", () => {
  assert.deepEqual(menuFromText("Oat milk, orange and a rose garden"), []);
  assert.deepEqual(menuFromText("oat latte"), ["oat latte"]);
});
test("menu: hashtag-only caption is empty", () => {
  assert.deepEqual(menuFromText("#matcha #popup #nyc"), []);
});
test("menu: prices inside a list are stripped from the item", () => {
  assert.deepEqual(menuFromText("Menu: matcha latte ($7), hojicha ($6)"), ["matcha latte", "hojicha"]);
});
test("price: single, range, from, all drinks", () => {
  assert.equal(priceFromText("drinks are $7"), "$7");
  assert.equal(priceFromText("$6-8 a cup"), "$6–8");
  assert.equal(priceFromText("$6–$9"), "$6–9");
  assert.equal(priceFromText("from $5"), "from $5");
  assert.equal(priceFromText("All drinks $8"), "$8");
  assert.equal(priceFromText("$6.50 each"), "$6.50");
});
test("price: free only when stated, not 'gluten free' or '$5 off'", () => {
  assert.equal(priceFromText("Free entry, all welcome"), "free");
  assert.equal(priceFromText("it's free!"), "free");
  assert.equal(priceFromText("gluten free and dairy free options"), null);
  assert.equal(priceFromText("$5 off your first cup"), null);
  assert.equal(priceFromText("win a $100 gift card"), null);
  assert.equal(priceFromText("no price here"), null);
});
test("description: strips urls, hashtags, mentions and emoji", () => {
  assert.equal(descriptionFromText("🍵✨ Our spring pop-up is back this Saturday!! @sunnybooks https://x.co/a #matcha #popup"), "Our spring pop-up is back this Saturday!!");
});
test("description: first line only", () => {
  assert.equal(descriptionFromText("Matcha and mochi at the market\nsecond line"), "Matcha and mochi at the market");
});
test("description: hashtag-only or too short caption is null", () => {
  assert.equal(descriptionFromText("#matcha #popup #nyc 🍵🍵🍵"), null);
  assert.equal(descriptionFromText("🍵"), null);
  assert.equal(descriptionFromText(""), null);
});
test("description: capped at 200 chars", () => {
  const d = descriptionFromText("A".repeat(10) + " " + "word ".repeat(80));
  assert.ok(d.length <= 200);
  const s = descriptionFromText("First sentence is short. " + "Second sentence is much longer than the cap allows so it should be dropped entirely. ".repeat(4));
  assert.ok(s.startsWith("First sentence is short.") && s.length <= 200 && s.endsWith("."));
});
test("posts: instagram and tiktok post urls are sorted, others go to other", () => {
  assert.deepEqual(postsFrom(["https://www.instagram.com/p/AbC_123/?igsh=x"], "https://www.instagram.com/p/AbC_123/?igsh=x"), { instagram: "https://www.instagram.com/p/AbC_123/", tiktok: null, other: null });
  assert.equal(postsFrom(["https://www.instagram.com/reel/Zz9/"]).instagram, "https://www.instagram.com/reel/Zz9/");
  assert.equal(postsFrom(["https://www.tiktok.com/@brand/video/7312345678901234567"]).tiktok, "https://www.tiktok.com/@brand/video/7312345678901234567");
  assert.deepEqual(postsFrom([], "https://ma.to/event/x"), { instagram: null, tiktok: null, other: "https://ma.to/event/x" });
  assert.equal(postsFrom(["https://www.instagram.com/brand/"], "https://www.instagram.com/brand/").instagram, null);
});
test("richFields: image credit, links from the source, description only from captions", () => {
  const src = { website: "https://b.com", instagram: "brandmatcha", tiktok: null };
  const r = richFields({ source_url: "https://ma.to/event/x", text: "Event. Menu: ube latte. $7", description: "Come sip ube latte.", image_url: "https://img.example/a.webp" }, src);
  assert.deepEqual(r.image, { url: "https://img.example/a.webp", local: null, credit: "@brandmatcha", width: null, height: null });
  assert.deepEqual(r.menu, ["ube latte"]);
  assert.equal(r.price, "$7");
  assert.equal(r.description, "Come sip ube latte.");
  assert.deepEqual(r.links, { website: "https://b.com", instagram: "https://www.instagram.com/brandmatcha/", tiktok: null });
  assert.equal(r.posts.other, "https://ma.to/event/x");
  const bare = richFields({ source_url: "https://b.com/events", text: "Sat Nov 28 11am" }, src);
  assert.equal(bare.image, null);
  assert.equal(bare.description, null);
  assert.deepEqual(bare.menu, []);
  assert.equal(bare.price, null);
});
test("richFields: a pasted Instagram caption fills post, description and menu", () => {
  const raw = parsePaste("https://www.instagram.com/p/XyZ12/\nimage: https://cdn.example/p.jpg\nPop-up Sat 11/28! Pouring strawberry matcha and hojicha, $7. #matcha");
  assert.equal(raw.image_url, "https://cdn.example/p.jpg");
  assert.ok(!raw.text.includes("image:"));
  const r = richFields(raw, { instagram: "b" });
  assert.equal(r.posts.instagram, "https://www.instagram.com/p/XyZ12/");
  assert.deepEqual(r.menu, ["strawberry matcha", "hojicha"]);
  assert.equal(r.price, "$7");
  assert.equal(r.description, "Pop-up Sat 11/28! Pouring strawberry matcha and hojicha, $7.");
});
test("mato: JSON-LD image, offers and description reach the RawItem", () => {
  assert.equal(offerPrice({ "@type": "Offer", price: "12", priceCurrency: "USD" }), "$12");
  assert.equal(offerPrice([{ price: 0 }]), "free");
  assert.equal(offerPrice({ lowPrice: 8, highPrice: 12, priceCurrency: "USD" }), "$8-12");
  assert.equal(offerPrice({ price: 9, priceCurrency: "EUR" }), null);
  assert.equal(offerPrice(undefined), null);
  const raw = eventToRaw({ "@type": "Event", name: "X", description: "D here.", startDate: "2026-12-06T11:00:00.000-08:00", image: "https://i.example/a.webp", offers: { price: 5, priceCurrency: "USD" } }, "https://ma.to/event/x");
  assert.equal(raw.image_url, "https://i.example/a.webp");
  assert.equal(raw.price_hint, "$5");
  assert.equal(raw.description, "D here.");
  assert.equal(eventToRaw({ "@type": "Event", name: "X", startDate: "2026-12-06T11:00:00-08:00" }, "u", "https://v.example/av.webp").image_url, "https://v.example/av.webp");
});
test("images: width and height come from the header bytes", () => {
  const png = Buffer.alloc(32); Buffer.from([0x89, 0x50, 0x4e, 0x47]).copy(png); png.writeUInt32BE(640, 16); png.writeUInt32BE(400, 20);
  assert.deepEqual(readHeader(png), { ext: "png", width: 640, height: 400 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0x90, 0x02, 0x80, 0x03, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(readHeader(jpg), { ext: "jpg", width: 640, height: 400 });
  const webp = Buffer.alloc(32); webp.write("RIFF", 0); webp.write("WEBP", 8); webp.write("VP8X", 12); webp.writeUIntLE(1199, 24, 3); webp.writeUIntLE(629, 27, 3);
  assert.deepEqual(readHeader(webp), { ext: "webp", width: 1200, height: 630 });
  assert.equal(readHeader(Buffer.from("GIF89a..........................")), null);
});
test("migration: old events get the new keys; instagram source_url becomes a post", () => {
  const old = { id: "a", source_url: "https://www.instagram.com/p/Q1/", source_id: "b" };
  const m = migrateEvent(old, { website: "https://b.com", instagram: "bm", tiktok: "bt" });
  assert.equal(m.image, null);
  assert.deepEqual(m.menu, []);
  assert.equal(m.price, null);
  assert.equal(m.description, null);
  assert.equal(m.posts.instagram, "https://www.instagram.com/p/Q1/");
  assert.deepEqual(m.links, { website: "https://b.com", instagram: "https://www.instagram.com/bm/", tiktok: "https://www.tiktok.com/@bt" });
  assert.deepEqual(clean({}).posts, { instagram: null, tiktok: null, other: null });
});
test("menu: 'The menu features ...' and 'Drinks by X include ...' lists keep each item whole", () => {
  assert.deepEqual(menuFromText("The menu features four drinks: Oatly Maple Miso, Strawberry Cloud Matcha, and House Matcha. Come by!"), ["oatly maple miso", "strawberry cloud matcha", "house matcha"]);
  assert.deepEqual(menuFromText("Drinks by Matte Bar include apple crisp matcha, banana bread matcha. Pastries sell out."), ["apple crisp matcha", "banana bread matcha", "pastry"]);
});
test("menu: a brand name like 'Coffee House' is not a menu item", () => {
  assert.deepEqual(menuFromText("After School Coffee House at the market"), []);
});
test("price: a donation per cup is not the price", () => {
  assert.equal(priceFromText("$2 from every beverage sold is donated"), null);
});

// Date ranges (triangle follow-ups, 2026-12-05): every printed form of a span is one span. Three days or more with no word that the
// hours hold each day is one row per day, each marked as a range (the publish gate holds it); "daily" makes each day a pop-up day.
const days = (r) => r.map((x) => x.start.slice(0, 10));
const D19_21 = ["2026-12-19", "2026-12-20", "2026-12-21"];
for (const t of ["Dec 19 - Dec 21", "Dec 19-21", "December 19 to 21", "Fri Dec 19 through Sun Dec 21", "Dec 19th \u2013 Dec 21st, 2026", "December 19 through December 21"]) {
  test(`range "${t}" is one span of three days, held as a range`, () => {
    const r = ex(`Holiday market ${t} at @sunnybooks 123 Main St, Los Angeles, CA`);
    assert.deepEqual(days(r), D19_21);
    assert.ok(r.every((x) => x.range === true));
  });
}
test("range with daily hours: one pop-up per day, each with the hours, not held", () => {
  for (const t of ["Dec 19 - Dec 21, 10am-4pm daily", "Fri Dec 19 through Sun Dec 21, open each day 10am-4pm", "Dec 19-21 10am-4pm all three days"]) {
    const r = ex(`${t} at @sunnybooks 123 Main St, Los Angeles, CA`);
    assert.deepEqual(days(r), D19_21, t);
    assert.ok(r.every((x) => x.range === false), t);
    assert.equal(r[2].start, "2026-12-21T10:00:00-08:00", t);
    assert.equal(r[2].end, "2026-12-21T16:00:00-08:00", t);
  }
});
test("range across a month and a year end", () => {
  assert.deepEqual(days(ex("Nov 30 - Dec 2 at @sunnybooks")), ["2026-11-30", "2026-12-01", "2026-12-02"]);
  assert.deepEqual(days(ex("Dec 30 - Jan 1 at @sunnybooks")), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});
test("two-day range with both months printed names each day and publishes", () => {
  const r = ex("Sat Dec 19 - Sun Dec 20, 11am-3pm at @sunnybooks");
  assert.deepEqual(days(r), ["2026-12-19", "2026-12-20"]);
  assert.ok(r.every((x) => x.range === false));
  assert.equal(r[1].start, "2026-12-20T11:00:00-08:00");
});
test("a span over a week stays held even with daily, never two loose days", () => {
  const r = ex("Winter market Dec 1 - Dec 20, daily 10am-4pm at @sunnybooks");
  assert.deepEqual(days(r), ["2026-12-01", "2026-12-20"]);
  assert.ok(r.every((x) => x.range === true));
});
test("two dates with their own times are not a range", () => {
  const r = ex("Sat Dec 19 11am-3pm and Sun Dec 21 noon-4pm at @sunnybooks");
  assert.deepEqual(days(r), ["2026-12-19", "2026-12-21"]);
  assert.ok(r.every((x) => x.range === false));
});

test("an 'at <venue>' name stops at a sentence end, abbreviations and initials go on (quality audit, 2026-12-10)", () => {
  assert.equal(ex("Pop-up Sat Nov 28 at Admari. Consider stopping by")[0].venue, "Admari");
  assert.equal(ex("Sat Nov 28 at Tea Loft. We will have matcha")[0].venue, "Tea Loft");
  assert.equal(ex("Sat Nov 28 at Seasons. Every drink is matcha")[0].venue, "Seasons");
  assert.equal(ex("Sat Nov 28 at St. James Market from 10am")[0].venue, "St. James Market");
  assert.equal(ex("Sat Nov 28 at Dr. Tea. See you there")[0].venue, "Dr. Tea");
});

// Times (quality audit, 2026-12-10).
test("two dates joined by '&' share the time printed after the second", () => {
  const out = ex("📅 Saturday, December 12 & Sunday, December 13 ⏰ 12–4 PM 📍 NoriNori 9938 Bellaire Blvd Ste G, Houston, TX 77036");
  assert.deepEqual(out.map((e) => [e.start.slice(0, 16), e.all_day]), [["2026-12-12T12:00", false], ["2026-12-13T12:00", false]]);
});
test("a day the text gives a time for is not also an all-day row", () => {
  const out = ex("This Thursday will be our last pop-up at the Fralin Museum until February! See you this Thursday, 10 AM–2 PM!", { published_at: "2026-11-22T15:00:00Z" });
  assert.equal(out.length, 1);
  assert.equal(out[0].all_day, false);
  assert.match(out[0].start, /T10:00/);
});
test("an end at or before the start ('4PM-12AM') is on the next day", () => {
  const [e] = ex("Late night matcha Thu Dec 31, 4PM-12AM at Boba Hall");
  assert.match(e.start, /^2026-12-31T16:00/);
  assert.match(e.end, /^2027-01-01T00:00/);
});

// Review triage, 2026-12-24: Meta strips the "@" from captions, so the venue handle stands bare after "at".
test("a bare handle after 'at' is the venue; a common word, a web address, a time or the account itself is not", () => {
  const v = (t) => ex(t)[0]?.venue;
  assert.equal(v("our end of year pop-up, dec 29th, 11am - 5pm at commonragshouse. let's go"), "@commonragshouse");
  assert.equal(v("see you 12/13 at shopkeiko_ 10-2pm"), "@shopkeiko_");
  assert.equal(v("Dec 19 we'll see you at 817vintagehype !!"), "@817vintagehype");
  assert.equal(v("find us Dec 26 at truesoulboutiquewv!"), "@truesoulboutiquewv");
  assert.equal(v("Dec 19 pop-up at vintagevintagevintage.dc"), "@vintagevintagevintage.dc");
  for (const t of ["Dec 19 pop-up, order at ensohtx.com", "Dec 19 pop-up at farmersmarket", "Dec 19 pop-up at coffeehouse", "Dec 19 pop-up at 10am", "Dec 19 pop-up at participating locations"]) {
    assert.ok(!ex(t, {}).some((e) => e.venue.startsWith("@")), t);
  }
  const own = extract({ source_url: "https://e.com/p", text: "Dec 19 matcha pop-up at shop_x" }, { source: { ...source, instagram: "shop_x" }, now });
  assert.equal(own[0].venue, "");
  assert.equal(v("Dec 19 pop-up at Jade Room with shop_x"), "Jade Room", "a written name wins");
});
test("a range with 'everyday' after its hours names each day; 'everyday' as an adjective does not", () => {
  const r = ex("our end of year pop-up, dec 29th - jan 3rd, 11am - 5pm everyday at commonragshouse.");
  assert.deepEqual(days(r), ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.ok(r.every((x) => x.range === false && x.venue === "@commonragshouse"));
  assert.ok(ex("Dec 19-21 pop-up, your everyday matcha favorites, at @sunnybooks").every((x) => x.range === true));
});

test("a zero-padded numeric date is a date, and so is one with a weekday or a time after it; fractions stay out (Kettl's class page, 2026-12-24)", () => {
  const ref = { y: 2026, mo: 12, d: 24 };
  const days = (t) => findDates(t, ref).filter((g) => g.kind === "num").flatMap((g) => g.dates.map((d) => `${d.y}-${d.mo}-${d.d}`));
  const place = " ... The class will be held at Kettl Los Feliz 4677 Hollywood Blvd, Los Angeles, CA 90027";
  assert.deepEqual(days("01/02 Sat 10:00am" + place), ["2027-1-2"]);
  assert.deepEqual(days("01/08 Fri 10:00am" + place), ["2027-1-8"]);
  assert.deepEqual(days("01/08"), ["2027-1-8"]);
  assert.deepEqual(days("1/2 Sat 10:00am"), ["2027-1-2"]);
  assert.deepEqual(days("1/8 (Fri)"), ["2027-1-8"]);
  assert.deepEqual(days("1/2 11:30"), ["2027-1-2"]);
  for (const t of ["1/2 cup oat milk", "01/02 cup oat milk", "add 1/4 tsp matcha", "3/4 full", "1/2 sun-dried tomato", "1/2 and 1/2", "perfect matcha 4/5"]) assert.deepEqual(days(t), [], t);
});

test("ISO dates and timestamps are read as printed (Hami Cafe's calendar JSON, 2026-12-24)", () => {
  const ref = { y: 2026, mo: 12, d: 24 };
  const days = (t, o) => findDates(t, ref, o).flatMap((g) => g.dates.map((d) => `${d.y}-${d.mo}-${d.d}`));
  const gulch = '"summary":"The Gulch","location":"601 9th Ave S, Nashville, TN 37203","start":{"dateTime":"2026-12-28T07:00:00-06:00"';
  assert.deepEqual(days(gulch), ["2026-12-28"]);
  assert.deepEqual(days("2027-01-16"), ["2027-1-16"]);
  assert.deepEqual(days("2027-01-16 10:00"), ["2027-1-16"]);
  // start and end of one entry are one event with both times, on the page's own clock
  const s = { brand: "Hami Cafe", home_city: "Nashville", home_state: "TN" };
  const evs = extract({ source_url: "https://thehamicafe.com/.netlify/functions/calendar-events", text: gulch + ',"timeZone":"America/Chicago"},"end":{"dateTime":"2026-12-28T16:00:00-06:00","timeZone":"America/Chicago"}}' }, { source: s, now: "2026-12-24T12:00:00Z" });
  assert.equal(evs.length, 1);
  assert.equal(evs[0].start, "2026-12-28T07:00:00-06:00");
  assert.equal(evs[0].end, "2026-12-28T16:00:00-06:00");
  assert.match(evs[0].address, /^601 9th Ave/);
  assert.equal(evs[0].date_quote.slice(0, 25), "2026-12-28T07:00:00-06:00");
  // a UTC stamp prints another zone's day: read only against a named zone
  assert.deepEqual(days("2026-12-27T02:00:00Z"), []);
  assert.deepEqual(days("2026-12-27T02:00:00Z", { tz: "America/Chicago" }), ["2026-12-26"]);
  for (const t of ["2026-13-40", "2026-02-30", "https://x.com/2026-12-28/a", "IMG-2026-12-28.jpg", "2026-12-28.jpg", "Published 2026-12-28", '"updated_at":"2026-12-28T07:00:00-06:00"', "SKU 12026-12-281"]) assert.deepEqual(days(t), [], t);
});

test("a day the text prints as closed or excepted is never a pop-up day (review queue, 2026-12-24)", () => {
  const ref = { y: 2026, mo: 12, d: 9 };
  const days = (t) => [...new Set(findDates(t, ref).flatMap((g) => g.dates.map((d) => `${d.mo}/${d.d}`)))].join(" ");
  // Newbery Street Coffee Roasters
  assert.equal(days("Holiday Hours Notice 🎄 Dec 24 | OPEN *no salt bread Dec 25 | CLOSED Dec 26 | OPEN *no salt bread Dec 27 | OPEN *no salt bread Dec 31 | CLOSED Jan 1 | CLOSED ☕️ A little holiday note: On December 24, 26 & 27, we’ll be open for drinks only."), "12/24 12/26 12/27");
  // The Orange Tabby
  assert.equal(days("Wishing you all a Merry Christmas!🎄🎁 We will be closed on Christmas Eve & Christmas Day (Dec 24-25th)."), "");
  // books, gifts, gatherings (picture text)
  assert.equal(days("12/21 CLOSED EXTRA DAY TO Zi TUESDAY 12/22 SHOP BEFORE XMAS! WEDNESDAY 12/23 NAM-7PM THE MATCHA 73 THURSDAY 12/24 10AM-2PM METHOD POP UP! FRIDAY 12/25 CLOSED 74 SATURDAY 12/26 10AM-7PM KNEE BAR COFFEE POP UP!"), "12/22 12/23 12/24 12/26");
  // More Than Matcha
  assert.equal(days("We’ll be open all day, every day until December 27th (except for 12/25). Located at the Westfield Century City Mall’s holiday market"), "12/27");
  // Matcha House
  assert.equal(days("to make the incredibly difficult decision to close the cafe, starting december 25th, on christmas day."), "");
  for (const [t, want] of [
    ["open every day 10 to 6 except 12/25", ""], ["we are closing for good on Jan 5", ""], ["closed Christmas Day, open again after", ""],
    ["Closed Dec 25 & Jan 1", ""], ["Dec 25 & Jan 1: closed", ""], ["we'll be closed Christmas Eve (12/24) and Christmas Day (12/25)", ""],
    ["our pop-up location will be closed this weekend (12/11–12/13)", ""], ["No market on Saturday, December 26th!", ""],
    ["Open 12/17 - 12/24 Closed 12/25 Open 12/26 - 12/29 Closed 12/31 - 1/1", "12/17 12/24 12/26 12/29"],
    ["Dec. 25 · Christmas Day · Closed Dec. 31 · New Year’s Eve · 10 AM–5 PM", "12/31"],
    ["Pop-up Dec 24 Closed Dec 25", "12/24"], ["Pop-up Dec 21-26, closed Dec 25", "12/21 12/22 12/23 12/24 12/26"],
    // not a closed day
    ["Runs until January 10 (closed Christmas Day)", "1/10"], ["Closing party Dec 20, 6pm at Hall", "12/20"], ["Dec 24 closing at 3pm", "12/24"],
    ["We are closed Mondays. Pop-up Dec 20, 10am", "12/20"], ["The cafe is closed but catch us at the market Dec 20", "12/20"], ["Close to the park, Dec 20 11am-2pm", "12/20"],
    ["Closed for the holidays, back Jan 5", "1/5"], ["Sat Dec 19, 11am-3pm at Maeve", "12/19"],
  ]) assert.equal(days(t), want, t);
  // through the extractor: the closed day is no event, its neighbours keep their own hours
  const evs = ex("THURSDAY 12/24 10AM-2PM METHOD POP UP! FRIDAY 12/25 CLOSED SATURDAY 12/26 10AM-7PM KNEE BAR COFFEE POP UP!", { published_at: "2026-12-20T12:00:00Z" });
  assert.deepEqual(evs.map((e) => [e.start.slice(5, 16), e.end.slice(5, 16)]), [["12-24T10:00", "12-24T14:00"], ["12-26T10:00", "12-26T19:00"]]);
});

test("a colon after the day is not a clock time: \"DECEMBER 19: 10AM-5PM\" is a date (captions on file, 2026-12-24)", () => {
  const evs = ex("📍 WHERE: NC State Fairgrounds 📅 SATURDAY, DECEMBER 19: 10AM-5PM 📅 SUNDAY, DECEMBER 20: 10AM-3PM", { published_at: "2026-12-10T12:00:00Z" });
  assert.deepEqual(evs.map((e) => [e.start.slice(5, 16), e.end.slice(5, 16)]), [["12-19T10:00", "12-19T17:00"], ["12-20T10:00", "12-20T15:00"]]);
  assert.equal(findDates("we open in Dec 10:30am sharp", { y: 2026, mo: 12, d: 9 }).length, 0);
});
