// ingest/lib/ocr.js: the strict checks on what the reader returns (no picture needed here; test/ocr-fixture.test.js reads a real one).
import test from "node:test";
import assert from "node:assert/strict";
import { priceShape, normPrice, nameOf, wordOk, menuFromReading, judgeMenu, datesFromReading, fixDigits, trustedText, rowsOf, bestImageUrl, mergeReadings } from "../ingest/lib/ocr.js";

// A line as shapeReading makes it. size is the type size (top to baseline).
const line = (text, x0, y0, { conf = 95, size = 30, w = 12 * text.length, wconf = null } = {}) => ({
  text, conf, size, box: { x0, y0, x1: x0 + w, y1: y0 + Math.round(size * 1.2) },
  words: text.split(" ").map((t) => ({ text: t, conf: wconf ?? conf })),
});
const reading = (lines) => ({ lines, rows: rowsOf(lines), conf: 90 });

test("prices: shapes menus print, not sizes or bare numbers", () => {
  for (const s of ["$8", "$8.50", "8.50", "7.5", "+1.5", "+.75", "+$1.00", "2,9€", "4€"]) assert.ok(priceShape(s), s);
  for (const s of ["16oz", "12 oz", "4g", "7", "2026", "50%", "10.5 oz"]) assert.ok(!priceShape(s), s);
  assert.equal(normPrice("7.5"), "$7.50");
  assert.equal(normPrice("+.75"), "+$0.75");
  assert.equal(normPrice("2,9€"), "€2.90");
  assert.equal(normPrice("4", "€"), "€4");
  assert.equal(normPrice("$0"), null);
});

test("names: title case or capitals, real words, not descriptions, headings or asides", () => {
  assert.equal(nameOf("CLASSIC MATCHA LATTE"), "CLASSIC MATCHA LATTE");
  assert.equal(nameOf("” CLASSIC MATCHA LATTE ee"), "CLASSIC MATCHA LATTE"); // decoration glyphs at the ends are dropped
  assert.equal(nameOf("BROWN SUGAR HOT MATCHA LATTE (YY)"), "BROWN SUGAR HOT MATCHA LATTE");
  assert.equal(nameOf("Matcha Cold Foam iced"), "Matcha Cold Foam");
  assert.equal(nameOf("milk of choice, house-made simple syrup"), null);
  assert.equal(nameOf("ICED MATCHA LATTES"), null); // a heading
  assert.equal(nameOf("Starting at"), null);
  assert.equal(nameOf("Choice of"), null);
  assert.equal(nameOf("Oat Soy Macadamia Nut Almond Coconut"), null);
  assert.equal(nameOf("Milk: Organic Whole Milk"), null);
  assert.equal(nameOf("OacMilk Latte"), null);
  assert.ok(!wordOk("Rlkdjf"));
  assert.equal(nameOf("matcha latte"), null);
  assert.equal(nameOf("matcha latte", { lower: true }), "Matcha Latte"); // set bigger than the body text
});

test("menu: a name takes the price on its line or the one just under it, sizes stay together", () => {
  const r = reading([
    line("CLASSIC MATCHA LATTE", 50, 100),
    line("milk of choice, house-made simple syrup", 50, 140, { size: 20 }),
    line("$8.00", 700, 125, { w: 80 }),
    line("STRAWBERRY MATCHA LATTE", 50, 220),
    line("milk of choice, strawberry purée", 50, 260, { size: 20 }),
    line("$8.50", 700, 245, { w: 80 }),
    line("Matcha Tea M $5.50 L $6.00", 50, 340),
    line("Hojicha Latte ........ 7", 50, 400),
    line("Matcha Lemonade", 50, 460),
    line("starting at $7.75", 50, 500, { size: 20 }),
  ]);
  const m = menuFromReading(r);
  const by = Object.fromEntries(m.items.map((x) => [x.name, x.price]));
  assert.equal(by["Classic Matcha Latte"], "$8.00");
  assert.equal(by["Strawberry Matcha Latte"], "$8.50");
  assert.equal(by["Matcha Tea"], "$5.50 / $6.00");
  assert.equal(by["Hojicha Latte"], "$7");
  assert.equal(by["Matcha Lemonade"], "from $7.75");
  assert.ok(judgeMenu(m).ok);
});

test("menu: two stacked lines are one name; repeated lines and smaller type under a name are descriptions", () => {
  const r = reading([
    line("Classic Cowgirl", 50, 100, { size: 36 }),
    line("Matcha Latte", 50, 150, { size: 36 }),
    line("Iced Ceremonial Matcha", 50, 200, { size: 26 }),
    line("$7.95", 50, 280, { size: 36, w: 80 }),
    line("Golden Cowgirl", 600, 100, { size: 36 }),
    line("Matcha Latte", 600, 150, { size: 36 }),
    line("Iced Ceremonial Matcha", 600, 200, { size: 26 }),
    line("$7.95", 600, 280, { size: 36, w: 80 }),
    line("Mango Sunset", 50, 400, { size: 36 }),
    line("Matcha Latte", 50, 450, { size: 36 }),
    line("Iced Ceremonial Matcha", 50, 500, { size: 26 }),
    line("$7.95", 50, 580, { size: 36, w: 80 }),
  ]);
  const names = menuFromReading(r).items.map((x) => `${x.name} ${x.price}`);
  assert.deepEqual(names, ["Classic Cowgirl Matcha Latte $7.95", "Golden Cowgirl Matcha Latte $7.95", "Mango Sunset Matcha Latte $7.95"]);
});

