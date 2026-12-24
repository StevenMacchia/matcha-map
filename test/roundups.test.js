import test from "node:test";
import assert from "node:assert/strict";
import { entries, brandFromEntry, brandFromLine, bodyItems, bodyLines, dayLine, eventPage, matchLinks, pagedUrl, dropRepeats, archiveLinks, loadRoundups, discover } from "../ingest/lib/sites/roundups.js";
import { usable } from "../ingest/lib/sites/textfind.js";
import { parseFeed } from "../ingest/lib/feed-xml.js";

const ISSUE = "<p>Welcome to the weekly roundup. PIZZA, BREAD &amp; COOKIES | SODO — Good Luck Bread hosts a bake sale every weekend with focaccia. Saturdays, 12-4pm at 3810 Airport Way South #110 . " +
  "MATCHA &amp; HOJICHA | FREMONT — Nicho’s Matcha Cafe is popping up in Fremont with a collab menu at Snow Peak serving honey whip yuzu matcha. This week try the persimmon matcha. Sat 12/05, 11am-3pm at Snow Peak . " +
  "ICE CREAM | ROOSEVELT — Don Pepé Ice Cream Co. is popping up for a party. Sat 12/05, 4pm at Human People Beer . " + "x".repeat(600) + "</p>";

test("roundups: a long one-paragraph issue is split into its CATEGORY | PLACE — entries", () => {
  const parts = entries([ISSUE.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&")]);
  assert.ok(parts.length >= 3);
  assert.ok(parts.some((p) => p.startsWith("MATCHA & HOJICHA | FREMONT")));
});

test("roundups: the brand is read from the entry head, never from a generic or date start", () => {
  assert.equal(brandFromEntry("MATCHA & HOJICHA | FREMONT — Nicho’s Matcha Cafe is popping up in Fremont with a collab menu"), "Nicho’s Matcha Cafe");
  assert.equal(brandFromLine("Saikō Matcha House at The Village District, Sat 11/28"), "Saikō Matcha House");
  assert.equal(brandFromLine("This week in matcha: nothing"), null);
  assert.equal(brandFromLine("Saturday 11/28 matcha pop-up"), null);
});

test("roundups: bodyItems keeps only matcha entries that name a brand, with the outlet's city", () => {
  const items = bodyItems(ISSUE, { link: "https://x.example/p/1", published: "2026-12-03T12:00:00Z", title: "This Week" }, { name: "Let It Simmer", url: "https://x.example/feed", city: "Seattle", state: "WA" });
  assert.equal(items.length, 1);
  assert.equal(items[0].organizer.name, "Nicho’s Matcha Cafe");
  assert.equal(items[0].feed.city, "Seattle");
  assert.equal(items[0].published_at, "2026-12-03T12:00:00Z");
});

test("roundups: archive links come from /p/ paths, and the source list is a file of feeds", () => {
  const links = archiveLinks('<a href="/p/issue-one">1</a><a href="https://x.example/p/issue-two">2</a><a href="/about">a</a><a href="/p/issue-one">dup</a>', "https://x.example/archive");
  assert.deepEqual(links, ["https://x.example/p/issue-one", "https://x.example/p/issue-two"]);
  assert.ok(loadRoundups().length >= 10);
});

test("roundups: closures, the issue subtitle and weekly residencies are not events", () => {
  const src = { name: "x", url: "https://x.example/feed", city: "Seattle", state: "WA" };
  const run = (body, title = "This Week") => bodyItems(body, { link: "https://x.example/p/1", published: "2026-11-19T12:00:00Z", title }, src);
  assert.equal(run("<p>COFFEE & MATCHA | CHINATOWN-ID \u2014 Muni Cafe serves lattes. Note they will be closed 11/25-11/29.</p>").length, 0);
  assert.equal(run("<p>This Week in Seattle Pop-Ups: November 19-26. Melon matcha, butternut kale biscuits, and plates.</p>", "This Week in Seattle Pop-Ups: November 19-26").length, 0);
  assert.equal(run("<p>COFFEE | WEST SEATTLE \u2014 Numa Coffee Bar serves matcha inside Driftwood every week, Tue-Sat 8am-1pm.</p>").length, 0);
  assert.equal(run("<p>MATCHA | FREMONT \u2014 Nicho\u2019s Matcha Cafe is popping up at Snow Peak. Plus they serve every Tuesday. Sat 12/05, 11am-3pm at Snow Peak .</p>").length, 1);
});

// Real lines from letters read 2026-12-24 (docs/DISCOVERY-YIELD.md), one per shape. Before that day only "CATEGORY | PLACE" issues were read.
const one = (html, city, state, published) => {
  const now = new Date(published), items = bodyItems(html, { link: "https://x.example/p/1", published, title: "The weekend list" }, { name: "x", url: "https://x.example/feed", city, state }, now);
  return items.map((raw) => ({ brand: raw.organizer.name, text: raw.text, ev: usable(raw, { id: "roundups:x", brand: raw.organizer.name, home_city: city, home_state: state }, now) }));
};

test("roundups: a day heading, a bold title and the pop-up named inside the sentence (Olio Vintage, Minneapolis)", () => {
  const r = one("<p>SATURDAY, 12/26:</p><p><strong>Matcha Saturday at Olio Vintage</strong>: Your plans for the day after Christmas: matcha, baked treats and a little vintage shopping, courtesy of Olio Vintage. The shop hosts a pop-up from Waku Waku Tea Bar and The Butter Oven, offering handcrafted, seasonal matcha creations. Saturday, 11am\u20133pm @ Olio Vintage, 25 4th St NE, Minneapolis, @olio.mpls</p>", "Minneapolis", "MN", "2026-12-16T12:00:00Z");
  assert.equal(r.length, 1);
  assert.equal(r[0].brand, "Waku Waku Tea Bar");
  assert.deepEqual([r[0].ev.start, r[0].ev.venue, r[0].ev.address], ["2026-12-26T11:00:00-06:00", "Olio Vintage", "25 4th St NE"]);
});

test("roundups: one short line per event under a day heading, letter times (Koya Matcha, Arlington)", () => {
  const r = one("<h3>Saturday, November 28</h3><ul><li>Koya Matcha Popup @ AVA Ballston | 10a\u20131p | RSVP</li><li>Everybody Loves Tall People: A Day Party @ Air Restaurant | 5\u201310p | Price Varies</li></ul>", "Washington", "DC", "2026-11-24T12:00:00Z");
  assert.equal(r.length, 1);
  assert.equal(r[0].brand, "Koya Matcha");
  assert.deepEqual([r[0].ev.start, r[0].ev.end, r[0].ev.venue], ["2026-11-28T10:00:00-05:00", "2026-11-28T13:00:00-05:00", "AVA Ballston"]);
  assert.ok(!/Tall People/.test(r[0].text));
});

test("roundups: the matcha maker is the brand, not the shop, the neighbourhood or the next sentence", () => {
  const rudy = one("<p>Rudy\u2019s Flower Truck is hosting their final warehouse pop-up of the season at 2638 Lynch Street this Sunday, November 22, from 10 a.m. to 2 p.m. Shop gorgeous blooms, grab Japanese inspired pastries from Hokori Bakery and matcha drinks from Maza Matcha. Get the details at Rudy\u2019s Flower Truck on Instagram.</p>", "St. Louis", "MO", "2026-11-20T12:00:00Z");
  assert.deepEqual([rudy[0].brand, rudy[0].ev.address, rudy[0].ev.start], ["Maza Matcha", "2638 Lynch Street", "2026-11-22T10:00:00-06:00"]);
  const camber = one("<h3>Saturday 12/19</h3><p>Glassell Park \u{1F9D8} Morihaus is popping up with their seasonal yogurt, plus holiday gifts, matcha, flowers, and a mini scavenger hunt this weekend!</p>", "Los Angeles", "CA", "2026-12-15T12:00:00Z");
  assert.deepEqual([camber[0].brand, camber[0].ev.start.slice(0, 10)], ["Morihaus", "2026-12-19"]);
  const off = one("<h3>Sunday December 6</h3><h4>Matcha &amp; Muay Thai</h4><p>Zombie Muay Thai | 4:30-6pm at 123 E 12th St, East Village</p><p>A session that pairs matcha with Muay Thai training. Zombie Muay Thai runs the workout half and then you\u2019ll end by sipping matcha from Off Grid.</p>", "New York", "NY", "2026-11-30T12:00:00Z");
  assert.ok(off.every((x) => x.brand === "Off Grid"));
});

test("roundups: a menu, a photo credit, a closing range and a weekday inside a story are not events", () => {
  const none = (html, d = "2026-12-10T12:00:00Z") => one(html, "Chicago", "IL", d).filter((x) => x.ev);
  assert.equal(none("<p>Photo courtesy of Nichi Matcha</p>").length, 0);
  assert.equal(none("<p>Natalia Perez, 25, was among those waiting to get in to Nichi Matcha, a Friday-only pop-up inside Mikami, 1400 S. Michigan Ave.</p>", "2026-11-11T12:00:00Z").length, 0);
  assert.equal(none("<p>Alma Oscura Cafe\u2019s winter coffee and hot chocolate menu. Matte Matcha Bar\u2019s specialty drinks for adults and kids.</p>").length, 0);
});

test("roundups: html lines keep headings and links; day headings; event page; listing links; pages", () => {
  const L = bodyLines('<h3>Friday 11/27</h3><p>One <a href="https://a.example/x">two</a></p>');
  assert.deepEqual([L[0].h, L[1].links], [true, ["https://a.example/x"]]);
  assert.ok(dayLine("SATURDAY, 12/26:") && !dayLine("Matcha Saturday at Olio Vintage"));
  assert.deepEqual(matchLinks('<a href="/events/free-matcha-mu-bean">Free Matcha</a><a href="/events/candles">Candles</a><a href="https://o.example/matcha">x</a>', "https://n.example/events"), ["https://n.example/events/free-matcha-mu-bean"]);
  assert.equal(pagedUrl("https://x.example/feed/", 2), "https://x.example/feed/?paged=2");
  const [ev] = eventPage('<title>Eastwest Artistry Free Matcha \u2014 NYC for FREE</title><h1>Eastwest Artistry Free Matcha</h1><p>Sunday, December 27, 2026</p><p>1:00 PM 7:00 PM</p><p>518 West 27th Street, New York, NY, 10001</p><p>Complimentary matcha by Mu Bean at the Chelsea New Year Pop-Up Shop.</p>', "https://n.example/events/mu-bean", { name: "n", city: "New York", state: "NY" }, new Date("2026-12-24T12:00:00Z"));
  assert.deepEqual([ev.organizer.name, ev.hints.address, ev.hints.state], ["Mu Bean", "518 West 27th Street", "NY"]);
});

test("roundups: a feed keeps its markup, an excerpt feed is read at the article, and a repeat is kept once", async () => {
  const xml = (body) => `<rss><channel><title>T</title><item><title>Weekend pop-ups</title><link>https://t.example/a</link><pubDate>Mon, 21 Dec 2026 12:00:00 GMT</pubDate><description><![CDATA[${body}]]></description></item></channel></rss>`;
  assert.match(parseFeed(xml("<p>a</p><p>b</p>")).items[0].html, /<p>a<\/p>/);
  const asked = [], pages = { "https://t.example/robots.txt": "User-agent: *\n", "https://t.example/feed/": xml("<p>Where to go.</p>"), "https://t.example/a": '<title>Weekend pop-ups</title><h3>Saturday, December 26</h3><p>Koya Matcha Popup @ AVA Ballston | 10a\u20131p | RSVP</p>' };
  const fetcher = { get: async (u) => { asked.push(u); return pages[u] ? { ok: true, status: 200, text: pages[u] } : { ok: false, status: 404, text: "" }; } };
  process.env.MATCHA_NO_WRITE = "1";
  const r = await discover({ fetcher, now: new Date("2026-12-24T12:00:00Z"), roundups: [{ name: "T", url: "https://t.example/feed/", city: "Washington", state: "DC" }], gapMs: 0 });
  delete process.env.MATCHA_NO_WRITE;
  assert.ok(asked.includes("https://t.example/a"));
  assert.deepEqual([r.items.length, r.stats.read, r.items[0].organizer.name], [1, 1, "Koya Matcha"]);
  const x = (d) => ({ organizer: { name: "A" }, feed: { name: "f" }, text: "same", published_at: d });
  assert.deepEqual(dropRepeats([x("2026-12-01"), x("2026-12-08")]).map((y) => y.published_at), ["2026-12-08"]);
});
