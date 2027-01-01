// Market vendor rosters: the public vendor / maker / food pages of the big recurring and seasonal markets. A vendor line with a
// matcha word on a page that also lists market dates becomes an event for each listed date (the market's hours as time when the
// line says them, the market address as venue). A matcha vendor on a roster with no dates becomes a watch-list candidate only:
// no dates, no event.
//
// How a page is read (the shared fetcher: robots.txt, 1 request per second per host, 6-hour cache, cap 6 pages per market):
//   1. the market's start pages, then up to 4 same-host links whose address names vendors, makers, food, eat, shop, exhibitors,
//      artists or a directory;
//   2. JSON-LD Events on a page give dates (and times) directly;
//   3. otherwise the date lines of the page: a line with an explicit month and day, a year-less date inside 180 days, and one of
//      the words open, hours, dates, market, weekend, every, season ("Open Fri-Sun 11am-8pm, Nov 21 - Dec 24");
//   4. roster lines: short lines (2 to 7 words, no final period, not a list of food categories) with a matcha word.
// Checked 2026-11-22 (HTTP 200, robots.txt allows the pages; vendor lists are mostly rendered by script, so most return no
// roster in the HTML): smorgasburg.com (Framer, no vendor pages), urbanspacenyc.com (Vanderbilt Market only now; the holiday
// markets moved to hfbrandsandmarkets.com and bryantpark.org), hesterstreetfair.com, artistsandfleas.com, renegadecraft.com,
// uniquemarkets.com, patchworkshow.com, randolphstreetmarket.com, dallasfarmersmarket.org, poncecitymarket.com, wharfdc.com,
// lincolnroadmiami.com (empty page without script). Not reachable from here: grandbazaarnyc.com, oddmarket.la, tifsf.com.
// MarketSpread-style directories are read by ingest/adapters/marketspread.js (another rung), not here.
import { decode, htmlToLines } from "../html.js";
import { findDates, findTime } from "../extract.js";
import { zonedIso, tzFor } from "../tz.js";
import { normCountry, sourceTz } from "../country.js";
import { ldEvents, ldToRaw, siteBudget, gate, finish, skipped, CAP, hasMatcha, slugify, candidateFor, looksLikeHandle } from "./common.js";
import { readEvents } from "../write.js";
import { tagKinds } from "./textfind.js";
import { parseIcs, icsTime } from "../../adapters/ics.js";

// Items of a community calendar or a host's own calendar are validated by that finder (validation-gate lane, 2026-12-01: written as
// validated_by "finder"). The market roster pairing (a vendor list with the page's date lines) and Renegade are not marked.
export const FINDER = "finder";
const CAL_KINDS = new Set(["tec", "ics", "citykit", "dayroster", "localist", "eventpages"]);
export const CAL_CAP = 600; // community calendars have their own fetch budget, apart from the market pages

export const name = "markets";
export const host = "smorgasburg.com";

