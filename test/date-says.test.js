// A date a brand's post prints that is not a pop-up, and a pop-up the post cancels (ingest/lib/date-says.js). The texts are real captions.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { notAPopupDate } from "../ingest/lib/date-says.js";
import { applyCityOverrides, keepEvent } from "../ingest/lib/write.js";

const row = (source_text, validated_quote) => ({ extracted_by: "rule", source_text, validated_quote });
const says = (t, q) => notAPopupDate(row(t, q));

test("dates that are not a pop-up", () => {
  assert.equal(says("We are open normal business hours tomorrow, New Year's Day from 6am-6pm. Thank you to our vendors", "tomorrow"), "shop hours");
  assert.equal(says("Holiday Hours - Christmas Eve (12/24): 9:00 AM – 4:00 PM - New Year’s Eve (12/31): 9:00 AM – 4:00 PM - New Year’s Day (01/01): 9:00 AM – 4:00 PM", "01/01"), "shop hours");
  assert.equal(says("winner will be announced saturday, 1/2 at 9pm cst on our story!", "1/2"), "a winner is drawn that day");
  assert.equal(says("Tickets drop January 1st at 10 AM. 🗓️ February 20, 2027 📍 Wall Street Plaza", "January 1st"), "tickets go on sale that day");
  assert.equal(says("First restock of 2027 will be 1/1/27 10am EST", "1/1/27"), "an online restock");
  assert.equal(says("All orders placed between December 18–31 will be shipped on January 3rd.", "January 3rd"), "orders ship that day");
  assert.equal(says("before we take a winter break from 12/20-1/1", "12/20-1/1"), "a break or a closure");
  assert.equal(says("Part-time, mostly Saturday and Sunday, with weekday shifts too. Shifts are between 11:30 AM and 8:15 PM. $14 an hour No experience needed.", "Saturday"), "a job ad");
  assert.equal(says("We are cancelling Sundays’ 01/03 pop-up due to the storm.", "01/03"), "the post cancels it");
  assert.equal(says("*NOTICE FOR JAN 2ND* We will not have service at Uptown Yard tomorrow due to illness hitting some of us this week", "JAN 2ND"), "the post cancels it");
  assert.equal(says("Also joining the winter lineup: Raspberry Matcha Available starting January 2nd. See you at TAZA.", "January 2nd"), "a new menu starts that day");
});

test("real stops in the same kind of post stay", () => {
  const giveaway = "(Winner will be chosen on Jan 7th & Prize can be redeemed my 01/16 Pop-Up indyclover_plano )";
  assert.equal(says(giveaway, "Jan 7th"), "a winner is drawn that day");
  assert.equal(says(giveaway, "01/16"), null);
  assert.equal(says("Tickets drop January 1st at 10 AM. 🗓️ February 20, 2027 📍 Wall Street Plaza", "February 20, 2027"), null);
  assert.equal(says("Stop by the booth Christmas Eve from 10 AM to 4 PM and normal hours on Saturday and Sunday at the market", "Saturday"), null);
  assert.equal(says("DEC 24 Christmas Eve 11AM - 6PM DEC 25 Christmas Day CLOSED DEC 31 New Year's Eve 11AM - 9PM Saturdays, Dec 26 & Jan 2 MAI BESTIE MAI SOURDOUGH JOURNEY", "Jan 2"), null);
  assert.equal(says("The 1/3 market is cancelled, so our pop-up moved to 1/10 at the same place", "1/10"), null);
  assert.equal(says("Jan 3: 10am-12pm @shopblackbirdcollection", "Jan 3"), null);
  assert.equal(says("We will be at the market Jan 3, see you there", "Jan 3"), null);
  assert.equal(says("We’re closed Jan 2. Pop-up Jan 2 at Casa Lagree", "Jan 2"), null, "one clean mention keeps the row");
});

test("a hand entry or a finder listing is never judged", () => {
  assert.equal(notAPopupDate({ extracted_by: "sweep", source_text: "Tickets drop January 1st", validated_quote: "January 1st" }), null);
});

test("Kettl's Los Angeles classes are not listed in New York", () => {
  const e = { id: "x1", source_id: "kettl", brand: "Kettl", title: "Kettl class", start: "2027-01-10T10:00:00-05:00", city: "New York", state: "NY", country: "US", source_url: "https://kettl.co/products/class-los-angeles-an-introduction-to-matcha" };
  assert.equal(keepEvent(e), false);
  assert.equal(keepEvent({ ...e, city: "Los Angeles", state: "CA" }), true);
});

test("a correction with a street and a point moves the pin, not only the city name", () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ov-")), "overrides.json");
  fs.writeFileSync(p, JSON.stringify({ a: { city: "Kansas City", state: "MO", address: "122 Southwest Blvd", lat: 39.09, lng: -94.58 }, b: { city: "Boston", state: "MA" } }));
  const { events: [a, b], renamed } = applyCityOverrides([{ id: "a", city: "Kansas City", state: "MO", address: "", lat: 39.12, lng: -94.55, approx: true, geocode_source: "none" }, { id: "b", city: "Boston", state: "MA", address: "1 A St", lat: 1, lng: 2, approx: false }], p);
  assert.deepEqual([a.address, a.lat, a.lng, a.approx, a.geocode_source], ["122 Southwest Blvd", 39.09, -94.58, false, "manual"]);
  assert.deepEqual([b.address, b.lat, renamed], ["1 A St", 1, 1]);
});
