# Hero compositions: Stories and Posts

The page layouts the daily posting kit picks from (`C:\Users\swoly_uygf8xn\.claude\scheduled-tasks\matcha-posting-kit-daily\SKILL.md`). Two tables since the split of 2026-12-05 (`docs/SOCIAL-SPLIT.md`): Stories carry the day's facts, Posts carry featured pieces. Each row's file is a real page built from `data/` so it can be judged as one; the ten `post-d*.html` files are patterns only and are not in `captions.json` or the kit. All follow `docs/SOCIAL-DESIGN.md`. Render any of them with `node tools/social/hero/build.mjs <name>`; the sheet of the thirteen post patterns is `out/designs-sheet.png`, the sheet of the six approved mocks is `out/mocks-stories-posts.png` (`mocks-sheet.mjs`).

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

Notes for the daily run: a composition that needs a photo is only for a brand whose own photo exists; one that needs a logo only when the logo is clean at the lockup size (d06 and d10 take a single-colour logo set in Cream, or the name in type when there is no logo); d07, d09, p02 and p03 are listings, so their rows are data and do not count toward the ten words; d10's numeral is the row count of `https://matchamap.app/data/shops.json` on the day; p02 takes only validated rows that are not "unsure", and when every date shares one venue and time it prints the numerals in a row rather than repeating rows; p03's counts come from `data/shops.json` (tier shop, and the rest) for that city on the day.