// id, market name, city/state, the street address of the market, and the pages to start from. A market outside the US adds `country` (ISO code,
// no state needed) and, for a country with several zones, `tz` (international lane, rung 4).
export const MARKETS = [
  { id: "smorgasburg", name: "Smorgasburg", city: "Brooklyn", state: "NY", address: "Brooklyn Bridge Park, Brooklyn, NY", pages: ["https://www.smorgasburg.com/"] },
  { id: "vanderbilt", name: "Urbanspace Vanderbilt", city: "New York", state: "NY", address: "230 Park Ave, New York, NY 10169", pages: ["https://www.urbanspacenyc.com/"] },
  { id: "union-square-holiday", name: "Union Square Holiday Market", city: "New York", state: "NY", address: "E 14th St & Union Sq W, New York, NY 10003", pages: ["https://www.urbanspacenyc.com/union-square-holiday-market"] },
  { id: "bryant-park", name: "Bank of America Winter Village at Bryant Park", city: "New York", state: "NY", address: "1065 6th Ave, New York, NY 10018", pages: ["https://bryantpark.org/", "https://bryantpark.org/plan-your-visit/winter-village"] },
  { id: "columbus-circle", name: "Columbus Circle Holiday Market", city: "New York", state: "NY", address: "Columbus Cir, New York, NY 10019", pages: ["https://www.urbanspacenyc.com/columbus-circle-holiday-market"] },
  { id: "hester-street", name: "Hester Street Fair", city: "New York", state: "NY", address: "129 Essex St, New York, NY 10002", pages: ["https://hesterstreetfair.com/"] },
  { id: "artists-fleas", name: "Artists & Fleas", city: "Brooklyn", state: "NY", address: "70 N 7th St, Brooklyn, NY 11249", pages: ["https://www.artistsandfleas.com/"] },
  { id: "grand-bazaar", name: "Grand Bazaar NYC", city: "New York", state: "NY", address: "100 W 77th St, New York, NY 10024", pages: ["https://www.grandbazaarnyc.com/"] },
  { id: "renegade", name: "Renegade Craft Fair", city: "Chicago", state: "IL", address: "", pages: ["https://www.renegadecraft.com/"] },
  { id: "unique-markets", name: "Unique Markets", city: "Chicago", state: "IL", address: "", pages: ["https://www.uniquemarkets.com/"] },
  { id: "smorgasburg-la", name: "Smorgasburg LA", city: "Los Angeles", state: "CA", address: "787 S Alameda St, Los Angeles, CA 90021", pages: ["https://www.smorgasburgla.com/"] },
  { id: "odd-market", name: "Odd Market", city: "Los Angeles", state: "CA", address: "", pages: ["https://oddmarket.la/"] },
  { id: "patchwork", name: "Patchwork Show", city: "Los Angeles", state: "CA", address: "", pages: ["https://patchworkshow.com/"] },
  { id: "treasure-island", name: "Treasure Island Flea", city: "San Francisco", state: "CA", address: "Avenue of the Palms, San Francisco, CA 94130", pages: ["https://www.tifsf.com/"] },
  { id: "fremont", name: "Fremont Sunday Market", city: "Seattle", state: "WA", address: "N 34th St & Evanston Ave N, Seattle, WA 98103", pages: ["https://www.fremontmarket.com/"] },
  { id: "randolph-street", name: "Randolph Street Market", city: "Chicago", state: "IL", address: "1340 W Washington Blvd, Chicago, IL 60607", pages: ["https://www.randolphstreetmarket.com/"] },
  { id: "dallas-farmers", name: "Dallas Farmers Market", city: "Dallas", state: "TX", address: "920 S Harwood St, Dallas, TX 75201", pages: ["https://www.dallasfarmersmarket.org/"] },
  { id: "rice-village", name: "Rice Village", city: "Houston", state: "TX", address: "Rice Village, Houston, TX 77005", pages: ["https://www.ricevillage.com/"] },
  { id: "ponce-city", name: "Ponce City Market", city: "Atlanta", state: "GA", address: "675 Ponce De Leon Ave NE, Atlanta, GA 30308", pages: ["https://poncecitymarket.com/"] },
  { id: "wharf-dc", name: "The Wharf", city: "Washington", state: "DC", address: "760 Maine Ave SW, Washington, DC 20024", pages: ["https://www.wharfdc.com/"] },
  { id: "lincoln-road", name: "Lincoln Road", city: "Miami", state: "FL", address: "Lincoln Rd, Miami Beach, FL 33139", pages: ["https://lincolnroadmiami.com/"] },
  // Host venues (2026-11-24, second Population window): the market, district and landlord pages our own events already name as the place of a
  // pop-up (SoWa Boston, Texas Farmers' Market at Mueller, The Village District, Downtown Raleigh Partnership, RiNo Art District, the Pearl District
  // and Temescal farmers markets, Grant Park Market). Their home pages carried no "matcha" and no JSON-LD events when read on that day; they are listed
  // so a vendor roster or a dated event page that names matcha is picked up the day it appears.
  { id: "sowa", name: "SoWa Winter Farmers Market and Holiday Market", city: "Boston", state: "MA", address: "550 Harrison Ave, Boston, MA 02118", pages: ["https://www.sowaboston.com/"] },
  { id: "texas-farmers-mueller", name: "Texas Farmers' Market at Mueller", city: "Austin", state: "TX", address: "2006 Philomena St, Austin, TX 78723", pages: ["https://texasfarmersmarket.org/"] },
  { id: "village-district", name: "The Village District", city: "Raleigh", state: "NC", address: "2068 Clark Ave, Raleigh, NC 27605", pages: ["https://www.shopvillagedistrict.com/"] },
  { id: "downtown-raleigh", kind: "citykit", name: "Downtown Raleigh Alliance", city: "Raleigh", state: "NC", address: "", pages: ["https://downtownraleigh.org/events"] },
  { id: "rino", kind: "citykit", name: "RiNo Art District", city: "Denver", state: "CO", address: "", pages: ["https://rinoartdistrict.org/visit/events-calendar"] },
  { id: "pearl-farmers", name: "Portland Farmers Market at the Pearl District", city: "Portland", state: "OR", address: "327 NW 10th Ave, Portland, OR 97209", pages: ["https://www.portlandfarmersmarket.org/"] },
  { id: "temescal-farmers", name: "Temescal Farmers Market", city: "Oakland", state: "CA", address: "5300 Claremont Ave, Oakland, CA 94618", pages: ["https://www.agriculturalinstitute.org/"] },
  { id: "grant-park-market", name: "Grant Park Market", city: "Atlanta", state: "GA", address: "", pages: ["https://www.grantparkmarket.org/"] },
  // Capture lane (2026-12-01): Shop Local Raleigh's community events calendar (members and the public post events, a "Pop-up Market" category among
  // them), a GeoDirectory list read by geodirCards below: the soonest 20 upcoming events, then the pop-up market category. Its own markets (Jolly
  // Raleigh Holiday Market) print a vendor list on a page the event's JSON-LD names (sameAs); a matcha vendor there gets that market's day.
  // Metro finders (2026-12-01): community calendars of the big metros, read for matcha events only (see the calendar readers below and
  // docs/METRO-FINDERS.md). CityKit downtown sites: the /do/ event pages their sitemap lists whose slug names matcha.
  { id: "downtown-phoenix", kind: "citykit", name: "Downtown Phoenix Inc", city: "Phoenix", state: "AZ", address: "", pages: ["https://dtphx.org/events"] },
  { id: "downtown-tempe", kind: "citykit", name: "Downtown Tempe Authority", city: "Tempe", state: "AZ", address: "", pages: ["https://www.downtowntempe.com/events"] },
  { id: "downtown-mesa", kind: "citykit", name: "Downtown Mesa", city: "Mesa", state: "AZ", address: "", pages: ["https://www.downtownmesa.com/events"] },
  { id: "downtown-chandler", kind: "citykit", name: "Downtown Chandler", city: "Chandler", state: "AZ", address: "", pages: ["https://downtownchandler.org/events"] },
  { id: "downtown-arlington", kind: "citykit", name: "Downtown Arlington Management Corporation", city: "Arlington", state: "TX", address: "", pages: ["https://downtownarlington.org/events/calendar"] },
  { id: "dfwi", kind: "citykit", name: "Downtown Fort Worth Inc", city: "Fort Worth", state: "TX", address: "", pages: ["https://www.dfwi.org/events"] },
  { id: "centro-san-antonio", kind: "citykit", name: "Centro San Antonio", city: "San Antonio", state: "TX", address: "", pages: ["https://www.centrosanantonio.org/events"] },
  { id: "downtown-indy", kind: "citykit", name: "Downtown Indy Alliance", city: "Indianapolis", state: "IN", address: "", pages: ["https://downtownindy.org/events/calendar"] },
  { id: "downtown-memphis", kind: "citykit", name: "Downtown Memphis Commission", city: "Memphis", state: "TN", address: "", pages: ["https://downtownmemphis.com/events"] },
  { id: "downtown-tulsa", kind: "citykit", name: "Downtown Tulsa Partnership", city: "Tulsa", state: "OK", address: "", pages: ["https://downtowntulsa.com/events"] },
  { id: "downtown-fresno", kind: "citykit", name: "Downtown Fresno Partnership", city: "Fresno", state: "CA", address: "", pages: ["https://www.downtownfresno.org/events"] },
  { id: "downtown-lincoln", kind: "citykit", name: "Downtown Lincoln Association", city: "Lincoln", state: "NE", address: "", pages: ["https://downtownlincoln.org/events"] },
  // WordPress The Events Calendar sites whose search API answered on 2026-12-01: host calendars from data/hosts.json (every metro), and the
  // community calendars the metro researchers found (Choose Chicago, Columbus Commons, Fountain Square Indy, 365 Things Houston, Downtown Dallas).
{ id: "lafayette-village", kind: "tec", name: "Lafayette Village", city: "Raleigh", state: "NC", address: "", pages: ["https://lafayettevillageraleigh.com"] },
  { id: "durham-food-hall", kind: "tec", name: "Durham Food Hall", city: "Durham", state: "NC", address: "", pages: ["https://durhamfoodhall.com"] },
  { id: "budd-dairy-food-hall", kind: "tec", name: "Budd Dairy Food Hall", city: "Columbus", state: "OH", address: "", pages: ["https://budddairyfoodhall.com"] },
  { id: "the-little-grand-market", kind: "tec", name: "The Little Grand Market", city: "Columbus", state: "OH", address: "", pages: ["https://thelittlegrandmarket.com"] },
  { id: "downtown-columbus-inc", kind: "tec", name: "Downtown Columbus Inc", city: "Columbus", state: "OH", address: "", pages: ["https://downtowncolumbus.com"] },
  { id: "randolph-street-market", kind: "tec", name: "Randolph Street Market", city: "Chicago", state: "IL", address: "", pages: ["https://randolphstreetmarket.com"] },
  { id: "chinatown-yeshi-night-market", kind: "tec", name: "Chinatown YeShi Night Market", city: "Philadelphia", state: "PA", address: "", pages: ["https://chinatown-pcdc.org"] },
  { id: "center-city-district", kind: "tec", name: "Center City District", city: "Philadelphia", state: "PA", address: "", pages: ["https://centercityphila.org"] },
  { id: "garden-at-the-flea", kind: "tec", name: "Garden at the Flea", city: "San Jose", state: "CA", address: "", pages: ["https://gardenattheflea.com"] },
  { id: "downtown-long-beach-alliance", kind: "tec", name: "Downtown Long Beach Alliance", city: "Long Beach", state: "CA", address: "", pages: ["https://downtownlongbeach.org"] },
  { id: "dairy-block", kind: "tec", name: "Dairy Block", city: "Denver", state: "CO", address: "", pages: ["https://dairyblock.com"] },
  { id: "crosstown-concourse", kind: "tec", name: "Crosstown Concourse", city: "Memphis", state: "TN", address: "", pages: ["https://crosstownconcourse.com"] },
  { id: "sowa-boston", kind: "tec", name: "SoWa Boston", city: "Boston", state: "MA", address: "", pages: ["https://www.sowaboston.com"] },
  { id: "dallas-farmers-market", kind: "tec", name: "Dallas Farmers Market", city: "Dallas", state: "TX", address: "", pages: ["https://dallasfarmersmarket.org"] },
  { id: "ponce-city-market", kind: "tec", name: "Ponce City Market", city: "Atlanta", state: "GA", address: "", pages: ["https://poncecitymarket.com"] },
  { id: "union-market", kind: "tec", name: "Union Market", city: "Washington", state: "DC", address: "", pages: ["https://unionmarketdc.com"] },
  { id: "eastern-market", kind: "tec", name: "Eastern Market", city: "Detroit", state: "MI", address: "", pages: ["https://easternmarket.org"] },
  { id: "hemisfair", kind: "tec", name: "Hemisfair", city: "San Antonio", state: "TX", address: "", pages: ["https://hemisfair.org"] },
  { id: "tempe-marketplace", kind: "tec", name: "Tempe Marketplace", city: "Tempe", state: "AZ", address: "", pages: ["https://www.tempemarketplace.com"] },
  { id: "durham-central-park", kind: "tec", name: "Durham Central Park", city: "Durham", state: "NC", address: "", pages: ["https://durhamcentralpark.org"] },
  { id: "downtown-cary", kind: "tec", name: "Downtown Cary", city: "Cary", state: "NC", address: "", pages: ["https://downtowncarync.org"] },
  { id: "downtown-phoenix-farmers-market", kind: "tec", name: "Downtown Phoenix Farmers Market", city: "Phoenix", state: "AZ", address: "", pages: ["https://downtownphoenixfarmersmarket.org"] },
  { id: "reading-terminal-market", kind: "tec", name: "Reading Terminal Market", city: "Philadelphia", state: "PA", address: "", pages: ["https://www.readingterminalmarket.org"] },
  { id: "lodo-district", kind: "tec", name: "LoDo District", city: "Denver", state: "CO", address: "", pages: ["https://lodo.org"] },
  { id: "downtown-okc", kind: "tec", name: "Downtown OKC", city: "Oklahoma City", state: "OK", address: "", pages: ["https://www.downtownokc.com"] },
  { id: "riverside-art-museum", kind: "tec", name: "Riverside Art Museum", city: "Riverside", state: "CA", address: "", pages: ["https://riversideartmuseum.org"] },
  { id: "the-cleveland-market", kind: "tec", name: "The Cleveland Market", city: "Cleveland", state: "OH", address: "", pages: ["https://clevelandvibes.com"] },
  { id: "capitol-market", kind: "tec", name: "Capitol Market", city: "Charleston", state: "WV", address: "", pages: ["https://capitolmarket.net"] },
  { id: "stovehouse", kind: "tec", name: "Stovehouse", city: "Huntsville", state: "AL", address: "", pages: ["https://www.stovehouse.com"] },
  { id: "argenta-arts-district", kind: "tec", name: "Argenta Arts District", city: "North Little Rock", state: "AR", address: "", pages: ["https://www.argentaartsdistrict.org"] },
  { id: "riverfront-wilmington", kind: "tec", name: "Riverfront Wilmington", city: "Wilmington", state: "DE", address: "", pages: ["https://riverfrontwilm.com"] },
  { id: "artists-fleas-cal", kind: "tec", name: "Artists & Fleas", city: "New York", state: "NY", address: "", pages: ["https://www.artistsandfleas.com"] },
  { id: "downtown-colorado-springs", kind: "tec", name: "Downtown Colorado Springs", city: "Colorado Springs", state: "CO", address: "", pages: ["https://www.downtowncs.com"] },
  { id: "thornton-park-district", kind: "tec", name: "Thornton Park District", city: "Orlando", state: "FL", address: "", pages: ["https://thorntonparkdistrict.com"] },
  { id: "riverview-farmers-market", kind: "tec", name: "Riverview Farmers Market", city: "Jersey City", state: "NJ", address: "", pages: ["https://riverviewfarmersmarket.org"] },
  { id: "east-end-market", kind: "tec", name: "East End Market", city: "Orlando", state: "FL", address: "", pages: ["https://eastendmkt.com"] },
  { id: "lakewood-brewing-co", kind: "tec", name: "Lakewood Brewing Co.", city: "Garland", state: "TX", address: "", pages: ["https://lakewoodbrewing.com"] },
  { id: "tupps-brewery", kind: "tec", name: "TUPPS Brewery", city: "McKinney", state: "TX", address: "", pages: ["https://www.tuppsbrewery.com"] },
  { id: "the-gateway", kind: "tec", name: "The Gateway", city: "Salt Lake City", state: "UT", address: "", pages: ["https://atthegateway.com"] },
  { id: "yonkers-downtown-waterfront-bid", kind: "tec", name: "Yonkers Downtown Waterfront BID", city: "Yonkers", state: "NY", address: "", pages: ["https://yonkersdowntown.com"] },
  { id: "cool-spring-downtown-district", kind: "tec", name: "Cool Spring Downtown District", city: "Fayetteville", state: "NC", address: "", pages: ["https://visitdowntownfayetteville.com"] },
  { id: "downtown-sioux-falls", kind: "tec", name: "Downtown Sioux Falls", city: "Sioux Falls", state: "SD", address: "", pages: ["https://dtsf.com"] },
  { id: "downtown-mobile-alliance", kind: "tec", name: "Downtown Mobile Alliance", city: "Mobile", state: "AL", address: "", pages: ["https://www.downtownmobile.org"] },
  { id: "vancouver-farmers-market", kind: "tec", name: "Vancouver Farmers Market", city: "Vancouver", state: "WA", address: "", pages: ["https://vancouverfarmersmarket.org"] },
  { id: "nourish-knoxville", kind: "tec", name: "Nourish Knoxville", city: "Knoxville", state: "TN", address: "", pages: ["https://www.nourishknoxville.org"] },
  { id: "discover-fort-lauderdale-beach", kind: "tec", name: "Discover Fort Lauderdale Beach", city: "Fort Lauderdale", state: "FL", address: "", pages: ["https://discoverftlbeach.com"] },
  { id: "lane-county-farmers-market", kind: "tec", name: "Lane County Farmers Market", city: "Eugene", state: "OR", address: "", pages: ["https://www.lanecountyfarmersmarket.org"] },
  { id: "summit-artspace", kind: "tec", name: "Summit Artspace", city: "Akron", state: "OH", address: "", pages: ["https://www.summitartspace.org"] },
  { id: "aurora-downtown", kind: "tec", name: "Aurora Downtown", city: "Aurora", state: "IL", address: "", pages: ["https://auroradowntown.org"] },
  { id: "the-shops-at-pembroke-gardens", kind: "tec", name: "The Shops at Pembroke Gardens", city: "Pembroke Pines", state: "FL", address: "", pages: ["https://www.pembrokegardens.com"] },
  { id: "torpedo-factory-art-center", kind: "tec", name: "Torpedo Factory Art Center", city: "Alexandria", state: "VA", address: "", pages: ["https://torpedofactory.org"] },
  { id: "provenance", kind: "tec", name: "Provenance", city: "Shreveport", state: "LA", address: "", pages: ["https://yourprovenance.com"] },
  { id: "ginger-and-baker", kind: "tec", name: "Ginger and Baker", city: "Fort Collins", state: "CO", address: "", pages: ["https://gingerandbaker.com"] },
  { id: "springfield-downtown", kind: "tec", name: "Springfield Downtown", city: "Springfield", state: "MA", address: "", pages: ["https://springfielddowntown.com"] },
  { id: "downtown-bridgeport-special-services-dis", kind: "tec", name: "Downtown Bridgeport Special Services District", city: "Bridgeport", state: "CT", address: "", pages: ["https://www.colorfulbridgeport.com"] },
  { id: "newtown-macon", kind: "tec", name: "NewTown Macon", city: "Macon", state: "GA", address: "", pages: ["https://newtownmacon.com"] },
  { id: "service-brewing-co", kind: "tec", name: "Service Brewing Co.", city: "Savannah", state: "GA", address: "", pages: ["https://servicebrewing.com"] },
  { id: "mill-river-park", kind: "tec", name: "Mill River Park", city: "Stamford", state: "CT", address: "", pages: ["https://millriverpark.org"] },
  { id: "stamford-museum-nature-center", kind: "tec", name: "Stamford Museum & Nature Center", city: "Stamford", state: "CT", address: "", pages: ["https://www.stamfordmuseum.org"] },
  { id: "dayton-arcade", kind: "tec", name: "Dayton Arcade", city: "Dayton", state: "OH", address: "", pages: ["https://www.arcadedayton.com"] },
  { id: "parkville-market", kind: "tec", name: "Parkville Market", city: "Hartford", state: "CT", address: "", pages: ["https://parkvillemarket.com"] },
  { id: "connecticut-s-old-state-house-farmers-ma", kind: "tec", name: "Connecticut's Old State House Farmers Market", city: "Hartford", state: "CT", address: "", pages: ["https://osh.wp.cga.ct.gov"] },
  { id: "western-avenue-studios", kind: "tec", name: "Western Avenue Studios", city: "Lowell", state: "MA", address: "", pages: ["https://westernavenuestudios.com"] },
  { id: "lowell-farmers-market", kind: "tec", name: "Lowell Farmers' Market", city: "Lowell", state: "MA", address: "", pages: ["https://www.commteam.org"] },
  { id: "tuscaloosa-farmers-market-at-the-tuscalo", kind: "tec", name: "Tuscaloosa Farmers Market at the Tuscaloosa River Market", city: "Tuscaloosa", state: "AL", address: "", pages: ["https://tuscaloosafarmersmarket.com"] },
  { id: "choose-chicago", kind: "tec", name: "Choose Chicago", city: "Chicago", state: "IL", address: "", pages: ["https://www.choosechicago.com"] },
  { id: "columbus-commons", kind: "tec", name: "Columbus Commons", city: "Columbus", state: "OH", address: "", pages: ["https://columbuscommons.org"] },
  { id: "easton-town-center", kind: "tec", name: "Easton Town Center", city: "Columbus", state: "OH", address: "", pages: ["https://eastontowncenter.com"] },
  { id: "fountain-square-indy", kind: "tec", name: "Fountain Square Indy", city: "Indianapolis", state: "IN", address: "", pages: ["https://fountainsquareindy.com"] },
  { id: "365-things-houston", kind: "tec", name: "365 Things to Do in Houston", city: "Houston", state: "TX", address: "", pages: ["https://365thingsinhouston.com"] },
  { id: "phoenix-bites", kind: "tec", name: "Phoenix Bites", city: "Phoenix", state: "AZ", address: "", pages: ["https://phoenixbites.com"] },
  { id: "downtown-dallas", kind: "tec", name: "Downtown Dallas Inc", city: "Dallas", state: "TX", address: "", pages: ["https://downtowndallas.com"] },
  // Batch 3 (2026-12-01): the thin big metros past the downtowns: Localist calendars that have printed matcha pop-ups (UT Dallas: Vive Matcha at
  // Chess Plaza, Nov 10 2025; Visit Plano: Cha Cha Cup at Albion Fit, Feb 22 2026), Japanese-American societies, night-market organizers.
  { id: "utd-comet-calendar", kind: "localist", name: "UT Dallas Comet Calendar", city: "Richardson", state: "TX", address: "", pages: ["https://calendar.utdallas.edu"] },
  { id: "visit-plano", kind: "localist", name: "Visit Plano", city: "Plano", state: "TX", address: "", pages: ["https://events.visitplano.com"] },
  { id: "visit-downtown-plano", kind: "tec", name: "Visit Downtown Plano", city: "Plano", state: "TX", address: "", pages: ["https://visitdowntownplano.com"] },
  { id: "jas-dfw", kind: "tec", name: "Japan-America Society of Dallas/Fort Worth", city: "Dallas", state: "TX", address: "", pages: ["https://jasdfw.org"] },
  { id: "jas-chicago", kind: "tec", name: "Japan America Society of Chicago", city: "Chicago", state: "IL", address: "", pages: ["https://jaschicago.org"] },
  { id: "phoenix-food-festivals", kind: "tec", name: "Phoenix Food Festivals", city: "Mesa", state: "AZ", address: "", pages: ["https://phoenixfoodfestivals.com"] },
  { id: "in-wilmington", kind: "tec", name: "IN Wilmington", city: "Wilmington", state: "DE", address: "", pages: ["https://inwilmde.com"] },
  // Batch 4 (2026-12-01): university calendars on Localist in the big metros (a probe of calendar.<domain> and events.<domain> for 106 campuses;
  // 25 answer, 7 more refuse the API in robots.txt: Columbia, The New School, CUNY, Louisville, Georgia Tech, UCCS, CSU Bakersfield).
  { id: "fordham-localist", kind: "localist", name: "Fordham University", city: "New York", state: "NY", address: "", pages: ["https://calendar.fordham.edu"] },
  { id: "usc-localist", kind: "localist", name: "USC", city: "Los Angeles", state: "CA", address: "", pages: ["https://calendar.usc.edu"] },
  { id: "luc-localist", kind: "localist", name: "Loyola University Chicago", city: "Chicago", state: "IL", address: "", pages: ["https://events.luc.edu"] },
  { id: "depaul-localist", kind: "localist", name: "DePaul University", city: "Chicago", state: "IL", address: "", pages: ["https://events.depaul.edu"] },
  { id: "trinity-localist", kind: "localist", name: "Trinity University", city: "San Antonio", state: "TX", address: "", pages: ["https://events.trinity.edu"] },
  { id: "ucsd-localist", kind: "localist", name: "UC San Diego", city: "San Diego", state: "CA", address: "", pages: ["https://calendar.ucsd.edu"] },
  { id: "unt-localist", kind: "localist", name: "University of North Texas", city: "Denton", state: "TX", address: "", pages: ["https://calendar.unt.edu"] },
  { id: "tcu-localist", kind: "localist", name: "TCU", city: "Fort Worth", state: "TX", address: "", pages: ["https://calendar.tcu.edu"] },
  { id: "uta-localist", kind: "localist", name: "UT Arlington", city: "Arlington", state: "TX", address: "", pages: ["https://events.uta.edu"] },
  { id: "unf-localist", kind: "localist", name: "University of North Florida", city: "Jacksonville", state: "FL", address: "", pages: ["https://events.unf.edu"] },
  { id: "sjsu-localist", kind: "localist", name: "San Jose State University", city: "San Jose", state: "CA", address: "", pages: ["https://events.sjsu.edu"] },
  { id: "utexas-localist", kind: "localist", name: "UT Austin", city: "Austin", state: "TX", address: "", pages: ["https://calendar.utexas.edu"] },
  { id: "seattleu-localist", kind: "localist", name: "Seattle University", city: "Seattle", state: "WA", address: "", pages: ["https://events.seattleu.edu"] },
  { id: "gwu-localist", kind: "localist", name: "George Washington University", city: "Washington", state: "DC", address: "", pages: ["https://calendar.gwu.edu"] },
  { id: "howard-localist", kind: "localist", name: "Howard University", city: "Washington", state: "DC", address: "", pages: ["https://events.howard.edu"] },
  { id: "stanford-localist", kind: "localist", name: "Stanford University", city: "San Jose", state: "CA", address: "", pages: ["https://events.stanford.edu"] },
  { id: "northeastern-localist", kind: "localist", name: "Northeastern University", city: "Boston", state: "MA", address: "", pages: ["https://calendar.northeastern.edu"] },
  { id: "mit-localist", kind: "localist", name: "MIT", city: "Boston", state: "MA", address: "", pages: ["https://calendar.mit.edu"] },
  { id: "gsu-localist", kind: "localist", name: "Georgia State University", city: "Atlanta", state: "GA", address: "", pages: ["https://calendar.gsu.edu"] },
  { id: "ncsu-localist", kind: "localist", name: "NC State University", city: "Raleigh", state: "NC", address: "", pages: ["https://calendar.ncsu.edu"] },
  { id: "unc-localist", kind: "localist", name: "UNC Chapel Hill", city: "Chapel Hill", state: "NC", address: "", pages: ["https://calendar.unc.edu"] },
  { id: "fiu-localist", kind: "localist", name: "FIU", city: "Miami", state: "FL", address: "", pages: ["https://calendar.fiu.edu"] },
  { id: "unomaha-localist", kind: "localist", name: "University of Nebraska Omaha", city: "Omaha", state: "NE", address: "", pages: ["https://events.unomaha.edu"] },
  { id: "miami-localist", kind: "localist", name: "University of Miami", city: "Miami", state: "FL", address: "", pages: ["https://events.miami.edu"] },
  { id: "ucr-localist", kind: "localist", name: "UC Riverside", city: "Riverside", state: "CA", address: "", pages: ["https://events.ucr.edu"] },
  // Batch 4: calendars the metro 13 to 50 researchers found (Kendall Center listed a weekly "Matcha Meetup" from Aug 26 to Oct 27, 2026).
  { id: "kendall-center", kind: "tec", name: "Kendall Center", city: "Cambridge", state: "MA", address: "", pages: ["https://www.kendallcenter.com"] },
  { id: "harvard-square", kind: "tec", name: "Harvard Square Business Association", city: "Cambridge", state: "MA", address: "", pages: ["https://harvardsquare.com"] },
  { id: "parentmap", kind: "tec", name: "ParentMap", city: "Seattle", state: "WA", address: "", pages: ["https://www.parentmap.com"] },
  { id: "arts-council-long-beach", kind: "tec", name: "Arts Council for Long Beach", city: "Long Beach", state: "CA", address: "", pages: ["https://artslb.org"] },
  { id: "mott-cha", kind: "tec", name: "Mott Cha", city: "Nashville", state: "TN", address: "", pages: ["https://mottcha.co"] },
  { id: "things-to-lou", kind: "tec", name: "Things To Lou", city: "Louisville", state: "KY", address: "", pages: ["https://things-to-lou.com"] },
  { id: "downtown-atlanta", kind: "citykit", name: "Downtown Atlanta Inc", city: "Atlanta", state: "GA", address: "", pages: ["https://downtownatlantainc.com/events"] },
  // Batch 5 (2026-12-01): market organizers with one page per market and a vendor card list (eventpages below): Vibe Artisan Markets runs
  // holiday, spring and summer markets in Austin, Houston, Denver and San Francisco.
  { id: "vibe-artisan-markets", kind: "eventpages", name: "Vibe Artisan Markets", city: "Austin", state: "TX", address: "", pages: ["https://vibeartisanmarkets.com/events/"] },
  // Markets that print each day's own vendor list under a dated heading (dayRosters below).
  { id: "mill-city", kind: "dayroster", name: "Mill City Farmers Market", city: "Minneapolis", state: "MN", address: "750 S 2nd St., Minneapolis, MN 55401", pages: ["https://www.millcityfarmersmarket.org/weekly-vendor-list"] },
  { id: "white-lotus", kind: "dayroster", name: "White Lotus Market", city: "Portland", state: "OR", address: "", pages: ["https://whitelotusmarket.org/events"] },
  // Batch 2 (2026-12-01): the rest of the host calendar sweep, and the CityKit districts it turned up.
  { id: "little-italy-sd", kind: "citykit", name: "Little Italy Association", city: "San Diego", state: "CA", address: "", pages: ["https://www.littleitalysd.com/events/mercato"] },
  { id: "downtown-chula-vista", kind: "citykit", name: "Downtown Chula Vista Association", city: "Chula Vista", state: "CA", address: "", pages: ["https://downtownchulavista.com/events/calendar"] },
  { id: "bellevue-downtown", kind: "citykit", name: "Bellevue Downtown Association", city: "Bellevue", state: "WA", address: "", pages: ["https://www.bellevuedowntown.com/events/calendar"] },
  { id: "downtown-boulder", kind: "citykit", name: "Downtown Boulder Partnership", city: "Boulder", state: "CO", address: "", pages: ["https://boulderdowntown.com/events/event-calendar"] },
  { id: "downtown-fort-collins", kind: "citykit", name: "Downtown Fort Collins", city: "Fort Collins", state: "CO", address: "", pages: ["https://www.downtownfortcollins.com/play/calendar"] },
  { id: "downtown-longmont", kind: "citykit", name: "Longmont Downtown Development Authority", city: "Longmont", state: "CO", address: "", pages: ["https://www.downtownlongmont.com/events/calendar"] },
  { id: "downtown-rochester-mn", kind: "citykit", name: "Rochester Downtown Alliance", city: "Rochester", state: "MN", address: "", pages: ["https://www.downtownrochestermn.com/what-to-do/calendar"] },
  { id: "downtown-green-bay", kind: "citykit", name: "On Broadway Inc", city: "Green Bay", state: "WI", address: "", pages: ["https://downtowngreenbay.com/"] },
  { id: "downtown-bentonville", kind: "citykit", name: "Downtown Bentonville Inc", city: "Bentonville", state: "AR", address: "", pages: ["https://downtownbentonville.org/events/calendar"] },
{ id: "downtown-lee-s-summit-farmers-market", kind: "tec", name: "Downtown Lee's Summit Farmers Market", city: "Lee's Summit", state: "MO", address: "", pages: ["https://downtownls.org"] },
  { id: "aha-night-new-bedford", kind: "tec", name: "AHA! Night New Bedford", city: "New Bedford", state: "MA", address: "", pages: ["https://ahanewbedford.org"] },
  { id: "beaverton-downtown-association", kind: "tec", name: "Beaverton Downtown Association", city: "Beaverton", state: "OR", address: "", pages: ["https://downtownbeaverton.org"] },
  { id: "downtown-yakima-farmers-market", kind: "tec", name: "Downtown Yakima Farmers Market", city: "Yakima", state: "WA", address: "", pages: ["https://downtownyakimafarmersmarket.com"] },
  { id: "downtown-lawrence-inc", kind: "tec", name: "Downtown Lawrence Inc", city: "Lawrence", state: "KS", address: "", pages: ["https://downtownlawrence.com"] },
  { id: "champaign-center-partnership", kind: "tec", name: "Champaign Center Partnership", city: "Champaign", state: "IL", address: "", pages: ["https://champaigncenter.com"] },
  { id: "goggleworks-center-for-the-arts", kind: "tec", name: "GoggleWorks Center for the Arts", city: "Reading", state: "PA", address: "", pages: ["https://goggleworks.org"] },
  { id: "river-arts-district-asheville", kind: "tec", name: "River Arts District Asheville", city: "Asheville", state: "NC", address: "", pages: ["https://www.riverartsdistrict.com"] },
  { id: "asap-asheville-city-market", kind: "tec", name: "ASAP Asheville City Market", city: "Asheville", state: "NC", address: "", pages: ["https://asapconnections.org"] },
  { id: "viva-fall-river", kind: "tec", name: "Viva Fall River", city: "Fall River", state: "MA", address: "", pages: ["https://www.vivafallriver.com"] },
  { id: "santa-fe-railyard", kind: "tec", name: "Santa Fe Railyard", city: "Santa Fe", state: "NM", address: "", pages: ["https://santaferailyard.org"] },
  { id: "santa-fe-farmers-market-institute", kind: "tec", name: "Santa Fe Farmers' Market Institute", city: "Santa Fe", state: "NM", address: "", pages: ["https://farmersmarketinstitute.org"] },
  { id: "kirkland-downtown-association", kind: "tec", name: "Kirkland Downtown Association", city: "Kirkland", state: "WA", address: "", pages: ["https://kirklanddowntown.org"] },
  { id: "danbury-farmers-market", kind: "tec", name: "Danbury Farmers' Market", city: "Danbury", state: "CT", address: "", pages: ["https://danburyfarmersmarket.org"] },
  { id: "downtown-franklin-association", kind: "tec", name: "Downtown Franklin Association", city: "Franklin", state: "TN", address: "", pages: ["https://downtownfranklintn.com"] },
  { id: "steelstacks", kind: "tec", name: "SteelStacks", city: "Bethlehem", state: "PA", address: "", pages: ["https://www.artsquest.org"] },
  { id: "downtown-missoula-partnership", kind: "tec", name: "Downtown Missoula Partnership", city: "Missoula", state: "MT", address: "", pages: ["https://www.missouladowntown.com"] },
  { id: "godwin-mercado-farmers-market", kind: "tec", name: "Godwin Mercado Farmers Market", city: "Wyoming", state: "MI", address: "", pages: ["https://godwinmercado.com"] },
  { id: "lynchburg-community-market", kind: "tec", name: "Lynchburg Community Market", city: "Lynchburg", state: "VA", address: "", pages: ["https://lynchburgcommunitymarket.com"] },
  { id: "laughing-sun-brewing", kind: "tec", name: "Laughing Sun Brewing", city: "Bismarck", state: "ND", address: "", pages: ["https://laughingsunbrewing.com"] },
  { id: "evanston-made", kind: "tec", name: "Evanston Made", city: "Evanston", state: "IL", address: "", pages: ["https://evanstonmade.org"] },
  { id: "hope-artiste-village", kind: "tec", name: "Hope Artiste Village", city: "Pawtucket", state: "RI", address: "", pages: ["https://hopeartistevillage.com"] },
  { id: "iowa-city-downtown-district", kind: "tec", name: "Iowa City Downtown District", city: "Iowa City", state: "IA", address: "", pages: ["https://downtowniowacity.com"] },
  { id: "historic-valley-junction-foundation", kind: "tec", name: "Historic Valley Junction Foundation", city: "West Des Moines", state: "IA", address: "", pages: ["https://valleyjunction.com"] },
  { id: "downtown-camden", kind: "tec", name: "Downtown Camden", city: "Camden", state: "NJ", address: "", pages: ["https://mydowntowncamden.com"] },
  { id: "7-locks-brewing", kind: "tec", name: "7 Locks Brewing", city: "Rockville", state: "MD", address: "", pages: ["https://www.7locksbrewing.com"] },
  { id: "downtown-janesville-inc", kind: "tec", name: "Downtown Janesville Inc", city: "Janesville", state: "WI", address: "", pages: ["https://downtownjanesville.com"] },
  { id: "carpe-artista", kind: "tec", name: "Carpe Artista", city: "Smyrna", state: "TN", address: "", pages: ["https://www.carpeartista.com"] },
  { id: "coeur-d-alene-downtown-association", kind: "tec", name: "Coeur d'Alene Downtown Association", city: "Coeur d'Alene", state: "ID", address: "", pages: ["https://cdadowntown.com"] },
  { id: "downtown-joplin-alliance", kind: "tec", name: "Downtown Joplin Alliance", city: "Joplin", state: "MO", address: "", pages: ["https://www.downtownjoplin.com"] },
  { id: "downtown-hattiesburg-association", kind: "tec", name: "Downtown Hattiesburg Association", city: "Hattiesburg", state: "MS", address: "", pages: ["https://downtownhattiesburg.com"] },
  { id: "downtown-fond-du-lac-partnership", kind: "tec", name: "Downtown Fond du Lac Partnership", city: "Fond du Lac", state: "WI", address: "", pages: ["https://downtownfdl.com"] },
  { id: "historic-city-farmers-market", kind: "tec", name: "Historic City Farmers Market", city: "Hagerstown", state: "MD", address: "", pages: ["https://www.mainstreethagerstown.org"] },
  { id: "anne-springs-close-greenway", kind: "tec", name: "Anne Springs Close Greenway", city: "Fort Mill", state: "SC", address: "", pages: ["https://www.ascgreenway.org"] },
  { id: "garden-city-downtown-vision", kind: "tec", name: "Garden City Downtown Vision", city: "Garden City", state: "KS", address: "", pages: ["https://www.gcdowntown.com"] },
  { id: "brunswick-topsham-land-trust", kind: "tec", name: "Brunswick-Topsham Land Trust", city: "Brunswick", state: "ME", address: "", pages: ["https://btlt.org"] },
  { id: "discover-downtown-westbrook", kind: "tec", name: "Discover Downtown Westbrook", city: "Westbrook", state: "ME", address: "", pages: ["https://www.downtownwestbrook.com"] },
  { id: "shop-local-raleigh", kind: "geodir", name: "Shop Local Raleigh", city: "Raleigh", state: "NC", address: "", pages: ["https://shoplocalraleigh.org/events/", "https://shoplocalraleigh.org/events/category/pop-up-market-1/"] },
];

