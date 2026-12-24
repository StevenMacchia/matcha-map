import { test } from "node:test";
import assert from "node:assert/strict";
import { occurrences, limitOf, ruleText, seriesCandidates, seriesItemsOf, endedOccurrences, detectSeries, weeklyRule, standsOnPage, seriesRow, mergeStands, recheckSeries } from "../ingest/lib/series.js";
import { toCandidate } from "../ingest/lib/review.js";
import { clean } from "../ingest/lib/write.js";

const base = {
  id: "t-sat", brand: "Test Matcha", source_id: "test-matcha", title: "Test Matcha at the Market", weekdays: [6], start_time: "09:00", end_time: "13:00",
  tz: "America/Chicago", from: null, until: null, skip: [], extend: true, horizon_days: 42, confirmed: "2026-11-20", confidence: "likely",
  venue: "Town Market", address: "1 Main St", city: "Austin", state: "TX", lat: 30.27, lng: -97.74, source_url: "https://example.com/find-us",
  evidence: ["https://example.com/find-us"], rule_source: "page says every Saturday",
};
const NOW = new Date("2026-11-23T18:00:00Z"); // Monday 2026-11-23 in Austin

test("an open series runs six weeks from today by weekday, minus skipped days", () => {
  const o = occurrences({ ...base, skip: ["2026-12-05"] }, "2026-11-23");
  assert.deepEqual(o, ["2026-11-28", "2026-12-12", "2026-12-19", "2026-12-26", "2027-01-02"]);
  assert.equal(ruleText({ weekdays: [6, 0] }), "weekly on Sundays, Saturdays");
});

test("a declared until ends it; extend:false never adds dates past the listed window", () => {
  assert.equal(limitOf({ ...base, until: "2026-12-12" }, "2026-11-23"), "2026-12-12");
  assert.deepEqual(occurrences({ ...base, until: "2026-12-12" }, "2026-11-23"), ["2026-11-28", "2026-12-05", "2026-12-12"]);
  assert.equal(limitOf({ ...base, extend: true, until: "2027-06-01" }, "2026-11-23"), "2027-01-04");
});

test("an open-ended series that no source confirmed in 28 days stops adding dates", () => {
  assert.equal(limitOf({ ...base, confirmed: "2026-10-01" }, "2026-11-23"), null);
  assert.deepEqual(occurrences({ ...base, confirmed: "2026-10-01" }, "2026-11-23"), []);
  assert.equal(limitOf({ ...base, extend: false, until: null }, "2026-11-23"), null);
});

test("an ended series stops at its end and from/until bound the dates", () => {
  assert.equal(limitOf({ ...base, ended: "2026-12-01" }, "2026-11-23"), "2026-12-01");
  assert.deepEqual(occurrences({ ...base, from: "2026-12-12", until: "2026-12-19" }, "2026-11-23"), ["2026-12-12", "2026-12-19"]);
});

// A projected date is never published by itself (docs/VALIDATION.md): only the date a source printed comes out, flagged and merged.
test("candidates are flagged and merge into a held date and keep its id; projected dates are held, not candidates", () => {
  const held = [{ id: "held-1", brand: "Test Matcha", source_id: "test-matcha", title: "Test Matcha at the Market", start: "2026-11-28T09:00:00-06:00", end: "2026-11-28T13:00:00-06:00", tz: "America/Chicago",
    venue: "Town Market", address: "1 Main St", city: "Austin", state: "TX", lat: 30.27, lng: -97.74, approx: false, confidence: "unsure", status: "upcoming", evidence: [], menu: [], posts: {}, links: {},
    validated_by: "caption", validated_from: "https://www.instagram.com/p/held1/" }]; // a date its own post printed (docs/VALIDATION.md)
  const { candidates, stats } = seriesCandidates([{ ...base, until: "2026-12-12", extend: false }], held, { sources: [], now: NOW });
  assert.equal(candidates.length, 1);
  const merged = candidates.find((c) => c.start.startsWith("2026-11-28"));
  assert.equal(merged.id, "held-1");
  assert.equal(merged.series.projected, false);
  assert.equal(merged.confidence, "likely");
  assert.equal(candidates.filter((c) => c.series.projected).length, 0);
  assert.deepEqual(stats, { series: 1, flagged: 1, added: 0, dropped: {} });
  // the two projected dates exist as items, each with a hold, and become timed candidates in the series' zone with no validation
  const projected = seriesItemsOf({ ...base, until: "2026-12-12", extend: false }, NOW, {}).filter((i) => i.start.slice(0, 10) !== "2026-11-28").map((i) => toCandidate(i));
  assert.equal(projected.length, 2);
  assert.ok(projected.every((c) => c.start.endsWith("-06:00") && c.end && c.hold && !c.validated_by));
});

