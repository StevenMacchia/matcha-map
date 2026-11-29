# Shop and pop-up logos and photos (lane-images)

Owner: the images lane (2026-11-28). Branch `lane-images`. Steven's ask: logos and photos for US shops and pop-up brands that have
them on their own website, shown on the cards, with a credit and a way to take one down. This file is the plan and, as the rungs
land, the record. Numbers marked "expected" are estimates from `data/shops.json` on 2026-11-28 and are replaced by measured ones.

## The rules (Steven's, not ours to relax)

1. **Own website only.** An image comes from the brand's own site (the `website` on its record). Never Instagram, Facebook or any
   Meta host (`fbcdn.net`, `cdninstagram.com`, `facebook.com`, `instagram.com`, `fb.com`), never Google Places or Google-hosted
   pictures (`googleusercontent.com`, `ggpht.com`, `maps.google`, `gstatic.com`), never Yelp (`yelpcdn.com`, `yelp.com`) or
   Tripadvisor (`tripadvisor.com`, `tacdn.com`), never stock, never generated.
2. **Nothing invented.** No logo is drawn, guessed or built from initials. A shop with no usable asset keeps today's initials tile
   and no photo block.
3. **Every asset is recorded** with source URL, page URL and fetch date, and shown with a credit that links to the source page.
4. **Polite.** robots.txt respected (the repo's own `createFetcher`), one request per host at a time, a few seconds apart, one
   home-page fetch per page URL, a per-run cap.
5. **Honest lastmod.** Adding an image must not move a page's lastmod unless its SEO parts change (`hashInput` / `seoParts` in
   `tools/seo-lib.js`). See "SEO" below.
6. **Takedown.** A brand can ask for its image to be removed; that request is honoured and the asset is never fetched again.
7. Commits use Steven's identity, no `git add -A`, nothing pushed or merged to `main` by this lane.

## What the site does with pictures today (rung 0 read)

* **Shops already have a photo field.** `data/shops.json` carries `image_url` and `image_credit` ("Photo: <shop> website") on
  2,606 of the 3,893 US site rows (67%). It is the shop's own `og:image` / JSON-LD image, **hotlinked** from the brand's CDN
  (`cdn.shopify.com` 475, `parisbaguette.com` 325, Squarespace 308, Wix 277, getbento 96, Cloudinary 56, ...), usually the full
  original (often 2,500 px wide, 0.2 to 2 MB). Read by `ingest/shops-deepen.js`, `ingest/shops-fill.js`, `providers.js`.
* **Where the slim files put it.** `ingest/lib/site-shops.js`: `image_url` and `image_credit` are in `DETAIL`
  (`site/data/shops/<ST>.json`, fetched when a card opens); `site/data/shops-photos.json` (460 KB, `{ photos: { id: url } }`) is
  fetched once `site/pics.js` opens, and fills the pins' pictures.
* **How a picture loads.** `site/pics.js` holds every other-site picture back: `<img data-pic>` gets its `src` only after a touch
  (or 10 s, six at most), when on screen, three at a time, 30 a visit, never under Save-Data. A card the visitor opens loads its
  own photo at once. Own-origin paths (`img/...`) load normally.
* **The card.** `site/shopcard.js`: `shopCardHtml` -> header (`.mm-shop-art` initials/character tile, `data-char="s-shop"`), hours,
  actions, menu, then `photoHtml()` (a `<figure class="mm-shop-fig">` with `figcaption` = the credit). Styles `site/shopcard.css`.
* **Events already have local WebP/JPG copies**: `site/img/events/<id>.<ext>` plus `thumbs/` (189 files, 23 MB), downloaded by
  `ingest/lib/images.js` (robots, 1 req/s/host, header sniffing, over-2 MB redraw) and shrunk by `tools/shrink-images.js`, which
  uses **headless Chrome through DevTools and a canvas** (no image library, no new dependency; `CHROME_PATH`). Credit and link
  back come from the event.
