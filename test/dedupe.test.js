import { test } from "node:test";
import assert from "node:assert/strict";
import { isDuplicate, mergeDuplicateEvents, meters, streetKey } from "../ingest/lib/dedupe.js";
import { mergeEvents } from "../ingest/lib/write.js";

const ev = (o) => ({
  id: "e" + Math.random().toString(36).slice(2, 8), brand: "Whisk Co", handle: null, source_id: "whisk", title: "Whisk Co pop-up", start: "2026-12-05T11:00:00-06:00", end: null, tz: "America/Chicago", all_day: false,
  venue: "Town Hall", address: "", city: "Austin", state: "TX", lat: 30.2672, lng: -97.7431, approx: false, geocode_source: "nominatim", confidence: "likely", status: "upcoming",
  first_seen: "2026-11-20T00:00:00Z", last_seen: "2026-11-22T00:00:00Z", extracted_by: "rule", evidence: [], menu: [], posts: {}, links: {}, ...o,
});
const cityOnly = (o = {}) => ev({ venue: "", approx: true, geocode_source: "none", confidence: "unsure", all_day: true, start: "2026-12-05T00:00:00-06:00", ...o });

test("same brand, day, city and venue text or 200 m: duplicate; 300 m apart at another venue is not", () => {
  const a = ev({});
  assert.ok(isDuplicate(a, ev({ venue: "town hall" })));
  assert.ok(isDuplicate(a, ev({ venue: "Hall Annex", lat: 30.2681, lng: -97.7431 }))); // about 100 m
  assert.ok(meters(a, ev({ lat: 30.2699 })) > 250);
  assert.ok(!isDuplicate(a, ev({ venue: "Other Place", lat: 30.2699 })));
  assert.ok(!isDuplicate(a, ev({ brand: "Another Brand" })));
  assert.ok(!isDuplicate(a, ev({ start: "2026-12-06T11:00:00-06:00" })));
  assert.ok(!isDuplicate(a, ev({ city: "Dallas" })));
});

test("two sessions the same day more than 3 hours apart are two events", () => {
  assert.ok(!isDuplicate(ev({}), ev({ start: "2026-12-05T16:00:00-06:00" })));
  assert.ok(isDuplicate(ev({}), ev({ start: "2026-12-05T13:00:00-06:00" })));
});

test("a city-only record folds into the placed one; two city-only records fold unless they name different places", () => {
  assert.ok(isDuplicate(ev({}), cityOnly()));
  assert.ok(!isDuplicate(ev({}), cityOnly({ venue: "Somewhere Else" })), "a city-only record that names a venue is not the place-less twin");
  assert.ok(isDuplicate(cityOnly(), cityOnly({ id: "other" })));
  assert.ok(!isDuplicate(cityOnly({ venue: "Brick 828" }), cityOnly({ venue: "Pier 9" })));
  assert.ok(isDuplicate(cityOnly({ venue: "Brick 828 (Golden Makers Market)" }), cityOnly({ venue: "@goldenmakersmarket" })));
});

test("the richer record is kept with its id; the twin's lists, image and series fold in", () => {
  const keep = ev({ id: "keep", evidence: ["https://a.example/1"], menu: ["latte"] });
  const twin = cityOnly({ id: "twin", evidence: ["https://b.example/2"], menu: ["ube"], description: "A longer description of the pop-up", series: { id: "s1", rule: "weekly on Saturdays", weekdays: [6], until: null, source_url: "https://e", projected: false }, image: { url: "https://i" } });
  const r = mergeDuplicateEvents([twin, keep]);
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].id, "keep");
  assert.deepEqual(r.events[0].evidence, ["https://a.example/1", "https://b.example/2"]);
  assert.deepEqual(r.events[0].menu, ["latte", "ube"]);
  assert.equal(r.events[0].description, "A longer description of the pop-up");
  assert.equal(r.events[0].series.id, "s1");
  assert.equal(r.events[0].image.url, "https://i");
  assert.deepEqual(r.merged.map((m) => [m.kept, m.dropped]), [["keep", "twin"]]);
});