test("time zone: a Honolulu series is dated in Honolulu, and an all-day series has no times", () => {
  const candidates = seriesItemsOf({ ...base, id: "t-hi", tz: "Pacific/Honolulu", state: "HI", city: "Honolulu", start_time: null, end_time: null, weekdays: [0], until: "2026-12-06", extend: false }, NOW, {}).map((i) => toCandidate(i));
  assert.equal(candidates.length, 2);
  assert.ok(candidates.every((c) => c.all_day === true && c.start.endsWith("-10:00")));
});

test("occurrences of a removed or ended series go; past ones and listed ones stay", () => {
  const ev = (id, start, projected) => ({ id, start, tz: "America/Chicago", series: { id: "t-sat", projected } });
  const held = [ev("a", "2026-12-12T09:00:00-06:00", true), ev("b", "2026-11-14T09:00:00-06:00", true), ev("c", "2026-12-12T09:00:00-06:00", false), { id: "d", start: "2026-12-12T09:00:00-06:00" }];
  assert.deepEqual([...endedOccurrences(held, [], NOW)].sort(), ["a"]);
  assert.deepEqual([...endedOccurrences(held, [{ ...base, ended: "2026-12-01" }], NOW)].sort(), ["a", "c"]);
  assert.deepEqual([...endedOccurrences(held, [{ ...base, weekdays: [0] }], NOW)].sort(), ["a", "c"]);
  assert.equal(endedOccurrences(held, [base], NOW).size, 0);
});

test("the writer keeps the series field, and only a real one", () => {
  const e = { id: "x", brand: "B", source_id: "b", title: "t", start: "2026-12-05T09:00:00-06:00", state: "TX", series: { id: "t-sat", rule: "weekly on Saturdays", weekdays: [6], until: null, source_url: "https://e.com", projected: true } };
  assert.equal(clean(e).series.id, "t-sat");
  assert.equal(clean({ ...e, series: {} }).series, null);
  assert.equal(clean({ ...e, series: undefined }).series, null);
});

test("detectSeries lists a repeated weekday at one place that is not recorded yet", () => {
  const ev = (d) => ({ id: d, source_id: "s1", brand: "S", venue: "Pier", city: "Miami", state: "FL", title: "S pop-up", start: `${d}T10:00:00-05:00`, status: "upcoming", source_url: "https://e.com" });
  const found = detectSeries([ev("2026-12-05"), ev("2026-12-12"), ev("2026-12-19"), { ...ev("2026-12-08"), venue: "Dock", source_id: "s2" }], [], "2026-11-23");
  assert.equal(found.length, 1);
  assert.equal(found[0].weekdays, "sat");
  assert.equal(detectSeries([ev("2026-12-05"), ev("2026-12-12"), ev("2026-12-19")], [{ source_id: "s1", venue: "Pier" }], "2026-11-23").length, 0);
});

import { seriesBlocked } from "../ingest/lib/series.js";
import { keepEvent } from "../ingest/lib/write.js";

