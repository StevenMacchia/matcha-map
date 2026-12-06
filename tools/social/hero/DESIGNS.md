# Hero compositions: Stories and Posts

The page layouts the daily posting kit picks from (`C:\Users\swoly_uygf8xn\.claude\scheduled-tasks\matcha-posting-kit-daily\SKILL.md`). Two tables since the split of 2026-12-05 (`docs/SOCIAL-SPLIT.md`): Stories carry the day's facts, Posts carry featured pieces. Each row's file is a real page built from `data/` so it can be judged as one; the ten `post-d*.html` files are patterns only and are not in `captions.json` or the kit. All follow `docs/SOCIAL-DESIGN.md`. Render any of them with `node tools/social/hero/build.mjs <name>`; the sheet of the thirteen post patterns is `out/designs-sheet.png`, the sheet of the six approved mocks is `out/mocks-stories-posts.png` (`mocks-sheet.mjs`). s06 to s16 and p04 to p11 were added on 2026-12-06; the ones used that day point at its pages, the rest at `story-mock-*` and `post-mock-*` pages built from that day's rows.

Kinds are the `kind` values in `captions.json`: shop (featured shop), popup, city (city feature), new (new on the map), weekend (weekend roundup or this-weekend lineup), tomorrow. Needs: photo = the brand's own photo from its own site; logo = the brand's own logo (single-colour means it is set in Cream or Ink on a field); drawing = one drink-engine drawing of a name on the brand's or the row's menu; map crop = a real crop of matchamap.app taken with `tools/view-shot.js` and `MAP_ONLY`; none = type and Mattie only. Every composition keeps the five colours, the two typefaces and the signature once.

## Stories (1080 x 1920, type 40 px or larger, nothing in the top 250 or bottom 340 px)