test("a placeless record that merges into a better one adopts its place; confidence takes the higher", () => {
  const a = cityOnly({ id: "a" });
  const b = ev({ id: "b", confidence: "confirmed" });
  const [one] = mergeDuplicateEvents([a, b]).events;
  assert.equal(one.id, "b");
  assert.equal(one.confidence, "confirmed");
  assert.equal(one.approx, false);
});

test("the writer folds duplicates and expires unconfirmed city-only finds a live source stopped showing", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const stale = cityOnly({ id: "stale", source_id: "live-src", brand: "Old Find", start: "2026-12-10T00:00:00-06:00", last_seen: "2026-11-10T00:00:00Z", first_seen: "2026-11-01T00:00:00Z" });
  const manual = cityOnly({ id: "manual", source_id: "live-src", brand: "Hand Entered", start: "2026-12-10T00:00:00-06:00", last_seen: "2026-11-10T00:00:00Z", extracted_by: "manual" });
  const notLive = cityOnly({ id: "nolive", source_id: "other-src", brand: "Quiet Source", start: "2026-12-10T00:00:00-06:00", last_seen: "2026-11-10T00:00:00Z" });
  const twinA = ev({ id: "ta", brand: "Twin Brand", source_id: "t", last_seen: "2026-11-30T00:00:00Z" });
  const twinB = cityOnly({ id: "tb", brand: "Twin Brand", source_id: "t2", last_seen: "2026-11-30T00:00:00Z" });
  const r = mergeEvents([stale, manual, notLive, twinA, twinB], [], { now, liveSourceIds: ["live-src"] });
  const ids = r.events.map((e) => e.id).sort();
  assert.deepEqual(ids, ["manual", "nolive", "ta"]);
  assert.equal(r.stats.expired, 1);
  assert.equal(r.stats.merged, 1);
});

import { keepEvent } from "../ingest/lib/write.js";
import { extract } from "../ingest/lib/extract.js";

test("a social find whose year-less caption date landed more than 150 days after we first saw it is not kept; a nearer one, or an Eventbrite one, is", () => {
  const e = { id: "z1", brand: "Nakama Matcha", source_id: "nakama-matcha", title: "Nakama Matcha pop-up", state: "CO", venue: "Ironworks", menu: [], extracted_by: "rule", source_url: "https://www.instagram.com/p/DbBpgW6M6po/", first_seen: "2026-11-22T23:56:00Z", start: "2027-07-13T00:00:00-06:00" };
  assert.equal(keepEvent(e), false);
  assert.equal(keepEvent({ ...e, start: "2026-12-13T00:00:00-07:00" }), true);
  assert.equal(keepEvent({ ...e, source_url: "https://www.eventbrite.com/e/x-1" }), true);
  assert.equal(keepEvent({ ...e, extracted_by: "manual" }), true);
});

test("the extractor drops a year-less date more than 150 days ahead of the post, keeps a near one", () => {
  const ref = new Date("2026-11-22T12:00:00Z");
  const run = (text) => extract({ text, source_url: "https://www.instagram.com/p/x/", handle: "b" }, { source: { id: "b", brand: "B", home_city: "Denver", home_state: "CO" }, now: ref });
  const far = run("Matcha Mondays at Ironworks on Fox, 651 W 42nd Ave Denver, July 13!");
  assert.equal(far.filter((c) => String(c.start).startsWith("2027-07")).length, 0);
  const near = run("Matcha pop-up at Ironworks, 651 W 42nd Ave Denver, December 13 from 2 to 5pm");
  assert.ok(near.some((c) => String(c.start).startsWith("2026-12-13")));
});

