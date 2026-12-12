# Performance (phones first)

Owner: the perf lane (2026-11-25). Steven's ask: the site is responsive, lightweight and not laggy, for SEO.
Page weight before this lane is in docs/WEIGHT.md (2026-11-23); this file is the Lighthouse record and the gate.

## How it is measured

`node tools/perf-measure.js <url> [<url> ...]` runs Lighthouse 12 (via `npx lighthouse@12`), mobile form factor, mobile
screen emulation, simulated throttling (the Lighthouse default: 4x CPU slowdown, 1.6 Mbps, 150 ms RTT), categories
performance and SEO, headless Chrome, and prints one row per URL. `TOP=1` also lists the ten heaviest requests. The raw
JSON is written to `--out <dir>` (default a temp folder). The gate (`tools/perf-gate.js`, rung 5) reuses it.

Pages measured: the home page `/`, one city page `/city/nc/raleigh/`, one state hub `/state/nc/`, one brand page
`/brand/333.matcha/`. Lighthouse scores move a few points run to run; the command center's own run of the home page
read 55 and this lane's read 60.

## Baseline, live site, 2026-11-25 (before any change)

| Page | Perf | SEO | FCP | LCP | Speed index | TTI | TBT | CLS | Transferred |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| / | 60 | 100 | 3.6 s | 5.4 s | 23.7 s | 34.6 s | 194 ms | 0.000 | 17.47 MB |
| /city/nc/raleigh/ | 75 | 100 | 3.8 s | 4.5 s | 3.8 s | 4.6 s | 0 ms | 0.014 | 0.42 MB |
| /state/nc/ | 82 | 100 | 3.5 s | 3.6 s | 3.5 s | 3.6 s | 0 ms | 0.000 | 0.24 MB |
| /brand/333.matcha/ | 82 | 100 | 3.4 s | 3.7 s | 3.4 s | 3.7 s | 0 ms | 0.000 | 0.21 MB |

Command center's run of the home page the same hour: performance 55, FCP 3.6 s, LCP 8.3 s, speed index 21.4 s, TTI
31.8 s, TBT 210 ms, CLS 0.002, 17.9 MB, main-thread work 6.9 s.

### What the home page loads (Lighthouse network log, 159 requests)

| Kind | Transferred |
|---|--:|
| Images (third-party photos, own event photos, map sprite) | 13.3 MB |
| Fetch (map tiles 4.4 MB at the national view, shops.json 0.83 MB, events.json 0.19 MB, brands.json 0.14 MB) | 4.4 MB |
| Scripts (MapLibre from unpkg 212 KB, own scripts) | 0.42 MB |
| Stylesheets (Google Fonts css 91 KB, own css) | 0.14 MB |
| Fonts | 0.07 MB |

The ten largest requests were third-party photos at full size: bakedbykori.com 1.96 MB PNG, a Wix PNG 1.43 MB, six
Instagram CDN JPEGs of 0.6 to 1.1 MB, a Wix JPEG 0.63 MB, then `/data/shops.json` at 0.83 MB. Pins and list rows put
those photos on the page (40 to 68 px boxes) whether or not they are on screen.

Static pages (city, state, brand) are already light: the heaviest thing on them is the Google Fonts stylesheet
(91 KB for M PLUS Rounded 1c, which lists every Japanese subset) and its font files (22 to 36 KB each, five of them).

## What changed (rungs 2 to 5, 2026-11-25)

**Rung 2, pictures.** Brand and shop photos live on other sites at full size (0.2 to 2 MB each) and were fetched for every
pin and list row on the first view: 13.3 MB of the 17.5 MB home page. They can not be shrunk (no proxy, no copy on this
site), so `site/pics.js` decides when. A pin, a row or an avatar writes `<img data-pic="https://...">` over its drawn art;
the loader gives it a `src` only when it is on screen, after the first touch (six on a ten second fallback), three at a
time, nearest the middle of the screen first, 30 a visit, never under Save-Data. Pins now draw the art first and the photo
fades in over it. A picture on this site loads as before, except that pins and list rows use its 400 px copy
(`img/events/thumbs/`, 103 made with `npm run images`; the full file is the error fallback). A card the visitor opens loads its
own photo straight away. The photo addresses of the shop pins are not in the first-paint data any more either (rung 3).

