# Discovery yield

Written by `npm run discover -- --report` on 2026-11-23 13:34 UTC. Real numbers from that run, zeros included.

Columns: fetched = network fetches this run (cache hits are free); candidates = dated readings the extractor made; dated = starting today or later; geocoded = a real pin (not the city centre); promoted = confirmed or likely and kept (on the map now, or promoted from `data/review/` by the next `npm run ingest`); dropped = by reason (quality rule id, no state, a better source has it).

| source | fetched | candidates | dated | geocoded | promoted | dropped | note |
|---|---|---|---|---|---|---|---|

- fetched: 0
- candidates: 0
- dated: 0
- geocoded: 0
- promoted: 0

## Population lane, rung P1 (2026-11-23 evening)

Real numbers from the lane's runs; zeros included. Baseline 717 events, 373 upcoming, 105 cities in 34 states plus DC.

| source | fetched | candidates | dated | promoted | dropped | note |
|---|---|---|---|---|---|---|
| eventbrite city walk, cursor 130 to 157 plus 30 sitemap-seeded places (Eventbrite's own sitemap lists /d/<st>--<place>/matcha/ pages: Gilroy, Norman, Castroville, Smyrna ...) | 44 | 33 | 95 matcha events read | 0 new | 0 | Every event was already on the map; HTTP 429 after about 30 fetches |
| eventbrite, 30 biggest metros and suburbs, 3 tries 10 minutes apart | 1 | 0 | 0 | 0 | 0 | HTTP 429 on every try; stopped at the retry limit |
| allevents, 30 biggest metros and suburbs | 39 | 13 | 16 | 1 | 1 | The one new row was KINKA "Matcha 101 Whisk & Sip" (ticketed 45-minute class), dropped with its two upcoming siblings (overrides) |

Checked and closed this rung, with why (all read-only, robots respected):

- brand sites (38 real websites in data/sources.json, home page plus /pages/events, /pop-ups, /events, /find-us, /locations, /schedule): no new dated pop-ups; the dated lines were Makers Mart Sacramento (Dec 12, a market, matcha vendor not named), Matcha Fest Miami (Dec 12, already on the map) and past dates.
- Eventeny: robots allow /, but q=matcha does not filter, and none of its 70 MB of sitemap slugs (events, business pages) contains the word matcha.
- Posh (posh.vip): /e/ pages are allowed for everyone, but explore and event listings are client-rendered and its sitemap lists only static pages.
- Partiful: private invite links, no public listing.
- SweatPals: robots allow its day sitemaps (21,281 URLs); 18 slugs say matcha, all fitness classes (pilates, twerk cardio, yoga); event pages carry no Event JSON-LD. Not built.
- Luma keyword search: api.lu.ma/search answers 401 "not signed in"; the place crawler stays the route.
- Meetup events sitemap: slugs carry ids only, no titles.

## Host-venue calendars (markets adapter, 2026-11-24, second Population window)

`ingest/lib/sites/markets.js` gained eight host venues our own events already name (SoWa Boston, Texas Farmers' Market at Mueller, The Village District, Downtown Raleigh Partnership, RiNo Art District, Portland's Pearl District and Temescal farmers markets, Grant Park Market) and a reader for pages that list event cards (`calendarCards`: "EVENT / title / blurb / date / Learn More"). A matcha card is paired only with the dates printed inside its own card, never with the page's other dates (the roster-by-date pairing would have given the Village District Saikō card the Santa photos' dates), and days our data already holds for that brand and city are skipped (`knownOnDay`). Dry run on the live pages: 8 hosts, 45 pages, 1 matcha card (Village District, Saikō Matcha Pop Up, Nov 27 and 28), both days already in our data, so 0 new events; the other seven hosts carry no matcha text and no Event JSON-LD today. The Downtown Raleigh and RiNo pages list no card markers; Downtown Raleigh and RiNo are read for JSON-LD events only. Fixture test: `test/markets-calendar.test.js`.

## Own-site schedule reader (`ownsites`, 2026-11-25, third Population window)

