# International (lane-international, started 2026-11-28)

Steven, 2026-11-28: "we need to expand this to start supporting the entire global", "at least major matcha places", "Dubai, all of europe, america, canada", Mexico and Latin America, Tokyo, Kyoto, Seoul, Singapore, Australia. Budget: at most 20% of the weekly all-models limit for the whole expansion. Why now: the metrics panel shows GB as the second visitor source (56, against NC 74), then NL 19, SG 13, FR 9, PL 9: about 26% of listed visitors are outside the US and every one of the 3,945 rows in `data/shops.json` was in a US state or DC.

Order of work: (1) UK, Netherlands, France, Poland, Singapore, where the traffic already is; (2) Dubai, Canada, the big European capitals; (3) the rest of Europe, Mexico and Latin America, Tokyo, Kyoto, Seoul, Australia. Dedicated matcha shops (tier `shop`) go first everywhere. `serves` rows outside the US come only after every city in scopes 1 and 2 has its shops.

## The schema (rung 1)

`country` is on every shop row and every event row: an ISO 3166-1 alpha-2 code, upper case (`US`, `GB`, `NL`; the code for the United Kingdom is `GB`, not `UK`). A row written before the field existed is a US row, and `data/shops.json`, `data/events.json` and `site/data/events.json` were backfilled to `US` by `tools/backfill-country.mjs`. The helpers live in `ingest/lib/country.js` (`normCountry`, `countryOf`, `withCountry`, `shardKey`, `COUNTRY_CODES`); `test/country.test.js` fails if any row has no valid country.

| Field | US rows | Rows elsewhere |
|---|---|---|
| `country` | `US` | the ISO code |
| `state` | the two-letter state or DC, required | `null`; never an invented two-letter code |
| `region` | absent | Overture's admin-1 name (`addresses[].region`: "ENG", "Île-de-France", "Ontario"), optional |
| `zip` | five digits | the postal code as printed ("W1D 4TQ", "1015 CJ"); the field keeps its name so US code and files do not change |
| `address` | starts with the street number | has a digit somewhere ("Prinsengracht 12" and "12 Old Compton St" both count) |
| id (`brand:web-<name>-<x>-<city>-<address>-<hash>`) | `<x>` is the lower-case state, as before | `<x>` is the lower-case country code, so no US id changed and a London id cannot collide with a US one |

Curated rows (`data/shops-<region>-<part>.json`, `ingest/lib/shops/curated.js`) take `country` and `region`; `checkRow` sends a row with a non-US country through `checkRowIntl`. A `country` that is not an ISO code holds the row ("country is not an ISO 3166-1 alpha-2 code"). Everything US stays on the old path byte for byte.

The geocoder (`ingest/lib/geocode.js`) used to ask Nominatim and Mapbox for `countrycodes=us` only. It now takes the row's country: US rows ask exactly as before and keep their cache keys; other countries use cache keys prefixed with the country code and ask with that country. An Overture place brings its own coordinates and is not geocoded at all.

Events: `country` and optional `region` are in the event schema (`data/schema/event.schema.json`), in `FIELDS` of `ingest/lib/write.js` (`clean` defaults country to `US`), and `keepEvent` no longer drops a non-US event for having no state.

## Slim data files and the loader

`data/shops.json` stays the source of truth. The site gets:

- `site/data/shops.json`, the slim first-paint list. A US row is exactly what it was; a non-US row also carries `country` (a row with no `country` is a US row, so a page cached under an older `app.js` still draws US pins).
- `site/data/shops/<ST>.json`, card details, one file per US state (`CA.json` is California).
- `site/data/shops/intl/<CC>.json`, card details, one file per other country (`intl/CA.json` is Canada, `intl/GB.json` the United Kingdom). The `intl/` folder keeps Canada away from California on a case-insensitive disk and in the URL space. Shards for a state or country that lost its last shop are removed.
- `site/data/shops-photos.json`, unchanged.

`site/app.js` (`shardOf`) reads the shard from the row's own `country`; it makes no US assumption. `ingest/lib/site-shops.js` writes the files (`shardName(row)` takes a row or a state string). If one country grows past about 75 KB compressed in one file (the size of CA.json today), split it by region as `intl/<CC>-<region>.json`; no country is near that.

## Keys: city pages, slim files, metrics

