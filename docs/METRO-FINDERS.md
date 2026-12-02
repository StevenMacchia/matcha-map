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
| `eventpages` | A market organizer whose list page links one page per market: the market's printed days and hours, its place, and vendor cards; a vendor whose name or own description says it serves matcha gets those days only. | robots.txt + list + 1 per market page (at most 12) |
| `localist` | Localist calendars (tourism boards, universities). Localist's robots.txt disallows its full-text search (`Disallow: /*/search`), and the list's `keyword=` matches tags only, so two reads: `<origin>/api/2/events?keyword=matcha&days=180&pp=50`, and the plain list of the next 21 days, `<origin>/api/2/events?days=21&pp=100&page=N` (up to 3 pages; a big university prints 110 to 460 events in 21 days), filtered here for matcha. | robots.txt + 2 to 4 requests |
| `dayroster` | A market page that prints each market day's own vendors under a dated heading ("SATURDAY'S VENDORS 12/5" with "Hours: 9am – 1pm"; "Weekend 1 — June 6 & 7, 2026"). A matcha vendor, by its name or the description line under it, gets that block's days and hours only. A season roster under a list of market dates ("Meet Our Winter Market Vendors") is not a dated block and gives nothing. | robots.txt + 1 per page |

Rules every kind follows:

- Only explicit dates the calendar prints (a structured start, or a dated row), from yesterday to 180 days ahead. No relative days.
- A matcha word in the event title makes it a matcha event, and so does a sentence that says both pop-up and matcha ("Join us for a pop-up with @chachacup serving up matcha drinks"); an @handle the text prints is kept. Otherwise only a named matcha vendor in the text of a market-type event counts (title says market, fair, bazaar, flea or makers, or the text says vendors), as "<vendor> at <event>" on that event's day and hours; a passing mention ("a complimentary chai or matcha beverage", Ponce City Market's Chai & Chill) or a dish ("Matcha Brownies" in a cooking class) gives nothing.
- The brand is the event's organizer when it is not the calendar's own organization, else the title (or the vendor). A vendor or title that is a known source's brand in the same state is credited to that source (Matcha Moo at a Chicago market goes to Matcha Moo Tea, @matchamootea), so no duplicate candidate is made.
- Days our data already holds for the brand in that city are skipped (`knownOnDay`, which now passes over generic first words: "Matcha Moo" and "Matcha Mama" are different brands).
- Every item of a `tec`, `ics`, `citykit` or `geodir` calendar carries `validation: "finder"` (written as `validated_by: "finder"` by the validation gate); the market roster pairing and Renegade are not marked.
- Each calendar has its own small fetch budget (at most 10), so a 403 from one district's site does not stop the others; all calendars together take at most `CAL_CAP` (600) fetches a run (about 455 when no page is cached: robots.txt and one search per `tec` calendar, robots.txt, the sitemap and the matcha pages per `citykit` district, up to 5 per `localist` calendar). At one request per second per host this adds a few minutes to a discover run with a cold cache., apart from the market pages' own 300.

Tests: `test/markets-calendars.test.js`, with real answers and pages in `test/fixtures/calendars/` (Downtown Columbus and Choose Chicago and Ponce City Market search answers, a Downtown Raleigh sitemap excerpt, RiNo and Downtown Raleigh event pages, UT Dallas and Visit Plano Localist answers, Mill City, White Lotus and Falls Park market pages).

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

## Batch 3 (2026-12-01): the thin big metros past the downtowns, and the four vendor-list leads

Four researchers went back to Chicago, Dallas-Fort Worth, Philadelphia and Phoenix for food halls, night markets, makers markets and Asian-American community calendars (62 finds, each read with the project fetcher). Wired 9: two Localist calendars that have printed matcha pop-ups (UT Dallas Comet Calendar: "Matcha Pop-Up at Chess Plaza" with Vive Matcha, Nov 10 2025; Visit Plano: Cha Cha Cup at Albion Fit, Feb 22 2026), Japan America Society of Chicago and of Dallas/Fort Worth, Visit Downtown Plano, Phoenix Food Festivals (the Nom Nom night markets in Mesa and Peoria), IN Wilmington (tec), and the Mill City and White Lotus markets (dayroster).

The four vendor-list leads:

| Market | Prints its own market days? | Wired | Today |
|---|---|---|---|
| Mill City Farmers Market, Minneapolis | Yes: a weekly list under "SATURDAY'S VENDORS 12/5", hours 9am to 1pm | dayroster | **Caphin Minneapolis (pandan, ube, matcha) on Sat Dec 5, 9:00 to 1:00, 750 S 2nd St (new)** |
| White Lotus Market, Portland | Yes: per-weekend lists ("Weekend 3 — June 20 & 21, 2026": Fuel Matcha; MATCHAFE and Matchaempdx are listed too but their one-word names carry no matcha word the pipeline reads) | dayroster | 0 (the 2026 summer market is past; the next season's list will read the same way) |
| Falls Park Farmers Market, Sioux Falls | Its winter dates, yes; but Third Day Matcha is on a season roster ("Meet Our Winter Market Vendors"), not on a day's list | no | 0 (not dated by the market) |
| Chula Vista Farmers Market | "Open every Sunday 10:00 am - 2:00 pm" only, no dated days; and Suerte Coffee is a coffee vendor that also serves matcha | no | 0 |

| Metro | Wired this batch | Skipped (why) | Matcha today |
|---|---|---|---|
| Chicago | Japan America Society of Chicago (tec) | Chicago Tea Festival (Shopify page; its 2026 vendor list names Wonderful Matcha, next festival Apr 10-11 2027, no dated block yet); Chicago Artisan Market, Handmade Market Chicago, Ginza Holiday, Wicker Park Bucktown Chamber (plain WordPress, no event shape); Argyle Night Market (GrowthZone page, 2026 vendors without matcha); Logan Square Farmers Market (Wix); Matcha Fest (national tour, Chicago date sold out, no event shape); Christkindlmarket (HTTP 403) | 0 new (Matcha Moo Tea's 10 Sundays from batch 1) |
| Dallas-Fort Worth | UT Dallas, Visit Plano (localist); Visit Downtown Plano, Japan-America Society DFW (tec) | Good Local Markets (Squarespace; Element Matcha & Coffee is on its season vendor list, not a day's list); Asia Times Square (a directory: Meccha Matcha is a tenant, not an event); Lively Local Markets, Panda Fest (no vendor names); Fort Worth Botanic Garden Japanese festival (a tea ceremony, past); the Lower Greenville Underground Market (Instagram only) | 0 |
| Philadelphia | IN Wilmington (tec) | Japan America Society of Greater Philadelphia (Cherry Blossom Festival food court listed Matcha Cafe Maiko in 2025 and 2026; the 2027 page does not exist yet); Philadelphia Christmas Village (booth list, no matcha); Punk Rock Flea (no vendor list); Headhouse Farmers Market (vendor list drawn by script); Dream Asia Food Festival (empty page) | 0 |
| Phoenix | Phoenix Food Festivals (tec) | Arizona Matsuri (EventOn); Japanese Friendship Garden (Wix); Local Trade AZ (Squarespace); Chandler festival pages (vendor applications only); Neon Moon Market (HTTP 404) | 0 |

Matcha evidence the researchers found outside any calendar we can read: Matcha Fest's Chicago local vendors (MatchaCita, Hawa, Chibi Bloom, Matcha Moo Tea, TARY); PhillyVoice on the Oct 8 2026 YeShi night market (Matcha Maiko, OneZo, Tea Do); Kissa Matcha at Asia Times Square (opened June 2026); Sayuri Asian Cuisine serving matcha at the JASDFW Otsukimi festival (Sep 26 2026). University calendars on Localist look like a channel of their own (the UT Dallas pop-up came from a student marketing club); a batch over the big metros' universities is the next candidate.

## Batch 4 (2026-12-01): metros 13 to 50, New York, Los Angeles, San Diego, and university calendars

University calendars: a probe of `calendar.<domain>` and `events.<domain>` for 106 campuses in the big metros found 25 that answer Localist's API (USC, UC San Diego, UC Riverside, Stanford, San Jose State, UT Austin, UT Arlington, UNT, TCU, Trinity, DePaul, Loyola Chicago, Fordham, Northeastern, MIT, George Washington, Howard, Georgia State, NC State, UNC, FIU, University of Miami, UNF, Seattle University, UNO); 7 more refuse it in robots.txt (Columbia, The New School, CUNY, Louisville, Georgia Tech, UCCS, CSU Bakersfield). All 25 are wired. None tags an event matcha today and none lists one in the next 21 days. UT Dallas, wired in batch 3, shows what they can carry: three matcha events in a year (Vive Matcha's pop-up with a student marketing club, a dining "Teaching Kitchen: Matcha"), two of them untagged, which is why the 21-day list is read.

Four researchers covered the remaining big metros (87 finds, each read with the project fetcher). Wired 7: Kendall Center, Cambridge (its calendar listed a weekly "Matcha Meetup" from Aug 26 to Oct 27, 2026), Harvard Square Business Association, ParentMap (Seattle's family calendar), Arts Council for Long Beach, Mott Cha (Nashville's matcha cafe, which runs a market on its own Events Calendar), Things To Lou (Louisville), all `tec`; and Downtown Atlanta Inc (`citykit`). Downtown Norfolk runs CityKit but its sitemap lists no `/do/` pages. Today they give no matcha event.

| Metro | Wired | Skipped (why) | Matcha seen, not readable |
|---|---|---|---|
| New York | none new | Think Chinatown (Squarespace); We Eat Here markets (no event shape); Japan Culture NYC (Squarespace blog) | TIRTIR Matcha House pop-up (Apr 2026, NYC for FREE, a listings blog) |
| Los Angeles, Long Beach | Arts Council for Long Beach | JACCC, Nisei Week (plain WordPress); Little Tokyo Community Council (Squarespace); 626 Night Market (script); MPK Night Market, Westside Night Market (no vendor list) | none |
| San Diego | none | Convoy District (Squarespace; its per-event ICS links are relative and Squarespace disallows `?format=ical`); City special events page (no event shape) | Prosperitea weekend pop-up, Miramar (San Diego Magazine, Sep 2025) |
| San Francisco, Oakland | none | Nihonmachi Street Fair, Oakland Chinatown Chamber (Squarespace); BeChinatown (no event shape); Prescott Night Market (HTTP 404) | For the Love of Matcha at the Grand Lake and Temescal farmers markets (KQED) |
| Sacramento, Fresno, Las Vegas | none | Sacramento Asian Pacific Chamber (robots.txt disallows its search and ICS); Sacramento365, KNPR (no event shape); Visit Fresno (Simpleview); ACDC Las Vegas (plain WordPress) | Nana's Green Tea at the Asian Lantern Festival, Las Vegas, Oct 24 2026 (News 3) |
| Seattle | ParentMap | Pike Place Market (Events Calendar REST answers 404, ICS empty); Uwajimaya Natsu Matsuri (a one-off July page: "matcha with coffee jelly") | Cafe 86 at Fairview Market Hall (Seattle Spectator) |
| Portland | none new | Jade International Night Market (Squarespace) | Japanese Green Tea Co at the Portland Night Market (its own blog) |
| Austin | none | Night at the Market (Wix); Spoiled Night Market (script; a news page mentions matcha carts) | matcha stand at the Spoiled Night Market (CBS Austin) |
| Oklahoma City, Tulsa | none | Visit OKC (Simpleview); Wheeler District (MarketSpread); Tulsa Global District night market (Squarespace) | HQ Coffee & Matcha at the Gardn Market, Tala Matcha at Offline Tulsa Collective (Tulsa Flyer) |
| El Paso, Albuquerque, Tucson, Colorado Springs | none | Visit El Paso, Visit Albuquerque, Visit Tucson (Simpleview); City of El Paso (empty page); PeakRadar, Japan-America Society of Southern Colorado (no event shape) | Whisk Collective Matcha at Squidly Fest (Apr 19, 2026); Tucson Asian Night Market presented by Matcha.com (May 23) |
| Boston | Kendall Center, Harvard Square | Japan Society of Boston (Wix); The Boston Calendar (a listings site that links Kendall Center's own meetup page) | |
| Washington | none | FreshFarm (Dimatchai is a vendor; its vendor page has no dated block) | Dimatchai at the Columbia Heights market |
| Atlanta | Downtown Atlanta Inc | Atlanta International Night Market (EventOn); Norcross city page (CivicPlus) | Shogun Matcha (Rough Draft Atlanta, snippet only) |
| Miami, Tampa, Norfolk | none | Miami Design District (plain WordPress); GMCVB (Simpleview); City of Tampa (no event shape); Downtown Norfolk (CityKit without event pages) | MatchaFest Miami (May 2025, GMCVB) |
| Nashville, Memphis, Louisville | Mott Cha, Things To Lou | Asian Night Market Memphis (its vendor list names Matcha Moment; the 2026 edition, Sep 26-27, is past and the page has no per-day list); Choose901 (Modern Events Calendar) | Comeback Coffee matcha at the Cooper-Young Farmers Market (Choose901 post) |
| Detroit, Milwaukee, Minneapolis, Kansas City, Omaha | none | Asian Street Food Night Market tour (no vendor list); Minnesota Parent (robots.txt disallows its search and ICS); NAAAP KC, Asian Glow Fest (no event shape); HerCafe KC (a matcha cart's own site: its Saturday Overland Park Farmers Market line is a recurring note, not a dated day) | Hastings Market "Music and Matcha", Detroit, Nov 28 (HTTP 429) |

What this round says: outside the platform-shaped calendars, the matcha pop-ups the researchers could find were announced by brands, news and listings blogs, not by a calendar that prints them on their own day. The readable channel now covers 174 calendars; the next yield is more likely from the market organizers' per-day vendor lists (Mill City's shape) than from more city calendars.

## Batch 5 (2026-12-01): night markets, makers and holiday markets, food halls in the 25 largest metros

Two researchers read the vendor lists and December days of 50 markets open in the next 30 days (holiday and winter markets, night markets, makers and flea markets, indoor farmers markets, food halls), and classified each list: per-day, per-weekend, per-event (one page per market date), season-fixed, season-roster, or none. A matcha vendor is dated only from a per-day, per-weekend or per-event list, on that market's own printed days and hours.

New reader, kind `eventpages`: a market organizer's list page links one page per market; each market page prints its days and hours at the top ("Saturday, December 5 — 11am–5pm"), its place, then vendor cards (name, description, link labels). A vendor counts when its name says matcha, or when the opening words of its own description say it serves matcha; a chocolatier with a matcha fudge flavor further down does not. (`findTime` reads "December 5 — 11am–5pm" as 5 to 11; the reader reads the hours after the date.) Wired: Vibe Artisan Markets (Austin, Houston, Denver, San Francisco).

| Market (metro) | List type | Matcha vendor | Matcha vendor-days, Dec 1 to 31 |
|---|---|---|---|
| Holiday Vibe Market, Distribution Hall (Austin) | per-event | slo burn collective ("a specialty coffee and matcha concept") | **2 (Sat Dec 5 and Sun Dec 6, 11am to 5pm), new, wired** |
| Holiday Vibe Market, Pier 27 (San Francisco) | per-event | none | 0 (Dec 12 and 13) |
| SoWa Christmas Market (Boston) | season-roster (Nov 20 to Dec 27, no per-day list) | Lucy and Jane Matcha | 0: not dated by the market (a lead: the vendor's own posts may give its days) |
| Columbus Circle Holiday Market (New York) | Urbanspace vendor map drawn by script | Dream Tea NYC ("holiday sets, matcha, exclusive tea blends"), from a craft-map snippet whose page answered 429 | 0: not readable |
| Occidental Flea Market (Seattle) | no market list found | Tsukime Matcha, on its own pop-ups page (Sat Dec 12, 12 to 1pm) | 0 here: a brand's own page is the own-sites reader's channel |
| DowntownDC Holiday Market, Armadillo Christmas Bazaar (Austin), Porter Flea (Nashville), Camp North End Mistletoe Market (Charlotte), OKC Sparkle, Indiana Statehouse Holiday Market, Christmas Village and Made in Philadelphia, Reading Terminal, Liberty Public Market (San Diego), Mesa Night Market, Queens Night Market vendor page | season-fixed or season-roster, read in full | none with matcha | 0 |
| 626 Night Market (next May 2027), Queens Night Market (April 2027), Smorgasburg NYC (closed for the season) | | | 0 (out of season) |
| Christkindlmarket Chicago, Grand Central Holiday Fair | | | HTTP 403 |
| Seattle Christmas Market, Urbanspace markets | drawn by script | | not readable |

Every reader together now gives **9 matcha vendor-days in the next 30 days, all marked `validation: "finder"`**: Matcha Moo Tea at Wicker Park's Indoor Farmer's Market, Chicago (Dec 6, 13, 20, 27; Choose Chicago), slo burn collective at the Holiday Vibe Market, Austin (Dec 5, 6), Caphin Minneapolis at Mill City Farmers Market (Dec 5), the Chai and Matcha Class at Plum's Cooking Company, Sioux Falls (Dec 6), and Saiko Matcha House at Holidays at the Hollow, Raleigh (Dec 4; capture lane). Six more Matcha Moo Sundays fall in January to March.

## Summary of the lane (2026-12-01, five batches; the calendar sweep stops here)

What the readers cover: 175 calendars and market organizers in `markets.js`: 120 The Events Calendar sites (asked for matcha through their own search API), 24 CityKit downtowns (their sitemaps' `/do/` pages), 27 Localist calendars (25 universities, Visit Plano, UT Dallas: tag query plus the 21-day list), 2 per-day vendor lists (Mill City, White Lotus), 1 market organizer (Vibe Artisan Markets), Shop Local Raleigh (GeoDirectory). About 470 fetches a run with a cold cache, under `CAL_CAP` 600. Every item carries `validation: "finder"`.

What yields:
- A market's own per-day, per-weekend or per-event vendor list. Four of the nine vendor-days come from these (Mill City, Vibe Market Austin, Shop Local Raleigh's market page), and they are the most exact: the market prints the vendor, the day and the hours together.
- A city tourism calendar that repeats a market's vendor line in each date's listing (Choose Chicago: Matcha Moo, 10 Sundays). Exact, but the calendar's claim for every week, not a per-week list.
- Calendars that do print matcha pop-ups when there are some: the CityKit downtowns (past listings in Phoenix, Indianapolis, Memphis, Denver, Raleigh), Kendall Center's weekly Matcha Meetup (Aug to Oct 2026), UT Dallas and Visit Plano. Cheap to keep reading; most weeks they give nothing.

What does not yield:
- Downtown association, university and tourism calendars as a whole: apart from Choose Chicago, the 170 or so wired give one matcha event in the window between them (the Sioux Falls class).
- Season rosters (SoWa, Falls Park, Good Local Markets): a matcha vendor is listed, but no day is; by the rule they give nothing.
- Squarespace (robots.txt disallows `?format=json` and `?format=ical`), script-drawn vendor maps (Urbanspace, Seattle Christmas Market, 626 Night Market), Simpleview tourism sites, Wix, EventOn, Modern Events Calendar, GrowthZone. And most pop-ups are announced only on Instagram, Luma or Eventbrite: four rounds of metro researchers found matcha pop-ups mostly in news pages and listings blogs, not on a calendar that prints them on their own day.

## Leads a person should follow

Ordered by how many dated matcha vendor-days each could give.

1. Season-roster markets with a matcha vendor: ask the vendor or read its own posts for its days. Lucy and Jane Matcha at the SoWa Christmas Market, Boston (to Dec 27); Third Day Matcha at the Falls Park winter market, Sioux Falls (Dec 9, Dec 19 and on); Element Matcha & Coffee at Good Local Markets, Dallas (White Rock, Saturdays to Dec 20); Dream Tea NYC at Columbus Circle (if its page can be read).
2. Brands that publish their own pop-up schedule: Tsukime Matcha (Seattle, tsukimematcha.com/popups: Occidental Flea Market, Dec 12), HerCafe (Kansas City, Saturday Overland Park Farmers Market), Mott Cha (Nashville, its own Events Calendar is wired). The own-sites reader can take the first two if they are sources.
3. Annual festivals whose next vendor list will name matcha: Chicago Tea Festival (Wonderful Matcha, Apr 10-11 2027), the Japan America Society of Greater Philadelphia Cherry Blossom Festival food court (Matcha Cafe Maiko, 2025 and 2026), Asian Night Market Memphis (Matcha Moment, Sept), Uwajimaya Natsu Matsuri (July), Tucson Asian Night Market (presented by Matcha.com, May), 626 Night Market and Queens Night Market (spring), White Lotus Market (summer: Fuel Matcha, MATCHAFE, Matchaempdx; the one-word names need a person to add the brands).
4. Handles printed on calendars that our data lacks: @groundedindy (Indianapolis), @themanewildling (Memphis), @chachacup (Plano; the Visit Plano reader keeps it on the event).
5. Matcha seen only in news or blogs (a person can find each brand's own channel): For the Love of Matcha (Oakland markets), Nana's Green Tea at the Las Vegas Asian Lantern Festival, HQ Coffee & Matcha and Tala Matcha (Tulsa), Whisk Collective Matcha (Albuquerque), Dimatchai (DC FreshFarm), Shogun Matcha (Atlanta), Prosperitea (San Diego), Cafe 86 (Seattle), Comeback Coffee (Memphis), Kissa Matcha and Meccha Matcha (Asia Times Square, Grand Prairie).

### Earlier leads (batches 1 to 4, not written to data)

Handles printed on these calendars that our data lacks: @groundedindy (Indianapolis, the Lucky Maeve's pop-up host) and @themanewildling (Memphis, Matcha Mornings). Matcha evidence the researchers found outside any calendar: Tock pages of Norikase x Cafecito matcha pop-ups (Jacksonville), MatchaFest PHX on Discotech (Oct 17, 2026), Mira Matcha at Pearl's markets (San Antonio), Element Matcha & Coffee at White Rock Farmers Market (Dallas, on ma.to).