const FOLLOW = /(vendor|maker|food|eat|shop|exhibitor|artist|directory|market-guide|holiday|events?|calendar|whats-on|happenings)/i;
const CATEGORY_LIST = /^(?:[a-z&' -]{2,18}\s*[|,/·•]\s*){2,}/i;
const DATE_LINE = /\b(open|hours|dates?|market|weekend|every|season|sat|sun|fri)\w*/i;
const DAY = 86400000;

// Page lines -> vendor names: short, name-like lines with a matcha word (the bare word, a category list, or a sentence is not a vendor).
export function rosterVendors(lines) {
  const out = [];
  for (const l of lines) {
    const t = l.replace(/\s+/g, " ").trim();
    if (!hasMatcha(t) || t.length < 6 || t.length > 70) continue;
    const words = t.split(" ");
    if (words.length < 2 || words.length > 7 || /[.!?]$/.test(t) || CATEGORY_LIST.test(t) || /\b(is|are|was|were|will|our|your|we|you|the best)\b/i.test(t)) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

// Page lines -> [{y, mo, d, time}] for the market's listed dates that fall from today on, within 180 days.
export function marketDates(lines, now = new Date()) {
  const out = [], seen = new Set();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (const l of lines) {
    if (l.length > 160 || !DATE_LINE.test(l)) continue;
    const ref = { y: now.getUTCFullYear(), mo: now.getUTCMonth() + 1, d: now.getUTCDate() };
    for (const g of findDates(l, ref)) {
      if (["rel", "weekday", "weekend"].includes(g.kind)) continue;
      const time = findTime(l);
      for (const d of g.dates) {
        const ms = Date.UTC(d.y, d.mo - 1, d.d);
        const k = `${d.y}-${d.mo}-${d.d}`;
        if (ms < today || ms > today + 180 * DAY || seen.has(k)) continue;
        seen.add(k);
        out.push({ ...d, time: time || null });
      }
    }
  }
  return out;
}

const brandDay = (brand, day) => `${String(brand).toLowerCase().replace(/[^a-z0-9]+/g, "")}|${day}`;

// MarketSpread (2026-12-24): a market day lists its vendors as links to their profiles (/vendor/<id>/<slug>/) and, further down, product tiles
// (/vendor/<id>/<slug>/products/<id>/...). Read as lines, five tiles of Uma Matcha ("Ube Cloud Matcha") became five vendors. A vendor there
// is a linked profile, never a product card. -> the matcha-named profiles, one name per vendor id.
export function marketspreadVendors(html) {
  const out = new Map();
  for (const m of String(html).matchAll(/<a\b[^>]*href="(?:https:\/\/marketspread\.com)?\/vendor\/(\d+)\/[^"\/]*\/?"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const n = /<strong[^>]*>([\s\S]*?)<\/strong>|class="mp-vendor__name"[^>]*>([\s\S]*?)<\/span>/i.exec(m[2]);
    const name = n && decode(String(n[1] || n[2]).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (name && hasMatcha(name) && !out.has(m[1])) out.set(m[1], name);
  }
  return [...out.values()];
}
const isMarketspread = (url) => /^https:\/\/(?:www\.)?marketspread\.com\//i.test(String(url));

// One market page -> {vendors, dates, lds}. Pure.
export function readMarketPage(html, url, market, now = new Date()) {
  const lines = htmlToLines(html);
  const cal = calendarCards(lines, now);
  // A calendar page (a list of event cards) pairs a matcha title only with the dates inside its own card: its roster and page-wide dates are not
  // used (every other event's date on the page would otherwise be given to the matcha vendor).
  return { vendors: isMarketspread(url) ? marketspreadVendors(html) : cal.isCalendar ? [] : rosterVendors(lines), dates: cal.isCalendar ? [] : marketDates(lines, now), cards: cal.cards, events: ldEvents(html).map((ld) => ldToRaw(ld, url, { cityHint: { city: market.city, state: market.state } })).filter(Boolean) };
}

// ---- host-venue calendars: a district, landlord or market page that lists event cards ("EVENT / title / blurb / Friday, November 27th / Learn More") -----
const CARD_END = /^(learn more|read more|more info|more details|details|view event|get tickets|rsvp|register)$/i;
const CARD_START = /^(event|events?|upcoming)$/i;
// Page lines -> { isCalendar, cards: [{ title, dates: [{y, mo, d, time}] }] }: one card per matcha title line, with the explicit dates printed in that
// card (its blurb and its date line), from today to 180 days ahead. A card without an explicit month and day gives no event.
export function calendarCards(lines, now = new Date()) {
  const ends = lines.filter((l) => CARD_END.test(l)).length;
  const isCalendar = ends >= 2;
  if (!isCalendar) return { isCalendar, cards: [] };
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ref = { y: now.getUTCFullYear(), mo: now.getUTCMonth() + 1, d: now.getUTCDate() };
  const cards = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i];
    if (!hasMatcha(t) || t.length > 80 || t.length < 6 || /[.!?]$/.test(t)) continue;
    // the card runs from its title to the next end marker (at most 8 lines), and never past the next card's start
    let end = i + 1;
    while (end < lines.length && end < i + 8 && !CARD_END.test(lines[end]) && !CARD_START.test(lines[end])) end++;
    const dates = [], seen = new Set();
    for (let j = i; j <= end && j < lines.length; j++) {
      const l = lines[j];
      if (l.length > 400) continue;
      for (const g of findDates(l, ref)) {
        if (["rel", "weekday", "weekend"].includes(g.kind)) continue;
        const time = findTime(l);
        for (const d of g.dates) {
          const ms = Date.UTC(d.y, d.mo - 1, d.d), k = `${d.y}-${d.mo}-${d.d}`;
          if (ms < today || ms > today + 180 * DAY || seen.has(k)) continue;
          seen.add(k);
          dates.push({ ...d, time: time || null });
        }
      }
    }
    if (dates.length && !cards.some((c) => c.title.toLowerCase() === t.toLowerCase())) cards.push({ title: t.replace(/\s+/g, " "), dates });
  }
  return { isCalendar, cards };
}

// Does our own data already hold a pop-up by this brand (its first word, accents folded) in this city on this day?
// The first word that names the brand: generic leading words (matcha, the, tea, cafe ...) are passed over, so "Matcha Moo" and "Matcha Mama"
// are different brands (metro finders, 2026-12-01).
const GENERIC0 = new Set(["matcha", "the", "tea", "cafe", "coffee", "la", "el", "le", "house", "bar", "club", "co", "mr", "ms"]);
const word0 = (s) => { const w = String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean); return w.find((x) => !GENERIC0.has(x)) || w[0] || ""; };
export function knownOnDay(existing, title, city, day) {
  const w = word0(title);
  return !!w && existing.some((e) => String(e.start).slice(0, 10) === day && String(e.city || "").toLowerCase() === String(city || "").toLowerCase() && word0(e.brand) === w);
}

// Vendors and dates -> RawItems, one per vendor per date. Time from the date line when it names one, else all-day.
export function vendorEvents(vendors, dates, market, url) {
  const cc = normCountry(market.country) || "US";
  const tz = (cc !== "US" && (market.tz || sourceTz({ tz: market.tz }, cc))) || tzFor({ city: market.city, state: market.state }) || "America/New_York";
  const out = [];
  for (const v of vendors) {
    for (const d of dates) {
      const t = d.time;
      const hints = {
        title: `${v} at ${market.name}`, all_day: !t, venue: market.name, address: market.address || null, city: market.city, state: cc === "US" ? market.state : null, ...(cc !== "US" ? { country: cc } : {}),
        start: zonedIso(tz, d.y, d.mo, d.d, t ? t.start.h : 0, t ? t.start.mi : 0), end: t?.end ? zonedIso(tz, d.y, d.mo, d.d, t.end.h, t.end.mi) : null,
      };
      out.push({ source_url: url, text: `${v} at ${market.name}. Listed on the market's vendor page.`, description: `Listed on the ${market.name} vendor page.`, image_url: null, tags: null, hints, organizer: { name: v, url: null } });
    }
  }
  return out;
}

// ---- GeoDirectory event lists (Shop Local Raleigh, capture lane 2026-12-01) ---------------------------------------------------------------
// Page shape (shoplocalraleigh.org/events/, read 2026-12-01; robots.txt allows /events/): one <li class="geodir-post ..."> per event, soonest
// first, 20 a page: <h2 class="geodir-entry-title"><a href="<event page>">title</a></h2>, <meta itemprop="startDate" content="2026-12-03T19:00:00-5:00">
// (a one-digit offset hour) and endDate, a blurb in .geodir-field-post_content. The event page's address is /events/<location>/<category>/<slug>/
// (location raleigh-nc, raleigh-1, cary; category pop-up-market-1, art, networking ...).
const fixOffset = (v) => String(v || "").replace(/([+-])(\d):(\d\d)$/, (_, sg, h, mi) => `${sg}0${h}:${mi}`);
const stripTags = (h) => decode(String(h || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
export function geodirCards(html) {
  const out = [];
  for (const part of String(html).split(/<li class="geodir-post\b/).slice(1)) {
    const a = /<h2 class="geodir-entry-title[^"]*">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(part);
    const st = /itemprop="startDate" content="([^"]+)"/.exec(part);
    if (!a || !st) continue;
    const en = /itemprop="endDate" content="([^"]+)"/.exec(part);
    const b = /geodir-field-post_content"[^>]*>([\s\S]*?)(?:<a [^>]*gd-read-more|<\/div>)/.exec(part);
    const url = decode(a[1]);
    let seg = [];
    try { seg = new URL(url).pathname.split("/").filter(Boolean); } catch { /* not a url */ }
    out.push({ title: stripTags(a[2]), url, start: fixOffset(st[1]), end: en ? fixOffset(en[1]) : null, blurb: stripTags(b?.[1]), location: seg[1] || null, category: seg[2] || null });
  }
  return out;
}
// "raleigh-nc", "raleigh-1", "chapel-hill" -> "Raleigh", "Chapel Hill"; null for none.
export const slugCity = (slug) => {
  const w = String(slug || "").toLowerCase().replace(/-(?:nc|\d+)$/, "").split("-").filter(Boolean);
  return w.length ? w.map((x) => x[0].toUpperCase() + x.slice(1)).join(" ") : null;
};
// The site writes "Raleigh, NC" as the JSON-LD addressLocality: the city alone.
const cityOnly = (c) => String(c || "").replace(/,\s*[A-Z]{2}$/, "").trim() || null;
// A card -> RawItem (the card alone: title, times, blurb, the city of its address). ld: the event page's JSON-LD RawItem, when read, wins.
export function geodirRaw(card, market, ld = null) {
  const city = slugCity(card.location) || market.city;
  if (ld) return { ...ld, validation: FINDER, hints: { ...ld.hints, title: ld.hints?.title || card.title, city: cityOnly(ld.hints?.city) || city, state: ld.hints?.state || market.state } };
  return { validation: FINDER, source_url: card.url, text: `${card.title}. ${card.blurb}`.trim(), description: card.blurb || null, image_url: null, tags: null,
    hints: { title: card.title, start: card.start, end: card.end, venue: null, address: null, city, state: market.state } };
}
// The card's own day, for vendorEvents: {y, mo, d, time} from its start and end.
export function cardDay(card) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(card.start || ""), e = /T(\d{2}):(\d{2})/.exec(card.end || "");
  if (!m) return null;
  const allDay = m[4] === "00" && m[5] === "00" && !e;
  return { y: +m[1], mo: +m[2], d: +m[3], time: allDay ? null : { start: { h: +m[4], mi: +m[5] }, end: e ? { h: +e[1], mi: +e[2] } : null } };
}
// The vendor page of a market event: the first same-host page its JSON-LD names in sameAs.
export function vendorPageOf(html, url) {
  let host = null;
  try { host = new URL(url).host; } catch { return null; }
  for (const ld of ldEvents(html)) for (const u of [].concat(ld.sameAs || [])) { try { const x = new URL(u); if (x.host === host && x.href !== url) return x.href; } catch { /* skip */ } }
  return null;
}
export const GEODIR_MARKET_PAGES = 3; // pop-up market events whose vendor page is read in one run
// A market card: its category or title says pop-up or market, or its blurb names vendors (whole words: "marketing" is not a market).
const MARKET_WORDS = new RegExp("\\b(?:pop-?ups?|markets?|vendors)\\b", "i");
async function geodir(b, m, now, raws, have, existing, stats) {
  const cards = [], seen = new Set();
  for (const url of m.pages) {
    const r = await b.get(url);
    if (!r.ok) continue;
    for (const c of geodirCards(r.text)) if (!seen.has(c.url)) { seen.add(c.url); cards.push(c); }
  }
  let markets = 0;
  for (const c of cards) {
    if (Date.parse(c.end || c.start) < now.getTime() - DAY || b.st.stopped || b.left() <= 0) continue;
    stats.cards++;
    const day = String(c.start).slice(0, 10), city = slugCity(c.location) || m.city;
    if (hasMatcha(c.title, c.blurb)) {
      if (knownOnDay(existing, c.title, city, day)) { stats.cardsKnown++; continue; }
      const ev = await b.get(c.url);
      const ld = ev.ok ? ldEvents(ev.text).map((x) => ldToRaw(x, c.url, { cityHint: { city, state: m.state } })).find(Boolean) : null;
      const k = brandDay(c.title, day);
      if (!have.has(k)) { have.add(k); raws.push(geodirRaw(c, m, ld)); }
      continue;
    }
    // A pop-up market: matcha vendors on its own vendor page get this market's day, and only this one.
    if (markets >= GEODIR_MARKET_PAGES || !MARKET_WORDS.test(`${c.category} ${c.title} ${c.blurb}`)) continue;
    const ev = await b.get(c.url);
    if (!ev.ok) continue;
    markets++;
    const vurl = vendorPageOf(ev.text, c.url), d = cardDay(c);
    if (!vurl || !d) continue;
    const vp = await b.get(vurl);
    if (!vp.ok) continue;
    const vendors = rosterVendors(htmlToLines(vp.text));
    stats.vendors += vendors.length;
    const ld = ldEvents(ev.text).map((x) => ldToRaw(x, c.url, { cityHint: { city, state: m.state } })).find(Boolean);
    const mk = { name: c.title, city: cityOnly(ld?.hints?.city) || city, state: m.state, address: ld?.hints?.address || "" };
    for (const raw of vendorEvents(vendors, [d], mk, vurl)) {
      raw.validation = FINDER;
      const k = brandDay(raw.organizer.name, raw.hints.start.slice(0, 10));
      if (!have.has(k)) { have.add(k); raws.push(raw); }
    }
  }
}