- Slim files: US by state, everything else by country (above).
- City pages today are `site/city/<st>/<slug>/` and the state hubs `site/state/<st>/`, keyed on the state, from `data/cities.json` (US Census, 2,410 places). International city pages cannot share that key space (`ca` is a state and a country), so they get their own: `/city/<cc>/<slug>/` is NOT used; the planned form is `/world/<cc>/<slug>/` with a country hub at `/world/<cc>/` (rung 3), with the country name in the title where the city name alone is ambiguous ("Portland" has one in the US; "London, Ontario" and "London, UK" both exist). City pages stay on the v2 template and under the freeze test (`test/city-page-seo-freeze.test.js`, `docs/SEO-RULES.md`).
- Edge metrics (`functions/_lib/metrics.js`, `regionOf`) already key on Cloudflare's country: a US visitor is keyed by state (`regionCode`), everyone else by the two-letter country code, `??` when unknown. No metrics change is needed for the data model; the dashboard panel split belongs to the metrics lane (`site/m/` is not touched here).

## What stays US-only

- Yelp: leads only, nothing stored (`docs/YELP-TERMS.md`). The Yelp Fusion lookups and `ingest/yelp.js` are not run outside the US, and no Yelp content reaches a non-US row.
- The Census city list (`data/cities.json`), `fillState` (zip ranges and nearest city), `stateFromZip`, the state name table and `STATES` in `ingest/lib/shops/curated.js`: US rows only. `fillState` and `normPlace` return a non-US row untouched.
- The metro boxes for OpenStreetMap shops (`ingest/lib/shops/boxes.js`) and the top-50-per-state discovery plan.
- Time zones for events outside the US: see the events rung.
- Google Places data is never used anywhere. Instagram only through the Graph API.

## Rungs

1. Country in the model (this document, `test/country.test.js`).
2. First markets: Overture candidates, readers, counts per country.
3. Pages and SEO.
4. Events and metrics.

Each rung is one commit on `lane-international`; reports go to the command center with before and after counts per country.

## First markets (rung 2, 2026-11-28)

How the rows were found: `npm run shops:overture -- --pull-intl --scope 2` reads the Overture places Parquet (release 2026-11-18.0) by the bounding boxes in `ingest/lib/shops/markets-intl.js` and keeps places whose name says matcha (Latin, 抹茶, マッチャ, 말차) or is one of the matcha-first chains, by Overture's own `addresses[1].country`. `npm run shops:overture -- --build-intl --scope 2 --confirm` turns them into core `shop` rows in `data/shops-zz-overture-intl-core.json` (the existing pipeline, `npm run shops -- --no-osm --no-brands`, merges them into `data/shops.json`). Same evidence rules as the US: a row is shown with `confirmed_via: "overture"` and `verified: false`; the own-site reader (`confirmCandidate`) reads the shop's own site and, when it prints the address, makes the row `own-site` (verified). Every row keeps its Overture id, coordinates and each source's license; nothing is geocoded (Overture's coordinates are used), nothing is invented, no Google Places and no Yelp data is involved.

Rules that differ from the US pull, and why:

- Confidence: Overture scores smaller markets lower (20 of 31 Dutch matcha places sit at 0.5 to 0.6). A cafe or tea room at 0.6 or more may stand on Overture alone, as in the US. A place at 0.5 to 0.6, a restaurant, bar or hotel named for matcha, or a place with no category is kept only when its own site confirms matcha (3 mentions or 3 distinct matcha drinks).
- Address: the number may follow the street name ("Prinsengracht 12"). In the UAE (and the Gulf, `ADDRESS_NUMBER_OPTIONAL`) addresses have no street numbers, so a street line is enough.
- City: Overture prints a locality in the local script; the Arabic UAE names are mapped to Latin (`cityLatin`), capitals are title-cased (`normPlace`, `tidyAddress`).
- `tz`: every non-US row gets its IANA zone in the slim file (`tzOf` in `ingest/lib/country.js`), so the card's "Open now" runs on the shop's clock.

Counts (shops on the site layer; US 3,893 before and after):

| Scope | Country | Before | After |
|---|---|---|---|
| 1 | GB | 0 | 33 |
| 1 | FR | 0 | 25 |
| 1 | NL | 0 | 20 |
| 1 | PL | 0 | 18 |
| 1 | SG | 0 | 11 |
| 2 | DE | 0 | 29 |
| 2 | ES | 0 | 23 |
| 2 | CA | 0 | 16 |
| 2 | CH | 0 | 11 |
| 2 | AT | 0 | 7 |
| 2 | BE, IT, CZ | 0 | 3 each |
| 2 | SE | 0 | 2 |
| 2 | PT, DK, AE | 0 | 1 each |
| 2 | IE | 0 | 0 (the one candidate has no street address) |

