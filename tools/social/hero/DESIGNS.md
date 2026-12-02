# Hero post compositions

The thirteen page layouts the daily posting kit picks from (`C:\Users\swoly_uygf8xn\.claude\scheduled-tasks\matcha-posting-kit-daily\SKILL.md`). Each is a real post built from `data/` so it can be judged as one; the ten `post-d*.html` files are patterns only and are not in `captions.json` or the kit. All follow `docs/SOCIAL-DESIGN.md`. Render any of them with `node tools/social/hero/build.mjs <name>`; the sheet of all thirteen is `out/designs-sheet.png`.

Kinds are the `kind` values in `captions.json`: shop (featured shop), popup, city (city feature), new (new on the map), weekend (weekend roundup). Needs: photo = the brand's own photo from its own site; logo = the brand's own logo (single-colour means it is set in Cream or Ink on a field); drawing = one drink-engine drawing of a name on the brand's menu; map crop = a real crop of matchamap.app taken with `tools/view-shot.js` and `MAP_ONLY`; none = type and Mattie only.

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

Notes for the daily run: a composition that needs a photo is only for a brand whose own photo exists; one that needs a logo only when the logo is clean at the lockup size (d06 and d10 take a single-colour logo set in Cream, or the name in type when there is no logo); d07 and d09 are listings, so their rows are data and do not count toward the ten words; d10's numeral is the row count of `https://matchamap.app/data/shops.json` on the day. Every composition keeps the five colours, the two typefaces and the signature once.