* **Pop-up brands** (`site/data/brands.json`, 551 brands) carry `picture` (78 have one) which is mostly an Instagram CDN address
  (`fbcdn.net`). **Those are outside our rule and this lane does not touch or add to them**; it adds own-site assets next to them.
  Which pictures to prefer is a separate decision (flagged in the first report).
* **A shop's own site** is `website` on the row of `data/shops.json` (3,849 of the 3,893 US site rows have one that is not a social
  or aggregator host; 38 have none; 6 point at social/aggregators). Pop-up brands: `website` in `site/data/brands.json`
  (337 have one; 254 are not Eventbrite/Luma/Instagram-style hosts).
* **Report a problem.** `site/report/index.html` posts to `functions/api/report.js` (`validateReport`, reasons
  `wrong-date, wrong-place, cancelled, not-matcha, other`, **event id only**), stored in KV as `report:<id>` for 90 days and read with
  `GET /api/queue?kinds=report` (docs/INTAKE.md). There is no shop report path yet; the claim form is the owner path for shops.
  "data/review" is the per-day ingest review output, not the report inbox; the equivalent for reports is the KV `report:` queue.
* **Perf gate.** `tools/perf-gate.js` runs Lighthouse mobile on home, one city, one state, one brand page. Home budget:
  perf >= 60, LCP <= 9.5 s, total <= 5.0 MB, **own-origin bytes <= 1.8 MB, third-party photo bytes <= 600 KB**, shops.json <= 200 KB.
  City/state/brand: perf >= 90, LCP <= 2.5 s, total <= 600/400/400 KB. Card gate (642 cases), shop gate (288, 4 known
  "longest-name" fails), map gate (344) render cards in Chrome at 320 to 1440 px. Fixtures named "no photo" / "no picture" exist.

## The plan

### Storage: content-addressed, not one folder per shop (a deviation, with a reason)

Brief says `site/img/shops/<id>/logo.webp`. The data says that does not scale and duplicates itself:

* The site is **6,275 files and 113 MB** today; Cloudflare Pages allows **20,000 files** per deployment. Three files per shop for
  3,849 shops is 11,500 files: 17,800 total, one batch from the wall.
* **Chains share one image.** Peet's is 438 shop rows, Paris Baguette 325, Blank Street 55, Kyu Ramen 50, Rush Bowls 50, ...
  Only **1,832 distinct hosts** serve 3,849 rows. Per-shop copies would store the same logo 438 times.

So: the home page of a host is fetched **once per distinct page URL** and the assets are stored **by content**:

```
site/img/shops/<sha12>.webp      the photo, 560 px wide max, WebP q0.78 (about 25 to 45 KB)
site/img/shops/<sha12>.logo.webp the logo, 192 px wide max, WebP (about 3 to 10 KB; transparent kept)
site/img/shops/t/<sha12>.webp    the photo's thumb, 160 px wide, for pins and list rows (about 4 to 8 KB)
```

`data/shop-images.json` maps each shop id to its assets: `{ source_url, page_url, host, fetched_at, kind: "logo"|"photo",
width, height, bytes, sha, file }`. The slim detail row (`site/data/shops/<ST>.json`) carries
`images: { logo: "<sha12>.logo.webp", photo: "<sha12>.webp" }` **only when the file exists**. Originals are never written to the
repo (they are held in memory, redrawn, discarded). Files nothing points at are pruned. The path is therefore per image, not
per shop, which keeps files and bytes bounded by distinct brands, not by locations.

### Rung 1, the fetcher

`ingest/lib/shops/images.js` (pure picking and rejecting, fixtures) + `ingest/shops-images.js`, runner `npm run shops:images`.

* Order: US site shops with an own-site URL, state by state (largest first), then pop-up brands with an own site.
* One GET of the page per distinct URL (HTML only, `createFetcher`, robots, 1 request/host/step, 3 s gap, per-run cap
  `--limit`, default 150 fetches). One image download per chosen asset (same robots check, 6 MB cap, jpg/png/webp/gif first frame
  read by Chrome, no SVG).