// Quality audit, 2026-12-10: pairs the live data showed twice.
test("same street at the same minute is one stop across a city or state line (Kyru, After School Coffee House)", () => {
  const kyru = { brand: "Kyru", handle: "kyrumatcha", source_id: "kyrumatcha", start: "2026-12-13T19:00:00-05:00", tz: "America/New_York", address: "1961 Chain Bridge Rd" };
  const a = ev({ ...kyru, venue: "Arc’teryx Tysons Corner", city: "Tysons", state: "VA", lat: 38.917983, lng: -77.221375, validated_by: "finder" });
  const b = ev({ ...kyru, venue: "Arc", city: "Washington", state: "DC", lat: 38.926005, lng: -77.09638, validated_by: "caption" });
  assert.ok(isDuplicate(a, b));
  const asc = { brand: "After School Coffee House", source_id: "asch", start: "2026-12-12T11:00:00-05:00", address: "3207 M St" };
  assert.ok(isDuplicate(ev({ ...asc, venue: "", city: "Arlington", state: "VA", approx: true }), ev({ ...asc, venue: "Jones Road Beauty", city: "Washington", state: "DC" })));
  assert.ok(!isDuplicate(a, ev({ ...kyru, venue: "Arc", city: "Washington", state: "DC", start: "2026-12-13T09:00:00-05:00" })), "another time at that street stays");
  assert.ok(!isDuplicate(a, ev({ ...kyru, address: "12 Other St", venue: "Elsewhere", city: "Washington", state: "DC", lat: 38.9, lng: -77.0 })), "another street at that minute stays");
});

test("accents do not split a brand: amatō and Amato are one", () => {
  assert.ok(isDuplicate(ev({ brand: "amatō" }), ev({ brand: "Amato" })));
});

test("a venue that is only the brand's name or handle names no place (Joon and MatchaFest)", () => {
  const joon = { brand: "Joon (Persian matcha and coffee)", handle: "joon.miami", source_id: "joon-miami", city: "Miami", state: "FL", lat: 25.7752, lng: -80.2086, approx: true };
  assert.ok(isDuplicate(ev({ ...joon, venue: "MatchaFest", start: "2026-12-12T12:00:00-05:00" }), ev({ ...joon, venue: "Joon", start: "2026-12-12T12:00:00-05:00" })));
  assert.ok(isDuplicate(ev({ ...joon, venue: "joon", all_day: true, start: "2026-12-22T00:00:00-05:00" }), ev({ ...joon, venue: "MatchaFest", all_day: true, start: "2026-12-22T00:00:00-05:00" })));
  assert.ok(!isDuplicate(ev({ ...joon, venue: "Wynwood Market", all_day: true, start: "2026-12-22T00:00:00-05:00" }), ev({ ...joon, venue: "MatchaFest", all_day: true, start: "2026-12-22T00:00:00-05:00" })), "two real places stay two");
  // the kept row takes the other's real venue when its own is only the brand
  const { events } = mergeDuplicateEvents([ev({ ...joon, id: "k", venue: "Joon", start: "2026-12-12T12:00:00-05:00", validated_by: "finder" }), ev({ ...joon, id: "d", venue: "MatchaFest", start: "2026-12-12T12:00:00-05:00" })]);
  assert.equal(events.length, 1);
  assert.equal(events[0].venue, "MatchaFest");
});

test("a bare date start is untimed: it folds into the timed row of that day and takes its time (Kyru, Vintage Vintage Vintage DC)", () => {
  const k = { handle: "kyrumatcha", venue: "Vintage Vintage Vintage DC", city: "Washington", state: "DC", tz: "America/New_York" };
  const bare = ev({ ...k, id: "bare", brand: "Kyru", source_id: "kyrumatcha", start: "2027-01-02", approx: true, validated_by: "finder" });
  const timed = ev({ ...k, id: "timed", brand: "Kyru Matcha", source_id: "kyru-matcha", start: "2027-01-02T11:00:00-05:00", address: "1348 4th St NE", lat: 38.910063, lng: -76.998807 });
  assert.ok(isDuplicate(bare, timed));
  const { events } = mergeDuplicateEvents([bare, { ...timed, validated_by: undefined }]);
  assert.equal(events.length, 1);
  assert.equal(events[0].start, "2027-01-02T11:00:00-05:00");
});