`ingest/lib/sites/ownsites.js`, registered in `ingest/lib/sites/index.js` as a review-only site (`npm run discover -- --only ownsites --no-social-search`); tests `test/ownsites.test.js`. For every active source with its own website that the `website` adapter does not already read (14 of the 239 sources), it reads the home page and up to two same-host pages the home page links as events, upcoming, schedule, calendar or pop-ups (at most three requests a source, robots.txt through the shared gate). It keeps only lines under an events-type heading that stands once on the page (a nav link repeated in the header and footer is not a heading), up to the next section heading, and only a dated line whose printed text also carries a time of day; the lines before and after a date line (venue, time) travel with it. Nothing outside such a block is an event, and the finds go to `data/review/` (never straight to `data/events.json`), where `npm run ingest` promotes only confirmed or likely items.

First run: 14 sources, 30 pages, 1 source with a block. Littlefoot Matcha's find-us page printed two dated lines: Saturday Nov 28 10am-2pm (Small Business Saturday, 540 St Albans Dr, Raleigh) and Thursday Dec 3 4-7pm (UNCG Alumni Center, Greensboro). Both came out `unsure` with the city taken from the source (Greensboro) and "pin at the city centre"; the Nov 28 one is a Raleigh address on the page, so a hand check should settle both (public page, date, time and address are printed). The Saikō shape itself (heading "Upcoming Events", dated lines, venue on its own line) is covered by the test fixture; Saikō has a `schedule_url` and is read by the `website` adapter. 13 of the 14 sources are pop-up brands whose home page prints no events block today: the reader returns nothing for them rather than guess.

## Own-sites lane (2026-11-29): brand sites, Beacons, Shopify and Square

Branch `claude/lane-ownsites-1ed40f`. Rules: robots.txt through the shared gate, no bot check worked around, no headless browser, no model calls, nothing stored that a page does not print.

### Rung 1: every brand site we know (`ownsites`)

`ingest/lib/sites/ownsites.js` now plans its hosts from every active source with a website of its own and every `watching` account in `data/watchlist.json` with one (read-only), one entry per host, hosts another adapter reads through a `schedule_url` left out, role `host` accounts left to the hosts reader, watch-list accounts with no source record under a pseudo source `ownsites:<handle>`. Pace: 60 hosts a run (`OWNSITES_HOSTS_PER_RUN`), longest-unread first from `.cache/ownsites-state.json`, robots.txt plus three pages a host, a 400-fetch cap. `npm run discover -- --only ownsites --plan` prints the plan and fetches nothing.

Plan on 2026-11-29 (nothing fetched): 93 hosts qualify (57 through a source, 36 watch-list only; 14 before this rung), 93 never read, 60 this run, at most 240 fetches.

### Rung 2: Beacons pages (`beacons`)

`ingest/lib/sites/beacons.js` reads `beacons.ai/<user>` for every source and watching account on it (3 today: Himori Cafe, Newbery Street Coffee Roasters, studio bubby; linktr.ee stays skipped), with the Linktree reader's rules: a dated pop-up line is an item, schedule links and ICS feeds are leads, and a link to the brand's own site goes to `.cache/beacons-sites.json`, which `ownsites` reads as extra hosts on its next run. Test: `test/beacons.test.js`.

Real run 2026-11-29: `https://beacons.ai/robots.txt` answers 200 with nothing disallowed, so the gate opens; the first profile page answers HTTP 403 from Cloudflare ("Sorry, you have been blocked ... This website is using a security service"), the site budget stops the run there, and no page is read around it. Yield: 3 pages planned, 0 answered, 0 items, 0 leads, 0 own sites. The reader stays registered so a day Beacons lets the project User-Agent through costs nothing to pick up; until then the three accounts' schedules are not readable by us and the Graph profile is their only readable surface.

### Rung 3: Shopify and Square events pages (`shop-events`)