* **Logo order:** JSON-LD `Organization.logo` / `logo` (string or ImageObject), then `apple-touch-icon` (largest) or a large
  `icon` (>= 120 px declared), then an `<img>` whose alt, class, id or filename says `logo` (in the header first).
* **Photo order:** `og:image` (`og:image:secure_url`), `twitter:image`, JSON-LD `image`, then the largest hero-like `<img>`
  (declared or measured, >= 400 px wide).
* **Rejected** (each counted by reason in the report): tracking pixels and anything under 120 px (logo) / 400 px (photo) wide or
  under 4 KB; SVG and sprites; generic platform defaults (Square, Toast, Wix, Squarespace, Shopify placeholders and their
  default social-share art, GoDaddy and Weebly stock, favicon-only, "no-image", "placeholder", "default", "coming-soon");
  Meta, Google, Yelp and Tripadvisor hosts; a logo that is the photo (same bytes); a photo whose sha appears under **different
  brands** (same sha under the same brand/host is a chain and is fine); pictures that are mostly one flat colour; a page that
  redirects to a social or aggregator host.
* **Skip:** an asset fetched in the last 30 days; a shop on `data/shop-images-blocked.json` (takedowns); robots-blocked hosts
  are remembered for 30 days.
* `--dry` prints what would be fetched and picked; nothing is written.
* Re-encoding uses the existing Chrome canvas (`tools/shrink-images.js`, extended to write `image/webp` and to cap by width), so
  there is no new dependency.
* Tests: HTML fixtures per platform (Shopify, Squarespace, Wix, Toast, Square, a plain site, a Meta-only page), picker,
  rejecter, dedupe, 30-day skip, takedown skip.

### Rung 2, show them

* **Logo** replaces the initials tile in the card header (`.mm-shop-art`) when `images.logo` exists; the tile stays the fallback
  and also shows while the logo loads. 44 px, `width`/`height` set, `loading="lazy"`, `decoding="async"`.
* **Photo** goes where `photoHtml()` already shows the shop's picture, from our own origin (`/img/shops/<sha12>.webp`), with
  `width` and `height` (no layout shift), lazy, and the caption **"Photo: brand site"** linking to the source page, with the
  existing credit as the fallback. A hotlinked `image_url` is used only when we have no local copy.
* **Pins and list rows** use the thumb (160 px) from `shops-photos.json`, which also gets **smaller** (a 22-character file name
  instead of a 100 to 200 character CDN URL); the 30-picture loader rules stay. Net effect on the perf gate: own-origin bytes up
  by a few KB a card, third-party photo bytes (the full-size hotlinks: 1 MB each) down.
* **Takedown:** the report form gains a shop mode, `report/?shop=<id>`, with the reason **"Remove my image"** (also "Wrong image",
  "Other"). `validateReport` accepts `shop` (via `shopIdOf`) next to `event`; stored as `report:<id>` with `shop` and `reason:
  "remove-image"`. `npm run shops:images -- --takedowns` reads `GET /api/queue?kinds=report` (needs the intake token, like the
  other readers), writes `data/shop-images-blocked.json`, deletes the files and the references, and rebuilds the slim files. A
  "Photo: brand site / Remove my image" pair sits under every credited photo. Owners can also write to the contact address
  already in the site footer; the same blocklist applies.
* **City, brand and world pages.** Logo beside the listing (a 32 px `<img class="pg-logo" alt="">`) only if the lastmod does not
  move. City and state pages are template 2 and hashed by `seoParts` (head, headings, lead, JSON-LD, FAQ, `<main>` hrefs and
  text): an `<img>` with an empty `alt` adds none of those, so their hash does not move. **Brand and world pages are hashed
  whole**, so image markup would move every lastmod: `hashInput` gets an `IMG_RE` (like `FOLLOW_RE`, 2026-11-28) that sets
  `<img class="pg-logo" ...>` aside, with a test that adding the logos changes no hash on a city, state, brand or world page.
  JSON-LD gets no `image`/`logo` field in this lane (that would change SEO parts; it is a later, deliberate step).
