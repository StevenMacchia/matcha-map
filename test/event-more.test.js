// The event page's "what we know" section (tools/gen-event-pages.js moreHtml) and the stamp that decides its lastmod
// (tools/seo-lib.js stampOf): every line from the event's own fields or our own files, the parts about other pop-ups marked
// data-near, and a lastmod that holds while only those parts or a picture's signed query change.
import test from "node:test";
import assert from "node:assert/strict";
import { moreHtml } from "../tools/gen-event-pages.js";
import { stampOf, unsign, stripNear, hash12, hashInput } from "../tools/seo-lib.js";

const now = new Date("2026-12-03T15:00:00Z"); // a Thursday: the weekend window is Fri Dec 4 to Sun Dec 6
const ev = (o) => ({ id: "aaaaaa111111", brand: "Moonbee", handle: "moonbee", source_id: "moonbee", kind: "popup", start: "2026-12-05T10:00:00-05:00", end: "2026-12-05T14:00:00-05:00", tz: "America/New_York", all_day: false, venue: "Bean Shop", address: "1 Main St", city: "Raleigh", state: "NC", zip: "27601", lat: 35.78, lng: -78.64, validated: true, menu: ["iced matcha latte", "Iced Matcha Latte", "hojicha"], hours: "until sold out", price: "$7", ...o });
const x = (over = {}) => ({
  srcById: new Map(), now, upcoming: [], roster: new Map(), venueCount: new Map(), shops: [],
  brandHref: (h) => (h === "moonbee" || h === "kinsco" ? `/brand/${h}/` : ""), cityRef: () => ({ href: "/city/nc/raleigh/", name: "Raleigh" }), weekendHref: () => "/weekend/raleigh-nc/", ...over,
});
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the pop-up's own facts: day and place, hours and price as posted, the menu once per drink, the city page", () => {
  const t = text(moreHtml(ev(), x()));
  assert.match(t, /Moonbee has a matcha pop-up at Bean Shop, 1 Main St, Raleigh, NC on Saturday, Dec 5, 10 AM.2 PM\./);
  assert.match(t, /Hours as posted: until sold out\./);
  assert.match(t, /Price as posted: \$7\./);
  assert.match(t, /On the menu, as posted: Iced Matcha Latte and Hojicha\./);
  assert.match(t, /Matcha pop-ups and shops in Raleigh/);
  assert.doesNotMatch(t, /Not confirmed yet/);
});

test("an unvalidated pop-up says so; a place not posted says so and names no venue", () => {
  const t = text(moreHtml(ev({ validated: false, approx: true, venue: "", address: "" }), x()));
  assert.match(t, /Not confirmed yet/);
  assert.match(t, /in Raleigh, NC on Saturday/);
  assert.match(t, /The exact spot is not posted yet\./);
  assert.doesNotMatch(t, /<h2>Where/);
});

test("the venue line: a verified shop of the same name, never a shop that only sits nearby; a roster venue; collaborators linked", () => {
  const shop = { name: "Bean Shop", verified: true, tier: "shop", address: "1 Main St", city: "Raleigh", lat: 35.7801, lng: -78.6401, opening_hours: "Mo-Fr 08:00-17:00", menu_matcha: [{ name: "Matcha Latte" }, { name: "Coffee & Tea" }] };
  const other = { name: "Bakery Next Door", verified: true, tier: "serves", address: "3 Main St", city: "Raleigh", lat: 35.78, lng: -78.64 };
  let t = text(moreHtml(ev(), x({ shops: [other] })));
  assert.doesNotMatch(t, /Bakery Next Door/);
  t = text(moreHtml(ev(), x({ shops: [other, shop] })));
  assert.match(t, /Bean Shop is a matcha shop at 1 Main St\. Its usual hours: Mon-Fri 8 AM-5 PM\. Its matcha menu lists Matcha Latte\./);
  const roster = new Map([["nc|bean shop", { name: "Bean Shop", kind: "venue", city: "Raleigh", handle: "beanshop" }]]);
  assert.match(text(moreHtml(ev(), x({ roster }))), /Bean Shop is a venue in Raleigh that hosts matcha pop-ups\./);
  const h = moreHtml(ev({ flyer: { collaborators: ["kinsco", "moonbee", "someone.else"], notes: ["cash only"] } }), x());
  assert.match(h, /With <a href="\/brand\/kinsco\/">@kinsco<\/a> and <a href="https:\/\/www.instagram.com\/someone.else\/" rel="noopener">@someone.else<\/a>, as printed on the flyer\./);
  assert.match(text(h), /The flyer also says: cash only\./);
});

