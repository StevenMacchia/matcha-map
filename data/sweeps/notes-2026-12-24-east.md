# East sweep notes, 2026-12-24

Goes with `2026-12-24-east-apply.json`. Window 2026-12-24 to 2027-01-18, non-Meta sources only.

## What was checked
- 185 roster accounts whose own site, venue page or market page answered (listed under `checked`).
- MarketSpread: all 78 vendors with "matcha" in the page address, 226 markets with event pages, and 322 dated event pages, most of them in the eastern states (up to the next five per market).
- allevents.in `/<city>/matcha` pages, ma.to city and venue pages, sweatpals.com city pages, and about 60 web searches.

## Worth building
- **MarketSpread discovery.** `sitemap-vendors.xml?p=N` and `sitemap-market-events.xml?p=N` are open to robots. Filtering vendor addresses on "matcha" and reading "Next at" / "Coming up" gives date, market and city. Four of the six events here came from it; the whole country is one pass. Vendor pages also link the Instagram handle when the vendor gave one.
- **allevents.in `/<city>/matcha` pages.** They list events whose title does not say matcha (the Shibam event).
- Press with regular pop-up or opening columns: 12onyourside (Richmond), pittsburgh.citycast.fm and philly.citycast.fm, tbaytoday and raltoday (6AM City), Seven Days (Vermont), CTbites, whatnow.com, INDY Week.

## Hosts for `data/hosts.json`
Sunshine Market at Midtown Tampa; The Farmers' Market at Lakewood Ranch; Dunedin Saturday Market; Lakeside Farmers Market (Richmond); Spiral Circle Bookstore (Orlando, Earth Grounds cart inside); Shibam Coffee Philadelphia.

## Fixes for the integrator
- `db6525b42266` (Littlefoot, Dec 26, 11am to 2pm) is filed in Greensboro with no venue. The page says West of May, 1033 Burke St, Winston-Salem, NC. Not in the apply file: a row for it folds into the bad record and changes nothing.
- The same page lists a second Dec 26 stop, "$5 matcha lattes & yard sale", 10am to 2pm at Late Checkout, 1101 W Gate City Blvd, Greensboro. In a dry run it folded into the same record and put its price on it, so it was left out. Fix the first record, then add this one.
- The markets reader made junk events on 2026-12-19 from Uma Matcha's product names (OG Matcha Latte, Strawberry Cloud, Pink Coconut, Uma Matcha Beverages, Ube Cloud). Event page product tiles are not vendors.

## Left out on purpose
- Coffee + Private, Charlotte, Jan 2 (music gathering that also serves matcha): https://allevents.in/charlotte/coffee-private-charlotte-nc-1-02/4600031238151844
- Pit Stop Celebrate, Tampa, Jan 2 (car meet at a cafe, matcha on the menu): https://allevents.in/tampa/pit-stop-☆-celebrate/200031353070613
- Matcha + Meetup, Richmond, Dec 26 (the page says the map pin is a placeholder, so no place).
- Blind Tiger Ybor Sundays (already dropped in `data/overrides.json`).
- Meow Bao at Tampa Bay markets (a bao stall that also sells matcha).

## Gave nothing
allevents matcha pages for Raleigh, Durham, Pittsburgh, Richmond, Norfolk, Birmingham, Huntsville, Little Rock, Wilmington, Portland ME, Manchester, Providence, Burlington, Hartford and New Haven; ma.to city pages (no page at all for most small cities). Refused (403): triangleonthecheap.com, axios.com, exploretock.com, streetfoodfinder.com, fentonnc.com, minsmatcha.com. Tavily's budget is used up.