* Gates: card, shop, map, perf, SEO run as on `main` (the 4 known shop-gate cases excepted), plus a new card-gate fixture "logo and
  photo". Screenshots at 390 and 1440 of a card with logo and photo, and of a city page row with a logo.

### Rung 3, across America

State batches, largest first: **CA, NY, TX, FL, WA, then IL, PA, NC, MA, OH, MI, NJ ...**, then pop-up brands. After every batch the
report says: shops tried, distinct sites fetched, logos found, photos found, rejected and why (by reason), files and bytes added,
duplicates. **A batch is held** (nothing committed from it) when more than 25% of its assets look like platform defaults or the
same sha under different brands, and the command center is told why. Then the runner joins the daily as a bounded-slice step
(`shops-images`, ~60 sites a day, oldest `fetched_at` first, soft step, `--limit` and a time cap), documented in
`docs/DAILY-RUN.md`. `site/img/shops` is added to the daily's commit paths; the file count is checked against 20,000 by a test.

## Expected counts (replaced by measured ones)

| | Expected | Basis |
|---|---|---|
| US site shops with an own site | 3,849 | `data/shops.json` 2026-11-28 |
| Distinct hosts (fetches) | 1,832 | the same rows grouped by host; page URLs may be more where a chain has per-location pages |
| Pop-up brands with an own site | 254 (220 hosts) | `site/data/brands.json` |
| Photos found | about 1,250 hosts (about 3,000 shop rows) | 67% of rows already have an `og:image`; a few more from JSON-LD; fewer after rejecting platform defaults |
| Logos found | about 950 hosts (about 2,600 rows) | JSON-LD logo and apple-touch-icon are common but many are platform defaults or favicons |
| Rejected | 20 to 30% of candidates | defaults, too small, SVG, duplicates, robots |
| Files added | about 3,200 (950 logos + 1,250 photos + 1,250 thumbs) | site goes from 6,275 to about 9,500 of 20,000 |
| Bytes added | about 55 MB (photo 35 KB, thumb 6 KB, logo 6 KB) | site goes from 113 MB to about 170 MB; shops-photos.json shrinks from 460 KB |
| Pop-up brands with own-site assets | about 150 | |

## Open decisions (made here, reported to the command center)

1. Content-addressed storage instead of `<id>/` folders (above).
2. Brand `picture` values on Instagram CDNs are not ours to remove in this lane, but they break rule 1 as written; whoever owns
   brand pictures should decide whether an own-site photo replaces them. Rung 2 will prefer our own-site photo over them on brand
   cards only if the command center says so.
3. No new dependency: WebP comes from the headless Chrome the repo already uses.

## Rung 1 record: the fetcher (built 2026-11-28)

Files: `ingest/lib/shops/images.js` (pick, refuse, judge, no network), `ingest/lib/shops/image-refs.js` (which files a shop or brand has,
takedown list honoured), `ingest/shops-images.js` (runner, `npm run shops:images`), `tools/shrink-images.js` (new `webp()` redraw),
`ingest/lib/site-shops.js` (the detail rows carry `images: { logo, photo, thumb, src }` and `shops-photos.json` carries the thumb,
only for files that exist), `test/shop-images.test.js` + `test/fixtures/shop-images/`.

```
npm run shops:images -- --dry --state CA            what would be read (counts by state, first addresses); touches nothing
npm run shops:images -- --state CA,NY --limit 150   a batch (page reads, default 150; --minutes caps the time, --gap 3000 ms per host)
npm run shops:images -- --kind brands               pop-up brands with an own site (state-less; after the shops)
```

