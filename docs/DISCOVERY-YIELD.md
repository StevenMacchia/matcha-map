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

### Rung 5: the real run (2026-11-29 23:15Z, page cache cleared first, every host in one run)

`npm run discover -- --only beacons`, then `OWNSITES_HOSTS_PER_RUN=93 npm run discover -- --only ownsites --verbose`. No Instagram Graph call anywhere in this; no model call. The run's data writes (data/events.json, site/data/events.json, data/decay.json, data/watchlist.json, data/review/2026-11-29.json) were restored afterwards and are not committed; the six review items are copied to the command center's shared notes folder (`ownsites-run-2026-11-29-review-items.json`).

| measure | value |
|---|---|
| hosts planned | 93 (57 through a source, 36 watch-list only) |
| hosts read | 93; 9 skipped (2 robots.txt disallow all, 2 robots.txt 401 or 403, 1 unreachable, 2 blocked with HTTP 403 on the page, 2 unreachable pages) |
| network fetches | 253 ownsites + 2 beacons (255; the cap is 400) |
| pages that answered | 238 (157 content pages, the rest robots.txt) |
| Shopify stores | 36 of 93 hosts; 36 `products.json` reads; 4 event products (3 Blue Willow Teaspot classes and tastings, 1 phone-case event) |
| Square Online stores | 5, counted and not read |
| dated items read | 30 raw lines from 7 hosts, 23 extractor candidates |
| written to data/review/ | 6 (quality rules dropped the rest: pottery classes, tea workshops, phone cases, non-matcha gatherings) |
| confirmed or likely | 0; all 6 are `unsure` |
| dated today or later | 1 (Littlefoot Matcha, Dec 3, Greensboro NC: already on the map from the Nov 25 run) |
| in a state's 15 largest cities | 6 of 6 review items (Washington DC, Greensboro NC), 0 of them new |
| series leads | 0 (HerCafe's "Every Saturday" line is the `hercafe-overland-park` row already in data/series.json, so it is rightly not proposed) |
| `npm run ingest` would promote | 0 from this run (the same `promote()` rule over the whole review folder: 985 items, 6 new from other sites, 0 from ownsites or beacons); by city: none |

The ten best readings, all read correctly and none a new event:

1. https://littlefootmatcha.com/pages/find-us: "small business saturday @ north hills saturday november 28th 10am - 2pm 540 st albans dr" (past by a day at run time; it was on the map).
2. https://littlefootmatcha.com/pages/find-us: "study hall thursday, december 3rd 4-7pm free matcha @ the alumni center" (on the map since Nov 25; unsure because the page prints no city).
3. https://shopkaleidos.com/pages/events: "KALEIDOS CAFÉ ft. Dimatchai Saturday | Oct 25, 2025 (11am-3pm) Matcha & vintage!" (a dated matcha pop-up, a year old: the brand's events page is not maintained).
4. https://shopkaleidos.com/pages/events: "KALEIDOS CAFÉ ft. Grafika Coffee & Cha Cha Flowers Saturday | Oct 4, 2025 (11am-3pm)" (same page, same age).
5. https://wanyenslc.com/events: "SLC Matcha Event Sunday, August 9, 2026 11:00 AM" (past).
6. https://wanyenslc.com/events: "Thai Spring Market Saturday, April 11, 2026 12:00 PM" (past).
7. https://motlinkinbio.netlify.app/: "Saturday, November 14 · 10:30 AM The Gratitude Reset A tea ceremony, journaling and sound bath" (a tea-house gathering, past, not a pop-up).
8. https://www.bluewillowtea.com/products/december-10-organic-matcha-workshop-and-tea-tasting: "December 10 Organic Matcha Workshop and Tea Tasting. From 12:00-2:00 ..." (a class at a tea shop; the quality rule keeps classes off the map).
9. https://cafemonet.org/austin/events/: "Dec 6 Sun 2:00 pm - 4:00 pm Matcha Set! 12/06 4477 S Lamar Blvd #560, Austin, TX" (a pottery class painting a matcha set; dropped by rule).
10. https://hercafekc.com/: "Overland Park Farmers Market | 8am-12pm | Every Saturday" (read as a standing day and matched to the series row already held).

**Assessment, yield per fetched page against the other channels here.** Own sites give 30 dated readings and 6 review items for 238 pages (0.13 readings and 0.025 review items a page) and 0 promotable events, against the Nov 23 Eventbrite walk (44 fetches, 95 matcha events read, 0 new), Allevents (39 fetches, 16 dated, 1 promoted, later dropped), the host-venue calendars (45 pages, 1 matcha card, 0 new) and the first own-site run (30 pages, 2 unsure items). The reader itself works: the three shapes on real pages (heading block, venue cards, calendar widget) come back whole, with date, time, title and street, and nothing it read was wrong. What is missing is the schedules: of 93 brand sites only 7 print a dated line at all, and those are stale (2025 pop-ups still on an events page, a summer market, last month's gatherings), which is the recall study's finding again (own websites carried 2 of 44 pop-ups; Instagram carried 24). So this is a cheap, bounded, correct channel that is worth keeping on at a low cadence (now 72 hours between reads of one host, about 30 hosts and 80 fetches a day, no model calls) for the day a brand posts a Saikō-style block, and not worth another rung; the next fetches are better spent where the recall study ranked the readable carriers: local press and newsletters, then host-venue calendars, then ma.to completion.

## Capture lane (2026-12-01): more pop-ups a day in the Triangle and the largest metros

Branch `claude/lane-capture-779a77`. Steven, 2026-12-01: "we still need to do a better job of catching pop ups every day, especially in major cities and the triangle". Rules: the planner's cap, pacing and x-app-usage logic are untouched; only the order of reads and the cadences change.

### Step 1: the priority fast lane

The priority set is every Instagram row on the watch list whose own `city` and `state` (filled by `seedHosts` from `data/hosts.json` and by `fillPlaces`; nothing guessed) are a Triangle town (Raleigh, Durham, Chapel Hill, Cary, Apex, Morrisville, Carrboro, Wake Forest, Holly Springs: the list in `tools/social/plan.js` REGIONS) or a city of `data/coverage-board.json` with `rank_us` 25 or better. `markPriority` (`ingest/lib/watchlist.js`) writes `priority: "triangle" | "metro"` on those rows every run. The watching ones (hosts, markets and brands) are the fast lane:

- cadence 24 h, and 12 h while the account is active (a pop-up post in the last 30 days or an upcoming event on the map); outside the lane nothing changed (24 h active, 72 h otherwise, 168 h quiet). Candidates in the set keep 72 h.
- `graphOrder` puts the lane ahead of every tier, and `ingest/watch.js` reads the due ones before the hashtag harvest; the harvest's share is counted from where the lane left off, and the rest of the due accounts follow as before. The allowance is the pacer's: the lane reorders the run and adds no call.
- the full read (25 posts, pictures) stays where it was: active watching brands. An idle account in the lane is read more often, on the light read.

`node ingest/watch.js --plan` (same as `--dry`: no network, no Graph call, nothing written) prints a `priority fast lane` line: this run's lane reads, the due ones, the lane's size and cadences and its reads a day.

Simulated on the main checkout's watch list at 2026-12-01 22:25Z with the last real run's allowance (151 calls): 205 accounts in the lane (26 Triangle, 179 metro; 101 brands, 104 hosts), 81 at 12 h and 124 at 24 h, about 286 reads a day (before: 81 at 24 h and 124 at 72 h, about 122 reads a day, all behind the hashtags). The first run after the change reads 132 lane accounts first (23 Triangle, 109 metro; most last read 2.2 days ago), leaves 19 calls for the hashtags, and spends 151 of 151. In steady state the lane is about 12 reads an hour; the recent hourly runs spent 3 to 65 of their 130 to 151 calls, so there is room for it.

### Step 2: free the calls

- Dead hashtags: `ig_hashtag_search` answered HTTP 400 "The requested resource does not exist" for #carymatcha, #chapelhillmatcha (both in the Triangle set) and #nebraskamatcha (the Nebraska rotation tag) on every hourly run. The error came before the tag was stamped read, so each run searched all three again: 3 calls an hour, about 72 a day, and on many recent runs those 3 were the run's only Graph calls. They also never reached our count of the 30 unique searches a week, though Meta counts every search. Now: the two Triangle tags are out of `TRIANGLE` and `data/hashtags.json` `triangle`, all three are in `missing` and in `DEAD_TAGS` (`ingest/lib/hashtags.js`, added to `missing` on every load, so a merge that keeps an older copy of the state file does not bring them back), a missing tag holds no slot of the 30, and the harvest marks any tag search that answers this 400 missing (counted, stamped, never searched again). No replacement: no live Cary or Chapel Hill form is obvious from the tags we already read, and a miss costs a slot of the 30. The two freed slots go to the state rotation; Nebraska's next tag (the Omaha metro tag) takes its turn.
- Stale candidates: a candidate read 4 times or more with no hit is read weekly (168 h) instead of every 72 h (`isStaleCandidate`, `demoteStale` every run). The drop rule (60 days with no hit) is unchanged. On the main checkout's list at 2026-12-01 22:25Z: 76 rows move (all Instagram, 52 found by search and 24 by mention), from about 25.3 reads a day to 10.9.
- Calls freed: about 72 a day from the dead tags plus about 14 from the stale candidates, about 86 Graph calls a day.

### Step 3: Triangle sources outside Meta

Each source was read once on 2026-12-01 with the project fetcher (its User-Agent, robots.txt, one request a second a host, the 6-hour cache). No headless browser, no Facebook, Yelp or Google data.

| source | how it is read | what it gave on 2026-12-01 |
|---|---|---|
| ma.to Raleigh (`/events/raleigh`, `/this-weekend`, `/anytime/food-and-drinks`, `/anytime/markets`) | already crawled: Raleigh is on ma.to's own city list (`/cities`), so `ingest/lib/mato-city.js` reads its four pages every daily run; nothing to add | 60 cards, 4 matcha cards: amatō Pop-Up at Maynard Crossing Dec 4, 5 and 6 (on the map already). Raleigh's other eight category pages (today, community, workshops, wellness, party, visual arts, kids, talks) were read once to check: 116 cards, 0 matcha, so they are not added |
| ma.to Durham | none: ma.to has no Durham page (`/events/durham` and its three sub-pages answer 404; Durham is not in ma.to's sitemap of city pages). Raleigh and Charlotte are the only North Carolina cities there. The sitemap pass already catches any ma.to event with matcha in its slug, Durham's included | nothing to read |
| Shop Local Raleigh (shoplocalraleigh.org/events/ and its Pop-up Market category) | new: `markets.js` entry `shop-local-raleigh` (`kind: "geodir"`), read by `geodirCards`: the GeoDirectory list (20 soonest events a page) and the Pop-up Market category. A card that says matcha is an event on its own day (its event page's JSON-LD gives the venue). A market card (pop-up or market in its category or title, or vendors in its blurb), at most 3 a run, has its event page read for the vendor page its JSON-LD names (`sameAs`, same host); a vendor line there with a matcha word gets that market's day and hours, and only that one | 8 fetches, 21 cards, 0 matcha cards; 3 market pages (Holidays at the Hollow, Jolly Raleigh Holiday Market, Brewgaloo); **1 new event: Saiko Matcha House at Holidays at the Hollow, Friday Dec 4, 5:00 to 8:30 pm, Smoky Hollow, 421 N Harrington St, Raleigh** (the 2026 vendor list; our data had Saiko only on Dec 5 and 6 at the Village District). The Jolly Raleigh Holiday Market (Dec 5, The Exchange Raleigh) lists "Amato by Oh My Cake", which no line calls matcha, so it is not taken; a person could check whether it is @amatosweetlover |
| Downtown Raleigh Alliance (downtownraleigh.org) | skipped: the events calendar is drawn by script (CTY CMS); `/events`, `/events/calendar` and `/explore/events` all serve the same 90-line shell with no events, no JSON-LD and no ICS link. The `downtown-raleigh` markets entry (JSON-LD only) stays as it was | 0 |
| Durham Central Park | already configured: data/hosts.json reads its own ICS feed on every check of @durhamcentralpark (the fast lane now makes that daily) | 20 events (17 DFM Winter Market Saturdays, Durham German Market, Durham Craft Holiday Market, Toys and Books for Rides), 0 matcha |
| Raleigh and Durham Eventbrite or Luma | none published: the home and events pages of every Triangle host and brand with a site (31 pages) link no Eventbrite organizer page and no Luma calendar of their own; the one Luma link (on Transfer Co. Food Hall's events page) is a visiting dance organizer's calendar, not the host's and not matcha. Not added | 0 |
| also found and skipped | downtowndurham.com's ICS (`/events/?ical=1`) is disallowed by its robots.txt; Lafayette Village's and Durham Food Hall's ICS links answer 200 with an empty body, so those hosts keep their website schedule pages | 0 |

Tests (fixtures are the real pages, trimmed): `test/shoplocalraleigh.test.js` (the list, the market pages, the Saiko find, and edited copies for a matcha card and a matcha vendor), `test/durhamcentralpark.test.js` (the ICS feed).

### Step 4: the six unreadable Triangle accounts

Checked 2026-12-01 against each business's own website (the raw HTML's Instagram links, read with the project fetcher) or, where the site prints none, a web search for the name; no Instagram or other Meta page was opened.

| handle | what the business's own pages say | done |
|---|---|---|
| @saikomatchahouse | saikomatchahouse.com links @saikomatchahouse | right handle; Graph still answers Invalid user id after its one vouched retry (2026-11-29), so it is not a business or creator account. Note on its source row (data/sources.json). Only the brand can switch it; its site's events block is read by the website adapter meanwhile |
| @durhamfarmersmkt | durhamfarmersmarket.com links @durhamfarmersmarket, which is already on the list as a watching host | wrong handle, from an Overture seed (no row in data/hosts.json, data/sources.json or data/shops.json names it, so nothing re-adds it). The unreadable row costs no Graph call; it can be dropped on the live list with the note "wrong handle, see @durhamfarmersmarket" |
| @theraleighnightmarket | raleighnightmarket.com links @theraleighnightmarket | right handle; not a business or creator account (Invalid user id, also on its vouched retry). Note on its data/hosts.json row |
| @cortadoraleigh | cortadoraleigh.com prints nothing without script (and its https host resets the connection); the Teddslist Raleigh story on its opening credits "Instagram: cortadoraleigh" and names cortadoraleigh.com | right handle as far as a public page shows; not a business or creator account. A coffee shop from an Overture seed, no source or host row to note it on |
| @mogetee.chapelhill | mogeteechapelhill.com links @mogetee.chapelhill | right handle; not a business or creator account. A shop candidate (tier serves); its shop row's note is public text, so the finding is recorded here only |
| @harvyshappydayz | theharvys.com lists three stores; its "NC: Harvy's Ice Cream and Pizza Cary" entry links @harvysrtp and (919) 367-6358. @harvyshappydayz and (732) 372-7025 belong to the Edison, NJ store | wrong handle for Cary: the shop row (data/shops.json and its source data/shops-zz-overture-triangle.json) now carries @harvysrtp and the Cary phone (site/data/shops/NC.json rebuilt with node ingest/lib/site-shops.js), and @harvysrtp is on data/watchlist.json as a shop candidate (the one row seedShops adds); the old unreadable row stays and costs nothing |

Four of the six are real accounts that Graph's business_discovery cannot read (personal accounts). Only the owner can fix those, by asking each host or brand to switch to a free business or creator account: Saikō Matcha House first (a Triangle matcha pop-up brand with frequent dates), then the Raleigh Night Market (a host).

### What to look for in the next hourly run on main (`.cache/watch.log`)

1. A `priority: N accounts in the Triangle, N in the top-25 metros, 205 of them watching (the fast lane); N cadences changed` line near the top (the first run changes about 230 cadences, later runs few).
2. `stale candidates: 76 read 4 times or more ...` on the first run, and nothing or a small number after.
3. `priority fast lane: N due (N Triangle, N metro), read first: N Graph calls`, printed before the `hashtags:` line. On the first run N is large (about 130: the 72-hour accounts last read on Nov 29 and 30 come due at once); after that about 10 to 15 an hour. The handle table at the end lists lane accounts first; Triangle hosts such as @durhamfoodhall, @makrs, @midtownfarmers and @downtowncary_nc should show `next check` 24 hours out (12 for @amatosweetlover, @littlefootmatcha and @shopvillagedistrict, which are active).
4. No `#carymatcha`, `#chapelhillmatcha` or `#nebraskamatcha` HTTP 400 lines (at most one `marked missing` line each if the state file on main still lacks them), and runs with nothing else to do no longer spend 3 calls.
5. `graph: X of Y calls this run`: Y (the allowance) is set by the pacer as before; X should be higher than the 3 to 65 of recent quiet hours, because the lane's due accounts now use the room.
6. In the daily run's discover step: `markets` reads shoplocalraleigh.org (8 fetches or so), and the Saiko Matcha House event at Holidays at the Hollow (Dec 4, 5:00 to 8:30 pm) appears once.

### Accuracy fix (2026-12-01, Steven: "make sure it actually has info backing it up")

Saikō Matcha House showed upcoming pop-ups at the Village District on Dec 5 and Dec 6 (and Nov 29 before that) that neither the Village District events page nor Saikō's own site printed. Cause: the `website` adapter (`ingest/adapters/website.js`, every brand and host page read through a `schedule_url`) sent any line with a date word to the extractor with no post date, so a relative day was read against the day of the run. The Village District's August card ("this Saturday & Sunday") became the coming weekend on every run, the same way the BLACK FRIDAY WEEKEND heading had made Saikō's Dec 4 (dropped earlier by hand). All six upcoming events that came through this adapter on 2026-12-01 were of this kind: Saiko Dec 5 and 6 (Village District's August card), Big Wiss Matcha Dec 5 (its site says only "This weekend"), Central Matcha Dec 5 (two) and Dec 6 (its find-us page lists standing days, "Saturday - Barton Creek Farmers Market", which is a weekly schedule, not a dated pop-up).

Now a page line is read only when it carries an explicit date (a month and day, or a numeric date), and every item from a page carries `noRelative`, so the extractor places no relative day from it. The seven rows (the six above and Saiko's Nov 29) are dropped in `data/overrides.json` with the reason. Test: `test/website-relative.test.js` (the real lines). What stays: Saiko Matcha House at Holidays at the Hollow, Dec 4, 5:00 to 8:30 pm (Shop Local Raleigh's 2026 vendor list, step 3).

Saikō's menu: its site publishes the menu only as a poster image (saikomatchahouse.com/menu). It was read by eye on 2026-12-01 into `data/menus-images.json` (the hand-read store `npm run menus` never overwrites) and merged into `data/menus.json` and `site/data/menus.json`, so its brand card shows the Menu section: five iced matcha lattes ($8.00 to $9.50), two hot ($8.00), a Vietnamese iced coffee and three add-ons, each as printed. The limited-time Franken-Saikō is left out as a Halloween special.

## Press lane (2026-12-24): newsletters, outlets, MarketSpread, brand calendars, hosts

Branch `find/press`. Every page was read with the project fetcher (robots.txt first, one request a second a host); no Meta page, no model, no Graph call. One side effect: the shared writer that `discover` ends with asked cdninstagram.com for robots.txt twice, for pictures of events already on file; no picture was fetched there. Run on Christmas Eve, so few newsletters print a day after today; the replay column shows what the same reader gives in an ordinary week.

### What was wrong

1. **The roundup reader could read one newsletter.** `feed-xml.js` flattened each issue to one line and lines over 600 characters were dropped, so only Let It Simmer's `CATEGORY | PLACE` format ever matched. Items now carry their markup, and `roundups.js` reads lines, day headings, bold titles and meta lines.
2. **Every MarketSpread source read as empty.** The site's markup changed; the adapter matched nothing and reported no error. It now reads the booked days a vendor page prints.
3. **AllEvents kept one date of a listing that prints several.**

### Yield, measured 2026-12-24 (`npm run discover -- --only <site>`)

| source group | fetched | candidates | dated ahead | promoted-eligible (confirmed or likely) | dropped |
|---|---|---|---|---|---|
| The 14 roundups on file before | 379 issues, 13 of 14 feeds (Nashville Scene answers 429) | 48 entries | 0 | 0 | 48 past |
| 40 new newsletters (Substack) | 617 issues | 40 entries | 2 | 1 (Waku Waku Tea Bar, Minneapolis, Dec 26) | 38 past, 1 the same event as the row below |
| 94 new outlets (feed, plus the outlet's own matcha search feed where allowed) | 2,107 stories, 42 opened in full | 22 entries | 0 | 0 | 22 past |
| 4 listing pages | 1 event page or column that names matcha | 1 | 1 | 1 (Mu Bean, New York, Dec 27) | 0 |
| MarketSpread, whole country (new site `marketspread`) | 23 vendor sitemaps (112,307 vendors), 78 matcha vendors, 74 read here | 1 vendor with booked days | 3 | 3 (Kita Matcha, Sarasota, Dec 27, Jan 3, Jan 10) | 73 vendors print no day; 4 have their own source row |
| Uma Matcha, own row, repaired adapter | 1 vendor page | 1 | 1 | 1 (Tampa, Dec 26) | 0 |
| Hami Cafe, Nashville (new adapter `gcaljson`) | 1 calendar JSON | 20 | 19 | 19 | 1 past (Dec 23) |
| Kettl classes, New York and Los Angeles (new adapter `shopify`) | 1 products JSON | 43 open class dates in 30 days | 35 (one a room a day) | 35, kind class | 8 second classes in a room on a day |
| AllEvents, 146 city pages | 150 fetches | 33 | 31 | 26 | 2 by the quality rules; 5 unsure |
| 39 new hosts and 1 repaired | 40 event pages or calendars | 1,010 entries | 0 with matcha ahead | 0 | 5 past matcha pop-ups on three of them (Loki Coffee, The McKinley Club, JAMsj) |

The markets reader (`--only markets`) was started too and stopped by a 580-second limit before it printed a result, so it has no row here.

Replay: every issue of the last 120 days read as of its own publication day gives 109 entries from 151 sources, 88 of them dated ahead on the day the letter went out (48 from Let It Simmer, 40 from the others, 19 letters in all). Of the 88, 3 are confirmed, 9 likely and 76 unsure: most letters print a venue name with no street address, and the extractor calls that unsure, so they stop in `data/review/`. **That is the ceiling of this channel: about 10 new entries a month beyond Seattle, few of them promoted without a venue lookup.**

4. **Closure lines, found while measuring.** The roundup reader also saves lines that report a place closing, for the weekly `shops:liveness` step. With outlets from the whole country it saved 106, and 7 shops in `data/shops.json` matched one, all 7 wrongly ("Inès" in New York inside "answering machine" in Atlanta). A line now carries its outlet's state and counts only for shops in that state, by whole words.

### Sources added (138)

AK Anchorage; AL Huntsville; AR Little Rock; CA Los Angeles 10, San Francisco 6, San Diego 2, Sacramento 2, San Jose; CO Denver 4, Colorado Springs, Loveland; CT Hartford; DC Washington 6; DE Wilmington; FL Miami 3, Tampa 2, Orlando 2, St. Petersburg, Fort Lauderdale; GA Atlanta 6; IA Des Moines; ID Boise; IL Chicago 3; IN Indianapolis 2; KS Overland Park; LA Baton Rouge; MA Boston 4; MD Baltimore 2; ME Portland 2; MI Detroit 2; MN Minneapolis 2; MO Kansas City 4, St. Louis, Springfield; NC Charlotte 2; ND Fargo; NH Manchester; NJ Jersey City 2; NM Albuquerque; NV Las Vegas; NY New York 13, Brooklyn, Buffalo; OH Columbus 5, Cincinnati 2, Cleveland; PA Philadelphia 3, Pittsburgh, Scranton; RI Providence 2; SC Greenville, Charleston; SD Sioux Falls; TN Memphis 2; TX Houston 3, Austin 3, Dallas 2, Corpus Christi, San Antonio, Fort Worth; VA Arlington, Richmond; VT Burlington; WA Seattle.

Each printed dated pop-up or market lines, or had at least two matcha stories in its own search feed, in the last 120 days. No source that does was found for Montana or Nebraska. Delaware, North Dakota and New Hampshire have one each, which prints dated markets and community days but has not named matcha.

### Hosts added

39 rows in `data/hosts.json`, each with a readable events page or ICS and a handle read from the link on its own site: Cleveland 2, Las Vegas 2, Fort Worth 2, Philadelphia 3, Pittsburgh 2, Tampa 2, and one each in Bakersfield, Greensboro, Honolulu, Jacksonville, Long Beach, Los Angeles, Mesa, Nashville, Oklahoma City, Omaha, Phoenix, Salt Lake City, San Jose, St. Paul, Virginia Beach, Charlotte, Cincinnati, Baltimore, Indianapolis, Louisville, Columbus, Wichita, El Paso, Milwaukee, Tucson and New Orleans. Riverside Art Museum gained its ICS.

Named by the sweeps and not added: Jones Co. Coffee, The Day Shift, Lakeside Farmers Market (the addresses tried did not resolve or failed TLS); Mott Cha Market, Wheeler District, Cooper-Young Farmers Market, Bench Pressed, Spiral Circle (no dated events page in the HTML); Shibam Philadelphia, Offline Tulsa Collective, Westfield Winter Market (not looked up).

### Checked and left out

- Kettl's class pages were rate-limited one by one; the store's `/products.json` gives them all in one request.
- popuptopopup.com: robots.txt allows it, 7 matcha pages in the sitemap, all past, and none linked from its calendar. eventlist.la: `/matcha` answered 404.
- Substack's publication search answered 429 and was not retried. Its robots.txt shuts out AI crawlers by name (ClaudeBot, anthropic-ai); the project's own agent falls under `*`, which allows `/feed` and `/archive`.
- robots.txt refuses: abqjournal.com, atlantaeats.com, columbustelegram.com, downtownbillings.com, familyfuntwincities.com, foodgps.com, miamifoodporn.com, nonpareilonline.com, omaha.com, postandcourier.com, riverfronttimes.com, starherald.com, stepoutbuffalo.com, thenewtropic.com, thisistucson.com, westsiderag.com.
- HTTP 403: abq.news, aceweekly.com, baltimoresun.com, boisedev.com, chicagoparent.com, chicagotribune.com, citydesk.org, cityweekly.net, dailyherald.com, denverpost.com, downeast.com, everout.com, foreverbrooklyn.com, frolichawaii.com, fwtx.com, golocalprov.com, honolulumagazine.com, hoodline.com, ilovememphisblog.com, insideofknoxville.com, lehighvalleystyle.com, lincolnkids.com, littlerocksoiree.com, louisville.com, mercurynews.com, metrotimes.com, mobilebaymag.com, newsreview.com, northernvirginiamag.com, ocregister.com, okctalk.com, orlandosentinel.com, pilotonline.com, portlandoldport.com, reviewjournal.com, rockrivercurrent.com, sandiegouniontribune.com, soulgrown.com, sun-sentinel.com, thisweekinworcester.com, travelportland.com, universalhub.com.
- HTTP 429: bakersfield.com, bhpioneer.com, boiseweekly.com, bozemandailychronicle.com, buffalospree.com, coladaily.com, dailynebraskan.com, decaturdaily.com, elpasoinc.com, feastmagazine.com, inlander.com, journal-news.com, kcrw.com, missoulian.com, montanakaimin.com, norfolkdailynews.com, springfieldnewssun.com, telegraphherald.com, theeastsiderla.com, thisistucson.com, tulsakids.com, tulsapeople.com, tulsaworld.com, wboc.com, wktv.com, yesweekly.com.

Feeds that answered but printed no dated pop-up line and fewer than two matcha stories in 120 days (505):

- AK: adn.com, alaskabeacon.com, anchoragepress.com, juneauempire.com, ktoo.org, webcenterfairbanks.com
- AL: bhamnow.com, huntsvillebusinessjournal.com, nowdecatur.com, thebamabuzz.com, themadisonrecord.com, tuscaloosathread.com, wdhn.com, wearehuntsville.com
- AR: arkansasadvocate.com, arktimes.com, deltaplexnews.com, fayettevilleflyer.com, kait8.com, mysaline.com, onlyinark.com, talkbusiness.net
- AZ: azluminaria.org, fabulousarizona.com, kyma.com, mouthbysouthwest.com, phoenixnewtimes.com, raisingarizonakids.com, tucsonfoodie.com, tucsonweekly.com
- CA: berkeleyside.org, consumingla.com, dailynews.com, eastbayexpress.com, eddies-list.com, fresnoland.org, goldenguide.substack.com, heysocal.com, la.eater.com, larchmontbuzz.com, lataco.com, latimes.com, lbpost.com, longbeachize.com, melissaluvisi.substack.com, mercurynews.com, metrosiliconvalley.com, missionlocal.org, newsantaana.com, oaklandside.org, oakparkneighbor.substack.com, ocweekly.com, pasadenanow.com, raincrossgazette.com, sactownmag.com, sandiegomagazine.com, sanjosespotlight.com, secretsandiego.com, sf.eater.com, sf.funcheap.com, sfchronicle.com, sfist.com, sfstandard.com, stocktonia.org, timesofsandiego.com, turnto23.com, voiceofoc.org
- CO: 303magazine.com, 5280.com, boulderweekly.com, jencat6310.substack.com, northfortynews.com, pikespeakbulletin.org, secretdenver.com, springsmag.com, thedenverear.com
- CT: bristoledition.org, dailyvoice.com, greenwichfreepress.com, newhavenindependent.org, we-ha.com
- DC: 51st.news, barredindc.com, dc.eater.com, districtfray.com, popville.com
- DE: delawarebusinesstimes.com, delawarelive.com, delawaretoday.com, milfordlive.com, outandaboutnow.com
- FL: bungalower.com, burgerbeast.com, capecoralbreeze.com, cltampa.com, folioweekly.com, jacksonvillemag.com, miami.eater.com, miamionthecheap.com, orlandoonthecheap.com, orlandoweekly.com, spacecoastdaily.com, spacecoastliving.com, stpetecatalyst.com, tallahasseemagazine.com, tallahasseereports.com, tampamagazines.com, thatssotampa.com, thewesleychapelloop.substack.com
- GA: 365atlantatraveler.com, albanyherald.com, atlanta.eater.com, augustamagazine.com, columbusandthevalley.com, connectsavannah.com, mdjonline.com, secretatlanta.co, walb.com, wmaz.com
- HI: staradvertiser.com
- IA: dailyiowan.com, dmcityview.com, iowastatedaily.com, kcau9.com, littlevillagemag.com, rcreader.com
- ID: fromboise.com, idahocapitalsun.com, kivitv.com, localnews8.com
- IL: chambanamoms.com, chicago.eater.com, chicagoonthecheap.com, chicagoreader.com, evanstonnow.com, evanstonroundtable.com, illinoistimes.com, positivelynaperville.com, smilepolitely.com, urbanmatter.com, wglt.org
- IN: dailyjournal.net, edibleindy.com, fortwayne.com, homeofpurdue.com, kokomolantern.substack.com, limestonepost.org, mirrorindy.org, munciejournal.com, readthereporter.com, youarecurrent.com
- KS: kmuw.org, ksal.com, lawrencekstimes.com, themercury.com, westernkansasnews.com, wichitabyeb.com
- KY: foodanddine.com, hoptownchronicle.org, jessaminejournal.com, leoweekly.com, linknky.com, louisvillefamilyfun.net, owensborotimes.com, sokyhappenings.com, state-journal.com, the-hendersonian.com, wnky.com
- LA: americanpress.com, bossierpress.com, houmatimes.com, inregister.com, kalb.com, knoe.com, lincolnparishjournal.com, lionsroarnews.com, myneworleans.com, nola.eater.com, offbeat.com, thecurrentla.com, thedailyiberian.com
- MA: bostonrestaurants.blogspot.com, cambridgeday.com, fallriverreporter.com, itemlive.com, masslive.com, newbedfordguide.com, theroundupbos.substack.com, universalhub.com, whav.net
- MD: collegeparkhere.com, downtownfrederick.org, eyeonannapolis.net, hyattsvillewire.com, laurelindependent.com, localnews1.org, mocoshow.com, southbmore.com, thebaltimorebanner.com
- ME: bangordailynews.com, centralmaine.com, gorhamtimes.com, mainebiz.biz, pressherald.com, sanfordspringvalenews.com, sunjournal.com, thebollard.com, timesrecord.com, wmtw.com
- MI: annarborobserver.com, annarborwithkids.com, candgnews.com, eastvillagemagazine.org, flintside.com, grkids.com, lansingcitypulse.com, metrotimes.com, outliermedia.org, rapidgrowthmedia.com, rochestermedia.com
- MN: bringmethenews.com, heavytable.com, kttc.com, maplegrovemag.com, minnpost.com, mspmag.com, perfectduluthday.com, plymouthmag.com, racketmn.com, thriftyminnesota.com, wjon.com, woodburymag.com
- MO: discoverstcharles.com, kansascityonthecheap.com, kcur.org, saucemagazine.com, startlandnews.com, stlmag.com, thepitchkc.com
- MS: desotocountynews.com, hottytoddy.com, meridianstar.com, mississippifreepress.org, oxfordeagle.com, theclintoncourier.net, wdam.com, wlox.com, wtok.com, wtva.com
- MT: billingsmix.com, distinctlymontana.com, explorebigsky.com, flatheadbeacon.com, krtv.com, ktvh.com, kxlf.com, missoulacurrent.com, montanafreepress.org, theelectricgf.com
- NC: chapelboro.com, cityviewnc.com, mountainx.com, portcitydaily.com, triad-city-beat.com, visitjacksonvillenc.com, waltermagazine.com
- ND: dakotastudent.com, fargomonthly.com, hpr1.com, inforum.com, jamestownsun.com, keyzradio.com, kfyrtv.com, minotdailynews.com
- NE: familyfuninomaha.com, flatwaterfreepress.org, nebraskaexaminer.com, northplattebulletin.com, ohmyomaha.com, omahamagazine.com, thereader.com
- NH: concordmonitor.com, hippopress.com, indepthnh.org, keenesentinel.com, manchesterinklink.com, mykeenenow.com, nhpr.org
- NJ: communitynews.org, hudsonreporter.com, jerseybites.com, jerseydigs.com, newbrunswicktoday.com, patersontimes.com
- NM: currentargus.com, easternnewmexiconews.com, ediblenm.com, hobbsnews.com, tricityrecordnm.com
- NV: bouldercityreview.com, carsonnow.org, lasvegasweekly.com, mesquitelocalnews.com, nlvnews.com, thisisreno.com
- NY: astoriapost.com, centralcurrent.org, dailyvoice.com, emberbyemily.substack.com, evgrieve.com, flushingpost.com, gothamist.com, licpost.com, news10.com, nycvirtualbff.substack.com, qns.com, roccitynews.com, sunnysidepost.com, talkofthesound.com, theexaminernews.com, uticaphoenix.net, w42st.com, wbng.com, wnbf.com
- OH: businessjournaldaily.com, citybeat.com, clevescene.com, columbusnavigator.com, columbusunderground.com, deadsoulsofcolumbus.substack.com, girlsnthecity.substack.com, matternews.org, parmaobserver.com, signalakron.org, toledocitypaper.com, wkbn.com
- OK: 405magazine.com, edmondoutlook.com, enidbuzz.com, freepressokc.com, metrofamilymagazine.com, mooremonthly.com, nondoc.com, okgazette.com, tulsapeople.com
- OR: beavertonvalleytimes.com, bendsource.com, bridgetownbites.com, corvallisadvocate.com, eugeneweekly.com, grantspasstribune.com, lakeoswegoreview.com, lookouteugene-springfield.com, pdxmonthly.com, pdxpipeline.com, portlandmercury.com, rv-times.com, salemreporter.com, wweek.com
- PA: altoonamirror.com, berksweekly.com, discovertheburgh.com, fox43.com, inquirer.com, nepascene.com, nextpittsburgh.com, onwardstate.com, philly.eater.com, phillymag.com, pittsburghmagazine.com, therandomtearoom.substack.com, timesleader.com, wgal.com, wtaj.com
- RI: whatsupnewp.com
- SC: charlestoncitypaper.com, locallifesc.com, mountpleasantmagazine.com, scdailygazette.com, wbtw.com, wfxb.com, wmbfnews.com, wspa.com
- SD: aberdeeninsider.com, brookingsregister.com, mitchellrepublic.com, pigeon605.com, plainsman.com, volanteonline.com, wnax.com
- TN: artbeatnashville.substack.com, boropulse.com, clarksvilleonline.com, eastnashvilledays.substack.com, franklinis.com, mainstreetmediatn.com, memphisflyer.com, memphismagazine.com, nashvillebanner.com, nashvilleguru.com, nashvillelifestyles.com, timesfreepress.com, wjhl.com
- TX: 365thingsaustin.com, 365thingsinhouston.com, austin.eater.com, austinchronicle.com, austinot.com, dallas.culturemap.com, dallas.eater.com, dallasites101.com, dmagazine.com, elpasomatters.org, everythinglubbock.com, fortworth.culturemap.com, fortworthreport.org, fromthirdwardwithlove.substack.com, houston.eater.com, houstononthecheap.com, houstonpress.com, itsdeeware.substack.com, klaq.com, papercitymag.com, planomagazine.com, sacurrent.com, sanantonio.culturemap.com, sanantonioreport.org, secretsanantonio.com, tonislocaledit.substack.com
- UT: buildingsaltlake.com, gastronomicslc.com, lehifreepress.com, saltlakemagazine.com, slugmag.com, smalllakepod.substack.com
- VA: alextimes.com, alxnow.com, arlnow.com, cvilletomorrow.org, ffxnow.com, lynchburgliving.com, nrvnews.com, richmondmagazine.com, rvahub.com, styleweekly.com, theroanoker.com, veermag.com, wavy.com, whro.org, whsv.com
- VT: benningtonbanner.com, reformer.com, rutlandherald.com, vtdigger.org, wcax.com
- WA: auburn-reporter.com, bellevuereporter.com, capitolhillseattle.com, cascadiadaily.com, columbian.com, federalwaymirror.com, greaterseattleonthecheap.com, gritcitymag.com, heraldnet.com, iexaminer.org, kentreporter.com, kirklandreporter.com, nwasianweekly.com, rentonreporter.com, seattletimes.com, spokesman.com, thestranger.com, westseattleblog.com
- WI: isthmus.com, kenosha.com, kfiz.com, madison365.com, milwaukeemag.com, milwaukeerecord.com, mkewithkids.com, onmilwaukee.com, oshkoshherald.com, racinecountyeye.com, seehafernews.com, shepherdexpress.com, urbanmilwaukee.com, visiteauclaire.com, weau.com, wizmnews.com
- WV: dominionpost.com, newsandsentinel.com, theintelligencer.net, wboy.com, weelunk.com, weirtondailytimes.com, wowktv.com, wsaz.com, wtap.com, wvgazettemail.com, wvliving.com
- WY: capcity.news, county17.com, oilcity.news, sweetwaternow.com, thesheridanpress.com, wyomingnews.com

## Brand bios and picture-only brands (2026-12-29)

- `ingest/lib/bio.js` reads the dates a matcha brand prints in its Instagram bio. The biography already comes with every Graph read, so it costs no call. Explicit dates only, up to 75 days ahead, with a place on the line; closures, sold-out days, launches, weekdays and ranges are skipped. A proven post for the same account and day replaces the bio row. Dry run over the bios on file that day: 13 dated pop-ups: 9 on no list we had, 1 that confirmed a row held as unconfirmed, 3 already on file.
- 110 matcha brands whose name or bio says "pop-up", "cart", "mobile" or "schedule" were on the light read (no pictures) every three or seven days, so a brand that posts its dates as a picture never became active. `isPopupBrand` (`ingest/lib/watchlist.js`) gives them the full read once a day.
- Still lost: month and week schedules posted as a picture, which Tesseract garbles (@matcheebar, @prosperitea.sd, @thaiyo.cafe).
