# Metro finders: community calendars of the big metros

Lane started 2026-12-01 (branch `claude/metro-finders-927aa9`). Goal: the calendars that list pop-ups in every big US metro are read, so a matcha pop-up that a host, market or community calendar prints reaches the map, validated by that calendar (Steven's rule of 2026-12-01: an event finder, a host's own calendar or a community calendar validates an event).

## How a calendar is read

All of it lives in `ingest/lib/sites/markets.js` (the `markets` site of `npm run discover`, pseudo-source prefix `markets:`). Each calendar is one `MARKETS` entry with a `kind`:

| kind | Shape | One read costs |
|---|---|---|
| `tec` | WordPress The Events Calendar. The calendar is asked for matcha itself: `<origin>/wp-json/tribe/events/v1/events?search=matcha&start_date=<today>&per_page=50`. | robots.txt + 1 request |
| `ics` | An iCalendar feed (Trumba `.ics`, a Google Calendar `basic.ics`, an Events Calendar `?ical=1`): its matcha VEVENTs. | robots.txt + 1 request |
| `citykit` | CityKit downtown sites (assets on ctycms.com / ctykit.com). The calendar page is drawn by script, but `/sitemap.xml` lists every event page at `/do/<slug>`, and the slug is the title. The `/do/` pages whose slug names matcha or hojicha (the last 8 in sitemap order) are read for `<h1>`, the `dldate`/`dltime` rows, the venue and street (or the full address in the map link), and an `@handle` the text prints. | robots.txt + sitemap + 1 per matcha page |
| `geodir` | GeoDirectory event lists (Shop Local Raleigh, capture lane). | |

Rules every kind follows:

- Only explicit dates the calendar prints (a structured start, or a dated row), from yesterday to 180 days ahead. No relative days.
- A matcha word in the event title makes it a matcha event. Otherwise only a named matcha vendor in the text of a market-type event counts (title says market, fair, bazaar, flea or makers, or the text says vendors), as "<vendor> at <event>" on that event's day and hours; a passing mention ("a complimentary chai or matcha beverage", Ponce City Market's Chai & Chill) or a dish ("Matcha Brownies" in a cooking class) gives nothing.
- The brand is the event's organizer when it is not the calendar's own organization, else the title (or the vendor). A vendor or title that is a known source's brand in the same state is credited to that source (Matcha Moo at a Chicago market goes to Matcha Moo Tea, @matchamootea), so no duplicate candidate is made.
- Days our data already holds for the brand in that city are skipped (`knownOnDay`, which now passes over generic first words: "Matcha Moo" and "Matcha Mama" are different brands).
- Every item of a `tec`, `ics`, `citykit` or `geodir` calendar carries `validation: "finder"` (written as `validated_by: "finder"` by the validation gate); the market roster pairing and Renegade are not marked.
- Each calendar has its own small fetch budget (at most 10), so a 403 from one district's site does not stop the others; all calendars together take at most `CAL_CAP` (400) fetches a run (about 290 when no page is cached: robots.txt and one search per `tec` calendar, robots.txt, the sitemap and the matcha pages per `citykit` district), apart from the market pages' own 300.

Tests: `test/markets-calendars.test.js`, with real answers and pages in `test/fixtures/calendars/` (Downtown Columbus and Choose Chicago and Ponce City Market search answers, a Downtown Raleigh sitemap excerpt, RiNo and Downtown Raleigh event pages).

## Batch 1 (2026-12-01): the thin big metros, and every host calendar that already speaks The Events Calendar

Found by three researchers (web search, then each page read with the project fetcher), plus a sweep of the `schedule_url` of every host row in `data/hosts.json` for The Events Calendar's search API and for CityKit. Wired: 72 `tec` calendars and 14 `citykit` districts (RiNo and Downtown Raleigh moved from JSON-LD reading, which found nothing on their script-drawn pages, to `citykit`).

First real read (2026-12-01, 87 calendars and markets, 72 calendar fetches): **11 matcha events, all new to the map**, plus the Saiko Raleigh market day the capture lane already found.