How it behaves: pages are grouped by exact address (a chain's 438 shops are one read) and ordered by state size; robots.txt is asked for
every page and every image address; one request per host at a time with a 3 s gap (4 workers across different hosts); a page is read
once (first 1.5 MB), JSON-LD logo, `apple-touch-icon`, large icon, a logo-looking `<img>` for the logo and `og:image`, `twitter:image`,
JSON-LD image, the biggest hero `<img>` for the photo; at most 3 candidates a kind; refusals by address (Meta, Google, Yelp,
Tripadvisor, social, stock, gif, svg for a photo, sprites, tracking pixels, Squarespace, Wix, Shopify, Square, Toast, GoDaddy, Weebly
defaults), by size (logo under 48x96 or 800 bytes, photo under 400x240 or 8 KB, odd shapes), by look (a flat colour, a photo that is the
logo), and after the batch by sha: a picture used under two or more sites is dropped everywhere and remembered in
`data/shop-images.json` `defaults` so it is never taken again. A page read in the last 30 days is skipped (3 days when it failed).
A page over 1.5 MB is read for its first 1.5 MB (its tags come first). SVG logos are redrawn to WebP; an SVG with several symbols or a script
is refused.

Trial on 10 real California shop sites (own sites only, scratch folder, real Chrome): 10 pages read in 34 s, 8 logos, 9 photos, 26 files,
**316 KB** (about 32 KB a site); refused: 3 too small, 1 photo that is the logo, 1 tracking pixel. Looked at: a 560 px photo and a 192 px
logo come out clean. That is the basis for the 55 MB total above.

Dry run on California (`--dry --state CA`): **657 page addresses** cover the state's shops (1,090 rows; chains share a page: Yogen Fruz 41,
Meet Fresh 23, Saxbys 22, Mochinut 20 ...; a chain that has shops elsewhere is read in the batch of any state it serves, once); the default
cap of 150 reads takes the 150 biggest first and leaves 507 waiting. All US shops: **2,454 page addresses for 3,635 shops** (the
3,849 own-site rows minus order-page and booking hosts that are not a brand's site; 1,832 distinct hosts, some with a page per location).
Pop-up brands: 218 page addresses for 254 brands. So the whole country is about 2,700 page reads and about 60 MB.

## Rung 2 record: showing them (built 2026-11-28)

* **Shop card** (`site/shopcard.js`, `shopcard.css`): the logo is an `<img class="mm-shop-logo" alt="" width="52" height="52" loading="lazy">` laid over
  the drawn tile (the tile stays under it while it loads and when it fails: `site/cards.js` removes a broken image); the photo is
  `img/shops/<sha12>.webp` from this site (`width`/`height` set, lazy, inside the 4:3 frame, so nothing shifts) with the caption
  **"Photo: <shop> website"** (the credit text the record already had) or "Photo: brand site", linked to the page the picture came from,
  and **Remove my image** beside it. A hotlinked `image_url` is only the fallback for a shop with no local copy. File names are checked
  against `^(t/)?[0-9a-f]{12}(\.logo)?\.webp$` before they reach a `src`.
* **Pins and rows**: `site/data/shops-photos.json` now holds `img/shops/t/<sha12>.webp` (200 px, about 6 to 9 KB) for every shop that has a kept
  photo instead of the hotlinked original (often 0.2 to 2 MB), and `image_url` leaves the shop's details when the local photo exists.
* **Remove my image**: `report/?shop=<id>&reason=remove-image` (shop cards) and `report/?brand=<handle>&reason=remove-image` (brand cards).
  `functions/_lib/validate.js` accepts a `shop` or `brand` in place of `event` with reasons `remove-image`, `wrong-image`, `other`; the
  report lands in the same KV `report:<id>` queue as pop-up reports (`GET /api/queue?kinds=report`), with `shop` or `brand` and
  `reason: "remove-image"`. The form shows only the reasons that fit. What the daily or the command center does with a queued
  request: add the shop id (or brand handle, or a whole host) to `data/shop-images-blocked.json`
  (`{ "shops": { "<id>": { "reason": "remove-image", "date": "2026-12-02" } }, "brands": {...}, "hosts": {...} }`), then run
  `npm run shops:images -- --limit 0`, which prunes the files nothing points at and rebuilds the slim files. The runner never
  fetches a blocked host again, and a blocked shop or brand has no reference in any slim file.
* **Pop-up brands**: `writeBrands` (`ingest/lib/enrich/brands.js`, used by `npm run brands` and the watch step) sets `picture_local`
  to the brand's own-site photo thumb and `picture_page` to its source page; the brand card and the brand pin already prefer
  `picture_local`, so the Instagram-hosted picture stops being shown for those brands. `picture` is left alone (the SEO counts read it:
  `brandsWithPicture`), and a brand without an own-site photo keeps its current picture. The brand card gets a "Photo: brand site /
  Remove my image" line.
* **City pages**: the shop's logo over its initials tile (`tools/city-v2.js`, `<img class="pg-logo" alt="">` inside the tile, initials kept in the
  markup). `tools/seo-lib.js` sets `<img class="pg-logo">` aside in `hashInput` (as it does the footer follow line), and the tpl 2 hash reads
  words, links and JSON-LD only. **Proof**: `npm run pages` with and without `data/shop-images.json` gives the same hash and lastmod for
  all 3,539 pages in `data/pages-lastmod.json` (0 differences); `test/shop-images-site.test.js` repeats it on the built city, state, brand
  and world pages. No JSON-LD `image` or `logo` is added in this lane (that would change SEO parts: a later, deliberate step).