**Rung 3, data.** `site/data/shops.json` was 5.2 MB (817 KB compressed) of which the map used a tenth. It is now the slim
list (id, name, lat, lng, city, state, tier, hours: 746 KB raw, 166 KB Brotli), same file name and key names, so a page
cached under the old app still draws its pins. A shop's card details come from one file per state
(`site/data/shops/<ST>.json`, 51 files, the largest CA at 75 KB compressed) fetched when the card opens, and the pins'
photo addresses from `site/data/shops-photos.json` (94 KB) once pictures may load. `overture_id`, `overture_sources`,
`fetched`, `source_url`, `read`, `confirmed_via`, `geocode_source`, the liveness fields, `cuisine` and `phone` are no longer
sent (the site never read them; they stay in `data/shops.json`). All of it is built from `data/shops.json` by
`ingest/lib/site-shops.js` (`node ingest/lib/site-shops.js` rebuilds; `npm run shops`, `shops:deepen` and `menus` call it).
Tools and tests that need every field call `readSiteShops()` (gen-pages, the shop gate, the social plan). One behaviour
note: the at-shop pairing (a pop-up at a shop's address) now pairs by position (within 40 m) at first paint; the street
address rule needs the address, which is in the details. On today's data both rules give the same 10 pairs.

**Rung 4, scripts, styles, fonts, requests.**
- MapLibre 4.7.1 is served from `/vendor/maplibre-gl-4.7.1/` (same bytes as unpkg, SRI hash unchanged: `sha384-SYKAG6cglRMN0RVvhNeBY0r3FYKNOJtznwA0v7B5Vp9tr31xAHsZC0DqkQ/pZDmj`), immutable-cached, precached by the service worker. The home page's CSP no longer names unpkg.
- M PLUS Rounded 1c (OFL) is served from `/fonts/` (Latin and Latin Extended, weights 500, 700, 800: 6 files) with `@font-face` at the top of `style.css`. The 91 KB Google Fonts stylesheet and its connection were what held the first paint of every city, state and brand page at 3.5 s. Japanese, Cyrillic, Greek, Hebrew and Vietnamese characters now use the system rounded font in `--font` instead of Google's subsets. The CSP of every page dropped `fonts.googleapis.com` and `fonts.gstatic.com`; city, state, brand, event and weekend pages preload the 500 and 700 Latin files.
- Honest lastmod: the head change is a template change, not content. `hashInput` in `tools/seo-lib.js` hashes a page as it read before it (stored hashes stay valid; running `npm run pages` after this change moved 0 lastmod values).
- One fetch per data file: `window.mmJSON` (theme.js) is shared by app.js, cards-app.js and pwa.js; `brands.json` was fetched twice (141 KB each).
- The 18 scripts were already `defer` (or a module) and the six stylesheets are small and same-origin; merging them was measured to save under 0.4 s and was left alone to keep one owner per file.

**Rung 5, the gate.** `npm run gate:perf` (`tools/perf-gate.js`) serves `site/` with `tools/perf-server.js` (Brotli, like Cloudflare), runs Lighthouse 12 mobile on the four page types and fails on a missed budget (a page that misses is measured once more; the better run counts). It runs in the daily run after the smoke as the soft step `perf-gate` (a miss shows in the report and the issue, and never blocks the commit, push or deploy: a Lighthouse flake must not stop the data). `test/perf-budget.test.js` holds the no-browser guards (no third-party script or font host, MapLibre and fonts local, scripts deferred, shared fetch, the slim list under 200 KB in `test/site-shops.test.js`).

### Budgets

| Page | Performance | Largest paint | Transferred | Also |
|---|--:|--:|--:|---|
| city, state, brand | at least 90 | at most 2.5 s | 0.6 / 0.4 / 0.4 MB | |
| home | at least 80 (ratchet; 60 until the speed pass) | at most 2.5 s (ratchet; 9.5 s until the speed pass) | at most 5 MB | own origin at most 1.8 MB; other sites' pictures at most 600 KB; `data/shops.json` at most 200 KB |

The home page is held below the requested 85 / 2.5 s / 2 MB for two reasons that are not code size. Map tiles: the first view
at the national zoom is six OpenFreeMap tiles of 0.24 to 0.61 MB each (2.6 to 3.0 MB), served by a third party in the
format the style needs; MapLibre refuses a smaller `tileSize` for vector sources (tried: the map goes blank). Largest
paint: Lighthouse's simulated estimate is 7.8 s, but the same page in Chrome with a real 4x CPU slowdown paints its largest
element (the list count, "Pop-ups in view") at 0.7 s, the same moment as the first paint (`PerformanceObserver`, run with
`tools`-style CDP throttling on 2026-11-25); skipping the opening animation (`?at=`) or blocking every tile left the
estimate at 7.8 to 9.7 s, so it is not the animation and not the tiles. It is Lighthouse's model of a 5,000-node page with
about 1 s of script under 4x slowdown. Lower the home ratchet as those move; do not raise it.

### Results

Local build (Brotli, Lighthouse 12 mobile simulated), before this lane's change and after:

| Page | Perf before | after | LCP before | after | Transferred before | after |
|---|--:|--:|--:|--:|--:|--:|
| / | 60 | 62 | 5.4 s | 7.8 s | 17.47 MB | 4.15 MB |
| /city/nc/raleigh/ | 75 | 99 | 4.5 s | 1.9 s | 0.42 MB | 0.25 MB |
| /state/nc/ | 82 | 99 | 3.6 s | 1.8 s | 0.24 MB | 0.10 MB |
| /brand/333.matcha/ | 82 | 99 | 3.7 s | 1.8 s | 0.21 MB | 0.11 MB |

The home page score barely moves because its estimated largest paint and blocking time are about the script and the DOM
(app.js 52 KB Brotli, 5,000 DOM nodes at the national view), not the bytes; what moved is the weight: 13.3 MB of photos
to 0, shops.json 827 KB to 166 KB, unpkg connection gone, and speed index 23.7 s to 5.7 s, TTI 34.6 s to 8.5 s,
first paint 3.6 s to 1.7 to 2.2 s.

Live, https://matchamap.app after the deploy (main 6bfbc3e38, 2026-11-25), same Lighthouse settings:

| Page | Perf before | after | LCP before | after | Speed index before | after | TBT before | after | Transferred before | after |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| / | 60 | 74 | 5.4 s | 4.8 s | 23.7 s | 6.6 s | 194 ms | 78 ms | 17.47 MB | 5.03 MB |
| /city/nc/raleigh/ | 75 | 96 | 4.5 s | 2.5 s | 3.8 s | 1.9 s | 0 ms | 0 ms | 0.42 MB | 0.27 MB |
| /state/nc/ | 82 | 97 | 3.6 s | 2.2 s | 3.5 s | 1.9 s | 0 ms | 0 ms | 0.24 MB | 0.12 MB |
| /brand/333.matcha/ | 82 | 95 | 3.7 s | 2.2 s | 3.4 s | 2.0 s | 0 ms | 0 ms | 0.21 MB | 0.12 MB |

SEO stays 100 on all four. Live smoke 43 of 43, card gate 192 of 192, shop gate and map gate (22 of 22) pass. The home page
5 MB is the map: tiles about 3 MB, the rest own files (about 1.3 MB). Not done and why: the home page is under the 85 target
(tiles, and Lighthouse's model of the page's script; see Budgets); the 9 city pages that fail SEO rule 2 (stale against
`data/pages-lastmod.json`) fail the same way on `origin/main` before this lane and are the daily run's to regenerate.


## Speed pass (2026-11-29)

Goal: the home page at 90 or better on the gate with an estimated largest paint at or under 2.5 s, without changing what the
page shows. Measured with `npm run gate:perf -- --only home --json <file>` (the gate takes the better of two runs when the
first misses) and single Lighthouse runs of the same settings. This machine is shared with other sessions: the same build
moves 10 to 15 points and its blocking time moves 300 to 1,700 ms run to run, so each rung lists every run.

### Why the home page's largest paint read 8 s

The largest paint is the list line ("Pop-ups in view", `#list-count`, 3,528 px² on a 412 px phone); the opening hides
the map, so no bigger text or picture paints before it. Lighthouse runs the page at full speed and then models a slow phone
(Lantern). Its largest-paint model keeps every request that had finished, and every script that had run, before the paint
it saw at full speed. At full speed on a local server the 19 deferred scripts arrived and ran before Chrome drew its first
frame, so app.js had already fetched the data files and built the list: all of it (scripts, `shops.json`, `events.json`,
`brands.json`, about 1 MB) sat in front of the list line in the model, and the estimate came to 7.8 to 8.8 s. On a real
throttled load (4x CPU, 1.6 Mbps, 150 ms) the page already paints the header, the chips and the list line first (1.97 s)
and the scripts run after; the estimate described a page the slow phone never sees.

### Rung 1: the shell paints before the scripts run

- `index.html` lists its 19 scripts as `<script type="mm/after-paint" src>` (cards-app.js `mm/after-paint-module`). The
  browser neither fetches nor runs that type. `theme.js` (the one head script) adds them as real scripts, in page order
  (`async = false`, which runs them in order as `defer` did), once the browser reports its first contentful paint
  (`PerformanceObserver`, type paint), with a double animation frame where that entry type is missing, at once in a hidden
  tab, and after 3 s whatever happens.
- Not preloaded on purpose: a `<link rel=preload>` of the scripts (tried, low priority) kept 362 KB of script in front of
  the paint in the model (largest paint 2.9 s instead of 1.8 s). Without it the stylesheets and fonts have the connection to
  themselves until the first paint, and the scripts download straight after; on the throttled load they ran at 4.1 s before
  this rung, sharing the line with the stylesheets.
- The opening keeps the map settling in (fade and zoom), Mattie hopping into his disc and the pins dropping in, and no
  longer hides and slides in the header, the chips and the phone's list sheet: they are on screen from the first paint, which
  is what a slow phone already saw before the scripts arrived (they then vanished and slid back). Only Mattie (`.mark`)
  hides until the hop.
- `pwa.js` registers the service worker at once when the page has already loaded (it now can start after `load`).
- `test/perf-budget.test.js`: every home page script is `mm/after-paint` except theme.js, cards-app.js is the module,
  deeplink.js before app.js, and theme.js keeps the order and waits for the paint.

| Run | Perf | FCP | LCP | Speed index | TBT | CLS | Transferred | Own origin |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| Before, gate (best of 2) | 51 | 2.4 s | 8.8 s | 4.6 s | 750 ms | 0.002 | 4.21 MB | 1,332 KB |
| Before, single run | 65 | 1.7 s | 7.9 s | 4.6 s | 317 ms | 0.002 | 4.21 MB | |
| Rung 1, gate | 69 | 1.8 s | 1.8 s | 4.8 s | 1,681 ms | 0.003 | 4.22 MB | 1,337 KB |
| Rung 1, single runs | 79, 83 | 1.7 s | 1.8 s | 4.7 to 5.0 s | 462 to 660 ms | 0.003 | 4.22 MB | |
| Rung 1 with the preloads (dropped) | 76 | 1.8 s | 2.9 s | 4.8 s | 582 ms | 0.001 | 4.22 MB | |

Real-ish load (headless Chrome, 4x CPU, 412 px): first paint with the header, chips, "Brewing" and the list line, the map
and pins after; nothing shifts (CLS 0.003 at 390 px). Checked at 390 and 1440 px, light and dark. At 1440 px the page's
CLS is 0.19 before and after this rung (the city index under the list moves down when the rows arrive): not this rung's,
noted for a later one. One more candidate for the largest paint exists: the map's credit line ("OpenFreeMap © OpenMapTiles",
5,542 px²) when it paints after the map is shown (seen on the throttled load, not in any Lighthouse run so far).