test("a series is blocked by a series: or brand: override, or when it is an event-site brunch listing; blocked series project nothing and lose their held dates", () => {
  const brunch = { ...base, id: "bt", brand: "Blind Tiger Coffee Roasters", source_url: "https://www.eventbrite.com/e/1982190772961", title: "Ybor City Matcha & Mimosa Sundays", description: "Sunday brunch favorites with mimosas and beer & wine." };
  assert.equal(seriesBlocked(brunch, {}), true, "brunch listing from an event site");
  assert.equal(seriesBlocked(base, {}), false);
  assert.equal(seriesBlocked(base, { "series:t-sat": { drop: true } }), true);
  assert.equal(seriesBlocked(base, { "brand:Test Matcha": { drop: true } }), true);
  assert.equal(seriesBlocked({ ...base, brand: "Matcha Brunch Club", source_url: "https://www.eventbrite.com/e/1", description: "brunch with mimosas" }, {}), false, "a matcha brand is not blocked by the brunch words");
  const blocked = seriesCandidates([base], [], { sources: [], now: NOW, overrides: { "series:t-sat": { drop: true } } });
  assert.equal(blocked.candidates.length, 0);
  const held = [{ id: "x", start: "2026-12-05T09:00:00-06:00", tz: "America/Chicago", series: { id: "t-sat", projected: false } }];
  assert.deepEqual([...endedOccurrences(held, [base], NOW, { "series:t-sat": { drop: true } })], ["x"]);
});

test("the Matcha + Meetup networking series is never kept", () => {
  const e = { id: "m1", brand: "Cafe of the Day", source_id: "eventbrite:x", title: "Matcha + Meetup: Boise (Giving Back Edition)", state: "ID", description: "networking", venue: "", menu: [] };
  assert.equal(keepEvent(e), false);
  assert.equal(keepEvent({ ...e, id: "m2", title: "Whisk Co matcha pop-up", brand: "Whisk Co", source_id: "whisk" }), true);
});

// ---- weekly stands printed on a brand's own page (the bridge, 2026-12-24) ---------------------------------------------------------------
const drink = { id: "drinkmasmatcha", brand: "Drink Mas Matcha", kind: "popup", home_city: "Yorba Linda", home_state: "CA" };
const pick = (x) => [x.weekdays.join(","), x.start_time, x.end_time, x.venue, x.address, x.city, x.state];

test("weeklyRule: a rule that holds every week, with its hours; the nth of a month, every other, seasons, runs of days and closures are not one", () => {
  const r = (t, o) => { const x = weeklyRule(t, o); return x && [x.weekdays.join(","), x.start_time, x.end_time]; };
  assert.deepEqual(r("Hours: Every Saturday 9am-1pm"), ["6", "09:00", "13:00"]);
  assert.deepEqual(r("When: every Sunday at 8:30 am - 1 pm"), ["0", "08:30", "13:00"]);
  assert.deepEqual(r("FRIDAYS 6PM TO 10PM"), ["5", "18:00", "22:00"]);
  assert.deepEqual(r("Saturdays 9am to 1pm at Mar Vista Farmers Market"), ["6", "09:00", "13:00"]);
  assert.deepEqual(r("Thursdays 4 to 7pm, 540 St Albans Dr"), ["4", "16:00", "19:00"]);
  assert.deepEqual(r("Every Sunday, Smorgasburg"), ["0", null, null]);
  assert.deepEqual(r("Saturdays & Sundays 10am-2pm"), ["0,6", "10:00", "14:00"]);
  assert.equal(r("Sunday - Texas Farmers' Market at Mueller 2006 Philomena St, Austin, TX 78723"), null);
  assert.deepEqual(r("Sunday - Texas Farmers' Market at Mueller 2006 Philomena St, Austin, TX 78723", { listed: true }), ["0", null, null]);
  for (const t of ["3RD THURSDAYS 5PM TO 8:30PM MAY-SEPT", "Every other Saturday 9am-1pm", "First Sunday of the month", "Monday - Friday 10am - 4pm", "Mondays to Fridays 8am-3pm", "Closed Mondays", "Saturdays 9am-1pm May - September",
    "Saturdays - Bell/Barton Creek Farmers Markets | Sundays - Mueller Farmers Market", "Pick them up at our booth on Saturday.", "Sat Dec 19, 9am-1pm",
    // Mori Matcha, a creator's post: the schedule changes
    "You can find Mori at the new 1 Hotel on Rainey on Mondays, but make sure to check their IG for their pop-up schedule."]) assert.equal(weeklyRule(t, { listed: true }), null, t);
});