// ---- Community calendars of the big metros (metro-finders lane, 2026-12-01) ------------------------------------------------------------
// A downtown association, district, food hall or shop-local calendar is read for its matcha events only, each with the date, time and place
// the calendar prints. Three shapes, each asked for matcha on the calendar's own side when it can search:
//   kind "tec"       WordPress The Events Calendar: GET <origin>/wp-json/tribe/events/v1/events?search=matcha&start_date=<today>&per_page=50
//                    -> {events: [{title, description, url, start_date "2026-12-05 10:00:00", end_date, all_day, timezone, venue{venue, address,
//                    city, state|stateprovince, zip}, organizer[{organizer}]}]}. The search covers title and body; the matcha word list decides.
//   kind "ics"       an iCalendar feed (The Events Calendar's /events/?ical=1, Trumba's <calendar>.ics, a Google Calendar's public basic.ics):
//                    VEVENTs whose SUMMARY or DESCRIPTION carries a matcha word, from yesterday to 180 days ahead.
// The brand is the event's organizer when it is not the calendar's own organization, else the event title (the calendar-card rule above).
const ymdOf = (now) => new Date(now).toISOString().slice(0, 10);
export const localistSearchUrl = (origin) => `${String(origin).replace(/\/+$/, "")}/api/2/events?keyword=matcha&days=180&pp=50`;
export const localistListUrl = (origin, page = 1) => `${String(origin).replace(/\/+$/, "")}/api/2/events?days=${LOCALIST_DAYS}&pp=100&page=${page}`;
export const LOCALIST_DAYS = 21, LOCALIST_PAGES = 3;
export const tecSearchUrl = (origin, now = new Date()) => `${String(origin).replace(/\/+$/, "")}/wp-json/tribe/events/v1/events?search=matcha&start_date=${ymdOf(now)}&per_page=50`;
const sameOrg = (a, b) => slugify(a) === slugify(b) || slugify(a).includes(slugify(b)) || slugify(b).includes(slugify(a));
const brandFor = (org, title, market) => (org && !sameOrg(org, market.name) ? org : title);
const inWindow = (startIso, endIso, now) => {
  const s = Date.parse(startIso), e = Date.parse(endIso || startIso);
  return Number.isFinite(s) && e >= now.getTime() - DAY && s <= now.getTime() + 180 * DAY;
};
const STATE_RE = /^[A-Z]{2}$/;
function calRaw({ title, text, url, start, end, allDay, venue, address, city, state, org }, market) {
  return {
    validation: FINDER, source_url: url || market.pages[0], text: `${title}. ${text || ""}`.trim().slice(0, 2000), description: (text || "").slice(0, 600) || null, image_url: null, tags: null,
    hints: { title, start, end: allDay ? null : end || null, all_day: !!allDay, venue: venue || null, address: address || null, city: city || market.city, state: STATE_RE.test(state || "") ? state : market.state },
    organizer: { name: brandFor(org, title, market), url: null },
  };
}