- Chicago: Matcha Moo Tea (@matchamootea) at Wicker Park's Indoor Farmer's Market, Royal Palms Shuffleboard Club, 1750 N. Milwaukee Ave, Sundays 10:00 from Dec 6 to Mar 7 (10 days), from Choose Chicago's listing "Participating vendors include ... Matcha Moo". The listing prints the same vendor line for every week; that is the calendar's claim, not a promise for each date.
- Sioux Falls: Chai and Matcha Class, Plum's Cooking Company, 401 East 8th Street, Dec 6 10:00 (Downtown Sioux Falls calendar).

Past matcha events on the CityKit districts, which show these calendars do print matcha pop-ups when there are some: Downtown Phoenix "Sunday Matcha Service" at Arizona Center by @matchamrkt (Jun 28, Jul 26, Aug 30, 2026); Downtown Indy "Lucky Maeve's Matcha Pop Up" (@groundedindy, Jul 25, 2026); Downtown Memphis "Matcha Mornings" (@themanewildling, May 22, 2026) and "Ouri Matcha Grand Opening" (Aug 1, 2026); RiNo "MatchaSanya pop-up at Point Creative Supplies" (@matcha.sanya, Oct 25 and Dec 14, 2025); Downtown Raleigh "Matcha Workshop with Kiko Cafe" (Aug 16, 2026) and "Frame x Iris Matcha Pop-Up" (Aug 3, 2025); Downtown Tempe "Matcha Madness" (2023).

### Per metro

| Metro | Wired | Skipped (why) | Matcha today |
|---|---|---|---|
| Chicago | Choose Chicago (tec), Randolph Street Market (tec) | Revolution Brewing, Loop Chicago, Andersonville, Chinatown Chamber (plain WordPress pages, no event shape); Uptown and Ravenswood chambers (GrowthZone); Design Museum makers market, SAUCED (Squarespace: robots.txt disallows `?format=json` and `?format=ical`); Downtown Evanston Night Market (vendor list without a dated block) | Matcha Moo Tea, 10 Sundays (new) |
| Phoenix, Tempe, Mesa, Chandler | Downtown Phoenix Inc, Downtown Tempe, Downtown Mesa, Downtown Chandler (citykit); Downtown Phoenix Farmers Market, Tempe Marketplace, Phoenix Bites (tec) | Discover Gilbert (Modern Events Calendar), Visit Mesa, AZ Foothills, Phoenix New Times (no event shape); Local First Arizona (Squarespace); Nom Nom Events night markets (Ticket Tailor page, no reader) | 0 upcoming (Sunday Matcha Service: last listed day Aug 30) |
| Philadelphia | Center City District, Chinatown PCDC (YeShi Night Market), Reading Terminal Market (tec) | South Street (Events Calendar REST answers 404), Cherry Street Pier, Manayunk, Delaware River Waterfront (no event shape); Dock Street Brewery, FDR SEA Market (Squarespace) | 0 |
| Dallas, Fort Worth, Arlington | Downtown Dallas Inc, Dallas Farmers Market (tec); Downtown Fort Worth Inc, Downtown Arlington (citykit); also Lakewood Brewing (Garland), TUPPS (McKinney) (tec) | Dallas International District (Squarespace, dates "TBD"); McKinney & Olive (script); The Boho Market (fetch failed); Sundance Square (EventOn); Artisan Circle (no dates); Visit Dallas, CultureMap Dallas, Fort Worth Weekly (media, no event shape) | 0 |
| Houston | 365 Things to Do in Houston (tec) | Markets for Makers (plain WordPress); Visit Houston (Simpleview, script); Asia Society Texas (HTTP 403); CultureMap Houston (no event shape) | 0 |
| San Antonio | Centro San Antonio (citykit), Hemisfair (tec) | Texas Public Radio calendar, SA Current (no event shape); SA Local Market (empty page) | 0 |
| Jacksonville | none | Downtown Vision (dtjax.com): robots.txt disallows both the REST search and the `?ical=1` feed; Visit Jacksonville (no event shape); Brew & Browse (Squarespace); Murray Hill market on MarketSpread (HTTP 504; MarketSpread has its own adapter) | 0 |
| San Jose | Garden at the Flea (tec) | San Jose Downtown Association (HTTP 403); Visit San Jose (script); SJMADE (Shopify page, no dates); Japantown Cultural District, San Pedro Square Market (Squarespace) | 0 |
| Charlotte | none | CLTure (robots.txt disallows the REST search; its `?ical=1` feed is empty); Charlotte On The Cheap (HTTP 403); Charlotte's Got a Lot (script); NoDa Brewing, Maker's Market CLT (Wix); Urban District Market (Squarespace) | 0 |
| Indianapolis | Downtown Indy (citykit), Fountain Square Indy (tec) | Mass Ave (EventOn); Visit Indy (tourism, undated); Bottleworks (Wix); Harrison Center (Squarespace) | 0 |
| Denver | RiNo Art District (citykit), Dairy Block, LoDo District (tec) | Downtown Denver Partnership (Wix); Sunnyside Shines (plain WordPress); Made By Us at Denver Central Market (Eventeny) | 0 |
| Columbus | Downtown Columbus, Columbus Commons, Budd Dairy Food Hall, The Little Grand Market, Easton Town Center (tec) | Short North Alliance, German Village Society, Columbus Makes Art (HTTP 403); City of Dublin (Modern Events Calendar); North Market (plain WordPress); Grandview Hop (Squarespace) | 0 |