Ratchet after rung 1: home performance 60 to 65, largest paint 9.5 s to 3.0 s.

### Rung 2: blocking time (the list, the pins, the opening's map zoom)

What Lighthouse counted as blocking, from its own trace (`--save-assets`) and CPU profiles of the same load:

- Most of the blocked time was not script. The main thread sat waiting on the compositor and the GPU thread while the
  opening animated on Lighthouse's software GPU (SwiftShader): with motion off (`?motion=reduce`) the same build scored
  96 with 22 to 98 ms of blocking. The single heaviest piece was the opening's map zoom (a jump out by 0.35 and a 0.9 s
  ease back), which made MapLibre redraw the map on the main thread every frame while 147 pins dropped in. In about half
  the runs on this shared machine one frame of the opening also stalled 0.5 to 0.9 s on the GPU (2 to 2.5 s in the model);
  that stall is the machine (other sessions' Chrome on the same GPU), and the gate's second run absorbs it.
- The list was built whole five times during the first load (75 to 152 ms each at 4x CPU), the last time with the same
  HTML, and twice during the opening's zoom (once mid-move, once at its end).
- The 147 pins were made in one frame (about 0.5 s at 4x: the character SVGs, then style and layout).

What changed:

- The opening's settle is a CSS scale of the map from .9 to 1 under the same fade (shell.css); no map zoom, so the map
  draws once. Same direction (the camera easing in a touch), a little smaller; the pins still drop in, Mattie still hops,
  the petals still fall.
- The list goes in by slices: the first 24 rows at once, the rest 30 at a time in tasks straight after (`fillList`), and it
  is not rebuilt when the HTML is the same. The three places that look a row up right after a render (the brands' Show
  all, a city's "place not posted yet" group, focus back to the row a card was opened from) put the rest in first
  (`flushList`). The RSVP counts paint once the last slice is in.
- A move's list waits for the move to end (no build 80 ms into a move that is still running).
- Before the opening has started (the map not on screen yet) the pins go on 16 a frame.
- Not done, on purpose: switching the opening to the calm fade when the browser draws with a software GPU. Lighthouse
  would read about 96, but it would then measure a different page from the one phones get.

| Run | Perf | FCP | LCP | Speed index | TBT | CLS | Transferred | Own origin |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| Rung 1, three single runs (alternated with rung 2) | 75, 72, 75 | 1.7 s | 1.8 s | 4.2 to 4.5 s | 951 to 1,144 ms | 0.003 | 4.22 MB | |
| Rung 2, three single runs (alternated with rung 1) | 90, 96, 96 | 1.7 s | 1.8 s | 3.7 to 4.1 s | 99 to 301 ms | 0.003 | 3.99 MB | |
| Rung 2, gate, all four pages | 88 | 1.7 s | 1.8 s | 3.8 s | 374 ms | 0.003 | 3.99 MB | 1,315 KB |
| Rung 2, gate, home, three in a row | 85, 93, 96 | 1.7 s | 1.8 s | 3.7 to 4.0 s | 495, 234, 75 ms | 0.003 | 3.99 MB | 1,315 KB |

The same gate run: city 99 (LCP 1.9 s), state 100 (1.7 s), brand 99 (1.8 s). Map tiles fell from 2,981 KB to 2,768 KB
(no tiles fetched for the zoomed-out first frame of the old settle).

Ratchet after rung 2: home performance 65 to 80, largest paint 3.0 s to 2.5 s (the target). Blocking time still moves
75 to 500 ms run to run on this machine, which is what the 10 points of slack are for.

### Rung 3: the live page's own bytes (pin-sized pictures, an honest local count)

The live gate after rungs 1 and 2 (main c63728105, the command center's run): perf 89, LCP 2.5 s, TBT 33 ms, but own-origin
bytes 2,328 KB against the 1.8 MB budget, 4.99 MB in all; the local gate read 1,316 KB and 3.99 MB.

What the difference was, from the two Lighthouse request lists side by side:

- Not a different load. Both fetch the same 45 pictures of this site's own; live they weighed 1,039 KB, locally the
  report showed 175 KB because the service worker had answered 39 of them (it registers within the local run's first
  second): a response the worker answers reads 0 bytes transferred in the page's list, and the worker's own fetch is not in
  it. One local run without the worker read 2,211 KB, the live number.
- The 1 MB was 38 pins on the national view each loading the 400 px copy of its pop-up's picture (`img/events/thumbs/`,
  20 to 70 KB) for a 40 to 56 px pin; the list rows (68 px) did the same for the five rows near the screen.

What changed:

- `img/events/pins/<name>.webp`: a WebP copy of every event picture whose short side is 192 px (quality 0.75, a logo keeps
  its transparency), 8 KB on average against 33 KB for the 400 px copy. Pins (`site/pins.js`) and list rows (`site/cards.js`)
  use it; the card, the lightbox and "also nearby" keep the larger files; a missing copy still falls back to the full file.
  `npm run images` writes missing copies, the ingest writes one beside each new download's thumbnail
  (`ingest/lib/images.js` `writeThumb`), and pruning a picture removes its copy. 198 copies, 1.6 MB on disk. Pins and rows
  look the same at 390 px, 2x (same view side by side, Manhattan at zoom 12).
- `tools/perf-gate.js` `split()`: a picture the service worker answered counts at its size, once per address, so the local
  own-origin number is the live one. Only pictures: a text file read again from the cache (search.js asking for
  `art/index.json` after cards-app.js) is not a second download, and its decoded size (383 KB) would overstate it.

| Run | Perf | LCP | Speed index | TBT | Transferred | Own origin | Own pictures |
|---|--:|--:|--:|--:|--:|--:|--:|
| Live before (main c63728105, single run) | 83 | 2.6 s | 8.3 s | 211 ms | 5.00 MB | 2,340 KB | 1,039 KB |
| Local before, no service worker in the run | 92 | 1.8 s | 6.5 s | 42 ms | 4.86 MB | 2,211 KB | 1,029 KB |
| Rung 3, local, gate, all four pages | 97 | 1.8 s | 3.5 s | 113 ms | 3.86 MB | 1,496 KB | 343 KB |
| Rung 3, local, gate, home, three more | 93, 96, 96 | 1.8 s | 3.6 s | 222, 119, 120 ms | 3.86 to 3.90 MB | 1,496 KB | |

Own-origin bytes on the corrected count: 1,496 KB on every run (the first all-pages run read 1,887 KB before `split()`
was limited to pictures, the art index counted twice at its decoded size). Live adds about 130 KB to the local number
(Cloudflare's compression of the data files is a little lighter than the local server's: events.json 204 KB live, 145 KB
local), so live should read about 1.6 MB; the live gate after the deploy is the check. City 99, state 99, brand 99 in the
same run. The rest of the own bytes are MapLibre (192 KB), the data the first screen and its list rows read (shops 179 KB,
events 141 KB, brands 122 KB, pages 52 KB, events-slim 41 KB, art index 35 KB, sources 27 KB), cities.js 67 KB, app.js 55 KB
and the three font files (66 KB).

Live gate after the rung 3 deploy (main 287320ab1, 2026-11-29 23:45Z, the command center's run, `node tools/perf-gate.js --url https://matchamap.app --only home`): perf 93, FCP 2.0 s, LCP 2.1 s, speed index 5.1 s, TTI 7.1 s, TBT 108 ms, CLS 0.003, transferred 4.35 MB, own origin 1,672 KB, other sites' pictures 0 KB, map tiles 2,768 KB: within every budget. The speed pass ends here at three rungs (c780822cc, da006e13b, dd4a4f66a).

## Home page byte budget: a slim brands file (2026-12-04)

The 2026-12-04 default view (every shop tier, chain cafés, brand pins, every pop-up kind) put the home page at 1.87 MB of
own-origin bytes against the gate's 1.80 MB. The biggest single file was `site/data/brands.json`: 1.4 MB raw, 445 KB
Brotli, of which the map used a small part at load (Instagram picture addresses for 1,987 brands, bios, websites, picture
dates). Nothing on the map changed; what the page downloads and when did.

- `tools/slim-brands.js` (`npm run slim-brands`; also run by `npm run pages`, the daily run's page step and `npm run deploy`)
  cuts `site/data/brands.json` into `site/data/brands-map.json` (197 KB raw, 65 KB Brotli) and 32 files
  `site/data/brands/<n>.json` (12 to 20 KB Brotli each). The map file carries every brand's handle and name, and for the 195
  brands drawn as pins (their handle is in `site/data/sources.json`) the kind, followers, local and Instagram picture and,
  under 501 followers, the bio (the list row's line). The shard files hold every full record, picked by an FNV-1a hash of
  the lowercased handle (`brandShard`, the same function in `site/app.js`).
- `site/app.js` and `site/cards-app.js` load `brands-map.json` through `mmJSON`, so both read the same record objects. A card
  that shows brand facts (event, brand, shop) waits for its brand's shard, the way a shop card waits for
  `data/shops/<ST>.json`, and merges the full record into the slim one; `flyTo` starts that fetch before the map moves, and
  a deferred card lays the pin labels out again once it opens (without it a label beside the selected pin landed 17 px off).
- `site/data/brands.json` stays whole for the pages, the gates and the ingest. Its two size-cap tests still fail: the file
  itself did not shrink, only the map stopped loading it.
- `app.js` `loadArt()` now asks `mmJSON` for `art/index.json` too: it was a second 44.5 KB download beside cards-app.js's.

| Run (local gate, home) | Perf | TBT | Own origin | brands | art index |
|---|--:|--:|--:|--:|--:|
| origin/main eb49f3782 | 89 | 338 ms | 1,913 KB (fail) | 444.8 KB | 89.1 KB (twice) |
| trim-bytes | 91 | 283 ms | 1,477 KB | 65.0 KB (brands-map.json) | 44.5 KB |

The same view at a city zoom (`/?at=34.06,-118.30,11`, Lighthouse with the gate's helpers): 1,748 KB before, 1,322 KB after.
Before and after screenshots (zoom 4 and Los Angeles at zoom 11, 390, 540 and 1440 px, light and dark, list, brand and event
cards) are pixel-identical, apart from two differences that the old code shows run to run too (list thumbnails still loading,
the stacking order of two overlapping shop pins).
Left for later: the full `events.json` (298 KB) still loads at start for the event cards; `shops.json` (182 KB) keeps its long
ids because links and saved state use them.

## Speed pass 2 (2026-12-10, branch imp/speed)

From the audit of 2026-12-10 (live build `mm-26070ab496`): the home page was back over its own-origin budget (live gate 1.88 MB
against 1.80 MB), mostly from the full `events.json`. One commit per item.

### Item 1: the map loads a card file, not the whole events.json

`site/app.js` fetched `data/events.json` after the slim list on every home view, to swap in the card text by id. That file had
grown to 4,263,237 bytes raw (1,426 events, every pipeline field): 403,743 B Brotli q5 on the local server, 646,310 B on the
live site (Cloudflare's on-the-fly Brotli is lighter than q11).

What the map reads from an event (`site/app.js`, `cards.js`, `shopcard.js`, `story.js`, `series.js`, `search.js` and the rest of
`site/*.js`): the slim fields, plus `country`, the full `menu`, `description`, `posts`, `links`, `evidence`, `source_url`,
`price`, `pay`, `zip`, and `image` with `local`, `url`, `credit`, `width`, `height`. `image.url` stays: about 960 of the 1,255
events have no local copy and the card shows the remote picture. `image_url` is a copy of `image.url` and is kept only on the
11 events without one. No site script reads `source_text`, `validated_from`, `validated_by`, `validated_quote`, `read_from`,
`extracted_by`, `first_seen`, `last_seen`, `via`, `flyer`, `hold`, `reproved` or `validated`.

Which events: the pins and list are validated only (events-slim.json), and the Recent toggle and a `?event=` link open any of
them, past ones included, with "Was <date>" and no time limit in the app. The data already ends there: the ingest drops an event
30 days after it ends (`KEEP_PAST_DAYS`, `ingest/lib/write.js`). Both files now apply that same cut at the data's `generated`
time (`onMap` in `tools/slim-events.js`), so they always hold the same ids.

- `tools/slim-events.js` (run by `npm run pages`, `npm run feeds` and the daily page step) also writes
  `site/data/events-cards.json`: those events with those fields, a whitelist, so a new pipeline field stays off the wire until
  a card reads it.
- `site/app.js` lands `data/events-cards.json` (the whole `events.json` only if that fails); `site/pwa.js` reads the offline
  "last saved" date from `events-slim.json`, which the page already has.
- `site/data/events.json` and `data/events.json` stay whole: the page generators, the gates, the social plan and the promote page
  read them. Renaming the served file was not done on purpose: eight generators and the promote page read
  `site/data/events.json`, and the promote page needs the unvalidated events too.
- `test/slim-events.test.js`: the card file has the pins' ids, none of the pipeline fields, no event past the window, the same
  card text as `events.json`, and the window equals the ingest's.

| File the home page fetches after the list | Raw | Brotli q5 (local server) | Brotli q11 |
|---|--:|--:|--:|
| Before: `data/events.json` | 4,263,237 B | 403,743 B | 347,168 B |
| After: `data/events-cards.json` | 1,779,015 B | 254,605 B | 225,185 B |

Local gate (all four pages, after item 1): home 86, LCP 1.8 s, TBT 375 ms, 3.97 MB, own origin 1,424 KB (budget 1,800 KB);
city 98, state 99, brand 99. Not done: per-state card files fetched when a card opens (the audit's first choice) would take
the rest off the first view; it needs `showCard` to wait per state, in the card code another builder owns today.

### Item 2: every home stylesheet in the head; the card sheets off the first paint

`motion.css`, `cards.css`, `shopcard.css` and `shell.css` were linked at the top of `<body>`; Chrome pauses the parser at each
one, so they loaded one after another (the audit's repeat visit: 380 to 1,034 ms, first paint 1,132 ms). All six now sit in the
head in the same order (the cascade is unchanged). `cards.css` and `shopcard.css` carry `media="print" data-mm-late`: they
download at once without holding the first paint, and `theme.js` sets them to `all` on their load event (the page's policy
allows no inline `onload`). Nothing on the first screen uses their rules (checked: no `mm-*`, `pg-*` or `sheet-grip` class in
the static HTML), and a card can only open after the scripts, which wait for the paint. Not done: the two font preloads the
audit suggested, outside the tags this pass may touch in `index.html`.

Browser check (local, 390x844): all seven stylesheets requested together at 58 ms, both card sheets switched to `all`, a
`?event=` card opens styled with its description from `events-cards.json`, and `events.json` is not requested. Local gate:
home 88, FCP 1.8 to 1.6 s, LCP 1.8 s, own origin 1,424 KB; city 90 (TBT 378 ms on one run, a shared-machine swing; 98 on the
item 1 run), state 99, brand 99.

### Item 3: the service worker answers versioned shell files from its cache

The worker precached the shell under addresses without `?v=` (`cache: "reload"`, 46 files, about 600 KB Brotli on a first
visit) while the page asked for the `?v=` copies, so the shell came down twice, and on a repeat visit every shell file went
back to the network (`cache: "no-cache"`), the head `theme.js` included (180 to 279 ms in the audit).

- `tools/sw-version.js` (the first step of `npm run deploy`) now also writes `VERSIONED` in `site/sw.js`: the files index.html
  links with `?v=`, in page order, and hashes them with the shell, so a changed file always changes the address.
- Install stores those files under `<file>?v=<VERSION>` through the HTTP cache (the page has just fetched those addresses);
  unversioned shell files are still reloaded.
- A request whose query is exactly this worker's `?v=<VERSION>` for one of those files is answered from the cache. Anything
  else keeps the old rules: unversioned paths (static pages' `/style.css`, `/theme.js`, the modules' `cards.js` and
  `search.js`) are network-first, and a page newer than the worker asks for a `?v=` the worker does not own, which goes to the
  network until the new worker takes over (pwa.js's update path is unchanged). The 2026-11-22 rule holds: a file is only
  served from the cache under the hash of its own bytes.

Check (headless Chrome, local, 390x844): the shell cache holds `/app.js?v=…`, `/theme.js?v=…`, `/cards.css?v=…` and the rest;
on the reload, every head stylesheet and script came from the worker in 3 to 24 ms, first paint at 84 ms. Local gate: home 86,
own origin 1,427 KB (Lighthouse runs a first visit, so the gain is on repeat visits), city 99, state 99, brand 99.

### Item 4: a return visit to a remembered zip does not download every US zip code

`openRemembered` looked the saved zip up again in `data/zips.json` (1,035,281 B raw, 232,304 B Brotli q5, 250 KB live) on
every visit that last landed on a zip, although `site/place.js` had stored that landing's spot, zoom and label. It now lands
from the saved place when the saved label ends with that zip (a place saved from something else still looks the zip up).
`zips.json` loads only when a zip is typed or linked. Check (headless Chrome, local, 390x844): typing 27601 fetched
`zips.json` once and landed on "Raleigh, NC 27601"; the reload opened on the same label and You marker with no `zips.json`
request. Local gate: home 86, own origin 1,425 KB (Lighthouse has no saved place), city 92, state 99, brand 99.

### Lesson from the round 1 hotfix (2026-12-10): a largest-paint candidate never waits for app.js or the data

After round 1 the live gate scored the home page 50 with a 9.9 s largest paint. The near-you question (`#peek-ask`) is the
largest element on a phone's first screen, and `app.js` only un-hid it after the data had loaded, so the largest paint waited
for every script and every data file. The fix (main 7c44768204) shows it from `theme.js` in the head with the first paint when
the screen is narrow, no place or zip is stored and the address has no query or hash; local gate after it: 87, largest paint
1.8 s. The rule: whatever can be the biggest thing on the first screen is rendered in the static markup or from the head
script, never by app.js or after a fetch. Check the gate's largest-paint element after any change to the first screen.

## Speed pass 3 (2026-12-10, branch imp2/speed)

### Item 1: the state hub's largest paint, and the static pages' own stylesheet

The largest paint on `/state/nc/` is the about paragraph (`.cv-about p`), text: no picture to size or prioritise. Lighthouse put
75% of it in render delay, held by the head's render-blocking files, the biggest of which was the map app's `style.css`
(91,524 B raw, 19.8 KB Brotli, 798 rule blocks) for a page that uses about a fifth of it.

- `tools/gen-static-css.js` (`npm run static-css`; also run from `gen-pages.js` `run()` and by `npm run deploy`) writes
  `site/static.css`: the `style.css` rules the static pages can use, in source order, then `pages.css` whole. A rule stays when,
  for one of its selectors, every class, id and element it names appears in what makes those pages: the four page builders and
  every module they import, plus the scripts the pages load (`theme.js`, `metrics.js`, `brand-extras.js`, `cards-page.js` and
  its imports). Pseudo-classes, `:not()`, `:has()` and attribute selectors (the dark theme's `[data-theme]` too) are ignored when
  matching, so hover, focus, open and dark rules stay with their element; a class built from data (`cvt${n}`) counts through its
  prefix. It reads sources only, so the file changes with the code, never with the day's data. Comments are dropped and
  whitespace collapsed; nothing is reordered. 151 of 798 blocks kept: 24,165 B raw, 5.6 KB Brotli, against 21.2 KB for
  `style.css` plus `pages.css`.
- `shell()` in `tools/gen-pages.js` (state, brand and world pages) links `/static.css?v=<content hash>` in place of `/style.css`
  and `/pages.css`, and preloads the 800 weight beside 500 and 700 (the header's name is 800 on every page; it was found only
  after the stylesheet parsed).
- `tools/seo-lib.js` sets the new head lines aside when a page is hashed, as it did for the font preloads in November, so this
  moves no lastmod (checked on brand, state and world pages: the hash with the old head equals the hash with the new one).
- `test/static-css.test.js`: the committed files equal what the generator writes (edit `style.css`, `pages.css` or `cards.css`,
  then run `npm run static-css`), and every class, id and element in the built state, brand, world, event and weekend pages is
  one the generator knows.

| `/state/nc/`, local gate | Perf | FCP | LCP | Render-blocking |
|---|--:|--:|--:|---|
| Before | 99 | 1.5 s | 1.8 s | theme.js, style.css 20.1 KB, pages.css, city.css |
| After | 100 | 0.9 s | 1.5 s | theme.js, static.css 5.9 KB, city.css |

Screenshots (headless Chrome, full page, 390 and 1440, light and dark; four state pages, three brand pages, three world pages)
are pixel-identical before and after. The state index differed by a few hundred pixels between the two builds from the day's
data; the same build with the old stylesheet links put back is identical too.
