# City page, three directions (Raleigh, NC, 2026-12-01)

Mocks only. Nothing under `site/` or `tools/city-v2.js` was touched. Every word, time, address and link is copied from the generated page `site/city/nc/raleigh/index.html` (commit 608ca9ca7) through `data.mjs`; the only additions come from `data/` (shop ids for the new "See on the map" links, Littlefoot's "Pop-up window at Maison Neue" note, coordinates, and each shop's hours for Tuesday). The h1, lead, intro, weekend paragraph, event lines, shop entries, brands, nearby pop-ups, FAQ (unchanged), calls to action, nearby cities and "How this map works" are in all three. The JSON-LD blocks are left out of the mocks for size and would ship unchanged.

Open `a-editorial/index.html`, `b-today/index.html`, `c-map/index.html` through any static server rooted at this folder (`node shoot.mjs` serves it and renders the shots). Each direction's CSS sits beside it in `style.css` because the page CSP allows no inline style.

| | Phone (390) | Desktop (1440) |
|---|---|---|
| Today | `shots/today-live-390.png` | `shots/today-live-1440.png` |
| A. Editorial | `shots/a-editorial-390.png` | `shots/a-editorial-1440.png` |
| B. Today first | `shots/b-today-390.png` | `shots/b-today-1440.png` |
| C. The map as the page | `shots/c-map-390.png` | `shots/c-map-1440.png` |

`shots/fold-390-compare.png` puts the first phone screen of today's page and the three directions side by side. None of the three scrolls sideways at 390.

## A. Editorial

- **Idea.** The accepted hero posts brought to a page: a real crop of the live Raleigh map as the hero with "Raleigh, NC" set large in Fraunces italic on a Cream wash, the pop-ups set like a poster listing (day, time, brand, place), the shops like a city guide, Mattie once in the header signature.
- **Against today.** The pink card grid, pills, skyline drawing, initials tiles and drawn mini-map go; the matcha shop (Littlefoot, the only tier "shop" place in the nearest 12) now comes before the 11 cafés, with its own photo and logo from littlefootmatcha.com; cafés follow under "Also pours matcha"; Saikō's photo (saikomatchahouse.com) sits by its Saturday listing; every shop gets "See on the map".
- **SEO risk.** Low. All content words stay. Template words change: the "Shop"/"Serves" headings become "The matcha shop"/"Also pours matcha", the per-card day label ("Fri Dec 4") is dropped because the day heading carries it, and the mini-map's caption words go. `test/city-page-seo-freeze.test.js` will need a deliberate update.
- **Perf risk.** About 470 KB on a phone, under the 600 KB city budget, but two thirds of it is fonts (Fraunces upright and italic 264 KB, Instrument Sans 56 KB): subset them to Latin before shipping. The page no longer needs `style.css` (77 KB, the map app's CSS). LCP is a 18 KB WebP map crop.
- **Build cost.** One map crop per city (phone and desktop), taken with `tools/view-shot.js` against the live map: a new nightly step of about 15 s per city, and the crop is a snapshot that can show a closed shop until it is retaken. Cities with no pins could keep the drawn map.

## B. Today first

- **Idea.** A calm utility page in the site's own type (M PLUS Rounded 1c) and colours: what is on today and this weekend at the top in large type (today's line, then each pop-up's time, brand and place), the map door right under it on a phone and beside it on a desktop, then the matcha shop and the cafés as a short directory with today's hours and one drink drawn by the engine.
- **Against today.** Same content, redone hierarchy and spacing: no cards, pills, shadows or skyline; times at 27 px; "Open today 10 AM-4 PM" on every place; cafés under "Also pours matcha" in a two-column list on a desktop. Littlefoot has no menu in the data, so it shows its logo and no drink.
- **SEO risk.** Medium, for one reason: the "Today, Tue Dec 1" line and "Open today" hours change every day, so they must be left out of the lastmod hash (as the weekend window already is, SEO-RULES rule 3) or 2,420 pages would churn lastmod daily. Same template-word changes as A.
- **Perf risk.** The lightest: about 240 KB on a phone (site fonts 66 KB, one 15 KB map crop, eleven lazy drink drawings of about 8 KB each). Nothing new to load.
- **Build cost.** Smallest: no new fonts, one small crop per city (or the drawn map), the rest is template.

## C. The map as the page

- **Idea.** The city walked on its own map: an overview crop with the three pop-up places numbered, then four neighbourhood crops (Downtown, Hillsborough Street and Village District, North of downtown, West toward Cary), each with its places numbered on it and listed beside it as the key; the week's pop-ups carry the same numbers. Hero type set.
- **Against today.** The page becomes geography-first: the matcha shop leads the first band, cafés sit under "Also pours matcha" inside each band rather than all at the bottom. A single tall map spine did not hold at 390 (Raleigh's places bunch downtown and Maynard Crossing is 10 miles west), so on a phone each crop runs full width with its list under it, and on a desktop the crops stack into a left-hand spine with the lists beside them.
- **SEO risk.** Medium: the band names are new words with no source in the data (written by hand for Raleigh); for 2,420 cities they would need a rule (OSM neighbourhood names, or one band for small towns). Same template-word changes as A.
- **Perf risk.** About 460 KB on a phone and 560 KB on a desktop (same fonts as A plus five crops): the closest to the 600 KB budget.
- **Build cost.** The largest: four to six crops per city plus placing every number from lat/lng, and pop-up pins show on the live map only near their day, so Maynard Crossing's number points at a spot with no pin.

**My pick: A.** It is the look the owner already accepted, carried onto the page, it reads as a well-set city guide on a phone, and one crop per city is a build the nightly run can carry; B's "Today" line could be added to it once the lastmod hash leaves it out.

## Files

- `data.mjs`: the Raleigh page as data, word for word. `build-mocks.mjs` writes the three pages from it.
- `gen-assets.mjs`: converts the live-map screenshots to WebP, draws the drinks with `tools/social/drinks.js`, and works out where each place falls on its crop (`assets/map/places.json`). The crop views and the screenshot command are in its header.
- `shoot.mjs`: serves this folder and renders the full-page shots (`--live` also shoots matchamap.app's current Raleigh page).
- `assets/`: fonts from `tools/social/hero/fonts/` (branch `social/posting-kit`) and the site's own M PLUS files; Littlefoot's logo and photo and Saikō's photo, each from the brand's own site as recorded in `data/shop-images.json` and `tools/social/hero/credits.json`; `site/characters.svg`; map crops of matchamap.app (map data © OpenStreetMap contributors, OpenFreeMap).