test("menu: a price under another column's name is not taken; one-word headings take no price from the row under them", () => {
  const r = reading([
    line("PINK DREAM", 50, 400, { size: 60 }),
    line("COLD BREW", 600, 300, { size: 60 }),
    line("12 oz: $5 16 oz: $6", 600, 410, { size: 30 }),
    line("PURPOSEFUL", 50, 700, { size: 30 }),
    line("9.5", 120, 760, { size: 30, w: 40 }),
  ]);
  const m = menuFromReading(r);
  assert.equal(m.items.find((x) => x.name === "Pink Dream"), undefined); // no price, no vocabulary word: dropped
  assert.equal(m.items.find((x) => x.name === "Purposeful"), undefined);
});

test("menu: low confidence is held for a person, too few items is not a menu", () => {
  assert.deepEqual(judgeMenu({ items: [{ name: "Matcha Latte" }], conf: 95 }).ok, false);
  const j = judgeMenu({ items: [{ name: "Matcha Latte" }, { name: "Hojicha Latte" }, { name: "Yuzu Tea" }], conf: 80 });
  assert.equal(j.ok, false);
  assert.equal(j.review, true);
});

test("dates: explicit dates only, the printed weekday must agree, reader slips by a month name are fixed", () => {
  const ref = { y: 2026, mo: 11, d: 20 };
  assert.equal(fixDigits("Tuesday, December ist at 5:00pm"), "Tuesday, December 1st at 5:00pm");
  assert.equal(fixDigits("Dec l2"), "Dec 12");
  assert.equal(fixDigits("Dec 1O, 2O26"), "Dec 10, 2026");
  const ok = datesFromReading(reading([line("SATURDAY, DECEMBER 5, 2026", 50, 100)]), ref);
  assert.equal(ok.length, 1);
  assert.deepEqual(ok[0].dates.map((d) => `${d.y}-${d.mo}-${d.d}`), ["2026-12-5"]);
  assert.equal(ok[0].weekday, true);
  // December 6 2026 is a Sunday: a "6" read for a "5" breaks the weekday, the row is not used.
  assert.equal(datesFromReading(reading([line("SATURDAY, DECEMBER 6, 2026", 50, 100)]), ref).length, 0);
  // A relative day on a picture is never a date.
  assert.equal(datesFromReading(reading([line("this Saturday at the market", 50, 100)]), ref).length, 0);
  // Low confidence date words are not used.
  assert.equal(datesFromReading(reading([line("DECEMBER 5", 50, 100, { conf: 90, wconf: 55 })]), ref).length, 0);
  assert.equal(datesFromReading(reading([line("DECEMBER 5", 50, 100, { conf: 60 })]), ref).length, 0);
});

test("dates from several passes are joined; the trusted text carries the date row", () => {
  const ref = { y: 2026, mo: 11, d: 20 };
  const grey = reading([line("SATURDAY, D ( 1 LD RS, 2026", 50, 100, { conf: 60 }), line("Mochi Matcha Fest", 50, 40)]);
  const blue = reading([line("SATURDAY, DECEMBER 5, 2026", 50, 100, { conf: 87 })]);
  const merged = { ...mergeReadings([grey, blue]), byPass: [grey, blue] };
  assert.equal(datesFromReading(merged, ref).length, 1);
  assert.match(trustedText(merged, 80, ref), /DECEMBER 5, 2026/);
  assert.doesNotMatch(trustedText(merged, 80, ref), /LD RS/);
});

test("picture urls: the biggest useful copy", () => {
  assert.equal(bestImageUrl("https://images.squarespace-cdn.com/content/v1/a/b/menu.png?format=300w"), "https://images.squarespace-cdn.com/content/v1/a/b/menu.png?format=1500w");
  assert.equal(bestImageUrl("https://static.wixstatic.com/media/27eac3_abc~mv2.png/v1/fill/w_147,h_80/x.png"), "https://static.wixstatic.com/media/27eac3_abc~mv2.png/v1/fit/w_2000,h_2000,q_90/27eac3_abc.png");
  assert.equal(bestImageUrl("https://x.com/cdn/shop/files/m.jpg?v=1&width=300"), "https://x.com/cdn/shop/files/m.jpg?v=1&width=1600");
});

test("dates: a printed year far from the post's is a misread", () => {
  const ref = { y: 2026, mo: 11, d: 20 };
  assert.equal(datesFromReading(reading([line("SATURDAY, DECEMBER 5, 2086", 50, 100)]), ref).length, 0);
  assert.equal(datesFromReading(reading([line("DECEMBER 5, 2027", 50, 100)]), ref).length, 1);
});