Held back for scope 3 (pulled, not added): JP about 91, MX 16, AU 14, KR 4. "serves" rows outside the US come only after the cities of scopes 1 and 2 all have their shops; none were added.

### What in the readers and the card is US-only

| Where | US assumption | Outside the US |
|---|---|---|
| `confirmCandidate` (`ingest/lib/shops/providers.js`) | the printed street number must lead the address and match; the zip compares the first 5 characters | a number after the street name is not seen, and UK and Dutch postcodes do not compare; the row uses Overture's address (`relaxAddress`) |
| `extractAddress` text fallback (`ingest/lib/shops/brandsites.js`) | a street suffix (St, Ave, Blvd ...) plus a US state | finds nothing; JSON-LD `streetAddress` and `openingHours` are read anywhere |
| `matchaDrinks` and `tools/shop-read.js` | English drink names, a price only with `$` | names come through, prices stay null; JP and KR menus are not read |
| `site/shopcard.js` | the clock came from the state | now `tz` first (fixed) |
| `site/app.js` distances and tours | miles everywhere: the list ("3 mi"), "Nearest ... mi", the "near you" tour within 60 miles, the nearest listed city within 30 miles (US city list) | stays miles until rung 3 sets km where it is the local unit |
| Card address line | "street, city, ST" | "street, city" (no state); the postcode is not printed |
| Phone | printed as the shop gave it | unchanged |

## Pages and the map (rung 3)

World pages (`tools/gen-world-pages.js`, rules in `docs/SEO-RULES.md`, "World pages"): `/world/` lists the countries, `/world/<cc>/` the cities of one country, `/world/<cc>/<slug>/` one city on the city look (hero with the skyline, a mini map, one card per shop with address, hours where the shop's own site prints them and Directions, questions, the other cities of the country). The country is in the URL and the title. English city names (Vienna, Warsaw, Munich) come from `cityLatin` in `ingest/lib/country.js`. A page exists for every city with a shop; it is in the sitemap only when it earns an index.

The map keeps opening on the US. Its range lock (`maxBounds`, US only) lifts when a move targets a place outside the US (`openWorld` in `site/app.js`: a shop card abroad, `?world=`, a typed city abroad, "Near me" from abroad, or a saved place abroad) and comes back when the view is over the US again. In the world view there is no `maxBounds` at all: MapLibre clamps the longitude to 180 when the bounds span the whole world.

Whichever needs less chrome: there is no new button. Three existing doors work abroad:

- the place box takes a city that has shops ("Amsterdam", "paris, france"; `data/world.json` lists them, `findWorldCity`), and "Near me" works from anywhere;
- `?world=gb/london` centres on a city page's city, `?world=gb` fits a whole country (the pages' "Open on the map" buttons use it);
- the home page's link block lists the countries (`<!-- world:start -->` markers in `site/index.html`, written by `npm run world-pages`).

`site/data/world.json` = `{ countries: [{ cc, name, n, bbox }], cities: [{ cc, slug, name, lat, lng, n }] }`.

Distances: the live map and the US pages still say miles. World pages print no distances. Switching the live map to km for metric countries is the one item left from the readers audit.

## Events and the daily report (rung 4)

- A pop-up source abroad carries `home_country` (ISO code) and, for a country with several zones, `tz` or `home_lat` and `home_lng` (`sourceTz` in `ingest/lib/country.js`). `ingest/lib/extract.js` reads the country from a hint (`hints.country`) or the source, drops the state (outside the US the admin-1 region is not a state), keeps a candidate that names only a city, and reads dates on the source's own clock. The candidate, the event record (`clean` in `ingest/lib/write.js`), the geocoder (`countrycodes` follows the country) and the slim events file (`country` only when it is not US) carry it.
- The own-site reader (`ingest/lib/sites/ownsites.js`) and the host-venue adapter (`ingest/lib/sites/markets.js`, a market entry takes `country` and `tz`) accept non-US venues. No non-US market or brand site was added: each needs its own page checked first (nothing invented), and no pop-up abroad is in `data/sources.json` yet. Until one is, `data/events.json` has no event outside the US.
- Still US-only on purpose: `ingest/lib/sites/luma.js` and `ingest/lib/mato-city.js` skip non-US venues; the Eventbrite, Ticketmaster and Yelp events readers use US searches; the Instagram watch list reads hashtags for US places. Event JSON-LD (`eventLd`) names the event's own country.
- Reports: `docs/DAILY.md` gets `- By country: US shops 3893, events 713 (380 upcoming); GB shops 32, events 0 (0 upcoming)` as soon as a country other than the US has a row (`countryLine` in `ingest/daily.js`); `tools/daily-status.js` writes it as `countries` into `site/data/daily-status.json`. The edge metrics already key on the visitor's country; `site/m/` and `functions/` were not touched.

