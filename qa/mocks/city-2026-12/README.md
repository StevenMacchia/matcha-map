# City page, three directions (Raleigh, NC, 2026-12-01)

Mocks only. Nothing under `site/` or `tools/city-v2.js` was touched. Every word, time, address and link is copied from the generated page `site/city/nc/raleigh/index.html` (commit 608ca9ca7) through `data.mjs`. The only additions come from `data/`: shop ids for the new "See on the map" links, Littlefoot's "Pop-up window at Maison Neue" note, coordinates, and each shop's hours for Tuesday. The h1, lead, intro, weekend paragraph, event lines, shop entries, brands, nearby pop-ups, FAQ (unchanged), calls to action, nearby cities and "How this map works" are in all three. The JSON-LD blocks are left out of the mocks for size and would ship unchanged.

Round 2 (owner: "professional and incredible ... cutesy and matching the theme ... animations / the whole 9 yards"): each page now has Mattie in its hero, the engine's drink drawings beside the cafés, hover and keyboard-focus states, load animations on the hero, scroll reveals further down, and FAQ answers that open smoothly. All of it is CSS plus one shared 0.8 KB script (`assets/reveal.js`), with no new host.

Open `a-editorial/index.html`, `b-today/index.html` or `c-map/index.html` through any static server rooted at this folder (`node shoot.mjs` serves it and renders the shots). Each direction's CSS sits beside it in `style.css`, because the page CSP allows no inline style. The shared motion lives in `assets/motion.css` and `assets/reveal.js`.

| | Phone (390) | Desktop (1440) | Motion filmstrip |
|---|---|---|---|
| Today | `shots/today-live-390.png` | `shots/today-live-1440.png` | |
| A. Editorial | `shots/a-editorial-390.png` | `shots/a-editorial-1440.png` | `shots/a-editorial-motion-390.png`, `-1440.png` |
| B. Today first | `shots/b-today-390.png` | `shots/b-today-1440.png` | `shots/b-today-motion-390.png`, `-1440.png` |
| C. The map as the page | `shots/c-map-390.png` | `shots/c-map-1440.png` | `shots/c-map-motion-390.png`, `-1440.png` |

The stills are the finished pages, taken with reduced motion. Each filmstrip shows the first screen 0.1, 0.5, 1, 1.8 and 3.5 s after load, then the page scrolled down, just after the scroll and 1 s later (`node shoot.mjs --motion`). `shots/fold-390-compare.png` puts the first phone screen of today's page and the three directions side by side. None of the three scrolls sideways at 390.

## How motion is built, and how it degrades

- **Load.** The hero's lines rise into place in sequence over about 0.6 s, and Mattie pops up and waves twice. These are CSS animations inside `@media (prefers-reduced-motion: no-preference)`.
- **Scroll.** `reveal.js` sets `html.rv` and adds `in` to `[data-rv]` blocks and `[data-rv-list]` lists as they enter view. Blocks fade up, lists stagger by 60 ms, and photos open with a top-down wipe. The hidden start states exist only under `html.rv`.
- **Without motion.** With `prefers-reduced-motion: reduce`, no JavaScript, or no IntersectionObserver, nothing is hidden and nothing moves: the page is the still in `shots/`. `motion.css` also switches off every animation and transition under reduced motion.
- **Cost.** Only transform, opacity and clip-path are animated, so the browser does it without re-layout. Infinite loops are limited to the slow map drift (30 to 34 s per cycle). Smooth FAQ opening needs Chrome 131+ (`interpolate-size`); elsewhere the answers just open.
- **Hover and focus.** Underlines firm up, arrows on the map buttons slide 5 px, photos lean in 3.5%, and drinks tip. Every link has a 2 px Matcha focus ring for the keyboard.

## A. Editorial