* Screenshots: `docs/screens/images-2026-11-28/` (a shop card at 390 and 1440 with logo header and photo credit, a Raleigh city row with logos at 390 and 1440).

## Rung 3 record: across America (run 2026-11-28)

Run by state, largest first (CA, then NY, TX, FL, WA, then the rest in three groups), each batch committed on its own with its numbers in
the commit message; the hold rule (more than a quarter of a batch's assets platform defaults or the same picture under different brands)
never fired: the worst batch was TX at 14.8%.

| Batch | Commit | Pages read | Shops with a logo | Shops with a photo | New files | MB | Default or duplicate share |
|---|---|---|---|---|---|---|---|
| NC (pilot) | 6994e0e75 | 93 | 87 of 110 | 89 | 196 | 2.05 | 11% |
| CA | 5fb2193f5 | 654 | 894 of 1,066 | 827 | 739 | 7.21 | 5% |
| NY | 32f368351 | 226 | 221 of 348 | 287 | 350 | 4.11 | 11.7% |
| TX | 3001f437e | 173 | 173 of 229 | 163 | 226 | 2.17 | 14.8% |
| FL | 789728f6c | 126 | 153 of 184 | 146 | 213 | 2.25 | 5.1% |
| WA | 76b03e9f3 | 80 | 89 of 106 | 79 | 135 | 1.49 | 5.6% |
| IL PA MA OH MI NJ | 802056dbb | 421 | 458 of 622 | 469 | 529 | 5.94 | 5.6% |
| GA VA CO AZ OR NV MD MN WI TN DC MO SC HI | 2feb3919b | 441 | 491 of 663 | 473 | 582 | 5.91 | 13.9% |
| the other 25 states | c1fd948d0 | 240 | 218 of 307 | 190 | 318 | 3.00 | 7.2% |
| pop-up brands | b6f16e9fc | 211 | 129 brands | 152 brands | 386 | 3.69 | |
| retry of 176 failed pages | e082091ee | 176 | +35 | +14 | 60 | 0.38 | |

(A chain's page is read once, in the batch of the state where it has most shops, and covers its shops in every state; the columns
above count the shops in the states named. The final totals per state are below.)

### A logo is not a photo (added after the first full run)

42 & Lawrence set its logo inside a thick black frame as its `og:image`; as a hero photo it looked broken (the bars are in the source: a 400 x 400
JPEG; the card's 4:3 `object-fit: cover` crops the frame's top and bottom and leaves two side bars; the WebP is the same picture). The picker
now refuses a "photo" that (a) has the same source address or sha as the page's logo, (b) looks like a logo: the two most common colours (3 bits a
channel, 64 x 64 sample) cover 80% of the pixels, or two opposite edges are wide uniform bands of a colour the middle does not share, or (c) is
square or nearly square and under 800 px wide, which is tried only when no other candidate passes. The logo is kept. `--recheck-photos` applies
the same rules to the pictures already on disk with no network: **567 of 1,845 photos were set aside** (519 look like a logo, 47 small squares, 1 the
logo's own address; CA 223 pages / 405 shops, NC 22 / 31, NY 36 / 53, TX 35 / 45; 1,002 shop rows in all, Peet's wordmark being many of them), and the 696 flagged
pages were read again so the next candidate could take over: a photo came back on 476 shop rows. A templated address (`?w={width}`, Contentful) is now asked for at 1,200 px,
which gave Peet's real hero photo to its 438 shops. Source width and height are recorded on every new asset (`src_width`, `src_height`). Tests:
`test/shop-images-logo.test.js` (the real 42 & Lawrence file is read as a logo by Chrome; synthetic framed, barred and product samples; the runner skips a photo that is the logo
and prefers a wide candidate to a small square; the recheck).