The `story-mock-*.html` files are the approved references (Steven's yes, 2026-12-05); the `story-20261205-*.html` pages are the first day's set and show the variants. One story per pop-up; the map crop is centred on the venue's pin, taken the same day so the pin carries its day tag.

| id | file | kinds | needs | layout |
|---|---|---|---|---|
| s01 | story-mock-saiko.html (photo); story-20261205-celeste.html, story-20261205-kyru.html (no photo) | popup | map crop; photo and logo when the site has them, else a drawing or Mattie | Photo band to 740 with logo, or Usucha field with the name in type; label, day, time huge, rule, venue, street, drinks, map inset, check line. |
| s02 | story-mock-dc-weekend.html; story-20261205-dc-weekend.html | weekend | map crop (metro, faded 14 to 20%) | Label and city word, then five to eight rows under day heads: time, brand, venue and street; rules between; check line; signature. |
| s03 | story-mock-stand.html; story-20261205-stand.html | new | photo, logo, map crop | Photo full bleed to 1000, label, logo, city word, street, hours by day group, map inset square right, signature. |
| s04 | story-20261205-amato-sun.html; story-20261205-centralmatcha.html | tomorrow | as s01 | s01 with the label "Pop-up tomorrow" and the day line; everything else the same page. |
| s05 | story-20261205-hercafe.html | popup, tomorrow | photo, map crop | Photo full bleed to 900 with the map inset square on it, Ink wash top edge for the signature; label, name in type, day, time, drinks right, rule, venue, street, check line. |
| s06 | story-20261206-unlabeled.html | popup, tomorrow | map crop | Clock: the time is the page, two lines of Matcha numerals about 330 px tall (Fraunces 600, 420 px, line 0.8) on Cream; day, rule, name, venue, street small underneath, a square map window right, check line. |
| s07 | story-20261206-centralmatcha.html | popup, tomorrow | map crop | Map: the crop full bleed with the pin at the page centre; a Cream wash (92%) fades in from the top for the name and drinks and from the bottom for day, time, venue, street and check line. |
| s08 | story-20261206-thaiyo.html | popup, tomorrow | map crop | Spine: the venue name set vertically up the left edge in Matcha italic (`writing-mode: vertical-rl`, turned 180 degrees) on Usucha; brand, day, time, street, map window and check line in the column beside it; Mattie peeks over the top right. |
| s09 | story-20261206-whiskd.html | popup, tomorrow | drawing, map crop | Drink: one drink-engine drawing about 800 px tall running off the right edge of Cream; the facts in a narrow left column with the time stacked in two lines; a map window under the drawing. Only when the row names a drink. |
| s10 | story-20261206-himori.html | popup, tomorrow | map crop | Ink: Ink page, Cream type; the brand name is the hero in two lines at 250 px; a square map window beside the second line; time in Usucha; venue, street, drinks, check line below a Cream rule. |
| s11 | story-20261206-amato.html | popup, tomorrow | map crop | Calendar: Matcha page, Cream type; the day of the month as one Usucha numeral 560 px tall with the weekday, month and time beside it; a full-bleed map strip under it with Mattie on its edge; venue, street, check line. |
| s12 | story-mock-diagonal.html | popup, tomorrow | map crop | Diagonal: the map crop above a slanted seam (clip-path; the crop moved so the pin sits in the map field), Cream below; venue and street in the wedge under the seam, the rest of the facts at the foot; Mattie peeks on the seam. |
| s13 | story-20261206-rikyu.html | new, popup | photo, map crop | Photo strip: the brand's own photo as a tall hard-edged strip down the right side, full height, on Ink; Cream type and a map window in the left column. |
| s14 | story-mock-receipt.html | popup, tomorrow | map crop | Receipt: Usucha page, the facts as stacked rows, a small Matcha caps label left (Day, Time, Where, Street, Pours, Check) and the value right, hairline rules between, tabular figures; a wide map window at the foot. No boxes. |
| s15 | story-20261206-whiskd-mon.html | tomorrow, popup | map crop | Check first: "Check @handle first" is the hero, three lines of Matcha italic at 150 px across the top of Cream; brand, day, time, venue, street under a rule; a full-bleed map strip. Suits a likely row. |
| s16 | story-mock-host.html | popup, tomorrow | map crop | Host: Mattie 400 px pointing at a map window (the pin at its centre); brand above, day, time in Matcha, venue, street and check line below; the signature is the name alone. Only when there is no drink drawing. |

Notes: a drawing only when the row or the brand's menu names a drink the engine reads (`parsed()` in `tools/social/drinks.js`); with no named drink, Mattie crosses the seam and the signature is the name alone. A long drink name wraps inside its block at 40 px (`font-stretch: 90%`); never shorten a name. The check line is "Check @handle first" on the image; the caption carries the full sentence.

## Posts (1080 x 1350, type 36 px or larger)

| id | file | kinds | needs | layout |
|---|---|---|---|---|
| ref-shop | post-8-nanas.html | shop, new | photo, logo, drawing | Photo top two thirds, Ink wash at top, logo and city word below, drink crosses the seam. |
| ref-popup | post-7-amato.html | popup | none | Type only on Cream: name top, day, giant date numeral, month vertical, rule, time, venue; Mattie walks. |
| ref-city | post-9-la.html | city | map crop | Map full bleed, Cream wash at the bottom edge, city word over it, signature bottom right. |
| d01 | post-d01-songbird.html | shop | photo | Photo full bleed, Ink wash at the bottom edge, label and name in Cream there, signature bottom right. |
| d02 | post-d02-janes.html | shop, new | logo, drawing | Usucha page: logo lockup hero, city word, rule, hours and address in two columns; drink crosses the rule. |
| d03 | post-d03-nanas-pasadena.html | shop, new | photo, logo, drawing | Logo and street above a wide inset photo band, city word and hours below; drink breaks its bottom edge. |
| d04 | post-d04-stonemill.html | shop | photo | Tall photo right two thirds, name set vertically down the left column, city and street under it. |
| d05 | post-d05-glimpse.html | popup | none | Type only: name and place, opening time big between rules, open days under, closing date; Mattie peeks. |
| d06 | post-d06-littlefoot-charlotte.html | popup | logo (single-colour) or none | Matcha field, Cream type: logo top left, date numeral huge top right in Usucha, day, month, rule, time, venue. |
| d07 | post-d07-seattle-list.html | city, weekend | map crop | Map at 16% as texture; city word top, up to eight shop rows with streets, rules between. |
| d08 | post-d08-chicago-edge.html | city | map crop | Map full bleed, Cream wash down the left edge, city word vertical in it, signature bottom left. |
| d09 | post-d09-weekend-cities.html | weekend | none | Date range big; rows of city, brand and venue, day and time, rules between; Mattie walks bottom right. |
| d10 | post-d10-rikyu.html | new, shop | logo (single-colour) or none, drawing | Ink field: logo top left, city word beside, live pin count as a huge Usucha numeral; drink bottom right. |
| p01 | post-mock-dailywhisk.html; post-20261205-dailywhisk.html | shop | photo, logo, drawing | Photo to 600 with Ink wash at top, logo large lockup and city word, street, three drinks as a menu board between rules, hours. |
| p02 | post-mock-shogun.html (dates differ); post-20261205-matchamoo.html (one venue, repeating days) | popup | logo or none | Logo or name in type, city word, month; dated rows (day, date, venue, time and street) between rules, or the date numerals in a row; pour line. |
| p03 | post-mock-philadelphia.html; post-20261205-philadelphia.html | city | map crop | Map full bleed, Cream wash at the bottom, city word, counts as a line of data, "Start in" label, three places with streets between rules. |
| p04 | post-mock-drink.html | popup, shop | drawing | Drink: one drink-engine drawing as the hero, about 860 x 1180, running off the right and bottom edges of Usucha; name, label, day, stacked time, venue, town in the left column. |
| p05 | post-mock-clock.html | popup | none | Clock: the time in two lines of Matcha numerals at 400 px filling the top of Cream; under a rule, the name, label, day, venue and town small. |
| p06 | post-mock-street.html | shop, new | none | Street: the street address as the hero, three upright Fraunces lines at 300 px on Usucha; name in Matcha, town, hours small beneath. |
| p07 | post-20261206-cinsei.html | shop, new | photo | Photo band: the brand's own photo as a thin full-width band (380 px) across the middle of Cream, no type on it; name huge above, street in Fraunces and hours below. |
| p08 | post-mock-inset.html | shop, new | photo | Inset: Ink field, the brand's own photo as a hard-edged square top right; label and town top left, the name huge in Cream at the foot, street under it. |
| p09 | post-20261206-himori.html | popup | none | Split: two vertical fields at an off-centre line (640 / 440), Usucha left with the name in two big lines, partner, venue, town and Mattie; Matcha right with weekday, an Usucha date numeral, month, rule and time in Cream. |
| p10 | post-mock-menu.html | shop | none | Menu: three drinks from the shop's own menu as the whole page, Fraunces italic at 128 px between rules on Cream, the middle one in Matcha; shop and town above. |
| p11 | post-20261206-sandiego.html | city | map crop | Ink line: Ink page, one Cream line (the city) at 220 px, the map crop small as a hard-edged window top right at its own scale, a count label in Usucha. |

Notes for the daily run: a composition that needs a photo is only for a brand whose own photo exists; one that needs a logo only when the logo is clean at the lockup size (d06 and d10 take a single-colour logo set in Cream, or the name in type when there is no logo); d07, d09, p02 and p03 are listings, so their rows are data and do not count toward the ten words; d10's numeral is the row count of `https://matchamap.app/data/shops.json` on the day; p02 takes only validated rows that are not "unsure", and when every date shares one venue and time it prints the numerals in a row rather than repeating rows; p03's counts come from `data/shops.json` (tier shop, and the rest) for that city on the day.

## No two alike (Steven, 2026-12-06: "insanely varied")

The first day of stories was one page eight times with the words swapped. From now on the day's set is spread across the compositions:

- **Stories:** list the story compositions whose kinds and needs the row meets, drop every one used in the last fifteen story entries of `captions.json`, shuffle what is left (`node -e` with `Math.random`) and deal them out in posting order, each used once before any repeats. If the list runs dry, refill it from the compositions used longest ago. s01 to s05 stay in the list like any other; they no longer are the default.
- **Posts:** the same, against the last fifteen post entries.
- **Neighbours:** no two consecutive pieces of the day (stories, then posts, in posting order) share a colour field (Cream, Usucha, Matcha, Ink, a full-bleed photo, a full-bleed map) or a hero element (name, time, date numeral, venue, street, drawing, photo, map, check line, Mattie, listing). Swap the order of two picks when needed.
- **Mattie:** a different pose on every page of the day where he appears (base, happy, sleepy, surprised, excited, wave, whisk, walk1, walk2, peek, pour, point in `site/characters.svg`).
- **Look before publishing:** put the day's PNGs side by side (a contact sheet like `mocks-sheet.mjs`); if any two read as the same page, recompose one.