- **Idea.** The accepted hero posts brought to a page. A real crop of the live Raleigh map is the hero, with "Raleigh, NC" set large in Fraunces italic on a Cream wash and Mattie waving at the map's edge. The pop-ups are set like a poster listing (day, time, brand, place), the shops like a city guide, each café with the drawing of a drink it pours.
- **Against today.** The pink card grid, pills, skyline drawing, initials tiles and drawn mini-map go. Littlefoot, the only tier "shop" place in the nearest 12, now comes before the 11 cafés, with its own photo and logo from littlefootmatcha.com. The cafés follow under "Also pours matcha". Saikō's photo (saikomatchahouse.com) sits by its Saturday listing, and every shop gets "See on the map".
- **What moves.** The map crop drifts slowly (34 s). The title, lead and button rise in sequence, and Mattie pops up and waves. The weekend block, each day of the listing and the cafés reveal as you scroll, and the Saikō and Littlefoot photos open with a wipe. A listing's time turns green on hover, and a café's drink tips.
- **SEO risk.** Low. All content words stay, but some template words change. The "Shop"/"Serves" headings become "The matcha shop"/"Also pours matcha". The per-card day label ("Fri Dec 4") is dropped because the day heading carries it, and the mini-map's caption words go. `test/city-page-seo-freeze.test.js` will need a deliberate update.
- **Perf risk.** About 480 KB on a phone, under the 600 KB city budget, but two thirds of it is fonts (Fraunces upright and italic 264 KB, Instrument Sans 56 KB): subset them to Latin before shipping. The page no longer needs `style.css` (77 KB, the map app's CSS). LCP is an 18 KB WebP map crop. Motion adds 3 KB.
- **Build cost.** One map crop per city (phone and desktop), taken with `tools/view-shot.js` against the live map. That is a new nightly step of about 15 s per city. The crop is a snapshot, so it can show a closed shop until it is retaken. Cities with no pins could keep the drawn map.

## B. Today first

- **Idea.** A calm utility page in the site's own type (M PLUS Rounded 1c) and colours. What is on today and this weekend comes first, in large type: today's line with Mattie waving beside it, then each pop-up's time, brand and place. The map door sits right under it on a phone and stays beside the list on a desktop. Then come the matcha shop and the cafés as a short directory, with today's hours and one drink drawn by the engine.
- **Against today.** Same content, with the hierarchy and spacing redone. There are no cards, pills, shadows or skyline, times are set at 27 px, and every place shows "Open today 10 AM-4 PM". On a desktop the cafés sit under "Also pours matcha" in two columns. Littlefoot has no menu in the data, so it shows its logo and no drink.
- **What moves.** The heading and today's line rise in, and Mattie pops up and waves. The map in the door drifts (30 s), pauses on hover, and its button arrow slides. The big day numbers spring up and each day's rows stagger in as you scroll. Café drinks tip on hover.
- **SEO risk.** Medium, for one reason. The "Today, Tue Dec 1" line and the "Open today" hours change every day, so they must be left out of the lastmod hash, as the weekend window already is (SEO-RULES rule 3). Otherwise 2,420 pages would churn lastmod daily. Same template-word changes as A.
- **Perf risk.** The lightest: about 245 KB on a phone (site fonts 66 KB, one 15 KB map crop, eleven lazy drink drawings of about 8 KB each, 3 KB of motion). Nothing new to load.
- **Build cost.** The smallest: no new fonts, one small crop per city (or the drawn map), and the rest is template.

## C. The map as the page

- **Idea.** The city walked on its own map. An overview crop shows the three pop-up places numbered, then four neighbourhood crops follow (Downtown, Hillsborough Street and Village District, North of downtown, West toward Cary). Each crop has its places numbered on it and listed beside it as the key, and the week's pop-ups carry the same numbers. Hero type set, with a drink drawing by each café.
- **Against today.** The page becomes geography-first: the matcha shop leads the first band, and the cafés sit under "Also pours matcha" inside each band rather than all at the bottom. A single tall map spine did not hold at 390, because Raleigh's places bunch downtown and Maynard Crossing is 10 miles west. So on a phone each crop runs full width with its list under it, and on a desktop the crops stack into a left-hand spine, each held in view while its list scrolls.
- **What moves.** The overview fades in, its numbers drop onto their places one by one, and Mattie walks in along the bottom of the map, two-frame walk cycle from `characters.svg`, then stops. Each neighbourhood's numbers pop onto its crop as it scrolls in, and its list staggers in. Hovering or tabbing to a place in a list lifts and darkens its number on the crop (`link.css`, needs `:has()`, in all current browsers; without it the list and map just don't link).
- **SEO risk.** Medium. The band names are new words with no source in the data (written by hand for Raleigh). For 2,420 cities they would need a rule: OSM neighbourhood names, or one band for small towns. Same template-word changes as A.
- **Perf risk.** About 470 KB on a phone and 570 KB on a desktop (same fonts as A plus five crops). That is the closest to the 600 KB budget.
- **Build cost.** The largest: four to six crops per city, plus placing every number from lat/lng. Pop-up pins show on the live map only near their day, so Maynard Crossing's number points at a spot with no pin.

**My pick: A.** It is the look the owner already accepted, carried onto the page. It reads as a well-set city guide on a phone, and the moving map with Mattie waving at its edge gives it the warmth asked for without a gimmick. One crop per city is a build the nightly run can carry. B's "Today" line could be added to it once the lastmod hash leaves it out, and C's list-to-map hover could come later.

## Files

- `data.mjs`: the Raleigh page as data, word for word. `build-mocks.mjs` writes the three pages (and `c-map/link.css`) from it.
- `gen-assets.mjs`: converts the live-map screenshots to WebP, draws the drinks with `tools/social/drinks.js`, and works out where each place falls on its crop (`assets/map/places.json`). The crop views and the screenshot command are in its header.
- `shoot.mjs`: serves this folder and renders the full-page stills (`--live` also shoots matchamap.app's current Raleigh page; `--motion` renders the filmstrips).
- `assets/`: fonts from `tools/social/hero/fonts/` (branch `social/posting-kit`) and the site's own M PLUS files. Littlefoot's logo and photo and Saikō's photo, each from the brand's own site as recorded in `data/shop-images.json` and `tools/social/hero/credits.json`. Also `site/characters.svg`, `motion.css`, `reveal.js`, and map crops of matchamap.app (map data © OpenStreetMap contributors, OpenFreeMap).