### Totals, per state (shops that may be drawn, from `data/shops.json`)

| State | Site shops | Own-site page read | With a logo | With a photo | With either |
|---|---|---|---|---|---|
| CA | 1106 | 1066 | 900 | 769 | 968 |
| NY | 362 | 348 | 225 | 264 | 321 |
| TX | 257 | 229 | 180 | 146 | 210 |
| FL | 192 | 184 | 155 | 124 | 172 |
| IL | 155 | 140 | 103 | 89 | 121 |
| PA | 126 | 116 | 71 | 82 | 98 |
| WA | 115 | 106 | 89 | 66 | 100 |
| NC | 114 | 110 | 87 | 75 | 100 |
| MA | 103 | 95 | 62 | 77 | 90 |
| OH | 100 | 86 | 55 | 57 | 74 |
| NJ | 99 | 94 | 80 | 72 | 91 |
| MI | 98 | 91 | 44 | 59 | 78 |
| GA | 89 | 80 | 65 | 43 | 71 |
| VA | 85 | 81 | 61 | 53 | 71 |
| CO | 73 | 73 | 50 | 52 | 70 |
| AZ | 67 | 61 | 49 | 46 | 59 |
| OR | 64 | 61 | 49 | 41 | 53 |
| NV | 54 | 51 | 43 | 42 | 49 |
| MD | 45 | 44 | 36 | 21 | 38 |
| MN | 42 | 38 | 27 | 22 | 29 |
| WI | 38 | 27 | 22 | 13 | 23 |
| TN | 34 | 32 | 28 | 25 | 30 |
| DC | 33 | 33 | 15 | 25 | 29 |
| MO | 33 | 27 | 18 | 10 | 21 |
| SC | 30 | 27 | 20 | 19 | 22 |
| HI | 28 | 28 | 20 | 17 | 23 |
| IA | 27 | 14 | 13 | 4 | 13 |
| CT | 26 | 25 | 21 | 19 | 25 |
| UT | 26 | 23 | 20 | 14 | 22 |
| IN | 25 | 18 | 7 | 9 | 10 |
| LA | 25 | 24 | 17 | 13 | 21 |
| AR | 23 | 20 | 15 | 14 | 17 |
| OK | 22 | 21 | 16 | 14 | 19 |
| KS | 20 | 17 | 12 | 11 | 14 |
| NM | 17 | 17 | 15 | 14 | 16 |
| KY | 16 | 12 | 7 | 5 | 7 |
| NE | 16 | 15 | 11 | 10 | 14 |
| NH | 14 | 14 | 12 | 6 | 13 |
| AL | 13 | 12 | 10 | 5 | 10 |
| RI | 13 | 13 | 12 | 7 | 12 |
| ID | 10 | 9 | 7 | 5 | 9 |
| WV | 9 | 9 | 4 | 2 | 4 |
| ME | 8 | 8 | 4 | 3 | 5 |
| AK | 7 | 5 | 4 | 3 | 5 |
| MS | 7 | 7 | 3 | 3 | 3 |
| ND | 6 | 4 | 2 | 2 | 2 |
| MT | 5 | 5 | 2 | 0 | 2 |
| SD | 5 | 4 | 1 | 0 | 1 |
| VT | 4 | 4 | 3 | 3 | 4 |
| WY | 4 | 4 | 0 | 0 | 0 |
| DE | 3 | 3 | 2 | 2 | 2 |
| **US** | **3893** | **3635** | **2774** | **2477** | **3261** |