// A Localist answer (kind "localist"). Localist's full-text search (/api/2/events/search) is disallowed by its robots.txt ("Disallow: /*/search"), and
// the events list's keyword= matches tags only, so two reads are made: the tag query for the next 180 days, and the plain list of the next
// LOCALIST_DAYS days (up to LOCALIST_PAGES pages of 100: a big university prints 110 to 460 events in 21 days), filtered here for matcha.
// GET <origin>/api/2/events?keyword=matcha&days=180&pp=50 -> {events: [{event: {title, description_text,
// location_name, localist_url, geo {city, state, street, zip}, event_instances: [{event_instance: {start, end, all_day}}]}}]}; Visit Plano and the
// UT Dallas Comet Calendar, read 2026-12-01) -> RawItems, one per instance in the window.
export function localistRaws(json, market, now = new Date()) {
  const out = [];
  for (const w of json?.events || []) {
    const ev = w.event || w, g = ev.geo || {};
    const state = String(g.state || "").toUpperCase(), city = g.city || null;
    const street = String(g.street || "").trim();
    for (const iw of ev.event_instances || []) {
      const i = iw.event_instance || iw;
      if (!i.start || !inWindow(i.start, i.end, now)) continue;
      const allDay = !!i.all_day, d = /^(\d{4})-(\d{2})-(\d{2})/.exec(i.start);
      const start = allDay && d ? zonedIso(tzFor({ city: city || market.city, state: STATE_RE.test(state) ? state : market.state }) || "America/New_York", +d[1], +d[2], +d[3], 0, 0) : i.start;
      out.push(calRaw({ title: decode(String(ev.title || "")).trim(), text: String(ev.description_text || "").trim(), url: ev.localist_url || ev.url, start, end: i.end, allDay, venue: ev.location_name || null,
        address: /^\d/.test(street) ? [street, city, [STATE_RE.test(state) ? state : market.state, g.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null, city, state }, market));
    }
  }
  return out;
}

// One The Events Calendar REST event -> RawItem or null (no start, outside the window).
export function tecToRaw(ev, market, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(ev?.start_date || "");
  if (!m) return null;
  const e = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(ev.end_date || "");
  // One day of a repeating event (its address ends in its own day) can carry the end of the whole run: Choose Chicago's Jan 10 market
  // "ends" Apr 25, 6 PM (2026-12-31). Its hours are that day's, so the end is that hour on the day itself.
  if (e && new RegExp(`/${m[1]}-${m[2]}-${m[3]}/?$`).test(String(ev.url || "")) && `${e[4]}${e[5]}` > `${m[4]}${m[5]}`) { e[1] = m[1]; e[2] = m[2]; e[3] = m[3]; }
  const v = ev.venue && !Array.isArray(ev.venue) ? ev.venue : {};
  const state = String(v.state || v.stateprovince || v.province || "").trim().toUpperCase();
  const city = decode(String(v.city || "")).trim() || null;
  // A calendar left on its default clock says "UTC" or "Etc/UTC" and prints local times (Ponce City Market, 2026-12-12): the place's zone then.
  const tz = ev.timezone && /\//.test(ev.timezone) && !/^etc\//i.test(ev.timezone) ? ev.timezone : tzFor({ city: city || market.city, state: STATE_RE.test(state) ? state : market.state }) || "America/New_York";
  const allDay = !!ev.all_day;
  const start = zonedIso(tz, +m[1], +m[2], +m[3], allDay ? 0 : +m[4], allDay ? 0 : +m[5]);
  const end = e && !allDay ? zonedIso(tz, +e[1], +e[2], +e[3], +e[4], +e[5]) : null;
  if (!inWindow(start, end, now)) return null;
  const street = decode(String(v.address || "")).trim();
  const address = /^\d/.test(street) ? [street, city, [STATE_RE.test(state) ? state : market.state, v.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null;
  const org = [].concat(ev.organizer || []).map((o) => decode(String(o?.organizer || "")).trim()).find(Boolean) || null;
  return calRaw({ title: stripTags(ev.title), text: stripTags(ev.description), url: ev.url, start, end, allDay, venue: decode(String(v.venue || "")).trim() || null, address, city, state, org }, market);
}

// An ICS feed -> RawItems for its matcha events in the window.
export function icsCalendarRaws(text, market, now = new Date()) {
  const tz = tzFor({ city: market.city, state: market.state }) || "America/New_York";
  const out = [];
  for (const e of parseIcs(text)) {
    const title = decode(e.SUMMARY?.val || "").trim(), body = stripTags(e.DESCRIPTION?.val || "");
    if (!title || !hasMatcha(title, body)) continue;
    const s = icsTime(e.DTSTART, tz);
    if (!s) continue;
    const en = icsTime(e.DTEND, tz);
    if (!inWindow(s.iso, en?.iso, now)) continue;
    const loc = decode(e.LOCATION?.val || "").trim();
    const org = (/CN="?([^";:]+)/.exec(Object.entries(e.ORGANIZER?.params || {}).map(([k, v]) => `${k}=${v}`).join(";")) || [])[1] || null;
    out.push(calRaw({ title, text: body, url: httpUrlOf(e.URL?.val), start: s.iso, end: en && !s.allDay ? en.iso : null, allDay: s.allDay, venue: loc && !/^\d/.test(loc) ? loc.split(",")[0].trim() : null, address: /^\d|,\s*\d{5}/.test(loc) ? loc : null, org }, market));
  }
  return out;
}
const httpUrlOf = (v) => (/^https?:\/\/\S+$/.test(String(v || "").trim()) ? String(v).trim() : null);

// ---- CityKit downtown sites (ctycms.com / ctykit.com: RiNo Denver, Downtown Raleigh, dtphx.org, Downtown Tempe, Mesa, Chandler, Arlington,
// Indy, Memphis, Tulsa, Fresno) ----------------------------------------------------------------------------------------------------------
// The calendar page is drawn by script, but every event has a server-rendered page at /do/<slug>, and /sitemap.xml lists all of them (2,050 on
// rinoartdistrict.org, 3,678 on downtownraleigh.org, read 2026-12-01). The slug is the title, so a matcha event is found with one fetch: the
// /do/ pages whose slug names matcha or hojicha (the last CITYKIT_PAGES in sitemap order), each read for <h1> title, the
// <span class="dldate">Sunday, Dec 14, 2025</span> <span class="dltime">11am - 2pm</span> rows (one per day; a past event says "Past"), the
// place (a /go/<venue> link and its street, or the Google Maps daddr= full address), og:description and an @handle the body prints.
export const CITYKIT_PAGES = 8;
const CITYKIT_SLUG = /\/do\/[a-z0-9-]*(?:matcha|hojicha)[a-z0-9-]*$/i;
export function citykitSlugs(xml, origin) {
  const locs = [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((x) => decode(x[1]));
  let host = null;
  try { host = new URL(origin).host; } catch { /* none */ }
  return locs.filter((u) => CITYKIT_SLUG.test(u) && (!host || u.includes(`//${host}/`))).slice(-CITYKIT_PAGES);
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseCitykitEvent(html, url) {
  const t = String(html);
  const title = stripTags(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t)?.[1] || "");
  const days = [];
  for (const m of t.matchAll(/<span class="dldate">([^<]+)<\/span>(?:(?:\s|&nbsp;)*<span class="dltime">([^<]+)<\/span>)?/g)) {
    const d = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})/.exec(decode(m[1]));
    if (!d || !MONTHS[d[1].toLowerCase()]) continue;
    days.push({ y: +d[3], mo: MONTHS[d[1].toLowerCase()], d: +d[2], time: m[2] ? findTime(decode(m[2])) : null });
  }
  const daddr = /daddr=([^"&]+)/.exec(t)?.[1];
  const address = daddr ? decode(decodeURIComponent(daddr.replace(/\+/g, " "))).trim() : null;
  const venue = stripTags(/href="\/go\/[^"]+"[^>]*>([\s\S]*?)<\/a>/.exec(t)?.[1] || "") || null;
  const street = /LOCATION:\s*<\/b>\s*(?:<a[^>]*>[\s\S]*?<\/a>)?\s*-\s*([^<]+)</.exec(t)?.[1]?.trim() || null;
  const og = decode(/property="og:description" content="([^"]*)"/.exec(t)?.[1] || "").trim();
  const h1 = t.search(/<h1[^>]*>/), end = t.search(/class="(?:col-sm-4 )?ftn"|Nearby /);
  const body = h1 >= 0 ? stripTags(t.slice(h1, end > h1 ? end : h1 + 6000).replace(/<span class="sr-only">[\s\S]*?<\/span>/g, " ")) : "";
  const handle = /(?:^|[\s(])@([A-Za-z0-9._]{3,30})(?=[\s),.!:]|$)/.exec(body)?.[1]?.replace(/\.$/, "") || null;
  return { title, days, past: /Past Event|PAST DATE/i.test(t), venue, street, address, description: og, body, handle, url };
}
// One CityKit event page -> RawItems, one per day in the window.
export function citykitRaws(p, market, now = new Date()) {
  const tz = tzFor({ city: market.city, state: market.state }) || "America/New_York";
  const out = [];
  const addr = p.address || (p.street && /^\d/.test(p.street) ? `${p.street}, ${market.city}, ${market.state}` : null);
  const ac = /,\s*([^,]+),\s*([A-Z]{2})\s+\d{5}/.exec(addr || "");
  for (const d of p.days) {
    const t = d.time;
    const start = zonedIso(tz, d.y, d.mo, d.d, t ? t.start.h : 0, t ? t.start.mi : 0), end = t?.end ? zonedIso(tz, d.y, d.mo, d.d, t.end.h, t.end.mi) : null;
    if (!inWindow(start, end, now)) continue;
    const raw = calRaw({ title: p.title, text: p.body || p.description, url: p.url, start, end, allDay: !t, venue: p.venue, address: addr, city: ac ? ac[1].trim() : market.city, state: ac ? ac[2] : market.state }, market);
    if (p.handle && looksLikeHandle(p.handle)) raw.handle = p.handle;
    out.push(raw);
  }
  return out;
}
async function citykit(b, m, now, raws, have, existing, stats) {
  const origin = new URL(m.pages[0]).origin;
  const sm = await b.get(`${origin}/sitemap.xml`);
  if (!sm.ok) return;
  for (const url of citykitSlugs(sm.text, origin)) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(url);
    if (!r.ok) continue;
    const p = parseCitykitEvent(r.text, url);
    if (!hasMatcha(p.title, p.body)) continue;
    stats.cards++;
    for (const raw of citykitRaws(p, m, now)) {
      const day = raw.hints.start.slice(0, 10);
      if (knownOnDay(existing, raw.organizer.name, raw.hints.city, day) || (raw.handle && knownOnDay(existing, raw.handle, raw.hints.city, day))) { stats.cardsKnown++; continue; }
      const k = brandDay(raw.organizer.name, day);
      if (!have.has(k)) { have.add(k); raws.push(raw); }
    }
  }
}

// A calendar event is a matcha event when its title names matcha. Otherwise only a named matcha vendor in its text counts ("Participating vendors
// include Bennett Farms, Tamales Express, Matcha Moo, Petals Farms": Choose Chicago, 2026-12-01), as that vendor at that event on that day; a
// passing mention ("a complimentary chai or matcha beverage") gives nothing.
export function matchaVendors(text) {
  const segs = String(text || "").split(/[,;\n•·|]|\s(?:and|&)\s/).map((x) => x.replace(/^\s*(?:participating |featured )?(?:vendors?|makers?)(?: will)? (?:include|including|like|such as)?:?\s*|^\s*(?:including|such as|plus)\s+/i, "").replace(/\(.*?\)/g, "").trim());
  return rosterVendors(segs.filter((x) => /^[A-Z0-9]/.test(x) && x.split(/\s+/).length <= 5));
}
const MARKET_EVENT = /\b(?:markets?|bazaar|fair|flea|vendors?|makers)\b/i;
// An @handle the event text prints ("a pop-up with @chachacup serving up matcha drinks", Visit Plano) is kept as the event's handle.
const textHandle = (t) => { const h = /(?:^|[\s(])@([A-Za-z0-9._]{3,30})(?=[\s),.!:;]|$)/.exec(String(t || ""))?.[1]?.replace(/\.+$/, ""); return h && looksLikeHandle(h) ? h : null; };
const withHandle = (raw) => (raw.handle || !textHandle(raw.text) ? raw : { ...raw, handle: textHandle(raw.text) });
export function matchaOnly(raw) {
  if (hasMatcha(raw.hints.title)) return [withHandle(raw)];
  // a sentence that says both pop-up and matcha ("Join us for a pop-up with @chachacup serving up matcha drinks")
  if (String(raw.text || "").split(/(?<=[.!?])\s+/).some((x) => hasMatcha(x) && /\bpop[- ]?ups?\b/i.test(x))) return [withHandle(raw)];
  // a vendor list belongs to a market: its title says market, fair, bazaar or flea, or its text says vendors (a cooking class's "Matcha Brownies" is a dish)
  if (!MARKET_EVENT.test(raw.hints.title) && !/\bvendors?\b/i.test(raw.text)) return [];
  return matchaVendors(raw.text).map((v) => ({ ...raw, text: `${v} at ${raw.hints.title}. ${raw.text}`, hints: { ...raw.hints, title: `${v} at ${raw.hints.title}` }, organizer: { name: v, url: null } }));
}

// ---- Dated vendor lists: a market page that prints each market day's own vendors under a dated heading ---------------------------------
// "SATURDAY'S VENDORS 12/5" / "Hours: 9am – 1pm" / ... / "Caphin Minneapolis" / "(pandan, ube, matcha & more)" (millcityfarmersmarket.org,
// read 2026-12-01); "Weekend 1 — June 6 & 7, 2026" / vendor names (whitelotusmarket.org/events). A matcha vendor in a block gets that block's
// days and hours and nothing else; a season roster ("Meet Our Winter Market Vendors" over a list of dates) is not a dated block.
const ROSTER_HEAD = /\b(?:vendors?|weekend|line ?-?up)\b/i;
export function dayRosters(lines, now = new Date()) {
  const ref = { y: now.getUTCFullYear(), mo: now.getUTCMonth() + 1, d: now.getUTCDate() };
  const today = Date.UTC(ref.y, ref.mo - 1, ref.d);
  const heads = [];
  lines.forEach((l, i) => {
    if (l.length > 80 || !ROSTER_HEAD.test(l)) return;
    const ds = findDates(l, ref).filter((g) => !["rel", "weekday", "weekend"].includes(g.kind)).flatMap((g) => g.dates);
    if (ds.length) heads.push({ i, ds });
  });
  const out = [];
  heads.forEach((h, k) => {
    const end = Math.min(k + 1 < heads.length ? heads[k + 1].i : lines.length, h.i + 200);
    let time = findTime(lines[h.i]);
    for (let j = h.i + 1; !time && j < Math.min(end, h.i + 5); j++) if (/^hours?\b/i.test(lines[j])) time = findTime(lines[j]);
    const vendors = [];
    for (let j = h.i + 1; j < end; j++) {
      const l = lines[j].replace(/\s+/g, " ").trim(), next = (lines[j + 1] || "").trim();
      if (!l || l.startsWith("(") || l.length > 60) continue;
      if (/^\(.*\)$/.test(next) && hasMatcha(next)) vendors.push({ name: l, note: next.slice(1, -1) });
      else if (hasMatcha(l) && l.split(" ").length <= 7 && !/[.!?]$/.test(l) && !/\b(is|are|our|your|we|you)\b/i.test(l)) vendors.push({ name: l, note: null });
    }
    const days = h.ds.filter((d) => { const ms = Date.UTC(d.y, d.mo - 1, d.d); return ms >= today && ms <= today + 180 * DAY; });
    if (vendors.length && days.length) out.push({ heading: lines[h.i], days: days.map((d) => ({ ...d, time: time || null })), vendors });
  });
  return out;
}
async function dayroster(b, m, now, raws, have, existing, stats) {
  for (const url of m.pages) {
    const r = await b.get(url);
    if (!r.ok) continue;
    for (const blk of dayRosters(htmlToLines(r.text), now)) {
      stats.vendors += blk.vendors.length;
      for (const v of blk.vendors) for (const raw of vendorEvents([v.name], blk.days, m, url)) {
        const day = raw.hints.start.slice(0, 10);
        if (knownOnDay(existing, v.name, m.city, day)) { stats.cardsKnown++; continue; }
        raw.validation = FINDER;
        raw.text = `${v.name}${v.note ? ` (${v.note})` : ""} at ${m.name}, ${blk.heading}. Listed on the market's vendor list for that day.`;
        const k = brandDay(v.name, day);
        if (!have.has(k)) { have.add(k); raws.push(raw); }
      }
    }
  }
}

async function localist(b, m, now) {
  const got = [], seen = new Set();
  const add = (text) => { let j; try { j = JSON.parse(text); } catch { return null; } for (const raw of localistRaws(j, m, now)) { const k = `${raw.hints.title}|${raw.hints.start}`; if (!seen.has(k)) { seen.add(k); got.push(raw); } } return j; };
  const t = await b.get(localistSearchUrl(m.pages[0]));
  if (t.ok) add(t.text);
  for (let p = 1; p <= LOCALIST_PAGES; p++) {
    const r = await b.get(localistListUrl(m.pages[0], p));
    if (!r.ok) break;
    const j = add(r.text);
    if (!j || !j.page || p >= j.page.total) break;
  }
  return got;
}

// ---- Market organizers with one page per market (kind "eventpages"; Vibe Artisan Markets, read 2026-12-01) --------------------------------
// The start page links each market's own page (/event/<slug>/). A market page prints its days at the top ("Saturday, December 5 — 11am–5pm",
// one line per day), its place ("Distribution Hall @" / "1500 E 4th St, Austin, TX 78702"), then vendor cards: a name line, a description, and
// link labels (Website, Instagram). A vendor is a matcha vendor when its name says matcha, or when the opening words of its own description say
// it serves matcha ("slo burn . is a specialty coffee and matcha concept"); a chocolatier whose fudge comes in a matcha flavor further down is
// not. A matcha vendor gets that market's printed days and hours only.
export const EVENT_PAGES = 12;
const CARD_LABEL = /^(?:website|instagram|facebook|tiktok|shop|etsy|linktree)$/i;
const SERVES = /\b(?:drinks?|lattes?|concept|bar|caf[eé]|beverages?|teas?|cart|stand|pop-?up|whisk\w*)\b/i;
// the hours of a day line, read after its date ("December 5 — 11am–5pm" would otherwise read as 5 to 11)
const hoursOf = (l) => findTime(String(l).replace(/^.*?\b\d{1,2}(?:st|nd|rd|th)?\b(?:,\s*\d{4})?/i, " "));
export function readEventPage(lines, now = new Date()) {
  const ref = { y: now.getUTCFullYear(), mo: now.getUTCMonth() + 1, d: now.getUTCDate() };
  const today = Date.UTC(ref.y, ref.mo - 1, ref.d);
  // the hero: from the first short dated line to 40 lines on (a header link labelled Instagram can come before it); the cards follow it
  const explicit = (l) => l.length <= 80 && findDates(l, ref).some((g) => !["rel", "weekday", "weekend"].includes(g.kind));
  const di = lines.findIndex(explicit);
  const hero = di >= 0 ? lines.slice(di, di + 40) : [];
  const firstCard = di >= 0 ? lines.findIndex((l, i) => i > di && CARD_LABEL.test(l)) : -1;
  const days = [], seen = new Set();
  for (const l of hero) {
    if (l.length > 80) continue;
    for (const g of findDates(l, ref)) {
      if (["rel", "weekday", "weekend"].includes(g.kind)) continue;
      for (const d of g.dates) {
        const ms = Date.UTC(d.y, d.mo - 1, d.d), k = `${d.y}-${d.mo}-${d.d}`;
        if (ms < today || ms > today + 180 * DAY || seen.has(k)) continue;
        seen.add(k); days.push({ ...d, time: hoursOf(l) || null });
      }
    }
  }
  const ai = hero.findIndex((l) => /^\d+ [^,]+, [^,]+, [A-Z]{2} \d{5}$/.test(l));
  const address = ai >= 0 ? hero[ai] : null, venue = ai > 0 ? hero[ai - 1].replace(/\s*@\s*$/, "").trim() || null : null;
  const vendors = [];
  if (firstCard > 0) for (let i = firstCard; i < lines.length - 1; i++) {
    const n = lines[i].trim(), d = lines[i + 1].trim();
    if (!n || CARD_LABEL.test(n) || n.length > 50 || n.split(/\s+/).length > 6 || /[.!?:]$/.test(n) || CARD_LABEL.test(d) || d.length < 30) continue;
    const head = d.slice(0, 160);
    if (hasMatcha(n) || (hasMatcha(head) && SERVES.test(head))) vendors.push({ name: n, note: d.slice(0, 200) });
  }
  return { days, venue, address, vendors };
}
async function eventpages(b, m, now, raws, have, existing, stats) {
  const start = await b.get(m.pages[0]);
  if (!start.ok) return;
  const host = new URL(m.pages[0]).host, re = new RegExp(m.link || "/event/[^/\"#?]+/?$");
  const links = [...new Set([...start.text.matchAll(/href="([^"#]+)"/g)].map((x) => { try { return new URL(decode(x[1]), m.pages[0]).href; } catch { return null; } }).filter((u) => u && new URL(u).host === host && re.test(new URL(u).pathname)))].slice(-EVENT_PAGES);
  for (const url of links) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(url);
    if (!r.ok) continue;
    const p = readEventPage(htmlToLines(r.text), now);
    if (!p.days.length || !p.vendors.length) continue;
    stats.vendors += p.vendors.length;
    const ac = /,\s*([^,]+),\s*([A-Z]{2})\s+\d{5}$/.exec(p.address || "");
    const mk = { ...m, name: stripTags(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(r.text)?.[1] || "") || m.name, address: p.address || "", city: ac ? ac[1].trim() : m.city, state: ac ? ac[2] : m.state };
    for (const v of p.vendors) for (const raw of vendorEvents([v.name], p.days, mk, url)) {
      const day = raw.hints.start.slice(0, 10);
      if (knownOnDay(existing, v.name, mk.city, day)) { stats.cardsKnown++; continue; }
      raw.validation = FINDER;
      if (p.venue) raw.hints.venue = p.venue;
      raw.text = `${v.name} at ${mk.name}. ${v.note} Listed on the market's vendor list for its own days.`;
      const k = brandDay(v.name, day);
      if (!have.has(k)) { have.add(k); raws.push(raw); }
    }
  }
}

async function calendar(b, m, now, raws, have, existing, stats) {
  if (m.kind === "eventpages") return eventpages(b, m, now, raws, have, existing, stats);
  if (m.kind === "citykit") return citykit(b, m, now, raws, have, existing, stats);
  if (m.kind === "dayroster") return dayroster(b, m, now, raws, have, existing, stats);
  if (m.kind === "localist") return keepMatcha(await localist(b, m, now), raws, have, existing, stats);
  const url = m.kind === "tec" ? tecSearchUrl(m.pages[0], now) : m.kind === "localist" ? localistSearchUrl(m.pages[0]) : m.pages[0];
  const r = await b.get(url);
  if (!r.ok) { if (r.blocked) stats.skippedHosts.push(`${m.id}: robots.txt disallows ${new URL(url).pathname}`); return; }
  let got = [];
  try {
    if (m.kind === "tec") got = (JSON.parse(r.text).events || []).map((e) => tecToRaw(e, m, now)).filter(Boolean);
    else if (m.kind === "localist") got = localistRaws(JSON.parse(r.text), m, now);
    else got = icsCalendarRaws(r.text, m, now);
  } catch { stats.skippedHosts.push(`${m.id}: not ${m.kind === "ics" ? "a calendar" : "JSON"}`); return; }
  keepMatcha(got, raws, have, existing, stats);
}
function keepMatcha(got, raws, have, existing, stats) {
  for (const raw0 of got) {
    for (const raw of matchaOnly(raw0)) {
    stats.cards++;
    const day = raw.hints.start.slice(0, 10);
    if (knownOnDay(existing, raw.organizer.name, raw.hints.city, day)) { stats.cardsKnown++; continue; }
    const k = brandDay(raw.organizer.name, day);
    if (!have.has(k)) { have.add(k); raws.push(raw); }
    }
  }
}

// ---- Renegade Craft Fair: one page per fair (/event/<slug>/) with dated rows, the venue, and a vendor grid ----------------------
// Page shape (read 2026-11-22): rows "11/20/2026 5:00 pm | 11/20/2026 8:00 pm | America/Los_Angeles" (one per fair day), a venue block
// "Hangar 30 @ Magnuson Park | 6310 NE 74th St. | Seattle, WA 98115", and <h4 class="artist-title"> per vendor. Every fair has its own
// city, so the city comes from the page and not from the market config.
export function parseRenegadeEvent(html) {
  const days = [...String(html).matchAll(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([ap]m)\s*(?:<[^>]*>|\s)*(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([ap]m)/gi)].map((m) => {
    const h = (x, mer) => (+x % 12) + (/p/i.test(mer) ? 12 : 0);
    return { y: +m[3], mo: +m[1], d: +m[2], start: { h: h(m[4], m[6]), mi: +m[5] }, end: { h: h(m[10], m[12]), mi: +m[11] } };
  });
  const uniq = days.filter((d, i) => days.findIndex((x) => x.y === d.y && x.mo === d.mo && x.d === d.d) === i);
  const lines = htmlToLines(html);
  const i = lines.findIndex((l) => /,\s*[A-Z]{2}\s+\d{5}/.test(l));
  let venue = null, street = null, city = null, state = null, zip = null;
  if (i >= 0) {
    const t = /^(.*?),\s*([A-Z]{2})\s+(\d{5})/.exec(lines[i]);
    if (t) { city = t[1].trim(); state = t[2]; zip = t[3]; }
    street = (lines[i - 1] || "").replace(/,$/, "").trim();
    venue = (lines[i - 2] || "").replace(/,$/, "").replace(/^Renegade Craft @\s*/i, "").trim() || null;
  }
  // The vendor list is headed with its year ("2026 Roster"). After a fair the page gets next year's dates while the old list stays, so a
  // list for another year names nobody for these days (2026-12-31: seven Seattle rows for May and November 2027 from the 2026 list).
  const roster = [];
  let year = null;
  for (const m of String(html).matchAll(/<h[1-6][^>]*>\s*(20\d{2})\s+Roster\s*<\/h[1-6]>|<h4 class="artist-title">([^<]+)<\/h4>/gi)) {
    if (m[1]) year = +m[1];
    else if (decode(m[2]).trim()) roster.push({ name: decode(m[2]).trim(), year });
  }
  const vendors = roster.map((v) => v.name);
  const title = decode(/<title>([^<]+)<\/title>/.exec(html)?.[1] || "").replace(/\s*[—–-]\s*/, " ").trim();
  return { title, days: uniq, venue, street, city, state, zip, vendors, roster };
}

async function renegade(b, m, hostName, now, raws, have, stats) {
  const home = await b.get(m.pages[0]);
  if (!home.ok) return;
  const cityPages = [...new Set([...home.text.matchAll(/href="(https:\/\/www\.renegadecraft\.com\/city\/[a-z-]+\/)"/g)].map((x) => x[1]))].slice(0, 8);
  const events = new Set([...home.text.matchAll(/href="(https:\/\/www\.renegadecraft\.com\/event\/[a-z0-9-]+\/)"/g)].map((x) => x[1]));
  for (const cp of cityPages) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(cp);
    if (r.ok) for (const x of r.text.matchAll(/href="(https:\/\/www\.renegadecraft\.com\/event\/[a-z0-9-]+\/)"/g)) events.add(x[1]);
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (const url of [...events].slice(0, 20)) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(url);
    if (!r.ok) continue;
    const p = parseRenegadeEvent(r.text);
    const days = p.days.filter((d) => Date.UTC(d.y, d.mo - 1, d.d) >= today);
    const mine = p.roster.filter((v) => hasMatcha(v.name));
    stats.vendors += mine.length;
    if (!days.length || !p.city || !p.state || !mine.length) continue;
    const tz = tzFor({ city: p.city, state: p.state }) || "America/Los_Angeles";
    for (const { name: v, year } of mine) for (const d of days) {
      if (year && year !== d.y) continue;
      const k = brandDay(v, `${d.y}-${String(d.mo).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`);
      if (have.has(k)) continue;
      have.add(k);
      raws.push({
        source_url: url, text: `${v} at ${p.title || "Renegade Craft Fair"}. Listed on the fair's vendor page.`, description: `Listed on the Renegade Craft Fair ${p.city} vendor page.`, image_url: null, tags: null,
        hints: { title: `${v} at Renegade Craft Fair ${p.city}`, all_day: false, venue: p.venue || "Renegade Craft Fair", address: p.street ? `${p.street}, ${p.city}, ${p.state} ${p.zip}` : null, city: p.city, state: p.state, start: zonedIso(tz, d.y, d.mo, d.d, d.start.h, d.start.mi), end: zonedIso(tz, d.y, d.mo, d.d, d.end.h, d.end.mi) },
        organizer: { name: v, url: null },
      });
    }
  }
}


// A vendor or card name that is a known source's brand in the same state ("Matcha Moo" on a Choose Chicago market, Matcha Moo Tea @matchamootea
// in Chicago) is credited to that source: its handle is set, so finish() files the event under the source and adds no candidate.
const brandKey = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function creditKnown(raws, sources = []) {
  for (const raw of raws) {
    const org = brandKey(raw.organizer?.name);
    if (raw.handle || !org || org.split(" ").length < 2) continue;
    const hit = sources.filter((s) => s.instagram && s.home_state === raw.hints?.state && (brandKey(s.brand) === org || brandKey(s.brand).startsWith(org + " ")));
    if (hit.length === 1) raw.handle = hit[0].instagram;
  }
  return raws;
}

export async function discover(ctx) {
  const { fetcher, sources = [], now = new Date(), cap = CAP, markets = MARKETS } = ctx;
  // Market pages share one budget; each community calendar gets its own small one (a 403 from one district's site must not stop the others),
  // all of them together at most calCap fetches.
  const b0 = siteBudget(fetcher, name, cap), cal = { used: 0, pages: 0, cap: ctx.calCap ?? CAL_CAP };
  let existing = ctx.existing;
  if (!existing) { try { existing = readEvents(); } catch { existing = []; } }
  const have = new Set(existing.map((e) => brandDay(e.brand, String(e.start).slice(0, 10))));
  const stats = { markets: 0, skippedHosts: [], pages: 0, vendors: 0, cards: 0, cardsKnown: 0, rosterOnly: 0, fetches: 0 };
  const raws = [], rosterOnly = [];
  const okHost = new Map();
  for (const mk of markets) {
    const m = mk, isCal = CAL_KINDS.has(m.kind), b = isCal ? siteBudget(fetcher, name, Math.min(m.kind === "eventpages" ? EVENT_PAGES + 3 : CITYKIT_PAGES + 2, cal.cap - cal.used)) : b0;
    if (b.st.stopped || b.left() <= 0) continue;
    let first;
    try { first = new URL(m.pages[0]); } catch { continue; }
    if (!okHost.has(first.host)) okHost.set(first.host, await gate(b, first.host));
    const g = okHost.get(first.host);
    if (!g.ok) { stats.skippedHosts.push(`${first.host}: ${g.reason}`); continue; }
    stats.markets++;
    if (m.id === "renegade") { await renegade(b, m, first.host, now, raws, have, stats); continue; }
    if (m.kind === "geodir") { await geodir(b, m, now, raws, have, existing, stats); continue; }
    if (isCal) { await calendar(b, m, now, raws, have, existing, stats); cal.used += b.st.used; cal.pages += b.st.pages; continue; }
    let todo = [...m.pages], done = 0;
    const seen = new Set();
    while (todo.length && done < 6 && !b.st.stopped && b.left() > 0) {
      const url = todo.shift();
      if (seen.has(url)) continue;
      seen.add(url);
      const r = await b.get(url);
      if (!r.ok) continue;
      done++;
      const p = readMarketPage(r.text, url, m, now);
      for (const raw of p.events) if (hasMatcha(raw.text, raw.hints.title)) raws.push(raw);
      // Event cards of a host calendar: each matcha card gives its own dates only, minus the days our data already holds for that brand.
      for (const c of p.cards) {
        stats.cards++;
        const fresh = c.dates.filter((d) => !knownOnDay(existing, c.title, m.city, `${d.y}-${String(d.mo).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`));
        stats.cardsKnown += c.dates.length - fresh.length;
        for (const raw of vendorEvents([c.title], fresh, m, url)) {
          const k = brandDay(raw.organizer.name, raw.hints.start.slice(0, 10));
          if (!have.has(k)) { have.add(k); raws.push(raw); }
        }
      }
      // Vendors and dates must come from the same page: a roster is never paired with dates found on another page.
      if (p.vendors.length) {
        stats.vendors += p.vendors.length;
        if (p.dates.length) {
          for (const raw of vendorEvents(p.vendors, p.dates, m, url)) {
            const k = brandDay(raw.organizer.name, raw.hints.start.slice(0, 10));
            if (!have.has(k)) { have.add(k); raws.push(raw); }
          }
        } else for (const v of p.vendors) rosterOnly.push({ vendor: v, market: m });
      }
      if (url === m.pages[0] || todo.length === 0) {
        for (const h of r.text.matchAll(/href="([^"#?]+)"/g)) {
          let u; try { u = new URL(decode(h[1]), url); } catch { continue; }
          if (u.host === first.host && FOLLOW.test(u.pathname) && !seen.has(u.href) && !todo.includes(u.href) && todo.length < 4) todo.push(u.href);
        }
      }
    }
  }
  creditKnown(raws, sources);
  const out = finish(name, raws, sources);
  tagKinds(out.items);
  // Roster vendors without dates: watch-list candidates, no event.
  const haveIds = new Set(sources.map((s) => s.id));
  for (const { vendor, market } of rosterOnly) {
    const src = { id: `${name}:${slugify(vendor)}`, brand: vendor, home_city: market.city, home_state: market.state, ...(market.country ? { home_country: market.country } : {}) };
    if (haveIds.has(src.id) || out.candidates.some((c) => c.evidence?.includes(`org=${slugify(vendor)};`))) continue;
    haveIds.add(src.id);
    out.candidates.push(candidateFor(name, { hints: { title: `${vendor} at ${market.name}` } }, src));
    stats.rosterOnly++;
  }
  return { ...out, stats: { ...stats, fetches: b0.st.used + cal.used, pages: b0.st.pages + cal.pages, calendarFetches: cal.used, hitCap: b0.st.hitCap || cal.used >= cal.cap, stopped: b0.st.stopped } };
}

void skipped;
export default { name, host, discover };