## Scope 3 added (2026-11-28)

Same rules, run with `--scope 3`. Japan, Korea and Mexico City print localities in wards and local script, so `metroOf` in `ingest/lib/country.js` names the metro by coordinates (Tokyo, Uji, Kyoto, Osaka, Seoul, Mexico City); a place whose only locality is in non-Latin script and outside those boxes is not usable (no name a page can print). After this the shops on the map outside the US were 281 (US 3,893), in 130 cities in 21 countries, with 152 world pages, 55 indexable. Scope 3: JP 44 (Tokyo 22, Kyoto 11, Uji 3, Osaka 4), MX 16 (Mexico City 5), AU 13 (Sydney 4, Melbourne 3, Adelaide 2), KR 3 (Seoul 2).

Cities from the brief with no page: Toronto, Rome (Overture has no usable matcha-named place there), Dubai has one shop (noindex). Ireland (Cork) has one candidate with no street address. "Serves" rows abroad were not started: they need menu reading in each language and the brief puts them after every city of scopes 1 and 2 has its shops.

## Handover note (2026-11-28)

A watch run that straddles a deploy of this lane can write `data/events.json` with the pre-merge code, which leaves event rows without `country` (and `region`) and fails the schema and country tests. It happened once, between the merge to main and the test run; the fix was to rewrite the file through `writeEvents` (`ingest/lib/write.js`), whose `clean` defaults a missing country to US. `node tools/backfill-country.mjs` does the same for `data/events.json`, `data/shops.json` and `site/data/events.json`, and is safe to run again.

## Held out by the own-site read, and Overture confidence (for the next pass)

Overture confidence (`conf`) in the pull: 0.5 is the floor of the pull; 0.6 or more lets a cafe or tea room stand on Overture alone; 0.5 to 0.6, restaurants, bars, hotels and places with no category need the shop's own site to show matcha (`needsOwnSite` in `ingest/shops-overture.js`). Twenty of the 31 matcha-named Dutch places sit at 0.5 to 0.6, so a lower floor would add shops in the Netherlands, Italy and Poland first.

Places the own-site reader held back in the scope 1 to 3 run (a place with a website that did not pass): site not readable 43, barely mentions matcha 34, fewer than three matcha drinks on the menu page 28, menu is a PDF 5, menu is pictures only 6 (the PDF and picture menus can be read with the PDF getter and are the cheapest to revisit). Rows that needed the site and had none (about 50) are not listed anywhere; rerun `--build-intl --scope 3 --confirm --held-out file.json` style listing before the next pass.

## Gap round (lane-international-2, 2026-11-28)

Overture had nothing left for Dubai, Canada, Italy and Korea, so four workers searched the web and confirmed each shop on its own page (`data/shops-intl-ae.json`, `-ca`, `-it`, `-kr`, the curated-row shape of `docs/SHOPS-WORKER.md` plus `country` and `region`). Tavily was out of quota (HTTP 432), so discovery used the harness web search; every row still needs a public page the worker read with `tools/shop-read.js`. Added 18 shops: AE 5 (The Matcha Tokyo: Dubai 3, Abu Dhabi 1, Sharjah 1), CA 9 (Toronto 5 rows from Matcha Matcha, Matcha Haus and Daigyo; Montreal 2: Tsujiri, Daigyo; Calgary 1: Tsujiri), IT 1 (Florence, Sadū Matcha), KR 3 (Seoul, METCHA). Totals: AE 6, CA 25, IT 4, KR 6; 299 shops outside the US in all (US 3,893; 4,192 on the map; 156 world pages, 62 indexable). Earlier counts of 333 and 351 in the reports of this lane were wrong (they counted rows of `data/shops.json` that are not on the map). Still none: Ottawa, Rome, Busan; leads that could not be confirmed (no own site, or the site would not load) are ChaChaLab (Rome), Maison Cha Cha (Dubai), Be'o (Calgary), Uji Cafe (Ottawa), The Matcha Club (Milan, no printed address), Matcha Haus Atelier (Montreal). The Matcha Tokyo Ossington (Toronto) was dropped: its own page says "coming soon". The three METCHA rows carry Korean-only addresses that Nominatim cannot match as printed; their coordinates are `data/overrides.json` entries from a Nominatim lookup of the printed street and number.
