// Composed test flyers for the OCR field readers (ocr-yield lane, 2026-12-05): plain type on a plain ground, in the layouts pop-up flyers use
// (a date line, a time line, an "@ venue" line, a street line, a list of dates, a carousel "dates" slide, light type on a dark ground, a
// flourish beside the date, a deadline, a relative day). Made here so no real Instagram picture is ever in the repo. Every brand, venue and
// street below is made up. Run `node tools/ocr-flyer-fixtures.js` to write test/fixtures/ocr/flyers/*.png again; the expected fields are in
// test/fixtures/ocr/flyers/expected.json and are checked by test/ocr-flyers.test.js.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const sharp = require("sharp");

const OUT = "test/fixtures/ocr/flyers";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// lines: [text, size, {weight, fill, gap}] drawn centred from the top.
function svg({ w = 1080, h = 1080, bg = "#f4efe4", fill = "#1f3d2b", lines, font = "Arial, Helvetica, sans-serif", extra = "" }) {
  let y = 0;
  const parts = lines.map(([t, size, o = {}]) => { y += (o.gap ?? 0.55 * size) + size; return `<text x="${o.x ?? w / 2}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${o.weight || 700}" fill="${o.fill || fill}" text-anchor="${o.anchor || "middle"}">${esc(t)}</text>`; });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>${extra}${parts.join("")}</svg>`;
}
const flourish = (x, y, r = 22) => `<g fill="#b5651d">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="${x + Math.cos((a * Math.PI) / 180) * r}" cy="${y + Math.sin((a * Math.PI) / 180) * r}" rx="${r * 0.6}" ry="${r * 0.35}" transform="rotate(${a} ${x + Math.cos((a * Math.PI) / 180) * r} ${y + Math.sin((a * Math.PI) / 180) * r})"/>`).join("")}</g>`;

export const FLYERS = {
  // 1. The common one: name, date, time, "@ venue", street, city.
  "date-time-venue-street": { lines: [["KUMO WHISK", 96, { gap: 120 }], ["MATCHA POP-UP", 64], ["SATURDAY, DEC 12", 72, { gap: 110 }], ["11AM - 3PM", 64], ["@ BLUE HERON COFFEE", 56, { gap: 100 }], ["1201 E MAIN ST", 48], ["DURHAM, NC 27701", 48]] },
  // 2. A two-day list and a time with no am/pm ("10-2").
  "date-list-bare-time": { lines: [["MOSS & MILK MATCHA", 72, { gap: 140 }], ["DEC 12 & 13", 96, { gap: 120 }], ["10-2", 80], ["AT THE GREEN FERN MARKET", 52, { gap: 110 }], ["Raleigh, NC", 52]] },
  // 3. A numeric range across one month, and a weekday pair.
  "numeric-range": { lines: [["HOLIDAY MATCHA BAR", 72, { gap: 140 }], ["SAT + SUN", 72, { gap: 110 }], ["12/12-12/13", 96], ["9AM - 1PM", 64, { gap: 90 }], ["LOCATION: CEDAR HALL", 52, { gap: 110 }], ["44 OAK AVE, CARY, NC 27511", 44]] },
  // 4. Two days set side by side with a bar.
  "weekday-bar": { lines: [["WEEKEND POP-UP", 72, { gap: 140 }], ["SAT DEC 12 | SUN DEC 13", 64, { gap: 120 }], ["12PM - 5PM", 64], ["@ RIVERSIDE PLAZA", 56, { gap: 110 }]] },
  // 5. A carousel "dates" slide: a schedule, one date and one place a row.
  "carousel-schedule": { lines: [["DECEMBER POP-UPS", 80, { gap: 120 }], ["12/12  KINGFISHER CAFE", 52, { gap: 90 }], ["210 W MAIN ST, CARRBORO, NC", 36], ["12/19  OAK STREET MARKET", 52, { gap: 90 }], ["15 OAK ST, DURHAM, NC", 36], ["12/20  THE YARD", 52, { gap: 90 }], ["800 N MANGUM ST, DURHAM, NC", 36]] },
  // 6. A flourish on both sides of the date: the confidence rule keeps the date.
  "flourish-date": { lines: [["SEE YOU THERE", 64, { gap: 150 }], ["SAT DEC 12", 110, { gap: 140 }], ["10AM - 2PM", 64, { gap: 100 }], ["@ MAPLE ROOM", 60, { gap: 110 }]], extra: flourish(105, 420, 28) + flourish(975, 420, 28) + flourish(150, 120, 18) + flourish(930, 120, 18) },
  // 7. A deadline, not a pop-up day.
  "deadline": { lines: [["HOLIDAY MATCHA KITS", 72, { gap: 150 }], ["PRE-ORDERS CLOSE 12/10", 64, { gap: 120 }], ["LINK IN BIO", 56, { gap: 110 }]] },
  // 8. A relative day: only the post's own day can fix it.
  "relative-day": { lines: [["THIS SATURDAY", 96, { gap: 160 }], ["MATCHA + MOCHI", 64, { gap: 110 }], ["@ HARBOR HALL", 64, { gap: 110 }], ["11AM - 4PM", 56]] },
  // 9. The venue's name over its street, no lead word.
  "venue-above-street": { lines: [["SUNDAY, DEC 13", 80, { gap: 150 }], ["1PM - 5PM", 64, { gap: 100 }], ["Kingfisher Cafe", 64, { gap: 130, weight: 400 }], ["210 W Main St", 52, { weight: 400 }], ["Carrboro, NC 27510", 52, { weight: 400 }]] },
  // 10. Light type on a dark ground.
  "light-on-dark": { bg: "#183324", fill: "#f7e9c6", lines: [["MATCHA NIGHT", 96, { gap: 150 }], ["FRIDAY, DEC 18", 72, { gap: 120 }], ["6PM - 9PM", 64], ["@ THE LANTERN ROOM", 56, { gap: 110 }], ["301 W FRANKLIN ST", 48], ["CHAPEL HILL, NC 27516", 48]] },
  // 11. A menu and a note.
  "menu-supplies": { lines: [["SUN DEC 13", 80, { gap: 120 }], ["@ BLUE HERON COFFEE", 52, { gap: 90 }], ["STRAWBERRY MATCHA LATTE", 48, { gap: 100 }], ["UBE MATCHA LATTE", 48], ["HOJICHA LATTE", 48], ["WHILE SUPPLIES LAST", 52, { gap: 110 }]] },
  // 12. A list of days in one month ("Dec 12, 19 and 26").
  "month-list": { lines: [["WINTER MARKET POP-UPS", 64, { gap: 150 }], ["DEC 12, 19 AND 26", 80, { gap: 120 }], ["10AM - 2PM", 64], ["@ PINE STREET MARKET", 56, { gap: 110 }]] },
};

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve("tools/ocr-flyer-fixtures.js")) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, f] of Object.entries(FLYERS)) {
    await sharp(Buffer.from(svg(f))).png({ compressionLevel: 9, palette: true, colours: 16 }).toFile(path.join(OUT, `${name}.png`));
    console.log(name);
  }
}