test("also this weekend near here: validated pop-ups of other brands within 25 miles, at most three, nearest first, marked data-near", () => {
  const o = (id, dLat, extra = {}) => ev({ id, brand: "B" + id, handle: "b" + id, source_id: "b" + id, lat: 35.78 + dLat, lng: -78.64, ...extra });
  const upcoming = [o("bbbbbb000001", 0.2), o("bbbbbb000002", 0.05), o("bbbbbb000003", 0.1), o("bbbbbb000004", 0.01, { validated: false }), o("bbbbbb000005", 0.6), o("bbbbbb000006", 0.02, { start: "2026-12-12T10:00:00-05:00", end: "2026-12-12T12:00:00-05:00" }), o("bbbbbb000007", 0.15)];
  const h = moreHtml(ev(), x({ upcoming }));
  const sec = /<section class="pg-evsec" data-near><h2>Also this weekend near here<\/h2>([\s\S]*?)<\/section>/.exec(h);
  assert.ok(sec, "the section is marked data-near");
  assert.deepEqual([...sec[1].matchAll(/href="\/e\/([a-z0-9]+)\/"/g)].map((m) => m[1]), ["bbbbbb000002", "bbbbbb000003", "bbbbbb000007"]);
});

test("the stamp: a picture's re-signed query and the data-near parts keep the lastmod; the page's own facts move it", () => {
  const page = (sig, near, price) => `<html><head><meta property="og:image" content="https://scontent-atl3-1.cdninstagram.com/v/t51/1_n.jpg?stp=x&amp;oh=${sig}&amp;oe=1"></head><body><main><p>Moonbee, Sat Dec 5, ${price}</p><section class="mm-sec mm-nearby"><a href="/e/${near}/">x</a></section><div data-near><a href="/e/${near}/">y</a></div></main></body></html>`;
  assert.equal(unsign(page("a", "n1", "$7")), unsign(page("b", "n1", "$7")));
  assert.equal(stripNear(page("a", "n1", "$7")), stripNear(page("a", "n2", "$7")));
  const first = stampOf({ key: "e/x", html: page("a", "n1", "$7"), computed: "2026-12-01" });
  assert.equal(first[1], "2026-12-01");
  const prev = { "e/x": first };
  assert.equal(stampOf({ key: "e/x", html: page("b", "n1", "$7"), computed: "2026-12-05", prev })[1], "2026-12-01", "a re-signed picture");
  const moved = stampOf({ key: "e/x", html: page("b", "n2", "$7"), computed: "2026-12-05", prev });
  assert.equal(moved[1], "2026-12-01", "the nearby lists reshuffled");
  assert.notEqual(moved[0], first[0], "the page hash still records the change (the gate checks it against the file)");
  assert.equal(stampOf({ key: "e/x", html: page("a", "n1", "$9"), computed: "2026-12-05", prev })[1], "2026-12-05", "its own price changed");
  // a stamp written before the queries were set aside (the hash of the page as it reads, query and all) still matches an unchanged page
  const html = page("a", "n1", "$7");
  assert.notEqual(hash12(html), hash12(hashInput(html)));
  assert.equal(stampOf({ key: "e/x", html, computed: "2026-12-05", prev: { "e/x": [hash12(html), "2026-11-30"] } })[1], "2026-11-30");
});

test("the event page head: the title leads with the brand's name before any bio bar; the description leads with brand and place and stays within 158 characters", async () => {
  const { eventTitle, eventDesc, DESC_MAX } = await import("../tools/gen-event-pages.js");
  const e = ev({ brand: "Cookbook Courtyard | DC Events & Food Community", menu: ["strawberry matcha latte", "hojicha", "ube matcha cloud", "black sesame latte", "yuzu matcha tonic", "sixth drink"], price: "$7 to $9" });
  assert.match(eventTitle(e), /^Cookbook Courtyard matcha pop-up, Sat Dec 5, Raleigh$/);
  const d = eventDesc(e, { brand: e.brand, day: "Saturday, Dec 5", time: "10 AM–2 PM" });
  assert.ok(d.length <= DESC_MAX, `${d.length}: ${d}`);
  assert.match(d, /^Cookbook Courtyard matcha pop-up at Bean Shop, Raleigh, NC\. Saturday, Dec 5, 10 AM–2 PM\. Menu: /);
  const long = eventDesc(ev({ venue: "A Very Long Venue Name ".repeat(8).trim() }), { brand: "Moonbee", day: "Saturday, Dec 5", time: "10 AM–2 PM", room: 140 });
  assert.ok(long.length <= 140 && long.endsWith("…"), long);
});
