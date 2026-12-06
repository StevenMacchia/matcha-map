# Sources in detail

The README has the one-page table. This file holds the per-source detail. Measured yield is in `docs/DISCOVERY-YIELD.md` (rewritten by `npm run discover -- --report`). Code for the event sites is in `ingest/lib/sites/<name>.js`; the URL patterns and robots lines are in each file's header.

Every crawler reads robots.txt first. It skips a site that answers 401, 403 or 429, or that disallows everything. It sends the project User-Agent and waits at least a second between requests.

## Brand sources (`data/sources.json`)

One object per brand, schema in `data/schema/source.schema.json`. The adapter is picked by the first match:

1. `mato`: `schedule_url` is on ma.to. Event pages are read through their JSON-LD.
2. `luma`: `schedule_url` is on luma.com or lu.ma. Embedded page data, with the calendar's ICS feed as a fallback.
3. `ics`: `schedule_kind` is `ics`.
4. `website`: `schedule_kind` is `website`. Dates are read by rule from the brand's own page.
5. `manual`: `schedule_kind` is `manual` or `none`. Dates come from the inbox only.

After adding a brand, run `node tools/gen-cities.js` (it adds the brand's home city if it is not listed, or the brand has no pin), then `npm run ingest -- --source <id>`.

## The paste inbox

One post per file in `data/inbox/`. First line is the post URL (optional), the rest is the caption. Run `npm run ingest -- --inbox`, or `-- --paste` to read stdin. A post is matched to a source by the handle in the URL or an @handle in the caption; no match means it is skipped, so add the brand first. Confidence is `confirmed` only with a dated, timed, street-addressed post. A date plus a time, address or venue is `likely`. Anything vaguer is `unsure`.

## Event sites (keyless, in `npm run discover`)

- MATO (`ma.to`): city pages and the sitemap, `ingest/lib/mato-city.js`.
- Luma: the places on `luma.com/discover`, then Luma's public paging API for each US place (3 pages of 50). The host calendar is the organizer. Luma's search needs a login and is not used.
- Eventbrite: the matcha search page of each city in `data/cities.json`, then event pages (JSON-LD). A source whose `schedule_url` is an Eventbrite organizer page is read by `ingest/adapters/eventbrite.js`.
- DoStuff network (DoNYC, Do312 and others): finds little, mostly concerts. Do512, DoTheBay and Do314 answer 403 and are skipped.
- Meetup: public search for "matcha" in each listed city. The hosting group is the organizer.
- Allevents.in: the matcha page of each listed city. Confidence is at most `likely`; an event another site has is dropped by title and day.
- Eventbrite, Allevents and Meetup walk the city list in population order, `CRAWL_CITIES_PER_RUN` cities a run (default 150), from a cursor in `.cache/crawl-state.json`. About seven runs cover every city. A city with a 404 or no matcha events is left alone for 7 days.
- Linktree: `linktr.ee/robots.txt` disallows every bot it does not name, so Linktree pages are skipped. Beacons (`ingest/lib/sites/beacons.js`, 2026-11-29): robots.txt allows everything, but the profile pages answer HTTP 403 from Cloudflare to the project fetcher; the run stops at the first 403 and nothing is worked around. When a page does answer, dated link titles are items, schedule and ICS links are leads, and own-site links feed the own-site reader through `.cache/beacons-sites.json`.
- Own sites (`ingest/lib/sites/ownsites.js`): every brand site we know (sources with a website, watching accounts with a profile website, own-site links off Beacons pages), 60 hosts a run from `.cache/ownsites-state.json`, oldest read first; `npm run discover -- --only ownsites --plan` shows the run without fetching. It reads the home page, a Shopify store's `products.json` (dated event products; `ingest/lib/sites/shop-events.js`) and up to two linked events pages: lines under an events heading, or the cards of a dedicated events page; explicit dates only, with a time of day. A standing-day line ("every Saturday 8am-12pm") is a `series` lead in `data/discover-leads.json` for the person who keeps `data/series.json`. Square Online stores are empty shells and are only counted. Finds go to `data/review/`; `npm run ingest` promotes confirmed and likely ones.
- Skipped on purpose: Yelp's own event pages (robots), Posh (client-rendered, disallowed API), Partiful (private invite links), Resident Advisor (club music).

### StreetFoodFinder: a plan, not a reader (2026-12-05)

StreetFoodFinder (streetfoodfinder.com, run by 8 Socks, LLC) publishes food-truck schedules, among them two Triangle trucks that pour matcha: Little House Lattes (Wake Forest, `streetfoodfinder.com/littlehouselattes`) and Matcha Matchi (Morrisville, `streetfoodfinder.com/MatchaMatchi`). No finder reads it, and none will until the terms change or 8 Socks agrees in writing.

- **robots.txt** allows every user agent on the truck pages. It disallows only `/cdn-cgi/`, `/support/`, `/forecast/spot/` and the `/link/` redirects, and it shuts out a list of SEO crawlers.
- **The terms forbid it.** `streetfoodfinder.com/tos` (`/terms` redirects there), section 2, "Use License", grants a license "for personal, non-commercial transitory viewing only". Under it you may not "scrape, extract, or screen record any data", nor use the materials "for any public display (commercial or non-commercial)". Reading a truck's stops and putting them on the map is both. Robots does not override the terms, so the reader is held.
- **Same terms on its partner sites.** `ncsufoodtrucks.com` (NC State's truck schedule, which lists Matcha Matchi at Centennial Campus) runs on StreetFoodFinder: the same robots.txt, the "SFF Apps" footer and the same terms. It is held for the same reason.
- **No feed was found.** One truck page (Little House Lattes) was fetched on 2026-12-05 before the terms were read. It was searched only for feed links, then deleted, and none of its schedule was used. It has a calendar tab (`?tab=calendar`) but no ICS, JSON or embed link.
- **Pages were not searched for "matcha".** That would be extracting from the site too. The two trucks above came from web-search result titles, which name the page but do not read it.

**What would open it, in order:**

1. Each truck's own channel. Little House Lattes and Matcha Matchi have no own site found. A truck that tags @matcha.map.app, or turns its Instagram into a Business or Creator account, is read through Graph like any brand (docs/OUTREACH-TRIANGLE.md).
2. Written permission from 8 Socks, LLC for a non-commercial schedule read of named trucks, or a partner feed. The terms mention "ecosystem partners" with their own rules for content use. Steven asks; a lane never does.
3. With permission, the finder plan:
   - `ingest/lib/sites/streetfoodfinder.js`: given a truck page URL, read the upcoming stops (date, start and end time, spot name, street address) from the page's schedule or calendar tab, through `ingest/lib/fetch.js` (robots, one request a second).
   - Write each stop through `ingest/lib/pipeline.js` with `via: "streetfoodfinder"`, `validated_from` the truck page, `kind: "popup"` and the spot as the venue, so `validate.js` reads it as a finder.
   - Add `"streetfoodfinder"` to `FINDER` in `ingest/lib/validated.js`.
   - Add a `streetfoodfinder` roster channel (`{url}`) to `CHANNELS` and `channelOf` in `ingest/lib/roster.js`, and to the reader table in docs/ROSTER.md, so `roster.js --check` runs it.
   - Add the channel to `little-house-lattes`, `matcha-matchi` and any other matcha truck named in the permission.
   - Test it on a saved page fixture.

Until then both trucks are on `data/roster.json` with no channel and a note citing this section.

## Open data, markets, feeds

Run inside `npm run discover` (`--only permits|markets|feeds|bluesky` runs one).

- permits: city open-data tables of temporary food and special event permits (NYC, Chicago, Los Angeles, San Francisco, Seattle, DC). A holder with matcha or hojicha in its name and a future date becomes an all-day pop-up marked "Temporary food permit on file". Austin and Los Angeles County have no usable table.
- markets: vendor pages of big markets. Renegade Craft Fair is read per fair. Most other sites give a roster without dates, which only adds a watch-list candidate.
- feeds: city food and events RSS in `data/feeds.json`. Add `{ "name", "url", "city", "state" }`.
- Google Alerts (a step for Steven): at google.com/alerts make alerts for `matcha pop up` and `matcha popup`, All results, deliver to RSS feed, and add each feed address to `data/feeds.json`.

## Social and news

- Bluesky: four national queries plus "matcha pop up <city>" and "matcha bar <city>" for 6 of the 40 biggest metros a run, rotating. A 403 or non-JSON answer is a quiet skip.
- Mastodon: public hashtag timelines of mastodon.social, mstdn.social, mas.to, hachyderm.io and mastodon.online for #matcha, #matchapopup, #matchalatte, #matchabar. Signed-out search returns nothing.
- News: Google News RSS is not read (its robots.txt disallows `/rss/search`); Bing news RSS is personal use only. The step uses the open GDELT DOC API, one request every 5 seconds, one national query and 4 metros a run. Local press articles it finds are opened with robots respected.
- Reddit: `reddit.com/robots.txt` disallows everything, so the public JSON pages are not read. With `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` it uses the official API: r/matcha, r/tea and 10 of the 40 metro subreddits a run, one request every 2 seconds, a 429 ends the run.
- Tavily (`social-search` and the watch pass): search snippets of TikTok and Instagram posts, no scraping. Budget in `data/tavily-budget.json`: 120 credits a run, 900 a month, basic search is 1 credit. Each run's cap is the per-run figure or what is left divided by the runs left, never below 5.
- Brave Search: watch-list candidates, and an Instagram result whose snippet announces a pop-up becomes an `instagram:` finding, `likely` at most. Free plan, 1 query a second.

## Official APIs, off until keyed

| Key | Reads | Limits |
|---|---|---|
| `TICKETMASTER_API_KEY` | Discovery API, `keyword=matcha` and `classificationName=food` | free, 5000 calls a day |
| `EVENTBRITE_TOKEN` | organizers of known brands, then other events at their venues (event search left API v3 in 2020) | free, 1000 calls an hour |
| `YELP_API_KEY` | storefront leads only (`npm run shops:keyed -- --provider yelp`); events endpoint and card enrichment are off for good under Yelp's terms, see `docs/YELP-TERMS.md` | 290 a day; answers live under 24 hours in `.cache`, nothing stored |
| `REDDIT_CLIENT_ID` + `REDDIT_CLIENT_SECRET` | Reddit, above | 100 queries a minute |

Not built: Google Programmable Search (closed to new customers) and Google Places (needs a billing account).

## Instagram Graph API

The one source that moves the count. It reads the watch list (`data/watchlist.json`) by Business Discovery and public hashtags. Rules: 200 calls per rolling hour (we stop at 180), hashtags first (capped at 90 calls a run), then accounts due on a 24, 72 or 168 hour cadence. Setup is in `docs/INSTAGRAM-SETUP.md`, budget math and the dry run in `docs/INSTAGRAM-READINESS.md`, review steps in `docs/META-APP-REVIEW.md`. Until the app passes review, only accounts with a role on the app can be read.

## Extraction

Rules first (`ingest/lib/extract.js`): dates, times, addresses, `pay`, `hours`, menu. With `CLAUDE_API_KEY`, a candidate the rules leave unsure goes to the Claude API (`ingest/lib/llm.js`, at most 20 calls a run) as strict JSON. Every field needs its exact supporting quote from the post; a field whose quote is missing is dropped.

## What a card shows and where each piece comes from

A field is filled only when the source gives it.

- `image`: MATO JSON-LD, Luma `cover_url`, ICS `ATTACH`, a brand page's `og:image`, a Graph `media_url`, an oEmbed thumbnail, or an `image:` line in a paste. Downloaded once to `site/img/events/<id>.<ext>` (2 MB or less) because CDN links expire. `npm run images` then makes 1200 px and 400 px copies.
- `posts`: any Instagram post or reel and TikTok video URL, plus the source page.
- `menu`: `menuFromText` (`ingest/lib/extract.js`, words in `ingest/lib/menu-terms.js`).
- `price`: MATO `offers.price`, or a price in the text.
- `description`: the brand's own first line, cleaned, 200 characters at most.
- `links`: website, Instagram and TikTok from `data/sources.json`.

## The review folder

Every finding of every crawler is written to `data/review/<yyyy-mm-dd>.json` after the quality rules and the geocoder. `npm run ingest` reads every `.json` in that folder (dated run files, kept 14 days, and hand-written `sweep-<group>.json` files, never touched) and promotes items at `confirmed` or `likely` that pass the quality rules. A note containing "placeholder", "inferred", "assumed", "sample date", "not checked" or "holiday risk" makes an item `unsure`. Dedupe: same brand or handle, same start day, same venue or within 300 m is one event, merged into the one already held.

`npm run review` prints the items a human must check. To accept one, check the link and set its confidence to `likely` in the file.

## Why TikTok and plain Instagram are not crawled

Their terms forbid scraping and the pages need a login. TikTok's Display API returns only the authorized user's own videos, and the Research API needs an approved application. oEmbed returns a caption for a link you already have; it cannot search. So pasted links go through oEmbed and the inbox, and nothing else touches either site.

<!-- hosts-lane:start (regenerated by the hosts lane; edit the data files, not this block) -->
## Hosts and press feeds for the gap metros (hosts lane, 2026-11-29)

Seeded for the big cities with few or no pop-ups (the 15 largest cities of every state, 211 of 737 with any event on 2026-11-29). 207 hosts in 77 cities joined `data/hosts.json` and 81 feeds in 60 cities joined `data/feeds.json`. Every host row carries notes saying where each fact came from; handles were read off the host's own site unless the notes say a web search. Each row was checked by code before it was written: the source page, the events page and the feed answered 200 with robots.txt allowing our agent, the handle appeared on a non-Instagram page (search-only handles are marked), and an ICS schedule returned a VCALENDAR. Instagram, Facebook, TikTok, Yelp and Google Maps pages were never opened. Research was done by Sonnet workers with web search; the checks and the writes were done by the lane session.

What a host does on the next watch run: it joins the watch list as watching, cadence 72, role host (`seedHosts`), its events page is read by the ics or website adapter, and a caption naming it (handle or alias) is placed at its city, plus its address when it is one site (`usPlace`). Aliases were left out when a name is generic or shared by places in other cities, and for hosts that roam between cities.

| City | Hosts added | Feeds added |
|---|---|---|
| Albuquerque, NM | Sawmill Market (@sawmillmarketabq, website); Rail Yards Market (@railyardsmarket.abq, website); Downtown Growers' Market (@downtowngrowers, website) | Albuquerque.com |
| Anchorage, AK | Anchorage Markets (Anchorage Market at Dimond Center) (@anchoragemarkets, website); Muldoon Community Market (@muldooncommunitymarket, website); Spenard Farmers Market (@spenardfarmersmarket, search); Anchorage Summer Night Market (@anchoragesummernightmarket, search) | Alaska Dispatch News (Anchorage Daily News) |
| Arlington, TX | Downtown Arlington Management Corporation (@dtarlington, website) | none |
| Atlanta, GA | Ponce City Market (@poncecitymarket, website); The Krog District (Krog Street Market) (@thekrogdistrict, website); Chefs Market at Pullman Yards (@chefsmarketatl, website); Smorgasburg Atlanta (@smorgasburgatlanta, website) | Atlanta Magazine; Rough Draft Atlanta |
| Aurora, CO | Stanley Marketplace (@stanleymarketplace, website); On Havana Street (@onhavanastreet, website) | none |
| Austin, TX | Texas Farmers' Market at Mueller (@texasfarmersmarket, website); The Front Market (@thefront.market, website); Greater Austin Asian Chamber of Commerce (Night Market) (@gaaccaustin) | The Austin Chronicle Food |
| Bakersfield, CA | none | 23ABC News Bakersfield |
| Baltimore, MD | Lexington Market (@lexington_market, website); Baltimore Farmers' Market & Bazaar (@thebaltimorefarmersmarket); Ekiben Night Market (@ekibenbaltimore) | Baltimore Fishbowl; Baltimore Magazine |
| Billings, MT | none | Billings Mix |
| Boise, ID | Capital City Public Market (@capitalcitypublicmarket, website); Wintry Market (@wintrymarket, website) | KIVI 6 On Your Side |
| Boston, MA | Boston Public Market (@bostonpublicmarket, website); SoWa Boston (@sowaboston, website); Time Out Market Boston (@timeoutmarketboston, website); Boston Women's Market (@bostonwomensmarket, website) | Boston Magazine Restaurants |
| Burlington, VT | Burlington Farmers Market (@bfmvermont, website); Love Burlington (@loveburlington, website); Burlington City Arts (@btvcityarts, website) | Seven Days Food + Drink |
| Charleston, WV | Capitol Market (@capitolmarketcwv, ics) | WV Living; Charleston Gazette-Mail |
| Charlotte, NC | Urban District Market (@urbandistrictmarket, website); Maker's Market CLT (@makersmarketclt, website); Optimist Hall (@optimisthallclt) | Charlotte On The Cheap |
| Cheyenne, WY | Cheyenne Depot Museum (@cheyennedepotmuseum) | Wyoming Tribune Eagle |
| Chicago, IL | SAUCED Night Market (@saucedmarket, website); Randolph Street Market (@randolphmarket, website); Chicago French Market (@chifrenchmarket, website) | Chicago Food Magazine |
| Cincinnati, OH | Findlay Market (@findlaymarket, website); Art on Vine (@artonvine, website); Crafty Supermarket (@craftysupermkt, website) | Cincinnati Magazine; CityBeat Cincinnati |
| Cleveland, OH | West Side Market (@westsidemarket, website); Cleveland Bazaar (@clebazaar, website); The Cleveland Market (@theclevelandmarket) | Cleveland Scene |
| Colorado Springs, CO | none | Springs Magazine |
| Columbus, OH | North Market (@northmarket, website); Budd Dairy Food Hall (@budddairyfoodhall, website); The Little Grand Market (@thelittlegrandmarket, website); The Grandview Hop (@grandviewhop, website); Downtown Columbus Inc (@downtowncolumbus, website) | Breakfast With Nick |
| Corpus Christi, TX | Grow Local South Texas (@growlocalfarmersmarket, website) | The Bend Magazine |
| Dallas, TX | Dallas Farmers Market (@dallasfarmersmarket, website); Klyde Warren Park (@klydewarrenpark, website); Bishop Arts District (@bishopartsdistrict, website) | D Magazine; Dallas Observer |
| Denver, CO | Dairy Block (@dairyblock, website); Denver Union Station (@denverunionstation, website); LoDo District (@lododenver) | Denverite; Secret Denver |
| Detroit, MI | Eastern Market (Detroit) (@easternmarket, website); Detroit Shipping Company (@detroit_shipping, website); Downtown Detroit Markets (Decked Out Detroit) (@deckedoutdet, website) | Hour Detroit |
| El Paso, TX | The Market (El Paso Art and Farmers Market) (@themarketep, website) | none |
| Fargo, ND | Red River Market (@redrivermarket, website); Broadway Square (@fargobroadwaysquare, website) | Meet Fargo (Fargo Monthly) |
| Fort Worth, TX | Stockyards Night Market (@fortworthstockyards, website); The Rabbit Hole (@rabbitholefwtx, website); Near Southside Inc (@nearsouthside) | Fort Worth Weekly; Fort Worth Report |
| Fresno, CA | Downtown Fresno Partnership (@downtownfresno, website); Bad Girls Market (@badgirlsmarket, search); The Market on Kern (@themarketonkern, website) | Fresnoland |
| Greensboro, NC | Greensboro Farmers Curb Market (@gsocurbmarket, website); Revolution Mill (@revolution_mill, website); The Corner Farmers Market (@cornermarketgso) | none |
| Henderson, NV | Water Street District (@waterstreetdistrict, website) | none |
| Honolulu, HI | Our Kaka'ako (@ourkakaako, website); Honolulu Night Market (@hnlnightmarket, search, website); Malama Hawai'i Makers Market (@malamahawaiimarket, website); Art + Flea (@artandflea, website) | Honolulu Magazine |
| Houston, TX | Discovery Green (@discoverygreen, website); POST Houston (@posthtx, website); The Informal Grub (Heights Mercantile and Rice Village Farmers Markets) (@the_informal_grub) | Houston Press |
| Huntsville, AL | The Market at MidCity (@midcitydistrict, website); The Moonlight Market (@downtownhsv, website); Stovehouse (@stovehouse, website) | Huntsville Business Journal |
| Indianapolis, IN | Bottleworks District (@bottleworksindy, website); Harrison Center (@harrisoncenterarts, website); Downtown Indy Alliance (@downtownindy, website) | Indianapolis Monthly; edibleINDY |
| Jackson, MS | Mississippi Farmers Market (@msfarmersmarket); Magnolia Sunset Markets (@magnoliamarketsjxn, website) | Mississippi Free Press |
| Jacksonville, FL | Riverside Arts Market (@riversideartsmarket, website); 904 Pop Up (@904popup, website); Asian Night Market Jax (@asiannightmarketjax, website); Downtown Vision (DTJax) (@dtjax, website) | Jacksonville Today |
| Kansas City, MO | City Market KC (@citymarketkc, website); Strawberry Swing (@strawberryswingkc, website); Art Garden KC (@artgardenkc, website) | The Pitch KC Food & Drink; KCUR Arts & Life |
| Las Vegas, NV | Market in the Alley (@marketinthealley, website); Shop & Seek (@shopandseeklv, website); Downtown Container Park (@containerpark) | Eater Vegas |
| Lexington, KY | Greyline Station (@greylinestation, website); Lexington Farmers' Market (@lexfarmmkt); Hamburg Pavilion (@hamburgpavilion, website) | none |
| Lincoln, NE | Haymarket Farmers Market (Downtown Lincoln Association) (@downtownlincoln, website); LUX Center for the Arts (@lux_center, website); Wax Buffalo Winter Market on O Street (@waxbuffalo) | none |
| Little Rock, AR | Little Rock Farmers Market (River Market) (@rivermarketlr, website) | Arkansas Times |
| Long Beach, CA | Downtown Long Beach Alliance (@dtlballiance, website); Bixby Knolls First Fridays (@bixbyknolls, website) | Longbeachize |
| Los Angeles, CA | Smorgasburg LA (@smorgasburgla); Grand Central Market (@grandcentralmarketla, website); ROW DTLA (@rowdtla, website); Melrose Trading Post (@melrosetradingpost) | none |
| Louisville, KY | Logan Street Market (@loganstreetmarket, website); Louisville Downtown Partnership (@downtownlou, website); Revelry Boutique + Gallery (@revelrygallery, website) | LEO Weekly Food and Drink |
| Manchester, NH | none | New Hampshire Magazine Food & Drink; Manchester Ink Link |
| Memphis, TN | Crosstown Concourse (@crosstownconcourse, website); Downtown Memphis Commission (@downtownmemphis) | Memphis Flyer Food and Drink |
| Mesa, AZ | Downtown Mesa Sunset Market (@downtownmesa, website) | none |
| Miami Beach, FL | Lincoln Road Farmers Market (@lincolnrd, website) | none |
| Miami, FL | Wynwood Marketplace (@wynwood_marketplace, website); Night Market at Miami Worldcenter (@miamiworldcenter, website); Vizcaya Village Night Market (@vizcaya_museum, website) | none |
| Milwaukee, WI | Milwaukee Night Market (@mkenightmarket); Milwaukee Makers Market (@milwaukeemakersmarket, website); Milwaukee Public Market (@milwaukeepublicmarket, website); Sherman Phoenix (@sherman.phoenix.marketplace); I Heart Indie Markets (Milwaukee) (@mke_ihimpopups, website) | Milwaukee Magazine; OnMilwaukee |
| Minneapolis, MN | Midtown Global Market (@midtownglobalmarket, website); Mill City Farmers Market (@millcityfarmersmarket, website); Field and Festival (@mplscraftmkt, website) | Racket |
| Nashville, TN | Nashville Farmers' Market (@nashvillefarmersmarket, website); Nashville Black Market (@thenashvilleblackmarket, website); Assembly Food Hall (@assemblyfoodhall, website); 12 South Farmers Market (@12southfarmersmarket, website) | Nashville Banner |
| New Orleans, LA | St. Roch Market (@st.rochmarket, website) | Eater New Orleans; New Orleans Magazine |
| New York, NY | Smorgasburg (@smorgasburg); Queens Night Market (@queensnightmarket); Artists & Fleas (@artistsandfleas); Chelsea Market (@chelseamarketny, website); Brooklyn Flea (@bkflea) | none |
| Norfolk, VA | Selden Market (@seldenmarket); Norfolk Flea Market (@norfolkfleamarket, website) | none |
| North Little Rock, AR | Argenta Arts District (@argentaarts, website) | none |
| Oklahoma City, OK | Asian District Cultural Association (@asiandistrictok, website); Scissortail Park (@scissortailpark, website); Downtown OKC (@downtownokc, ics); Midtown OKC (@midtownokc, website) | Oklahoma Gazette Food & Drink; Oklahoma City Free Press |
| Omaha, NE | Midtown Crossing (@midtowncrossing, website); Omaha Farmers Market (@omahafarmersmarket); Benson First Friday (@bffomaha) | Oh My! Omaha; The Reader Omaha |
| Philadelphia, PA | Chinatown YeShi Night Market (PCDC) (@chinatownpcdc, website); Reading Terminal Market (@rdgterminalmkt); Center City District (@centercitydistrict, website); Made in Philadelphia Holiday Market (@philaholidays, website); Southeast Asian Market at FDR Park (@seamarket_fdrpark, website) | Eater Philly; Philadelphia Magazine Foobooz |
| Phoenix, AZ | Roosevelt Row CDC (@rooseveltrowcdc); Sidewalk Saturdays (@sidewalk.saturdays); Downtown Phoenix Farmers Market (@dtphxfarmersmarket); Downtown Phoenix Inc (@downtownphoenix, website) | Phoenix Magazine Food and Drink |
| Pittsburgh, PA | Neighborhood Flea (@neighborhoodflea, website); I Made It! Market (@imadeitmarket, website); Downtown Pittsburgh Partnership (@downtownpitt, website) | Pittsburgh City Paper; Pittsburgh Magazine Eat and Drink |
| Plano, TX | Legacy Food Hall (@legacyfoodhall, website) | none |
| Portland, ME | Fete Market (@fetemarketme); Thompson's Point (@thompsonspoint, website) | Portland Press Herald restaurant industry |
| Portland, OR | Portland Night Market (@portlandnightmarket, website); Portland Saturday Market (@portlandsaturdaymarket, website); White Lotus Market (@whitelotusmarket, website) | Portland Mercury; Portland Monthly |
| Riverside, CA | Riverside Food Lab (@riversidefoodlab); Riverside Art Museum (@riversideartmuseum) | The Raincross Gazette |
| Sacramento, CA | Midtown Farmers Market (Midtown Association) (@exploremidtown, website); Downtown Sacramento Partnership (@downtownsac, website); Our Street Night Market (@ourstreetmarket, search) | Sactown Magazine; Sacramento365 |
| San Diego, CA | Little Italy Mercato (@littleitalymercato); Liberty Public Market (@libertypublicmarket, website); San Diego Made Markets (@sdmademarkets) | San Diego Magazine; Secret San Diego |
| San Francisco, CA | Ferry Building Marketplace (@ferrybuilding, website); Foodwise (Ferry Plaza Farmers Market) (@foodwise, website); Sunset Mercantile (@sunsetmercantile, website); Off the Grid (@offthegridsf, search); West Coast Craft (@westcoastcraft, website) | none |
| San Jose, CA | San Pedro Square Market (@spsmarket, website); Garden at the Flea (@gardenattheflea, website) | The San Jose Blog |
| Seattle, WA | Pike Place Market (@pikeplacepublicmarket, website); Fremont Sunday Market (@fremontsundaymarket, website); Seattle Farmers Markets (Neighborhood Farmers Market Alliance) (@seattlefarmersmkts, website); Chinatown-International District (CID) Seattle (@cidseattle, website) | none |
| Somerville, MA | Bow Market (@bow.market, website) | none |
| St. Paul, MN | Little Mekong Night Market (@littlemekong); Saint Paul Farmers Market (@stpaulfarmersmarket) | none |
| Stockton, CA | Downtown Stockton Alliance (@downtownstockton, website) | Stocktonia |
| Tampa, FL | Water Street Tampa (@watersttampa, website); Armature Works (@armatureworks_tampa, website); Sparkman Wharf (@sparkmanwharf, website) | Creative Loafing Tampa Bay |
| Tucson, AZ | Mercado District Tucson (MSA Annex) (@mercadodistricttucson, website); Tucson Asian Night Market (@tucsonasiannightmarket, website); Vegan Tucson Night Market (@vegantucsonnightmarket, website) | Tucson Foodie; Tucson Weekly |
| Tulsa, OK | Mother Road Market (@motherroadmarket, website); Downtown Tulsa Midweek Market (@downtowntulsaok, website) | Tulsa World restaurants |
| Virginia Beach, VA | Old Beach Farmers Market (@oldbeachfarmersmarket, website) | none |
| Washington, DC | Union Market (@unionmarketdc, website); DowntownDC Holiday Market (@downtowndcholidaymarket, website); The Wharf (@thewharfdc, website); Eastern Market (Capitol Hill) (@easternmarket_dc) | Washingtonian; Washington City Paper |
| Westwego, LA | NOLA Nite Market (@nolanitemarket, website) | none |
| Wichita, KS | Old Town Wichita (@oldtownwichita, website); MakeICT (@makeict, website); Grit Collab (@gritcollab, website) | KMUW Flyover Food |
| Wilmington, DE | Downtown Wilmington Farmers Market (Downtown Visions) (@downtownwilmde, website); Riverfront Wilmington (@riverfrontwilmington, website) | Delaware Today |

### Skipped, and why

- Sundance Square (Fort Worth): handle only from a search snippet and sundancesquare.com failed TLS on our check, so no source page could be read
- 365 Night Market (San Jose): an Oakland organizer that runs in several Bay Area cities; pinned to one city its handle would misplace the others
- Phoenix New Times food feed: the feed answered with one item from 2025-09, stale
- Eater Phoenix feed: newest item 2026-05-29, stale
- Hunt + Gather (Colorado Springs): its handle did not appear on any page our check could read (script-rendered site), so not written
- Mesa Night Market (Nom Nom Events, also billed as Metro Phoenix Night Market): handle from search only and not on the ticket page our check read; metrophoenixnightmarket.com does not resolve
- Westside Night Market (Long Beach): the only handle on its page is the city of Long Beach economic development account, not a market account
- Memphis Farmers Market: the handle memfarmersmkt shows on no page our check could read (its site and the I Love Memphis guide give none); left out
- Eater Nashville and Eater Twin Cities feeds: newest items May and August 2026, stale
- KISS El Paso feed: a pop radio station, not food coverage
- El Paso, Colorado Springs: one host or none could be sourced
- Bakersfield: no host whose handle could be confirmed on a page (Bako Market, East Bakersfield Night Market); feed only
- Manchester NH, Billings MT: no host with a confirmable handle; feeds only
- Mesa Night Market (Nom Nom Events) and 365 Night Market came back again from the fill pass; left out for the reasons above
- Little Mekong Night Market: found twice, written once
- 626 Night Market: handle from search only and it moves between San Gabriel Valley sites (Arcadia is not a city page); left out
- Eater Detroit feed: newest item February 2026, stale
- Time Out Market Miami: closed in 2023
- Indianapolis City Market: closed to the public for redevelopment since March 2024 per indycm.com
- Indy Night Market: no working official site found, handle only from search
- Scioto Arts Market, Franklinton Night Market, German Village Makers Market: no official site found
- North Market and Little Grand Market ICS: not offered (the ical URLs returned HTML), so website schedule used
- From Here On Food Hall (Chicago): handle fromhereonchi found, but no pop-up vendor events on its happenings page
- Revival Food Hall (Chicago): official site redirects away and no handle found without Instagram
- Railway Heights Market (Houston): its site shows two different handles, could not tell which is official
- Time Out Market Chicago: no handle or address on its page
- Little White Oak Night Market and Asia Society Texas Night Market (Houston): site dead or blocked, 2018 or one-off events
- Jacksonville The Block Jax: fixed vendor food hall, no pop-up rotation or Instagram handle found
- Jacksonville Brew & Browse: organizer and handle not confirmed
- Fort Worth Food + Wine Foundation Night Market: official page blocked and no source URL for the handle
- Fort Worth Wandering Roots and Flipstone markets: no own site or handle read
- Metro Phoenix Night Market (Mesa): its site shows only a Facebook link, no Instagram handle on a site page
- Eater Phoenix feed: valid but latest item 2026-05-29, stale
- Phoenix: no Dusk Market or Melrose Static Hall handle confirmed
- Philadelphia Bok Building: site unreachable
- FoodieLand Night Market: site footer has no Instagram link and search found no official handle
- Pop.CLTure (Charlotte organizer of Finally Fridays): organizer not a venue, handle only seen in search snippets
- Santana Row: events page shows no markets or vendors
- Japantown San Jose: no Instagram link or dated events on jtown.org
- Camp North End: no handle or address found on its site
- San Jose Flea Market (sjfm.com): same address as Garden at the Flea, covered by that host
- Nebel's Alley Night Market: only 2024 dates found, no official site or handle
- Virginia Beach feeds: none found that cover food (WAVY and WTKR are general news; Coastal Virginia Magazine feed last item Sept 2025)
- Baltimore: Charm City Night Market and Baltimore Public Markets skipped, no reachable site with a confirmed handle
- Long Beach CA: Long Beach Night Market (no official site or handle found), Queen Mary Night Market (no event page confirmed)
- Broadway Market and Long Beach Farmers Market sites found were Buffalo NY and Long Beach NY, ignored
- Denver Central Market: no Instagram link on its site
- Zeppelin Station: no Instagram link on its site
- The Well (Colorado Springs): site fetched showed a Squarespace placeholder handle, nothing confirmable
- Rocky Mountain Maker's Market (Colorado Springs): site is gone, only a 2023 listing shows the handle
- Colorado Springs: only one confirmed host found; Aurora: two; Denver: three (below the 3 minimum for Colorado Springs and Aurora)
- ICS: tribe_events ical probe on onhavanastreet.com, dairyblock.com, stanleymarketplace.com, huntandgathercos.com returned HTML, not VCALENDAR
- El Paso: Hazy Moon Night Market has no own site or findable handle; Desert Spoon Food Hub site shows no Instagram or address
- Albuquerque feeds: none found with food coverage (abqraw is crime news, abqjournal 404, alibi unreachable)
- Mesa feeds: only Phoenix outlets (Phoenix New Times food, Eater Phoenix stale), left to the Phoenix lane
- Tucson: Di Luna Candles night markets and Desert Haze (Instagram only) skipped, no readable site facts
- Mesa: Eastmark Farmers Market skipped, no handle found
- Las Vegas feeds: none confirmed (Eater, Review-Journal, Secret Las Vegas all blocked)
- Our Street Night Market (Sacramento): no own site or handle found
- Famous Foods Street Eats (Las Vegas): official site not found
- Fresno 559 Night Market: no own site, handle unconfirmed
- Fresno has only 2 weak-to-medium hosts; Bad Girls Market has no site or address
- Sactown, Fresnoland are general local outlets, not food-only
- Market at Malcolm Yards (Minneapolis): site 403 and search gave no handle
- Keg and Case Market (St. Paul): site 404, no handle found, status uncertain
- Washington Heights Night Market (Milwaukee): no site or handle found
- Hmongtown Marketplace (St. Paul): site has only a Facebook link
- Asian Street Food Night Market Festival: touring festival, no confirmed venue, site looked unreliable
- St. Paul: only two hosts found and no St. Paul-specific feed (Eater Twin Cities and Racket cover it)
- Louisville Eater: feed dead, newest item 2014
- Memphis Eater: no city edition
- Asian Night Market Memphis: no confirmed official site or handle
- Louisville Farmers Market and Mellwood: site not reachable
- Nashville Banner is general news, not food-only
- Nashville Eater feed is stale (last item May 2026)
- Secret Nashville: feed returned a Wix page
- Crossroads KC (kccrossroads.org): no Instagram link on the site
- Sheelytown Market, Omaha: no Instagram link on the site and none found by search
- Make Ready Market OKC: site unreachable
- Eater editions for OKC, KC and Omaha: no feeds exist
- Axios Local Kansas City: no feed at the tried URL
- Strang Hall, Overland Park: fixed restaurants, not rotating pop-ups
- Arlington TX: no Arlington-specific feed found (Secret Dallas and Eater Dallas cover Dallas only)
- Arlington Rhythm & Relics, Urban Traders Market: run under Downtown Arlington (covered by the district host)
- French Market, Frenchmen Art Bazaar, Auction House Market New Orleans: handle or address could not be confirmed from their own pages
- Bakersfield: Bako Market and East Bakersfield Night Market have no site and no handle confirmed on a page I read; no hosts listed
- Stockton: Stockmarket, Vegan Soulstice and others had no confirmed current site or handle
- Riverside: 951 Night Market and Magnolia Center market had no current official page
- Night Market Cleveland: site 403 and no handle confirmed
- Cleveland Flea: appears closed, replaced by The Cleveland Market
- City Flea (Cincinnati): site unreachable, handle not confirmed
- No ICS feeds found on any host site
- Billings: Yellowstone Valley Farmers Market (https://www.yvfm.org) has a vendor list but no dates and no Instagram on its site (Facebook only); no handle found via search, so no host. Other Billings markets (WinterFair, holiday markets) are one-offs.
- Cheyenne Farmers Market (Community Action of Laramie County) and Makers Market LLC: no Instagram handle found on any page read; skipped.
- Fargo: Folkways Night Bazaar and Plains Art Museum not added; handles unconfirmed.
- Feeds are general local news feeds, not food-specific; Billings Mix and Wyoming Tribune Eagle/Gazette-Mail feeds were confirmed to have 2026 items but not checked for food coverage.
- Racha Night Market (Columbus): ma.to page lists no site or handle, organizer is a venue only
- The Food Trust Night Market (Philadelphia): night market page 404, not current
- Asian Glow Fest KC: organizer Saigon Night Market has no site or handle found; event was Mar 2026
- Downtown Summerlin (Las Vegas): site shows only the Summerlin handle and TikTok
- Hazy Moon Night Market (El Paso): no site or handle found
- Fresno, Sacramento, El Paso: only the hosts above found; El Paso has none new
- Albuquerque feed note: albuquerque.com is an events and things-to-do site, latest item Nov 18 2026; ABQ RAW is crime news and abqthemag.com last posted July 2026
- Anchorage Farmers Market (anchoragefarmersmarket.org, 1420 Cordova St): no Instagram handle on site or in search results
- Greenbelt Night Market (Garden City): only a pages.dev site with no Instagram and no real domain
- Anchorage Weekend Downtown Market (awdmarket.com): no Instagram handle on site
- South Anchorage and Midtown Anchorage farmers markets: no Instagram handle found
- Boise feeds: no food feed found; KIVI is general news, Idaho Statesman and Boise Weekly feeds returned nothing usable, Boise Eater blocked
- Anchorage feed is the general ADN feed; the food-drink category feed returned no items
- Honolulu Civil Beat and MidWeek feeds work but are not food focused
- Birmingham AL: not needed, Huntsville has 3 hosts
- Rocket City Market / University Pickers (Huntsville): no official handle found on a site
- Cultivation Food Hall (Jackson): appears closed
- Hillcrest Farmers Market (Little Rock): no own site or handle confirmed
- Misfit Maker Market (Little Rock): no official site read
- feeds all three cities: no clean food/pop-up feed found; journalstar.com and greensboro.com RSS are stale or unfiltered, Triad City Beat feed is mostly off-topic
- Lexington NoLi Night Market and Kentucky Pop-Ups: no official site found, handles unconfirmed
- Greensboro Geeksboro Market (Dragon's Hoard): geek-niche, no schedule page read
- Lexington, Greensboro, Lincoln: no ICS feeds found
- Manchester NH: no host with a confirmable handle (Manchester Farmers and Makers Market at Arms Park has no handle or site in sources; Intown Manchester site is gone; Manchester Craft Market is a Mall of NH shop with only Facebook)
- Chancery Market (Wilmington DE): food hall at 1313 N Market St but no Instagram handle on its site or in sources
- DE.CO (Wilmington DE): official site not found
- Trolley Square Market (Wilmington DE): no official site or handle found
- Old Port Square / Monumental Markets (Portland ME): not checked for a handle
- Wichita Asian Night Market: no official site or handle found
- Southern Night Market (Tampa): site not found
- Tulsa Farmers Market: no official site found in search
- Tulsa: only 2 hosts found; Tulsa World feed is a search feed that mixes in non-Tulsa items
- Fareground (Austin): no Instagram handle on its site or in search results
- Dallas Asian night markets (Sandwich Hag, Dallas Night Markets): no current 2026 site or handle found
- Atlanta Night Market / Atlanta International Night Market: no official site or handle found
- Triangle Food and Artisan Market (Austin): no handle found
- Makers + Markets ATL, Markets for Makers, Boho Market: official site or handle not confirmed
- Ocean Beach Farmers Market: only the MainStreet office address, handle oceanbeachca; weak, skipped
- San Diego Vegan Night Market: site password protected, no handle read
- Times of San Diego feed: general news, not food
- Time Out Market Miami: closed June 30, 2023
- Smorgasburg Little River Night Market: status unclear, postponed
- Coral Gables Farmers Market: only the city account, season ended March 2026
- DC night markets (Tiger Fork, Hi-Lawn, MOAPIA): one-off events, no host site read
- Detroit Night Market at The Congregation: no official site read
- Planet Detroit: not a food feed
- Miami: only 4 hosts found, no strong Miami press feed beyond those already listed
- Boston.com food: page is HTML, no verified feed URL
- Eater Boston: could not verify feed
- Oakland First Fridays: site 403, official Instagram handle not confirmed
- Pine Street Market: the pinestreetmarket.com site is Avondale Estates GA, not Portland
- Portland Mercado: Instagram on site belongs to Hacienda CDC, not the market
- Portland Flea: site unreachable, handle unconfirmed
- SF Night Market / Chinatown Night Market: no official site found
- Willamette Week and Eater Portland feeds: not confirmed

### Fetches that failed (not retried)

https://www.axios.com/local/columbus/feed.xml: bot check; https://www.axios.com/local/indianapolis/feed.xml: bot check; https://www.columbusalive.com/arc/outboundfeeds/rss/: 402 access restricted; https://www.columbusmonthly.com/feed/: 402 access restricted; https://www.experiencecolumbus.com/blog/rss/: 403 access denied; https://columbus.eater.com/rss/index.xml: no response; https://indianapolis.eater.com/rss/index.xml: no response; https://secretcolumbus.com/feed/: no response; https://www.franklintonnightmarket.com/: DNS failure; https://indynightmarket.org/: DNS failure; https://budddairy.com/: DNS failure; https://asiasociety.org/texas: 402 payment required; https://www.axios.com/local/chicago/feed: 403; https://www.axios.com/local/houston/feed: 403; https://www.chicagotribune.com/food-drink/feed/: fetch blocked; https://saucedmarket.com/ (no www): certificate mismatch; www version worked; https://www.chron.com/rss/feed/Food-Dining-1012.php: 404; https://sundancesquare.com: certificate error; https://www.riversideartsmarket.com: SSL error; https://fwtx.com/eat-drink/fwfwf-night-market-returns-to-fort-worth-in-november/: 403; https://fwtx.com/feed/: 403; https://fortworth.culturemap.com/rss/: 404; https://www.fortworth.com/blog/feed/: 404; https://www.thejaxsonmag.com/feed/: 404; https://www.jaxdailyrecord.com/feed: 404; https://www.fortworthmag.com/feed/: empty response; https://phoenixfoodfestivals.com/?post_type=tribe_events&ical=1&eventDisplay=list: 406 Not Acceptable; https://www.axios.com/local/phoenix/feed: bot check; https://www.axios.com/local/philadelphia/feed: bot check; https://secretphiladelphia.com/feed/: redirects to a lander page, not a feed; https://charlotte.eater.com/rss/index.xml: fetch blocked by tool; https://www.mercurynews.com/food-drink/feed/: fetch blocked by tool; https://www.axios.com/local/charlotte/feed.xml: 403; https://sanjosespotlight.com/feed/ and https://www.sanjoseinside.com/feed/: valid RSS but no food coverage, not used; https://www.sjdowntown.com/: 403; https://www.charlottemagazine.com/feed/: SSL handshake failure; https://www.campnorthend.com/visit: 404; https://lbpost.com/feed/: bot check; https://downtownlongbeach.org/?post_type=tribe_events&ical=1&eventDisplay=list: bot check (curl); page itself read via fetch; https://bixbyknollsinfo.com/: 406 to curl; page read via fetch; https://baltimoremarkets.org/: 403; https://www.pilotonline.com/feed/: 403; https://virginialiving.com/feed/: bot check; https://www.visitvirginiabeach.com/explore/beaches-districts/vibe-creative-district/: 403; https://denver.eater.com/rss/index.xml: fetch blocked by tool; https://www.westword.com/food-drink/feed: 403; https://www.csindy.com/rss/: 404; https://www.csindy.com/feed/: 404; https://gazette.com/search/?f=rss: too many redirects; https://rockymountainmakersmarket.com/: DNS failure (site gone); https://www.madebyusmarket.com/: DNS failure; https://mercadodistrict.com/?post_type=tribe_events&ical=1&eventDisplay=list: 403; https://www.elpasoinc.com/feed/: 403; https://nmpoliticalreport.com/feed: 403 bot check; https://www.albuquerquemagazine.com/feed: bot check; https://alibi.com/feed: timeout; https://www.azcentral.com/arc/outboundfeeds/rss/?outputType=xml: 402 restricted; https://sawmillmarketabq.com/: DNS failure; https://www.msaannex.com/: DNS failure; https://vegas.eater.com/rss/index.xml: fetch tool refused the host, unconfirmed; https://sacramento.eater.com/rss/index.xml: fetch tool refused the host, unconfirmed; https://www.containerpark.com: 403; https://www.reviewjournal.com/entertainment/dining/feed/: 403; https://lasvegasweekly.com/rss/: 402; https://secretlasvegas.com/feed/: connection refused; https://www.sacramentomagazine.com/feed/: fetch error; https://malcolmyards.market/: 403; https://www.axios.com/local/twin-cities/feed: 403 bot check; https://www.citypages.com/feed/: 403; https://www.tcbmag.com/feed/: 403 bot check; https://urbanmilwaukee.com/feed/: 403; https://www.jsonline.com/arcio/rss/: 402 access restricted; https://kegandcase.com/: 404; https://littlemekong.com/ (direct fetch): 403, read through WebFetch instead; https://nashville.eater.com/rss/index.xml: WebFetch refused the host; read with curl instead, items up to 2026-05-11 only; https://www.southmainmarket.com/: 525; https://www.tirrc.org/: certificate mismatch; https://www.axios.com/local/nashville/feed: bot check; https://www.louisville.com/feed: bot check; https://www.eatlouisville.com/feed: bot check; https://www.courier-journal.com/arcio/rss/category/entertainment/dining/: access restricted; https://www.nashvillescene.com/feed/: page removed; https://www.asiandistrictokc.com/: DNS failure (wrong domain, real one is asiandistrictok.com); https://lenexapublicmarket.com/: 403; https://www.plentymercantile.com/: 403; https://kcnightmarket.com/: 403; https://flatlandkc.org/feed/: bot check; https://www.axios.com/local/omaha/feed: bot check; https://www.growlocalsouthtexas.com: DNS failure; https://www.dmagazine.com/food-drink/feed/: bot check; https://frenchmarket.org: page returned no readable Instagram or address, not used; https://www.frenchmenartmarket.com: redirect, not followed; https://www.auctionhousemarket.com: no Instagram or address on page; https://www.aol.com/articles/bako-market-return-dignity-health-164953998.html: safety check rate-limited, not read; https://www.pe.com/feed/: 404 not found; https://www.recordnet.com/arcio/rss/: 402 access restricted; https://nightmarketcle.com/: 403; https://cleveland.eater.com/rss/index.xml: no response (connection failed); https://pittsburgh.eater.com/rss/index.xml: no response (connection failed); https://clevelandmagazine.com/feed: returned HTML, not XML; https://secretcleveland.com/feed/: returned HTML (shop page); https://secretcincinnati.com/feed/ and https://secretpittsburgh.com/feed/: no response; https://www.axios.com/local/cleveland/feed: bot check; https://www.clevelandflea.com/ and https://thecityflea.com/: empty or socket closed; https://fargounderground.com/feed/: 403; https://downtownbillings.com: 403; https://www.inforum.com/feed: 404; https://ktvq.com/feed: 404; https://www.yellowstonevalleyfarmersmarket.com: DNS fail; https://thefoodtrust.org/night-market: 404; https://metrophoenixnightmarket.com: DNS not found; https://www.reviewjournal.com/entertainment/dining/feed/: bot check; https://abq.news/feed/: bot check; https://www.sourcenm.com/category/food/feed/: bot check; https://lasvegasweekly.com/feed/: 404; https://honolulu.eater.com/rss/index.xml: timeout/no response via curl; https://boise.eater.com/rss/index.xml: timeout/no response via curl; https://www.boisedev.com/feed/: bot check; https://ourkakaako.com/hnm/: 403 to curl; https://www.wintrymarket.com/wintry-makers/: 406 to curl; https://www.ancmarketsocial.com/ and https://www.centermarketak.com/: DNS not found; https://downtownhuntsville.com: certificate error; https://www.downtownhuntsville.com/themoonlightmarket: certificate error; https://www.arkansasbusiness.com/rss: bot check; https://www.localpalate.com/feed: 403; https://idleclassmag.com/feed/: timeout; https://littlerock.com/events/west-little-rock-farmers-market/: 404; https://www.aceweekly.com/feed/: 403; https://www.visitlex.com/feed/: 403; https://kykernel.com/feed/: 403; https://www.axios.com/local/raleigh/feed: bot check; https://triadmomsonmain.com/feed/: 403 Cloudflare; https://www.rhinotimes.com/feed/: 403 Cloudflare; https://www.hearnebraska.org/feed/: 403; https://www.nolicdc.org/: domain parked, not the real site; https://www.craftedsocial.com/: fetch safety check rate-limited, not read; https://www.portlandfoodmap.com/feed/: bot check (Cloudflare); https://www.visitwilmingtonde.com/blog/rss: 403 access denied; https://www.delawareonline.com/news/rss: 402 restricted; https://www.burlingtonfreepress.com/rss: 402 restricted; https://www.portlandmonthly.com/feed/: 406; https://riverfrontwilm.com/?post_type=tribe_events&ical=1&eventDisplay=list: 403 to curl; https://www.publicmarkethouse.com: redirects to an unrelated domain; https://www.intownmanchester.com: domain for sale; https://www.chancerymarket.com: DNS not found; https://tampa.eater.com/rss/index.xml: timeout/no response; https://secrettampa.com/feed/: no response; https://www.axios.com/local/tulsa/feeds/: bot check; https://www.bizjournals.com/wichita/feed/: bot check; https://www.visittampabay.com/blog/feed/: 403; https://www.southernbrewingandwinemaking.com: DNS failure; https://www.hallonfranklin.com: DNS failure; https://www.thetulsavoice.com/feed: no response; https://www.dallasobserver.com/food-drink/feed: 403; https://www.atlantamagazine.com/dining-news/feed/: bot check; https://www.axios.com/local/dallas/feed: bot check; https://www.legacyhall.com/: certificate mismatch; https://www.lunarfoundation.org/: parked domain; https://www.nightmarket.fun/: page content empty on fetch; https://dallasfarmersmarket.org/?post_type=tribe_events&ical=1&eventDisplay=list: returned HTML not ICS; https://pullmanyards.com/chefs-market: 404; https://www.smorgasburgla.com/: DNS failure; https://sandiego.eater.com/rss/index.xml: fetch tool refused the host; https://www.sandiegouniontribune.com/food/rss2.0.xml: fetch tool refused the host; https://www.sandiegoreader.com/feed/: 404; https://www.littleitalyfoodhall.com/: redirects to unrelated site; https://www.metrotimes.com/rss: 403 bot check; https://detroit.eater.com/rss/index.xml: reachable but newest item is Feb 2026, so stale; not added; easternmarket.org, unionmarketdc.com, miamiworldcenter.com, vizcaya.org, downtowndc.org: answer 403 to plain curl but were read through the fetch tool; https://newyork.eater.com/rss/index.xml: blocked by fetch tool; https://boston.eater.com/rss/index.xml: blocked by fetch tool; https://www.secretboston.com/feed/: empty response; https://www.bostonrestauranttalk.com/feed/: DNS failure; https://www.timeout.com/boston/time-out-market-boston: 404; https://oaklandfirstfridays.org/: 403; https://www.oaklandfirstfridays.org/about: SSL handshake failure; https://www.wweek.com/feed/: 404; https://pdx.eater.com/rss/index.xml: fetch tool blocked the domain; https://portlandflea.com/: connection refused; https://www.sunsetmercantile.com/: DNS not found.
<!-- hosts-lane-2:start -->
### Hosts lane 2: the next 100 target cities (2026-11-29)

The 100 largest target cities that still had no host row after the first hosts lane, worked in four batches, largest first. 149 hosts in 86 cities joined `data/hosts.json` and 77 feeds in 65 cities joined `data/feeds.json`, under the same rules and the same code check as above (source page, events page and feed answered 200 with robots.txt allowing our agent; the handle appeared on a non-Instagram page unless marked search; an ICS returned a VCALENDAR with events; a feed parsed with an item under 60 days old). An events page that rendered no dates to the website reader was written with no schedule, and the row's notes say so. Cities with no host sourced are listed in `data/hosts.json` under `notFound` so the next lane does not redo them.

| City | Hosts added | Feeds added |
|---|---|---|
| Akron, OH | Downtown Akron Partnership (@downtownakronpartnership, website); Summit Artspace (@summitartspace, website) | Signal Akron |
| Alexandria, VA | Del Ray Business Association (@visitdelray, website); Torpedo Factory Art Center (@torpedofactory, ics); Port City Brewing Company (@portcitybrew) | ALXnow; Alexandria Times |
| Anaheim, CA | Anaheim Packing District (@packingdistrict, website) | OC Weekly |
| Augusta, GA | none | Augusta Magazine |
| Aurora, IL | Aurora Downtown (@aurora.downtown, ics) | none |
| Baton Rouge, LA | Perkins Rowe (@perkinsrowebr, website) | 225 Baton Rouge |
| Bellevue, WA | Bellevue Downtown Association (@bellevuedowntown, website); Bellevue Farmers Market (@bellevuefarmersmrkt) | Bellevue Reporter |
| Birmingham, AL | The Market at Pepper Place (@pepperplacefarmersmarket, website); Avondale Brewing Company (@avondalebrewing, website) | Bham Now |
| Boise, ID | none | Idaho Capital Sun |
| Bridgeport, CT | Downtown Bridgeport Special Services District (Colorful Bridgeport) (@colorfulbridgeport, ics) | Bridgeport Daily Voice |
| Buffalo, NY | Larkin Square (@larkinsquare, website) | Buffalo Rising |
| Cape Coral, FL | Cape Coral Farmers Market (@capecoralfarmersmarket); Slipaway Food Truck Park & Marina (@slipawaycapecoral) | Cape Coral Breeze |
| Cedar Rapids, IA | NewBo City Market (@newbocitymarket, website); Cedar Rapids Downtown Farmers Market (Economic Alliance) (@crmeconomicalliance, website) | none |
| Chandler, AZ | Downtown Chandler (@discoverchandler, website) | none |
| Charleston, SC | Charleston City Market (@chascitymarket, website); The Sunday Brunch Farmers Market (Charleston Pour House) (@sundaybrunchfarmersmarket) | Charleston City Paper |
| Chattanooga, TN | Chattanooga Market (@chattamarket, search) | Chattanooga Times Free Press |
| Chula Vista, CA | Downtown Chula Vista Association (@downtownchulavista, website); Chula Vista Farmers Market (@chulavistafarmersmarket) | none |
| Clarksville, TN | Old Glory Distilling Co. (@oldglorydistillingco, website) | Clarksville Online |
| Colorado Springs, CO | Downtown Colorado Springs (Downtown Partnership) (@downtown_cs, ics) | The Gazette (Colorado Springs) |
| Columbia, SC | Soda City Market (@sodacitysc); Bullseye Vintage (The Lawn at BullStreet) (@bullseyevintagesc) | SC Daily Gazette |
| Columbus, GA | Uptown Columbus (@uptowncolumbus); Banks Food Hall (@banksfoodhall, website) | Columbus and the Valley |
| Denver, CO | none | 303 Magazine |
| Des Moines, IA | Downtown Farmers' Market (Des Moines) (@dtfarmersmarket); Mainframe Studios (@mainframearts, website) | dsm Magazine; Cityview Des Moines |
| Eugene, OR | Eugene Saturday Market (@saturdaymarket, website); Lane County Farmers Market (@lanecountyfarmersmarket, website); Downtown Eugene Inc (@dwntwneug); Whiteaker Community Market (@whiteakercommunitymarket, website); 5th Street Public Market (@5thstreetpublicmarket) | Eugene Weekly; Lookout Eugene-Springfield |
| Fayetteville, NC | Cool Spring Downtown District (@coolspringdowntowndistrict, website) | CityView NC |
| Fort Collins, CO | Downtown Fort Collins (@downtownfoco, website); Ginger and Baker (@gingerandbaker) | North Forty News |
| Fort Lauderdale, FL | Discover Fort Lauderdale Beach (The LOOP) (@discoverftlbeach, ics) | Fort Lauderdale Magazine |
| Fort Wayne, IN | YLNI Farmers Market (@ylnifarmersmarket, website) | FortWayne.com |
| Frisco, TX | The Star in Frisco (@thestarinfrisco, website); Rollertown Beerworks (@rollertownbeer) | none |
| Gainesville, FL | First Magnitude Brewing Company (@fmbrewing, website); Depot Park (@depot.park); 4th Ave Food Park (@4thavefoodpark, website) | none |
| Garland, TX | Lakewood Brewing Co. (@lakewoodbrewing, ics) | none |
| Gilbert, AZ | Discover Gilbert (Heritage District Farmers Market) (@discovergilbert, website) | none |
| Glendale, AZ | Historic Downtown Glendale (@historicdowntownglendale, website) | none |
| Grand Rapids, MI | Fulton Street Farmers Market (@fultonstmarket, website); Downtown Market Grand Rapids (@dtmarketgr, website); Studio Park (@studioparkgr, website) | none |
| Hampton, VA | Downtown Hampton Development Partnership (@downtownhamptonva, website); Oozlefinch Beers & Blending (@oozlefinchbeers); The Phoebus Partnership (@phoebuspartnership) | none |
| Hollywood, FL | Yellow Green Farmers Market (@ygfarmersmarket) | none |
| Iowa City, IA | none | Little Village |
| Irvine, CA | Modern Makers Mart (Irvine) (@modern_makers_mart, website) | none |
| Irving, TX | Toyota Music Factory (@toyotamusicfactory) | none |
| Jersey City, NJ | Historic Downtown Special Improvement District (HDSID) (@hdsid_jc); Riverview Farmers Market (@riverviewfarmersmarket, website) | Hoboken Girl; Jersey Digs |
| Joliet, IL | City Center Partnership Joliet (@jolietccp, website) | none |
| Kansas City, KS | Boulevard Drive-In (@boulevarddrivein); KC Farm School at Gibbs Road (@kcfarmschool_atgibbsroad, website) | none |
| Kansas City, MO | none | The Pitch KC; KCUR Food |
| Knoxville, TN | Nourish Knoxville (Market Square Farmers Market) (@nourishknox, ics); Old City Association (Old City Market) (@oldcityknox, website); Downtown Knoxville Alliance (@downtownknox, website) | none |
| Lakewood, CO | Belmar (@belmarcolorado, website); 40 West Arts District (@40westarts) | none |
| Lubbock, TX | LHUCA (Louise Hopkins Underwood Center for the Arts) (@lhucalubbock, website) | EverythingLubbock (KLBK) |
| Macon, GA | NewTown Macon (@newtownmacon, website); stARTup Studios (The Macon Market) (@startupstudiosmcn) | 13WMAZ News |
| Madison, WI | Garver Feed Mill (@garverfeedmill, website); Madison Makers Market (@madisonmakersmarket) | Madison365 |
| McKinney, TX | Chestnut Square (@chestnutsquaremckinney, website); TUPPS Brewery (@tupps_brewery, website); Downtown McKinney (@downtownmckinney, website) | none |
| Melbourne, FL | none | Space Coast Daily; Space Coast Living |
| Meridian, ID | Meridian Downtown (@meridiandowntown) | none |
| Miramar, FL | Miramar Cultural Center (@miramarcultural, website) | none |
| Mobile, AL | Downtown Mobile Alliance (@downtown_mobile, website); Braided River Brewing Company (@braidedriverbrewing) | none |
| Montgomery, AL | Common Bond Brewers (@commonbondbrewers, website) | none |
| Murfreesboro, TN | Main Street Murfreesboro (@mainstreetmurfreesboro, website) | The Murfreesboro Pulse |
| Naperville, IL | Downtown Naperville Alliance (@downtown_naperville, website); Naperville Farmers Market at 5th Avenue Station (@napervillefarmersmarket) | Positively Naperville |
| Newark, NJ | Makerhoods Newark (@newarkmakerhoods, website); Newark City Parks Foundation (@newarkcityparks) | none |
| Newport News, VA | City Center at Oyster Point (@citycenteratoysterpoint, website); Port Warwick (@portwarwick) | none |
| North Las Vegas, NV | none | North Las Vegas News |
| Oakland, CA | Prescott Market (@prescottmarketwestoakland, website); Jack London Square (@jacklondonsq); West Oakland Farmers Market (@westoaklandfarmersmarket) | The Oaklandside |
| Olathe, KS | KC Wine Co (@kcwineco, website) | none |
| Orlando, FL | Thornton Park District (@thorntonpark, ics); East End Market (@eastendmkt); Orlando Farmers Market at Lake Eola (@orlandofarmersmarket) | Orlando Weekly |
| Overland Park, KS | Downtown Overland Park Partnership (@downtownop, website) | Johnson County Post |
| Paterson, NJ | none | Paterson Times |
| Pembroke Pines, FL | The Shops at Pembroke Gardens (@shoppembrokegardens, ics) | none |
| Peoria, AZ | Desert West Market (@desertwestmarket, website) | none |
| Phoenix, AZ | none | Phoenix New Times |
| Portsmouth, VA | none | WAVY News 10 |
| Providence, RI | Providence Flea (@providenceflea); Farm Fresh RI (@farmfreshri); WaterFire Arts Center (@waterfireprov, website) | Rhode Island Monthly |
| Reno, NV | Reno Public Market (@renopublicmarket, website) | This Is Reno |
| Richmond, VA | Strangeways Brewing (Scott's Addition) (@strangewaysrva, website); Venture Richmond (@venturerichmond, website) | Style Weekly; RVA Magazine |
| Rochester, NY | Rochester Public Market (@cityofrochesterpublicmarket, website) | CITY Magazine (Rochester) |
| Rockford, IL | Rockford City Market (@rockfordcitymarket, website) | Rock River Current |
| Salem, OR | Salem Community Markets (Salem Saturday Market) (@salemcommunitymarkets, search) | Salem Reporter |
| Salt Lake City, UT | Craft Lake City (@craftlakecity); Downtown Alliance (Downtown SLC) (@downtownslc, website); The Gateway (@atthegateway, ics) | Salt Lake Magazine; SLUG Magazine |
| San Antonio, TX | Pearl (@historicpearl, website); Hemisfair (@hemisfair, website, search) | Secret San Antonio; San Antonio Magazine |
| Santa Ana, CA | 4th Street Market (@4thstreetmarket); DTSA First Saturday ArtWalk (@dtsantaana) | Voice of OC |
| Savannah, GA | Service Brewing Co. (@servicebrewing, ics); Plant Riverside District (@plantriversidedistrict, website); Forsyth Farmers Market (@forsythfarmersmarket) | Connect Savannah |
| Scottsdale, AZ | Old Town Scottsdale Farmers Market (@oldtownscottsdalefarmersmarket, website) | none |
| Shreveport, LA | Downtown Shreveport Development Authority (@cooldowntown, website, search); Provenance (@yourprovenance, ics) | none |
| Sioux Falls, SD | Downtown Sioux Falls (@dtsiouxfalls, ics); Falls Park Farmers Market (@fallsparkfarmersmarket, website) | Sioux Falls Simplified; Pigeon605 |
| Spokane, WA | Kendall Yards Night Market (@kendall_yards_night_market, website); Spokane Farmers Market (@thespokanefarmersmarket, website); Riverfront Spokane (@riverfrontspokane, website) | Spokesman-Review Food; Visit Spokane Events |
| Springfield, MA | Springfield Downtown (Springfield Business Improvement District) (@springfielddowntown, ics) | MassLive |
| Springfield, MO | Farmers Market of the Ozarks (@fmozarks, website); Downtown Springfield Association (@downtownsgf, website) | Visit Springfield MO blog |
| St. Louis, MO | City Foundry STL (@cityfoundrystl, website); Tower Grove Farmers' Market (@tgfarmersmarket, website) | St. Louis Magazine |
| St. Petersburg, FL | St. Pete Saturday Morning Market (@saturdaymorningmarket.stpete, website) | St. Pete Catalyst |
| Stamford, CT | Mill River Park (@millriverpark, ics); Stamford Museum & Nature Center (@stamford_museum_naturecenter, website) | Stamford Daily Voice |
| Syracuse, NY | Salt City Market (@thesaltcitymarket, website); Downtown Committee of Syracuse (@downtownsyracuse, website); CNY Regional Market (@cnyregionalmarket) | Central Current |
| Tacoma, WA | Proctor Farmers Market (@proctorfarmersmarket, website); Tacoma Farmers Market (@tacomafarmersmarket) | none |
| Tallahassee, FL | none | Tallahassee Magazine; Tallahassee Reports |
| Tempe, AZ | Downtown Tempe Authority (@downtowntempe, website); Tempe Marketplace (@tempemarketplace, website); Culdesac Tempe (@liveculdesac) | none |
| Thornton, CO | People + Produce Farmers Market at Carpenter Park (@peopleandproduce) | none |
| Toledo, OH | Toledo Farmers' Market (@toledofarmersmarket) | Toledo City Paper |
| Vancouver, WA | Vancouver Farmers Market (@vancouverfarmersmarket, ics) | The Columbian |
| Warren, MI | none | C&G Newspapers |
| Winston-Salem, NC | The Cobblestone Farmers Market (@cobblestonefarmersmarket); Downtown Winston-Salem Partnership (@downtownwinstonsalem) | Triad City Beat |
| Worcester, MA | Crompton Collective (@shopcrompton) | This Week in Worcester |
| Yonkers, NY | Yonkers Downtown Waterfront BID (@yonkersdowntown, website) | Daily Voice Yonkers |

#### Not filled (hosts lane 2)
- Bakersfield, CA (hosts lane 2, 2026-11-29): Bako Market (bakomarket.com is parked; the handle shows only in a 23ABC story), Arts Council of Kern vendor fairs (no Instagram handle on kernarts.org or in search), Kern County Vintage Flea (no site); feed only (23ABC).
- North Las Vegas, NV (hosts lane 2, 2026-11-29): On the Ranch market at Craig Ranch (ontheranchmarket.com does not resolve, the city site answers 403), Aliante and Desert Dusk night markets (third-party listings only); feed only (North Las Vegas News).
- Laredo, TX (hosts lane 2, 2026-11-29): El Centro de Laredo Farmers Market and Laredo Main Street (no official site resolves), Laredo Center for the Arts (gallery receptions only, no vendor events), Outlet Shoppes at Laredo (site did not resolve); the Visit Laredo RSS feed's newest item is March 2026, stale; nothing written.
- Port St. Lucie, FL (hosts lane 2, 2026-11-29): Tradition Square neighborhood market (no official site; traditionfl.com does not resolve), PSL Green Market (stale venue page, the organizer has no site), Visit St. Lucie (county tourism board, not a venue); nothing written.
- Hialeah, FL (hosts lane 2, 2026-11-29): Hialeah Park (no markets or vendors on its site), Leah Arts District (leahartsdistrict.org does not resolve; old news and Eventbrite only), City of Hialeah market pages (no handle or market detail); The New Tropic feed is disallowed by robots.txt; nothing written.
- Tallahassee, FL (hosts lane 2, 2026-11-29): Railroad Square Art District (its site links only an unrelated account and lists no vendors), Southside Farmers Market (links only the city-wide account), Downtown Market at Ponce de Leon Park (placeholder site only), Tallahassee Farmers Market (no handle found); feeds only (Tallahassee Magazine, Tallahassee Reports).
- Augusta, GA (hosts lane 2, 2026-11-29): The Augusta Market at the River (theaugustamarket.com shows only a Facebook link; its events page says coming soon), Savannah River Brewing (no vendor markets on its events page); feed only (Augusta Magazine).
- Chesapeake, VA (hosts lane 2, 2026-11-29): Waterway Market at Great Bridge Village (no site of its own; the Virginia Tourism listing that gave its handle answers 410), Summit Pointe Second Saturdays (summitpointeva.com does not resolve, no handle in search), Chesapeake City Park farmers market (no official page reachable); Coastal Virginia Magazine feed stale (Sept 2025); nothing written.
- Surprise, AZ (hosts lane 2, 2026-11-29): Sunday Market on Elm Street (Eventeny listing only, no site or handle of its own), Surprise Farmers Market (site says closed until next season, no address or handle), O.H.S.O. Prasada, State 48, Saddle Mountain and Uptown Alley (no vendor schedule on their sites); yourvalley.net answers 403 and the West Valley View feed 404; nothing written.
- Paterson, NJ (hosts lane 2, 2026-11-29): Paterson Great Falls (NPS events page 404), Paterson Farmers Market (no site of its own), Art Factory (no official site or market program), Hinchliffe Stadium and Paterson Museum (one-off events only); feed only (Paterson Times).
- Palm Bay, FL (hosts lane 2, 2026-11-29): Palm Bay Farmers Market at Lynbrook Park and Gather & Grow Market (organizers publish only on Eventeny, no site of their own), Evans Center market (listings only), Intersection Brewing (site does not resolve); palmbayfl.gov answers 403; feeds only (Space Coast Daily and Space Coast Living, Melbourne).
- Elizabeth, NJ (hosts lane 2, 2026-11-29): Elizabeth Avenue market, Arts Eats & Beats and the Union County farmers market (third-party listings only), Go Elizabeth NJ (tourism bureau, not a host; its events page shows no dated entries), The Mills at Jersey Gardens (no vendor events); TAPinto Elizabeth answers 403; feed only (Jersey Digs, Jersey City).
- West Valley City, UT (hosts lane 2, 2026-11-29): West Valley Farmers Market at Centennial Park and the West Valley Holiday Marketplace (outside organizer, listings only), Valley Fair Mall (no handle, events page 404), Utah Cultural Celebration Center (handle and address on its site but no market or vendor events); West Valley Journal feed empty; nothing written.
- Warren, MI (hosts lane 2, 2026-11-29): Warren Farmers Market at City Hall and the Community Center craft show (city pages with no Instagram handle), Kuhnhenn Brewing (handle and address but no pop-up vendors on its events page), Dragonmead (403); feed only (C&G Newspapers).
- Springfield, MA (hosts lane 2, 2026-11-29): one host written (Springfield Downtown BID, ICS); Springfield Museums (ICS but programs only), White Lion Brewing (no vendor events), MassMutual Center market (no handle), MGM, Tower Square, Make-It Springfield and Stearns Square (unreachable or 403).

#### Skipped, and why (hosts lane 2)
- Elmwood Village Farmers Market (Buffalo, NY): elmwoodmarket.org answered 500 to our check, so the handle could not be read off a page
- Grand Lake Farmers Market (Oakland, CA): run by a Marin nonprofit (Agricultural Institute of Marin); not checked for pop-ups
- Colorado Farm & Art Market (Colorado Springs, CO): no official site found, directory listings only
- Orange County Great Park Farmers Market (Irvine, CA): the city page shows only the City of Irvine account, not a market handle
- Newark Downtown District (Newark, NJ): official site could not be fetched
- Downtown Santa Ana (Santa Ana, CA): downtownsantaana.com redirects to an unrelated domain; the city's downtown page answers 403
- Audubon Park Community Market (Orlando, FL): no official site found
- Jersey City Night Market (Magnolia Landing) (Jersey City, NJ): 2024 listings only; organizer site not verified
- Dane County Farmers' Market (Madison, WI): handle danecofm is on dcfm.org but no dated events page; its winter market is covered through the Garver Feed Mill row
- Madison Public Market (Madison, WI): no Instagram handle on its site or in search
- Soulard Market (St. Louis, MO): soulardmarket.com refused the connection twice
- Cherokee Street (St. Louis, MO): handle on its site but its events page lists no markets or pop-ups
- Downtown STL (St. Louis, MO): downtownstl.org did not resolve
- Blue Star Arts Complex (San Antonio, TX): First Friday art walk on its calendar but no vendor or pop-up mention and no street address
- Reno Night Market (Reno, NV): no host website found, third-party listings only
- Lubbock Downtown Farmers Market (Lubbock, TX): site shows only a Facebook link; no handle found in search
- Fort Wayne Farmers Market (Barr Street) (Fort Wayne, IN): no official site found; the YLNI market row covers the downtown Saturday market
- Arrowhead Farmers Market (Glendale, AZ): no official site found
- Westgate Twilight Market (Toledo, OH): could not identify an official site
- Downtown Chandler and Discover Gilbert handles (Chandler, AZ / Gilbert, AZ): they belong to the district and tourism offices that run and post the markets, not to a market account; written with that said in notes
- Red Stick Farmers Market (BREADA) (Baton Rouge, LA): breada.org robots.txt disallows our agent, so neither the handle page nor the events page may be read
- Rohrbach's Brewing (Railroad Street) (Rochester, NY): one vendor fest a year on its events page; too thin for a host row
- South Wedge Farmers Market, Village Gate, Downtown Rochester (Rochester, NY): no handle found in search, or an events page without markets
- The Urban Market (520 State St) (Garland, TX): on visitgarlandtx.com and Facebook only; no Instagram handle or site of its own
- Scottsdale Quarter, Kierland Commons, Old Town Scottsdale district site (Scottsdale, AZ): no markets or vendor events on their pages, or no readable handle
- Levy Event Plaza farmers market, Water Street, Las Colinas Association (Irving, TX): sites unreachable or no market handle; Toyota Music Factory carries the Irving night markets
- Frisco Square, Frisco Fresh Market (Frisco, TX): no markets or vendor schedule on the site; Frisco Fresh Market has no site or handle of its own
- Hardywood Park, South of the James Market, 17th Street Market (Richmond, VA): no markets on the events page; no official site; no handle read
- Bailey Park (NCMA) (Winston-Salem, NC): site behind a bot check, so its market calendar could not be read
- Worcester Public Market, Wormtown Brewery, Canal District Farmers Market (Worcester, MA): site under construction; 403; no handle verified (the market runs at Crompton Collective, which is written)
- East Village Des Moines, Exile, Confluence, Horizon Line Coffee (Des Moines, IA): handles on their sites but no pop-up or market program on the pages read
- Point Ruston (Tacoma, WA): events page lists no markets or pop-ups (it offers an ICS at pointruston.com/events/list/?ical=1 should that change)
- Wonder Building, Downtown Spokane Partnership (Spokane, WA): thewonderbuilding.com redirects to a Tacoma real-estate listing; spokanedowntown.org does not resolve
- White Star Market, Mid City Makers Market (Baton Rouge, LA): whitestarmarket.com is a hijacked spam domain; no official site for the makers market
- Market in the Park, Serda Brewing, Market at The Pillars (Mobile, AL): city page stale with a shared city handle; serdabrewing.com redirects elsewhere; county page without a host handle
- Prairiefire (Overland Park, KS): handle and address verified but no markets or pop-ups in its events
- Jones421 Marketplace, 605 Made (Sioux Falls, SD): no handle on the site; organizer page with no dates or address
- Dirtbag Ales (Fayetteville, NC): in Hope Mills, a different municipality
- Down to Earth Yonkers Farmers Market (Yonkers, NY): the Yonkers entry could not be read on downtoearthmarkets.com
- Visit McKinney (McKinney, TX): tourism bureau, not a host
- Uptown Columbus events calendar (Columbus, GA): the /events-calendar page answers 404 and /events rendered no dates, so the row carries no schedule
- Bridge Street Market (Grand Rapids, MI): a grocery store whose only events link goes to Facebook; no pop-up program read on its site
- Grand Rapids Downtown Alliance (Grand Rapids, MI): no Instagram link on the pages read
- Peoria Sports Complex and P83 (Peoria, AZ): site answers 403; the Desert West Market row covers the night markets held there
- Night Market Vancouver, Downtown Vancouver Association, The Waterfront (Vancouver, WA): site unreachable or no handle, events or markets on the pages read
- Pretentious Beer, Printshop, Schulz Brau, Crafty Bastard (Knoxville, TN): no Instagram link on the pages read or sites unreachable
- Woodlawn Street Market (Birmingham, AL): REV Birmingham's page says the market has ended
- Montgomery Curb Market, EAT South (Montgomery, AL): handle only in a 2021 magazine piece and site unreachable; EAT South shows no pop-ups or schedule
- River City Company, Main Street Farmers Market (Chattanooga, TN): no market or pop-up information on the site; no official site found
- Tarpon River Brewing, Invasive Species, MASS District, Flagler Village (Fort Lauderdale, FL): no handle on the pages read
- 6th Street Market (Tempe, AZ): archived pages only; appears discontinued
- Countryside Farmers Market at Highland Square, Northside Marketplace (Akron, OH): operator is based outside Akron and no Akron market page was readable; Northside shows no handle
- Clarksville Downtown Market, Sunday on Strawberry (Clarksville, TN): city market page 404 with no handle; only third-party listings
- Historic Hilton Village (Newport News, VA): placeholder site with no handle or events
- Aurora Farmers Market (City of Aurora) (Aurora, IL): aurora.il.us answers 403; no handle verified
- Salem Downtown Association, Willamette Heritage Center, The Yard (Salem, OR): no pages found in search; salemsaturdaymarket.com is suspended (the market now lives at salemcommunitymarkets.com, which is written)
- City flea markets at Southwest Focal Point (Pembroke Pines, FL): city PDF flyers only, no events page or handle
- Shreveport Farmers' Market (Red River Revel), Great Raft Brewing (Shreveport, LA): no Instagram handle visible on redriverrevel.com and the season is over; greatraftbeer.com did not resolve
- Mother's Brewing, Hold Fast Brewing, C-Street City Market (Springfield, MO): no dated vendor events on Mother's page; Hold Fast's site is a launch page; C-Street has no official site found
- Jessup Farm Artisan Village, Odell, New Belgium, Salt Road, Maxline, The Exchange (Fort Collins, CO): no vendor market listing on their own sites (aroundfoco.com lists maker markets at several taprooms, but the venues' pages do not confirm them); The Exchange's site does not resolve
- Mayday Brewery, Hop Springs, Liberty's Station, Rutherford County Farmers Market (Murfreesboro, TN): certificate error, parked domain, ticket pages only, or site does not resolve
- Downtown Hollywood ArtWalk (Hollywood CRA) (Hollywood, FL): artwalk.market redirects to Facebook; hollywoodcra.org shows no handle; downtownhollywood.com does not resolve
- Old Town Farmers' Market (Alexandria, VA): the city's market page answers 404; the Del Ray row covers the neighborhood markets
- Rohrbach's Brewing (Rochester, NY): one vendor fest a year; too thin
- Legends Outlets, KCK Farmers Market, Downtown Shareholders, Strawberry Hill Museum, Rosedale, Splitlog Coffee (Kansas City, KS): Tanger's shared handle only; no site of its own; holiday parade only; Facebook only; no Instagram; no events or handle
- Tall Trellis Brew Co, Mahaffie, Olathe Chamber, city farmers market (Olathe, KS): sites answer 403 or 500; the city market is invitation-only with no handle checked
- Charleston Farmers Market (Marion Square) (Charleston, SC): the city page shows only a Facebook link and search sources disagree on the handle
- Second Sunday on King, Workshop Charleston, Edmund's Oast, Holy City Brewing, Commonhouse Aleworks (Charleston, SC): connection refused; domain now serves spam; private events only; the two breweries are in North Charleston
- Mulberry Market, Macon Arts Alliance, Ocmulgee Brewpub, Fall Line, Society Garden (Macon, GA): site unreachable after a 2023 dispute; no markets or vendors; sites unreachable or empty
- Lakewood Cultural Center Holiday Pop Up Market (Lakewood, CO): the city links only its general @lakewoodcogov account, shared across all city content, so no host handle
- Colorado Mills, WestFax Brewing, Lakewood Farmers Market, Great Frontier, Heritage Center (Lakewood, CO): no pop-up listings, or sites unreachable
- The Spring District, Crossroads Bellevue (Bellevue, WA): no market or events page; farmers market page renders by script with no handle visible
- Naper Settlement, Naperville Artisan Market, Solemn Oath, Park District, Water Street (Naperville, IL): 403 and no handle in search; no Instagram link; no pop-up listings or bot check
- Joliet Area Historical Museum, Joliet Park District, Chicago Street Farmers Market, Rialto, MyGrain, Louis Joliet Mall (Joliet, IL): handles but no vendor events; no site of its own; unreachable
- Brewport, Captain's Cove Seaport, Black Rock Farmers Market, Read's Artspace, Bijou Square, Steelpointe (Bridgeport, CT): no pop-ups or events page; nothing dated; no site, handle or vendor events
- Starland Yard, Two Tides Brewing (Savannah, GA): no Instagram handle on its site or in search and no dated events; page returned no usable content
- Haile Village Center, Swamp Head, Celebration Pointe, Cypress & Grove, city Downtown Market Series (Gainesville, FL): redirects to an unreadable platform; 521; certificate error; no market dates on its own pages; city account only and the series ended
- Prairie Street Brewing, River District Association, Rockford Art Deli (Rockford, IL): domains do not resolve; events and vendor pages show no pop-ups hosted
- City of Thornton events, Chicken N Pickle markets, Denver Premium Outlets (Thornton, CO): government account only; outside organizers; site redirected
- Armory Square (Syracuse, NY): armorysquare.com redirects to an unrelated page
- The Vista, BullStreet District, Columbia Craft Brewing, Five Points Association (Columbia, SC): handles on their sites but no dated markets on the pages read
- Miramar Regional Park, Town Center, Small Business Marketplace (Miramar, FL): third-party listings only
- Stamford Downtown SSD, Half Full Brewery, Lock City Brewing, Harbor Point (Stamford, CT): handle and ICS but no vendor markets in its events; no markets; site not found; redirects to an apartment site that answers 403
- Peninsula Town Center, Bull Island Brewing, Buckroe Beach market (Hampton, VA): handle and address but no vendor or market events; no events page; city-run with no handle verified
- The Village at Meridian, Meridian Main Street Market page (Meridian, ID): events list no vendor markets; the market has no page of its own (MarketSpread only)
- Lion Bridge Brewing (Cedar Rapids, IA): address and events page but no Instagram handle on the site
- Visit Laredo RSS (visitlaredo.com/rss): newest item 2026-03-02, stale
- The Buffalo News search feed (buffalonews.com/search/?f=rss): a search feed of general news, not food coverage; left out
- Eater Phoenix: already found stale by the first lane; not re-added
- Secret San Diego (for Chula Vista): already on the list
- Yonkers Tribune (yonkerstribune.com/feed/): newest item 2014, stale
- Richmond Times-Dispatch and Winston-Salem Journal search feeds: search feeds of general news, left out
- Phoenix Magazine general feed: its food-and-drink category feed is already on the list
- Eater Miami, Miami New Times, D Magazine, Dallas Observer: already on the list
- The New Tropic (Miami): robots.txt disallows our agent
- Coastal Virginia Magazine: last updated Sept 2025, stale
- Worcester Magazine, Scottsdale Progress, Lagniappe Mobile, Tacoma Weekly, Community Impact Frisco and McKinney: 402, 403, 404 or no XML
- Knoxville Mercury: newest item 2018, the paper closed
- Broward Palm Beach New Times (browardpalmbeach.com/rss): newest item 2026-08-13, stale
- Rutherford Source: 403
- KTBS 3 search feed: a search feed of general news, left out
- Springfield Daily Citizen 401, 417 Magazine 404, SB Magazine is a Santa Barbara title, 318 Forum 404
- Mainstreet Daily News (Gainesville): 403
- Northwest Quarterly (Rockford): robots.txt disallows our agent
- Kansas Reflector: statewide political news, not food or events
- Coastal Virginia Magazine redirect from Hampton Roads Magazine: stale
- Cola Daily 404 or 429; Joliet Patch 404; The Times Weekly 403; Lakewood Sentinel and Colorado Community Media 404; Macon Magazine one item; Totally Boise, Hey Stamford, Meridian Press 404; West Valley Journal and Corridor Business Journal empty; TAPinto Elizabeth 403
<!-- hosts-lane-2:end -->
<!-- hosts-lane-3:start -->
### Hosts lane 3: target cities 101 to 200 (2026-11-30)

The next 100 largest target cities that still had no host row after hosts lane 2, worked in four batches, largest first. 99 hosts in 72 cities joined `data/hosts.json` and 41 feeds in 40 cities joined `data/feeds.json`, under the same rules and the same code check as the lanes above (source page, events page and feed answered 200 with robots.txt allowing our agent; the handle appeared on a non-Instagram page unless marked search; an ICS returned a VCALENDAR with events; a feed parsed with an item under 60 days old). An events page that rendered no dates to the website reader was written with no schedule, and the row's notes say so. Cities with no host sourced are listed in `data/hosts.json` under `notFound` so the next lane does not redo them.

| City | Hosts added | Feeds added |
|---|---|---|
| Albany, NY | Downtown Albany BID (@downtownalbany) | none |
| Allentown, PA | Allentown Fairgrounds Farmers Market (@allentownfarmersmarket) | none |
| Ann Arbor, MI | Ann Arbor Farmers Market (@a2market, ics) | Ann Arbor Observer |
| Arvada, CO | Arvada Farmers Market (@afarmersmarket) | none |
| Asheville, NC | River Arts District Asheville (@riverartsdistrictasheville, website); Grove Arcade (@grovearcade); ASAP Asheville City Market (@asapconnections) | Mountain Xpress Food |
| Athens, GA | Athens Farmers Market (@athensfarmersmarket) | none |
| Beaverton, OR | Beaverton Farmers Market (@beavertonmarket, website); Beaverton Downtown Association (@beavertondowntownassociation, ics) | Beaverton Valley Times |
| Bellingham, WA | Bellingham Farmers Market (@bhamfarmersmkt); Bellingham Makers Market (@bellinghammakersmarket, website) | Cascadia Daily News |
| Bend, OR | Bend Farmers Market (@bendfarmersmarket); NorthWest Crossing Saturday Farmers Market (@nwxfarmersmarket) | The Source Weekly (Bend) |
| Boulder, CO | Boulder County Farmers Markets (@bcfm, website); Downtown Boulder Partnership (@downtownboulder, website) | Boulder Weekly Food |
| Brockton, MA | Brockton Farmers Market (@brocktonfarmersmkt) | none |
| Cambridge, MA | Charles River Farmers Market (@charlesriverfm); Central Square Farmers Market (@centralsqfarmersmarket) | Cambridge Day |
| Carmel, IN | Carmel Farmers Market (@carmelfarmmrkt); Carmel Christkindlmarkt (@carmelchristkindlmarkt, website) | Current in Carmel |
| Champaign, IL | The Land Connection Champaign Farmers Market (@cufarmersmarkets, website); Champaign Center Partnership (@champaigncenter) | Smile Politely; ChambanaMoms |
| Columbia, MO | Columbia Farmers Market (@columbiafarmersmarket, ics); North Village Arts District (@northvillageartsdistrictcomo) | none |
| Concord, NC | Gibson Mill (@gibsonmillconcord); Concord Downtown (Concord Downtown Development Corporation) (@downtownconcordnc) | none |
| Davenport, IA | Freight House Farmers Market (@freighthousefarmersmarket); Village of East Davenport (@villageofeastdavenport, website) | The Reader (Quad Cities) |
| Dayton, OH | Dayton Arcade (@arcadedayton, ics) | none |
| Dearborn, MI | Dearborn Summer Market (@dearbornsummermarket) | none |
| Edmond, OK | Edmond Farmers Market (@edmond_farmers_market) | Edmond Outlook |
| Elgin, IL | Side Street Studio Arts (@sidestreetsa, website) | none |
| Erie, PA | Erie Downtown Partnership (@eriedowntown) | none |
| Evansville, IN | Downtown Evansville Improvement District (Night Market and Market on Main) (@downtownevansvilleindiana, website) | Evansville Living |
| Everett, WA | Schack Art Center (@schackartcenter, website) | HeraldNet (Everett) |
| Fall River, MA | Viva Fall River (@vivafallriver, website) | Fall River Reporter |
| Fayetteville, AR | Fayetteville Farmers Market (@fayettevillefarmersmarket, website) | Fayetteville Flyer |
| Federal Way, WA | none | Federal Way Mirror |
| Fishers, IN | Fishers Arts Council (@fishersartscouncil, website) | none |
| Fort Smith, AR | Chaffee Crossing Food and Artisan Market (@chaffeecrossing) | Talk Business & Politics |
| Goodyear, AZ | Goodyear Ballpark (@goodyearballpark, website) | none |
| Greeley, CO | Greeley Farmers Market (@greeleyfarmersmarket, website); Greeley Downtown Development Authority (@downtowngreeley, website) | none |
| Green Bay, WI | Farmers Market on Broadway (On Broadway Inc) (@beonbroadway); Downtown Green Bay (Saturday Farmers Market) (@downtowngreenbay) | none |
| Greenville, NC | Downtown Greenville Partnership (@downtowngville) | none |
| Gresham, OR | The Original Gresham Farmers' Market (@greshamfarmersmarket) | none |
| Hartford, CT | Parkville Market (@parkvillemarket, ics); Connecticut's Old State House Farmers Market (@ctoldstatehouse) | CTbites |
| High Point, NC | High Point Farmers Market (@highpointfarmersmarket) | none |
| Hillsboro, OR | Hillsboro Markets (@hillsboromarkets) | none |
| Hoover, AL | The Market at Brock's Gap (@themarketatbrocksgap) | none |
| Kenosha, WI | Kenosha HarborMarket (@kenoshaharbormarket, website) | Kenosha.com |
| Kent, WA | none | Kent Reporter |
| Kirkland, WA | Kirkland Downtown Association (Kirkland Wednesday Market) (@kirklanddowntownassociation, website) | Kirkland Reporter |
| Lafayette, LA | Historic Lafayette Farmers Market (@historiclafayettefarmersmarket, website); Moncus Park (Lafayette Farmers & Artisans Market) (@moncuspark, website) | The Current (Lafayette) |
| Lansing, MI | Allen Farmers Market (@allenfarmersmarket) | Lansing City Pulse |
| Lawrence, KS | Lawrence Farmers Market (@lawrencefarmersmarket, website); Downtown Lawrence Inc (@downtownlawrenceks, ics) | The Lawrence Times |
| Lee's Summit, MO | Downtown Lee's Summit Farmers Market (@downtownls, ics) | none |
| Lehi, UT | none | Lehi Free Press |
| Longmont, CO | Longmont Downtown Development Authority (@owndowntownlongmont, website); Left Hand Brewing Company (@lefthandbrewing); Wibby Brewing (@wibbybrewing, website) | none |
| Lowell, MA | Western Avenue Studios (@westernavearts, ics); Lowell Farmers' Market (@lowellfarmersmarketcti, website) | none |
| Lynn, MA | none | The Item of Lynn |
| Mount Pleasant, SC | none | Mount Pleasant Magazine |
| Nampa, ID | Nampa Farmers Market (@nampafm) | none |
| Nashua, NH | Downtown Nashua Association (Great American Downtown) (@downtownnashua, website) | none |
| New Bedford, MA | AHA! Night New Bedford (@ahanewbedford, website) | New Bedford Guide |
| New Haven, CT | New Haven Night Market (Town Green District / Downtown NHV) (@downtownnhv, website) | New Haven Independent |
| North Charleston, SC | Commonhouse Aleworks (@commonhousealeworks); Holy City Holiday Market (@holycityholidaymarket, website) | none |
| Norwalk, CT | none | Norwalk Daily Voice |
| Orem, UT | Orem Farmers Market & Food Fest (@oremfarmersmarket, website); Sunset Farmers Markets (@sunsetfarmersmarkets, website) | none |
| Portsmouth, VA | Portsmouth Olde Towne Farmers Market (@portsmouthvafarmersmarket) | none |
| Provo, UT | Provo Farmers Market (@provofarmersmarket) | none |
| Quincy, MA | Kilroy Square Farmers & Artisan Market (@kilroysquaremarkets) | none |
| Reading, PA | GoggleWorks Center for the Arts (Reading Roots Market) (@goggleworks) | Berks Weekly |
| Renton, WA | Renton Farmers Market (@rentonfarmersmarket); Renton Downtown Partnership (@renton_downtown_partnership, website) | Renton Reporter |
| Roanoke, VA | Grandin Village Farmers Market (@leap4localfood, website) | The Roanoker |
| Rochester, MN | Rochester Downtown Alliance (Thursdays Downtown, Zumbro Sunday Market) (@downtownrochestermn, website) | KTTC |
| Roswell, GA | Roswell Farmers & Artisans Market (@roswellfarmersmarket) | none |
| Sandy Springs, GA | Sandy Springs Farmers Market at City Springs (@sandy.springs.farmers.market) | none |
| Santa Fe, NM | Santa Fe Railyard (@santaferailyard, ics); Santa Fe Farmers' Market Institute (@farmers_market_institute) | none |
| South Bend, IN | Downtown South Bend Inc (@dtsouthbend); Purple Porch Co-op (@purpleporchcoop) | none |
| Spokane Valley, WA | The Scale House Market (@the_scale_house_market, website) | The Spokesman-Review latest stories |
| Springfield, IL | Old Capitol Farmers Market (Downtown Springfield Inc) (@downtownspi_inc) | Illinois Times |
| Suffolk, VA | Suffolk Farmers' Market (@suffolkvafarmersmarket); Farmers Market at Bridgeport (@bridgeportsuffolk, website) | none |
| Topeka, KS | Topeka Vendor's Market (@topekavendorsmarket, website) | none |
| Trenton, NJ | The Trenton Farmers Market (@thetrentonfarmersmarket); Trenton Downtown Association (@downtowntrenton) | Community News (central NJ) |
| Tuscaloosa, AL | Tuscaloosa Farmers Market at the Tuscaloosa River Market (@tuscaloosarivermarket) | Tuscaloosa Thread |
| West Jordan, UT | West Jordan Community Market (Good4Life Markets) (@westjordan.farmersmarket, website) | none |
| Westminster, CO | Downtown Westminster (@downtownwestminster) | none |
| Wilmington, NC | Flytrap Brewing (@flytrapbrewing) | Port City Daily: Brews & Bites |
| Yakima, WA | Downtown Yakima Farmers Market (@downtownyakimafarmersmarket) | none |
| Yuma, AZ | none | KYMA News 11 |

#### Not filled (hosts lane 3)
- Kent, WA (hosts lane 3, 2026-11-30): Kent Farmers Market run by Living Well Kent (kentfarmersmarket.com is real, Sat Jun 13-Oct 17 2026, 24604 104th Ave SE, but neither it nor livingwellkent.org links an Instagram and web search found no handle), Kent Station (no vendor calendar found); feed only (Kent Reporter). Second pass: Kent Downtown Partnership (downtownkentwa.com, instagram kentdowntownpartnership; ICS works but calendar lists only Yeti Scavenger Hunt, Winterfest, cleanup and festivals, no recurring market since the 2021 Inside Out market), Kent Holiday Craft Market and Kent Commons Holiday Bazaar (city/senior center one-offs, no host site), Airways Brewing and other Kent breweries (no vendor-market pages found); no feed found.
- Sterling Heights, MI (hosts lane 3, 2026-11-30): Dodge Park Farmers Market and Patios n Pints (run by the city on sterlingheights.gov, a city government page with no own site or handle), Crafts on the Clinton (one-off Clinton River Watershed Council event); no feed found, metro feed covers it (Detroit). Second pass: Treasure Hunters Market, Sterlingfest, Crafts on the Clinton and Dodge Park events (all sterlingheights.gov city pages, no own handle), Saint Nick's Warehouse Arts & Craft Show (school fundraiser, no host site), Equinox day-to-night market (St. Clair Shores, not in city), no breweries or makers markets with own site found; metro covered, no suburb-local feed found.
- Norman, OK (hosts lane 3, 2026-11-30): Norman Farm Market (at The Well, 210 S James Garner Ave, run by the Cleveland County Health Department; no own website found and no Instagram handle confirmable), Norman Twilight Market (only a MapQuest listing, nothing from an official source); no feed found (normantranscript.com feed returned 429). Second pass: Norman Arts Council 2nd Friday Art Walk (normanarts.org has vendor application and 122 E Main St address but no Instagram link readable via fetch and search returned no handle), Brewed Relics / Punk Rock Santa flea market (KGOU listing only), Vintage Market Days and Craftapalooza (fairgrounds touring events, no own site read), Lazy Circles, 405 Brewing and Campus Corner association (no vendor events found); no feed found.
- Broken Arrow, OK (hosts lane 3, 2026-11-30): Rose District Farmers Market (run by the city at 418 S. Main; its page returned 403 and no market-owned site or Instagram handle found, city is a government account), Rose District (no site found); no feed found. Second pass: Rose District business association (no own site or handle found, only city calendar and city bulletins), Rose District Holiday Market (city page), Broken Arrow Brewing Co at 333 W Dallas St (no vendor events found), no makers or night market with its own site found; no feed found.
- Independence, MO (hosts lane 3, 2026-11-30): Independence Uptown Market / Independence Farmers Market (city Parks page lists 211 W. Truman Rd, Saturdays May-Oct, but no Instagram handle on the page and none found by search), Independence Square (no market host site found); metro feed covers it (Kansas City), Patch Independence RSS URL 404. Second pass: Englewood Arts District Third Friday Art Walk (englewoodarts.art shows no Instagram link, events on Zeffy, vendor details only on listing sites), Independence Square Association, 3 Trails Brewing, Vaile Mansion (no vendor market pages found); metro covered (Kansas City), no suburb-local feed found.
- Billings, MT (hosts lane 3, 2026-11-30): Downtown Billings Partnership / ArtWalk (downtownbillings.com returned 403 to fetches, handle unreadable), Yellowstone Valley Farmers' Market (no reachable own site); feed already exists, no better feed found. Second pass: downtownbillings.com ArtWalk and HarvestFest (site returns 403 to fetch, no handle readable), Magic City Market / Magic City Makers Market (billings365 and craftmap listings only), Wild Wares Collaborative (no site found), Yellowstone Art Museum WinterFair (museum, annual one-off), Thirsty Street Brewing (no vendor events page found); no feed found.
- Las Cruces, NM (hosts lane 3, 2026-11-30): Farmers & Crafts Market of Las Cruces (farmersandcraftsmarketoflascruces.com has Saturday and Wednesday schedule but links no Instagram, only Facebook and Twitter; search found no handle; the Instagram on visitlascruces is the tourism bureau), no dated events page; no feed found. Second pass: Downtown Las Cruces Partnership (domain tried, did not resolve; no site found), First Friday downtown art market (Visit Las Cruces bureau listing, operator not identified), ACC Bazaar (Eventeny only), Spotted Dog, Picacho Peak and Bosque breweries (no vendor events found); no feed found.
- Manchester, NH (hosts lane 3, 2026-11-30): Manchester Craft Market (no Instagram on site, no pop-up calendar, only classes), Intown Manchester (intownmanchester.com is a parked domain), Manchester Farmers and Makers Market (no own site found); no new feed found. Stark Brewing Company (site starkbrewingcompany.com shows handle starkbrewingcompany but no vendor or makers events on the page, Sunday Swap only on thecraftmap listing), The Factory on Willow (factoryonwillow.com has handle factoryonwillow but no vendor market schedule, it is a comic and game venue), To Share Brewing and Backyard Brewery (no vendor events found); no feed checked.
- Waterbury, CT (hosts lane 3, 2026-11-30): Brass City Harvest Farmers Market on the Green (only third-party listings, no own site found), Main Street Waterbury (no site found); no feed found (Waterbury Roundabout and Patch feed URLs 404). Brass City Harvest (brasscityharvestwtby.org is a parked domain, brasscityharvest.org does not resolve), Palace Theater Sip n' Shop (one-off 2022 event, no recurring vendor calendar), Waterbury Artisans Marketplace (city Public Art Committee annual event at City Hall, site fetch failed and no own handle), Brass Works Brewing (no vendor events found); no feed checked.
- Peoria, IL (hosts lane 3, 2026-11-30): Peoria RiverFront Market (run by the Peoria RiverFront Association; peoriariverfront.com redirects to visitdowntownpeoria.com, which answers 403 to our fetcher, so the handle could not be read off a page), Peoria Riverfront Museum and the Warehouse District (no market or vendor pages found); no feed found (Peoria Magazine feed empty since Aug 2025). Peoria Art Guild Fine Art Fair (annual, no own site read), Warehouse District breweries Bearded Owl and Black Band (no vendor events found), Rhodell and Obed & Isaac's (nothing found), Central Illinois flea markets (listing sites only); no feed checked.
- Centennial, CO (hosts lane 3, 2026-11-30): Streets at SouthGlenn (search found no market or vendor events), Centennial Center Park markets (no official page found); metro covered (Denver feeds), Patch feed URL 404. Resolute Brewing (its Makers Market is at the Arvada Candelas taproom, not Centennial), Two22 Brew (no vendor events found), Centennial Under the Stars and Arapahoe Crossing (no vendor market pages found), Colorado Markets at Centennial Promenade (organizer listing only, no host site read); no feed found.
- Pueblo, CO (hosts lane 3, 2026-11-30): Pueblo Farmers Market at Mineral Palace Park (no own website found, only MarketSpread and listing sites), Riverwalk farmers market (listing sites only); no feed found (Pueblo Chieftain fetch blocked). Historic Arkansas Riverwalk of Pueblo puebloriverwalk.org (instagram puebloriverwalk but calendar empty, no vendor markets), Pueblo Downtown Association (site not reachable, no market found), Pueblo PopUp and Holiday Handmade Market at El Pueblo History Museum (no own site found), Steel City Market and Neon Alley (nothing found), Walter's/Brues (no vendor events found); no feed found.
- Buckeye, AZ (hosts lane 3, 2026-11-30): Verrado Community Farmers Market (official page returned 403, conflicting listings, no site-confirmed handle), Buckeye farmers market (no own site found); metro covered (Phoenix), Patch feed URL 404. Verrado (verrado.com shows no events or Instagram; verradoway.net handmade market page returned 403 and runs by residents), Buckeye Sundance Park events (city government events, Kids Markets via third party), Buckeye Main Street Coalition (nothing found); no feed found.
- Rio Rancho, NM (hosts lane 3, 2026-11-30): Rio Rancho Growers Market (no own site, listing sites only), Rio Rancho Farmers Market (Facebook only); metro covered (Albuquerque), no Rio Rancho feed found. Turtle Mountain Brewing North (handle and address on its site but no vendor events on its own events page), Haymaker and the Rio Rancho Events Center (no vendor market pages found); no feed found.
- Sparks, NV (hosts lane 3, 2026-11-30): 39 North Downtown / 39 North Marketplace (site 39northdowntown.com has no Instagram handle and no market page, search gave no handle), Great Basin Brewing Sparks (no vendor events found); feed only (This Is Reno). Victorian Square and Nugget events (organized by Williams LTD, listings only), Sparks Marina and Legends makers markets (nothing found), Kidsmarkets at 39 North Pole Village (third party organizer), 39 North Marketplace (seasonal, no handle per first pass); no feed found.
- South Fulton, GA (hosts lane 3, 2026-11-30): District 4 Community Market at The Village Shops at Cedar Grove (city-run seasonal Thursday market, no site or Instagram handle found), Green 4 Life Farmers Market (undated listing, no own site found); no feed found. Wolf Creek Amphitheater (only a one-off city Juneteenth event), Camp Creek Marketplace (shopping center, no market), Southwest Arts Center holiday market (city department event, no own host account), South Fulton handmade/holiday markets (listing sites only); no feed checked.
- Lynn, MA (hosts lane 3, 2026-11-30): Lynn Museum (lynnmuseum.org calendar shows no market events, only a shop), Lynn Farmers Market (run by The Food Project; its site returned 403 and no own Instagram was verifiable), Beyond Walls and Bent Water Brewing (no vendor-market pages found); feed only (The Item of Lynn). Second pass: Brickyard Bazaar at EmVision Studios (organizer and studio have no site found, EmVision domain did not resolve), Lynn Arts and Culture Festival / Cultural District (annual festival run via visitlynnma.org tourism site, not a host), LynnArts (redirects to lynnmuseum.org, already tried), Lynn Museum Final Fridays Night Market (2023 one-off); feed not looked for this pass.
- St. George, UT (hosts lane 3, 2026-11-30): Downtown Farmers Market St. George (Vernon Worthen Park; no own site found, only a jotform vendor application and listings, no Instagram handle in any snippet), Saint George Market (curated pop-up; no current site or schedule found); no feed found (stgeorgeutah.com/feed/ returned 404). Second pass: MOD The Modern Market (only Eventeny and news coverage, no own site found), Roam Wild Market (only Jotform application forms, no site or handle), Holiday Village Market / Downtown Farmers Market (organizer site mofacoutah.com redirected to an unrelated domain, only a Jotform), Vintage Vibes Flea Market (Greater Zion listings only, no handle), Saint George Market (no site, last item Oct 2023); feed not looked for this pass.
- Yuma, AZ (hosts lane 3, 2026-11-30): Yuma Farmers' Market / Crossroads Mission market on Main St (no site or Instagram found, conflicting schedules), Prison Hill Brewing (no vendor market on any page found), Yuma Main Street / Visit Yuma Ag to Art market (city and tourism pages only); feed only (KYMA News 11). Second pass: Yuma Art Center / Historic Yuma Theatre (city of Yuma page, city account only), Downtown Yuma Business Association (downtownyuma.com is a parked for-sale domain), Arizona Market Place swap meet (no site confirmed, only FestivalNet), Ag to Art Market (run by Visit Yuma tourism/city), Yuma Palms (no results); feed not looked for this pass.
- Federal Way, WA (hosts lane 3, 2026-11-30): Federal Way Farmers Market (own site federalwayfarmersmarket.com read, city-run, links only to Facebook; no Instagram handle found in site or search snippets), Federal Way Community Center markets (nothing found); feed only (Federal Way Mirror). Second pass: Federal Way Farmers Market (search for instagram returned no snippet with a handle; city now runs it, federalwaywa.gov city account only), Federal Way Performing Arts & Event Center (city venue), Commons Mall holiday bazaar (2014-era articles only), no brewery market found; Federal Way Mirror is a local outlet but its feed was not tested this pass.
- O'Fallon, MO (hosts lane 3, 2026-11-30): Farmers and Artisans Market of O'Fallon (only third-party listings found; ofallonfarmersmarket.com does not resolve, no site of its own read), Main Street O'Fallon and Fort Zumwalt Park markets (no own site found); no feed found (Patch O'Fallon rss.xml 404, St. Louis metro covers it). Second pass: downtownofallon.com (domain parked for sale), O'Fallon Farmers and Artisans Market (only fairsandfestivals.net listings, no own site), Vine Street Market (O'Fallon, IL, wrong state); no feed tried this pass.
- Livonia, MI (hosts lane 3, 2026-11-30): Wilson Barn Market (wilsonbarn.org read, Saturdays 9-2 June 20 to Sept 19 2026, but no Instagram link on the site and no handle in search, only Facebook), Greenmead and Laurel Park Place (no vendor calendar found); no feed found (Patch Livonia rss.xml 404, Detroit metro covers it). Second pass: Wilson Barn market (wilsonbarn.org refused connection; sites.google.com/wilsonbarn.org contact page lists only Facebook, search found no Instagram), Supernatural Brewing (no vendor events found), Expo Michigan Marketplace pop-ups (touring organizer, listings only); no feed tried this pass.
- Mount Pleasant, SC (hosts lane 3, 2026-11-30): Mount Pleasant Farmers Market (town-run, Moultrie Middle School Tuesdays; town site did not resolve and no market site or Instagram link read), Westbrook Brewing and Two Blokes Brewing (no vendor/market calendar found on own sites); feed only (Mount Pleasant Magazine). Second pass: Makers Mart and Merry Makers Market (town-run, Park West Recreation Complex; only brand-wide Experience Mount Pleasant account instagram experiencemp, a tourism account), Towne Centre farmers market (only a 2012 listing, no own site found); no feed tried this pass.
- Newton, MA (hosts lane 3, 2026-11-30): Newton Farmers' Market (city Parks & Recreation page on newtonma.gov returned 403 and no own site or Instagram link found), Newton Cultural Alliance (newtonculture.org, instagram newtonculture, but its homepage showed no market or vendor events; Celebrate Newton craft fair is annual at a high school); metro feed covers it (Boston feeds; Newton Patch RSS returned 404). Second pass: Newton Farmers Market own site/handle (search found only city page, Patch and listings, no handle), Celebrate Newton Holiday Craft Fair and Newton Harvest Fair (annual, Newton Cultural Alliance / listing sites only), Newtonville/Newton Centre merchants (nothing found); no feed tried this pass.
- Sandy, UT (hosts lane 3, 2026-11-30): Sandy City Farmers Market (run by Empowered Community Markets with the city; empoweredcommunitymarkets.com shows no Instagram link and no search snippet gave a handle), The Shops at South Town / Sandy Amphitheater markets (no host site with vendor schedule found); no feed found (Salt Lake metro outlets not confirmed for Sandy). Second pass: Sandy City Farmers Market (search found no Instagram handle; Eventeny only), Twenty & Creek (venue site twentyandcreek.com shows weddings and private events, no market calendar; 20th Street Market only on thecraftmap listing), Royals Matchday Market (Eventeny only); no feed tried this pass.
- Norwalk, CT (hosts lane 3, 2026-11-30): SoNo Saturday Market (organized through the City of Norwalk / Visit Norwalk page, whose only Instagram is the general visitnorwalk tourism account), SoNo Marketplace (sonomarketplace.com returned HTTP 525, no Instagram found); feed only (Norwalk Daily Voice). Second pass: Rowayton Farmers Market (rowaytonfarmersmarket.com loads, Fridays 10a-2p at Pinkney Park, but shows no Instagram link and search found no handle), Norwalk Art Space (site has handle thenorwalkartspace and community calendar but no market or vendor events seen), wallstreetnorwalk.com (does not resolve), SoNo Collection (not reached); no feed tried this pass.
- Avondale, AZ (hosts lane 3, 2026-11-30): Desert West Market (its October to April Saturday markets are at Estrella Mountain Community College, 3000 N Dysart Rd, Avondale, but the host is already on the list under Peoria, AZ from hosts lane 2, so no second row), Friendship Park and Historic Avondale 3rd Saturday markets (old third-party listings only), Mercados & Melodies (a City of Avondale event, government account); no feed found (West Valley View feed 429, Patch Avondale feed URL not confirmed).
- Lehi, UT (hosts lane 3, 2026-11-30): Thanksgiving Point events (thanksgivingpoint.org/events shows handle thankspoint but no farmers or vendor market events), traversemountainoutlets.com (does not resolve), Creator's Collective x The Loft Studio markets (craftmap listings only, no own site or handle found); no feed tried this pass.

#### Skipped, and why (hosts lane 3)
- Plaza Growers Market (Allentown, PA): only old LocalHarvest listings, no own site
- Courtyard Market at Merchants Square (Allentown, PA): old listing, status unclear, no own site
- Allentown Night Market (Allentown, PA): one-off listing, no organizer site found
- Wooster Square, Edgewood Park, Dixwell Q House markets (New Haven, CT): covered by the CitySeed row
- Creature Comforts Wednesday market (Athens, GA): is the Athens Farmers Market Wednesday market, covered by that row
- Downtown Culinary Showcase (Athens, GA): found only in a search snippet, no own site
- The District / discoverthedistrict.com (Columbia, MO): events page only dated to Dec 2025 and lists no markets
- Gem City Luxe Market and Gem City Market pop-up (Dayton, OH): seen only on WYSO calendar listings, no own site read
- 2nd Street Market (Dayton, OH): domain 2ndstreetmarket.com did not resolve, site not read
- Oakwood and Shiloh farmers markets (Dayton, OH): outside Dayton city or no own site read
- North Village Arts District First Friday (Columbia, MO): covered by the NVAD row
- Lehigh Valley Wicked Oddities Market (Allentown, PA): one-off listing on a tourism site
- Daily feeds for Dayton Daily News, Columbia Missourian, Post and Courier, Charleston City Paper, Norman Transcript, lehighvalleylive (Dayton, Columbia, Charleston, Norman, Allentown): not confirmed (429, 404, blocked or off-topic output)
- Flagpole Magazine feed (Athens, GA): flagpole.com/feed/ answers 403 to our fetcher
- Downtown Topeka Farmers Market (Topeka, KS): topekafarmersmarket.com has no Instagram link or events page, and a search snippet showed no handle
- Riverfront Farmers Market (Wilmington, NC): riverfrontfarmersmarket.org has no Instagram link (Facebook only), no events page
- Historic Downtown Wilmington Marketplace (Wilmington, NC): no own site reachable; handle only seen on WHQR calendar listings from 2022
- Downtown ILM Market / Waterline Brewing (Wilmington, NC): downtownilm.com fetched empty, no handle or schedule read from an owned site
- Kerrytown District (Ann Arbor, MI): district association site has handle kerrytowna2 but no market or pop-up schedule; Sunday Artisan Market has no site of its own and runs in the Farmers Market pavilion
- Hub City Farmers Market (Lafayette, LA): hubcityfarmersmarket.com is an expired domain, no own site
- Billings Forge Farmers Market (Hartford, CT): no site or Instagram handle found, status unclear
- Connecticut Regional Market (Hartford, CT): state agriculture department site, weekend wholesale/farmers market with no handle checked
- 785 Beer Company (Topeka, KS): site not reachable, only Tock listings
- Monday Farmers Market (Topeka, KS): library program, not a host
- Capitol Midweek Farmers Market (Topeka, KS): only MarketSpread/LocalHarvest listings, no own site
- Rochester Farmers Markets (Rochester, MN): own site not read this pass
- Patch Hartford and Patch Arvada feeds (Hartford, CT / Arvada, CO): feed URLs returned 404; Arvada metro covered by Denver feeds
- Hartford Courant, Arvada Press, Tulsa and Topeka papers (various): feeds blocked, 404 or rate limited
- Mill No. 5 Farm Market (Lowell, MA): reported closed after the building sale, status unconfirmed, no own site read
- Kendall Square Farmers Market (Cambridge, MA): own site connection refused, only a city page listing, no Instagram seen
- Food Truck Next Sunday market at Goodyear Ballpark (Goodyear, AZ): private producer with only a Jotform application, no own site
- GSQ night market (Goodyear, AZ): city-run 2025 event, no current schedule or separate host site
- Goodyear Community Farmers Market (Goodyear, AZ): only old directory listings, no own site
- Oak Hollow Farmers Market and Mendenhall Station Sunday market (High Point, NC): no own site or handle found
- Yellowstone Art Museum WinterFair (Billings, MT): annual single event, not a recurring pop-up host
- Lowell, Goodyear, Nampa, High Point, Las Cruces local news feeds: Patch rss URLs 404, Lowell Sun and Las Cruces Sun-News not fetchable, yourvalley.net feed 404, Idaho Press and High Point Enterprise returned 429; no feed confirmed
- Old Town Commercial Association (Lansing, MI): iloveoldtown.org has Instagram oldtownlansing but its calendar shows only trivia and jam nights, no vendor markets, no ICS
- West Jordan Community Market (West Jordan, UT): city government page, ICS exists (westjordan.utah.gov calendar ?ical=1 has BEGIN:VEVENT) but no market-specific handle
- Franklin Street Bazaar (Evansville, IN): no site of its own found, only marketspread and radio listings
- Haynie's Corner Arts District (Evansville, IN): haynies.com fetch failed (ECONNRESET), no handle read
- Downtown Evansville Market on Main (Evansville, IN): downtownevansville.org serves a gambling spam page, not usable
- Manchester Craft Market (Manchester, NH): indoor retail store at Mall of NH, no pop-up calendar or Instagram on site
- Peoria Magazine feed (Peoria, IL): valid RSS but empty, last build Aug 2025
- Tepe Park Market / Evansville Summer Night Market (Evansville, IN): seen only on aggregator listings
- Orchard Town Center (Westminster, CO): mall events calendar (ICS has BEGIN:VEVENT but only holiday events), not a vendor host
- Pueblo Farmers Market (Pueblo, CO): no own site
- Rayback Collective (Boulder, CO): search found no market or vendor pages
- Firefly Handmade (Boulder, CO): organizer with no Boulder-specific page read; covered via Downtown Boulder Partnership
- WeldWerks Brewing (Greeley, CO): only Eventbrite listings, no vendor calendar on own site read
- Verrado Community Farmers Market (Buckeye, AZ): official page 403, listings only
- Greeley Tribune, Daily Camera, Pueblo Chieftain feeds: fetch blocked
- Patch Westminster, Centennial, Buckeye feeds: 404
- Everett Farmers Market (Everett, WA): everettfarmersmarket.com lists no Instagram link and no search snippet handle found; Sunday market 10:30-3 on Wetmore Ave, address 2930 Wetmore Ave. Candidate for a later handle search.
- Spokane Valley Farmers Market (Spokane Valley, WA): spokanevalleyfarmersmarket.org has no Instagram link or events page, no handle in search; Friday 4-8 at CenterPlace, 2426 N Discovery Place.
- Third Swan Arts (Everett, WA): a vendor that sells at markets, not a host.
- Everett Makers Market (Everett, WA): only a Herald article mention at 1420 Hewitt Ave, no own site found.
- Downtown Everett Association (Everett, WA): downtowneverett.com failed certificate check, not read.
- Live in Everett (Everett, WA): event aggregator with Instagram @liveineverett, not a vendor host.
- Druid City Arts (Tuscaloosa, AL): druidcityarts.org did not resolve.
- Farmers & Friends Market, Old Mill District (Bend, OR): seasonal Tuesday series, seen only on visitbend.com and bendmagazine.com listings, no own site read.
- The Box Factory (Bend, OR): no recurring makers market found.
- Piedmont Farmers Market Downtown Concord (Concord, NC): only a 2010 LocalHarvest listing.
- The Farmers Market at MHCC (Gresham, OR): seen only on MarketSpread/MapQuest listings, no own site read.
- Cabarrus Arts Council (Concord, NC): not read this pass.
- Kent Downtown Partnership (Kent, WA): downtownkentwa.com, handle kentdowntownpartnership from site, ICS valid, but no market or vendor events on the calendar (only a Call to Vendors link); not recurring, left out
- iLoveKent (Kent, WA): local news site, not a host (its Instagram ilovekentwa is a news account); events ICS exists at ilovekent.net/events/?ical=1 but not fetched as a feed candidate
- Norman Arts Council 2nd Friday Art Walk (Norman, OK): good host with vendor market but Instagram handle could not be confirmed from site or search
- Westville ArtWalk / Westville Arts Market (New Haven, CT): westvillect.org returned 403 and no handle found via search; annual or occasional
- Sunday Markets on the NHV Green (New Haven, CT): folded into the Town Green District host row; season ended, back summer 2027
- Magic City Makers Market (Billings, MT): listing sites only, no host site
- Rose District Holiday Market (Broken Arrow, OK): city page only
- Englewood Arts District Third Friday Art Walk (Independence, MO): no Instagram link on englewoodarts.art, handle not found
- Sterling Heights Treasure Hunters Market and Crafts on the Clinton (Sterling Heights, MI): sterlingheights.gov city pages
- Kokopelli Beer Co vendor market (Westminster, CO): site has an invalid certificate, organizer-run per search, no host page read
- Orchard Town Center / Westminster city events (Westminster, CO): previously tried, city government
- Historic Arkansas Riverwalk of Pueblo (Pueblo, CO): empty calendar, no vendor markets
- Resolute Makers Market (Centennial, CO): held at Arvada taproom
- Verrado Way Handmade Market (Buckeye, AZ): page 403, not hosted by Verrado Assembly
- Kidsmarkets at Sundance Park (Buckeye, AZ): third-party organizer listing
- Turtle Mountain Brewing South (Rio Rancho, NM): merged into the North row notes
- Star Spangled Sparks / Nugget Rib Cook-Off (Sparks, NV): aggregator listings only
- Turtle Mountain Brewing North (Rio Rancho, NM): handle and address on its site, but its events page lists comedy nights and holidays; the vendor events (Oktoberfest, a 2025 patio pop-up) appear only in search results, so no host row
- Gardner Village (West Jordan, UT): no maker market found in 2026 search
- Artisan Farmers Market at The Shed (West Jordan, UT): eventcreate listing only, no host site
- Franklin Street Bazaar (Evansville, IN): listing sites only, no 2026 schedule
- Downtown Neighborhood Association of Elgin (Elgin, IL): downtownelgin.com returned no text, no handle visible
- Made in Elgin Makers Market and She Creates Union (Elgin, IL): no own site found
- Stark Brewing Sunday Swap (Manchester, NH): only on thecraftmap listing
- Everett Farmers Market (Everett, WA): everettfarmersmarket.com lists only Twitter and Facebook and no search snippet showed an Instagram handle; Sunday market at 2930 Wetmore Ave
- CitySeed (New Haven, CT): runs the Wooster Square, Edgewood Park, Dixwell Q House and winter farmers markets, but cityseed.org robots.txt disallows our agent, so neither the handle page nor the events page may be read
- North Charleston Farmers Market (North Charleston, SC): Park Circle Pavilion, Thursdays, on northcharleston.org city pages only, with no Instagram handle
- South Bend Farmers Market (South Bend, IN): own site read but no Instagram link and search gave no handle.
- Fishers Farmers Market (Fishers, IN): city/parks pages blocked and no handle found.
- Downtown Davenport Partnership (Davenport, IA): site shows instagram.com/downtowndavenport but no markets or pop-up vendor events listed.
- Heard on Hurd (Edmond, OK): organized by Citizens Bank of Edmond, no own site read; skipped.
- Downtown Dearborn / West Dearborn DDA (Dearborn, MI): handle downtowndearborn seen but market covered by Dearborn Summer Market row.
- Titletown District Thursday market (Green Bay, WI): no own market page read; not verified.
- Carmel Arts & Design District (Carmel, IN): no own site or handle found.
- Linden Avenue Farmers Market (South Bend, IN): city government run, not a host.
- Lee's Summit feed (Lee's Summit, MO): lstribune.net/feed returned 403; metro covered.
- Lynn Farmers Market (Lynn, MA): site blocked (403), only third-party listings (MarketSpread, LocalHarvest, Item) so no own source
- Lynn Museum (Lynn, MA): Instagram lynnmuseum on its site but no market or vendor events on calendar
- Crafteria / Woodshed (Roanoke, VA): Crafteria rebranded to Woodshed in Dec 2025 and is a retail shop, not a pop-up host; no handle read
- Virginia Made Saturday Market (Roanoke, VA): season ended Sept 2026, no own site found
- Mini Makers Market / NWA Makers (Fayetteville, AR): only Experience Fayetteville and MarketSpread listings, no own site read
- Experience Fayetteville (Fayetteville, AR): tourism bureau, not a host
- Lark Street BID (Albany, NY): larkstreetbid.org returned HTTP 500, could not read handle
- Washington Park Farmers Market (Albany, NY): only third-party listings, no own site read
- Sandy Springs events via City Springs (Sandy Springs, GA): no separate makers market site found
- Suffolk Division of Tourism (Suffolk, VA): tourism bureau, not a host
- Bennett's Pasture Farmers Market (Suffolk, VA): only a Facebook link, no own site
- Quincy Chamber of Commerce (Quincy, MA): site not read; Kilroy Square is the market host
- Patch Quincy and Patch Sandy Springs feeds: RSS URLs returned 404
- Times Union, Suffolk News-Herald, Albany.org: feed fetch redirected, blocked (403) or no feed link
- Rough Draft Atlanta feed (Sandy Springs, GA): valid RSS but no Sandy Springs content, metro coverage only
- Cardinal News feed (Roanoke, VA): valid RSS but statewide hard news, not food or events
- Brockton local feed (Brockton, MA): none found, Patch RSS returned 404
- Beaverton Night Market (Beaverton, OR): city-run event on beavertonoregon.gov with no market-specific handle; only @cityofbeaverton general city account.
- Legendary Makers Market (Beaverton, OR): search snippet only, no own site read.
- The Landing farmers market (Renton, WA): only a 2017 listing, outdated.
- Legacy Square / Renton Market (Renton, WA): city-run, no own site or handle found; covered via Renton Farmers Market and Downtown Partnership.
- Downtown Association of Yakima (Yakima, WA): site downtownyakima.com not read; the market's own handle used instead.
- Single Hill Brewing, Bale Breaker (Yakima, WA): not researched; Bale Breaker taproom is in Moxee, outside city.
- Kayenta Art Village, Tuacahn Saturday Market (St. George, UT): Ivins, different town.
- Ancestor Square (St. George, UT): farmers market moved out of it; no current vendor calendar found.
- Longmont Museum markets, Longmont Farmers Market (Longmont, CO): no own handle or site found; Boulder County Farmers Markets not re-added per instructions.
- Fort Smith Farmers Market (Fort Smith, AR): no site of its own found, only city and visitor bureau pages; the Discover Fort Smith handle is the CVB, not the market
- The Bakery District (Fort Smith, AR): thebakerydistrict.com fetch failed, no handle read
- 64.6 Downtown (Fort Smith, AR): no page found in searches
- Fort Smith Brewing Co (Fort Smith, AR): not searched, no vendor-event evidence
- Lawrence Arts Center, Free State Brewing, Cider Gallery (Lawrence, KS): no vendor market pages found in search
- Riggs Beer Company (Champaign, IL): located in Urbana, not Champaign
- Triptych Brewing (Champaign, IL): Savoy location, no vendor calendar found
- Urbana Market at the Square (Champaign, IL): different city
- Trenton Makers Market and Capital City Farmers Market (Trenton, NJ): no pages of their own, covered under Trenton Downtown Association
- Art All Night (Trenton, NJ): Artworks Trenton ended it after 2025
- Penn Street Market and Downtown Improvement District Reading (Reading, PA): Penn Street Market succeeded by Reading Roots at GoggleWorks; DID site not read
- Flagship City Food Hall (Erie, PA): food hall with no pop-up calendar on its site
- Olde Towne Portsmouth (Portsmouth, VA): oldetowneportsmouth.com has no Instagram link (hashtag only) and no dated events, so no handle; farmers market row written instead.
- Umbrella Market @umbrella_market (Greenville, NC): handle only seen in a press-release snippet, no own site; folded into Downtown Greenville Partnership notes.
- Leroy James Farmers Market (Greenville, NC): run by Pitt County government, no own site or Instagram found.
- Pitt Street Brewing (Greenville, NC): not researched, no vendor calendar read.
- Highland Brewing market series (Asheville, NC): site returned 403 to fetch, handle unread.
- Hi-Wire Brewing, Wedge Brewing, Asheville Night Market, Asheville Downtown Association (Asheville, NC): not read, no handle confirmed from own site.
- The Big Crafty (Asheville, NC): site read (instagram thebigcrafty) but it is a single annual two-day show (Dec 5-6) at Harrah's Cherokee Center, not a regular host.
- Roswell Inc (Roswell, GA): instagram roswell_inc on roswellinc.org but it is a business development group; page shows no markets, events list did not load, ICS request returned HTML.
- Canton Street Farmers Market (Roswell, GA): appears to be a shop at 1207 Canton Street per search snippet, no own site read.
- Gate City Brewing, From the Earth Brewing (Roswell, GA): not researched.
- Lake Wilborn Farmers Market, Lee Branch market, Made South at Hoover Met (Hoover, AL): only seen on Hoover Sun listings, no own site read.
- Fall River Farmers and Artisans Market (Fall River, MA): fallriverfam.com did not connect; no site or handle read.
- Narrows Center for the Arts (Fall River, MA): not researched.
- Hoover Sun feed (Hoover, AL): /feed and /feed/ returned 404.
- Newton Patch and Roswell Patch RSS (MA, GA): /rss returned 404.
- Lehi Farmers Market / Round-Up Market / Winter Market (Lehi, UT): run by Lehi City government, city account is not a host
- Thanksgiving Point Farmers Market (Lehi, UT): thanksgivingpoint.org/farmers-market returned 404 and no current schedule or handle read
- Juanita Friday Market (Kirkland, WA): city-run on kirklandwa.gov, no own handle or site
- Downtown Bellingham Partnership (Bellingham, WA): handle downtownbham on site but home page lists no markets, only First Fridays and concerts
- Santa Fe Brewing vendor nights (Santa Fe, NM): the Vendor Flight Nights event is at Tin Can Alley in Albuquerque, not Santa Fe
- Tumbleroot (Santa Fe, NM): tumbleroot.com redirects to a domain-for-sale page, no site to read
- Friendship Park market and Historic Avondale 3rd Saturday market (Avondale, AZ): only old third-party listings, no own site
- Mercados & Melodies (Avondale, AZ): City of Avondale event page, government account not a host
- Kulshan Brewing, Aslan Brewing, Fairhaven Village Green (Bellingham, WA): no 2026 market or vendor page confirmed
- Nashua Garden / Riverwalk Cafe / Millyard Brewery (Nashua, NH): not searched beyond the farmers market, no vendor calendar found
- Nashua feeds (Nashua, NH): Patch rss and rss.xml 404, Nashua Telegraph feed 403; no feed found
- Santa Fe feeds (Santa Fe, NM): sfreporter.com /feed and /rss 404, Santa Fe New Mexican feed 429; no feed confirmed
- Avondale AZ feeds: West Valley View feed 429, Patch Avondale page found but no feed URL confirmed
- Orem / Sandy feeds (UT): valleyjournals.com/feed returned 403, no feed confirmed
- Century Center South Bend Artisan Market (South Bend, IN): venue site has no Instagram, only Facebook, no artisan market page
- Makers Collective Market (South Bend, IN): only Visit South Bend and ABC57 listings, no own site
- Homespun Artisan Markets (South Bend, IN): only a Visit South Bend listing and a Gmail contact, no site
- South Bend Brew Werks (South Bend, IN): brewpub, no vendor market found
- LangLab and Vested Interest (South Bend, IN): no vendor market info found
- The Yard at Fishers District (Fishers, IN): leasing site only, no vendor calendar, fishersdistrict.com not in results
- Four Day Ray Brewing (Fishers, IN): site returned 403
- Peace Water Winery (Fishers, IN): only reached through Fishers Arts Council listing, own site not read
- Fishers Farmers Market (Fishers, IN): city page, already tried
- Sun King Brewery Fishers taproom (Fishers, IN): hosts the Fishers Arts Council Winter Art Market (covered by that row), but its only Instagram is the brand-wide account shared with the Indianapolis, Westfield and Mishawaka taprooms, so no host row
- Desert West Market (Avondale, AZ): already on the list under Peoria, AZ (hosts lane 2); its Avondale site is the Estrella Mountain Community College lot, Saturdays October to April
- Hill District Fleas / Shops on the Hill (Erie, PA): shopsonthehill.org did not resolve, no Instagram found (only Facebook; @flagshipfleas is the old Flagship Fleas account, unverified)
- Thanksgiving Point (Lehi, UT): handle thankspoint on own site but no market or vendor calendar
- Mount Pleasant Makers Mart (Mount Pleasant, SC): town-run, no own account
- Rowayton Farmers Market (Norwalk, CT): own site, no Instagram handle on site or in search
- Norwalk Art Space (Norwalk, CT): own site with handle, no markets seen

#### Candidates that failed the code check (hosts lane 3)
- CitySeed (New Haven, CT): robots.txt disallows our agent
- Peoria RiverFront Market (Peoria, IL): answers HTTP 403
- Flagpole Magazine (Athens, GA): answers HTTP 403
<!-- hosts-lane-3:end -->
<!-- hosts-lane-4:start -->
### Hosts lane 4: target cities 201 to 300 (2026-11-30)

The next 100 largest target cities that still had no host row after hosts lane 3 (populations about 90,000 down to 67,000, many of them suburbs of a metro that already has hosts), worked in batches of 25, largest first. 82 hosts in 56 cities joined `data/hosts.json` and 55 feeds in 49 cities joined `data/feeds.json`, under the same rules and the same code check as the lanes above (source page, events page and feed answered 200 with robots.txt allowing our agent; the handle appeared on a non-Instagram page unless marked search; an ICS returned a VCALENDAR with events; a feed parsed with an item under 60 days old). An events page that rendered no dates to the website reader was written with no schedule, and the row's notes say so. A suburb's row names a host inside the suburb itself; the metro's core-city hosts were already listed. Cities with no host sourced are listed in `data/hosts.json` under `notFound` so the next lane does not redo them.

| City | Hosts added | Feeds added |
|---|---|---|
| Ames, IA | Ames Main Street (Ames Main Street Farmers' Market) (@downtownames, ics); Lucky Star Market (@luckystariowa, website) | Iowa State Daily |
| Ankeny, IA | Uptown Ankeny Association (@uptownankeny, website); Firetrucker Brewery (@firetruckerbrewery, website) | none |
| Apex, NC | Apex Farmers Market (@apex_farmers_market); Sweetwater Town Center (@sweetwaterapex) | none |
| Appleton, WI | Appleton Downtown Inc (@appletondowntown, website) | none |
| Arlington Heights, IL | Arlington Heights Farmers Market (@arlingtonheightsfarmersmarket, website) | none |
| Auburn, AL | none | none |
| Auburn, WA | none | Auburn Reporter |
| Bayonne, NJ | none | Hudson Reporter |
| Bethlehem, PA | SteelStacks (ArtsQuest) (@steelstacks_pa, ics); Bethlehem Farmers' Market (Lehigh University) (@bethlehemfarmersmarket, website) | Lehigh Valley Style |
| Bismarck, ND | BisMarket (@bismarketnd, website); Laughing Sun Brewing (@laughingsunbrewing, website) | KFYR-TV |
| Blaine, MN | none | none |
| Bloomington, IL | none | WGLT Local News |
| Bloomington, IN | Bloomington Handmade Market (@bloomingtonhandmademarket, website) | The B Square Bulletin; Limestone Post |
| Bloomington, MN | none | none |
| Bowling Green, KY | Community Farmers Market (Bowling Green) (@cfmbgky, website); SOKY Center (@sokycenterbg) | SOKY Happenings; WNKY News 40 |
| Brooklyn Park, MN | none | none |
| Caldwell, ID | Indian Creek Plaza (@indiancreekplaza, website); Destination Caldwell (@destination.caldwell, website) | none |
| Camden, NJ | Downtown Camden (Camden Business Improvement District) (@mydowntowncamden, ics) | none |
| Canton, OH | Downtown Canton Partnership (@downtowncantonpartnership, website) | none |
| Castle Rock, CO | none | none |
| Cicero, IL | none | none |
| Clifton, NJ | City Green Farm Eco-Center (@citygreennj, website) | none |
| Conway, AR | none | none |
| Cranston, RI | Rhode Island Night Market (GC Farmers Market at Garden City Center) (@rinightmarket, website) | none |
| Danbury, CT | Danbury Farmers' Market (@danburyfarmersmarket, website) | Danbury Daily Voice |
| Dothan, AL | none | WDHN |
| Duluth, MN | Bent Paddle Brewing (@bentpaddlebeer, website) | Perfect Duluth Day |
| East Orange, NJ | none | none |
| Eau Claire, WI | Downtown Eau Claire Inc (Downtown Summer Market) (@downtowneauclaire, website); Tangled Up in Hue (Artist Market of Eau Claire) (@tangledupinhue, website) | The Eau Claire Insider; WEAU 13 News |
| Evanston, IL | Evanston Made (@evanston_made, website) | Evanston RoundTable; Evanston Now |
| Farmington Hills, MI | none | none |
| Flint, MI | Flint Farmers' Market (@flintfarmersmarket, website) | East Village Magazine; Flintside |
| Framingham, MA | none | none |
| Franklin, TN | Factory Farmers Market (@thefactoryfarmersmarket); The Factory at Franklin (@thefactoryatfranklin, ics); Downtown Franklin Association (@downtownfranklintn, ics); Franklin Makers Market (615 Festivals) (@franklinmakersmarket, website) | FranklinIs |
| Frederick, MD | Downtown Frederick Partnership (@dwntwnfrederick, website); Gravel & Grind (@gravelandgrind, website) | Downtown Frederick Partnership |
| Gaithersburg, MD | RIO Lakefront (@riolakefront, website) | none |
| Gary, IN | Miller Beach Arts & Creative District (@millerbeacharts, website) | none |
| Gastonia, NC | none | none |
| Greenville, SC | Swamp Rabbit Cafe & Grocery (@swamprabbitcafe, website); The Village of West Greenville (@villagewgvl, website) | Greenville Journal |
| Greenwood, IN | none | Daily Journal (Johnson County) |
| Gulfport, MS | none | WLOX |
| Hammond, IN | none | none |
| Haverhill, MA | Haverhill Art Walk (Creative Haverhill) (@haverhillartwalk, website) | WHAV |
| Idaho Falls, ID | Idaho Falls Farmers Market (@idahofallsfarmersmarket, website); Idaho Falls Downtown Development Corporation (@idahofallsdowntown, website) | Local News 8 |
| Iowa City, IA | Iowa City Downtown District (@downtowniowacity, website); Public Space One (@p_s_won, website) | The Daily Iowan |
| Jackson, TN | Downtown Jackson (Jackson Downtown Development Corporation) (@downtownjacksontn) | none |
| Jacksonville, NC | none | Visit Jacksonville NC events |
| Johns Creek, GA | none | none |
| Johnson City, TN | none | WJHL News Channel 11 |
| Jonesboro, AR | none | KAIT 8 |
| Kennewick, WA | none | none |
| Lafayette, IN | Lafayette Farmers Market (@historiclafayettefarmersmarket, website) | Home of Purdue blog |
| Lake Charles, LA | none | American Press |
| Lakeville, MN | Angry Inch Brewing (@angryinchbrewing) | none |
| Lawrence, MA | Groundwork Lawrence Farmers Markets (@groundworklawrence); Essex Art Center (@essexartcenter, website) | none |
| Lawton, OK | none | none |
| Layton, UT | none | none |
| Loveland, CO | Artworks Center for Contemporary Art (Artworks Loveland) (@artworksloveland, website); Downtown Loveland District (@dtown_loveland, website) | NOCO Style |
| Lynchburg, VA | Lynchburg Community Market (@lynchburgcommunitymarket, ics); Downtown Lynchburg Association (@downtownlynchburg, ics) | Lynchburg Living |
| Mableton, GA | Riverside EpiCenter (@riversideepicenter, website) | none |
| Maple Grove, MN | OMNI Brewing Co. Maple Grove (@omnimaplegrove, website) | Maple Grove Magazine |
| Medford, OR | Rogue Valley Growers & Crafters Market (Medford Thursday Market) (@rvgrowersmarket, website) | Rogue Valley Times |
| Missoula, MT | Clark Fork River Market (@clarkforkrivermarket, website); Missoula People's Market (@missoulapeoplesmarket, website); Missoula Makers Collective (@mslamakers); Downtown Missoula Partnership (Downtown ToNight) (@missouladowntown, website) | Missoula Current |
| Mount Vernon, NY | none | none |
| New Britain, CT | Alvarium Beer Company (@alvariumbeer, website); New Britain ROOTS (Downtown Market Days) (@newbritainroots, website) | none |
| New Rochelle, NY | New Rochelle Downtown BID (Grand Market) (@newrodowntown) | Talk of the Sound |
| Noblesville, IN | Noblesville Main Street (@noblesvillemainstreet, website); Noblesville Creates (@noblesvillecreates, website) | Hamilton County Reporter |
| Ogden, UT | Farmers Market Ogden (@farmersmarketogden, website); The Monarch (Ogden) (@themonarchogden, website) | none |
| Parma, OH | none | Parma Observer |
| Passaic, NJ | none | none |
| Pawtucket, RI | Hope Artiste Village (@hopeartistevillage, website) | none |
| Plymouth, MN | none | Plymouth Magazine |
| Queen Creek, AZ | Queen Creek Family Market (@queencreekfamily, website) | none |
| Racine, WI | Racine Farmers Market on the Lake (@racinefarmersmarket, website) | Racine County Eye |
| Rapid City, SD | Black Hills Farmers Market (@blackhillsfarmersmarket, website); Hay Camp Brewing Company (@haycampbrewingco, website) | none |
| Rochester Hills, MI | none | Rochester Media |
| Rock Hill, SC | none | none |
| Rockville, MD | 7 Locks Brewing (@7locksbrewing, ics) | The MoCo Show |
| Rogers, AR | Downtown Rogers Farmers Market (@downtownrogersfarmersmarket, website) | none |
| Schaumburg, IL | none | none |
| Schenectady, NY | none | none |
| Scranton, PA | Scranton Public Market (@scrantonpublicmarket) | Discover NEPA; NEPA Scene |
| Shawnee, KS | none | Johnson County Post |
| Sioux City, IA | Sioux City Farmers Market (@siouxcityfm, website) | KCAU Siouxland Proud |
| South Jordan, UT | Daybreak Farmers Market (Empowered Community Markets) (@daybreakfarmersmarket, website) | none |
| Southfield, MI | none | none |
| Springdale, AR | none | none |
| St. Charles, MO | Discover St. Charles (St. Charles Market on Main Street) (@discoverstcharlesmo, website) | Discover St. Charles blog |
| St. Cloud, MN | none | WJON |
| St. Joseph, MO | Pony Express Farmers Market (@ponyexpressfarmersmarket, website) | none |
| Troy, MI | none | none |
| Warner Robins, GA | none | none |
| Warwick, RI | Warwick Mall (@warwickmall, website) | Warwick Post |
| Waterloo, IA | Waterloo Urban Farmers Market (@waterloourbanfarmersmarket, website); Main Street Waterloo (@mainstreetwaterloo, website) | none |
| Waukegan, IL | none | none |
| Waukesha, WI | none | none |
| West Des Moines, IA | Historic Valley Junction Foundation (@valleyjunction, ics) | none |
| Westland, MI | none | none |
| Woodbury, MN | none | Woodbury Magazine |
| Wyoming, MI | Godwin Mercado Farmers Market (@godwinmercadowyoming, ics) | none |

#### Not filled (hosts lane 4)
- Lawton, OK (hosts lane 4, 2026-11-30): Lawton Farmers Market (year-round Saturdays at 77 SW 4th St, but swokgrowers.org does not resolve and it is otherwise Facebook-only), Open Streets Lawton and downtown vendor events (Google Forms and Jotform only), Lawton Fort Sill Arts Council Hippie Holidays, Craft Harvest Show and Arts for All (annual, no own site), War Pony and other breweries (no vendor evidence); no feed found (KSWO search RSS is HTML, swoknews.com 429, Patch Lawton 404; KLAW 101 is radio entertainment news)
- Troy, MI (hosts lane 4, 2026-11-30): Troy Farmers Market (city-run on troymi.gov, food-only), Troy Historic Village, Somerset Collection and Oakland Mall (no recurring vendor events on an own site), Stumblebum Beer Co (closed), Troy craft markets (New Row Productions and Magical Meetups on Eventeny only); no feed found (Oakland Press blocked, Patch Troy 404; Detroit metro feeds cover it)
- Springdale, AR (hosts lane 4, 2026-11-30): Downtown Springdale Alliance (handle downtownspringdale on its site but only a one-time Holiday Market, no recurring market), Mill Street Market (domain for sale, defunct), Springdale Farmers Market and Core Brewing (no own site or vendor evidence), Ozark Beer Co and Natural State Beer Co (Rogers, wrong city), NWA Makers (Fayetteville fairgrounds, wrong city), NWA Holiday Market and Ozark Regional Arts & Crafts (annual convention-center shows); no feed found (NWA Democrat-Gazette Arc RSS 404, NWA Business Journal feed 404; Fayetteville Flyer covers the metro)
- Waukegan, IL (hosts lane 4, 2026-11-30): Waterfront Market On The Rocks at Waukegan Harbor (select Saturdays July to September 2026 per a Visit Lake County listing, no organizer site found), Waukegan Farmers Market, ArtWauk, Waukegan Main Street and Genesee Theatre (directories and a coming-soon page only), Nightshade and Dark's Pandemonium Brewing (food trucks only), Waukegan Public Library artisan market (one-off 2024); no feed found (Daily Herald 403, Patch Waukegan 404; Chicago metro feeds cover it)
- Bloomington, MN (hosts lane 4, 2026-11-30): Bloomington Farmers Market (city-run on bloomingtonmn.gov), Bloomington Center for the Arts and Mall of America (no vendor markets), brewery craft markets found (Insight, Modist) are in Minneapolis; no feed found (Sun Current feed empty, Southwest News Media search RSS is HTML, Patch Bloomington 404; Racket covers the metro)
- Kennewick, WA (hosts lane 4, 2026-11-30): Public Market at Columbia River Warehouse / Kennewick Farmers Market (publicmarketcrw.com redirects to Facebook), Historic Downtown Kennewick Partnership (handle downtownkennewick but its calendar lists festivals and parades only, no vendor evidence), Columbia Gardens Wine & Artisan Village (portofkennewick.org lists tasting rooms and addresses but no events page or Instagram), Summer Saturdays Night Market (Visit Tri-Cities listing 404), Sip & Shop and Autumn Artisan Market at Magnolia Studios (third-party listings only); no feed found (Tri-City Herald refused, Tri-Cities Area Journal of Business feed 404, NBC Right Now search RSS 429, Visit Tri-Cities events feed 404)
- Warner Robins, GA (hosts lane 4, 2026-11-30): International City Farmers Market (internationalcityfm.org does not resolve, Facebook-based), Fountain Park, The Shoppes and Houston County markets (no vendor evidence on an own site), Brownbrook Market vendor events (Jotform only, at the Houston County Galleria in Centerville); no feed found (Houston Home Journal certificate error; 13WMAZ in Macon covers the area)
- Gastonia, NC (hosts lane 4, 2026-11-30): Gastonia Farmers Market (city-run, only the city's general Instagram on gastonianc.gov), Durty Bull Brewing (own site shows no vendor markets, markets on Eventeny only), Loray Mill (wedding venue), Keepsake and Cavendish breweries (craft nights only), Folk & Fable Artisan Market (gogastonnc.org page 404), Gather n Give Market at Hampton Homestead Farm (eventcreate listing only), church and holiday craft fairs (one-offs); no feed found (Gaston Gazette refused fetches; Charlotte On The Cheap covers the metro)
- Auburn, WA (hosts lane 4, 2026-11-30): Auburn Farmers Market at Les Gove Park (city-run, Sundays June 7 to Sept 20, 2026, no own handle), Downtown Auburn Cooperative Association (handle destinationdowntownauburn but no markets on its site), Postmark Center for the Arts Holiday Art Market (annual, run by the city's arts program; postmarkart.org does not resolve), Emerald Downs and The Outlet Collection (no recurring vendor market found); feed only (Auburn Reporter)
- Layton, UT (hosts lane 4, 2026-11-30): Layton FEST at Layton Commons Park (city-run on laytoncityutah.gov), Layton Arts and Crafts Markets at Layton Hills Mall (fairsandfestivals.net listing only, organizer not named, no own site), Station Park and Davis County markets (nothing found); no feed found (Davis Journal feed is HTML, Davis Clipper 403, Standard-Examiner and Herald Journal search RSS HTML or 429; Salt Lake metro feeds cover it)
- Farmington Hills, MI (hosts lane 4, 2026-11-30): Farmington Farmers & Artisans Market (in Farmington, wrong city, and city-run), Michigan Makers Market at The Hawk and the Costick Center holiday market (city events on fhgov.com, one-off juried shows), Odd Vessel Coffee Roasters pop-ups (Farmington, MarketSpread only); no feed found (Hometown Life refused fetches, Patch Farmington certificate error; Detroit metro feeds cover it)
- Auburn, AL (hosts lane 4, 2026-11-30): The Market at Ag Heritage Park (Auburn University market, Thursdays May 21 to Aug 6, 2026, only the college-wide auburnag handle), Auburn CityMarket at Town Creek Park and SummerNight Art Walk (city-run on auburnal.gov), Rising Gardens Community Market (231 E Drake Ave, 2026 dates Apr 19 and May 17 with an ICS at sustain.auburn.edu/events/2026-04-19/?ical=1, but that is the university sustainability calendar, no own site and no Instagram confirmed on any page read; a search summary mentioned @rising.gardens, unverified), locAL Market (retail shop, no own site); no feed found (The Plainsman feed 404, Opelika-Auburn News redirects to a paywall host, eatdrinkauburn does not resolve)
- Castle Rock, CO (hosts lane 4, 2026-11-30): Downtown Castle Rock Alliance (handle dtcastlerock but no markets on its calendar), Festival Park Farmers Market (town-run), Douglas County Fairgrounds market (no own site, reported closed), Burly Brewing (events 404), Rockyard Brewing (no events page), Outlets at Castle Rock (Santa events only), Castle Rock Chamber Artfest and WineFest (annual), Mercantile by Farmgirl Foods (no site confirmed); no feed found (Castle Rock News-Press 429, Colorado Community Media 404; Denver metro feeds cover it)
- Brooklyn Park, MN (hosts lane 4, 2026-11-30): Brooklyn Park Farmers Market, Holiday Market and Summer at the Plaza (city-run), Shingle Creek Center Fair (aggregator listing), Forgotten Star Brewing (Fridley, wrong city), pop-up markets found were in Brooklyn Center; no feed found (CCX Media feed has zero items, Sun Post domain for sale; Racket covers the metro)
- Westland, MI (hosts lane 4, 2026-11-30): Westland Farmers and Artisans Market (city-run on cityofwestland.com), Westland Shopping Center (handle westlandcenter, Santa photos only), Winter Wonderland Craft Show and gem shows (annual one-offs); no feed found (Westland Patch 404, Hometown Life refuses fetches; Detroit metro feeds cover it)
- Jonesboro, AR (hosts lane 4, 2026-11-30): Downtown Jonesboro Alliance (handle downtownjonesboro but only the Christmas Parade and JoyFest on its site; Alive After Five Street Market on LocalHarvest only), Judd Hill Farmers Market (MarketSpread only), ASU Regional Farmers Market (no own site with a schedule), Native Brew Works (handle nativebrewworks, run club and trivia only), Gee Street Art and Craft Fair and Lit'L Bita Christmas (annual); feed only (KAIT 8; Jonesboro Sun 429, Jonesboro Right Now zero items, Visit Jonesboro feed is business listings)
- Cicero, IL (hosts lane 4, 2026-11-30): Cicero Farmers Market (town-run through Friends of the Park), town artisan weekends and Independence Park market (aggregator listings), Seguin Gardens Market (listing only), night market, mercado and makers market searches found nothing, Hawthorne Race Course no vendor events; no feed found (Cicero Independiente feed 404; Chicago metro feeds cover it)
- Johns Creek, GA (hosts lane 4, 2026-11-30): Six Bridges Brewing (markets on Eventeny, Instagram shared with the Milton taproom), Johns Creek Farmers Market at Newtown Park (city recreation-run), The Art Center (handle itstheartcenter, annual holiday pop-up only), Johns Creek Chamber Medlock Market (2016 to 2022 coverage only); no feed found (Appen Media returns HTML, Johns Creek Post empty; Atlanta metro feeds cover it)
- Lake Charles, LA (hosts lane 4, 2026-11-30): Charlestown Farmers Market, Meet Me at the Market, Downtown at Sundown and Spring Art Walk (city-run), Cash & Carry Farmers Market and LC Farm & Table Market (listings only), Crying Eagle Brewing (/events 404, brand-wide handle), Rikenjaks Brewing (music and trivia only), downtownlc.org (does not resolve), 1910 Art Space and Panorama Music House (no site found); feed only (American Press; KPLC works but mixes other stations, Visit Lake Charles feeds 404)
- Woodbury, MN (hosts lane 4, 2026-11-30): Woodbury Farmers Market (St. Paul Growers Association at Red Rock Elementary; the association's Woodbury page shows only a title and image, woodburymn.gov 403), Woodbury Lakes (403 to our fetcher, no market evidence in search), Woodbury craft shows (Holiday Boutique, Fall Bonanza, Spring Craft & Gift Show: listing sites only, seasonal), Third Act Brewery (domain guess did not resolve), The ParT Barn pop-up (Lake Elmo); feed only (Woodbury Magazine; Woodbury Bulletin SSL failure, Patch 404)
- Parma, OH (hosts lane 4, 2026-11-30): Stearns Homestead farmers market (sells only its own produce, honey and eggs; handle officialstearnsfarm), The Shoppes at Parma (no events or vendor markets), Parma Bazaar (MarketSpread only, address listed as Cleveland), Big Creek Handmade Fest and Seven Hills markets (Parma Heights and Seven Hills, wrong city), Schnitz Ale and German Central (Eventbrite-style listings only); feed only (Parma Observer; Cleveland Scene covers the metro)
- Bloomington, IL (hosts lane 4, 2026-11-30): Downtown Bloomington Association Farmers' Market (year-round Saturdays and a third-Saturday indoor market at Grossinger Motors Arena per search snippets, but downtownbloomington.org answers 403 Access Denied to our fetcher on every page, so no handle or schedule can be read), Keg Grove Brewing (handle keggrovebrewco shared with its Morris location, brewery parties only), White Oak Brewing (no usable content, annual makers market only), DESTIHL (Normal, wrong city), Visit BN events (no makers markets, no ICS); feed only (WGLT Local News; WGLT index.rss has zero items, Pantagraph behind a token wall)
- Plymouth, MN (hosts lane 4, 2026-11-30): Plymouth Farmers Market, Plymouth Artisan Market, Hilde Performance Center and Plymouth Creek Center (city-run on plymouthmn.gov, page 403, no market handle), Luce Line Brewing (site 403 to our fetcher; a 2025 Mother's Day vendor event with 16 vendors appears in search snippets only, handle unconfirmed); feed only (Plymouth Magazine; Sun Sailor 429)
- Rochester Hills, MI (hosts lane 4, 2026-11-30): Rochester Farmers Market, the downtown Makers Market and Kris Kringle Market (Rochester, wrong city), The Village of Rochester Hills (handle thevillageofrochesterhills, holiday and family events only), Yates Cider Mill (rotating weekend food vendors in September and October only, Instagram shared with the Lake Orion location), Meadow Brook Hall (Rochester address, no market events), Rochester Mills (Rochester); feed only (Rochester Media)
- Schaumburg, IL (hosts lane 4, 2026-11-30): Schaumburg Farmers Market (village-run), Township Treasures (township account, first annual), Park District Holiday Market (first-time one-off), Prairie Arts Festival (annual), Woodfield Mall and Streets of Woodfield (sites would not load or do not resolve, no vendor market in search), Trickster Cultural Center (DNS failure), Schaumburg Boomers (events page missing), Mikerphone Brewing sip and shop (Elk Grove Village, wrong city), Olde Schaumburg Centre market (listing only); no feed found (Patch 404, Daily Herald 403, Journal & Topics has no Schaumburg items; Chicago metro feeds cover it)
- Southfield, MI (hosts lane 4, 2026-11-30): Southfield Farmers Market (city-run), Potters Market at the Southfield Pavilion (annual), Made in Michigan festival (Downriver, wrong city), Lathrup Village Makers Mile (wrong city), a mobile coffee vendor on MarketSpread; no feed found (Patch 404; Detroit metro feeds and C&G Newspapers cover it)
- Hammond, IN (hosts lane 4, 2026-11-30): Farmed & Forged Market at Dan Rabin Plaza (run by the Hammond Development Corporation with The Collective, a multi-city organizer whose page renders by script and shows no schedule, handle or address to our reader), Downtown Hammond Farmers Market (MarketSpread 2024 only), 18th Street Brewery Hammond (music and trivia, brand-wide Instagram), Foreign Local Brewery (no vendor evidence), 106 Night Market (student event, no site), Civic Center flea markets (city parks); no feed found (nwi.life 404, NWI Times token wall, Lakeshore Public Media feed has zero items, Patch 404; Chicago metro feeds cover it)
- Rock Hill, SC (hosts lane 4, 2026-11-30): Old Town Market at Fountain Park (run through the city tourism bureau whose only Instagram is visitrockhillsc; its page answers 404), Hoppin' Rock Hill (certificate mismatch; its Hops and Shops market is an Eventeny event by an Indian Trail organizer), Legal Remedy Brewing (no vendor markets or Instagram on its site), Slow Play Brewing and Knowledge Perk (events pages 404), The Pour Market and The Mercantile (no own site), ChristmasVille and The Anchor Vendor Market (annual or no site); no feed found (Rock Hill Herald token wall, CN2 certificate error, Visit Rock Hill feed stale; Charlotte On The Cheap covers the metro)
- Blaine, MN (hosts lane 4, 2026-11-30): Blaine Farmers & Artisans Market and Blaine Indoor Farmers Market (city parks and recreation, a locable.com sign-up form only), Anoka County Growers market at a church (no own site), Invictus Brewing (domain parked, brewery reported closing), Mingle and Jingle, Spring Fling and fall craft fairs (one-offs at the high school and churches), National Sports Center (no vendor events found); no feed found (ABC Newspapers 429; Racket covers the metro)
- Gulfport, MS (hosts lane 4, 2026-11-30): Creek and Craft monthly market at Bayou View Park and the Wednesday depot farmers market (known from WLOX stories only, no organizer site), Downtown Gulfport Main Street (Mistletoe & Main Street, Gumbo Fest, Harbor Lights only; Facebook-only social link), Chandeleur Brewing (trivia and specials only), Mississippi Aquarium (educational events only), The Beach Market and Fall Makers Market (tourism listing 404, one-off 2024), Gulfport Premium Outlets, Fishbone Alley, Parlour on Lorraine (nothing on an own site); feed only (WLOX; Sun Herald token wall)
- Bayonne, NJ (hosts lane 4, 2026-11-30): Bayonne Farmers' Market (city and UEZ run, announced on bayonnenj.org), Hometown Fair (annual), Bayonne Public Library Halloween market (one-off, government), Bergen Point Boutique pop-ups (no site), 8th Street Station and Bayonne Crossing (no vendor calendar found); feed only (Hudson Reporter, which covers Hudson County; TAPinto 403)
- Johnson City, TN (hosts lane 4, 2026-11-30): Johnson City Farmers Market (jcfarmersmarket.com does not resolve, tourism listings only), Yee-Haw Brewing Johnson City (handle yeehawjc, no events), Johnson City Brewing (handle johnsoncitybrewing, markets on the tourism site only), Connect Downtown Johnson City (handle downtownjctn, tree lighting and Candy Land Christmas only), Visit Johnson City listings (Medieval Nights makers market page 404, Holiday Market at Founders Park annual, Fischman Gallery pop-up one day), Mill Spring Makers Faire and Made Around Here Market (Jonesborough, wrong city), JRH Brewing (placeholder page), Willow Tree Coffeehouse (events 404), The Mall at Johnson City (does not resolve); feed only (WJHL)
- Framingham, MA (hosts lane 4, 2026-11-30): Framingham Farmers Market at Centre Common (city-run on framinghamma.gov), Downtown Framingham Inc (handle dtframinghaminc and a working ICS at downtownframinghaminc.org/events/list/?ical=1, but one non-market event; its Public Market Series at Springdale Barrel Room appears only in undated or 2019 listings), Jack's Abby German Christmas Market (annual, Dec 10-13, 2026), Exhibit 'A' Brewing (moved to Williamsburg), Mill Contemporary Art holiday pop-up and Rotary and Humane Society craft fairs (annual), Amazing Things Arts Center (events 404); no feed found (Framingham Source 403, Patch 404; Boston metro feeds cover it)
- St. Cloud, MN (hosts lane 4, 2026-11-30): Granite City Bizarre Bazaar (makers-only craft and pop-culture market series at St. Cloud venues with its own site, Small Business Saturday Nov 28 and Dec 12, 2026 at Iron Street Distillery, but the site links only Facebook and search found no Instagram handle), Beaver Island Brewing (handle beaverislandbrew, no vendor markets), Iron Street Distillery (handle ironstreetdistillery, events schedule loads by script, the Bizarre Bazaar markets are the organizer's), Pantown Brewing (no readable events), St. Cloud Area Farmers Market (domain redirects to a hotel site), Makers' Market at The Regency (one-day annual, listings only), Downtown Council (disbanded) and Downtown Alliance (chamber calendar); feed only (WJON)
- Mount Vernon, NY (hosts lane 4, 2026-11-30): McCutcheon-Mount Vernon farmers market (MarketSpread and USDA listings only), MCFLY Fest and a library wellness fair (one-offs), 914 PopUps and Make Your Market (other Westchester towns); no makers market, brewery, coffee shop, BID or arts council with vendor events found; no feed found (Daily Voice Mount Vernon is the site-wide feed; Daily Voice Yonkers covers Westchester)
- East Orange, NJ (hosts lane 4, 2026-11-30): farmers market at City Hall Plaza (city-run), East Orange Producers Market (directory listing only), Montclair Brewery (Montclair), Newark markets (wrong city), Brick Church Plaza (no vendor events found); no feed found (Essex News Daily redirects to a 404; NYC metro feeds cover it)
- Dothan, AL (hosts lane 4, 2026-11-30): Folklore Brewing & Meadery (handle folklorebrewingdothan, one Fall Craft Fest on its events page, no vendor wording), Wiregrass Museum of Art (annual Winter Artists Market), Art in Public Places (handle art_in_public_places on artinpublicplaces.art, runs the monthly First Friday Art Night where businesses host artist pop-ups, but its own site shows no schedule and the dates are only on visitdothan.com), Poplar Head Farmers Market and Downtown Dothan Redevelopment Authority (no readable site), Landmark Park and the Botanical Gardens (workshops only), Market at Dothan (online), Bells Gallery and The Porch on 231 holiday markets (one-offs); feed only (WDHN; WTVY also works)
- Waukesha, WI (hosts lane 4, 2026-11-30): Waukesha Farmers' Market (70+ vendors Saturdays May to October at Riverfront Plaza per Travel Wisconsin, but waukeshafarmersmarket.com answers HTTP 520 to our fetcher, so nothing could be read from the host), Downtown Waukesha (handle downtownwaukesha, run from City Hall, no vendor events), Raised Grain Brewing (calendar unreadable, pop-up beer gardens in county parks only), Cafe De Arts (events 404), Waukesha County Museum (one Holiday Crafternoon), Burlap & Lace and Roost Mercantile (permanent vendor shops), Expo Center craft fairs and Mama D's in Wales (off-site); no feed found (Patch 404, waukeshanow redirects to jsonline; Milwaukee metro feeds cover it)
- Jacksonville, NC (hosts lane 4, 2026-11-30): Onslow County Farmers Market (county-run), Sturgeon City (classes), The Clove Hitch Beer Co (handle theclovehitchbeerco, annual Oktoberfest with 20+ vendors but no recurring vendor schedule), Antique 2 Chic Vendor Market (bad TLS certificate, Facebook event only), Winterfest Artisan Market (city-run annual); feed only (Visit Jacksonville NC events calendar; WITN is HTML, WCTI 400)
- Passaic, NJ (hosts lane 4, 2026-11-30): City Green Veggie Mobile at City Hall (nonprofit mobile produce market, Fridays June to November, no market site), makers market, pop-up, vendor fair, night market, Main Avenue and BID searches found only Eventbrite pages and markets in other towns; no feed found (Paterson Times covers the area)
- Conway, AR (hosts lane 4, 2026-11-30): Conway Art Walk and Conway Downtown Partnership (chamber pages with the chamber's conwayarkansas Instagram, no recurring markets), Downtown Conway Farmers & Crafts Market at 718 Parkway (listings only), Visit Conway events (HTML calendar of one-off holiday markets, tourism account), Hendrix Village market (2023 only), Blue Canoe Brewing (no vendor evidence), Village at Pickles Gap (annual pop-up, social links only), Bella Rustina Modern Vintage Market (Expo Center, organizer site not found), Night Owl Vendor Market (Cabot); no feed found (Log Cabin Democrat token wall; THV11 and KARK are Little Rock metro news, Arkansas Times covers it)
- Shawnee, KS (hosts lane 4, 2026-11-30): Moonlight Market, Shawnee Farmers Market, April Showers and Holiday Treasures (city-run), downtownshawnee.org (does not resolve), Transport Brewery (pages render near-empty, no Instagram link), Servaes Brewing (domain dead), Old Shawnee Days and the Friends of Shawnee Town craft fair (annual), vintage market found is in Mission; feed only (Johnson County Post; Shawnee Mission Post refused)
- Schenectady, NY (hosts lane 4, 2026-11-30): Schenectady Greenmarket (Sundays year round, indoors at Proctors Dec 6 to Apr 4, 60+ vendors with crafts, but schenectadygreenmarket.com's robots.txt disallows our agent), Downtown Schenectady Improvement Corporation (handle downtown_schenectady, events page is an empty calendar placeholder), Frog Alley Brewing (handle frogalleybrewing, one-time 2024 Winter Village vendor market), Mad Jack Brewing, Proctors, Electric City flea and makers searches, Jay St Collective (shop on social only), Mohawk Harbor (concerts); feed only (NEWS10, listed under Albany; Daily Gazette and Spotlight feeds 404)
- Greenwood, IN (hosts lane 4, 2026-11-30): Greenwood Farmers Market (city-run, page 403), Restore Old Town Greenwood (handle rotgreenwood on otginc.org, Final Friday photo and an Arts in Old Town artisan application but the events calendar is template placeholder text on two reads), Southside Art League (no markets, Facebook only), Take Root Country Store and Greenwood Happy Haunts (vendor events on listing sites only, no own site), SmockTown Brewery, Strange Brew, Planetary Brewing, MashCraft (no vendor evidence; Greenwood Brewing hits are Phoenix); feed only (Daily Journal)

#### Skipped, and why (hosts lane 4)
- Clifton Farmers Market and Downtown Clifton Farmers Market (Clifton, NJ): only LocalHarvest, Macaroni Kid and listing pages, no own site found; Botany Village search found nothing with a site of its own
- TAPinto Clifton and Patch Clifton feeds (Clifton, NJ): TAPinto 403, Patch rss.xml 404; NYC metro feeds cover it
- Lawton Farmers Market (Lawton, OK): real year-round Saturday market at 77 SW 4th St, but swokgrowers.org does not resolve and the market is otherwise Facebook-only; Open Streets Lawton and downtown vendor events run through Google Forms and Jotform only
- KLAW 101 feed (Lawton, OK): valid RSS but country radio and entertainment news, not events; not written
- Essex Art Center artisan market (Lawrence, MA): home page shows no vendor or market information (handle essexartcenter), only an undated third-party listing of a December artisan market; Everett Mills: no results
- Groundwork Lawrence Friday market (Lawrence, MA): wrong city, Methuen (Nevins Memorial Library)
- Eagle-Tribune feed (Lawrence, MA): 429
- Troy Farmers Market (Troy, MI): city-run on troymi.gov, food-only, no own site or handle; Troy Historic Village, Somerset Collection, breweries: no recurring vendor events on any own site; troymarket.org is Troy, NY
- Downtown Springdale Alliance (Springdale, AR): handle downtownspringdale on downtownspringdale.org but its events page lists only a one-time Holiday Market (Nov 21) at the tree lighting, no recurring market; Mill Street Market: millstmarket.com redirects to a for-sale page, defunct; Springdale Farmers Market and Core Brewing: no own site or vendor evidence
- Frederick City Market own site (Frederick, MD): frederickcitymarket.com fails its TLS certificate check; covered by the Downtown Frederick Partnership row
- Frederick News-Post and Patch Frederick feeds (Frederick, MD): 429 and 404
- Attaboy Barrel House, Frederick MADE, Field Fresh Farmers Market, Maryland Craft Beer Festival (Frederick, MD): 2022 listings or one-off events in search snippets only on the first pass
- Five Points Franklin Market, Franklin Makers Market, Thursday Market at The Harpeth (Franklin, TN): visitfranklin.com 403 and no organizer site found; the Makers Market page on the DFA calendar is a single 2024 date
- Williamson Herald, Williamson Source and Visit Franklin feeds (Franklin, TN): 404, 403, 403
- Danbury News-Times and Patch Danbury feeds (Danbury, CT): 404; Bridgeport and Stamford Daily Voice cover the area
- Ogden Downtown Alliance events page (Ogden, UT): ogdendowntown.com/events/ 404; the Alliance is on the list through Farmers Market Ogden
- Harvest Moon Celebration, Arts After Dark at Dumke Arts Plaza, Makers at The Monarch (Ogden, UT): annual festival, a 2021 listing, or no own site confirmed on the first pass
- Standard-Examiner feed (Ogden, UT): search RSS URLs return HTML
- Waukegan Farmers Market, ArtWauk, Waukegan Main Street, Genesee Theatre (Waukegan, IL): no market with an own site (directories and a coming-soon page only); Waterfront Market on the Rocks is listed only on Visit Lake County and fairsandfestivals.net; the library's Kris Kringle artisan market page is 404 and annual
- Bloomington Farmers Market (Bloomington, MN): city-run on bloomingtonmn.gov; Bloomington Center for the Arts and Mall of America show no vendor markets; Sun Current feed returned no content
- Lincoln Park Farmers Market (Duluth, MN): Thursday market run by Community Action Duluth with no market site, only third-party calendars
- Duluth Studio Market, Makers Mercantile, Hillside Makers Market (Duluth, MN): Studio Market site is a launching-soon placeholder; Makers Mercantile page shows no vendor or pop-up information; Hillside listing old; Perfect Duluth Day maker markets page 403
- Duluth News Tribune feed (Duluth, MN): /arc/outboundfeeds/rss/ 404
- Downtown Partners Sioux City (Sioux City, IA): events page lists dated events but no maker market or pop-up series, no ICS
- Sioux City Journal feed (Sioux City, IA): search RSS redirects to a paywall host
- Public Market at Columbia River Warehouse / Kennewick Farmers Market (Kennewick, WA): publicmarketcrw.com redirects to Facebook, no own site
- Historic Downtown Kennewick Partnership (Kennewick, WA): handle downtownkennewick on historickennewick.org but /dwtncalendar lists festivals and parades only, no vendor or market evidence; the farmers market moved to the public market after 2022
- Tri-City Herald feed (Kennewick, WA): fetch refused
- Downtown Medford Association (Medford, OR): markets page only lists the Rogue Valley Growers & Crafters Thursday market, calendar did not load; Common Block Brewing: no vendor market found
- Jefferson Public Radio feed (Medford, OR): valid RSS with 0 items; Ashland.news feed: robots.txt disallows our agent
- International City Farmers Market (Warner Robins, GA): internationalcityfm.org does not resolve, Facebook-based; Fountain Park, The Shoppes, Houston County markets: no vendor evidence on an own site; 13WMAZ (Macon) already covers the metro
- South Jordan Farmers Market at Bingham Creek Regional Park (South Jordan, UT): city-run (sjc.utah.gov), no own site or handle seen; The District: only apartment-blog mentions
- Gastonia Farmers Market (Gastonia, NC): city-run, gastonianc.gov page shows only the city's general Instagram
- Durty Bull Brewing (Gastonia, NC): own site shows no vendor markets, only music bingo; vendor markets seen only on Eventeny; Loray Mill is a wedding venue; Keepsake and Cavendish breweries show craft nights only
- Gaston Gazette feed (Gastonia, NC): fetch refused
- Auburn Farmers Market at Les Gove Park (Auburn, WA): city-run, Sundays June 7 to Sept 20, 2026, only city GovDelivery listings, no own handle
- Downtown Auburn Cooperative Association (Auburn, WA): handle destinationdowntownauburn on downtownauburncooperative.org but it lists Family Fun Day, Giving Wreaths and the Veterans Day Parade only, no markets; Emerald Downs: no recurring vendor pop-ups found
- newrochellegrandmarket.com (New Rochelle, NY): TLS error; the BID's own pages were used
- Garden City Center events page and Pawtuxet Village Farmers Market (Cranston, RI): the center's site was not read on the first pass (market covered by RI Night Market); Pawtuxet market appears only in a 2025 RI DEM PDF, no own site
- Cranston Herald and Patch Cranston feeds (Cranston, RI): 429 and 404
- Layton FEST at Layton Commons Park (Layton, UT): city-run (laytoncityutah.gov), no own handle; Station Park and Davis County markets: nothing found
- Davis Journal and Davis Clipper feeds (Layton, UT): HTML and 403
- Farmington Farmers & Artisans Market (Farmington Hills, MI): wrong city, Farmington (city-run, Grand River Ave)
- Michigan Makers Market at The Hawk (Farmington Hills, MI): one-off juried show run by the city's Cultural Arts Division (Oct 17, 2026), no own site; Patch Farmington feed failed on a certificate error
- Queen Creek Olive Mill (Queen Creek, AZ): handle queencreekolivemill on its site but the events calendar shows live music only, no vendor market
- Reese Family Farmers Market (Queen Creek, AZ): LocalHarvest listing only; Queen Creek Independent and SanTan Sun feeds 404
- The Market at Ag Heritage Park (Auburn, AL): Auburn University College of Agriculture market (Thursdays 3-6pm, May 21 to Aug 6, 2026, 580-B S. Donahue Dr.) whose only handle is the college-wide auburnag account, so no row
- Auburn CityMarket at Town Creek Park and SummerNight Art Walk (Auburn, AL): city-run on auburnal.gov, no own handle; Opelika-Auburn News feed redirects to a paywall host; eatdrinkauburn did not resolve
- Duluth Farmers Market (Duluth, MN): duluthfarmersmarket.com read (Wednesdays 2-5pm and Saturdays 8am-noon, May to October, 1324 E 3rd St, 14 member vendors) but the site shows only instagram.com/p/ post links and no profile handle, and a web search found none; duluthfarmersmarket.org does not resolve; no row
- Hoops Brewing (Duluth, MN): site says the taproom closed after Feb 23; Earth Rider Makers Market: Superior, WI, wrong city
- Schnepf Farms (Queen Creek, AZ): hosts the Queen Creek Family Market (own row) but shows no Instagram link on schnepffarms.com and search found no handle; its /events/?ical=1 answers an empty body; no row of its own
- Vintage & Vino (Queen Creek, AZ): vintageandvino.com returned an empty page
- Roosters, UTOG and Talisman breweries, Union Station (Ogden, UT): only search snippets about the annual Ogden Beer Fest, no vendor calendars
- Marto Brewing, Jackson Street Brewing, Sioux City Art Center (Sioux City, IA): no recurring vendor events on own sites; ArtSplash is annual
- Walkabout, Opposition and Portal breweries, Great American Beer Hall winter market (Medford, OR): no organizer sites found in search
- Spicket River Brewery (Lawrence, MA): no vendor evidence found
- CityCenter Danbury (Danbury, CT): handle citycenterdanbury on citycenterdanbury.com but its events page shows only holiday decorations and a winter festival and links the farmers market already listed; Charter Oak Brewing: no market evidence
- Buttonwoods Brewery (Cranston, RI): own site now gives 50 Sims Ave, Providence, wrong city; Garden City Center events page: happy hours, Santa and a run club, no vendor evidence, only the brand account gardencitycenter
- Frederick MADE (Frederick, MD): handle shopfrederickmade on frederickmade.com but the site shows only in-store workshops; Attaboy Barrel House: wedding and private events only; Frederick Magazine feed redirects to frederickmagazine.com/feed/ which is 404
- Williamson Home Page feed (Franklin, TN): redirects to williamsonscene.com/feed/, 429; visitfranklin.com events: 403
- New Rochelle Council on the Arts (New Rochelle, NY): handle newrochellecouncilonthearts on newrochellearts.org but its ArtsFest Makers Market is an annual October one-off; Wolf & Warrior Brewing: White Plains, wrong city
- Clifton and South Jordan second pass (NJ, UT): not reached in the second pass; first-pass skips stand
- Apponaug Brewing (Warwick, RI): apponaugbrewery.com does not resolve; a Sip & Shop appears only on an aggregator
- Conimicut Village Community Market and Goddard Memorial Park RI Grown market (Warwick, RI): Farm Fresh RI and DEM listings only, no organizer site; Goddard is state-run; Pawtuxet Village Farmers Market is in Cranston
- Warwick Center for the Arts (Warwick, RI): events page 404, no market found; Proclamation Brewing (298 Kilvert St): own site lists sports watch events only, the female makers market appears on aggregators only (handle proclamationbrewing unused); Love Local Holiday Market is Warwick, NY
- Warwick Beacon feed (Warwick, RI): 429; Warwick Post written instead
- Downtown Castle Rock Alliance (Castle Rock, CO): handle dtcastlerock on downtowncastlerock.com but its calendar lists Jazz in the Park and carriage rides, no markets; Festival Park Farmers Market is town-run; Douglas County Fairgrounds market has no own site and one source says it closed
- Burly Brewing, Rockyard Brewing, Outlets at Castle Rock, Castle Rock Chamber festivals, Mercantile by Farmgirl Foods (Castle Rock, CO): events page 404, no events or Instagram on the brewery page, Santa events only (handle outletscr), annual Artfest and WineFest, no site confirmed
- Castle Rock News-Press and Colorado Community Media feeds (Castle Rock, CO): 429 and 404; Denver metro feeds cover it
- Brooklyn Park Farmers Market, city Holiday Market, Summer at the Plaza (Brooklyn Park, MN): city-run; Shingle Creek Center Fair is an aggregator listing; Forgotten Star Brewing is in Fridley; pop-up markets found were in Brooklyn Center
- CCX Media and Sun Post feeds (Brooklyn Park, MN): XML with zero items; domain for sale
- Westland Farmers and Artisans Market (Westland, MI): city-run on cityofwestland.com; Westland Shopping Center (handle westlandcenter) lists Santa photos only; Winter Wonderland Craft Show and gem shows are annual one-offs
- Westland Patch feed (Westland, MI): 404; Detroit metro feeds cover it
- Downtown Jonesboro Alliance (Jonesboro, AR): handle downtownjonesboro on downtownjonesboro.com but its pages show only the Christmas Parade and JoyFest; Alive After Five Street Market appears only on LocalHarvest; Judd Hill Farmers Market is MarketSpread only; ASU Regional Farmers Market has no own site with a schedule
- Native Brew Works (Jonesboro, AR): handle nativebrewworks but its events page lists run club, trivia and a tree lighting, no vendor markets; Gee Street Art and Craft Fair, Lit'L Bita Christmas, Brewing HOPE Coffee Festival are annual or have no site
- Jonesboro Sun, Jonesboro Right Now and Visit Jonesboro feeds (Jonesboro, AR): 429, zero items, and a feed of business listings (not written); KAIT 8 written instead
- Cicero Farmers Market, town artisan weekends, Independence Park and Seguin Gardens markets (Cicero, IL): town-run or aggregator listings only, no own site; night market, mercado and makers market searches found nothing; Cicero Independiente feed 404
- Six Bridges Brewing (Johns Creek, GA): own events page lists trivia, bingo and darts; its markets are on Eventeny and its Instagram is the brand-wide account shared with the Milton taproom; Johns Creek Farmers Market at Newtown Park is city recreation-run
- The Art Center (formerly Johns Creek Arts Center; handle itstheartcenter) and Johns Creek Chamber Medlock Market (Johns Creek, GA): an annual holiday pop-up and 2016 to 2022 coverage only
- Appen Media, Johns Creek Post feeds (Johns Creek, GA): HTML and empty; Atlanta metro feeds cover it
- Charlestown Farmers Market, Meet Me at the Market, Downtown at Sundown, Spring Art Walk (Lake Charles, LA): city-run (Historic City Hall / Cultural Affairs); Cash & Carry Farmers Market and LC Farm & Table Market: third-party listings only
- Crying Eagle Brewing and Rikenjaks Brewing (Lake Charles, LA): /events 404 and brand-wide handle; music, trivia and brunch only (handle rikenjaksbrewing); downtownlc.org does not resolve; 1910 Art Space and Panorama Music House have no site found
- Visit Lake Charles feeds (Lake Charles, LA): 404; KPLC 7 Arc feed works but mixes other Gray stations' stories, so American Press was written instead
- Loveland Farmers Market at Fairgrounds Park (Loveland, CO): City of Loveland run; Verboten Brewing, The Foundry and Valentine Flea domains do not resolve; Loveland Aleworks and Grimm Brothers returned an age gate or no content; NOCO Style Holiday Market and Vintage Market Days are a one-off and a franchise
- Loveland Reporter-Herald feed (Loveland, CO): fetch refused; BizWest works but is business news, not written
- Woodbury Farmers Market (Woodbury, MN): run by the St. Paul Growers Association at Red Rock Elementary, no own site found, woodburymn.gov 403; Woodbury Lakes, CityPlace and brewery calendars: nothing found on the first pass
- Lynchburg Market (Lynchburg, VA): lyhmarket.com does not resolve (handle lyhmkt seen only in a snippet); Academy Center of the Arts: working ICS at academycenter.org/events/?ical=1 but only an annual Holiday Makers Market and a one-off flea market, general arts-center handle; lynchburgfarmersmarket.com returned an empty page; Hill City Handmade and Chippy Hippie appear on listings only
- Cardinal News feed (Lynchburg, VA): valid RSS but statewide news, not written; Lynchburg Living written instead
- Bloomington Community Farmers' Market and Winter Market (Bloomington, IN): city-run on bloomington.in.gov; People's Market: no own site confirmed; Upland and Fountain Square Mall: no vendor market found
- Main Street Square (Rapid City, SD): visitrapidcity.com page shows about 150 events a year (Fruhlingsfest street market May 30, 2026, Winter Market Nov 28, 2026) and a vendor application, but its only Instagram link is the tourism bureau's visitrapidcity, so no row pending a handle of its own
- Hay Camp Brewing, Lost Cabin Beer Co, Art Alley, Rushmore Mall (Rapid City, SD): no vendor or pop-up calendars on own sites; NewsCenter1 feeds 404
- Flint Handmade (Flint, MI): handle flinthandmade on flinthandmade.org but the site lists no dates and its events link goes to Facebook; its craft markets run inside the Flint Farmers' Market, which carries them
- Flint Beat feed (Flint, MI): 403; East Village Magazine written instead
- Bonn Place Brewing, Downtown Bethlehem Association, Rose Garden Farmers Market (Bethlehem, PA): not verified on own sites on the first pass; Lehigh Valley Live feed blocked
- Parma, OH first pass: nothing found; see the second pass
- Downtown Bloomington Association Farmers' Market (Bloomington, IL): downtownbloomington.org answers 403 to our fetcher (Access Denied) so no handle or schedule can be read from the site; search snippets show a year-round Saturday market and a third-Saturday indoor market at Grossinger Motors Arena; visitbn.org event page 404
- Keg Grove and White Oak breweries (Bloomington, IL): no vendor calendar found; WGLT index.rss has 0 items and arts-culture.rss is 404
- SKY Farmers Market (Bowling Green, KY): skyfarmersmarket.com does not resolve; Bowling Green Farmers Market (1751 Scottsville Rd) is Facebook-only per the tourism bureau; White Squirrel Brewery, Fountain Square and Circus Square Park: no vendor calendar on an own site; Bowling Green Gallery Weekend is on Eventbrite only
- Metro Health Farm Market at UM Health-West (Wyoming, MI): hospital-run, its page fetches returned 404, no own handle confirmed; TwoGuys Brewing, Kitzingen Brewery, 28 West: no vendor evidence
- Plymouth Farmers Market (Plymouth, MN): city-run, page 403, no market handle; Luce Line Brewing: no vendor market evidence and no reachable site on the first pass
- Rochester Farmers Market and the downtown Makers Market (Rochester Hills, MI): in Rochester, wrong city; The Village of Rochester Hills (handle thevillageofrochesterhills) lists holiday and family events only, a pop-up store in 2024 on third-party listings only; Rochester Mills is in Rochester
- Mableton Farmers Market (Mableton, GA): the Mableton Improvement Coalition's page says it was cancelled for 2023 and is seeking a manager; EPIC Farmers Market at Riverside EpiCenter and Mable House Arts Center markets: a single listing and nothing found
- Lakeville Farmers Market at the Lakeville Area Arts Center (Lakeville, MN): city-run, no own site or handle; Lakeville Brewing, Red Hand Brewing, Little Lake Brewing: no vendor or pop-up calendar found
- Missoula Farmers Market (Missoula, MT): missoulafarmersmarket.com refused connections to our fetcher twice on 2026-11-30 and the handle missoulafarmersmarket was only in a search snippet with the facts from Destination Missoula, so no row this lane
- Missoula Valley Winter Market (Missoula, MT): own site read (Saturdays Nov 14 to Mar 27 at Southgate Mall) but no Instagram handle on the page on the first pass
- Draught Works, Imagine Nation, Great Burn, Bayern, KettleHouse (Missoula, MT): annual holiday pop-ups or one-off markets in snippets only; Make it Missoula feed fails its TLS check
- Downtown Racine Corporation / Racine HayMarket (Racine, WI): racinedowntown.com has a working Events Calendar ICS (/?ical=1, 30 events) and HayMarket (every other Thursday 4-7pm at Monument Square, local vendors and makers) but no Instagram link on the site and none found by search on the first pass
- Racine HarborMarket, Littleport Brewing, Racine Arts Council, Racine Zoo (Racine, WI): HarborMarket became HayMarket; nothing found for the others; Franksville Night Market is outside the city
- Rose Garden Farmers Market (Bethlehem, PA): Mount Airy Neighborhood Association site (mana18018.org) lists Saturdays May 23 to Oct 10, 2026, 9am-1pm with vendors, crafters and food trucks, but links only Facebook and search found no Instagram handle; no row
- Bonn Place Brewing (Bethlehem, PA): handle bonnplace on its site (310 Taylor St) but the events page shows one pop-up (Dec 12, 2026) and music nights; Downtown Bethlehem Association site answers 500; southsidebethlehem.org does not resolve; Bethlehem Vintage & Harvest Market is once a year; Saucon Source feed works but covers the Saucon Valley, not Bethlehem, so it was not written
- Downtown Racine Corporation (Racine, WI): second search for the handle (Downtown Racine Corporation instagram, Racine HayMarket instagram) found none; working ICS at racinedowntown.com/events/?ical=1 noted for a later lane; Littleport Brewing domain does not resolve; Racine Arts Council, RAM, Uncorkt not reached
- Main Street Square (Rapid City, SD): second search found no handle of its own (mainstreetsquarerc.com does not resolve); Lost Cabin Beer Co not reached; Rapid City Journal and KOTA feeds return a token wall and HTML, Black Hills Pioneer feed redirects to an unrelated host
- Missoula Valley Winter Market (Missoula, MT): second pass confirmed the site shows no Instagram link and search snippets give no handle; no row. Missoula Farmers Market: handle missoulafarmersmarket appears in a Missoula Underground snippet but the market's own site refused every connection and the facts come from VisitMT, so no row this lane
- Zootown Arts Community Center, Imagine Nation Brewing, Western Cider (Missoula, MT): no market on the events page (handle zootownarts), taproom closed pending a license transfer, food trucks only (handle westerncider)
- Flint Handmade, Tenacity Brewing, Factory Two, Downtown Flint (Flint, MI): no dates on the site and events on Facebook (handle flinthandmade), no Instagram and no events page, workshops only (handle factorytwomakersflint), connection refused
- White Squirrel Brewery and Lost River Cave (Bowling Green, KY): no vendor or pop-up evidence on their sites (handles whitesquirrelbrewery, lostrivercave); downtown makers market organizers appear only on Eventbrite and listing sites; WKU Herald feed 410, Daily News feed is HTML
- Metro Health Farm Market at UM Health-West (Wyoming, MI): ended in 2026 in favor of Godwin Mercado per search; Rivertown Crossings is in Grandville; 28 West and Lamar Park not fetched
- Riverviews Artspace, Three Roads Brewing, Hill City Handmade, Blue Ridge Artisan Market (Lynchburg, VA): no market mention and no Instagram link; connection refused; annual, listings only
- Stearns Homestead, The Shoppes at Parma, Parma Bazaar (Parma, OH): see notFound
- Lakeville Brewing Co, Panorama of Progress, Lakeville Art Festival (Lakeville, MN): no events or vendor information on the site, annual festivals; Sun Thisweek feed 429
- South Cobb Arts Alliance and Taste of Mableton (Mableton, GA): artisan markets in Powder Springs and Marietta, annual event on Eventeny
- Luce Line Brewing (Plymouth, MN): see notFound; Yates Cider Mill and Meadow Brook Hall (Rochester Hills, MI): see notFound
- The Downtowners (Bismarck, ND): downtownbismarck.com has an Events Calendar ICS but the events page showed 0 events, Street Fair and Art & Wine Walk are annual, and no Instagram link on the home page; Capital Farmers Market, Urban Harvest, Mystical Market and the Christmas Big One craft fair: directory and craft-listing pages only; Dialectic brewery is in Mandan
- Bismarck Tribune and Prairie Public feeds (Bismarck, ND): token wall and 404; KFYR-TV written (regional)
- The Guild (Pawtucket, RI): handle guildri on its site but the events page is 404 and the home page shows no vendor markets (Field of Artisans and farmers market appear in third-party articles only); Foolproof Brewing: brand-wide handle, Brewtober Vendor Fair in a trade article only; Pawtucket Farmers Market, Moon Vibe Market, Field of Artisans: city-run or Providence events; Farm Fresh RI is already listed under Providence
- Valley Breeze, Patch Pawtucket and Pawtucket Times feeds (Pawtucket, RI): 404, 404, token wall
- Firetrucker Brewery (Ankeny, IA): handle firetruckerbrewery on firetrucker.com (716 SW 3rd Street) but its Sip & Shop craft show (Nov 28, 2026) appears only on a craft listing and the home page shows no vendor evidence on the first pass; The District at Prairie Trail: nothing on its site; no Ankeny feed found (Des Moines feeds cover it)
- Big Grove Brewery (Iowa City, IA): hosts the Public Space One Art Market (own row) but its Instagram is brand-wide across Des Moines and Cedar Rapids; Iowa City Farmers Market (city-run), Johnson County Market and South District Diversity Market (no own site)
- Downtown Evanston (Evanston, IL): handle downtownevanston on its site but the events pages loaded no content and the farmers market is city-run; Main-Dempster Mile: holiday promotions only, no Instagram link; Sketchbook Brewing: a Craft Market Gallery of 16 makers (821 Chicago Ave) but no dates and an Instagram shared with the Skokie taproom; Evanston Art Center Winter Arts & Craft Expo and Custer Street Fair: annual; Daily Northwestern feed 403
- Apex Underground Market (Apex, NC): monthly makers market of 30+ vendors at Sweetwater Town Center (2705 Lawnview Ln) with dated 2026 pages on makrs.com, but the organizer's Instagram @makrs is shared with its Raleigh, Durham, Cary, Wendell and RTP markets, so its posts cannot be pinned to Apex; no row
- Apex Downtown Business Association (Apex, NC): downtownapex.org does not resolve; Apex Night Market, Sweetwater Friday Nights and Market on the Park: Eventeny and listing sites only; Apex breweries and Common Grounds: no vendor markets found on the first pass; Patch Apex feed 404
- Scranton Tomorrow (Scranton, PA): handle scranton2morrow on its site but only annual events (Winter in the City, Electric City Classic, Deck the Downtown); Scranton Punk Rock Flea Market, Curiosities Craft Market, Buy Local Holiday Marketplace, Pink Room Night Market: Jotform applications only; marketplaceatsteamtown.com events page 404; WNEP feed is general news, not written
- New Britain Downtown District, Five Churches Brewing, New Britain Museum of American Art, Walnut Hill Market (New Britain, CT): no site with a vendor calendar found; Little Poland is an annual festival; Patch New Britain feed 404
- Hoppin' Rock Hill (Rock Hill, SC): vendor market run through Eventeny and the own site fails its certificate check; Legal Remedy Brewing: no vendor markets or Instagram on its site; The Pour Market: third-party listing only; Visit Rock Hill feed is stale attractions content
- Rogers Farmers Market on Champions Dr (Rogers, AR): directs to Facebook and Instagram only; downtownrogers.com returned no content; 4029tv feed is general news, not written
- Arlington Heights Park District market page (Arlington Heights, IL): a single 2024 event, park district Instagram brand-wide; Arlington Alfresco and Harmony Fest: village-run; Patch Arlington Heights feed 404
- Appleton Beer Factory (Appleton, WI): handle appletonbeerfactory but no vendor markets on its site (a Holiday Eclectic Market appears only on the tourism bureau's site); Fox Cities Magazine feed stale (2021), Fox 11 feed general news, foxcities.org feed empty
- Hamilton Town Center (Noblesville, IN): domain is a parked page; Monthly Makers Market (293 S 8th St) and Noblesville Handmade Vintage Market: listing sites only; Noblesville breweries: no vendor-market evidence
- Invictus Brewing (Blaine, MN): domain parked and the brewery reported closing; Blaine Farmers & Artisans Market: a locable.com sign-up form only; Blaine Indoor Farmers Market, Mingle and Jingle, Spring Fling and Fall craft fairs: city hall or school events on listing sites; ABC Newspapers feed 429
- Creek and Craft market at Bayou View Park and the depot farmers market (Gulfport, MS): known from WLOX stories only, no organizer site; Downtown Gulfport Main Street: Mistletoe & Main Street, Gumbo Fest and Harbor Lights only, Facebook-only social link; Chandeleur Brewing: trivia and specials only (handle chandeleurbeer); Fishbone Alley, Parlour on Lorraine, Gulfport Premium Outlets: nothing on an own site; Sun Herald token wall
- Bayonne Farmers' Market (Bayonne, NJ): city and UEZ run, announced on bayonnenj.org; Hometown Fair annual; Bergen Point Boutique pop-ups: no site; no brewery or cafe with a vendor calendar found on the first pass
- Greenville Saturday Market (Greenville, SC): city-run TD Saturday Market; Indie Craft Parade / Makers Collective (handle indiecraftparade): annual festival (Sept 11-13, 2026 at Judson Mill), holiday page 404; Hampton Station: tenant list only (handle hampton.station); Gather GVL: parked domain; Village of West Greenville: connection refused; Fireforge, Birds Fly South, Carolina Bauernhaus: no vendor-market evidence on the first pass; GVLtoday feed returns a title only
- Jordan Creek Town Center (West Des Moines, IA): no markets on its events page; Valley Community Center Local Holiday Makers Market: craft listing only; no West Des Moines brewery with a vendor calendar found on the first pass
- Johnson City Farmers Market (Johnson City, TN): jcfarmersmarket.com does not resolve, listings only; Yee-Haw Brewing Johnson City (handle yeehawjc): no events; Johnson City Brewing (handle johnsoncitybrewing): markets known from the tourism site only; Connect Downtown Johnson City (handle downtownjctn): tree lighting and Candy Land Christmas only
- Framingham Farmers Market (Framingham, MA): city-run on framinghamma.gov; Downtown Framingham Inc (handle dtframinghaminc, ICS at /events/list/?ical=1): one non-market event, its Public Market Series last seen in a 2019 story; Jack's Abby German Christmas Market: annual (Dec 10-13, 2026); Exhibit 'A' Brewing moved to Williamsburg; Framingham Source feed 403, Patch 404
- The Shoppes at Arbor Lakes (Maple Grove, MN): Santa events only, the Plaid Market is not on its site; Maple Grove Arts Center (handle maple_grove_arts_center): gallery shows and the annual Arbor Lakes Art Fair; Maple Grove Farmers Market and Indoor Market: city-run
- Caldwell wineries (Caldwell, ID): no vendor-market evidence on the sites checked; caldwellfarmersmarket.com answers 500
- Old Town Market (Rock Hill, SC): Saturday market at Fountain Park (Apr 4 to Nov 21, 2026 per a snippet) run through the city tourism bureau whose only Instagram is visitrockhillsc, and its market page answers 404; no row
- Journal & Topics feed (Schaumburg, IL): valid RSS but no Schaumburg items, not written; Lakeshore Public Media feed (Hammond, IN): zero items
- Northtown Mall (Blaine, MN): northtownmall.com is the Spokane mall, wrong city
- Gulfport Premium Outlets events (Gulfport, MS): 307 redirect, not followed; Gulfport Night Market and Second Saturday searches return Gulfport, FL
- Hoppin' Rock Hill (Rock Hill, SC): hoppinrockhill.com presents a certificate for another host (cloudwaysapps.com), so it was not read
- The Guild (Pawtucket, RI): handle guildri on theguildpawtucket.com, but the only vendor evidence (Hoppy Holidays artisan market, Dec 5-6, 2026, 461 Main Street) is on the organizer Field of Artisans' schedule page and the Guild's own events page says no events, so no row; Field of Artisans is a multi-site organizer with no Instagram handle on its site
- Fireforge, The Commons, Liability Brewing, Birds Fly South, Greenville Center for Creative Arts, Judson Mill Events (Greenville, SC): music and trivia only; no vendor evidence; nothing coming up; domain now serves a spam page; no market text; venue rental site. Greenville Saturday Market footer shows no Instagram handle; Weirdo Market's organizer Paper Moon Studios publishes on social only and is covered under the Village of West Greenville
- Scranton Cultural Center, Lackawanna Winter Market, First Friday Scranton, Pigeon Post (Scranton, PA): ticketed performances; county-run annual event with a Facebook page; no own site; listings and a Jotform only
- Southern Peak Brewery, Oaklyn Springs Brewery, Brueprint Brewing, Apex Night Market (Apex, NC): brand-wide handle shared with its Sweetwater taproom; open mic and trivia only, no Instagram link; HTTP 401; 2021 to 2022 listings only
- Downtown Rogers Inc, Ozark Beer Co, Pinnacle Hills Promenade, RAD on 2nd, Java Dudes (Rogers, AR): TLS error; empty calendar; no events; 2023 one-off; site unreachable
- Metropolis Performing Arts Centre, A Walk in the Park Art Fair (Arlington Heights, IL): no market text; annual one-off; makers-market searches returned Tinley Park and Chicago
- West Glen Town Center (West Des Moines, IA): yoga and walks only, /events 404; makers-market searches returned downtown Des Moines venues
- The Shoppes at Arbor Lakes and Arbor Lakes Art Fair (Maple Grove, MN): no Plaid Market or pop-up text and no Instagram link; annual fair on a draft Squarespace domain
- The Downtowners, Kirkwood Mall, Gideon's Brewing, No Boundaries ND (Bismarck, ND): no upcoming events and no Instagram in the footer; domain for sale; no vendor events; CVB-run with annual shows only
- Lorraine Mills, Pawtucket Arts Collaborative, Slater Mill (Pawtucket, RI): no market evidence found; Small Mart and Steelyard Art Market are in Providence
- Cityview (Des Moines) and Rhode Island Monthly feeds: already on the list, so not written again
- Third Wheel Brewing and Riverlands Brewing (St. Charles, MO): St. Peters and St. Charles, IL, wrong city; St. Charles Flea & Artisan Market: search snippets only; New Town at St. Charles (404), Streets of St. Charles, Friendship Brewing, Frenchtown markets: no vendor evidence; Merry Makers Market at the Foundry Art Centre is a two-day annual event; Patch St. Charles 404, St. Louis Today token wall
- Eau Claire Downtown Farmers Market (Eau Claire, WI): ecdowntownfarmersmarket.com read (Phoenix Park, Saturdays in May, Wednesdays, Thursdays and Saturdays June to October, monthly winter Saturdays) but the raw page has no Instagram link and search found no handle; no row
- Wisconsin Makers Market (Eau Claire, WI): own site is an empty shell, the handle and events come from a Visit Eau Claire listing only; The Brewing Projekt (handle thebrewingprojekt): Wild Wednesdays only on its own site; Forage Eau Claire: fetches empty or 404; Lazy Monk, Artisan Forge Studios, Banbury Place, Pablo Center: no recurring vendor calendar found; Volume One feed 404, WQOW 429
- Granite City Bizarre Bazaar (St. Cloud, MN): makers-only craft and pop-culture market series at St. Cloud venues (Small Business Saturday Nov 28, 2026 at Iron Street Distillery) with its own site, but the raw page shows no Instagram link and search found no handle; worth a later look
- Beaver Island Brewing (St. Cloud, MN): handle beaverislandbrew but no vendor markets on its site; stcloudfarmersmarket.com redirects to a hotel site; downtownstcloud.com is St. Cloud, FL; Midnight Market and Makers' Market at The Regency: news and listing coverage only
- Mount Vernon farmers market (Mount Vernon, NY): MarketSpread and USDA listings only; no makers market or venue host found; Daily Voice Mount Vernon feed is the site-wide feed, not written
- East Orange farmers market at City Hall Plaza (East Orange, NJ): city-run; East Orange Producers Market: directory listing only; Montclair Brewery is Montclair; Essex News Daily feed redirects to a 404
- Downtown Lafayette Inc (Lafayette, IN): downtownlafayette.org is Lafayette, LA; Downtown Lafayette Business Owners Association Squarespace site 404; Mosey Down Main Street is run by Friends of Downtown with no own site found; People's Brewing, Teays River, Lafayette Brewing, Tippecanoe Arts Federation (Holiday Art Sale Nov 23, 2026 only): no vendor calendar; WLFI feed is HTML, Based in Lafayette refused, Journal & Courier token wall
- Masked Melanin Market, Made in Jersey Festival, Downtown Camden Art Crawl (Camden, NJ): moved to Glassboro; annual or biannual; no Camden-specific feed found (Philadelphia feeds cover it)
- Folklore Brewing & Meadery (Dothan, AL): handle folklorebrewingdothan on its site (153 Mary Lou Lane) but the events page lists one Fall Craft Fest (Nov 21, 2026) with no vendor wording; Wiregrass Museum of Art (handle wiregrassmuseum): annual Winter Artists Market (Dec 4-5, 2026); Poplar Head Farmers Market: no own site; Market at Dothan: online orders; First Friday Art Crawl: no site; Visit Dothan feed stale (Sep 2025), WTVY works but WDHN written instead
- Downtown Waukesha (Waukesha, WI): handle downtownwaukesha on downtownwaukesha.com but run from City Hall with no vendor evidence (Night of Lights, Walk of Lights); Raised Grain Brewing: calendar not readable; makers markets at the Expo Center and Mama D's (Wales) are off-site or wrong city; Patch Waukesha 404, waukeshanow redirects to jsonline
- Downtown St. Joseph (St. Joseph, MO): downtownstjoemo.com events load by script and show no markets or Instagram; felixstreetsquare.com does not resolve; community market at 1202 Felix St, Mokaska Vintage and Makers Market, Resurrection Lutheran farmers market: third-party listings only; St. Joseph Post, News-Press NOW and KQ2 feeds 404
- Onslow County Farmers Market (Jacksonville, NC): county-run (4024 Richlands Hwy, NC Extension page), no own site or handle; Sturgeon City: classes only; WITN feed is HTML
- City Green Veggie Mobile at Passaic City Hall (Passaic, NJ): nonprofit mobile produce market with no market site; Eventbrite listings only
- Conway Art Walk (Conway, AR): a chamber page with the chamber's Instagram only and a 2024 date; Downtown Conway Farmers & Crafts Market (718 Parkway): listings only; Hendrix Village market: 2023 college post; Blue Canoe Brewing: no address or vendor evidence; Log Cabin Democrat token wall; KARK is Little Rock metro news, not written
- Gaithersburg Main Street (Kentlands) and Olde Towne farmers markets (Gaithersburg, MD): city-run (gaithersburgmd.gov answers 403); kentlandsdowntown.com does not resolve; Locally Crafted: domain parked, covered under RIO Lakefront; Saints Row Brewing: trivia, bingo and food trucks only; moco360 feed 403
- Moonlight Market and Shawnee Farmers Market (Shawnee, KS): city-run; downtownshawnee.org does not resolve; Transport Brewery: no readable events and no Instagram link in the raw page; Servaes Brewing: domain dead; Shawnee Mission Post feed refused, Johnson County Post written
- Events by Sydney (Idaho Falls, ID): Utah-based multi-city organizer of Grand Teton Mall markets with a working ICS but no Instagram link on its site; Snake River Landing, Art Museum of Eastern Idaho, Idaho Falls breweries: no vendor calendar on an own site; idahofallsfarmersmarket.com does not resolve (the .org is the live site); East Idaho News feed 403
- Schenectady Greenmarket (Schenectady, NY): Sundays 10am-2pm year round (indoors at Proctors Dec 6 to Apr 4, outdoors at City Hall), 60+ vendors with crafts, but schenectadygreenmarket.com's robots.txt disallows our agent, so no row; Downtown Schenectady Improvement Corporation (handle downtown_schenectady): home page features the Greenmarket and a newsletter, no vendor calendar; Frog Alley Brewing (handle frogalleybrewing): no market text on its home page, /live-events 404, a 2024 Winter Village vendor market in a Discover Schenectady note only; Mohawk Harbor: concerts only; Daily Gazette and Spotlight feeds 404
- West Tennessee Farmers' Market (Jackson, TN): city-run; Vintage Makers Fest: paused for 2026; Hub City Brewing: connection reset; SOUL Collective: annual market; Visit Jackson ICS returns HTML; WBBJ and Jackson Post feeds 404
- Hub City Flea Market (Jackson, TN): flea market at the Jackson Fairgrounds (800 S Highland Ave; Tuesdays and Sundays per its site, first weekend of the month per Visit Jackson) with a vendor directory, but the raw page shows no Instagram link and search found only a Facebook page; no row
- SidestreetMKTS Second Saturdays and 720 Market (Canton, OH): North Canton, wrong city; Fat Head's Brewery makers market: brand-wide handle; Visit Canton First Friday page: tourism account only (covered by the Downtown Canton Partnership row); Royal Docks Brewing: not read; Canton Repository blocked, About Magazine feed empty
- Alluvial Brewing and Torrent Brewing (Ames, IA): one-off Findings Market and Beautiful Land Fall Fest in Discover Ames listings only; North Grand Farmers Market and Octagon Center for the Arts: nothing found
- Rockville Farmers Market (Rockville, MD): city-run, closed to artisans; The Makers Valley: under-construction page; VisArts (handle visartscenter): annual Rockville Arts Festival makers market; True Respite Brewing: site 404; Shady Grove market: MarketSpread only; Pike & Rose is North Bethesda
- Haverhill Farmers Market (Haverhill, MA): Team Haverhill's page lists a winter market on third Saturdays November to February at 143 Essex Street with about 37 vendors, but the page links only Facebook, YouTube and RSS, no Instagram; Haverhill Vintage Bazaar and GHAA Art Festival: annual; Creative Haverhill home page shows no markets; Battle Grounds Coffee and The Tap: no pop-up evidence
- Greenwood Farmers Market (Greenwood, IN): city-run, city page 403; Restore Old Town Greenwood (handle rotgreenwood on otginc.org): Final Friday and the annual Arts in Old Town with an artisan application, but the events calendar was empty template text on the first pass; Planetary Brewing and MashCraft: no vendor market, MashCraft is multi-location
- Greater Gary Downtown Marketplace (Gary, IN): run by the City of Gary redevelopment department, Facebook-only; 18th Street Brewery: brand-wide handle; Lake Street Gallery: nothing found; NWI Times and Post-Tribune token walls
- SingleSpeed Brewing (Waterloo, IA): no vendor market found; Waterloo Center for the Arts (handle waterloocenterforthearts): annual Holiday Arts Festival only; Homestead Vintage and Makers Market: twice-yearly at the convention center, no own site; KWWL feed 429
- Art in Public Places (Dothan, AL): handle art_in_public_places on https://www.artinpublicplaces.art but the First Friday Art Night schedule appears only on visitdothan.com, not on its own site, so no row
- Hub City Flea Market handle (Jackson, TN): second search and a second read of hubcityflea.com found only Facebook; Hub City Brewing: connection reset twice; Turntable Coffee Counter (handle turntablecoffeecounter): off-site events and catering only; Casey Jones Village: annual October festival; Jackson Arts Council: co-runs First Friday with Downtown Jackson (own row); Light Trap Books, Good Tidings Market, Holiday Mart, SOUL Holiday Market: no vendor evidence or annual; WBBJ feed 404 again
- The Square Rockville (Rockville, MD): handle thesquarerockville, annual tree lighting with vendors and a Santa pop-up only (36 Maryland Ave); Dawson's Market events 404; Milk Lady Markets and BabyCat Brewery are in Derwood and Kensington
- Iron Street Distillery and Pantown Brewing (St. Cloud, MN): see notFound; Landmark Park, Downtown Dothan Redevelopment Authority, Dothan Area Botanical Gardens (Dothan, AL): see notFound
- The Clove Hitch Beer Co and Antique 2 Chic (Jacksonville, NC): see notFound; Bella Rustina, Night Owl Vendor Market, Pickles Gap Village (Conway, AR): see notFound
- WTVY and THV11 feeds (Dothan, AL; Conway, AR): valid RSS but WDHN already covers Dothan and THV11 is Little Rock metro news; not written
- Lafayette Farmers Market (Lafayette, IN): was already on the list as Historic Lafayette Farmers Market under Lafayette, LA (a hosts lane 3 slip: the streets and lafayettefarmersmarket.com are the Indiana market); the row was corrected to Lafayette, IN in batch 4 and no second row was written

#### Candidates that failed the code check (hosts lane 4)
- Ashland.news feed (Medford, OR): robots.txt disallows our agent
- Schnepf Farms and Danbury Farmers' Market ICS exports (/events/?ical=1): answer 200 with an empty body, so the HTML events pages are read instead
- Missoula Farmers Market own site (Missoula, MT): connection refused on both fetches
- Downtown Bloomington Association (Bloomington, IL): answers HTTP 403 (Access Denied) to our fetcher
- Downtown Missoula Partnership ICS (/events/?ical=1): robots.txt disallows our agent, so the HTML events page is read instead
- Woodbury Lakes, Luce Line Brewing (MN): answer HTTP 403 to fetches
- Angry Inch Brewing events page (Lakeville, MN): /foodtrucks-events answers 404, so the row has no schedule
- Evanston Made and Iowa City Downtown District ICS exports (/events/?ical=1): answer HTTP 403, so the HTML events pages are read instead
- Hope Artiste Village and Laughing Sun ICS exports: answer 200 with an empty body
- Noblesville Main Street and Alvarium Beer ICS exports: robots.txt disallows our agent on ?ical=1
- Hoppin' Rock Hill (Rock Hill, SC): TLS certificate mismatch; Trickster Cultural Center and Streets of Woodfield (Schaumburg, IL): DNS failure; shopwoodfield.com: no response
- Village of West Greenville Squarespace feed (/our-events?format=ical): returns the HTML page, so the events page is read instead
- Schenectady Greenmarket (Schenectady, NY): robots.txt disallows our agent
- Waukesha Farmers' Market (Waukesha, WI): waukeshafarmersmarket.com answers HTTP 520, so its facts could only be read from Travel Wisconsin and no row was written
- East Idaho News feed (Idaho Falls, ID): HTTP 403
- Hub City Brewing (Jackson, TN): connection reset on every fetch; Transport Brewery (Shawnee, KS): pages render near-empty; Antique 2 Chic (Jacksonville, NC): bad TLS certificate
- Downtown Jackson Squarespace feed (Jackson, TN): ?format=ical is disallowed by robots.txt
<!-- hosts-lane-4:end -->
<!-- hosts-lane-5:start -->
### Hosts lane 5: target cities 301 to 400 (2026-12-01)

The next 100 largest target cities that still had no host row after hosts lane 4 (populations about 67,275 down to 46,622, mostly suburbs and small regional cities), worked in batches of 25, largest first. 65 hosts in 52 cities joined `data/hosts.json` and 46 feeds in 41 cities joined `data/feeds.json`, under the same rules and the same code check as the lanes above (source page, events page and feed answered 200 with robots.txt allowing our agent; the handle appeared on a non-Instagram page unless marked search; an ICS returned a VCALENDAR with events; a feed parsed with an item under 60 days old). An events page that rendered no dates to the website reader was written with no schedule, and the row's notes say so. A suburb's row names a host inside the suburb itself; the metro's core-city hosts were already listed. Cities with no host sourced are listed in `data/hosts.json` under `notFound` so the next lane does not redo them.

| City | Hosts added | Feeds added |
|---|---|---|
| Albany, GA | Pretoria Fields Brewing (@pretoriafieldsbrewing, website) | Albany Herald; WALB |
| Albany, OR | Albany Farmers' Market (@albanyorfarmersmarket, website); Calapooia Brewing (@calapooiabrewing, website) | none |
| Alpharetta, GA | Avalon (@avaloninsider, website) | none |
| Bartlett, TN | none | none |
| Bellevue, NE | none | none |
| Bentonville, AR | Downtown Bentonville Inc (@downtownbentonville, website); Bentonville Market (@bentonvillemarket, website) | none |
| Biloxi, MS | none | none |
| Binghamton, NY | Binghamton Farmers Market (@bingfarmmarket, website) | WNBF; WBNG |
| Blue Springs, MO | none | none |
| Bossier City, LA | InstaGraham Events (Bossier City Farmers Market) (@instagrahamevents); Louisiana Boardwalk (@louisianaboardwalk, website) | Bossier Press-Tribune |
| Bowie, MD | none | none |
| Bozeman, MT | Downtown Bozeman Partnership (Bozeman Farmers' Market) (@downtownbozeman, website) | Bozeman Daily Chronicle |
| Bristol, CT | none | The Bristol Edition |
| Burnsville, MN | none | none |
| Carson City, NV | Carson Farmers Market (@carsonfarmersmarket, website) | Carson Now |
| Casper, WY | David Street Station (@davidstreetstation) | Oil City News |
| Chesterfield, MO | none | none |
| Coeur d'Alene, ID | Coeur d'Alene Downtown Association (5th Street Farmers Market) (@downtowncoeurdalene, website); Silver Lake Mall (@silverlakecda, website) | none |
| Coon Rapids, MN | none | none |
| Corvallis, OR | Corvallis Farmers' Market (@corvallisfarmersmarket, website); Corvallis Winter Market (@corvallis.winter.market, website) | The Corvallis Advocate |
| Council Bluffs, IA | none | Daily Nonpareil |
| Decatur, AL | MC/DF Market (Morgan County-Decatur Farmers Market) (@mcdfmarket, website) | Decatur Daily; Now Decatur |
| Dubuque, IA | Millwork Night Market (@millworknightmarket, website); Dubuque Farmers' Market (@dubuquefarmersmarket) | Telegraph Herald |
| Eagan, MN | none | none |
| Eagle Mountain, UT | none | none |
| East Providence, RI | none | none |
| Elyria, OH | Elyria Community Partnership (@elyriacp, website) | none |
| Enid, OK | Main Street Enid (@mainstreetenid) | Enid Buzz |
| Fairfield, CT | Fairfield Farmers Market (@fairfieldfarmersmarket) | none |
| Florissant, MO | none | none |
| Gallatin, TN | Historic Downtown Gallatin (@downtowngallatin) | none |
| Goose Creek, SC | none | none |
| Grand Forks, ND | Downtown Development Association (Grand Forks) (@downtownforks) | Dakota Student |
| Grand Island, NE | none | none |
| Great Falls, MT | Great Falls Original Farmers' Market (@gf_farmers_market, website) | KRTV |
| Greenwich, CT | Old Greenwich Farmers Market (OG Farmers Market) (@ogfarmersmarket06870) | Greenwich Free Press |
| Hamden, CT | none | The Hamden Journal |
| Hamilton, OH | none | Journal-News (Butler County) |
| Harrisburg, PA | Broad Street Market (@broadstreetmarket, website); The HBG Flea (@hbgflea, website) | none |
| Harrisonburg, VA | Harrisonburg Farmers Market (@harrisonburgfarmersmarket, website) | WHSV |
| Hattiesburg, MS | Downtown Hattiesburg Association (Downtown Hattiesburg Farmers Market) (@hburgdowntown, ics) | WDAM |
| Hempstead, NY | none | none |
| Hendersonville, TN | The Streets of Indian Lake (@streetsofindianlake, website) | Main Street Media of Tennessee (Hendersonville Standard) |
| Herriman, UT | none | none |
| Hoboken, NJ | Main Street Pops (@mainstreetpops, website) | none |
| Janesville, WI | Janesville Farmers Market (@jfarmersmarket, website); Downtown Janesville Inc (@downtownjanesville, ics) | none |
| Joplin, MO | Downtown Joplin Alliance (Joplin Empire Market) (@joplinempiremarket, ics) | none |
| Kenner, LA | none | none |
| Kettering, OH | Eudora Brewing Company (@eudorabrewingcompany, website) | none |
| Kingsport, TN | Kingsport Farmers Market (@kingsportfarmersmarket, website) | none |
| Kokomo, IN | none | The Kokomo Lantern |
| La Crosse, WI | none | WIZM |
| Lancaster, PA | Southern Market Lancaster (@southernmarketlancaster, website); Creatively Lancaster (@creativelylancaster, website) | WGAL |
| Leesburg, VA | none | none |
| Lenexa, KS | Lenexa Farmers Market (@lenexafarmersmkt, website); Lenexa Public Market (@lenexapublicmkt, website) | none |
| Lorain, OH | Main Street Lorain (@mainstreetlorain, website) | none |
| Madison, AL | none | The Madison Record |
| Manchester, CT | none | none |
| Manhattan, KS | none | Manhattan Mercury |
| Marietta, GA | Marietta Square Farmers Market (@mariettasquarefarmersmarket, website); Marietta Square Artisan Market (@mariettaartisanmarket) | Marietta Daily Journal |
| Meriden, CT | Meriden Farmers Market (@meridenfarmersmarket, website) | none |
| Middletown, OH | Middletown's Open Air Market (MOAM) (@moam_oh, website) | none |
| Midwest City, OK | none | none |
| Millcreek, UT | Millcreek Common (@millcreekpublicmarket, website) | none |
| Minot, ND | Minot Farmers Market (@minotfarmers, website) | Minot Daily News |
| Monroe, LA | none | KNOE |
| Moore, OK | none | Moore Monthly |
| Muncie, IN | Madjax Maker Force (@madjaxmuncie, website); DWNTWN Muncie (Muncie Downtown Development Partnership) (@dwntwnmuncie, website); Minnetrista (Farmers Market at Minnetrista) (@minnetrista) | Muncie Journal |
| New Brunswick, NJ | Rutgers Community Farmers Market (@rutgersfarmersmarket, website) | New Brunswick Today |
| Niagara Falls, NY | none | none |
| Olive Branch, MS | none | none |
| Oshkosh, WI | none | Oshkosh Herald |
| Owensboro, KY | none | Owensboro Times |
| Perth Amboy, NJ | Shop the Slip (@shoptheslip.nj) | Perth Amboy Now |
| Pocatello, ID | none | none |
| Roswell, NM | none | none |
| Sheboygan, WI | none | Seehafer News |
| Smyrna, TN | Carpe Artista (Smyrna Depot Farmers Market) (@smyrnadepotfm, website) | none |
| Southaven, MS | none | DeSoto County News |
| Spring Hill, TN | none | none |
| Springfield, OH | none | Springfield News-Sun |
| Springfield, OR | none | none |
| St. Peters, MO | none | none |
| Stillwater, OK | Block 34 (Market 34) (@block34stillwater, website) | none |
| Summerville, SC | Summerville DREAM (Summerville Farmers Market) (@summervilledream, website) | none |
| Taylorsville, UT | Taylorsville Farmers Market (@taylorsville.farmersmarket, website) | none |
| Tigard, OR | Tigard Farmers Market (@tigardfarmersmarket, website) | none |
| Troy, NY | Troy Waterfront Farmers Market (@troymarket, website) | none |
| Twin Falls, ID | none | none |
| Union City, NJ | none | none |
| Urbandale, IA | none | none |
| Utica, NY | Oneida County Public Market (@oneidacountymarket, website) | WKTV; Utica Phoenix |
| Vineland, NJ | none | none |
| Wauwatosa, WI | Tosa Farmers Market (@tosafarmersmarket, website) | none |
| Wentzville, MO | Ellbee's General Store (Monthly Makers Market) (@ellbeesgeneral, website) | none |
| West Allis, WI | none | none |
| West Hartford, CT | Blue Back Farmers' Market (@blueback_farmersmarket, website) | We-Ha.com |
| Westfield, IN | none | none |
| White Plains, NY | Downtown White Plains BID (@whiteplains.bid, website) | The Examiner News |
| Youngstown, OH | The Youngstown Flea (@youngstownflea, website) | Business Journal Daily; WKBN |

#### Not filled (hosts lane 5)
- Oshkosh, WI (hosts lane 5, 2026-12-01): Oshkosh Saturday Farmers Market (osfmi.com, 165+ vendors Saturdays May 30 to Oct 31, 2026 on N Main St and a winter market on select Saturdays at the Oshkosh Arena, Convention Center and Becket's, with a dated schedule page, but the site links Facebook only and no Instagram handle appears on any page read; the discoveroshkosh account is the tourism bureau), Sawdust Nights (one night market Sept 30, 2026, a pilot by the Sawdust District collaborative), Fifth Ward, Bare Bones and Fox River breweries, the Convention Center, Becket's, The Howard and Menominee Nation Arena (no recurring maker market), city parks events page (farmers market link only, no RSS or ICS); feed only (Oshkosh Herald; the Northwestern is a token wall)
- Eagan, MN (hosts lane 5, 2026-12-01): Eagan Market Fest (Wednesdays June to October at the Festival Grounds and Goat Hill Park, indoors at the Community Center November to April, city-run with only the cityofeagan account), Bald Man Brewing (Wednesday food truck and trivia only), Union 32 Craft House, Eagan Art House, Twin Cities Premium Outlets and Omni Viking Lakes (no vendor markets found; the Viking Lakes winter market has 2022-23 coverage only), Eagan Community Center Holiday Craft and Gift Show (annual, Dec 4-6, 2026, listing only); no feed found (city calendar is HTML only, hometownsource search RSS answers 429; Twin Cities metro feeds cover it)
- Union City, NJ (hosts lane 5, 2026-12-01): Ellsworth Park farmers market at 24th St and Palisade Ave (one undated Hudson Reporter mention naming a WPA-run market, no organizer page or handle), Bergenline flea market and Braddock Park market (North Bergen), Union Farmers Market and Market at Union (Union Township), Main Street Pops, Pacific Flea and Jersey City Night Market (other cities), Musto Cultural Center (exhibits, no vendors), La Placita Food Market (2018 blog only); no feed found (Hudson Reporter, Hudson County View and TAPinto Union City answer 403; NJ.com is statewide)
- Burnsville, MN (hosts lane 5, 2026-12-01): Bricksworth Beer Co at 12257B Nicollet Ave (a Spring Makers Market May 31, 2026 with 14 vendors and a Hot Sauce Market June 28, 2026 on third-party listings only; bricksworth.com is a parked for-sale page and the bricksworthbeer handle appeared only in a news article, not on any page of its own), Trove Brewing (handle trovebrewing on its site but the site shows hours only; a Trove Makers Market exists only as an undated NEMAA snippet), Burnsville farmers market (run by the St. Paul Farmers Market), Burnsville Center Winter Craft Show (annual, listing only), Ames Center, Nicollet Commons Park and the Performing Arts Center (no recurring market); no feed found (city calendar RSS is ice-arena and council entries, Sun Thisweek feed 404 or 429; Twin Cities metro feeds cover it)
- Bellevue, NE (hosts lane 5, 2026-12-01): Bellevue Farmers Market at Washington Park in Olde Towne (city-run, Saturdays late May to September with first-Saturday crafters, no own site or Instagram; bellevue.net failed its certificate check), Bellevue Winter Market by Brazen Belle Bakery at the firefighters' banquet hall (older third-party listings only), Olde Towne Bellevue association, Nebraska Brewing Co, Bellevue Berry Farm and Offutt-area makers markets (nothing with a site of its own found); no feed found (Bellevue Leader redirects to an omaha.com section page; Omaha metro feeds cover it)
- Kenner, LA (hosts lane 5, 2026-12-01): Kenner Market at Veterans Park, 1801 Williams Blvd (Thursdays 1-6pm, run by New South Markets LLC, which has no site; the city page links a Facebook page only), The Market at Kenner City Park, 3800 Loyola Dr (city directory listing under Farmer's Market Hub LLC, no site or handle), Rivertown Farmers Market (old Market Umbrella listings), Rivertown Italian Fest and Lundi Gras (annual city events), Pontchartrain Center, Laketown, Kenner breweries and coffee pop-ups (nothing found); no feed found (city calendar RSS is senior-center and program entries; New Orleans metro feeds cover it)
- Madison, AL (hosts lane 5, 2026-12-01): Madison City Farmers Market at 1088 Hughes Road (producer-only Saturdays April to November with its own site madisoncityfarmersmarket.com, but the raw pages link only Facebook, X and YouTube and no Instagram handle appears on any page read), Madison Street Festival (annual, Oct 3, 2026), Main Street Madison (no vendor calendar; Wassail Fest is a one-off), Tri-City Eventz pop-up market (one listing, Sept 26, 2026), Rocket Republic Brewing (no vendor evidence, taproom reported closed), Blue Pants and Yellowhammer (Huntsville side); feed only (The Madison Record; the city calendar and news flash RSS are city notices)
- Hamilton, OH (hosts lane 5, 2026-12-01): Historic Hamilton Farmers Market at 101 High St (Saturdays May 23 to Oct 3, 2026 on the courthouse square, own site hamiltonshistoricfarmersmarket.com links Facebook only, no Instagram on any page read), Hamilton Flea at Marcum Park (monthly second Saturdays May to September, 50+ vendors, chamber-run since 2021; hamiltonflea.com is a for-sale page, Travel Butler County 403, no handle on any page read), Hamilton Witches Market (monthly courthouse night market, listings only, organizer also runs Covington and Milford editions), Hamilton Market Thursdays (no site), Municipal Brew Works (anniversary parties, music and food trucks, no standing vendor market), Operation Pumpkin (annual); feed only (Journal-News search RSS; city news RSS reset the connection)
- Moore, OK (hosts lane 5, 2026-12-01): Moore Farm Market at Central Park, 700 S Broadway (Saturdays May to September, city and county run, waitlisted, only the cityofmoore account), Spring and Fall Marketplace and Friday Night Bites (city events, same account), Mx7 Multi Vendor Market at 1223 N Broadway (first Saturdays per a stale TravelOK listing, no site or handle), Old Town Day (annual), Brewed Relics Holiday Bazaar (page 404), no Old Town Moore association, taproom, coffee pop-up or library maker market found; feed only (Moore Monthly; city calendar RSS and Moore American RSS 404, KOCO feed is HTML, Norman Transcript is Norman's paper)
- Coon Rapids, MN (hosts lane 5, 2026-12-01): Coon Rapids Farmers Market at the Ice Center lot, 11000 Crooked Lake Blvd NW (Wednesdays 3-6pm June 17 to Oct 7, 2026, run by the Anoka County Growers Association with the city, crafters and cottage bakers recruited, but the association has no site or handle on any page read and the city page lists city accounts only), Alloy Brewing at 2700 Coon Rapids Blvd NW (no vendor events), Riverdale, Bunker Hills, Coon Rapids Dam and Arts Commission markets (nothing found), Eventbrite hits are Fridley, Maple Grove and Victoria; no feed found (hometownsource search RSS answers 429 or returns an empty Coon Rapids section, the city calendar RSS is meetings)
- Westfield, IN (hosts lane 5, 2026-12-01): Westfield Farmers Market at Grand Junction Plaza, 225 S Union St (Thursdays 5-8pm May 7 to Sept 3, 2026, 60+ vendors) and the Westfield Winter Market at West Fork Whiskey Co, 10 E 191st St (Saturdays January to March, up to 50 vendors including a matcha vendor), both city-run under the city's westfieldmarkets account, West Fork Whiskey (own site 404, no own handle on any page read), Grand Junction Brewing (annual Rock the Junction only; gjbrewingco.com does not resolve), Downtown Westfield Association, Urban Vines, Grand Park and library markets (nothing found); no new feed (Current in Westfield and The Reporter are already listed under Carmel and Noblesville; the city calendar RSS has 3 items)
- Council Bluffs, IA (hosts lane 5, 2026-12-01): Farmers Market Council Bluffs at Bayliss Park (Thursdays 4:30-7:30pm May to September, Off-Season Market with OMNI Fresh Finds on second Sundays October to April at the Omni Centre, 300 W Broadway, run by the Council Bluffs Area Chamber of Commerce; the chamber page links only the chamber's cbchamber_712 account and the Facebook page, the CVB page only unleashcb, no market handle on any page read), Hoff Family Arts & Culture Center Fourth Fridays (arts night, hoffcenter.org does not resolve), Full Fledged Brewing (one FMCB pop-up Feb 2025), Saturday Morning Market at The Well Nest (CVB listing only), Bizarre Bazaar and Habitat ReStore pop-ups (occasional), Mid-America Center craft shows (annual); feed only (Daily Nonpareil search RSS; the CVB events RSS is HTML)
- Herriman, UT (hosts lane 5, 2026-12-01): Summer Sunset Series and Hungry Herriman food truck roundup at J. Lynn Crane Park, 5373 Main Street (monthly summer vendor markets with Good4Life Markets and the Food Truck League, but city-run with only the herrimancity account; Good4Life Markets has no handle on any page read), Towne Days vendor market (one day, June 24, 2026), herriman.gov/marketplace (404), no Herriman brewery or cafe pop-up host found; no feed found (FOX 13 is Salt Lake metro)
- Bristol, CT (hosts lane 5, 2026-12-01): Bristol Farmers Market (Saturdays 10am-1pm mid June to October, run by Bristol Farmers Market Inc., Facebook page only, no site; bristolallheart.com/farmersmarket has no market content), Factory Brewing Collective at 139 Center St (no recurring vendor events), Bristol Bazaar (events held outside Bristol); feed only (The Bristol Edition)
- Vineland, NJ (hosts lane 5, 2026-12-01): The Ave / Main Street Vineland at 603 E Landis Ave (handle mainstreetvineland on theave.biz, but its calendar is annual events only: Vineland Food Truck Festival Sept 13, 2026, Paws on The Ave, Christmas Parade and Olde Fashioned Christmas; no farmers or makers market on the site), Vineland Farmers Market on the 700 block of Landis Ave (LandCAN listing only, no operator site, 2026 status unconfirmed), Vineland Flea Market on S Delsea Dr (no own site, may be closed), Millville Market and Glasstown Brewing (Millville); no feed found (Daily Journal blocked, vinelandcity.org calendar 410)
- Hamden, CT (hosts lane 5, 2026-12-01): Hamden Farmers Market near Town Center Park on Dixwell Ave (MarketSpread listing and undated Patch reports of a Friday 11am-3pm market with about 25 vendors; no operator, site, handle or 2026 schedule found), Eli's Garden of Healing Makers Market (annual, Oct 24, 2026) and Hamden Fest (annual, June 6, 2026), Haven Beer Co and Mikro Beer Bar (no vendor pop-up events); feed only (The Hamden Journal)
- St. Peters, MO (hosts lane 5, 2026-12-01): St. Peters Farmers Market at 850 Jungermann Rd (Saturdays 8am-noon May to September per a MarketSpread listing, Facebook page only, no site), Third Wheel Brewing at 4008 N Service Rd (trivia, bingo and private events, no vendor market), Fort Zumwalt craft shows (annual), Lake St. Louis Farmers and Artisans Market (another city); no feed found (St. Charles Journal feed is HTML; KMOV and the Post-Dispatch are St. Louis metro feeds)
- Blue Springs, MO (hosts lane 5, 2026-12-01): Market on Main by Downtown Blue Springs (Saturday 8am-noon market at the city lot on SW Main St, May to early fall, farmers, makers and bakers, with 2026 vendor applications per Locable posts, but downtownbluesprings.org and the Locable pages answer 403 to our fetcher and no handle appeared in search; the cityofbluesprings account is the city's), Blue Springs Farmers Market at American Legion Post 499 (listings only), East Forty Brewing (live music, no vendor market), Corks and Canvas and Barrels and Crafts Fest (annual); no feed found (The Examiner's feed is disallowed by robots.txt, city calendar RSS 404, KCTV5 is Kansas City metro)
- Springfield, OR (hosts lane 5, 2026-12-01): Springfield Sunday Market at the City Hall library lot, 225 Fifth St (Sundays 9am-2pm June 7 to Oct 25, 2026, about 50 vendors, run by Lane County Farmers Market, whose lanecountyfarmersmarket account is already listed under Eugene and covers this market), Willamalane Spring and Holiday Marketplace at the Bob Keefer Center (two weekends a year under the parks district's willamalane account), Oakshire Commons (brand shared with Eugene and Portland), Plank Town Brewing (handle planktownbrew, no vendor evidence), Monkey Paw and PublicHouse food pods (no own site), 2nd Friday Art Walk (no vendors found); no new feed (Lookout Eugene-Springfield is already listed under Eugene; the Chronicle feed is stale, the city news feed is city notices)
- Owensboro, KY (hosts lane 5, 2026-12-01): Owensboro Regional Farmers Market at 1205 Triplett St (about 90 vendors Saturdays plus summer Tuesday and Thursday evenings from April 18, 2026, producer-only, but no own site and only a Facebook page; the Visit Owensboro listing shows the tourism account), The Lot Food Truck Park at 900 E 4th St (Vintage Vibes Market twice a year, Facebook only, chamber venue page 404), Friday After 5 (weekly riverfront concert with street fair vendors, chamber account only), Kraftucky and Holiday Haul craft shows (annual); feed only (Owensboro Times; the Visit Owensboro ICS is 403, WFIE is Evansville)
- Eagle Mountain, UT (hosts lane 5, 2026-12-01): Eagle Mountain Farmers Market at Cory B. Wride Memorial Park, 5806 N Pony Express Pkwy (Saturdays 9am-1pm June 6 to Oct 10, 2026 with food artisans, handmade businesses and food trucks, and a Christmas Farmers Market Dec 12, 2026 at Rockwell Charter School, with its own site eaglemountainfarmersmarket.org, but the raw pages show no Instagram link and the city page lists only the eaglemountaincity account), Thursday Food Truck Rally (city-run, summer only), ShopFest Utah (annual), Overland Barn food truck rally (2025 only); no feed found (city feed and ICS answer 403; KSL is statewide)
- Kokomo, IN (hosts lane 5, 2026-12-01): Kokomo Downtown Farmers Market at Washington and Mulberry Streets (Saturdays 9am-noon May to September with artisans and hot food vendors; its kokomofarmersmarket handle appears only on a MarketSpread directory listing, kokomofarmersmarket.com does not resolve for our fetcher, and the 2026 season was not confirmed on any page of its own), Brews on Buckeye and Artsapalooza Arts Market (annual), Tin Man and Sun King (no vendor events found); feed only (The Kokomo Lantern; Kokomo Perspective feed 404)
- Manchester, CT (hosts lane 5, 2026-12-01): The Market at 1115 Main at The Firestone Art Studio + Cafe (curated maker pop-up on the second Saturday and Sunday, 10am-3pm, May to October 2026 with 30+ makers, but known only from a Patch calendar entry and an Eventbrite listing; thefirestonect.com and themarket1115.com render by script with no market text and no Instagram link in the raw pages), Eastside Farmers Market on Spruce St (town-run, manchesterctown account only), Urban Lodge Brewing (2022 markets, no current schedule), Downtown Manchester Special Services District (no vendor calendar found); no feed found (Better Manchester's newest item is from 2025, town calendar RSS 404)
- West Allis, WI (hosts lane 5, 2026-12-01): Ope! Brewing Company at 6751 W National Ave (seasonal makers markets such as Summer Ope-stice June 20, 2026 and Solstice in Stallis, but only on Radio Milwaukee calendar listings; opebrewingco.com renders by script with no text or social links for our fetcher), West Allis Farmers Market at 6501 W National Ave (city-run, no own Instagram, the city says it books no makers), West Allis Makers Market by Oniomania (a 2025 date on the city page, organizer handle not found), Christkindlmarket (annual); no feed found (city calendar and news RSS 404; Milwaukee metro feeds cover it)
- Hempstead, NY (hosts lane 5, 2026-12-01): CCE Nassau mobile produce market at Kennedy Memorial Park, 335 Greenwich St (a 2023 extension listing, Wednesdays July to October, no own account or 2026 dates), village site lists board and court dates only with a government account; every other hit (Elmont, East Meadow, Garden City, Farmingdale, Franklin Square, Baldwin, West Hempstead flea market) is a neighboring town; no feed found (LI Herald feed 404; Long Island Press is Nassau-wide)
- Spring Hill, TN (hosts lane 5, 2026-12-01): Hidden Gem Farmers Market at 863 Old Military Rd (20 to 30 Saturday vendors at the Allens' farm per MarketSpread and city calendars, Facebook page only, autumnridgecsa.com shows no market Instagram), Hilltop Farmers Market at the Towhee Club, 3901 Kedron Rd (MarketSpread listing links hill_handr, the farm's own account rather than the market's; hills-handr.com does not resolve and no 2026 dates found), Spring Hill Farmers Market at Harvey Park (old listings only), Abundant Provisions Wellness Market (a permanent vendor shop, not an event); no feed found (Maury County Source and Williamson Source answer 403)
- Midwest City, OK (hosts lane 5, 2026-12-01): Mid Del Farmers' Market (dormant: its LocallyGrown page says it is not open, mdfma.org does not resolve, no Instagram), Mid-America Street Fest at Town Center Plaza (annual, Oct 3, 2026), Roughtail Brewing (moved to Oklahoma City), Midtown and Scissortail Park markets (Oklahoma City); no feed found (KOCO is Oklahoma City metro)
- Bowie, MD (hosts lane 5, 2026-12-01): Bowie Farmers Market at the Bowie High School lot, 15200 Annapolis Road (Sundays, about 50 vendors per a 2026 Patch listing, Facebook page only, no own site), Old Town Bowie Farmers Market on Railroad Ave (city-run, 2024 listings, only the cityofbowie account), City of Bowie holiday craft markets (annual), BJ's Brewhouse (chain), no food hall or makers market found; no feed found (Bowie Sun and Patch Bowie 404, city events calendar is HTML)
- Pocatello, ID (hosts lane 5, 2026-12-01): Portneuf Valley Farmers Market (pvfm.info, Saturdays May to October at the Old Town pavilion with a dated page, but the raw pages show no Instagram link and search found no handle), Pocatello Food Truck Roundup on Mondays at Lookout Point (Facebook only per news), Gate City Brewfest and First Friday Art Walk (annual or no vendor page), The Martlet and Portneuf Valley Brewing (no vendor events), Chubbuck markets (another city); no feed found (East Idaho News feed 403, Idaho State Journal token wall)
- Springfield, OH (hosts lane 5, 2026-12-01): Springfield Farmers' Market at 117 S Fountain Ave (Saturdays June to September, run by the Greater Springfield Partnership whose only linked account is the partnership's greaterspringfield, a chamber account), Mother Stewart's Brewing (The Market at Mother's in old press only; the site answers 403 and 429 to our fetcher), MarketFest (last seen 2023), Hasting Farm Festival kids market (annual), Springfield Antique Show and Flea Market (county fairgrounds promoter); feed only (Springfield News-Sun search RSS; the Arc feed is gone)
- Southaven, MS (hosts lane 5, 2026-12-01): Southaven Farmers Market on Stateline Rd W (April to October, city-run with no own account, homegrown and homemade food only), Snowden Vendor Market at 5960 Getwell Rd Ste 126 (an August 2025 chamber ribbon-cutting listing only; its page answers 403), Hernando and Olive Branch markets (other cities), no brewery or makers market found; feed only (DeSoto County News; Action News 5 and the Daily Memphian are Memphis feeds)
- Bartlett, TN (hosts lane 5, 2026-12-01): Bartlett Station Farmers Market at W.J. Freeman Park, 2629 Bartlett Blvd (Saturdays 8am-noon, May 23 to Sept 26, 2026, farmers, artisans and producers, with its own site bartlettstationfarmersmarket.org, but its Instagram icon links to the bare Instagram home page and no handle appears on any page read or in search), City Food Truck Friday at Freeman Park (city-run, third-party listings only), The Venue at Bartlett Station (event venue), no brewery or makers market found, chamber event pages stale since 2016; no feed found (Action News 5 is a Memphis station)
- Twin Falls, ID (hosts lane 5, 2026-12-01): Market on Main at 100-164 Main Ave N (Saturday street market 9am-2pm in summer with food trucks, crafters, makers and bakers and a vendor application on tfmarketonmain.com, but the raw pages show no Instagram link and search found no handle; a Facebook page exists), Twin Falls Farmers Market (30+ vendors Saturdays May to October per tourism listings, no own site, location differs between sources), Koto Brewing, Milner's Gate and 2nd South Market food hall (no vendor events read), Food Truck Friday (2023 article only); no feed found (Times-News redirects to a token wall)
- Manhattan, KS (hosts lane 5, 2026-12-01): Downtown Farmers' Market of Manhattan at 3rd and Leavenworth (Saturdays 8am-1pm April to October since 1979, 30 to 50 vendors, no Instagram on the Downtown Manhattan Inc page or in search), Downtown Manhattan Inc (working Events Calendar ICS at downtownmhk.com/events/month/?ical=1 with 10 events and a Holiday Market by Which Craft at Manhattan Town Center Nov 27-29, 2026, but only Facebook and X accounts), Aggieville Business Association (handle aggieville on its site, but its events are a parade, golf classic and trick-or-treat, no vendor market), Aggieville Brewing and Manhattan Brewing (pop-up mentions in 2023-2025 articles only), Old Town Farm & Art Market (Wichita); feed only (Manhattan Mercury search RSS)
- Grand Island, NE (hosts lane 5, 2026-12-01): Grand Island Area Farmers Market at 1607 S Locust Street (Saturdays 8am-noon from May 23, 2026 with 50+ vendors including makers and food trucks and a dated 2026 schedule on farmersmarketgi.com, but the raw pages show no Instagram link and search found no handle; a radio story says the market is on Facebook and Instagram), Railside Plaza (concert series), Conestoga Mall and Ace Hardware markets (no schedule or vendors found); no feed found (The Independent redirects to a token wall)
- Florissant, MO (hosts lane 5, 2026-12-01): Florissant Old Town Partners flea and farmers market (one July morning a year; florissantoldtown.com answers 403 to our fetcher), Parks and Recreation Stop N Shop vendor fair at the JFK Center (city-run, a 2025 listing only), Valley of Flowers, Fall Festival and Fiesta in Florissant (annual), Ferguson Farmers Market (Ferguson), Best of Missouri Market (St. Louis); no feed found (Florissant Valley News feed 404; KSDK is St. Louis metro)
- La Crosse, WI (hosts lane 5, 2026-12-01): Sunday Market at Cameron Park, 400 King Street (Sundays 9am-2pm late May to October, run by Downtown Mainstreet Inc with makers, growers and artists, but lacrossedowntown.com renders by script with no text or social links for our fetcher and no handle appeared in search), La Crosse City Hall Outdoor Market on Main Street (Friday evening farmers and makers market, formerly Cameron Park Farmers Market, third-party listings only), Pearl Street Brewery Grit & Grain makers market (one undated listing), Hmong Cultural Community Center marketplace (Travel Wisconsin listing only); feed only (WIZM; WXOW and News 8000 answer 429)
- Goose Creek, SC (hosts lane 5, 2026-12-01): Central Creek Farmers Market (first and third Wednesdays March to November, city-run with only the cityofgoosecreek account), Goose Creek Farmers & Artisans Market at the City Hall complex, 519 N Goose Creek Blvd (2024-25 third-party listings only, no site or handle), Goose Creek Holiday Market (annual); no feed found (city events page is HTML, Post and Courier search RSS 429)
- Leesburg, VA (hosts lane 5, 2026-12-01): Leesburg Farmers Market at Virginia Village, 30 Catoctin Circle SE (year-round Saturday producer-only market run by the Loudoun Valley Homegrown Markets Cooperative, no own site or handle found), Vanish Farmwoods Brewery in Lucketts (Chick's Picks holiday pop-up Nov 13-22, 2026 run by a third party, site 403), town First Friday (shops and galleries, no vendors), Mistletoe Market, Holiday Fine Arts & Crafts Show and TASTE Leesburg (annual), Crooked Run, Loudoun Brewing and Black Hoof (no vendor markets); no feed found (Loudoun Now feed 404, Loudoun Times-Mirror search RSS 429)
- Sheboygan, WI (hosts lane 5, 2026-12-01): SCIO Sheboygan Farmers Market at Fountain Park, 8th St and Erie Ave (Wednesdays and Saturdays 8am-1pm June 3 to Oct 31, 2026, run by Sheboygan County Interfaith Organization with a vendor page, but its site links only Facebook and YouTube and no Instagram appears on any page read), Sheboygan Winter Farmers Market at 310 Bluff Ave (Travel Wisconsin listing only, page 404), no brewery or makers market found; feed only (Seehafer News; Sheboygan Press blocked)
- Chesterfield, MO (hosts lane 5, 2026-12-01): no farmers market or recurring vendor market inside the city on LocalHarvest, the city parks pages or in two search passes (Wildwood, Fenton and Chesterfield County VA results are other places), no brewery, winery or cafe pop-up series found; no feed found (Patch Chesterfield 404; St. Louis metro feeds cover it)
- Biloxi, MS (hosts lane 5, 2026-12-01): Hegwood Community Market (city-run, Facebook page only), Fly Llama Brewing at 186 Bohn Street (handle flyllamabrewing on its site, but only an on-site food truck and the annual Llamapalooza, no vendor market; its events page is 404), Main Street Collective (online only), First Friday block party on Howard Ave (2023 city calendars only); no new feed (WLOX is already listed under Gulfport)
- East Providence, RI (hosts lane 5, 2026-12-01): farmers market at the Weaver Library (town-run, no own account, no 2026 schedule found), Sacred Cow food truck socials (a couple a year, sacredcowri.com does not resolve, no handle verified), makers markets found are in Providence and Pawtucket; no feed found (The Valley Breeze feed 429)
- Urbandale, IA (hosts lane 5, 2026-12-01): no current farmers market, makers market or brewery pop-up in Urbandale (the only Urbandale-branded market is a 2016 chamber listing at Hotel Renovo; Downtown and Beaverdale markets, Exile, Big Grove and Lua maker events are in Des Moines); no feed found (KCCI is Des Moines metro)
- Niagara Falls, NY (hosts lane 5, 2026-12-01): LiveNF Makers Market at the Convention Center, 101 Old Falls St (handle live_nf on livenf.com, but a two-day holiday market once a year, Dec 5-6, 2026, 50+ vendors), Niagara Falls City Market at 15th Street and Pine Avenue (city-run produce market Monday, Wednesday and Friday, no own site or Instagram), every other Niagara Falls market found is the Ontario city, no brewery or food hall vendor pop-ups found; no feed found (Niagara Gazette search RSS 429, Niagara Falls Reporter 404; WGRZ and WIVB are Buffalo stations)
- Olive Branch, MS (hosts lane 5, 2026-12-01): City of Olive Branch Farmers Market at City Hall, 9200 Pigeon Roost Road (Saturdays 8am-noon June to September, 46+ vendors in 2025 with farm, cottage food and artisan vendors, city-run with only the cityofolivebranch account on its page), Mississippi Ale House (no vendor market), Old Towne food trucks and monthly market (unconfirmed), no brewery or coffee pop-up found; no new feed (DeSoto County News is listed under Southaven; the city calendar and news flash RSS are city notices)
- Roswell, NM (hosts lane 5, 2026-12-01): MainStreet Roswell Farmers Market on the Chaves County Courthouse lawn (seasonal Saturday mornings with farmer and artisan agreements and a vendor map on mainstreetroswell.org, plus a Winter Market and Light Parade Dec 5, 2026 with a vendor application, but the raw pages show no Instagram link and search found no handle), no brewery, coffee or makers market host found; no feed found (Roswell Daily Record feed 403; KRQE is Albuquerque; the seeroswell.com ICS is the tourism bureau's)
- Monroe, LA (hosts lane 5, 2026-12-01): Downtown RiverMarket at 316 S Grand Street (city-run spring and fall Saturday market 9am-1pm with local artisans and food trucks per a KEDM story of May 2026; a search summary of a monroela.us page says to follow downtown_monroe, but monroela.us answers 403 to our fetcher and the handle appeared on no page read, so it is unverified), Monroe Farmers' Market at 1212 Washington St (farmer-run produce stand, tourism listing only), West Monroe's 7th Square market (West Monroe), monroedowntown.com (Monroe, Georgia); feed only (KNOE; The News-Star is a token wall, the city calendar and ULM feeds answer 403)

#### Skipped, and why (hosts lane 5)
- Makers Market (Alpharetta, GA): makersmarket.us is a handmade-goods retailer with stores in Napa, San Jose, Lafayette and Mill Valley, CA and at Avalon, so its makersmarket account is brand-wide; its monthly Local Artist Fair is covered through the Avalon row
- Alpharetta Farmers Market (Alpharetta, GA): alpharettafarmersmarket.com renders by script and its raw pages show no Instagram link; the AJC says the market posts its weekly lineup on Instagram but no page read printed the handle (the Alpharetta Business Association's own aba4alpharetta appears only in a 2024 newsletter PDF and is the association's account); no row
- Alpharetta Moonlight Market and Makers + Markets ATL at Halcyon (Alpharetta, GA): Eventeny listings only, organizers 1st & Main Events and a metro-wide Atlanta organizer with no site or handle found; Halcyon's own site (handle visithalcyon) lists no markets; Jekyll Brewing: directory listing only
- Appen Media / Alpharetta-Roswell Herald and Awesome Alpharetta ICS (Alpharetta, GA): /feed is HTML, appenmedia.com/feed 404, awesomealpharetta.com/events/?ical=1 403; Cobb County Courier already covers Marietta
- Woodland Farm Brewery (Utica, NY): handle woodlandbeer on https://www.woodlandbeer.com, but its own events page lists only Thursday trivia and Sunday live music; the first-Sunday craft markets appear on Brew Central NY and other listings only, so no row; UT Flea: Eventeny pages with 2025 dates only, organizer based in Fairport; Bagg's Square Brewing: reported closed; Public House Pop-Up and Smith Market: annual
- Observer-Dispatch feed (Utica, NY): 402 Gannett token wall
- Guardian Brewing (Muncie, IN): handles theguardianbrewingco and the_guardian_brewing_co on guardian.beer, but the site shows taproom hours only and no vendor events (it neighbors Madjax's Third Thursday market); Muncie Makers Market (Miss Moth): First and Third Thursday night market with 2026 dates on muncieevents.com but a Facebook group only and no handle on any page read, covered through the Madjax and DWNTWN Muncie rows; Elm Street Brewing: open mic only
- Muncie Voice and Star Press feeds (Muncie, IN): Muncie Voice's feed is generic syndicated content (fashion, solar panels), the Star Press is a 402 token wall, muncieevents.com/feed 404; Muncie Journal written instead
- Rock County Brewing Company (Janesville, WI): handle rockcountybrewing but only occasional food vendors, no market evidence; Janesville Gazette search RSS answered 429 on our fetch
- Tift Park Community Market (Albany, GA): Saturdays March to October with 25-35 vendors per the Albany Herald, but tiftparkcommunitymarket.com is unreachable and only a Facebook page was found; Albany Farmers' Market at Water Ave is Albany, Oregon
- Summer Market at Black River Landing, Lorain Brewing and Event Center, Lorain Historical Society Makers' Market, Lorain International Festival (Lorain, OH): annual, discontinued or no vendor evidence; Morning Journal feed 403, Chronicle-Telegram feed 404, city calendar RSS is three city notices
- Greenwich Farmers Market at the Horseneck lot (Greenwich, CT): greenwichfarmersmarketct.com (Saturdays 9:30am-1pm from May 16, 2026) shows no social links at all and no handle was found in the Free Press coverage; Greenwich Sentinel feed: robots.txt disallows our agent; Sam Bridge winter market: older coverage only
- Elicit Brewing (Fairfield, CT): brand-wide account shared with Danbury and Manchester; Greenfield Hill and Brickwalk markets: listings only; Fairfield Citizen feed is HTML, HamletHub and CT Post Fairfield feeds 404, Daily Voice feed is network-wide, Fairfield town calendar RSS 404
- Bricksworth Beer Co and Trove Brewing (Burnsville, MN): see notFound
- West Hartford Farmers' Market on LaSalle Rd and Concentric Brewing (West Hartford, CT): no site or handle found, one Eventbrite workshop; West Hartford town calendar RSS 403; Hartford Business Journal is regional business news, not written
- The Bazaar Sunday flea inside Millcreek Public Market (Millcreek, UT): no separate handle; Millcreek city calendar RSS is meetings only; FOX 13 and Salt Lake Tribune are Salt Lake metro feeds, not written
- Madison city calendar and news flash RSS, AL.com (Madison, AL): city notices and a statewide feed, not written; The Madison Record written
- WCPO and City of Hamilton news RSS (Hamilton, OH): Cincinnati metro feed and a connection reset; Journal-News written
- Hendersonville Handmade Market at City Hall (Hendersonville, TN): FestivalNet listing only; Half Batch Brewing and TailGate Brewery: no vendor events (TailGate is brand-wide); Hendersonville Arts Council: annual festival; Hendersonville Standard's own feed is a comments feed, WKRN and WSMV are Nashville metro feeds, not written
- KTBS feed (Bossier City, LA): Shreveport station, not written; Bossier Arts Council: East Bank Holiday Market (annual) and Sidewalk Saturdays on Eventeny, no handle on the page read; East Bank District site renders an empty shell; Flying Heart Brewing: brand-wide account, no market
- Norman Transcript and KOCO (Moore, OK): Norman's paper and an HTML feed; Moore Monthly written
- Burnsville, Kenner and Coon Rapids CivicPlus calendar RSS (MN, LA, MN): ice-arena, senior-center and meeting entries only, not written; Star Tribune, KARE 11, WWL-TV, NOLA.com, FOX 9, Omaha World-Herald and WOWT are metro feeds, not written
- Current in Westfield and The Reporter (Westfield, IN): youarecurrent.com/feed/ and readthereporter.com/feed/ are already listed under Carmel and Noblesville; Westfield city calendar RSS has 3 items
- NBC Connecticut, NJ.com, WSB-TV (CT, NJ, GA): statewide or metro feeds, not written
- Council Bluffs CVB events RSS (Council Bluffs, IA): HTML, not a feed; Daily Nonpareil search RSS written
- Downtown Youngstown Farmers Market (Youngstown, OH): second and fourth Thursdays at the main library, 305 Wick Ave, run by Thrive Mahoning Valley with a Zeffy page and Facebook only, no handle; East End Market at Penguin City Brewing (Wednesdays June to August per LocalHarvest): Facebook-only and penguincitybrewing.com is a coming-soon page; Northside, Idora and GROW markets: listings only; The Vindicator feed 404
- Hudson Reporter feed (Hoboken, NJ): already listed under Bayonne; Hoboken Girl already on file; City of Hoboken farmers markets: city-run, government account; Alto food hall: not open until 2027
- Johnson County Post feed (Lenexa, KS): already listed under Overland Park and Shawnee; Lenexa CivicPlus calendar RSS 404; KC Bier Co Lenexa: brand shared with the Kansas City location; Limitless Brewing: food trucks only
- Dubuque Winter Farmers Market at Kennedy Mall (Dubuque, IA): listings only, no own page or handle; Backpocket Brewing Dubuque: no vendor events; Dubuque Main Street events page has no feed
- White Plains Farmers Market (White Plains, NY): Wednesdays at Court St, city-run with Bensidoun USA, Facebook page only; 914PopUps (handle 914popups via search): Westchester-wide organizer, no White Plains dates on its own pages since 2025
- Southtown Farmstand and Market at Flicker & Fir Farm (Corvallis, OR): Tuesday evening market per a Visit Corvallis listing that now answers 410, no handle on any page read; Corvallis Artisan Faire: no own site; Altrusa and OSU holiday fairs: annual; Visit Corvallis account is a tourism account
- NWA Homepage feed (Bentonville, AR): valid RSS with zero items; 5NEWS/KFSM is a Fort Smith station, not written; Bike Rack Brewing at 8th Street Market: no vendor pop-up program seen; Benton County Fairgrounds Winter Market: annual
- Gallery 53 (Meriden, CT): handle gallery_53 but only an annual holiday artisan fair; WTNH is New Haven metro; Record-Journal and Patch Meriden feeds 404; Meriden CivicPlus calendar RSS 404
- Willamalane (Springfield, OR), Lane County Farmers Market (Springfield, OR): see notFound
- The Lot Food Truck Park (Owensboro, KY), Friday After 5 (Owensboro, KY): see notFound; WFIE 14 News is an Evansville station, not written
- Eagle Mountain Food Truck Rally (Eagle Mountain, UT): city-run Thursday food trucks, city account only; KSL feed is statewide
- Mighty Mo Brewing Co (Great Falls, MT): handle mightymobrewco but pint nights and concerts only; Northwest Center winter market: one search summary, unverified; Great Falls Tribune feed blocked, KFBB feed 404; KRTV written although its feed mixes in Billings stories
- 4th Street Farmers Market (Grand Forks, ND): five Thursdays in summer, produce only; Half Brothers Brewing: music and community events, no vendor market; Grand Forks Herald and KVRR feeds 404; Dakota Student (UND) written
- Smyrna Market Village and Smyrna Handmade Market: Smyrna, Georgia, wrong state; SIMA Bites Brews & Blues: annual; Rutherford Source feed 403, WGNS feed 404 (Smyrna, TN)
- Spring Hill TN, Hempstead NY, Hamden CT, Bristol CT, Herriman UT, Vineland NJ, St. Peters MO, Blue Springs MO, Kokomo IN, Manchester CT, West Allis WI candidates: see notFound; Long Island Press, FOX 13, KMOV, St. Louis Post-Dispatch, KCTV5, KSL, WTNH, 14 News, 5NEWS: metro or statewide feeds, not written
- Wyoming Food for Thought Project (Casper, WY): handles wyfood4thought and wyfftp on its site, runs the downtown Tuesday farmers market and a winter makers market at 420 W 1st St, but every dated listing found is 2019 to 2022, so no row; Casper Mountain Makers Market: no site or handle; Sunrise Craft Fair: annual; Bull Horn, Black Tooth and Oil City Beer: one-off vendor days
- Brewery Arts Center (Carson City, NV): handle breweryartscentercarsoncity but only annual Holiday Bazaar and Cinco de Mayo markets, and breweryartscenter.org failed to fetch; Capital City Brewfest: annual; Nevada Appeal feed 403
- Lancaster Central Market (Lancaster, PA): city-run standing market; Bravery Brewing markets: Lancaster, California; Whistle Stop Night Market: Ephrata, 2018; Shops at Rockvale makers market: outside the city; LNP feed 429
- Downtown Decatur (Decatur, AL): handle decaturdowntown on decaturdowntown.org but its home page shows no market or vendor program (River Clay Fine Arts Festival and Christmas Open House are annual); Vintage Market Days at Point Mallard: touring promoter; Cross-Eyed Owl Brewing: no vendor events page; WAFF is a Huntsville station, not written
- 406 Flea (Bozeman, MT): monthly traveling vintage and maker pop-up with no own site or handle on any page read (KBZK story and Visit Montana listing only); handMADE Montana MADE fairs: twice a year, Polson-based organizer; Hidden Gem Market: occasional; KBZK feed is HTML
- Starry Nights at Centennial Plaza (Taylorsville, UT): city concert series with Food Truck League trucks, city pages answer 403, no own account; Good4Life Markets account: multi-city operator, the market-specific account was written instead; Valley Journals feed is a Cloudflare challenge, city RSS is Access Denied
- New Brunswick City Center (New Brunswick, NJ): handle nbcitycenter on newbrunswick.com but only a Spring Festival and Bazaar (Apr 18, 2026) and a Winter Wonderland Bazaar (Dec 3, 2026) a year; Cook's Market at Rutgers Gardens: North Brunswick; Harvest Moon Brewery: no vendor events page; TAPinto 403, Patch 404
- Kootenai County Farmers' Market Wednesday mini-market at Riverstone (Coeur d'Alene, ID): tourism listings only, operator site does not resolve, no handle; CDA Flea Market: not read on an own site; Coeur d'Alene Press feed is HTML and its search RSS 429; Spokesman-Review is Spokane's paper, not written
- Tap & Table (Tigard, OR): taphouse with rotating food carts, chamber listing only, site 403; Tigard Street Fair: annual; Bull Mountain Farmers Market: listing only; OregonLive and KGW are Portland metro feeds, Tigard city calendar RSS 403
- Albany Downtown Association Craft Brew Smackdown (Albany, OR): annual fundraiser, no handle found; Albany First Friday: no vendor market; Albany Democrat-Herald search RSS answered 429 to our fetch, so it was not written; Albany Visitors calendar is HTML
- Downtown Kingsport Association (Kingsport, TN): handle downtownkingsport on its site but its calendar is Shop Late Fridays, ribbon cuttings and an annual holiday market, no vendor series; Bays Mountain Brewery: no vendor events; WJHL feed had 0 items, Times News feed and city ICS are HTML
- Market at Town & Country Shopping Center (Kettering, OH): Kettering Noon Optimists market last listed October 2024 and the organizer domain now serves unrelated content; Kettering Summer Flea Market and Holiday Arts & Craft Show: city-run, annual (page 403); City of Kettering news feed is city notices, WDTN had 0 items, Dayton Daily News feed is HTML
- Third Thursday Artisan Market (Joplin, MO): run by the Downtown Joplin Alliance with no separate handle, covered through the Joplin Empire Market row; Joplin Globe search RSS 429
- Elyria Farmers Market (Elyria, OH): city-run, city pages 404, no own Instagram; Unplugged Brewing: Third Thursday sponsor only; Elyria Apple Festival: annual; Chronicle-Telegram feed 404 and its search RSS is an HTML notice
- Cane Bay Farmers Market and Summers Corner Farmers Market (Summerville, SC): monthly markets at Berkeley Preparatory Academy and Rollings Middle School with no handle on any page read (Summers Corner is developer-run); Barnyard Farmers Market: Patch listing only; Coastal Coffee Roasters winter market: single listing; Live 5 News feed has 0 items, Journal Scene search RSS 429, What's Up Summerville events is HTML
- Twin Falls ID, Bartlett TN, Grand Island NE, Pocatello ID, Manhattan KS, Bowie MD, Midwest City OK, Springfield OH, Southaven MS candidates: see notFound; KOCO, Action News 5, Daily Memphian, East Idaho News: metro feeds or 403, not written
- Gallatin Farmers Market (Gallatin, TN): Saturdays May to September at 160 W Franklin St with 27 vendors, run by the Gallatin Area Chamber under the chamber's gallatinchamber account, so not listed; Square Fest: annual; WSMV is a Nashville station, chamber calendar has no feed
- Gravel Road Brewing (Middletown, OH): handle gravelroadbrewingco on its Google Sites page, but it is the venue across from MOAM and its own events were not readable; Downtown Middletown city farmers market: city-run, 2026 schedule unconfirmed; Merry Market: seasonal holiday storefront; Journal-News Middletown feed 429, WLWT is Cincinnati
- Restless Moons Brewing (Harrisonburg, VA): beer fest and one Shop Local Saturday market only, no handle on its pages; Alpine Goat Brewery: Weyers Cave; Harrisonburg Farmers Market events page has no ICS
- Troy Flea (Troy, NY): one undated blog mention; NEWS10 is already listed under Albany; Times Union search RSS is a token wall
- La Crosse City Hall Outdoor Market and Pearl Street Brewery Grit & Grain market (La Crosse, WI): see notFound; WXOW and News 8000 feeds 429
- PA Open Air Farmers Market (Harrisburg, PA): Farm Show Complex market on a tourism listing that now answers 410, no own site or handle; TheBurg feed answers 403 to our fetcher (the researcher read it), Pennsylvania Capital-Star is statewide
- Maine Street Market and Enid Brewing Company (Enid, OK): third-Saturday market on a stale TravelOK listing, brewery site shows no events and no Instagram; Enid News & Eagle search RSS 429
- Stillwater Farmers' Market at the Prairie Arts Center (Stillwater, OK): Saturdays and Wednesdays April to October plus winter Saturdays, own site stillwaterfarmersmarket.com links Facebook only, no Instagram in the raw page; Outdoor Market at Memory Lane Vintage Mall: tourism listing 410; Stillwater News Press search RSS 429
- Village of Wauwatosa BID / Discover Wauwatosa (Wauwatosa, WI): handle discoverwauwatosa on its site but its events are annual festivals (HartFest, TosaFest) and a Village Christmas Market known only from a search snippet; Urban Milwaukee feed timed out and is Milwaukee-wide
- City of Wentzville events ICS (Wentzville, MO): /events/?ical=1 returns the HTML page
- Hub City Makers Market (Hattiesburg, MS): monthly artist market in Town Square Park with a 2019 city listing only, hubcitymakersmarket.com/market answers 500, no handle
- Fly Llama Brewing (Biloxi, MS), Hegwood Community Market (Biloxi, MS): see notFound
- LiveNF Makers Market and Niagara Falls City Market (Niagara Falls, NY): see notFound; Niagara Falls USA events ?ical=1 is HTML
- North Prairie Farmer's Market (Minot, ND): Saturdays June 20 to Oct 25 on Broadway and first and third Tuesdays at Trinity Hospital with bakers, food artisans and makers, but its site links Facebook only; Atypical Brewery farmers bazaar: one July 2025 edition in the Minot Daily News, no site or handle; Downtown Minot (handle dtminot): annual Festival on Main and pub crawls only; KFYR is already listed under Bismarck; KXNET and Visit Minot ICS not written
- Broome County Regional Farmers Market (Binghamton, NY): year-round Saturday indoor market at 840 Upper Front Street run by Cornell Cooperative Extension under the general cce_broome account, so not listed; Markets of Broome feed: newest item April 2025; Binghamton Homepage (WIVT) feed works but WNBF and WBNG were written; Press & Sun-Bulletin 402, Visit Binghamton ICS 403
- Downtown RiverMarket and Monroe Farmers' Market (Monroe, LA), MainStreet Roswell Farmers Market (Roswell, NM), City of Olive Branch Farmers Market (Olive Branch, MS): see notFound; KRQE, WGRZ, WIVB, KSDK, KCCI, WSMV, WLWT: metro or statewide feeds, not written

#### Candidates that failed the code check (hosts lane 5)
- Janesville Gazette search RSS (Janesville, WI): HTTP 429 on our fetch
- hometownsource.com search RSS (Coon Rapids and Eagan, MN): HTTP 429 on three fetches after one 200
- Greenwich Sentinel feed (Greenwich, CT): robots.txt disallows our agent
- Bellevue Leader feed (Bellevue, NE): fetch failed (redirect to omaha.com)
- Morning Journal feed (Lorain, OH): HTTP 403; Hudson Reporter, Hudson County View, TAPinto Union City (Union City, NJ): HTTP 403
- Oneida County Public Market /events/?ical=1 (Utica, NY): 404, so the Market Calendar page is read instead
- Streets of Indian Lake /events/?ical=1 (Hendersonville, TN): returns the HTML page, so the events page is read instead
- Minnetrista farmers market page (Muncie, IN): dates render by script, 0 dated lines to our reader, so the row has no schedule
- The Examiner (examiner.net) feed (Blue Springs, MO): robots.txt disallows our agent
- Carpe Artista /events/?ical=1 (Smyrna, TN): answers with no events, so the farmers market page is read instead; smyrna.carpeartista.com/calendar/ answers 403 (bot check)
- downtownbluesprings.org and its Locable pages (Blue Springs, MO): HTTP 403
- kokomofarmersmarket.com (Kokomo, IN): does not resolve; hills-handr.com (Spring Hill, TN): does not resolve
- Visit Grand Forks market listing (Grand Forks, ND): 404; downtownforks.com/eventcalendar renders no dated lines, so the row has no schedule
- Dubuque Farmers Market events page (Dubuque, IA): Wix calendar, 0 dated lines, so the row has no schedule
- thefirestonect.com, themarket1115.com (Manchester, CT) and opebrewingco.com (West Allis, WI): render by script, no text or social links to our fetcher
- eaglemountain.gov feed and ICS (Eagle Mountain, UT): HTTP 403; Visit Owensboro ICS: HTTP 403; Lane County Farmers Market ICS: no response
- breweryartscenter.org (Carson City, NV): fetch failed; motherstewartsbrewing.com (Springfield, OH): HTTP 429
- davidstreetstation.com/events (Casper, WY): renders no dated lines off season, so the row has no schedule; /craft-vendor 404
- kingsportfarmersmarket.org (Kingsport, TN): home page renders no dated lines (closed for the season), so the city market page is the schedule
- Downtown Bozeman, Decatur Downtown, Kingsport city and Lane County Farmers Market ?ical=1 exports: return HTML, so events pages are read instead
- Downtown Joplin /events/?ical=1 (Joplin, MO): parsed to 1 event, kept as the ICS schedule
- East Idaho News feed (Pocatello, ID): HTTP 403; Albany Democrat-Herald, Joplin Globe, Journal Scene and Coeur d'Alene Press search RSS: HTTP 429; Times-News (Twin Falls) and Grand Island Independent: TollBit token wall; Valley Journals (Taylorsville): Cloudflare challenge
- cityofelyria.org market pages (Elyria, OH): HTTP 404; taylorsvilleut.gov pages: HTTP 403
- florissantoldtown.com (Florissant, MO): HTTP 403; lacrossedowntown.com (La Crosse, WI): renders by script, no text or links
- monroela.us pages and calendar RSS (Monroe, LA): HTTP 403; ULM Hawkeye feed: 403; vanishbeer.com (Leesburg, VA): 403
- TheBurg feed (Harrisburg, PA): HTTP 403 to our fetcher; Niagara Gazette, Journal-News Middletown, Enid News & Eagle, Stillwater News Press, Post and Courier, Loudoun Times-Mirror, WXOW, News 8000, Valley Breeze search or site RSS: HTTP 429
- Urban Milwaukee feed (Wauwatosa, WI): timed out
- visithersheyharrisburg.org and visitstillwater.org listings: HTTP 410; hubcitymakersmarket.com/market: HTTP 500; sacredcowri.com: does not resolve
- Downtown Minot, Niagara Falls USA and City of Wentzville ?ical=1 exports: return HTML; Visit Minot and seeroswell.com ICS exports work but are tourism bureaus, not hosts
- mainstreetenid.org/first-fridays (Enid, OK) and davidstreetstation.com/events: no dated lines, so those rows have no schedule
<!-- hosts-lane-5:end -->
<!-- hosts-lane-6:start -->
### Hosts lane 6: target cities 401 to 500 (2026-12-01)

The next 100 largest target cities that still had no host row after hosts lane 5 (populations about 46,316 down to 28,834, small regional cities and suburbs across 26 states), worked in batches of 25, largest first. 54 hosts in 43 cities joined `data/hosts.json` and 52 feeds in 45 cities joined `data/feeds.json`, under the same rules and the same code check as the lanes above (source page, events page and feed answered 200 with robots.txt allowing our agent; the handle appeared on a non-Instagram page unless marked search; an ICS returned a VCALENDAR with events; a feed parsed with an item under 60 days old). An events page that rendered no dates to the website reader was written with no schedule, and the row's notes say so. A suburb's row names a host inside the suburb itself; the metro's core-city hosts were already listed. Cities with no host sourced are listed in `data/hosts.json` under `notFound` so the next lane does not redo them.

| City | Hosts added | Feeds added |
|---|---|---|
| Alamogordo, NM | Alamogordo MainStreet (@alamogordomainstreet, website); Desert Trails Vendor Village (@deserttrailsvendorvillage) | none |
| Alexandria, LA | Alexandria Farmers Market (@alexandriafarmersmarket, website) | KALB |
| Altoona, PA | none | WTAJ; Altoona Mirror |
| Annapolis, MD | none | Eye On Annapolis |
| Bangor, ME | Downtown Bangor Partnership (@downtownbangor, website) | Bangor Daily News |
| Bartlesville, OK | none | none |
| Bella Vista, AR | none | none |
| Benton, AR | none | MySaline |
| Bettendorf, IA | none | none |
| Bixby, OK | none | none |
| Blacksburg, VA | Blacksburg Farmers Market (@blacksburgfarmersmkt, website) | NRVNews |
| Butte-Silver Bow, MT | none | KXLF |
| Carlsbad, NM | Carlsbad MainStreet (@carlsbadmainstreet, website) | Carlsbad Current-Argus |
| Cedar Falls, IA | none | none |
| Central, LA | none | none |
| Charlottesville, VA | Farmers Market at Ix (@farmersmarketatix, website); IX Art Park (@ixartpark) | Charlottesville Tomorrow |
| Chester, PA | none | none |
| Clovis, NM | none | Eastern New Mexico News |
| College Park, MD | none | College Park Here & Now |
| Concord, NH | Concord Arts Market (@concordartsmarket, website) | Concord Monitor |
| Coventry, RI | none | none |
| Covington, KY | Covington Farmers Market (@covingtonfarmersmarket, website) | LINK nky |
| Cumberland, RI | Phantom Farms (@phantomfarmsri, website) | none |
| Derry, NH | Derry Homegrown Farm & Artisan Market (@derryhomegrown, website) | none |
| Dover, DE | none | none |
| Dover, NH | none | none |
| Eagle, ID | none | none |
| Elizabethtown, KY | Hardin County Farmers Market (@hardincountyfarmersmarket, website) | none |
| Fairbanks, AK | none | KTVF |
| Farmington, NM | none | Tri-City Record |
| Florence, AL | First Fridays Florence (@firstfridaysflorence, website) | none |
| Florence, KY | none | none |
| Florence, SC | City Center Farmers Market (@citycenterfarmersmarket) | WBTW |
| Fond du Lac, WI | Downtown Fond du Lac Partnership (@downtownfdl, ics) | KFIZ |
| Fort Mill, SC | Anne Springs Close Greenway (@ascgreenway, website) | none |
| Georgetown, KY | none | none |
| Gillette, WY | none | County 17 |
| Grants Pass, OR | Grants Pass Growers Market (@grants_pass_growers_market, website) | Grants Pass Tribune |
| Greer, SC | Greer Farmers Market (@greerfarmersmarket, website) | none |
| Hagerstown, MD | Historic City Farmers Market (@historic_city_farmers_market, website); Main Street Hagerstown (@downtownhagerstown, ics) | LocalNews1.org |
| Helena, MT | Helena Farmers' Market (@helenafarmersmarket, website) | KTVH |
| Hilton Head Island, SC | Hilton Head Community Market (@hhicommunitymarket, website); The Shops at Sea Pines Center (@seapinescenter, website) | Local Life |
| Hobbs, NM | none | Hobbs News-Sun |
| Hopkinsville, KY | none | Hoptown Chronicle |
| Hot Springs, AR | Hot Springs Farmers' Market (@hotspringsfarmersmarket, website) | none |
| Houma, LA | none | Houma Times |
| Huntington, WV | The Wild Ramp (@thewildramp) | WSAZ; WOWK |
| Hutchinson, KS | Reno County Farmers Market (@rcfmks, website); Third Thursday Downtown Hutchinson (@thirdthursdayks, website) | none |
| Independence, KY | none | none |
| Jeffersontown, KY | none | none |
| Johnston, RI | none | none |
| Juneau, AK | Juneau Arts & Humanities Council (@juneau_arts_council, website) | KTOO; Juneau Empire |
| Kalispell, MT | Downtown Kalispell Association (@downtownkalispell, website) | Flathead Beacon |
| Kearney, NE | Kearney Area Farmers Market (@kafmnebraska) | none |
| Keizer, OR | none | none |
| Kuna, ID | Farmers Alley Market of Kuna (@farmersalleymarketofkuna, website) | none |
| Lake Oswego, OR | none | Lake Oswego Review |
| Laramie, WY | Laramie Farmers Market (@laramiefarmersmarket); Laramie Local Market (@laramielocalmarket, website) | none |
| Laurel, MD | none | The Laurel Independent |
| Leavenworth, KS | Leavenworth Farmers Market (@lvfarmersmarket, website) | none |
| Leawood, KS | none | none |
| Lewiston, ID | none | none |
| Lewiston, ME | none | Sun Journal |
| Marion, IA | none | none |
| Meridian, MS | The MAX (@msartsorg, website) | The Meridian Star; WTOK |
| Merrimack, NH | none | none |
| Morgantown, WV | Morgantown Farmers Market (@morgantownmkt, website); WV Moonlight Market (@wvmoonlightmarket, website) | The Dominion Post |
| Muskogee, OK | none | none |
| Myrtle Beach, SC | none | WMBF; WFXB |
| Newark, DE | none | none |
| Nicholasville, KY | none | Jessamine Journal |
| Norristown, PA | none | none |
| North Providence, RI | none | none |
| Opelika, AL | none | Opelika Observer |
| Owasso, OK | Owasso Farmers and Artisan Market (@owassofarmandartisanmarket) | none |
| Paragould, AR | none | none |
| Parkersburg, WV | Downtown PKB (@downtown_pkb, website) | WTAP; Parkersburg News and Sentinel |
| Phenix City, AL | none | none |
| Pine Bluff, AR | none | Deltaplex News |
| Post Falls, ID | none | none |
| Prattville, AL | none | none |
| Rexburg, ID | Rexburg Farmers Market (@rexburgfarmersmarket, website) | none |
| Richmond, KY | none | none |
| Rochester, NH | none | none |
| Salem, NH | Salem NH Farmers Market (@salemnhfarmersmarket, website) | none |
| Salina, KS | Salina Downtown Inc (@salinadowntown) | KSAL News |
| Salisbury, MD | Downtown Salisbury (@downtownsalisburymd, website) | WBOC; WMDT |
| Shawnee, OK | none | none |
| Sherwood, AR | none | none |
| South Kingstown, RI | none | none |
| Spartanburg, SC | Hub City Farmers' Market (@hubcityfm, website) | WSPA |
| State College, PA | State College Farmers Market (@statecollegefarmersmarket); North Atherton Farmers Market (@northathertonfarmersmarket); Pop Up Ave (@popupave, website); Downtown State College Improvement District (@downtownstatecollege, website) | Onward State |
| Sumter, SC | Sumter Farmers Market (@sumterfarmers, website) | none |
| Tupelo, MS | Downtown Tupelo Main Street Association (@downtowntupelo, website) | WTVA |
| Vestavia Hills, AL | none | none |
| West Fargo, ND | SheyWest (@sheywestnd, website) | none |
| West Warwick, RI | none | none |
| Wilkes-Barre, PA | none | Times Leader |
| Woonsocket, RI | none | none |
| York, PA | Central Market York (@centralmarketyork); Downtown Inc York (@downtownyorkpa, website) | FOX43 |

#### Not filled (hosts lane 6)
- Farmington, NM (hosts lane 6, 2026-12-01): Farmington Growers Market at the Farmington Museum and Visitor Center, 3041 E Main (Saturdays 8am-noon and Tuesdays 4:30-8pm, listed on farmingtonnm.org, the visitors bureau site, whose only account is the bureau's visit_farmington; no market handle on any page read), Downtown Makers Market at Orchard Park, 101 N Orchard (Thursdays 3pm to dusk, June 4 to September 24, 2026, run by the Northwest New Mexico Arts Council with the city, $8 drop-in vendor fee, but no Instagram on the city event page and no arts council handle found), Moonlight Market and Starry Night Handmade Market (city event pages, no dates or handle), Rambler Taproom, Three Rivers Brewery and Juniper Coffee Eatery (no vendor market evidence); feed only (Tri-City Record; KOB is Albuquerque)
- Post Falls, ID (hosts lane 6, 2026-12-01): River City Market & Music at The Landings and Falls Park, 305 N Spokane St (Wednesdays 5:30-8:30pm for six weeks, July 29 to August 19, 2026, 50-60+ vendors, run by the Post Falls Chamber with a Facebook page only), Post Falls Brewing at 112 N Spokane St (handle post_falls_brewing_co on postfallsbrewing.com but rotating food trucks only, no vendor pop-ups), Downdraft Brewing and Selkirk Abbey Brewing (food trucks only), older library, Lions and Garden Plaza markets (no current evidence); no feed found (cdapress.com 403, postfallspress.com fails its certificate check)
- Wilkes-Barre, PA (hosts lane 6, 2026-12-01): Wilkes-Barre City Farmers Market on Public Square (Thursdays 10am-3pm, June 18 to November 12, 2026, dozens of vendors, city-run and posted under the city's account, no dedicated Instagram; the city's market page answers 404), Downtown Wilkes-Barre (handle downtownwilkesbarre on downtownwilkesbarre.org, but its calendar renders no vendor series or dated events to our reader and its Holiday Market is a one-off), Valley Farm Market at Wyoming Valley Mall (Wilkes-Barre Township, Fridays April to October 2026, Discover NEPA listing only, no Instagram), Valentine's Craft Show and the Brewsterhout Rooftop Party (one-offs); feed only (Times Leader; Citizens' Voice /feed/ 403, Discover NEPA and NEPA Scene already listed under Scranton)
- Woonsocket, RI (hosts lane 6, 2026-12-01): Farm Fresh Woonsocket Market at Thundermist Health Center, 25 John A Cummings Way (Tuesdays 3-6pm, July 7 to October 27, 2026 per the Farm Fresh RI guide, run by Thundermist with Farm Fresh RI, no market-specific account and the Thundermist event page 404), Stadium Theatre Makers Market at 28 Monument Square (November 14, 2026, the theatre's first, one-off; stadium_theatre is a performing arts venue account), a 2014 downtown craft market by River Island Park (likely defunct), Global Market at the Museum of Work and Culture (appears annual), Main Street Holiday Stroll and Autumnfest (annual); no feed found (Valley Breeze 429 again; WPRI is Providence)
- Altoona, PA (hosts lane 6, 2026-12-01): Altoona Farmers Market at Heritage Plaza on 11th Ave (Thursdays 11am-2pm May to October per the Altoona Mirror, June 2026; operator not named, no site or Instagram found), Center City Market at 1306 11th Ave (seven-business food court and retail hall opened April 2025, permanent retail, no site or handle), Blair Creators Festival (annual, May 2, 2026), ArtsAltoona seasonal art market and Christkindl Market (annual, no handle found), Blooms on the Block vendor event (August 1, 2026, one-off), Levity Brewing and Iron Pint (no vendor market evidence), the 2016 Downtown Night Market (no evidence it still runs); feeds only (WTAJ, Altoona Mirror)
- Marion, IA (hosts lane 6, 2026-12-01): Uptown Marion Market at 1070 7th Ave and City Square Park (2026 dates June 13, July 11, August 8 and September 26, 8am-noon, 40+ vendors, run by the Marion Chamber and Uptown Marion Main Street, but marioncc.org links only the chamber's marioniachamber account), Marion Farmers Market at Taube Park (2010 reference, no site or handle), Marion Winter Market at the American Legion and the Made in Iowa markets (event pages only, no handle), Marion Arts Festival (annual, May 16, 2026); no feed found (The Gazette /feed/ 404, mariontimes.com does not resolve; KCRG is Cedar Rapids)
- Cedar Falls, IA (hosts lane 6, 2026-12-01): Cedar Falls Farmers Market at Overman Park, 316 W 3rd St (Saturdays 8:30am-noon, May 2 to October 31, 2026 per the KHAK guide and the UNI local food guide, with a Square site that prints no social links and a Facebook page; search found no Instagram), College Hill Farmers Market on College Street (older listings only, no site or handle), Community Main Street (communitymainstreet.org shows an Instagram icon with the placeholder @handlehere; Artapalooza and the District Street Party are annual), The Pear Fair (annual, September 26, 2026), Paha Cider and SingleSpeed Brewing (no recurring vendor pop-ups found); no feed found (KWWL 404 and 429, wcfcourier.com /feed/ 404)
- Hobbs, NM (hosts lane 6, 2026-12-01): Hobbs Farmers Market at Green Meadows Park, 4300 N Lovington Hwy (Saturdays 9am-1pm, June 13 to October 31, 2026 per a SENM Events listing; older listings say Del Norte Park; no organizer, site or Instagram found), Hobbs Downtown Night Market at Shipp Street Plaza, 130 W Broadway (a 2026 festival guide lists May 30 and June 27; no organizer, site or handle, and the Hobbs MainStreet page could not be found), Drylands Brewing taproom (no vendor series), Hobbs Chamber of Commerce (chamber account, parades only); feed only (Hobbs News-Sun; the Lea County Tribune feed's newest item is March 2025)
- Annapolis, MD (hosts lane 6, 2026-12-01): Anne Arundel County Farmers' Market at Riva Rd and Harry Truman Parkway (year-round, Facebook only, aacofarmersmarket.com redirects to an unrelated site), First Sunday Arts Festival on West Street (first Sundays May to November, Inner West Street Association; firstsundayarts.com prints no Instagram), Naptown Flea (vintage and night markets at changing venues, Feb 1, June 14, Oct 30 and Nov 22, 2026, 25+ vendors, but no own site and a handle seen only in search listings with two spellings), Makers of Maryland's monthly Anchors and Artisans market at Annapolis Town Center (a statewide organizer whose account is shared across cities; the center's own site lists no events), Annapolis Holiday Market and West Annapolis Holiday Market (annual), Annapolis Night Market on Dock Street (one 2024 listing); feed only (Eye On Annapolis; Capital Gazette 403)
- Myrtle Beach, SC (hosts lane 6, 2026-12-01): Valor Park Farmers Market at The Market Common, 1120 Farrow Parkway (Saturdays 10am-2pm, April to December 19, 2026, run by the Waccamaw Market Cooperative, whose site waccamawmarkets.org links Facebook only; The Market Common's own marketcommonmb account and Events Calendar ICS list restaurant specials and trolley tours, not the market), Myrtle's Market at Mr Joe White Ave and Oak St (Wednesday, Friday and Saturday 9am-2pm, April 15 to October 29, city-run with no dedicated Instagram), International Culinary Institute Farmers Market, 920 Crabtree Lane (Thursdays noon-3pm, no handle); feeds only (WMBF, WFXB; WBTW is listed under Florence)
- Georgetown, KY (hosts lane 6, 2026-12-01): Scott County Farmers Market at N Broadway and Washington St (Saturdays 8:30am-12:30pm, Mother's Day weekend to the end of September, new pavilion in May 2025; scottcountykyfarmersmarket.com prints only a Facebook link and a 2024 footer), First Fridays in Historic Downtown Georgetown (one December 4, 2026 listing on the tourism site, whose account gotogtownky is the bureau's), Country Boy Brewing (music and trivia only), Georgetown Peddlers Mall and Harvest Moon Jubilee (one-offs); no feed found (News-Graphic 429, georgetownnewsgraphic.com does not resolve)
- Bettendorf, IA (hosts lane 6, 2026-12-01): Bettendorf Farmers' Market at 2850 18th St (Mississippi Valley Growers' Association, roughly May to October on Monday and Thursday afternoons and Saturday mornings per directories; no own site, mvgaiowa.com does not resolve, no Instagram), Indoor Farmers' Market at the Isle, 1850 Lady Luck Parkway (winter, no handle), State Street Market (old Bettendorf Business Network listing), Five Cities Brewing, Crawford Brew Works and Twin Span Brewing (no vendor market evidence), the Riverfront and TBK Bank Sports Complex (no recurring markets); no feed found (bettendorfnews.com does not resolve; WQAD is Moline, The Reader is listed under Davenport)
- Dover, DE (hosts lane 6, 2026-12-01): Downtown Dover Partnership (handle downtown.dover on downtowndoverpartnership.com, but its readable events page lists only Paint Dover and WinterFest, both annual, and the First Friday, First Saturday and farmers market pages answer 404), Downtown Dover Farmers Market at Legislative Mall (Saturdays July 25 to November 7, 2026, 8am-1pm with food trucks; Facebook page only), Capital City Farmers Market at Loockerman Way Plaza, 126 W Loockerman St (alternate Wednesdays and Fridays per Visit Delaware Villages; no own site or Instagram), Rail Haus beer garden, 92 N West St (weekly Thursday Night Markets 5-9pm July to early September with local vendors per Visit Central Delaware, no handle on any page read and no 2026 dates), Restoring Central Dover pop-up market (one-off, May 29, 2026); no feed found (Dover Post feed has no items, Delaware State News 404; WBOC is Salisbury, Delaware LIVE is statewide)
- Prattville, AL (hosts lane 6, 2026-12-01): Prattville Farmers Market at The Grove, 305 Doster Road (Saturdays June to August 2026, 7am-noon, city-run and promoted on the city page and city Facebook only), Prattville Christmas Market at Spillway Park Pavilion (city event, Thursday to Saturday evenings in December 2026), Food Truck Fridays / Beats & Eats (city series), Parade of Pumpkins and Fall Farmers Market (one-day city events), Prattville Creative Arts Center (art shows only); the city calendar's ICS is the city's own; no feed found (Prattville Progress fails its certificate check; WSFA and WAKA are Montgomery)
- Lake Oswego, OR (hosts lane 6, 2026-12-01): Lake Oswego Farmers' Market at Millennium Plaza Park, 200 First Street (Saturdays mid-May to October, 8:30am-1:30pm, 80+ vendors, run by city Parks & Recreation; the city market page links only the cityoflakeoswego account), Oswego Creative Showcase at 380 A Ave (monthly three-day art and craft market Friday to Sunday, September 2026 to April 2027, known from an aggregator listing only, no site or account), Oswego Heritage House holiday market and the Festival of the Arts (annual); feed only (Lake Oswego Review; KPTV is Portland)
- Richmond, KY (hosts lane 6, 2026-12-01): Madison County Farmers Market (Saturdays May to October 9am-1pm at 1238 Barnes Mill Rd per findhomegrown and the state list, Thursdays at EKU or Irvine McDowell Park; Facebook page only, no site or Instagram), Downtown Richmond Farmers Market on First Street (thin LandCAN listing, no dates or social), Richmond Mainstreet (no Kentucky site or Instagram found), Market on Main (Brandenburg, not Richmond); no feed found (Richmond Register /feed/ 404; WKYT is Lexington)
- Keizer, OR (hosts lane 6, 2026-12-01): Keizer Sunday Market at Heritage Park (Sundays June to Labor Day 10am-2pm per a Keizer Chamber listing dated 2013 with Salem Saturday Market boilerplate; no 2026 evidence and no handle), KeizerFEST (May 14-17, 2026), Riverwalk Art Fair, Holiday Lights Parade and Festival Market Place (annual), Keizer Chamber (chamber account only); every other market found is Salem's; no feed found (Keizer Times /feed/, /rss and ?feed=rss2 return HTML or 404; Salem Reporter is Salem)
- Pine Bluff, AR (hosts lane 6, 2026-12-01): Pine Bluff Farmers Market at Saracen Landing, 200 Lake Saracen Drive (Saturdays 7am-1pm June to October per explorepinebluff.com/farmers-market, which links only the tourism Facebook page; no Instagram), Pop Up in the Bluff by Pine Bluff Downtown Development (annual fall event, about 38 vendors), Forward Fest (annual), Pine Crest Flea Market (weekend flea, no site or handle); feed only (Deltaplex News; KARK and THV11 are Little Rock, the Pine Bluff Commercial is Lee)
- Lewiston, ME (hosts lane 6, 2026-12-01): Lewiston Farmers' Market (lewistonfarmersmarket.com: Sundays May to November 9:30am-1pm, summer at Bates Mill, 2 Oxford St, winter at the YWCA, 130 East Ave, run by the Lewiston Farmers' Market Association, next season from May 7, 2027; the raw site prints only a Facebook link and search found no Instagram), Lewiston Fall and Spring Artisan and Craft Fairs at the Armory and the MidWinter Makers Market in the Downtown Lewiston Art District (annual), Auburn Indoor Food and Craft Market (city posting, no own account), Maine Art Market, L/A Arts, Bates Mill and Baxter Brewing (no recurring vendor program or handle); feed only (Sun Journal; Press Herald and WMTW are Portland)
- Phenix City, AL (hosts lane 6, 2026-12-01): Phenix Fresh Open Air Market at the Garrett Harrison Stadium lot, Stadium Drive (Alabama Extension events from 2024; no site, handle or 2026 evidence), Russell County Farmers Market, 1500 14th St (directory listings of Saturdays May to November and Thursdays; no site or handle), Phenix City Growers Market, Historic Open Air Market and Countryside Farm Stand (one low-authority directory), riverfront and amphitheater one-off festivals, Crawford Market Days (one day), Chattahoochee Brewing Company (taproom, no vendor evidence); no feed found (phenixcitizen.com does not resolve; WRBL is Columbus, Georgia)
- Bartlesville, OK (hosts lane 6, 2026-12-01): Bartlesville Area Farmers Market at Frank Phillips Park, Frank Phillips Blvd and Keeler Ave (Saturdays May through October 8-11:30am, run by the Bartlesville Area Farmers Market Association; bartlesvillefarmersmarket.com prints no Instagram link and search found none), Market in the Ville, 219 SE Frank Phillips Blvd (year-round indoor market whose only Instagram is a beef producer's), After-Market Market, 311 S Dewey (second Saturdays May to September 2024 under the tourism account visitbville, no 2026 evidence), Makers Market on 2nd Street, Washington Park Mall Indoor Farmer's Market and Farm Hippie Farmers Market (listings only), Price Tower (no recurring vendor program); no feed found (bartlesvillemonthly.com /feed/ 404, bartlesvilleradio.com 429, Examiner-Enterprise 404)
- Vestavia Hills, AL (hosts lane 6, 2026-12-01): Vestavia Hills Farmers Market at Scout Square, 1032 Montgomery Hwy (Wednesdays 9am-1pm spring to mid-September, about 25 vendors with crafts, run for the Vestavia Hills United Methodist Church food pantry; no site or own Instagram), Mudtown Makers Market in Cahaba Heights (2024 spring pop-up by the Vestavia Hills Arts Council and Cahaba Heights Local, no handle), VHBC Makers Market & Craft Fair (annual), Cahaba Brewing markets (Birmingham), Murphree's Market and Andy's Farmers Market (retail produce stands); no feed found (vestaviavoice.com /feed/ 404; Bham Now is listed under Birmingham)
- Benton, AR (hosts lane 6, 2026-12-01): Benton Farmers Market, 125 W Ashley Street (Saturdays 8am-noon, April to July per the city page; city-run with a Facebook page, the city page links only the parks and city accounts), Third Thursday Street Festival downtown (third Thursdays April to September with vendors, food trucks and a beer garden; host and account not found), Craftin' It Up and Amplify Festival (annual); feed only (MySaline; bentonar.gov/events 404, The Saline Courier has no RSS)
- Clovis, NM (hosts lane 6, 2026-12-01): Clovis MainStreet at 621A Main Street (runs a Maker's Market with Curry County per undated vendor agreements, $25 a booth, and a 2017 story describes monthly Second Saturdays, but clovismainstreet.org shows only a Christmas Light Parade and prints no Instagram; no 2026 schedule), the Clovis farmers market (seasonal July to October Saturdays and Tuesdays per old listings that disagree on the site, no site or Instagram, no 2024-2026 source), no brewery or coffee pop-up found; feed only (Eastern New Mexico News; KRQE is Albuquerque)
- Muskogee, OK (hosts lane 6, 2026-12-01): Muskogee Farmers Market at the Civic Center pavilion, 425 W Okmulgee Avenue (Saturdays about 8am-noon April to October plus Wednesdays mid-May to mid-August per a 2025 Visit Muskogee listing; muskogeefarmersmarket.com links Facebook only and search found no Instagram), Depot Green / All Aboard Thursday in the Depot District, 837 E Okmulgee (third Thursdays of April, May, June, September and October with street vendors, food trucks and vendor applications, run by Muskogee Parks & Recreation under its department account muskogeeparks, updates on a Facebook page), Muskogee Brewing Company (music only), Papilion Garden & Crafts Market at Honor Heights Park (run ended May 2, 2026), Queen City + Co. (one 2023 pop-up), Red Shed and Grand flea markets (no schedule or handle); no feed found (Muskogee Phoenix is Lee, muskogeenow.com's newest item is March 2024; KJRH is Tulsa)
- Coventry, RI (hosts lane 6, 2026-12-01): Community Roots Farmers Market at TLC Coventry, 2501 Nooseneck Hill Road (Saturdays 2-4pm May to October, 2026 season from May 16, moving to Coventry Gardens on Tiogue Ave in November and December as the Merry Market; Facebook page only, no site or Instagram), Coventry Farmers Market at the Paine House Museum, 7 Station St (2021 state inventory; the town page answers 404), Parks and Recreation Winter Wonderland Craft Fair and the library's Artisan Fair (annual), Soul Sanctuary holiday market (December 12, 2026) and the Polish National Alliance bazaar (November 21, 2026), no brewery or cidery found; no feed found (WPRI is Providence)
- Norristown, PA (hosts lane 6, 2026-12-01): Norristown Farmers Market at 15 E Main St (Montco Hunger Solutions; a 2015 Patch story says Thursdays 11am-3:30pm, directories rely on 2023 USDA data; no site, Instagram or 2026 schedule), Five Saints Distilling, 129 E Main St (handle fivesaintsdistilling in its footer, but it sells at farmers markets rather than hosting them), Von C Brewing, 1210 Stanbridge St (rotating food trucks and a calendar page with no vendor market and no Instagram link in the raw page), Elmwood Park Zoo (nothing found), St. Sophia Food & Craft Fair (annual); no feed found (Times Herald 403, montco.today 403; WHYY and PhillyVoice are Philadelphia)
- Butte-Silver Bow, MT (hosts lane 6, 2026-12-01): Butte Farmers Market on West Park Street in Uptown Butte (Saturdays 8am-1pm, May 16 to October 10, 2026, 22 markets, run by Mainstreet Uptown Butte with $25-$50 weekly vendor spaces for Montana-made goods; mainstreetbutte.org prints only a Facebook link and search found no Instagram for the market or for Mainstreet Uptown Butte), Headframe Spirits, 21 S Montana St (handle headframespirits in its footer, no vendor market), Quarry Brewing (no vendor evidence), Little Red Truck's Vintage and Artisan Market at Front Street Station (2023, 60+ vendors, no 2026 dates), Summer Market & Cruise Night at Clark Park (August 12, 2026, one-off); feed only (KXLF; Montana Standard 429, Montana Free Press is statewide)
- Opelika, AL (hosts lane 6, 2026-12-01): Opelika Main Street (opelikamainstreet.org, handle downtownopelika in the footer, but its events are annual: Coffee Crawl April 11, 2026, Holiday Pub Crawl December 12, Christmas in a Railroad Town, Spring Open House, and its events page answers 404), Food Truck Friday (Opelika Chamber, about the third Friday monthly with 20+ food vendors on N Railroad Ave, chamber account only), Lunch at the Chamber (Mondays 11am-2pm with rotating food trucks and pop-up vendors through November 30, 2026, chamber account only), O Grows Farmers Market, 1103 Glenn St (Auburn University program, Facebook only), Parkway Farmers Market (retail produce stand), Red Clay Brewing, 704 N Railroad Ave (annual Fall Bash and food-truck nights only), On the Tracks craft fair (October 9, 2026); feed only (Opelika Observer; WSFA is Montgomery, WTVM is Columbus)
- North Providence, RI (hosts lane 6, 2026-12-01): North Providence Farmers Market (the town page says it has been suspended since 2017), Providence Brewing Company taproom at 1920 Mineral Spring Ave (listed closed), North Providence Union Free Public Library Holiday Bazaar (December 5, 2026) and the Fall Festival at Notte Park (September 20, 2026), both annual; every other market found is Providence's; no feed found (the town site's feed is government notices, valleybreeze.com/feed 404; Rhode Island Monthly is listed under Providence, WPRI is Providence)
- Lewiston, ID (hosts lane 6, 2026-12-01): Slow Down Market in the lot beside The Storm Cellar, 835 Main St (downtown flea and farmers market Saturdays 10am-2pm April to October, 2025 season April 5 to October 25, started by Storm Cellar co-owner Caleb Warner and other Main Street business owners per a 2024 Lewiston Tribune item; the slowdownmkt handle appears only on a MarketSpread listing, there is no own site and the 2026 season is unconfirmed), Lewiston Farmers Market at 2120 Thain Grade (Saturdays 8am-noon June to late September, 50+ vendors; Facebook page only), Clarkston Farmers Market and Thursday Night Market and Riverport Brewing (Clarkston, Washington), Beautiful Downtown Lewiston (old LocalHarvest text only); no feed found (Daily Fly's robots.txt disallows our agent, KLEW's Arc feed returns HTML, Lewiston Tribune search RSS 403)
- College Park, MD (hosts lane 6, 2026-12-01): Hollywood Farmers Market at the Hollywood Shopping Center, 9801 Rhode Island Ave (every Saturday 10am-2pm, resident-started in 2013, produce and craft vendors with a vendor inquiry form; hollywoodmarket.org prints no social links at all and search found no Instagram, though a 2024 county directory lists one), College Park Farmers Market at 5211 Paint Branch Pkwy (Saturdays 8am, April 25 to November 21, 2026; Facebook page only), Downtown College Park Farmers Market at the City Hall lot, 4500 Knox Road (Sundays, managed by KSM Marketing LLC; no site or Instagram found), UMD Farmers Market at Tawes Plaza (Wednesdays 11am-3pm in spring and fall under UMD Dining), The Hall CP and the Discovery District (no recurring vendor markets found); feed only (College Park Here & Now; The Diamondback's robots.txt disallows our agent)
- Chester, PA (hosts lane 6, 2026-12-01): Philadelphia Union small business market at the WSFS Bank Sportsplex (a 2024 promo page only; team-wide account), Winter Market Pop Up at the Boys & Girls Club of Chester, 201 E 7th Street (December 5, 2026, one-off), Roots Country Market (a November 1, 2026 listing with no detail), Chester Riverfront Ramble (annual, 2015 listings), searches for a Chester farmers market or Chester Made return West Chester, Chester County, Chester NJ and Chester SC; no feed found (Delaware County Daily Times 403)
- Leawood, KS (hosts lane 6, 2026-12-01): Park Place Farmers' Market on 116th Place between Ash and Rosewood (Saturdays 7:30am-noon May to October in 2022 listings, about 20 vendors, farmersmarket@parkplaceleawood.com; parkplacefarmersmarket.com does not resolve, Facebook page only, and the Park Place development's own site and account parkplaceleawood list Santa events only), KC Organics farmers market at Barkley Square, 11551 Ash Street (Wednesdays 10am-2pm May to October; no site or Instagram), Chick Events tented shopping events at Town Center Plaza (May 3-4, 2026, twice a year), Hawthorne Plaza holiday market (November 14, 2026) and Handmade Holidays (one-offs); no new feed (Johnson County Post is listed under Overland Park and Shawnee; KCTV5 is Kansas City)
- Dover, NH (hosts lane 6, 2026-12-01): Dover Farmers' Market (Wednesdays June to October, 3:30-6:30pm, at Nebi Park per a 2026 listing, run by Seacoast Eat Local, whose seacoasteatlocal account is shared with its Portsmouth, Exeter and Durham markets), Dover Main Street (dovermainstreet.org, handle dovermainstreet; monthly First Friday / Shop Local Late with shops open late and art pop-ups, no vendor market on its site), Garrison City Beerworks, 455 Central Ave (handle garrisoncity; taproom and private events only), Cochecho Arts Festival (annual, July 10 to August 14, 2026, no vendor booths), Apple Harvest Day (October 3, 2026) and the Dover Witches Market (annual, October); no feed found (Seacoast Current is a regional Seacoast site)
- Gillette, WY (hosts lane 6, 2026-12-01): Gillette Saturday Farmers Market (founded 2010 by the Campbell County Master Gardeners, summer at the Gillette College Tech Center lot, 819 Country Club Rd, Saturdays roughly May to October, winter inside the Tech Center; the Wyoming Extension directory references Facebook only, no site or Instagram), Downtown Gillette Farmers Market at 118 S Gillette Ave (a LocalHarvest listing last updated January 2025, 25+ vendors, no site or handle), Gillette Main Street, 314 S Gillette Ave (3rd Street Plaza events, Downtown Yard Sale July 18, 2026, Brews & Cruise September 12, Oktoberfest September 26, Winter Walk December 3; the raw site shows Facebook only and search found no Instagram), Gillette Brewing Company (closed), Big Lost Meadery, 105 Warren Ave (handle biglostmead, taproom only), CAM-PLEX, 1635 Reata Drive (handle camplex_events, craft fairs and an annual Christmas Farmers Market, no recurring series); feed only (County 17)
- Florence, KY (hosts lane 6, 2026-12-01): Boone County Farmers Market, 1961 Burlington Pike (Burlington, not Florence; UK Extension run, May 9 to October 31, 2026, only the extension office account boonekyext), Biscuits & Jam Farmers Market at 112 Fairgrounds Circle (directory listing only, site parked), Triple Crown Market at 642 Mt Zion Rd (twice-a-year craft market, March 28, 2026, no handle), Holiday Market at the Crescent Event Center (December 3, 2026) and the Ultimate Holiday Craft Expo at the Hilton Cincinnati Airport (December 6, 2026), annual, Florence Y'alls ballpark (handle florenceyallsbaseball; a Halloween vendor event only), Florence Mall (handle florencemall; no pop-up market found), Brew Practitioners and Boone County Distilling (no vendor market); no new feed (LINK nky is listed under Covington; the Northern Kentucky Tribune is regional)
- Rochester, NH (hosts lane 6, 2026-12-01): Rochester Farmers Market at the Rochester Common ballfield (Tuesdays 3-6pm June to fall, city-run; rochesternhfarmersmarket.com answers 521 and the only Instagram on the city news site is the city's rochester_nh), Rochester Downtown Farmers' Market at 60 Wakefield St (stale Foraged listing), Rochester Main Street, 39 South Main Street (15 annual events including the Kids Summer Series June 28 to August 19, 2026 with vendors, the Halloween Spooktacular with vendor sign-up and the Festival of Trees December 3-5; the site shows Facebook only), Eleventh Artisan and Craft Fair (November 21, 2026), Shop 'Til You Drop craft fair and Long Acre Farms Artisan Market (August 2, 2026), annual; no feed found (the city's Rochester Post is a government news site; Seacoast Current is regional)
- Nicholasville, KY (hosts lane 6, 2026-12-01): Nicholasville Farmers Market at 717 N Main St (Saturdays 9am-1pm late April to October; Facebook only on MarketSpread, the listed site does not resolve, no Instagram), The Oaks event venue at 205 W Oak Street (handle theoaks_ky on theoaksky.com, which hosted a Downtown Nicholasville Makers Market and a December 14, 2024 Christmas market per a MarketSpread listing, but the site itself is a Venue 1920 booking page with no market schedule or 2026 dates), Downtown Days (September 11-13, 2026) and the St. Nich Christmas Festival (annual, city account), Downtown Nicholasville Markets and Events (Facebook page only); feed only (Jessamine Journal)
- Eagle, ID (hosts lane 6, 2026-12-01): Eagle Saturday Market at Heritage Park, 185 E State St (city-run handmade, produce and food market since 2002, Saturdays May 2 to September 26, 2026, 9am-1pm, about 37 vendors a week and 54 for the December 5, 2026 Eagle Country Christmas, applications in February 2027; its MarketSpread listing links the city Parks and Recreation department account eagleparksandrecreation and the city page links the city's cityofeagleid, neither a market account), Eagle Fun Days (annual), Eagle Island State Park (no vendor events found); no feed found (KIVI is Boise and already listed)
- Sherwood, AR (hosts lane 6, 2026-12-01): Sherwood Farmers Market at Sherwood Forest, 1111 W Maryland Ave (Tuesdays 4-7pm with 13 vendors per a 2017 Arkansas Leader article; no current evidence, site or handle), Keep Sherwood Beautiful evening market (2012 article, defunct-looking), City of Sherwood Winter Fest and Christmas market at City Hall Park (annual, city account), DREAM Community Marketplace (October 10, 2026, one-off), The Greens at North Hills fireworks and food trucks (July 2026, one-off), Flyway Brewing's pop-up market (North Little Rock); no feed found (The Arkansas Leader is Jacksonville's weekly)
- Bella Vista, AR (hosts lane 6, 2026-12-01): Bella Vista Farmers & Makers Market at 10 Sugar Creek Center (Sundays 7:30am-1pm, May 3 to October 4, 2026 and April 11 to October 3, 2027, more than 35 handmade or home-grown vendors a week with a weekly vendor map and a vendor application at bvfm.org/apply, run by Bella Vista Farmers & Makers Market LLC with the city as presenting sponsor; bvfm.org prints no Instagram link in its raw pages, the bv_farmers_makers_market handle appears only on its MarketSpread listing and search found no account; the city market page answers 404), no brewery or coffee pop-up found; no feed found (the Weekly Vista is an Arkansas Democrat-Gazette paper)
- South Kingstown, RI (hosts lane 6, 2026-12-01): South Kingstown Farmers Market at 25 West Independence Way, Kingston (Saturdays 8:30am-12:30pm year-round, outdoors May to October and indoors November to April, since 1982, 2026-27 vendor applications open; southkingstownfarmersmarket.org prints only a Facebook link and no Instagram), Whalers Brewing Company, 1174 Kingstown Road, Wakefield (Field of Artisans summer Tuesday taproom pop-ups in past years; whalersbrewing.com times out for our fetcher, no handle on any page read), Fayerweather Craft Guild monthly craft fair in Kingston (undated), Marina Park Tuesday market (old listings), Peacedale Fall Arts and Eats Market (October 17, 2026) and Ocean State Artisans Holiday Market (November 27-28, 2026), one-offs; no feed found (The Independent search RSS 429)
- Shawnee, OK (hosts lane 6, 2026-12-01): 177 Farmer's Market off Highway 177 in the Phelps Equipment Rental lot (Saturdays 9am-2pm late spring to early fall with food trucks; Facebook only per visitshawnee.com), Pottawatomie County Farmers Cooperative Market, 2321 N Broadway (Saturdays 8am-2pm and Wednesdays May to October per directories; no site or Instagram), Crow's Market on Main (Facebook only), Monks' Marketplace (no schedule or Instagram), Farmers Market at OneSixty and Country Gals Farmers' Market (directory only), Wanderlust Market and the Shawnee Craft Festival at the Heart of Oklahoma Expo Center (past one-offs); the visitshawnee account is the tourism bureau's; no feed found (the News-Star's robots.txt disallows our agent)
- Fairbanks, AK (hosts lane 6, 2026-12-01): Tanana Valley Farmers Market at 2600 College Road (Wednesdays 11am-4pm and Saturdays 9am-4pm, May 16 to September 19, 2026, with a vendor directory; tvfmarket.com prints no Instagram link on its home, contact or events pages and search found no account), Downtown Market at Golden Heart Plaza on 1st Avenue (third Thursdays May 21 to August 20, 2026, 4-8pm, presented by Golden Heart Consulting per Explore Fairbanks; no own site or Instagram), Handmade Holiday Market (Fairbanks Arts, November 28, 2026) and the Fairbanks Holiday Marketplace (November 13-15, 2026, 175+ vendors), annual, Hello Spring Small Business Market (June 13, 2026, one-off), Mill and Maker Market, Southside Community Farmers Market, Winter Farmers Market at Goldstream Valley and Vintage Faire Market (tourism listings only); feed only (KTVF; the Daily News-Miner search RSS 429, Alaska's News Source is Anchorage)
- Bixby, OK (hosts lane 6, 2026-12-01): Bixby Farmers Market at Charley Young Event Park, 50 W Dawes Ave (first and third Saturdays after a 2024 relaunch with about 20 vendors per Fox 23 and News On 6; bixbyfarmersmarket.com does not resolve, the chamber listing names only the bixbymetrochamber account and the contact is a city employee), no Main Street vendor calendar, brewery or pop-up host found in two passes; no feed found (bixbybreeze.com does not resolve)
- Houma, LA (hosts lane 6, 2026-12-01): Downtown Houma Makers Market at the Terrebonne Parish Main Library, 151 Library Drive (Tuesdays 2:30-5:30pm in spring March to May and fall September to December 16 plus special Saturdays, Louisiana-made goods only, run by the library; Facebook page only, the terrebonnelibrary account is library-wide), Market at the Marina at the Downtown Houma Marina, 8226 E Park Ave (first Saturdays 8am-noon, Terrebonne General Health System with Houma Downtown Development; no own Instagram found, explorehouma is the tourism account), Craftin' Cajuns Craft Show at the Houma Civic Center (periodic, no own account); feed only (Houma Times; Houma Today is Gannett)
- West Warwick, RI (hosts lane 6, 2026-12-01): West Warwick Farmers Market (Wednesdays 3-6pm, early July to the end of October 2025, at the West Warwick Public Library, 1043 Main St, per RI DEM, run with Thundermist Health Center; no market-specific Instagram), The Old Mill Vintage Marketplace & Flea, 3 Bridal Ave (indoor weekend vintage and handmade flea in the Centreville Mill, Saturday and Sunday 10am-4pm year-round; no site, Facebook only), Hope & Main Makers Markets (Warren), Rhode Island Christmas Festival at the Civic Center (annual); no feed found (Warwick Beacon /feed/ 404, Kent County Daily Times search RSS 429; Warwick Post is listed under Warwick)
- Hopkinsville, KY (hosts lane 6, 2026-12-01): Hopkinsville-Christian County Downtown Farmers Market at the Founders Square pavilion, 110 W 9th Street (city-run, Saturdays 8am-noon through the end of September per WKDZ, about 10 vendors on opening day; Facebook is its only social page, hopkinsville.us does not resolve for our fetcher), Hoptown Makers' Market at The Silo, 110 John Rives Rd (curated artisan market twice a year, April 12, 2026 and a fall edition, $3 admission; Facebook event only), Underground Hoptown Art pop-ups (no handle), Hoptown Summer Salute (September 11-12, 2026) and Holiday Hooplah (annual), Hopkinsville Black Market collective (no schedule or handle); the visit_hopkinsville account is the tourism bureau's; feed only (Hoptown Chronicle; WKDZ 403, Kentucky New Era search RSS 429)
- Paragould, AR (hosts lane 6, 2026-12-01): Paragould Farmers' Market (Saturdays 8am-noon, May to September per a 2024 listing, at the Community Pavilion, 201 E Court, or on W Emerson St per other listings, run through the Paragould Regional Chamber of Commerce, whose page links only Facebook and whose paragouldchamber account is the chamber's), Main Street Paragould (Downtown After Hours concert series, Art and Stroll, Holiday Traditions; no Instagram found and no vendor market), Get Downtown Festival and Loose Caboose Festival (annual), Paragould Holiday Market (Patch listing, no recurring schedule); no feed found (Paragould Daily Press search RSS 429)
- Newark, DE (hosts lane 6, 2026-12-01): Co-op Farmers Market at the Newark Shopping Center, 230 E Main St (Sundays 9:30am-2pm, May 3 to November 22, 2026, run by Newark Natural Foods Co-op; the state listing gives Facebook only, no site or Instagram found), Downtown Newark Partnership, 220 S Main St (enjoydowntownnewark.com answers 403 to our fetcher; its events are annual festivals), Glasgow Park Farmers' Market, 2275 Pulaski Hwy (Thursdays 3-7pm, no Instagram), Newark Farmers Market on Kirkwood Hwy (a produce store), Newark Nite (annual); no feed found (Newark Post search RSS 429; Delaware LIVE is statewide)
- Johnston, RI (hosts lane 6, 2026-12-01): Johnston Farmers Market at Memorial Park, 1583 Hartford Ave (Mondays 2-8pm July to October per an undated LandCAN listing; no site or Instagram), Food Trucks at Johnston Memorial Park (June 11, July 9 and October 12, 2026, 75+ trucks, run by PVD Food Truck Events, a regional multi-venue organizer), African Alliance of RI pop-up market at Memorial Park (2024 only), Johnston Apple Festival (September 19-20, 2026, annual), Salisbury Farm and Heywood Farm Stand (farm stands); no feed found (GoLocalProv 403, ABC6 404; WPRI is Providence)
- Laurel, MD (hosts lane 6, 2026-12-01): Laurel Farmers Market at the Quill Lot, 378 Main St (Thursdays 3-7pm May to September, city-run with $25 and $50 vendor fees; a Facebook group only, no Instagram), Laurel Board of Trade, 383 Main St (runs the annual Main Street Festival, May 2, 2026, and stopped running the farmers market in 2018), miXt Food Hall's first and third Saturday makers pop-up (3809 Rhode Island Ave, Brentwood, not Laurel), Pop-Up Farmer's Market at the North Laurel Community Center (a Howard County health program); feed only (The Laurel Independent; WBAL is Baltimore)
- Independence, KY (hosts lane 6, 2026-12-01): Independence Farmers' Market at the Kenton County Courthouse pavilion, 5272 Madison Pike (Saturdays 8:30am-1pm, first Saturday in May to last Saturday in October, since 2008, city-run; 41051.com shows the SKFarmersMarket Facebook page and only the city's 41051com account), Boone County Distilling, 10601 Toebben Dr (one undated outdoor event with food trucks and vendors, site did not respond); no new feed (LINK nky is listed under Covington; the Northern Kentucky Tribune is regional, WLWT and FOX19 are Cincinnati)
- Central, LA (hosts lane 6, 2026-12-01): no recurring vendor market found in two passes; the city's economic development events page lists only annual events (Krewe de Centrale Mardi Gras Ball, Festival of Two Rivers, Christmas in Central parade, July 4th), Baker's Fresh Market is in Baker and the Zachary farmers market in Zachary, and every 'Central Louisiana' result is the Alexandria region; no feed found (Central City News /feed/ 429, WBRZ /feed/ 404)
- Jeffersontown, KY (hosts lane 6, 2026-12-01): Jeffersontown Farmers Market at 10434 Watterson Trail (city-run, Saturdays 8am-12:30pm late April to late October per the city magazine; Facebook page only, no site, search found no Instagram, the city's account is cityofjeffersontownky), Jeffersontown Gaslight Festival (annual, September 2026, 350+ vendors), Gray Street Farmers Market (Louisville); no feed found (jtownmagazine.com does not resolve; the Towne Post feed is a multi-city network)
- Merrimack, NH (hosts lane 6, 2026-12-01): Merrimack Valley Farmers' Market at 708 Milford Rd (every Thursday 3-7pm, May 28 to November 5, 2026, with growers, makers and artisans, 2026 vendors listed by the NH Department of Agriculture; merrimackvalleymarket.com's only Instagram link is the Squarespace placeholder and search found no account), the older Merrimack Farmers' Market on Daniel Webster Hwy (LocalHarvest listing, no 2026 confirmation), the Anheuser-Busch Biergarten food truck festivals and December vendor market (brand-wide accounts), Able Ebenezer Brewing (no events), Gate City Charter School Winter Artisan Market (December 6, 2026), Knights of Columbus and Thorntons Ferry craft fairs (annual), Merrimack Premium Outlets (no pop-up evidence); no feed found (cabinet.com and merrimackjournal.com /feed/ 404)

#### Skipped, and why (hosts lane 6)
- Eastern Divide Brewing Company (Blacksburg, VA): handle easterndivide on easterndivide.com, but the only vendor event found was one Arts NRV Market date on a third-party listing and the site's calendar page answers 404; no row
- Penn Market (York, PA): the 1866 market house at 380 W Market St (Tuesday, Friday and Saturday year-round) has a site at pennmarket.com that fails its TLS handshake for our fetcher, and no Instagram handle appeared on the Downtown Inc story or in search; New Eastern Market at 201 Memory Lane: no Instagram found; Stewartstown Night Market at Aviator Brew Hub: Stewartstown, not York
- Koerber Beer Company (Huntington, WV): Pints & Provisions Market on the final Sunday of the month April to October with 20+ vendors per the Huntington CVB listing, but the brewery is at 650 Brady Street, Barboursville, not in the target city; First Saturday Art Market at WestEdge Factory, 1040 Vernon St (monthly first Saturdays 11am-4pm, Facebook page only); UFI Community Market (third Saturdays May to October, no Instagram); Pullman Square Farmers' Market (old listing only)
- Charlottesville City Market (Charlottesville, VA): city-run Saturday market at 100 E Water Street (April to November 9am-1pm, 70+ vendors, holiday market November 28 to December 19) whose city page links only the cvilleparksandrec account; the cvillecitymarkets handle appears only on a MarketSpread listing and in no search result, so no row; Morehouse Makers Market at 1575 Avon Street Extended (recurrence unclear, no handle); Craft Cville (2018 listing)
- Intown Concord (Concord, NH): handle intownconcord on intownconcord.org, but its events live on a members site that answers 403 and its vendor events are annual (Market Days Festival in June, Midnight Merriment, Winter Festival) or First Friday food trucks; no row. Downtown Concord Winter Farmers' Market at 7 Eagle Square (Saturdays 9am-noon, November 7, 2026 to April 24, 2027, 35+ vendors): dcwfm.squarespace.com's Instagram link is the Squarespace placeholder and search found no handle, Facebook only
- Florence Downtown Development Corporation (Florence, SC): handle downtownflosc on florencedowntown.com, but Florence After 5 is a ticketed block party on the last Friday April to September with no vendor roster and its events page renders no dated lines; no row. Pee Dee State Farmers Market at 2513 W Lucas St: a state Department of Agriculture facility with no dedicated Instagram found
- Hub City Brewery (Hagerstown, MD): handle hubcitybrewery on hubcitybrewery.com; its lot hosts the Historic City Farmers Market, which is listed under its own account, so no separate row
- Metro and regional feeds the researchers found were not written because the outlet is in another city: KOB 4 (Albuquerque, for Farmington), WDBJ7 (Roanoke, for Blacksburg), WAFF (Huntsville, for Florence AL), KCRG (Cedar Rapids, for Marion), WPRI (Providence, for Woonsocket), WIS (Columbia, for Sumter), NHPR and InDepthNH (statewide, for Concord)
- Boalsburg Farmers Market (State College, PA): handle boalsburg_farmers_market on boalsburgfarmersmarket.com (Tuesdays 2-6pm, about 35 vendors, summer at the PA Military Museum lot and winter at the Boalsburg Fire Company Hall), but Boalsburg is its own village, not State College; The Rivet Winter Market and the State College Winter Craft Market: annual
- The Market Common (Myrtle Beach, SC): handle marketcommonmb on marketcommonmb.com with a working Events Calendar ICS (30 events), but the calendar carries restaurant specials, trivia and trolley tours and not the Saturday Valor Park Farmers Market held on its grounds, so no row; Waccamaw Market Cooperative, 5001 N Kings Highway (runs the Valor Park, Surfside Beach, North Myrtle Beach and Conway markets): Facebook only on waccamawmarkets.org
- Downtown Dover Partnership (Dover, DE): handle downtown.dover on its own site, but no recurring vendor market on any page the site serves (its First Friday, First Saturday and farmers market pages answer 404; the events page lists Paint Dover and WinterFest); no row
- Leavenworth Main Street (Leavenworth, KS): runs the Main Street City Market (monthly artisan and flea market at Haymarket Square, 2026 dates May 9, June 13 and July 12 per third-party calendars) and the Moonlight Market (July 25, 2026), but leavenworthmainstreet.com prints no Instagram link and its events page renders no dated lines; covered through the Leavenworth Farmers Market row's venue
- Annapolis Town Center (Annapolis, MD): handle annapolistowncenter on its site, which hosts Makers of Maryland's monthly Anchors and Artisans market, but the site has no events page (404) and no dated lines; Makers of Maryland (makersofmaryland.com, handle makersofmaryland): statewide organizer with one shared account, so no row; Naptown Flea: no own site, handle unverified
- Bluffton and Okatie markets found while researching Hilton Head Island: Farmers Market of Bluffton at Martin Family Park (Thursdays noon-4pm), Side Hustle Brewing third-Sunday artisan market, The Bridge Collective Market, Oldfield Farmers Market and Palmetto Bluff Farmers Market are in Bluffton or Okatie, not the target city; Farmers Market at Coastal Discovery Museum, 70 Honey Horn Drive (Tuesdays 9am-1pm, about 35 vendors): only the museum-wide account; Lowcountry Made Night Bazaar: multi-city brand, 2023-2024 dates
- Superior Bathhouse Brewery (Hot Springs, AR): handle superiorbathhousebrewery on superiorbathhouse.com, but no vendor pop-ups found and its events page answers 404; no Hot Springs Night Market exists under that name
- Boalsburg-style out-of-city hosts: Koerber Beer Company (Barboursville) was noted in batch 1; this batch's Rexburg Vintage and Community Market at The Hangar, 309 Profit Street (first Thursdays 5-9pm, a dozen or more vendors, East Idaho News, May 2026) is inside Rexburg but the venue has no site and its handle appears on no page read
- Metro and regional feeds not written because the outlet is in another city or statewide: East Idaho News (Idaho Falls, for Rexburg), KWCH and KSN (Wichita, for Hutchinson), KOBI (Medford, for Grants Pass), Salem Reporter (for Keizer), KARK and THV11 (Little Rock, for Pine Bluff), Press Herald and WMTW (Portland, for Lewiston), WSAV (Savannah, for Hilton Head), WSFA and WAKA (Montgomery, for Prattville), KPTV (Portland, for Lake Oswego), FOX Carolina and WYFF (Greenville, for Spartanburg), WKYT (Lexington, for Richmond), WRBL (Columbus GA, for Phenix City), WQAD (Moline, for Bettendorf), WBOC (Salisbury, for Dover), Delaware LIVE and Arkansas Advocate (statewide), WPRI and ecoRI (Providence, for Cumberland), KRQE (Albuquerque, for Clovis), NEMiss.News (New Albany, for Tupelo), Myrtle Beach News (kept out in favour of the two Myrtle Beach stations)
- Bella Vista Farmers & Makers Market (Bella Vista, AR): a real 35-vendor Sunday makers market with its own site and vendor map, left out only because its handle appears on no page but its MarketSpread listing; the first candidate for a later pass that sources handles another way, with Slow Down Market (Lewiston, ID), Butte Farmers Market, Muskogee Farmers Market and Hollywood Farmers Market (College Park)
- The Oaks (Nicholasville, KY): handle theoaks_ky on theoaksky.com, but the site is a venue booking page and the makers market it hosted is known from one MarketSpread listing and a 2024 date; no row
- Eagle Saturday Market (Eagle, ID): the handle offered by the researcher is the city Parks and Recreation department's, not the market's; a city department account is treated like a city account, so no row
- Opelika Main Street (downtownopelika), Dover Main Street (dovermainstreet), Gillette Main Street, Rochester Main Street, Downtown Helena Inc (downtown_helena) and Downtown Kearney on the Bricks: downtown associations with annual or themed events and no recurring vendor market on their sites; no rows
- Helena Civic Center Holiday Market (Helena, MT): city-run, 70+ vendors, sold out, no dedicated Instagram; Capitol Square Farmers Market (Tuesdays, no site)
- Garrison City Beerworks (garrisoncity, Dover NH), Headframe Spirits (headframespirits, Butte), Big Lost Meadery (biglostmead, Gillette), Five Saints Distilling (fivesaintsdistilling, Norristown), Florence Y'alls (florenceyallsbaseball) and Florence Mall (florencemall): handles on their own sites but no vendor pop-up series
- Seacoast Eat Local (Dover NH): runs the Dover, Portsmouth, Exeter and Durham farmers markets from one seacoasteatlocal account, so no row for Dover; Boone County Farmers Market (Burlington, not Florence KY); Koerber-style out-of-city venues this batch: Clarkston WA markets (for Lewiston ID)
- Metro and regional feeds not written because the outlet is in another city or statewide: KJRH (Tulsa, for Muskogee), WSOC (Charlotte, for Fort Mill), WPRI (Providence, for Coventry and North Providence), WHYY and PhillyVoice (Philadelphia, for Norristown), Montana Free Press (statewide), WSFA and WTVM (for Opelika), WOWT (Omaha, for Kearney), Seacoast Current (regional, for Dover and Rochester NH), Northern Kentucky Tribune (regional, for Florence KY), KCTV5 (Kansas City, for Leawood), The Arkansas Leader (Jacksonville, for Sherwood), KIVI (Boise, for Eagle, already listed), The Public's Radio and Rhode Island Monthly (statewide); the Town of Fort Mill and Town of North Providence CivicPlus and WordPress feeds are government notices
- Laramie Main Street Alliance (Laramie, WY): handle downtownlaramie on laramiemainstreet.org, runs the Friday farmers market, which is listed under its own account; its calendar renders no dated lines, so no second row
- Downtown Juneau / Juneau Downtown Business Association (Juneau, AK): handle downtownjuneau on downtownjuneau.org, but its 2025 Fresh Air Markets page answers 404 and the markets are the Arts & Humanities Council's, which is listed; Juneau Public Market and the Indigenous Artists and Vendors Holiday Market (Thanksgiving weekend, annual); Salt & Soil Marketplace (online market, no Instagram); Alaskan Brewing and Barnaby Brewing (no vendor evidence)
- Tanana Valley Farmers Market (Fairbanks, AK), South Kingstown Farmers Market, Merrimack Valley Farmers' Market, Hopkinsville Downtown Farmers Market, Co-op Farmers Market (Newark, DE): real weekly markets with their own sites and no Instagram on any page we may use; with batch 3's Bella Vista, Slow Down, Butte, Muskogee and Hollywood markets, the candidates for a pass that sources handles another way
- Downtown Houma Makers Market (Houma, LA): the library's shared terrebonnelibrary account; Market at the Marina: no own account found (a Linktree was not opened)
- Nurvis Purvis Brewing Co, 1602 N Canal St (Carlsbad, NM): Winter Makers Market and vendor calls on Ticket Tailor only, no site or handle; the Carlsbad Downtown Farmers Market on findhomegrown is an unreliable duplicate of the MainStreet market
- Handcrafted Cooperative Summer Night Market (Morgantown, WV): tourism listing at the same Spruce Street venue as the Moonlight Market, no handle; Handmade Market in the Wharf District (April 25, 2026, annual); Main Street Morgantown / Morgantown Partnership (no handle or vendor calendar seen, /events/?ical=1 returns HTML)
- Parkersburg Farmers Market at 3rd and Market Street (Tuesdays and Fridays 10am-2pm May to October, first Saturdays in winter at the WVU downtown campus) and Point Park Marketplace, 113 Ann St (year-round indoor market Thursday to Saturday): directory listings only, no site or handle; Meet Me on Market's own account was not found, so the series is covered through Downtown PKB
- Alamogordo Farmers Market at Alameda Park, 100 Washington Ave and the Otero County Farmers' and Craft Market, 2900 N White Sands Blvd (Alamogordo, NM): no site or Instagram; 4th Friday pop-up vendor evenings at Griggs Sports Complex (host unclear)
- Holiday Shoppes at Tuscan Village and Vintage @ The Village (Salem, NH): seasonal events under a shopping-center brand account from a 2022 story, tuscanvillage.com fails its certificate check; Kuna Farmers Market at City Park (2019 listing) and the Kuna first-Saturday flea market (2021 listing): stale
- Metro, regional and statewide feeds not written: Alaska's News Source (Anchorage, for Fairbanks), Juneau Independent (a second Juneau outlet, left out in favour of KTOO and the Juneau Empire), WBOY, WDTV, WV News and WV MetroNews (Clarksburg or statewide, for Morgantown), Delaware LIVE (statewide, for Newark), WPRI (Providence, for Johnston and West Warwick), WBAL (Baltimore, for Laurel), Northern Kentucky Tribune, WLWT and FOX19 (for Independence), Towne Post Network (multi-city, for Jeffersontown), Explore Houma (tourism), Alaska Daily News-Miner and Laramie Boomerang (429); the Laurel Independent's publisher feed at streetcarsuburbs.news duplicates laurelindependent.com and was not written

#### Candidates that failed the code check (hosts lane 6)
- Owasso Reporter feed (Owasso, OK): HTTP 429 on two fetches
- KWWL feed (Cedar Falls, IA): Arc path 404, search RSS 429
- StateCollege.com feed (State College, PA): robots.txt disallows our agent
- Lea County Tribune feed (Hobbs, NM): newest item March 2025
- West Fargo Pioneer and Greer Citizen feeds: /feed/ returns a page with no items (Forum) and fails TLS (Greer Citizen)
- Daily Progress (Charlottesville), Courier (Cedar Falls), Valley Breeze (Woonsocket), Herald-Dispatch (Huntington), The Item (Sumter), Salina Post feeds: 404, 429 or token wall
- pennmarket.com (York, PA): TLS handshake failure; easterndivide.com/calendar and salinadowntown.org/farm-art-market: 404; members.intownconcord.org/events: 403; marketcentralva.org: does not resolve
- cityofalexandriala.com /events/?ical=1 (Alexandria, LA): returns HTML, so the event page is read instead; Blacksburg, Owasso, State College, North Atherton, Central Market York, City Center Farmers Market pages: 0 dated lines to our reader, so those rows have no schedule
- The Leavenworth Times feed (Leavenworth, KS): robots.txt disallows our agent
- Daily Journal search RSS (Tupelo, MS), Georgetown News-Graphic, bartlesvilleradio.com, Valley Breeze (Cumberland, RI): HTTP 429
- Hot Springs Sentinel-Record /feed/ (404), Richmond Register /feed/ (404), Hutch Post /feed/ (404), Examiner-Enterprise /feed/ (404), Delaware State News /feed/ (404), Dover Post /feed/ (no items), Keizer Times (HTML), Prattville Progress (certificate), bettendorfnews.com and phenixcitizen.com (do not resolve), Grants Pass Daily Courier (connect timeout)
- fr8yard.com (Spartanburg, SC): HTTP 403; hubcityroots.org: 404 after the redirect from hubcityfm.org; superiorbathhouse.com/events: 404; downtowndoverpartnership.com/ddp/* pages: 404
- tupelomainstreet.com home and events pages, leavenworthmainstreet.com/events, bartlesvillefarmersmarket.com, annapolistowncenter.com: 0 dated lines to our reader (the Tupelo row reads /farmers-market instead)
- The Diamondback (College Park) and Daily Fly (Lewiston, ID) feeds: robots.txt disallows our agent
- Montana Standard, Georgetown-style Lee and CNHI search feeds (The News-Enterprise for Elizabethtown, Derry News, Kearney Hub): HTTP 429 or 404
- Delaware County Daily Times and Norristown Times Herald (MediaNews): HTTP 403; Fort Mill Times widget feed: timeout; muskogeenow.com: newest item March 2024
- opelikamainstreet.org/events/ and parkplaceleawood.com/events (404); rochesternhfarmersmarket.com (521); voncbrewing.com: 0 dated lines; hardincountyfarmersmarket.com home: 0 dated lines, so the row reads /calendar; downtownsby.com/events/?ical=1 returns HTML
- downtownbangor.com/events/?ical=1 (Bangor, ME): returns no VCALENDAR, so the Markets & Pop Ups page is read instead; the per-event ICS links are malformed
- Daily News-Miner (Fairbanks), Laramie Boomerang, Kentucky New Era, Paragould Daily Press, Newark Post, The Daily Athenaeum, The Independent (South Kingstown), Kent County Daily Times, Central City News: HTTP 429 on the search RSS or /feed/
- Shawnee News-Star: robots.txt disallows our agent; Daily Inter Lake, Kuna Melba News, Warwick Beacon, cabinet.com, merrimackjournal.com, WBRZ: /feed/ 404; Alamogordo Town News and Salem Observer: feeds with no items; bixbybreeze.com and jtownmagazine.com: do not resolve; WKDZ: 403
- enjoydowntownnewark.com (Newark, DE): HTTP 403; hopkinsville.us: does not resolve; whalersbrewing.com (South Kingstown): connect timeout; tuscanvillage.com: certificate error
- laramiemainstreet.org/farmersmarket and /calendar, tvfmarket.com, southkingstownfarmersmarket.org: 0 dated lines to our reader; Desert Trails Vendor Village and Laramie Farmers Market rows have no schedule page
<!-- hosts-lane-6:end -->
<!-- hosts-lane-7:start -->
### Hosts lane 7: target cities 501 to 600 (2026-12-01)

The next 100 largest target cities that still had no host row after hosts lane 6 (populations about 28,821 down to 10,837, small towns across 19 states, heavy on Maine, South Dakota, Nebraska, Mississippi, New Hampshire, West Virginia and Vermont), worked in batches of 25, largest first. 35 hosts in 34 cities joined `data/hosts.json` and 43 feeds in 39 cities joined `data/feeds.json`, under the same rules and the same code check as the lanes above (source page, events page and feed answered 200 with robots.txt allowing our agent; the handle appeared on a non-Instagram page unless marked search; an ICS returned a VCALENDAR with events; a feed parsed with an item under 60 days old). An events page that rendered no dates to the website reader was written with no schedule, and the row's notes say so. Cities with no host sourced are listed in `data/hosts.json` under `notFound` so the next lane does not redo them.

| City | Hosts added | Feeds added |
|---|---|---|
| Aberdeen, MD | none | none |
| Aberdeen, SD | none | Hub City Radio; Aberdeen Insider |
| Ammon, ID | none | none |
| Auburn, ME | none | none |
| Augusta, ME | none | Centralmaine.com |
| Beatrice, NE | none | none |
| Beckley, WV | none | none |
| Bedford, NH | none | none |
| Belgrade, MT | Belgrade Community Coalition (@belgreatmt) | none |
| Bennington, VT | Bennington Community Market (@benningtonmarket, website) | Bennington Banner |
| Biddeford, ME | Heart of Biddeford (@heartofbiddeford, website) | none |
| Boulder City, NV | none | Boulder City Review |
| Box Elder, SD | none | none |
| Brandon, MS | none | none |
| Brandon, SD | Brandon SD Farmers Market (@brandonsdfarmersmarket) | none |
| Brattleboro, VT | Brattleboro Area Farmers' Market (@brattleborofarmersmarket) | Brattleboro Reformer |
| Brookings, SD | Brookings Farmers Market (@brookingsfarmersmarket); Downtown at Sundown (@downtownatsundownsd, website) | Brookings Register |
| Brunswick, ME | Brunswick-Topsham Land Trust (@brunswicktopsham, website) | The Times Record |
| Clarksburg, WV | none | WBOY |
| Clinton, MS | none | The Clinton Courier |
| Colchester, VT | none | none |
| Columbus, NE | none | Columbus Telegram |
| Cumberland, MD | Allegany Mountain Fresh Farmers Markets (@alleganycountyfarmersmarket, website) | none |
| Deming, NM | none | none |
| Dickinson, ND | none | none |
| Dodge City, KS | none | none |
| Elko, NV | none | none |
| Essex, VT | none | none |
| Evanston, WY | none | none |
| Fairmont, WV | Main Street Fairmont (@mainstreetfairmont, website) | none |
| Fernley, NV | none | none |
| Frankfort, KY | Franklin County Farmers' Market (@franklincountyfarmersmarket, website) | The State Journal |
| Fremont, NE | none | none |
| Gallup, NM | none | none |
| Garden City, KS | Garden City Downtown Vision (@gcdowntown_vision, website) | Western Kansas News |
| Goffstown, NH | none | none |
| Gorham, ME | The Rebel Market (@rebelmarketmaine, website) | The Gorham Times |
| Green River, WY | none | none |
| Greenbelt, MD | Greenbelt Farmers Market (@greenbelt.farmersmarket, website) | none |
| Greenville, MS | none | none |
| Hammond, LA | Hammond Downtown Development District (@downtownhammondla, website) | The Lion's Roar |
| Hastings, NE | Prairie Loft (@prairieloft, website) | none |
| Henderson, KY | none | The Hendersonian |
| Horn Lake, MS | none | none |
| Hudson, NH | none | none |
| Huron, SD | none | Huron Plainsman |
| Hyattsville, MD | none | Hyattsville Wire |
| Jamestown, ND | The Arts Center Jamestown (@jamestownarts, website) | The Jamestown Sun |
| Keene, NH | none | My Keene Now; The Keene Sentinel |
| La Vista, NE | none | none |
| Laconia, NH | The Market at Weirs (@themarketatweirs, website) | none |
| Las Vegas, NM | none | none |
| Lincoln, RI | none | none |
| Londonderry, NH | none | none |
| Los Lunas, NM | none | none |
| Madison, MS | none | none |
| Mandan, ND | none | none |
| Martinsburg, WV | none | none |
| Mesquite, NV | none | Mesquite Local News |
| Middletown, DE | none | none |
| Milford, DE | none | Milford LIVE |
| Mitchell, SD | Mitchell Main Street & Beyond (@mitchellmainstreet, website) | Mitchell Republic |
| Moscow, ID | none | none |
| New Iberia, LA | none | The Daily Iberian |
| Newport, RI | none | What's Up Newp |
| Norfolk, NE | Norfolk Farmers Market (@norfolknefarmersmarket, website) | Norfolk Daily News |
| North Kingstown, RI | none | none |
| North Platte, NE | none | North Platte Bulletin |
| Oxford, MS | Oxford Community Market (@oxcm) | HottyToddy.com; The Oxford Eagle |
| Papillion, NE | none | none |
| Pearl, MS | none | none |
| Pierre, SD | Capital City Farmers Market (@capcitymarket, website) | none |
| Portsmouth, NH | none | none |
| Riverton, WY | none | none |
| Rock Springs, WY | Downtown Rock Springs (@downtownrswy, website) | SweetwaterNOW |
| Ruston, LA | Ruston Farmers Market (@rustonfarmersmarket) | Lincoln Parish Journal |
| Rutland, VT | Vermont Farmers Market (@vermontfarmersmarket, website) | Rutland Herald |
| Saco, ME | Saco Farmers' Market (@sacofarmersmarket, website) | none |
| Sanford, ME | Sanford Farmers' Market (@sanfordfarmersmarket, website) | Sanford Springvale News |
| Scarborough, ME | none | none |
| Scottsbluff, NE | none | Star-Herald |
| Sheridan, WY | Downtown Sheridan Association (@downtownsheridanwy, website) | The Sheridan Press |
| Slidell, LA | none | none |
| Smyrna, DE | none | none |
| South Burlington, VT | none | none |
| South Charleston, WV | none | none |
| South Portland, ME | none | none |
| South Sioux City, NE | none | none |
| Spearfish, SD | none | Black Hills Pioneer |
| Sunland Park, NM | Ardovino's Desert Crossing (@ardovinosdc, website) | none |
| Vermillion, SD | Vermillion Area Farmers Market (@vermillionareafarmersmarket, website) | The Volante |
| Watertown, SD | none | none |
| Waterville, ME | none | none |
| Weirton, WV | none | Weirton Daily Times |
| Westbrook, ME | Discover Downtown Westbrook (@downtownwestbrook, website) | none |
| Westminster, MD | Downtown Westminster Farmers' Market (@westminsterfrmsmrkt, website) | none |
| Wheeling, WV | Public Market (@publicmarketwv, website) | Weelunk; The Intelligencer |
| Williston, ND | Williston Downtowners Association (@willistondt, website) | KEYZ Radio |
| Windham, ME | none | none |
| Yankton, SD | Market at the Meridian (@marketatthemeridian, website) | WNAX |

#### Not filled (hosts lane 7)
- Pearl, MS (hosts lane 7, 2026-12-01): Doris Berry Farmers Market at 3615 1/2 Hwy 80 East (a family-run produce stand open daily, single operator, no handle; the city's page answers 404), FoodeesFest at the Outlets of Mississippi (traveling festival, October 2-4, 2026) and Vintage Market Days at the Clyde Muse Center (franchise show, October 9-11, 2026), both annual; no city market, night market or brewery series found, and the atpearl.com markets are the Pearl in San Antonio; no feed found (no Pearl-based outlet, Patch answers 404)
- Slidell, LA (hosts lane 7, 2026-12-01): Camellia City Market (Saturdays 8am-noon year-round per directories, which give three different sites: Griffith Park at 333 Erlanger Ave, 2055 2nd St and 1808 Front St; camelliacitymarket.org serves an empty page, the handle appears on no page read and the market is otherwise on MarketSpread and Facebook), Olde Towne Slidell Art Market in the Green Oaks Apothecary lot, 2238 First St (second Saturdays noon-5pm per a Louisiana Northshore listing, shop-run, no handle or 2026 date), Wicked Bayou Brewing (pop-ups only, taproom planned); no feed found (Patch 404, slidellindependent.com fails to connect; WWL is New Orleans)
- Madison, MS (hosts lane 7, 2026-12-01): Downtown Madison Farmers Market at the Madison Square Center for the Arts, 2103 Main Street (city-run, Tuesdays 4:30-7:30pm in June only, June 2 to 30, 2026, with a 2027 application to come; the city page lists only the city's accounts); no night market, food truck rally or brewery series found (the Locally Yours pop-up is in Ridgeland); no feed found (onlinemadison.com answers 403, madisoncountyjournal.com fails to connect)
- Fremont, NE (hosts lane 7, 2026-12-01): Fremont Main Street Downtown Farmers Market at 8th and Main (a findhomegrown listing with schedule coming soon and no operator page or handle), Five.0.Five Brewing at 349 N Main St (catering and private events, no vendor market), and annual or one-off craft shows only (Parks and Rec craft show December 5, 2026, Midland Cheer Christmas Craft Fair, Christmas Market at the Heights, YMCA Fall Craft Fair, PARTY in the Park, John C. Fremont Days); no feed found (Fremont Tribune 429 behind a TollBit redirect)
- North Kingstown, RI (hosts lane 7, 2026-12-01): Coastal Growers' winter market at Lafayette Mill, 650 Ten Rod Road (Saturdays November to April per old directories and state releases, no 2026-27 dates or handle), Wickford Village (handle ilovewickfordvillage on wickfordvillage.org, but its events are the Festival of Lights, Jingle Jangle Jamboree and Wicked Weeks, no recurring vendor series), Casey Farm Market at 2325 Boston Neck Rd (one third-party listing for July 11, 2026), Wickford Art Festival (annual, July 11-12, 2026); no feed found (Patch 404, The Independent 429)
- Aberdeen, SD (hosts lane 7, 2026-12-01): Malchow Plaza Farmers Market at 506 S Main Street (Saturdays 8:30am-noon, May to September, 55+ vendors per Hub City Radio, with a weekly vendor layout and application on malchowplazafarmersmarket.com, whose footer names only its Facebook page; search found no Instagram), Aberdeen Downtown Association at 208 S Main St (Summer Concert Series with food and beer vendors June 25, July 9 and July 23 and Sizzlin' Summer Nights August 22, 2026; concerts, no market), Visit Aberdeen SD (tourism account visitaberdeensd), Aberdeen Downtown Farmers Market at Central Park (old directory listing), Arts in the Park and the Brown County Fair craft fair (annual); feeds only (Hub City Radio, Aberdeen Insider)
- Henderson, KY (hosts lane 7, 2026-12-01): Henderson Farmers Market at the Henderson County Fairgrounds, 381 Sam Ball Way (Tuesdays, Fridays and Saturdays 8am-noon, May 2 to October 31, 2026 per 103GBF; Facebook page only), Market on Main by the Downtown Henderson Partnership on Main Street between Washington and 1st (semiannual, May and October 10, 2026, handmade goods, antiques and food vendors, no handle on the listing or the Jotform application), Pop-Up Market at The Hoffman House, 703 2nd Street (monthly per The Craft Map, October 10 and November 28, 2026, no operator page or handle), Finders Keepers and the Merry Market at Ellis Park (holiday one-offs); feed only (The Hendersonian; 103GBF is Evansville)
- Dodge City, KS (hosts lane 7, 2026-12-01): Dodge City Farmers Market on Front Street between 1st and 2nd Avenue (Saturdays 7am-noon June to October per a 2020 Dodge City Development story that names only a Facebook page; no 2026 dates), Main Street Dodge City (Final Friday arts evenings monthly through October 30, 2026 per HPPR, no vendor series or site found), Dodge City Brewing at 701 3rd Ave (no vendor series), Ford County Fair, Dodge City Days, the chamber Holiday Arts and Craft Show and the International Festival (annual); no feed found (dodgeglobe.com robots.txt disallows our agent)
- Londonderry, NH (hosts lane 7, 2026-12-01): no farmers market in Londonderry, NH on any source (the West River Farmers Market is Londonderry, VT); 603 Brewery and Beer Hall at 42 Main Street (Fire on Main bonfire with 8+ food vendors, annual, March 14, 2026), St. Peter's Episcopal Church artisan fairs (spring May 16 and fall September 11-13, 2026, twice a year), Londonderry High School Craft and Vendor Fair (November 21, 2026, annual), Mack's Apples and Sunnycrest Farm (farm stands); no feed found (the Londonderry Times feed's newest item is 2021, Derry News 429)
- Greenville, MS (hosts lane 7, 2026-12-01): Greenville Farmers' Market at 734 Washington Avenue (Wednesdays and Saturdays 8am-noon, June to September, run by Main Street Greenville with a 2026 application on mainstreetgreenville.com, whose only handles, mainstreetgvillems and hotel27gville, are printed under a Facebook label; no Instagram), Delta Hot Tamale Festival (annual, October 16-17, 2026); no feed found (WXVT /rss and /feed/ 404, Delta Democrat-Times search RSS 403, deltanews.tv 404)
- South Portland, ME (hosts lane 7, 2026-12-01): South Portland Farmers' Market (Sundays 10am-2pm year-round, summer in the City Hall lot on Cottage Road and winter at the Community Center, 21 Nelson Rd per MarketSpread or 496 Ocean St per mainefarmersmarkets.org, on the 2026 Cumberland FarmShare list; the handle sopofarmersmarket appears only on its MarketSpread listing), Fork Food Lab Local Goods Market (Thursday evenings in 2025, no 2026 schedule or handle), Maine Made Crafts Makers Market and the Bug Light Food Truck Festival (annual); no feed found (the South Portland Sentry feed's newest item is March 2025; the Press Herald is Portland and already listed)
- Moscow, ID (hosts lane 7, 2026-12-01): Moscow Farmers Market on Main Street and Friendship Square (Saturdays 8am-1pm, May to October 31, 2026, its 50th year, run by the City of Moscow Community Events Division; the city's market page prints no Instagram and the farmland.org listing that offers a Market Instagram link answers 429), Tuesday Market at the Latah County Fair and Event Center, 1021 Harold Ave (Tuesdays 4-7pm, June to October 13, 2026, UI Extension, 15-20 vendors a week; tuesdaymarketid.com prints no Instagram), Moscow Brewing (beer garden at the Tuesday Market only); no feed found (Moscow-Pullman Daily News 403, the NWPB feed is stale)
- New Iberia, LA (hosts lane 7, 2026-12-01): Teche Area Farmers Market at Bouligny Plaza, 102 W Main St (Saturdays 7-11am and Tuesdays, year-round, under the city and a Facebook page, no market Instagram), Super Saturday / Bird on the Bayou craft and vintage market on the Main Street sidewalks (third Saturdays about 10am-3pm per Iberia Travel listings, no site or handle), Spanish Lake Farmers Market (one October 4, 2026 listing); feed only (The Daily Iberian)
- Clinton, MS (hosts lane 7, 2026-12-01): Olde Towne Markets by Main Street Clinton on the Olde Towne brick streets (four markets a year, April 11, May 9, October 10 and November 14, 2026, handmade goods, with craft vendor guidelines and an application on mainstreetclintonms.com) and its Fresh at Five farmers market (Tuesdays 5-7pm, May 19 to July 28, 2026, at 300 Jefferson St per Eventeny); neither the Main Street site nor any other page read prints an Instagram handle (the 2023 state listing points to Facebook); feed only (The Clinton Courier)
- Horn Lake, MS (hosts lane 7, 2026-12-01): no farmers market, makers market, night market or brewery series found in two passes; only annual city events (GRAND Fireworks Display at 5633 Tulane Rd with craft vendors and food trucks, Magnolia Fest at Latimer Lakes Park by Argo Entertainment, MarketSpread listings only); the Hernando and Olive Branch markets are other towns; no feed written (DeSoto County News is already listed under Southaven)
- Brandon, MS (hosts lane 7, 2026-12-01): Genuine MS Farmers Market at the Brandon Amphitheater, 8190 Rock Way (Saturdays 8am-noon through October 2026, run by the Mississippi Department of Agriculture, whose msdeptofag account is the department's), City of Brandon Farmers Market (a 2023 guidelines PDF only, city account), Hometown Holiday Market at City Hall (November 21-22, 2025, annual, no 2026 edition found), Brandonplatz, CelticFest and Jubilee Days (annual); no feed found (brandonms.org/feed/ carries city notices; no local paper feed)
- Hudson, NH (hosts lane 7, 2026-12-01): no farmers market in Hudson, NH on any source (LocalHarvest lists only Merrimack, Derry, Nashua and Lowell); Sunny Side Up Market at Uproar Strength on Derry Road (one August 15, 2026 Craft Map listing, fetch 429), Hudson Old Home Days (August 6-9, 2026, annual), school craft fairs (annual); Spyglass Brewing's makers market is Nashua; no feed found (hudsonlitchfieldnews.com fails to connect, Patch 404)
- Dickinson, ND (hosts lane 7, 2026-12-01): Winter Farmers' Market at T-Rex Plaza (Saturdays November to April, 10am-2pm or 3pm, a visitdickinson.com tourism listing naming no organizer), Roughrider Home Growers Market in the Prairie Hills Mall lot (July to October, Tuesdays 4-7pm and Saturdays 10am-1pm per LocalHarvest, Facebook page only), Spring Street Market on First Avenue West (May 16, 2026, one-off), Pride of Dakota Showcase (September 11-12, 2026, annual); no handle on any page; no feed found (The Dickinson Press /feed/ 404, KVRR 429 and Fargo, KX News is Bismarck)
- Middletown, DE (hosts lane 7, 2026-12-01): Middletown Farmers Market at the Appoquinimink Library, 204 E Main Street (Saturdays 10am-1pm, May 2 to October 17, 2026 per the state list; the town's event page offers an ICS export but names only a Facebook page, no Instagram), Crooked Hammock Brewery's Backyard Block Party Vendor Village (April 25, 2026, one-off), Dutch Country Farmers Market at 701 N Broad Street (permanent indoor market), Olde-Tyme Peach Festival (annual, August 15, 2026); no feed found (the town's home-page-news RSS carries undated notices; no Middletown Transcript feed)
- Fernley, NV (hosts lane 7, 2026-12-01): Fernley Poolside Farmers Market at the community pool, 300 Cottonwood Ln (Saturdays 8am-noon, June 1 to September 28, 2026 per the state Senior Farmers Market list; Facebook page only), an older Thursday market in the Big R lot at 465 E Main Street (undated LocalHarvest listing); no brewery, night market, food truck rally or makers market found, the Lyon County Fair is in Yerington and the chamber and city events are annual; no feed found (fernleyreporter.com/rss/articles answers 403)
- Papillion, NE (hosts lane 7, 2026-12-01): Papillion Farmers Market at City Park (Wednesdays 5-8pm, July 1 to September 16, 2026, run by Papillion Recreation and posted under the city's accounts, no market handle), Friday Night Bites and Lights food trucks at Papillion Landing (2022 listings, 2026 unconfirmed), Papillion Days, the Children's Market in the Park and the Winter Wonderland Christkindl Market (Papillion Community Foundation, annual, Eventeny pages with no handle); no feed found (no Papillion outlet; sarpycountynews.com fails to connect; WOWT and KMTV are Omaha)
- Auburn, ME (hosts lane 7, 2026-12-01): Auburn Farmers Market (city recreation posts from 2018 to 2021 for a Tuesday market at Rolly's Diner lot, 87 Mill Street, and an indoor market at the Senior Community Center; no 2026 evidence, city account only), Auburn Public Library Homestead Goods and Farmers Market (April 5, 2024, cancelled, one-off), Blues and Brews, the Lobster Festival, the Great Falls Balloon Festival and school craft fairs (annual); the 2026 'City Market' results are Auburn, Alabama; no feed written (the Sun Journal is Lewiston and already listed)
- Columbus, NE (hosts lane 7, 2026-12-01): Columbus Farmers Market at Frankfort Square, 14th Street and 26th Avenue (Saturdays 7:30am-noon per a 2025 directory listing; no operator page or handle), Trackside District and Columbus Creative District events (Beats and Eats concerts with food trucks, Columbus Days August 9 and Fall for the Arts September 19, 2026; the Locable event pages answer 403), Dusters Restaurant and Gottberg Brewery at 2804 13th St (no vendor events), Platte County Fair, Ribfest and Lemon Days (annual); feed only (Columbus Telegram)
- Mandan, ND (hosts lane 7, 2026-12-01): Mandan Market Nights at Dykshoorn Park, 511 West Main Street (2025 dates only in tourism snippets, run by the Mandan Progress Organization, no handle; visitmandan.com and the ND Tourism listing answer 404), Mandan Farmers Market (directory listings only), Dialectic Brewing (handle dialecticbrewingco on an ND Tourism page but no vendor events found); no feed written (KFYR and KX News are Bismarck and already listed or regional; mandannews.com fails to connect)
- Newport, RI (hosts lane 7, 2026-12-01): Aquidneck Growers Market (Wednesdays on Memorial Boulevard between Edgar and Chapel and Saturdays at the Newport County YMCA in Middletown, run by Aquidneck Community Table, whose actlocalri account covers all of its markets and programs, so no market-specific handle), Food Truck Friday at Newport Craft (the foodtrucksin handle is the regional organizer's), Juicy Market x Newport Vineyards Vines & Finds (third Tuesdays May to October 2026 at 909 East Main Road, Middletown, not Newport, no handle); feed only (What's Up Newp)
- Scarborough, ME (hosts lane 7, 2026-12-01): Scarborough Farmers' Market in the Town Hall lot, 259 US Route 1 (Sundays 9am-1pm, June to October, on the 2026 state list; MarketSpread listing only, no site or Instagram), Allagash Bungalow at 10 Market St (hosted Caravan Artist Market dates, but the allagashbrewing account is company-wide and Caravan's own 2026 dates are in Portland); no feed found (no Scarborough-based outlet; the Press Herald is Portland and already listed, WMTW is Portland)
- Bedford, NH (hosts lane 7, 2026-12-01): Bedford Farmers' Market (Tuesdays 3-6pm, mid-May to mid-October per state and Hippo listings, with conflicting locations and no confirmed 2026 page; Facebook page only, bedfordfarmersmarket.com not fetched and bedfordfarmersmarketnh.org does not resolve), The Craftworkers' Guild seasonal shops at the Kendall House behind the library (Harvest Shop September 17 to October 12, 2026 and other seasonal shops, no handle), Bedford Event Center craft fairs and Bedford Handmade (annual, no handle); the Bower Center makers market is Bedford, VA; no feed found (Patch unverified, The Cabinet 404 and regional)
- Mesquite, NV (hosts lane 7, 2026-12-01): Mesquite Community Market at the Welcome Center, 460 Sandhill Blvd (city-run, last dates March 2023, city accounts only, no Instagram), Mesquite Spring Festival at the Recreation Center (April 18, 2026, annual, city), Mesquite Fine Arts Center bazaar (annual), Food Truck Saturday (2021, Facebook only); feed only (Mesquite Local News)
- Lincoln, RI (hosts lane 7, 2026-12-01): Lincoln Farmers Market at Chase Farm Park, 667 Great Road (Saturdays 9am-1pm, June 27 to October 3, 2026, run by the town's Parks and Recreation department, whose page lists no Instagram), Food Trucks and Concerts at Chase Farm (June 13, July 11, August 1, September 5 and October 24, 2026, run by PVD Food Truck Events, whose foodtrucksin account is a regional platform's); no feed found (The Valley Breeze /feed 404, Patch unverified)
- Watertown, SD (hosts lane 7, 2026-12-01): Watertown Farmers Market in the Runnings lot, 1701 9th Ave SE (Saturdays 8am-noon May to October per the SD Specialty Producers directory, Facebook page only), Occasionally Yours Boutique spring and fall markets at the Codington County Extension Complex (promoter show twice a year; the only handle on the listing is the tourism office's visitwatertownsd); no feed found (thepublicopinion.com robots.txt disallows our agent, watertownpublicopinion.com /feed/ 404)
- Keene, NH (hosts lane 7, 2026-12-01): Farmers' Market of Keene on Gilbo Avenue (Saturdays 9am-1pm in 2024 listings, a 2026 snippet for May 30; keenefarmersmarket.com serves only a consent stub with no handle), Keene Artisan Market on the bike path at 71 Railroad Street (September 5, 2026, one-off with the Keene Music Festival; the page's only handle is stayworkplay), Brewbakers and Nova Arts holiday market (annual); feeds only (My Keene Now, The Keene Sentinel)
- Portsmouth, NH (hosts lane 7, 2026-12-01): Portsmouth Farmers' Market at the Municipal Complex lot, 1 Junkins Avenue (Saturdays 8am-noon, May 2 to October 31, 2026, run by Seacoast Eat Local, whose seacoasteatlocal account is shared with its Dover, Exeter and Durham markets, as lane 6 found for Dover), Form + Function Artisan Fair and Night Market at 3S Artspace, 319 Vaughan Street (annual, November 14-15), a 2023 Great Rhythm pop-up (one date); no feed found (seacoastonline.com Arc path and /feed/ 404, fosters.com /feed/ 404, Patch unverified)
- North Platte, NE (hosts lane 7, 2026-12-01): North Platte Farmers Market at Parkade Plaza (Tuesdays, Thursdays and Saturdays June to October per a LocalHarvest listing last updated January 2025; no operator page or handle), Original Farmer's Market at 1501 S Dewey (page answers 403), Triple Bee Flea Market and Pals Brewing's festival (weak or annual); feed only (North Platte Bulletin; KNOP and the Telegraph unverified)
- South Burlington, VT (hosts lane 7, 2026-12-01): South Burlington Farmers Market at 1223 Airport Drive on the airport recreation path (first season in 2026, Fridays 5-7pm on June 12, 26, July 10, 24, August 7, 21, September 4 and 18, run by Recreation and Parks, whose sbrecdept account is the department's), SB Nite Out food trucks at Veterans Memorial Park (parks account), FleaNearMe Thrift Market at the DoubleTree (October 3, 2026, promoter one-off), Illuminate Vermont (annual); the Burlington Winter Farmers Market is Burlington; no feed written (VTDigger is statewide, Seven Days is Burlington and already listed)
- Hyattsville, MD (hosts lane 7, 2026-12-01): Hyattsville Farmers Market (city-run, no 2026 information found, city account only), SoHy Co-op (handle sohy_coop in a 2021 story snippet only, no 2026 market evidence), Hyattsville Winter Market (search snippet only); Denizens Brewing and Maryland Meadworks are in Riverdale Park and Brentwood; feed only (Hyattsville Wire)
- Elko, NV (hosts lane 7, 2026-12-01): Elko Farmers Market at Sherman Station (Saturdays June to September per directories, no operator page or handle), Elko Downtown Business Association market (stale, elkodowntown.org answers 403), Food Truck Fridays and Beats and Bites (food truck series with no handle); no feed found (elkodaily.com robots.txt disallows our agent and /feed/ answers 429)
- Gallup, NM (hosts lane 7, 2026-12-01): ArtsCrawl downtown (second Saturdays through October 10, 2026, posted under the tourism office's visitgallup account), Gallup Farmers' Market (conflicting addresses in directories, no site or handle); no feed found (the Gallup Independent has closed, gallupsun.com /feed/ 404; KRQE is Albuquerque)
- Ammon, ID (hosts lane 7, 2026-12-01): Nights in Ammon market at McCowin Park (Idaho Falls Farmers Market's Wednesday evening market, 2023-24 dates only, no handle of its own), Ammon Arts artisan market (a 2019 Facebook-only listing); no feed written (East Idaho News and Local News 8 are Idaho Falls, the latter already listed)
- Los Lunas, NM (hosts lane 7, 2026-12-01): Los Lunas Farmers' Market at 3447 Lambros Circle (Tuesdays 4-7pm per the ShareNM listing; Facebook page only, no site or Instagram); no night market or makers market found; no feed found (news-bulletin.com robots.txt disallows our agent)
- Windham, ME (hosts lane 7, 2026-12-01): Windham Farmers' Market on Turning Leaf Drive (Saturdays per snippets; no site or handle, the mainefarmersmarkets.org page answers 404); no brewery or makers series found; no feed written (the Press Herald is Portland and already listed)
- Augusta, ME (hosts lane 7, 2026-12-01): Augusta Farmers' Market at Mill Park (Tuesdays; its Instagram link goes to a single post, no profile handle), Ritual Market (shopritualmaine on ritualmaine.com, but a roaming Kennebec Valley organizer: Augusta Waterfront Park May 10, 2026, then Winthrop, Gardiner and other towns, so no row), Maine Night Treasures at Mill Park (August 8, 2026, one snippet); feed only (Centralmaine.com, the Kennebec Journal)
- Martinsburg, WV (hosts lane 7, 2026-12-01): Martinsburg Farmers Market at the Roundhouse (Saturdays, city-run, no handle found; the city site answers 403), Amani Brewing at 654 Ropp Drive (handle amanibrewing on amani-co.com, but the only vendor event on the readable page is a Black Friday vendor afternoon, November 27, 2026; the researcher's 'several markets a year' could not be read, so no row), Main Street Martinsburg (handle mainstreetmartinsburg_ on its site, annual festivals only); no feed found (The Journal /feed/ 429; ObserverWV is Shepherdstown)
- Goffstown, NH (hosts lane 7, 2026-12-01): no farmers market or recurring vendor series found; Goffstown Main Street Program (handle goffstownmainstreet on goffstownmainstreet.org, events are the Pumpkin Regatta, Shop Small Saturday, Friday Night Lights and First Night, all annual); no feed found (goffstownnews.com /feed/ 404, Patch unverified)
- Aberdeen, MD (hosts lane 7, 2026-12-01): Second Saturdays Farmers Market at Festival Park (run by the town with Aberdeen Main Street, no 2026 confirmation, Main Street site links Facebook only; aberdeenmd.gov and aberdeenmainstreetmd.com unreadable); no feed found (Patch 404, The Aegis fails to connect)
- Weirton, WV (hosts lane 7, 2026-12-01): Second Saturdays at the Weirton Event Center (run by the Top of West Virginia visitors bureau, season ended September 12, 2026, no handle on the pages read), Weirton Food Truck Festival (annual, Facebook only), Weirton farmers market (stale directory listings); feed only (Weirton Daily Times)
- Colchester, VT (hosts lane 7, 2026-12-01): Colchester Fall Market (annual, run by the town at 80 Dick Mazza Dr, town account), Wednesday farmers market at Burnham Library (no presence of its own); no feed found (Colchester Sun /feed/ 404; VTDigger is statewide)
- Waterville, ME (hosts lane 7, 2026-12-01): Downtown Waterville Farmers' Market (Thursdays, Head of Falls Park in summer and Chace Forum in winter; watervillefarmersmarket.org answers 403 to our agent, so the Instagram link the researcher saw there could not be read, and no other page prints a handle), Made: Maine Makers Market at Ticonic Gallery, 93 Main St (seasonal; the ticonicgalleryandstudios handle sits on an unlabelled icon on a Waterville Creates page), Waterville Food Truck Park (Facebook only); no feed written (Centralmaine.com is listed under Augusta)
- La Vista, NE (hosts lane 7, 2026-12-01): La Vista Local Market at City Centre (city-run, June 27, July 25 and August 22, 2026, city account only; the city site offers iCalendar and RSS feeds of city events), Last Friday Night Markets (a 2025 listing), Kros Strain Brewing (no vendor series); no feed written (WOWT and KMTV are Omaha)
- Beckley, WV (hosts lane 7, 2026-12-01): Uptown Farmers' Market (Facebook only under Beckley Events, latest schedule 2025), the Downtown Market at 101 Main St (indoor storefront, no site), Second Saturdays (chamber-run); no handle anywhere; no feed written (The Register-Herald search RSS 429; WOAY is Oak Hill)
- Deming, NM (hosts lane 7, 2026-12-01): Deming MainStreet (annual events only on its site, no visible handle), a 2021 MainStreet Market at the Luna County Courthouse Park (no later evidence), no farmers market, brewery or makers series found (the Saturday market result is Las Cruces); no feed found (no Deming outlet feed)
- Clarksburg, WV (hosts lane 7, 2026-12-01): Clarksburg Farmers Market in the Tractor Supply lot on Emily Drive (Saturdays 9am-1pm from May 9, 2026; Facebook page only), First Fridays Downtown Clarksburg at Jackson Square (vendors, Facebook only); the Clarksburg Yard and Premium Outlets markets are Clarksburg, MD; feed only (WBOY)
- Boulder City, NV (hosts lane 7, 2026-12-01): Green Chefs Farmers Market at the senior center, 813 Arizona St (Fridays per a 2025 listing, no Instagram on any page, 2026 status unknown), Art in the Park, Doodlebug Bazaar and the Beerfest (annual); feed only (Boulder City Review)
- Huron, SD (hosts lane 7, 2026-12-01): Huron Farmers Market at Campbell Park (Saturdays per directory listings, no site or handle), Vendor Fair (October 3, 2026, annual); feed only (Huron Plainsman)
- Scottsbluff, NE (hosts lane 7, 2026-12-01): 18th Street Farmers' Market (Saturdays June to September, Facebook only), a 2021 winter market, Downtown Scottsbluff Association (Facebook only), Heirloom Market (Gering); feed only (Star-Herald; the KNEB feed's newest item is August 2026)
- Milford, DE (hosts lane 7, 2026-12-01): Riverwalk Farmers Market at 1 S Walnut St (Saturdays May 2 to October 31, 2026) and monthly First Fridays, both run by Downtown Milford Inc, whose site renders no readable text and whose Eventeny pages print only Eventeny's and the tourism office's visitcentralde accounts, no DMI handle; Mispillion River Brewing (food trucks only); the Made on Main and Night Bazaar results are Milford, IN and PA; feed only (Milford LIVE)
- South Sioux City, NE (hosts lane 7, 2026-12-01): Street Eats food trucks (Mondays in 2025, chamber account), South Sioux Farmers Market (directory stub); no feed written (KTIV is Sioux City, IA; the Dakota County Star /feed/ 404)
- Box Elder, SD (hosts lane 7, 2026-12-01): Summer Community Nights / Family Food Truck Nights (city-run with non-selling booths, 2025 dates only), Salute to Ellsworth (September 12, 2026, annual, city); no feed found (the city RSS is a CivicPlus link, Black Hills Pioneer is Spearfish)
- Spearfish, SD (hosts lane 7, 2026-12-01): Neighbors 2 Neighbors Farmers Market (Saturdays, July 2026 dates on visitspearfish.com, whose only handle is the tourism office's visitspearfish), Brady Park farmers market (Facebook only), Downtown Friday Nights (under Visit Spearfish), Crow Peak Sip-N-Shop (a 2024 one-off); feed only (Black Hills Pioneer)
- Smyrna, DE (hosts lane 7, 2026-12-01): Smyrna Farmers Market at Town Hall (a 2019 LandCAN listing only), Asbury Church market (search snippet only), Smyrna at Night (annual festival), Blue Earl Brewing (a 2022 food truck throwdown and a stale 2016 handle); no feed found (the town CivicAlerts page prints no RSS URL)
- South Charleston, WV (hosts lane 7, 2026-12-01): South Charleston Farmers Market at 4006 MacCorkle Ave SW (vendors, food trucks and events, city-run with the city as site contact; no Instagram handle found, the city's Events Calendar plugin offers an iCal export), Mound Arts & Crafts Fair (annual); no feed written (cityofsouthcharleston.com/feed/ newest item December 2020; WCHS and WOWK are Charleston)
- Las Vegas, NM (hosts lane 7, 2026-12-01): Tri-County Farmers Market (undated listing, dead site, no handle), MainStreet de Las Vegas (handle mainstreetdelasvegas, but only the annual People's Festival, September 26), the city craft fair (annual, city account); no feed found (Las Vegas Optic /feed/ 429)
- Beatrice, NE (hosts lane 7, 2026-12-01): Beatrice Farmers Market at 6th and High (Thursdays 4-6:30pm, May 14 to October 8, 2026, on its own site, which links Facebook only), MainStreet Beatrice (handle mainstreetbeatrice, annual events only); no feed found (KWBE 400, Beatrice Daily Sun redirects to a TollBit host)
- Evanston, WY (hosts lane 7, 2026-12-01): Evanston Farmers Market at Depot Square (Thursdays 3-7pm July to September per the extension directory, which links Facebook only; the city page carries the city's own Instagram), Brew Fest, Cowboy Days craft fair and the county fair (annual); no feed found (uintacountyherald.com /feed/ and /rss 404, search RSS 403)
- Essex, VT (hosts lane 7, 2026-12-01): EPR Farmers Market at Sand Hill Park (Wednesdays 4-7pm, June 3 to August 19, 2026, run by Essex Parks and Recreation under its essex_parksrec account), Maverick Market at the Essex Experience (2021, the property is for sale), Five Corners Farmers' Market (Essex Junction, 2018 information, Facebook); no feed found (Essex Reporter /feed/ 404 and search RSS 403; VTDigger is statewide)
- Green River, WY (hosts lane 7, 2026-12-01): Green River Farmers Market at Uinta Drive and Roosevelt (Wednesdays 4-7pm through September 2, 2026, sponsored by the Urban Renewal Agency and Main Street, Facebook event links only, no market Instagram), Wild Sage Market co-op (did not proceed), annual festivals otherwise; no feed found (Green River Star /feed/ 404; SweetwaterNOW is Rock Springs and already listed)
- Riverton, WY (hosts lane 7, 2026-12-01): Riverton farmers markets on Wednesdays at City Park and Saturdays at City Hall (both Facebook only per every page read), Riverton Downtowners (annual events), Fremont Local Market (a retail store); no feed written (County 10 is Lander)

#### Skipped, and why (hosts lane 7)
- Wheeling Heritage (Wheeling, WV): handle wheelingheritage on wheelingheritage.org, which runs Handmade Holiday, a one-day juried makers market of about 55 vendors at the Wheeling Artisan Center, 1400 Main Street (December 5, 2026, 10am-3pm, $55 a booth); annual, so no row. Centre Market, 2200 Market St: centremarket.org prints no Instagram and its /events/?ical=1 (13 events) lists shop classes and wine tastings, not vendor markets; Wheeling Farmers Market (a 2021 tourism listing, no handle), Glen Dale Farmers Market (Glen Dale, Wednesdays 3-6pm in 2026), FunFest Fridays at Wheeling Park (a 2022 snippet, parks account)
- Main Street Greenville (Greenville, MS): runs the Greenville Farmers' Market with a 2026 application, but the @mainstreetgvillems printed on mainstreetgreenville.com sits under a Facebook label, not an Instagram one; no row
- Malchow Plaza Farmers Market (Aberdeen, SD), Main Street Clinton's Olde Towne Markets and Fresh at Five (Clinton, MS), Middletown Farmers Market (Middletown, DE, town ICS export), Tuesday Market Moscow (tuesdaymarketid.com) and Camellia City Market (Slidell, LA): real recurring markets with their own sites or pages and no Instagram on any page we may use; with South Portland Farmers' Market (handle sopofarmersmarket on MarketSpread only), the batch's candidates for a pass that sources handles another way
- City, chamber, state or tourism accounts only: Downtown Madison Farmers Market (city), Teche Area Farmers Market New Iberia (city), Genuine MS Farmers Market Brandon (Mississippi Department of Agriculture, msdeptofag), Moscow Farmers Market (City of Moscow Community Events), Winter Farmers' Market Dickinson (visitdickinson listing), Visit Aberdeen SD (visitaberdeensd), Williston Area Chamber Junior Market (chamber, kids only, twice a year)
- Downtown associations with annual or non-vendor events only: Wickford Village (ilovewickfordvillage, North Kingstown), Aberdeen Downtown Association (concerts; its Events Calendar accepts ?ical=1), Main Street Dodge City (Final Friday arts evenings), Downtown Henderson Partnership (Market on Main twice a year)
- Breweries and venues with no vendor series: 603 Brewery Londonderry (annual Fire on Main), Five.0.Five Brewing Fremont, Dodge City Brewing, Wicked Bayou Brewing Slidell, Crooked Hammock Middletown (one-off Vendor Village), Volunteer Brewing Middletown (food truck visits), Hidden Trail Brewing Garden City (a dated Brews and Browse pop-up), One-Legged Pheasant Aberdeen, West Sixth Farm Frankfort, Moscow Brewing (Tuesday Market beer garden)
- Out-of-city or out-of-state finds: West River Farmers Market (Londonderry, VT, for Londonderry NH), Hernando and Olive Branch markets (for Horn Lake), Glen Dale Farmers Market (for Wheeling), Spyglass Brewing makers market (Nashua, for Hudson), Locally Yours pop-up (Ridgeland, for Madison), Pearl brewery and market pages that are the Pearl in San Antonio, Visit Norfolk brewery markets that are Norfolk, VA, a Greenville farmers market Instagram that is Greenville, SC
- Metro, regional and statewide feeds not written because the outlet is in another city: WWL-TV (New Orleans, for Slidell), KX News (Bismarck, for Dickinson), KVRR (Fargo, 429), 103GBF (Evansville, for Henderson), The Times Leader (Martins Ferry, OH, for Wheeling), Press Herald (Portland, for South Portland, already listed), DeSoto County News (already listed under Southaven, for Horn Lake), NWPB (Pullman, stale); city and town feeds not written because they are notices rather than news: brandonms.org/feed/, clintonms.org/feed/, middletown.delaware.gov home-page-news
- Organization accounts kept as hosts this batch because the market is the organization's own weekly series: Downtown Rock Springs (Main Street Market), Brunswick-Topsham Land Trust (BTLT Saturday Farmers Market), Hammond Downtown Development District (Hammond Farmers & Artisans Market), Prairie Loft (market manager of the Highland Park Farmers Market since May 2026), Heart of Biddeford (Biddeford Public Market), Discover Downtown Westbrook (Westbrook Handmade); each row says so. Left out on the same question because the account is a city, parks, state or brand-wide one: Papillion Recreation, South Burlington Recreation and Parks (sbrecdept), Lincoln RI Parks and Recreation, Seacoast Eat Local (seacoasteatlocal, Portsmouth), Aquidneck Community Table (actlocalri, Newport), City of Mesquite, City of Auburn
- Moderation Brewing (Brunswick, ME): handle moderationbrewing on moderationbrewery.com, but a food truck rotation only, no vendor market; Allagash Bungalow (Scarborough): company-wide allagashbrewing account; Dialectic Brewing (Mandan): no vendor events; Square State Brewing (Rock Springs), First Street Brewing (Hastings), Pals Brewing (North Platte), Banded Brewing (Biddeford), River Junction Brewing (Sanford, one December 2024 market), Magic Hat Artifactory (South Burlington): no vendor series
- Brunswick Downtown Association 2nd Friday series (Brunswick, ME; second Fridays 4-7pm May 8 to September 11, 2026 with pop-up vendors per the Press Herald) and the Brunswick downtown farmers market on the Mall (Tuesdays and Fridays): brunswickdowntown.org timed out on two fetches and brunswickfarmersmarket.com serves a content stub, so no handle could be read; the first candidates for a later pass in this batch, with Malchow-style Facebook-only markets at Fernley, Watertown SD, Bedford NH, Columbus NE and Scarborough
- Downtown at Sundown (Brookings) is written although it is a concert series, because its own site puts local retail and food vendors on every night and takes vendor applications; the Aberdeen Downtown Association concerts (lane 7 batch 1) had no vendor line and were not
- Greenbelt Online feed (Greenbelt, MD): parses but its newest item is 61 days old, just over the 60-day rule; Greenbelt News Review /feed/ carries one 2025 item; both left out, so Greenbelt has a host and no feed
- Metro, regional and statewide feeds not written: KFYR and KX News (Bismarck, for Mandan), Dakota News Now (Sioux Falls, for Brookings), Press Herald and WMTW (Portland, for Scarborough, Biddeford, Westbrook and Auburn; the Press Herald is already listed), Sun Journal (Lewiston, already listed, for Auburn), VTDigger (statewide, for South Burlington), Central Nebraska Today (Kearney, for Hastings), WOWT and KMTV (Omaha, for Papillion), 103GBF-style regional stations; the Rock Springs Rocket-Miner search RSS returns the wyomingnews.com results already listed under Cheyenne
- Organization and venue accounts kept as hosts this batch because the market is their own recurring series: Downtown Sheridan Association (3rd Thursday Street Festival), Main Street Fairmont (Hometown Markets), The Arts Center Jamestown (Downtown Arts Market), Ardovino's Desert Crossing (its Saturday farmers market), Allegany Farmers Market Association (three markets), The Rebel Market (three shows at one Gorham farm). Left out: Ritual Market (shopritualmaine, Augusta), a roaming Kennebec Valley organizer with one Augusta date a year; Amani Brewing (amanibrewing, Martinsburg), one Black Friday vendor afternoon on its readable page; Main Street Martinsburg (mainstreetmartinsburg_) and Goffstown Main Street Program (goffstownmainstreet), annual events only
- Waterville Farmers Market (Waterville, ME): watervillefarmersmarket.org answers 403 to our agent although the researcher's fetcher read an Instagram footer link there; left in notFound with that reason, the first candidate for a later pass that can read the site
- City, parks, tourism or chamber accounts only: Hyattsville Farmers Market (city), Martinsburg Farmers Market (city), La Vista Local Market (city), Colchester Fall Market (town), Gallup ArtsCrawl (visitgallup), Weirton Second Saturdays (visitors bureau), Beckley Second Saturdays (chamber), Aberdeen MD Second Saturdays (town and Main Street, Facebook only), Sunland Park Gateway market (cityofsunlandpark), Whitney Commons Farmer & Artisan Market Sheridan (visitsheridan)
- Metro, regional and statewide feeds not written: El Paso Matters and KRQE (for Sunland Park and Gallup), East Idaho News (Idaho Falls, for Ammon), Dominion Post (Morgantown, already listed, for Fairmont), ObserverWV (Shepherdstown, for Martinsburg), WOAY (Oak Hill, for Beckley), WOWT and KMTV (Omaha, for La Vista), VTDigger (statewide, for Colchester), Press Herald (Portland, already listed, for Windham, Gorham and Saco), sheridanwyoming.com (a travel guide site; The Sheridan Press was written instead), Carroll County Times (Baltimore Sun, returns HTML)
- Handles taken from the South Dakota Specialty Producers Association directory (localfoods.sdspecialtyproducers.org), a producer association's market directory treated like an extension directory: Capital City Farmers Market (Pierre), Brandon SD Farmers Market and Vermillion Area Farmers Market; none of the three markets' own pages prints an Instagram link, and the Vermillion listing reads as a few years old, so that row says the account may be quiet
- Organization and venue accounts kept as hosts this batch because the series is their own: Mitchell Main Street & Beyond (Palace City Farmers Market, newest readable page 2025), Bennington Community Market (a store hosting a weekly farmers market), Belgrade Community Coalition (Belgrade Summer Nights, a five-night block party with vendors known from the Visit Belgrade guide; its own site shows only Holiday Hoopla vendor applications). Left out on the same question: Downtown Milford Inc (no handle, site renders nothing), Essex Parks and Recreation (essex_parksrec), MainStreet Beatrice and MainStreet de Las Vegas (annual events), Downtown Rutland Partnership (downtownrutland, no vendor series of its own), Better Bennington (downtownbennington, annual), Gallatin Valley Farmers Market (Bozeman parent account, for the Belgrade Thursday market), Visit Spearfish (tourism), the chambers of South Sioux City and Vermillion (Street Eats, Thursdays on the Platz)
- Facebook-only or directory-only markets for a later pass: Clarksburg Farmers Market and First Fridays, Beatrice Farmers Market (own site, 2026 schedule), 18th Street Farmers' Market Scottsbluff, Green Chefs Farmers Market Boulder City, Huron Farmers Market, Brady Park and Neighbors 2 Neighbors markets Spearfish, South Charleston Farmers Market (city, iCal export), Evanston, Green River and Riverton farmers markets, Bennington Farmers' Market at 150 Depot St (site certificate expired)
- Metro, regional and statewide feeds not written: KTIV (Sioux City, for South Sioux City), Dakota News Now (Sioux Falls, for Brandon), County 10 (Lander, for Riverton), SweetwaterNOW (already listed, for Green River), Rocket-Miner search RSS (wyomingnews.com results, for Green River), Black Hills Pioneer (for Box Elder; written under Spearfish), VTDigger (statewide, for Essex, Rutland, Bennington and Brattleboro), WCHS and WOWK (Charleston, for South Charleston), KNEB (Scottsbluff, newest item August 2026), Mitchell Now (one item, 63 days old), Brandon Valley Journal (newest item 2024), cityofsouthcharleston.com/feed/ (2020), the Box Elder and Brattleboro town feeds (government notices)

#### Candidates that failed the code check (hosts lane 7)
- Dodge City Daily Globe feed and Garden City Telegram feed: robots.txt disallows our agent
- Fremont Tribune, The Independent (North Kingstown), Derry News, KVRR Dickinson tag feed: HTTP 429; Fremont Tribune search RSS redirects to a TollBit host
- Moscow-Pullman Daily News /feed/ and search RSS, onlinemadison.com/rss, Delta Democrat-Times search RSS: HTTP 403; WXVT /rss and /feed/, deltanews.tv, thedickinsonpress.com /feed/, clintoncourier.net, Patch feeds for Pearl, Slidell, North Kingstown and Hudson: 404
- slidellindependent.com, hudsonlitchfieldnews.com, madisoncountyjournal.com: fetch fails (TLS or DNS)
- Nutfield Publishing (Londonderry Times) feed: newest item February 2021; South Portland Sentry feed: newest item March 2025; Town of Middletown DE home-page-news RSS: 4 items with no dates
- markets.farmland.org/markets/314048 (Moscow Farmers Market listing with a Market Instagram link): HTTP 429 on three fetches; camelliacitymarket.org: 200 with a 163-byte empty page
- gcdowntown.com/events/?ical=1: returns HTML, not a VCALENDAR, so the Garden City row reads /events instead; centremarket.org/events/?ical=1: a live ICS of shop classes, not written
- oxfordcommunitymarket.com home: 0 dated lines to our reader, so the Oxford Community Market row has no schedule page; norfolknefarmersmarket.org/market-dates-and-hours: 0 dated lines, so the Norfolk row reads the home page
- fernleyreporter.com/rss/articles: HTTP 403; hastingstribune.com and hammondstar.com search RSS: HTTP 429; thepublicopinion.com (Watertown): robots.txt disallows our agent; watertownpublicopinion.com, valleybreeze.com /feed, seacoastonline.com (Arc path and /feed/), fosters.com: 404; sarpycountynews.com, mandannews.com, theothersideofvermont.com: fetch fails
- journaltribune.com feed (Biddeford): newest item September 2019; rustondailyleader.com /feed/: one item from March 2026; downtownwestbrook.com/feed/: HTTP 500
- brunswickdowntown.org (two pages): connect timeout on two fetches; keenefarmersmarket.com: a consent stub with no content; brookingsfarmersmarket.com home and /events, rustonfarmersmarket.org home: 0 dated lines to our reader, so those rows have no schedule page; heartofbiddeford.org/downtown-events/: 0 dated lines, so the row reads the home page widget; the Locable .ics export on downtownrs.com and the Squarespace ?format=ical exports on hammondddd.squarespace.com were not written
- watervillefarmersmarket.org: HTTP 403; ritualmaine.com (apex host): fetch fails, www host answers; elkodaily.com and news-bulletin.com: robots.txt disallows our agent; journal-news.net /feed/, times-news.com, timeswv.com, wvnews.com, register-herald.com, laconiadailysun.com, yankton.net search RSS: HTTP 429; downtownsheridan.org All-in-One Event Calendar export: robots.txt disallows our agent
- gallupsun.com /feed/, goffstownnews.com /feed/, colchestersun.com /feed/, Patch Aberdeen MD: 404; theaegis.com, cumberlandtimesnews.com: fetch fails; wcbcradio.com/feed/: 0 items; the Press Herald Biddeford-Saco-OOB Courier feed is a comments feed; baltimoresun.com Carroll feed: 403; fairmontstate.edu /feed/: HTML
- downtownwestminsterfarmersmarket.com home: 0 dated lines, so the row reads /about; mainstreetfairmont.org home renders only board meetings and Festival Cucina, so the row reads the Hometown Market vendor application page; marketatthemeridian.com/in-season: 0 dated lines, so the row reads the home page
- capjournal.com (Pierre): robots.txt disallows our agent; lasvegasoptic.com, belgrade-news.com, beatricedailysun.com /feed/: HTTP 429; uintacountyherald.com search RSS: 403, /feed/ and /rss: 404; greenriverstar.com /feed/, essexreporter.com /feed/, Dakota County Star /feed/: 404; plainsmannews.com: fetch fails; Mitchell Republic search RSS returns HTML (its /index.rss works)
- downtownmilford.org: 200 with no readable text and /riverwalk-farmers-market/ 404; belgreatmt.org/vendor-info and /event-hub: 404; localfoods.sdspecialtyproducers.org/listing/vermillion-area-farmers-market/: 404 (the listing is at /vermillion-area-farmer-market/)
- brattleboroareafarmersmarket.com home: 0 dated lines, so the row has no schedule page; belgreatmt.org/events: 0 dated lines (script calendar), so that row has no schedule page; mitchellmainstreet.com's market page is the 2025 listing, so the row reads the chamber-wide /events/ calendar
<!-- hosts-lane-7:end -->
<!-- hosts-lane:end -->

## Population lane additions (2026-11-23)

- Eventbrite sitemap seeds: https://www.eventbrite.com/sitemap_xml/sitemap_index.xml (named in robots.txt) lists "top search pages"; the /d/<st>--<place>/matcha/ ones are read by the Eventbrite crawler on the default walk (about 30 places, cached a week in .cache/eventbrite-matcha-places.json; off with EVENTBRITE_SEEDS=0, skipped on --cities lists).
- Probed and not used: Eventeny, Posh, Partiful, SweatPals sitemaps, Luma search, Meetup events sitemap. Reasons in docs/DISCOVERY-YIELD.md.

## Researched storefronts (Population lane, P2, 2026-11-23)

- Files `data/shops-<region>-<part>.json` (`{generated, group, shops[]}`) are written by research workers following `docs/SHOPS-WORKER.md`; the pipeline never rewrites them. `ingest/lib/shops/curated.js` keeps a row only with a name, a street address, a city, a two-letter state, a public `source_url` and a `read` date, geocodes the address through the committed Nominatim cache (coordinates are never taken from the file) and holds what does not geocode.
- Shop rows gain optional fields: `source_url`, `read`, `menu_url`, `image_url`, `image_credit`, `confirmed_via` (`own-site`, `instagram-bio`, `press+site`); `source` is `web` beside `osm` and `brand`. `verified` for a `web` row means the shop was confirmed on its own site or its Instagram handle from its own site, never from press alone.
- Ids are `brand:web-<name>-<state>-<city>-<street>-<hash>` (the site's `?shop=` deep link accepts only `osm:` and `brand:` ids), never an OSM id; the 150 m same-name dedupe in `ingest/lib/shops/merge.js` merges a researched row with an OSM or brand row (the first row keeps its id; the others fill gaps and a verified row makes the merged one verified).
- `image_url` is the shop's own site photo only, with `image_credit`; never an Instagram CDN URL, never a press, Google or Yelp image. Hours are in OpenStreetMap `opening_hours` syntax so the card renders them.
- `npm run shops -- --no-osm` rebuilds the layer from the existing OSM rows, the brand sites and these files without calling Overpass.

## Keyed storefront search: Yelp Fusion and Foursquare Places (Population lane, P2)

- `npm run shops:keyed -- [--provider yelp|foursquare] [--cities "Raleigh NC,Durham NC"] [--limit 40] [--dry]` (`ingest/shops-keyed.js`, `ingest/lib/shops/providers.js`). Off until `YELP_API_KEY` / `FOURSQUARE_API_KEY` are in `.env` (each provider skipped on its own). Walks `data/cities.json` biggest first from a saved position (`.cache/keyed-cursor.json`), one search per city per provider (`matcha` plus tea and coffee categories, 50 results), at most 290 Yelp and 300 Foursquare calls a day, one call about every 1.1 s, stop on 401, 403 or 429.
- What is kept: a provider answer is a lead, held 24 hours in the gitignored cache (`.cache/keyed-places.json`). A row reaches `data/shops-keyed-<provider>.json` only after the shop's own public site prints the same street number (or zip) and either the name says matcha or is a known chain with matcha on the site (tier `shop`), or the site's own menu page lists three distinct matcha drinks (tier `serves`). Every stored field comes from the shop's own site; nothing from the provider is kept, not even its id or an attribution line (`docs/YELP-TERMS.md`; rows are keyed by name and street number). Yelp Fusion returns no website, so a Yelp lead is matched to a site by code (`knownSites`, by name against `data/sources.json` and `data/shops.json`) or expires with the cache; Yelp answers never go to a worker or into a model prompt (terms section 9). The daily run (`npm run daily`, docs/DAILY-RUN.md) and `npm run refresh` run the Yelp search once a UTC day at most between them (`--limit 250`, stamp `.cache/yelp-leads-day.txt`) after the ingest.
- Rows flow through `ingest/lib/shops/curated.js` like the researched ones: `npm run shops -- --no-osm --no-brands`.

- Evidence levels for researched rows (`confirmed_via`): `own-site`, `instagram-bio` and `press+site` set `verified`; `public-page` (a non-Yelp public page that names the shop and its address: an ordering page header, a Linktree, a market or mall directory, local press or OpenStreetMap) is shown with `verified` false until an own page confirms it. `instagram-posts` (added 2026-11-25) sets `verified`: the place's own business or creator Instagram account, read through the Graph API only, names three or more distinct matcha drinks in its last 30 posts (tier `serves`, `source_url` the newest post that names one) or fewer (then the note starts "Menu mentions matcha"); see `ingest/shops-instagram.js`. A Yelp lead that does not confirm is forgotten.

## Instagram-only matcha shops (ig-only lane, 2026-12-02)

- Rule change (Steven, 2026-12-02): a dedicated matcha shop with no website of its own, only an Instagram account, may go on the map as tier `shop` when its name and street address come from OpenStreetMap or a public listing. Until then a shop needed its own site (`own-site`) or an Overture place. No new evidence value: these rows use `confirmed_via: "public-page"`, which the map already draws (`verified` stays false until an own page confirms the shop), and city pages, which list only `verified` shops (`tools/gen-pages.js`), do not list them yet.
- Allowed address and evidence pages: an OpenStreetMap node or way, Overture, Atly, MapQuest, a city, mall or food-hall directory, a newspaper, magazine or local-guide article, or an ordering page or link page the shop runs itself (Toast, Square, Fronteats, bio.site). The page that prints the address is `source_url` with `read` the day it was read; the matcha-first evidence and its page go in `notes`. Matcha-first means matcha leads: the name plus a listing that treats it as a matcha place, or an article or menu that does. A cafe that merely has matcha drinks is tier `serves`, not `shop`.
- Never: Yelp text, Google Places or Google Maps data (a Google result is a name or lead only), any Meta surface (instagram.com, facebook.com, threads.net) or TikTok, and Meta-hosted images. A handle comes only from the listing, the shop's own page or a web search for "<name> instagram", and `notes` says which. Chains and borderline chains (about five or more locations, franchises), "coming soon" or unopened places, closed places, carts, trucks and pop-ups with no fixed shop are held.
- Rows: `data/shops-ig-only-b<N>.json` (same shape as `data/shops-dedicated-b1.json`), merged by `npm run shops -- --no-osm --no-brands` with the earlier rows' `fetched` stamps restored, then `node tools/mark-chains.js`. Existing rows that a public page now confirms are promoted in `data/shops-overrides.json` with a `why`.
- Geocoding: on 2026-12-02 Nominatim refused this machine's requests (HTTP 629), so the merge ran with `--no-fetch` (a refused lookup would otherwise be cached as a miss for 7 days) and the new addresses were geocoded once by hand into `data/overrides.json` (`geocode_source` "manual"), each with a `why` naming the source: the shop's own OpenStreetMap node when there is one (MATCH | A), otherwise the US Census Bureau's public address geocoder (geocoding.geo.census.gov, public domain), whose matched address is recorded and checked against the street (a match on another street, Peachtree Dr for Peachtree Rd, was rejected for the next one). The same route geocoded Fujiissa (Duluth GA, `data/shops-dedicated-b2.json`), held since 2026-12-01 because Nominatim has no 3875 Venture Dr.
- Kattea Boba House (Hoffman Estates) and Cafe Blessing (Schaumburg) went live the same day as tier `serves` rows under the same public-listing rule (Atly; notes start "Menu mentions matcha"), at Steven's request.
- Per-metro ledger (published, still held and why): side-session note `ig-only-lane-2026-12-02.md`.
