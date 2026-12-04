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


### Re-measured with the final parser (after rungs 3 and 4)

Rungs 3 and 4 added rules found on open-web menus (stacked names measured from the baseline, a bulleted line starts a new item, a priced list is one item a row, a price belongs to the item line on its own row, an add-on over three times the median price is a misread). `npm run ocr:accuracy` on the same 52 pictures:

| | Rung 1 | Final |
|---|--:|--:|
| Item names shown, right | 144 of 154 (93.5%) | 143 of 151 (94.7%) |
| Part of a name / wrong | 6 / 4 | 4 / 4 |
| Prices shown, right | 53 of 58 (91%) | 55 of 59 (93.2%) |
| Flyer dates read, right | 17 of 17 | 17 of 17 |
| Flyer dates printed, read | 17 of 25 | 17 of 25 |

Every menu but two is now all right on names and prices: Matcha Cafe Maiko's cold board (3 wrong prices of 7, one misread name, "Exira Shot of Matcha") and Jin Jin (three tea names cut short, one heading read into a name). Matcha Darlin's six two-line names and its add-ons are all right.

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

## Menus at scale from site pictures (rung 3)

Code: `ingest/menus-ocr.js` (`npm run menus:ocr`), tests `test/menus-ocr.test.js`. Output: `data/menus-ocr.json` (every site read, with the outcome, and the menus kept), merged into `data/menus.json` and `site/data/menus.json`; `npm run menus` keeps the merge on its next run (`ingest/menus.js` reads `data/menus-ocr.json` after the text and by-eye menus).

- Sites: every website on a brand (`site/data/brands.json`), a shop row (`data/shops.json`) or a source (`data/sources.json`), by host, social, link-in-bio and ordering hosts out (Instagram, Linktree, Toast, Square Online, DoorDash, ...), and hosts that already have a menu read as text or by eye skipped.
- Per site, through the project fetcher (robots.txt, one request a second a host): the home page; the first same-site link that says menu (else `/menu`); a menu page whose text prints three prices or more is a text menu and left to the text readers. On a picture menu page the pictures are read menu-named first, at most three, 500 px wide or more, in memory only, `grey` then `blue`.
- Kept as `kind: "ocr"` with `source_url` (the menu page), `image_url` (the picture), `read` (the date), `note` "Read from the menu picture on their site; prices can change" and only the items that pass the checks.
- Shown: `judgeMenu` passes (three items or more, read at 88% or better, a matcha, tea or latte item) and the menu looks like one: two in five items priced, or four names or more that end in a drink or food word. A picture of an event listing that names tea ("Tea Lounge Taco Truck Throw" on a downtown site) failed that bar. Held for a person (`review`): read under 88%, no matcha or tea item, or under the bar. The rest are counted only.
- A host that already has a menu read as text (`ingest/menus.js` SITES) or by eye (`data/menus-images.json`) is never overwritten.

### Run of 2026-12-01 (all 2,673 hosts)