test("standsOnPage: the rule with its own venue and street (Drink Mas, Ruma Latte, Clover Coffee, Central Matcha)", () => {
  assert.deepEqual(standsOnPage(["Find Us", "Yorba Linda Farmers Market", "Hours: Every Saturday 9am-1pm", "Address: 5091 Mountain View Ave, Yorba Linda, CA 92886", "Pre-Order & Pick Up"], drink).map(pick),
    [["6", "09:00", "13:00", "Yorba Linda Farmers Market", "5091 Mountain View Ave", "Yorba Linda", "CA"]]);
  const ruma = ["OLD TOWN TUSTIN FARMERS MARKET", "SATURDAYS 9AM - 1PM", "245 El Camino Real, Tustin, CA 92780", "FRIDAY NIGHT MUNCHIES", "FRIDAYS 6PM TO 10PM", "1301 S Bristol St, Santa Ana, CA 92704", "TUSTIN SUNSET MARKET", "3RD THURSDAYS 5PM TO 8:30PM MAY-SEPT", "245 El Camino Real, Tustin, CA 92780"];
  assert.deepEqual(standsOnPage(ruma, { id: "ruma-latte", brand: "Ruma Latte" }, { inBlock: true }).map(pick), [
    ["6", "09:00", "13:00", "Old Town Tustin Farmers Market", "245 El Camino Real", "Tustin", "CA"],
    ["5", "18:00", "22:00", "Friday Night Munchies", "1301 S Bristol St", "Santa Ana", "CA"]]);
  assert.deepEqual(standsOnPage(["Come say hi and grab a cup!", "Tyler Galleria Farmer’s Market", "When: every Sunday at 8:30 am - 1 pm", "Where: Galleria at Tyler (Tyler Mall) parking lot located next to Barnes & Noble", "Location : Galleria at Tyler, 3485 Tyler St, Riverside, CA 92503"], { id: "clover", brand: "Clover Coffee Club" }).map(pick),
    [["0", "08:30", "13:00", "Tyler Galleria Farmer’s Market", "3485 Tyler St", "Riverside", "CA"]]);
  // Central Matcha: Sundays are one place; Saturdays name two with no hours (they alternate), so neither is written.
  assert.deepEqual(standsOnPage(["Saturday - Barton Creek Farmers Market 2901 S Capital of Texas Hwy, Austin, TX 78746", "Saturday - Texas Farmers' Market at Bell 200 S Bell Blvd, Cedar Park, TX 78613", "Sunday - Texas Farmers' Market at Mueller 2006 Philomena St, Austin, TX 78723"], { id: "central-matcha", brand: "Central Matcha", home_city: "Austin", home_state: "TX" }, { inBlock: true }).map(pick),
    [["0", null, null, "Texas Farmers' Market at Mueller", "2006 Philomena St", "Austin", "TX"]]);
  const la = { id: "x", brand: "X", home_city: "Los Angeles", home_state: "CA" };
  assert.deepEqual(standsOnPage(["Saturdays 9am to 1pm at Mar Vista Farmers Market"], la, { inBlock: true }).map(pick), [["6", "09:00", "13:00", "Mar Vista Farmers Market", "", "Los Angeles", "CA"]]);
  assert.deepEqual(standsOnPage(["Every Sunday, Smorgasburg"], la, { inBlock: true }).map(pick), [["0", null, null, "Smorgasburg", "", "Los Angeles", "CA"]]);
  assert.deepEqual(standsOnPage(["Thursdays 4 to 7pm, 540 St Albans Dr"], { id: "l", brand: "Littlefoot", home_city: "Raleigh", home_state: "NC" }, { inBlock: true }).map(pick), [["4", "16:00", "19:00", "", "540 St Albans Dr", "Raleigh", "NC"]]);
});