`ingest/lib/sites/shop-events.js`, used by `ownsites` inside its per-host loop (the home page is already in hand). Shopify is told from the home page (cdn.shopify.com, /cdn/shop/ or Shopify.theme); the store's own `/products.json?limit=250` (public JSON, allowed by Shopify's default robots.txt; the fetcher checks each store's own file) is one fetch for every product. A product is an event when its title carries a date the extractor reads and the title, type or tags carry an event word; the item is the title plus the body's dated, timed or address-like lines, URL `/products/<handle>`; a product not updated in 120 days is last season's; the extractor drops past dates. On a store's own events page (linked from the home page; blind probes of /collections/events, /pages/events and /pages/pop-ups answered 404 on all four stores tried, so no URL is guessed) every dated, timed line counts. Square Online stores (`*.square.site`, or editmysite.com assets with square.online) are empty shells whose text loads through the site's CMS API in the browser; /s/appointments answered 404; they are counted (`stats.square`) and left alone. Tests: `test/shop-events.test.js` (a products.json in the shape of rocky's matcha's real one, an events page of cards, a Square shell).

Check on the real rocky's matcha `products.json` (83 products, read 2026-11-29): 0 event items, which is right (every title is a blend, a kit or a utensil). The run's own numbers (stores found, products read, dated items) come with rung 5.

### Rung 4: richer date and venue reading on brand pages

What `ownsites` keeps grew in four ways, all in `ingest/lib/sites/ownsites.js` and `ingest/lib/sites/shop-events.js`, with a fixture test on four real pages fetched 2026-11-29 and saved with scripts, styles and attributes stripped (`test/fixtures/ownsites/`, `test/ownsites-fixtures.test.js`):

- Heading words: "where we'll be", "catch us", "see you at", "find us irl", "upcoming dates", "this week(end)", "this month", "tour", "residency" join "upcoming events" and the rest; events-page links also follow "where to find", "locations" and "visit".
- Cards, lists and tables on a dedicated page (address says events, pop-ups, schedule or calendar): when the page has no events heading of its own, it is read as cards. Calendar widgets print a date one token a line ("Dec" / "6" / "Sun" / "2:00 pm" / "-" / "4:00 pm"), so runs of short lines are joined first; a card is the dated line, the line before it (a title) and up to four lines after it (title, venue, address) until the next card's date or title, a long paragraph or a button; a following line naming the same day ("Matcha Set! 12/06") is the same card; a repeated line is navigation unless it is a street address (the venue's street repeats under every card). Fixture: Cafe Monet's Austin events page (a pottery studio; 11 cards come back whole with date, time, title and street, and the quality rule drops the "Matcha Set" cards as classes, which is right).
- Explicit dates only: a bare weekday on a brand page ("monday - friday 10am - 4pm", "Saturday-Thursday 11:00am–6:00pm") is opening hours or a standing day, never one event. Before this the Blue Willow calendar page gave two "events" that were its shop hours and Littlefoot's find-us page gave a storefront's weekday hours as a pop-up. Fixtures: Littlefoot Matcha find-us (two dated pop-ups kept, the two storefronts' hours dropped), Blue Willow Teaspot calendar (nothing).
- Recurrences as series leads: a line with a weekday rule and a time ("Overland Park Farmers Market | 8am-12pm | Every Saturday") becomes a lead of kind `series` in `data/discover-leads.json` (weekdays in the `data/series.json` shape, 0 Sunday), unless `data/series.json` already holds an active series of that source whose venue or recheck pattern the line names. Nothing is projected: a series row needs a place a person has checked (docs/SERIES.md). Fixture: HerCafe's home page (one lead; none once the existing `hercafe-overland-park` row is passed in).
- Venue from a map link: when a dated line names the text of a Google or Apple Maps link and not the address the link carries (`?q=`, `/place/`, `/search/`, `/dir/`), the address is appended so the extractor has a street.
- Also fixed from the dry run: one host's HTTP 403 stopped the whole run (33 hosts unread after minsmatcha.com); a blocked host is now skipped and counted (`stats.blocked`) and the run goes on.

Dry run over the cached pages (2026-11-29, before rung 4's rules): 93 hosts, 148 pages, 24 Shopify stores and 4 Square stores among them, 4 event products, 3 hosts with dated items. Rung 5 runs it for real with the new rules and records the yield.