The site list: 1,601 brand websites, 4,096 shop websites and 44 source websites, 2,673 hosts after social and ordering hosts and the 11 hosts with a menu already. The first pass at 16 sites at once got HTTP 429 from 372 of them (Cloudflare-fronted platforms limit a burst across their customers' sites, and the fetcher caches the answer); those cached answers were dropped and the 372 read again one at a time with a 1.5 s pause (`--concurrency 1 --pause 1500`), which they all answered.

| Outcome | Hosts |
|---|--:|
| Menu shown (`kind: "ocr"`) | 36 |
| Held for a person (`review`): no matcha, tea or latte item read | 10 |
| Held for a person: few prices and few drink names | 6 |
| Pictures read, no menu passes the checks | 362 |
| No menu page found | 1,511 |
| Menu page is text (three prices or more; left to the text readers) | 394 |
| Menu page has no pictures (most are drawn by script) | 210 |
| No picture 500 px wide or more | 51 |
| Home or menu page not readable (404, 403, DNS, TLS, timeouts) | 81 |
| robots.txt says no | 12 |

The 36 shown menus hold 620 items, 239 with a price. Hosts by row: 15 brand websites, 31 shop websites (some are both).

**How many show a menu now** (`menuForBrand`, the card's own lookup on `site/data/menus.json`):

| | Before | After |
|---|--:|--:|
| Brand cards (`site/data/brands.json`, 1,884 brands) | 9 | 24 |
| Sources (`data/sources.json`, 239) | 4 | 4 |
| Shop rows whose website has a menu (`data/shops.json`, 4,244) | 48 | 91 |

The 15 new brand menus: 40 LBS Coffee + Bar, Balance Me Out, Café du Bliss, Crèma, DABOBA Santee, Fresh Bubble Tea & Juice, Jin Jin Matcha, Magick Matcha, Marimba Cafe, Maro Matcha (Winnipeg), Mia Cane Juicery, NOK108, Phantom Farms, Red Hawks Java House, WELLth.

**Not on shop cards yet.** A shop card reads its menu from the shop data (`s.menu`, written into `data/shops.json` and the site shop files by `npm run menus`), not from `site/data/menus.json`. This lane may write only `site/data/menus.json` under `site/`, so the 43 new shop menus show on shop cards after the next `npm run menus` in the main checkout (which keeps the OCR menus: it merges `data/menus-ocr.json`).

**Open-web accuracy.** Six shown menus checked by eye against their pictures (40 LBS Coffee, Red Hawks Java House, Crèma, Thirstea, Phantom Farms, NOK108): 58 of 64 names right (4 part of a longer name: "Latte" for "Spanish Latte", "Fresa" for "Matcha Fresa"; 2 wrong: a heading, "Sou" for "Soup"), 24 of 25 prices right (Phantom Farms' salads "$11.99" read "$1.99"). Before the last rules on this sample: 27 of 34 names and 14 of 19 prices (40 LBS's "+$2.00" read "+$52.00", Red Hawks' prices taken from the next column).

Command for a rerun: `npm run menus:ocr` reads only hosts not yet in `checked`; `--recheck --hosts a,b` reads named hosts again; `--hosts __none__` only merges.

## A flyer's drinks become the pop-up's menu (rung 4)

Code: `eventMenuFromReading` and the `MENU_ONLY` reason in `ingest/lib/ocr.js` (`createPostOcr`); tests in `test/ocr-posts.test.js`.

- Every post picture the watch reads (rung 2) is also read for drinks. And a post whose caption names its date but points at a menu it does not list ("swipe for the menu", "drinks on the flyer", "this weekend's specials": `MENU_HINT`, with `menuFromText(caption)` empty) has its picture read for the drinks alone (`grey` then `blue`); the date stays the caption's and no `validation` is set.
- The drinks are the item names that pass the menu checks (rung 1), two or more, read at 88% on average, one of them a matcha, tea or drink word; in the event schema's `menu` shape: lower case, at most 8, each at most 40 characters. They go on the raw item as `raw.ocr_menu`. The evidence is the post itself (`raw.source_url`, already in the event's `evidence`); no picture address is added (a Graph `media_url` is Meta-hosted and is never stored by this lane).
- The event's `menu` field is written by the pipeline (`ingest/lib/pipeline.js` `richFields`, the validation-gate lane): it should take `raw.ocr_menu` when the caption gives none. Until it does, `ocr_menu` rides on the raw item unused. The counts are in the watch log line (`... gave the pop-up its drinks`).
- Fixture: `test/fixtures/ocr/matcha-darlin-drinks.jpg`, the drinks block of the menu picture Matcha Darlin' Cafe (Tempe) publishes on matchadarlin.com/menu. Through the adapter, a caption "Pop-up this Saturday Aug 9 at Long An Market! Swipe for the menu" gives `ocr_menu` ["classic cowgirl matcha latte", "basic darlin vanilla matcha", "strawberry matcha dream", "mango sunset matcha latte", "banana bread matcha latte", "golden cowgirl matcha latte"] (all six drinks, each name right) with one Graph call and one picture fetch.
- None of the 173 flyer and event-finder pictures read for rung 1 prints a drink list, so the yield is unknown until the hourly run shows it; brands more often post a separate menu slide, which the "points at a menu" reason covers.

## Round 3: brands with upcoming events, and finder flyers (2026-12-01)

Code: `ingest/menus-events.js` (`npm run menus:events`), tests `test/menus-events.test.js`; `menuFromPage` split out of `ingest/menus-ocr.js` so a menu page or a picture a link points at is read the same way.

### Brand menus

Every brand with an upcoming event (397 events, 176 brands in main's `data/events.json`) and no menu: its website is found from its source row, its brand row (by handle) or the event's links. Only 53 of the 176 have a website on record; the other 123 cannot get a menu on their brand card at all, because the card finds a menu by the brand's website host (`menuForBrand`). Of the 53, none had a menu. Read this round: 4 own sites not read before, and the 15 link-in-bio pages (Linktree, Beacons, lnk.bio, ...: the link that says "menu", then that page or picture); the other 34 own sites had been read in the rung-3 run and give no picture menu. A finder flyer that prints a whole menu would also count for the brand; none did.

Result: no new brand menu. Brand cards with a menu stay at 24. The brands with upcoming events mostly have no website, or a site whose menu is text, script-drawn or not there; their menus live on Instagram, which this lane does not read except through the Graph read (rung 2 and 4).

### Finder flyers

Every upcoming event listed by ma.to or Eventbrite (111): the event's own finder picture and the pictures on its finder page (og:image first, the finder's image hosts only: `img.evbuc.com`, `cdn.evbuc.com`, `mato.s3...`), at most three, read in memory with the flyer passes. ma.to's pictures are copies of the organizer's Instagram post (path `instagram/post-image/`) kept on ma.to's own storage; the map already stores and shows them, and they are read here like any finder picture. Output: `data/menus-events.json` by event id (dates, whether one is the event's day, and the drinks with the picture and finder page as evidence); the event writer (validation-gate, `ingest/lib/write.js`) applies a menu to an event whose menu is empty.

| Finder flyers, 2026-12-01 | Count |
|---|--:|
| Upcoming events listed by ma.to or Eventbrite | 111 |
| Pictures read | 320 |
| Events with a date read off their picture | 37 |
| ... the event's own day among them | 35 |
| ... a different date (both real flyer facts, see below) | 2 |
| Events given a menu from their flyer | 0 |

**Fresh sample of 20, checked by eye** (20 different pictures from this run: both date mismatches, both menu candidates, the year misread, and every other dated picture in turn; none of them in the earlier graded sets): 26 dates printed, 26 read right, 1 wrong extra ("2/05" read next to Kinsco's "12/05/26"), none missed. No picture in the sample prints a pop-up's drink list; the two menus read before the 3-name rule (Dream Tea NYC, product tins) were wrong and are now refused.

The two dates that differ from the event are what the flyers print, not misreads: Maroon's flyer says "Starting August 30, 2026, every other Sunday" (the Dec 6 event is on that schedule), and Wonderful World's Eventbrite listing (May 15, 2027) shows a "10/10" World Mental Health Day flyer. Both are noted for the accuracy-audit lane.

The 37 dated pictures came from Eventbrite (19), ma.to (17, Instagram copies) and allevents (1, the picture an event listed on ma.to also carries). Brands post their drinks on separate menu slides or in captions much more than on the flyer a finder shows, so finder flyers give dates, not menus; the Graph read's menu-slide reason (rung 4) is the better source of event menus.

Two rules came out of this sample: a printed year more than a year before or two after the post's is a misread (a "12/05/26" flyer read as 2086; now dropped), and an event menu needs three names or more (Dream Tea NYC's tin labels "A Custom Tea Blend for Tea Time" gave "tea blend, tea time"; now refused).

## Round 4: hashtag posts and the place a picture prints (2026-12-01)

Code: `hashtagOcrReason`, `placeFromReading` and `PLACE_ONLY` in `ingest/lib/ocr.js`; in `ingest/lib/hashtags.js` the harvest's item path only (after `analyze` makes an item, before `processItems`), plus the reader's setup and close around the tag loop; tag planning, the 30-a-week accounting and `recordYield` are untouched. Tests: `test/ocr-hashtags.test.js`.

- **No Graph call is added.** The harvest's `recent_media` and `top_media` reads already return `media_url`; the picture is fetched from that address, read in memory and dropped. The test runs one harvest with the reader on and one with it off and counts the same Graph calls.
- **Which posts.** Only posts the harvest already keeps as items (a matcha post with a brand and a US place, not a recap). A video post has no picture in hashtag media (no thumbnail field: asking for one fails the whole call), so only photos and carousels (the first picture) are read.
  - Caption names no explicit date: date, place and drinks are read; `raw.validation = "ocr"` and `raw.ocr` only when the date comes from the picture.
  - Caption names a date but its place came from a hashtag or the account's home: the place the picture prints (`PLACE_ONLY`); no validation.
  - Caption names both and points at a menu it does not list: the drinks (`MENU_ONLY`).
- **Caps.** The harvest has its own share: 10 pictures and 60 s a run (`HASHTAG_OCR`), on top of the account reads' 15 and 120 s. `WATCH_OCR=0` or `postOcr: null` turns it off. Its counts come back on the harvest's result as `stats.ocr` (`considered`, `read`, `dated`, `places`, `menus`, ...); `ingest/watch.js` does not print them yet.
- **`raw.ocr_place`** (account posts and hashtag posts alike): when the caption prints no street address, the first trusted row of the picture that is a street address (the extractor's `parseAddress`, on a capitalised copy of an all-caps row), a Utah-style grid address ("125 W 7200 S"), a "City, ST 12345" line, or a venue line led by @, "at", "location:" or "where:"; the row after joins when it carries the city and state, and a row ends at its ZIP. Never a time ("at 5pm"), never a row read under 80%. It is the line as the picture prints it; nothing is looked up.
- Fixture: `test/fixtures/ocr/ponderosa-peppermint-matcha.jpg`, the Ponderosa Joint-Use Library's "Peppermint Matcha Workshop" flyer as allevents.in lists it. Through a whole harvest: `ocr.dates` has 2026-12-01 ("Tuesday, December 1st at 5:00pm"), `ocr_place` "240 E. Orangewood Ave., Anaheim, CA 92802", the same Graph calls as with the reader off.

### The 34 held hashtag rows (validation-gate's list, 2026-12-01)

31 held for no printed date and 3 for no printed place, from 27 posts (some posts made two rows). Read from their shortcodes (an Instagram media id carries its creation time) and their URLs, at 2026-12-02 01:37Z:

| | Posts | Rows |
|---|--:|--:|
| Reels (video: no picture in hashtag media, cannot be read) | 14 | 17 |
| Photo posts (readable) | 13 | 17 |
| ... within `recent_media`'s 24 h window | 1 | 2 |
| ... within 48 h | 8 | 11 |
| ... caption reads like a flyer (a workshop, "December is looking festive at ...", "popping up at Matcha Fest", "we are back on December 5th at ...") | 8 | 11 |

So on the next harvest of their tags, 1 post (Matcha House, 2 rows) is surely in the window; the others come back only if `top_media` still carries them. The step's real yield is ahead: every new photo post the harvest keeps is read the first time it is seen, so a flyer that prints its date no longer becomes a held row.

## Next

- Live numbers: the hourly watch log's `post pictures (OCR): ...` line (account posts). The hashtag harvest's counts are on its result as `stats.ocr` and are not printed yet; one line beside the `hashtags:` line would show them.
- Reels cannot be read from hashtag media (no thumbnail field; asking for one fails the call). 14 of the 27 posts behind the 34 held hashtag rows are reels.
- Event menus: `raw.ocr_menu` and `data/menus-events.json` wait on the pipeline and the event writer (validation-gate). No finder flyer printed a drink list on 2026-12-01; menu slides on brand posts are the likelier source.
- Shop cards: the 43 shop menus read in rung 3 show after `npm run menus` in the main checkout.
- Weak spots worth a rule if they show up again: dense boards with an M and an L price per drink (Matcha Cafe Maiko), script fonts, a stray date next to a two-digit year ("2/05" beside "12/05/26").

## Round 5: every post picture, field by field (ocr-yield lane, 2026-12-05)

Steven, 2026-12-05: "also do your best with OCR on the instagram posts that you see these on to give more info / names / times / locations etc." Read as: OCR every picture the Graph API already hands the watch and the hashtag reader, in memory from the media URL it returned; keep the text, never the picture; no browser, no screenshot, no Meta page, no model.

Code: `ingest/lib/ocr.js` (`createPostOcr`, `postOcrReason`, `FLYER_PLAN`, `cleanRow`/`usableRows`, `normalizeDates`, bands, `applyFlyer`), `ingest/lib/flyer.js` (the fields), `ingest/lib/ocr-sample.js` (the local sample), `ingest/ocr-funnel.js` (`npm run ocr:funnel`), `ingest/lib/pipeline.js` (hints, time fill, `read_from`, `flyer`), `ingest/lib/validate.js` (`HOLD.ocrPlace`), `ingest/lib/hashtags.js` (every matcha photo post, per-tag OCR stages), `ingest/adapters/instagram-graph.js` (carousel children). Tests: `test/ocr-flyers.test.js` with twelve composed flyers in `test/fixtures/ocr/flyers/` (`tools/ocr-flyer-fixtures.js`; made-up names and streets, no Instagram picture).

### What was there (audit)

- Account posts: only the full business_discovery read, only posts whose caption read as a pop-up (`FLYER_HINT`) and printed no explicit date, first picture only (`MEDIA_FULL` asked for no children), 3 an account, 15 and 120 s a run. Hashtag posts: only posts the caption already credited and placed, 1 picture, 10 and 60 s a run.
- Engine: tesseract.js, English `4.0.0_best_int`, psm 11, grey then blue then negative, stop at the first date; a row was used only at 80 or better as a whole, so a date read at 95 beside a flourish read at 40 was dropped.
- Kept: the date (`raw.ocr.dates`, validation `ocr`), one place line (`raw.ocr_place`), three or more drinks (`raw.ocr_menu`). No time, no venue name, no brand, nothing for a dated caption, and nothing remembered between runs: the same pictures were read again every hour (live log: 346 posts eligible, 7 read, 144 s).
- A crash: the reader's idle timer from one account could close the worker inside the next account's read ("Cannot read properties of null (reading 'postMessage')", 18 times in the live `watch.log`, each one an hourly watch that died). Fixed: the timer is cleared when a read starts and never closes the reader under a read.

### What changed

- **Which pictures**: every picture post 30 days old or less, captions of any kind (a "see flyer" caption included), hashtag photo posts the caption cannot place or credit included (the post is looked at again with the flyer's rows; a brand found only on the flyer must be an account we know). Every photo of a carousel on the full read (`children{media_type,media_url}`; `WATCH_OCR_CHILDREN=0` drops it), at most 6 a post. Not read: videos (Graph gives a frame), posts with no picture address (the light read), hashtag carousels past their first picture (hashtag media give children as ids only).
- **Read once**: every picture read goes to `.cache/ocr-posts.jsonl` (14 days, text, boxes and word confidences only); a picture in it is replayed, not fetched or read again. A run reads only new pictures.
- **Caps**: account reads 60 pictures and 180 s a run, hashtag reads 30 and 90 s (they bind only on a backlog).
- **Reading**: grey psm 11, grey psm 4, blue psm 11, negative psm 11, stopping once a date and a place are read; a picture whose first step reads no text goes on to the negative only. Rows that look like a date, time or street but read under 80 are cut out, upscaled and read again as one line (psm 7); the better read stays. Decoration is dropped word by word before a row is judged (a symbol-only word anywhere, a word of four characters or fewer at either end, read under 55); a real word is never dropped.
- **Fields** (`flyer.js`), each with the row that printed it: dates (lists "Dec 3, 10 and 17", "Dec 12 & 13", ranges "12/12-12/13", "SAT DEC 12 | SUN DEC 13", "DEC12"; the printed weekday must agree, on the row or the row next to it; deadline and sale rows and vendor calls are not pop-up days); a relative day ("THIS SATURDAY") only when neither flyer nor caption prints a date, resolved against the post's own day and quoted "THIS SATURDAY (posted 2026-12-03)"; times and ranges ("11A - 3P"; "10-2" read 10am-2pm only on a dated flyer); the venue after "@ ", "at", "Location:", "Where:", a known host's name or handle, the name line over the street, a place-noun line on its own ("HOMEFLOUR MARKET"), or beside its date on a schedule row ("DEC 05 SEPHORA"); street, city and state; the brand (the posting account, or an account in sources, the watch list, the roster or the site's brands that the flyer names); collaborator handles; notes (while supplies last, first come first served, free entry, RSVP, cash only); drinks.
- **Evidence**: a flyer that prints a date and a venue or street validates by `ocr` whatever the caption says; a flyer date with no printed place is an unconfirmed row with the reason `flyer prints a date but no place`. Every event read with a flyer carries `read_from` {date_on: flyer|caption, time: flyer|caption, place: flyer street|flyer venue|flyer host|flyer city|..., brand} and `flyer` {notes, collaborators, rows}.
- **Counters**: per tag in `data/hashtags.json` `stats[tag].funnel` ("ocr read", "ocr text", "ocr date", "ocr time", "ocr place", "ocr brand", "ocr menu", "ocr validated", "ocr placed or credited the post"); per account and tag in `.cache/ocr-counts.json`; both printed by `npm run ocr:funnel`, which replays the whole funnel offline from the sample.

### Measured on stored material (2026-12-04)

No caption or media URL of a hashtag post was ever stored, so the measurement uses the 600 Graph media URLs in the watch list's `recent` rows (top three posts of each account the full read saw, captions cut to 80 characters) whose signed address had not expired: 262 reels (thumbnails, not read), 338 picture posts, 336 read (2 failed to download). Same pictures before and after, in memory.

| Stage (picture posts, 30 days or less) | Before: today's gate | Before: old reader on every picture | After |
|---|--:|--:|--:|
| Pictures read | 70 | 312 | 312 |
| Printed text | 53 | 216 | 257 |
| A date | 21 | 63 | 64 |
| A time | 19 | 64 | 81 |
| A place | 14 | 43 | 62 |
| The brand on the flyer | not read | not read | 62 |
| Posts with an event | 35 | 97 | 98 |
| Posts with an upcoming event validated by OCR | 13 | 37 (place not checked) | 26 |

Events from all 312 picture posts (caption-only reading for the posts today's gate skips):

| | Before | After |
|---|--:|--:|
| Events | 100 | 171 |
| Validated | 85 (caption 49, ocr 35, finder 1) | 124 (caption 48, ocr 75, finder 1) |
| Unconfirmed | 15 | 47 |
| Upcoming validated | 61 (caption 38, ocr 22) | 97 (caption 36, ocr 59) |
| Upcoming unconfirmed | 14 | 31 |
| With a venue or street | 45 | 112 |
| With a time | 37 | 117 |

The after side's unconfirmed rows: 22 flyer dates with no printed place, 18 date ranges (three days or more), 8 dates the extractor read off a schedule that did not pass the picture checks. The old reader on every picture would validate 37 posts; 15 of those printed no venue or street anywhere, which the rule now holds.

Time: 4.75 s a picture single-process (old reading 3.9 s), 0.1 s to download (30 pictures read both ways, one worker). Under 16 parallel readers the measurement ran 6.0 s on average (median 4.9, p90 10.5, max 60). Steady state for the hourly watch: the watch list's recent rows show about 80 new posts a day, 56% of them pictures, so roughly 2 new picture posts an hour (5 pictures with carousels), about 25 s a run; the first runs after deploy work through the backlog at the caps (180 s accounts, 90 s hashtags).