test("a stored row with no place takes the venue handle a later read of the same post finds", () => {
  const a = cityOnly({ id: "a", start: "2026-12-29T11:00:00-06:00", all_day: false, image: "a.jpg", price: "$7", description: "end of year pop-up", hours: "11-5" });
  const b = cityOnly({ id: "b", start: "2026-12-29T11:00:00-06:00", all_day: false, venue: "@commonragshouse", title: "" });
  const { events } = mergeDuplicateEvents([a, b]);
  assert.equal(events.length, 1);
  assert.equal(events[0].venue, "@commonragshouse");
});

test("a thinner re-read keeps the street, pin, end and price a fuller reading gave; a moved venue does not (Yu-Yubu, 2026-12-24)", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  const full = { id: "581001de349c", brand: "Yu-Yubu", source_id: "allevents:yu-yubu", kind: "class", category: "matcha", source_url: "https://allevents.in/chicago/x/1", title: "Matcha Tasting with Chef KYu", start: "2027-01-02T10:00:00-06:00", end: "2027-01-02T11:00:00-06:00", tz: "America/Chicago", all_day: false, venue: "Yu-Yubu", address: "520 N Michigan Ave Suite 426", city: "Chicago", state: "IL", zip: "60611", lat: 41.891402, lng: -87.625522, geocode_source: "nominatim", approx: false, confidence: "confirmed", status: "upcoming", price: "$55", evidence: ["https://luma.com/rfap2tkw"], first_seen: now.toISOString(), last_seen: now.toISOString() };
  const thin = { ...full, end: null, address: "", zip: null, lat: 41.837, lng: -87.6849, geocode_source: "none", approx: true, confidence: "unsure", price: null, evidence: ["https://allevents.in/chicago/x/1"] };
  const kept = mergeEvents([full], [thin], { now }).events[0];
  assert.deepEqual([kept.address, kept.lat, kept.approx, kept.confidence, kept.end, kept.price], [full.address, full.lat, false, "confirmed", full.end, "$55"]);
  assert.deepEqual(kept.evidence, ["https://allevents.in/chicago/x/1", "https://luma.com/rfap2tkw"]);
  const moved = mergeEvents([full], [{ ...thin, venue: "Another Room" }], { now }).events[0];
  assert.equal(moved.lat, 41.837);
  assert.ok(!moved.address);
});

test("a numbered street matches short or spelled out: two organizers' listings of one Chelsea pop-up fold (2026-12-24)", () => {
  const at = { venue: "The Lobby Bar & Garden", city: "New York", state: "NY", tz: "America/New_York", lat: 40.750452, lng: -74.003391, start: "2026-12-27T13:00:00-05:00", validated_by: "finder" };
  const a = ev({ ...at, id: "a", brand: "The Lobby Bar & Garden", source_id: "eventbrite:the-lobby-bar-garden", address: "518 West 27th Street", end: "2026-12-27T19:00:00-05:00" });
  const b = ev({ ...at, id: "b", brand: "NYC EastWest Elite MeetUp", source_id: "meetup:nyc-eastwest-elite-meetup", address: "518 W 27th St" });
  assert.ok(isDuplicate(a, b));
  assert.equal(mergeDuplicateEvents([a, b]).events.length, 1);
  assert.ok(!isDuplicate(a, { ...b, address: "518 W 28th St" }), "the next street over");
  assert.ok(!isDuplicate(a, { ...b, address: "518 E 27th St" }), "the other side of town");
  assert.ok(!isDuplicate(a, { ...b, start: "2026-12-27T19:00:00-05:00" }), "a later session");
  const key = (address) => streetKey({ address });
  assert.equal(key("100 North Main St"), key("100 N. Main"));
  assert.equal(key("190 Court St"), "190court");
  assert.equal(key("80 West St"), "80west");
  assert.notEqual(key("12 E St NW"), key("12 F St NW"));
});
