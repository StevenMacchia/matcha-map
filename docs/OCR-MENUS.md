# Reading flyers and menu pictures (local OCR)

Steven, 2026-12-01: with only validated events on the map, find more of them and read "the OCR data behind the picture of the pop ups to get their menus"; customers want to know the menu. OCR of a post's picture is one of the three validations his rule allows (caption, OCR, event finder). This lane (ocr-menus, branch `claude/ocr-menus-430a09`) builds the reader and measures it.

## The reader (`ingest/lib/ocr.js`)

- Engine: [tesseract.js](https://github.com/naptha/tesseract.js) 7 (WASM, runs in the Node process) with the English data shipped in `@tesseract.js-data/eng` (`4.0.0_best_int`). No network call loads it, no cloud OCR, no model call of any kind; the daily run stays model-free. `sharp` (now a direct dependency; it already came with wrangler) prepares the picture.
- Pictures are read in memory and never written to disk or shown. Only lines that pass the checks below are kept.
- Page segmentation mode 11 (sparse text). On Saikō's poster the default mode merged its two columns and moved prices to the wrong rows; mode 11 read every name at 93 to 96%.
- Each picture is flattened onto white, scaled to at least 2000 px wide and at most 8 megapixels (Kyo Matcha's 6000 px boards took 35 to 98 s at full size; now about 3 s), then read in one or more passes:
  - `grey`: greyscale, contrast stretched. Most menus.
  - `blue`: the blue channel alone. Yellow or white type on green and white type in a black pill, which grey loses: Mochi & Matcha Fest's "SATURDAY, DECEMBER 5, 2026" and Gifts of Grace's "SATURDAY DECEMBER 5TH" read only this way.
  - `invert`: grey turned negative, for light type on a dark ground.
  Menus run `grey`, then `blue` only when grey gives no menu worth showing; flyers run `grey`, `blue`, `invert` and stop at the first pass that reads a date. Dates are read pass by pass and joined (a merged reading lost the Mochi & Matcha Fest row once).
- One picture may take at most 30 s; the worker is restarted after a timeout. A picture over 8 MB or 60 megapixels is not read.

### The strict checks (what is kept)

- **Dates** (`datesFromReading`): only explicit dates (a month and day, or `12/6`) that the extractor's own `findDates` parses, from rows read at 80% or better whose date words were read at 70% or better. When the row also prints a weekday, the date must fall on it, or the row is dropped: a misread digit nearly always breaks that ("SATURDAY, DECEMBER 6, 2026" is refused because December 6 is a Sunday). Relative words on a picture ("this Saturday") are never used. Before reading, the reader's usual slips next to a month name are fixed and nothing else: "December ist" to "December 1st", "Dec l2" to "Dec 12", "Dec 1O" to "Dec 10", "2O26" to "2026".
- **Prices** (`PRICE_RE`, `normPrice`): `$8`, `$8.50`, `8.50`, `7.5`, `+1.5`, `+.75`, `2,9€`, `4€`. A bare whole number is not a price (sizes, ounces, a dropped superscript cent: Matcha House's "7.50" reads "7") unless a dot leader points at it (`LATTE ...... 7`); nothing followed by oz, g, ml or %. The currency printed is kept (€ stays €). A price over five times the menu's median, or under a fifth of it (add-ons aside), is dropped as a misread ("7,7 €" read "77 €").
- **Item names** (`nameOf`): Title Case or capitals, real-looking words (a vowel, no digits, no case flips like "OacMilk", no run of five consonants unless it is a menu word), not a heading ("ICED MATCHA LATTES", "SIGNATURE DRINKS"), not a description or an aside ("milk of choice, ...", "Starting at", "Choice of", "Available in", a list of milks, a line with a colon), not ending on "with" or "and". Decoration the reader turned into letters ("ee", "(YY)", "1 J") is cut from the ends. A short lower-case line counts only when it is set at least 1.3 times bigger than the body text and is a menu word (Jin Jin's "matcha latte").
- **Layout** (`menuFromReading`):
  - A line is cut at each price; the text before a price is that price's name. Prices with only size marks between them stay together ("M $5.50 L $6.00" is "$5.50 / $6.00"). "starting at $7.75" is "from $7.75".
  - Two stacked lines in one column of the same type size are one name ("Classic Cowgirl" / "Matcha Latte"), unless the first already ends in a drink or food noun or three or more lines are stacked that tight (a list).
  - Type size is measured from the top of a line to its baseline (box heights swing with descenders: "Cowgirl" 51 px, "Matcha Latte" 36 px). Smaller type right under a name is its description; a line printed three or more times is a description ("Iced Ceremonial Matcha" under six drinks); type over 1.6 times the median name size is a title and is not an item.
  - A name with no price on its line takes the nearest free price on its row or up to five of its line heights below, never across another name, never from a column to its left, never from under another name. A one-word name only takes a price on its own row (Zen Cha's headings "Purposeful", "Minimal" sit over rows of prices). Prices found on another row are kept only when the menu sets them at the same offset every time; otherwise those names keep no price.
  - Without a price a name stays only when it is two words or more, a menu word, read at 88% or better, not a collab credit ("PAVLO x MATCHA HOUSE"), and not ending in an ingredient ("Pumpkin Pie Syrup").
- **A menu worth showing** (`judgeMenu`): three items or more, items read at 88% on average, and at least one matcha, tea or latte item. Below 88% it is held for a person (`review`), not shown.

## Accuracy (rung 1, 2026-12-01)

`npm run ocr:accuracy` reads every picture in `test/fixtures/ocr/graded-2026-12-01.json` (what each one prints, read by eye from the brand's own site or the event finder that lists it) at the pipeline's settings and scores it. Menus: an item is right when its name is a printed name, partial when it is part of one ("Coconut Oolong" for "Coconut Oolong Tea"), wrong otherwise; a price is right when every value it gives is printed for that item.

### Menus (14 pictures from 11 brands' own sites)

| Picture | Shown | Items read | Right | Part of a name | Wrong | Prices read | Right | Wrong | Printed items found | s |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| saiko | yes | 11 | 11 | 0 | 0 | 2 | 2 | 0 | 11 of 15 | 3.8 |
| matchahouse | yes | 12 | 12 | 0 | 0 | 4 | 4 | 0 | 12 of 12 | 2.9 |
| maison-matcha | yes | 23 | 23 | 0 | 0 | 14 | 13 | 1 | 23 of 35 | 2.0 |
| tsujiri-calgary | yes | 13 | 12 | 1 | 0 | 0 | 0 | 0 | 12 of 40 | 3.2 |
| matcha-darlin-1 | yes | 8 | 6 | 2 | 0 | 4 | 4 | 0 | 6 of 8 | 3.5 |
| matcha-darlin-2 | yes | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 3 of 5 | 3.7 |
| zen-cha | no (0 items pass the check) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 of 9 | 6.3 |
| daily-whisk-1 | yes | 4 | 4 | 0 | 0 | 4 | 4 | 0 | 4 of 8 | 5.6 |
| daily-whisk-2 | yes | 6 | 4 | 0 | 2 | 4 | 4 | 0 | 4 of 8 | 6.2 |
| maiko-atl-cold | yes | 22 | 21 | 0 | 1 | 7 | 4 | 3 | 21 of 37 | 6.0 |
| maiko-atl-hot | yes | 5 | 5 | 0 | 0 | 4 | 4 | 0 | 5 of 16 | 2.8 |
| gotcha-matcha | yes | 26 | 26 | 0 | 0 | 12 | 12 | 0 | 26 of 57 | 10.1 |
| magick-matcha | yes | 5 | 5 | 0 | 0 | 0 | 0 | 0 | 5 of 15 | 4.6 |
| jin-jin-matcha | yes | 16 | 12 | 3 | 1 | 3 | 2 | 1 | 12 of 25 | 7.2 |
| **all** | 13 of 14 | 154 | 144 | 6 | 4 | 58 | 53 | 5 | 144 of 290 | |

Wrong or partial names: Sesame Latte (part) (tsujiri-calgary); Banana Bread (part) (matcha-darlin-1); Matcha Latte (part) (matcha-darlin-1); Haleiwa Salted (daily-whisk-2); Kuro Goma or Black Sesame (daily-whisk-2); Exira Shot of Matcha (maiko-atl-cold); Coconut Oolong (part) (jin-jin-matcha); Dark Rose (part) (jin-jin-matcha); Earl Grey Lavender (part) (jin-jin-matcha); ONS Reishi Honey (jin-jin-matcha).

Wrong prices: Extra Leche Vegetal €2 (maison-matcha); Matcha Tea $5 / $6 (maiko-atl-cold); Brown Sugar Milk with Crystal Boba $6.00 (maiko-atl-cold); Exira Shot of Matcha $2.00 (maiko-atl-cold); ONS Reishi Honey $2 (jin-jin-matcha).

Of the item names shown, 144 of 154 are right (93.5%); 6 more are part of a two-line name read as one line, 4 are wrong. Of the prices shown, 53 of 58 are right (91%); three are real misreads on Matcha Cafe Maiko's dense board, where every drink has an M and an L price, and two ride on a wrong name. Half the printed items are found (144 of 290): the reader keeps what it can check and drops the rest, and the misses are mostly prices it will not pair (small type, columns it cannot tell apart) and names that fail the word check. Zen Cha's board (lower-case serif names under spaced headings, prices above the names) gives nothing that passes, so it is not shown. Maison Matcha's menu is in euros and stays in euros.

### Flyers (38 pictures: 11 from event finders, 27 from brands' and hosts' own event pages)

The 11 event-finder pictures are the non-Meta pictures of events already on the map (Eventbrite, allevents, a shop's own pop-up page); 3 of them print a date, the rest are photos. The 27 site pictures are the 11 on which the reader found a date in a scan of 160 pictures on 733 brand and host event pages (`data/sources.json`, `data/hosts.json`), plus a sample of 16 on which it found none (one of those prints six dates in small type; 15 print none).

| | Count |
|---|--:|
| Dates printed | 25 (on 15 pictures) |
| Dates read | 17 |
| Right | 17 |
| Wrong | 0 |
| Pictures that print no date and got one | 0 of 23 |

All three passes matter: Ponderosa's "Tuesday, December 1st" (read "December ist" and fixed) and the Village District flyers read in the grey pass, Gifts of Grace's white-on-black "SATURDAY DECEMBER 5TH" only in the blue pass, Mochi & Matcha Fest's yellow-on-green date only in blue after grey and invert. Missed: Boxyard's "December 3, 10 and 17" gives only the 3rd (the extractor's date grammar reads "Month D" and not "D and D" after it; not an OCR miss) and Public Space Lab's six dates in small type. A flyer takes 3.7 s on average (grey alone about 1.5 s, all three passes 5 to 19 s).

What this means for the pipeline: a date the reader returns has been right every time it was checked (17 of 17, every one whose row printed a weekday agreed with it), so `raw.validation = "ocr"` can carry a date; about a third of printed dates are not read, so OCR adds dates and never replaces a caption's date.


## Post pictures inside the watch's Graph read (rung 2)

Code: `createPostOcr` and `postOcrReason` in `ingest/lib/ocr.js`, called from `ingest/adapters/instagram-graph.js` `fetch` after the business_discovery answer is mapped. Tests: `test/ocr-posts.test.js`.

- Only the full read (`MEDIA_FULL`, 25 posts with `media_url` and `thumbnail_url`) is used; the light read carries no picture fields and is never read. The Graph request, its fields, the planner, the pacing and the usage logic are unchanged: the picture is fetched from the `media_url` that answer already carries (a CDN address, not a Graph call), read in memory, and dropped. The test counts requests: one Graph call per account, as before.
- A post's picture is read when the post is 30 days old or less, has a picture, its caption names no explicit date (a month and day or `12/6`; "this Saturday" does not count), the caption reads as a pop-up or points at the picture (`FLYER_HINT`: pop-up, market, booth, find us, see you at, details on the flyer, save the date, this weekend, ...) and is not a recap (`RECAP`: thank you for coming, yesterday, last weekend, ...). Newest first.
- Caps per watch run: 15 pictures, 120 s of download and reading together, 3 pictures per account. A flyer takes 3.7 s on average (grey 0.5 to 2 s, all three passes up to 19 s), so a full run of reads adds about a minute to the hourly run. The reader is opened on the first picture and closed 4 s after the last one. `WATCH_OCR=0` turns the step off.
- When a date passes the checks, the item gets `raw.ocr_text` (the rows read at 80% or better, date rows from any pass included, digit slips fixed), `raw.validation = "ocr"` and `raw.ocr = { dates: ["YYYY-MM-DD"], rows, weekday, passes }` (for the log and the review queue; the years of year-less dates follow the post's day, like the extractor). Nothing is set when no date passes. The validation-gate lane reads `raw.validation` and `raw.ocr_text` and writes `validated_by: "ocr"`; this lane does not write event fields.
- Counts for the run log are on `ctx.postOcr.stats` (`considered`, `read`, `dated`, `failed`, `capped`, `unavailable`, `ms`). `ingest/watch.js` does not print them yet.
- A checkout without `tesseract.js` installed (main before `npm install`) counts the posts as `unavailable` and reads nothing; the import of `ingest/lib/ocr.js` itself needs no OCR package.

Fixture: `test/fixtures/ocr/slc-matcha-event-date.jpg`, a 640 px crop (date, goods, place) of the "SLC Matcha Event" flyer Long An Market and Yummy Tummy published on their own events page (wanyenslc.com/events), not a Meta picture. Through the adapter with a recorded Graph answer it gives `ocr_text` "August 9th, 2026 / Matcha - Foods - Bakery - Jewelry - Local goods / Long An Market / 125W 7200S. Midvale. UT 84047" and `ocr.dates ["2026-08-09"]` in one grey pass (0.5 s).

Not run from this worktree: no watch, no Graph call. The first real numbers (posts considered, read, dated per run) come from the main checkout's hourly run once `npm install` has put tesseract.js there.