* **3,893** US shops on the map; **3,635** have an own website (the other 258 have none, or only an Instagram, Facebook, link-page,
  delivery or booking address, which is never read). **2,774 have a logo (76% of those read), 2,477 a photo (68%), 3,261 at least one (90%).**
  Before the logo check the photo count was 2,735; 258 shops lost a "photo" that was a logo.
* **Distinct pictures:** 1,907 page addresses with a logo, 1,607 with a photo (chains share one file). Pictures refused because two or more
  different brands used them (platform defaults and stock): 31, dropped everywhere and remembered in `data/shop-images.json`.
* **On disk:** `site/img/shops` is **46 MB in 3,280 files** (expected 55 MB in 3,200). The site is about 9,950 files of the 20,000 Cloudflare
  Pages allows, and `site/data/shops-photos.json` fell from 460 KB to about 320 KB (local names are shorter than CDN URLs).
* **Failed reads still open:** about 140 pages (404, 429 rate limits, 403, no connection). The 429s are chains that throttle us; the daily
  `shops-images` step tries them again every 3 days.
* **Pop-up brands:** 551 brands, 254 with an own website on 218 page addresses. **113 brands have an own-site photo** after the logo check
  (152 before). Before: 78 brands had a picture, 70 of them Meta-hosted. **12 of those 70 are replaced by the brand's own photo; 58 brands remain on
  Meta-hosted pictures.** To keep `site/data/brands.json` under its 400 KB cap the lowest-followed brands lose their latest post when needed
  (`fitBudget` in `ingest/lib/enrich/brands.js`).
* **Lastmod:** with all the logos in place, 878 city pages carry 3,116 logo tags, and `npm run pages` with and without
  `data/shop-images.json` still gives the same hash and lastmod for all 3,539 pages (0 differ).
* **Credit and takedown:** every photo shows "Photo: <shop> website" (the pipeline's existing credit text) or "Photo: brand site",
  linked to the page it was taken from, and "Remove my image" opening `report/?shop=<id>&reason=remove-image` (brand cards:
  `?brand=<handle>`). The request lands in the KV `report:` queue (`GET /api/queue?kinds=report`); acting on it means adding the id to
  `data/shop-images-blocked.json` and running `npm run shops:images -- --limit 0`, which drops the files and the references and keeps
  the host from being fetched for that id again. Every asset is recorded with its source URL, page URL, fetch date, size and sha in
  `data/shop-images.json`.
* **Daily:** `shops-images` (100 page reads or 20 minutes a day, soft step) keeps it fresh; documented in `docs/DAILY-RUN.md`.
* A chain with a page per location is many page reads, not one (Peet's: about 150 pages for 438 shops); only chains whose shops all list one address are one read.

### Known limits

* The logo check is a heuristic: a few real photos on a white ground are set aside (the logo shows instead), and a few round logos still pass as photos.
* A page that only shows its pictures after JavaScript runs, or has no `og:image` and no hero `<img>`, gets nothing (164 pages).
* The first read per host takes one page; a site with a separate "about" or "gallery" page is not crawled further.
* Pictures are the brand's own; nothing is taken from Instagram, Facebook, Google, Yelp or Tripadvisor, and no stock. If a brand
  later removes its image from its site, the next 30-day read drops it (the file is pruned when nothing points at it).