test("standsOnPage: a shop's own hours, a rule with no place, and a class are not stands", () => {
  const shop = { id: "s", brand: "Shop", kind: "cafe", home_city: "Raleigh", home_state: "NC" };
  assert.deepEqual(standsOnPage(["Visit", "Saturdays 9am-5pm", "234 Fayetteville St, Raleigh, NC 27601"], shop), []);
  assert.deepEqual(standsOnPage(["Saturdays 9am-5pm", "234 Fayetteville St, Raleigh, NC 27601"], drink), [], "outside an events block the venue must name a kind of place");
  assert.deepEqual(standsOnPage(["Every Saturday 9am-1pm", "Order online"], drink, { inBlock: true }), []);
  assert.deepEqual(standsOnPage(["Matcha Making Class", "Every Saturday 9am-1pm", "1 Main St, Austin, TX 78701"], drink, { inBlock: true }), []);
  // Oohmami: the market's page prints its Sundays but does not name the brand; the row needs the brand's own page (roster.js weeklySeries).
});

test("a stand becomes a series row that expands to held dates, is confirmed again while the page prints it, and stops when it does not", async () => {
  const now = new Date("2026-12-24T18:00:00Z");
  const LINES = ["Yorba Linda Farmers Market", "Hours: Every Saturday 9am-1pm", "Address: 5091 Mountain View Ave, Yorba Linda, CA 92886"];
  const [stand] = standsOnPage(LINES, drink);
  const row = seriesRow(stand, drink, "https://drinkmasmatcha.com/location#top", now);
  assert.equal(row.id, "drinkmasmatcha-yorba-linda-farmers-market-sat");
  assert.deepEqual([row.confidence, row.confirmed, row.validated_from, row.tz, row.extend], ["likely", "2026-12-24", "https://drinkmasmatcha.com/location", "America/Los_Angeles", true]);
  assert.deepEqual(occurrences(row, "2026-12-24"), ["2026-12-26", "2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.deepEqual(occurrences({ ...row, weekdays: [5] }, "2026-12-24"), ["2027-01-08", "2027-01-15", "2027-01-22", "2027-01-29"], "never Christmas or New Year's Day");
  // The publish gate is unchanged: a projected date is held.
  assert.ok(seriesItemsOf(row, now, {}).every((i) => i.hold && i.start.endsWith("T09:00") && i.end.endsWith("T13:00")));
  const list = [];
  assert.equal(mergeStands(list, [row], {}).added.length, 1);
  assert.deepEqual(mergeStands(list, [{ ...row }], {}), { added: [], confirmed: [] }, "the same day again changes nothing");
  const later = seriesRow(stand, drink, "https://drinkmasmatcha.com/location", new Date("2027-01-03T18:00:00Z"));
  assert.deepEqual(mergeStands(list, [later], {}).confirmed, [row.id]);
  assert.equal(list.length, 1);
  assert.deepEqual(mergeStands([{ ...row, active: false }], [later], {}), { added: [], confirmed: [] }, "a row a person ended stays ended");
  assert.deepEqual(mergeStands([], [row], { "brand:Drink Mas Matcha": { drop: true } }).added, []);
  // recheck
  const page = (lines) => ({ get: async () => ({ ok: true, text: lines.map((l) => `<p>${l}</p>`).join("") }) });
  await recheckSeries(list, page(LINES), new Date("2027-01-10T18:00:00Z"));
  assert.equal(list[0].confirmed, "2027-01-10");
  await recheckSeries(list, page(["Hours: Every Sunday 9am-1pm", LINES[2]]), new Date("2027-01-20T18:00:00Z"));
  assert.equal(list[0].confirmed, "2027-01-10", "the line is gone: not confirmed");
  assert.equal(limitOf(list[0], "2027-02-08"), null, "and 28 days later it makes no dates");
});