Other metros wired from the host sweep: Raleigh, Cary, Durham (Lafayette Village, Durham Food Hall, Durham Central Park, Downtown Cary, Downtown Raleigh), Boston (SoWa), Washington (Union Market), Detroit (Eastern Market), Atlanta (Ponce City Market), Long Beach, Memphis (Crosstown Concourse; Downtown Memphis citykit), Oklahoma City, Tulsa, Fresno, Lincoln, Riverside, Cleveland, Orlando, Salt Lake City, Colorado Springs, and about 25 smaller cities (see the `MARKETS` list).

### Shapes seen and not read yet

- Squarespace event lists (about a fifth of the host calendars): server-rendered HTML, but robots.txt on every Squarespace site disallows `?format=json` and `?format=ical`, so only the HTML list could be read.
- EventOn, Modern Events Calendar, Wix events, GrowthZone chamber calendars, Simpleview tourism calendars: no reader; most are script-drawn.
- CultureMap event detail pages printed a matcha pop-up (Oishii at the Lower Greenville Underground Market, Dallas); a reader for them is a candidate.

## Batch 2 (2026-12-01): the rest of the host calendar sweep

The sweep of all 708 host rows finished: 37 more Events Calendar sites (downtown associations, farmers markets, arts districts and breweries in about 35 smaller cities, from Lee's Summit and Asheville to Santa Fe, Kirkland and Iowa City) and 9 more CityKit districts: Little Italy (San Diego), Downtown Chula Vista, Bellevue Downtown, Downtown Boulder, Downtown Fort Collins, Longmont, Rochester MN, On Broadway (Green Bay) and Downtown Bentonville. Downtown Akron runs CityKit but its sitemap lists no `/do/` pages, so it is not wired. Total now: 109 `tec`, 23 `citykit`.

Read on 2026-12-01: no matcha event beyond batch 1's (the new districts' sitemaps name no matcha event yet). Host pages with a matcha vendor on a roster but no dated block (read by the host's own `website` row, not here): Falls Park Farmers Market, Sioux Falls (Third Day Matcha); Chula Vista Farmers Market (Suerte Coffee, "specialty coffee and matcha drinks"); White Lotus Market, Portland (Fuel Matcha); Mill City Farmers Market, Minneapolis.

### Leads for a person (not written to data)

Handles printed on these calendars that our data lacks: @groundedindy (Indianapolis, the Lucky Maeve's pop-up host) and @themanewildling (Memphis, Matcha Mornings). Matcha evidence the researchers found outside any calendar: Tock pages of Norikase x Cafecito matcha pop-ups (Jacksonville), MatchaFest PHX on Discotech (Oct 17, 2026), Mira Matcha at Pearl's markets (San Antonio), Element Matcha & Coffee at White Rock Farmers Market (Dallas, on ma.to).
