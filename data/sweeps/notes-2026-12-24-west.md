# West sweep notes, 2026-12-24

Apply file: `2026-12-24-west-apply.json`. Window: 2026-12-24 to 2027-01-18.

## Found
- Kettl, Los Feliz (LA): two ticketed class pages that list dates as product variants. Six events. The 12/27 class is sold out and was left out.
- Two of the six (01/02, 01/08) come out unconfirmed: `notNumericDate` in `ingest/lib/extract.js` reads "01/02" and "01/08" as the recipe measures 1/2 and 1/8. The page prints "01/02 Sat 10:00am". Accepting a leading zero, or a weekday after the number, would fix it.
- 20 roster rows and 10 watch-list candidates. Three candidate handles (studio8matcha, offshore.tea, yallaamatcha) come from search results only.

## Checked, no matcha date in the window
- ma.to: 1,016 future-dated event slugs queued for reading (those naming matcha, pop-ups, makers, markets, coffee), about half read; the matcha and pop-up ones came first and nearly all were read. The West ones found were already on file, except My Dream Patisserie at Chance's Coffee, San Diego, 12/27 (matcha tiramisu; outside this region, not added).
- MarketSpread matcha vendors in CA, UT: all "no upcoming dates".
- eventlist.la matcha page: one January event, address hidden until registration (Cirillo workout, Culver City, 01/10). Not added.
- Pop Up LA (popuptopopup.com): 7 matcha slugs in the sitemap; the 3 newest are past.
- JAMsj, The McKinley Club, Loki Coffee, WADO Lab, OVVI, Cuzen, Secret Las Vegas, Downtown Billings: readable, nothing upcoming with matcha.
- Lilac Tea House's own site prints no dates. Bozeman Matcha lists only its 2026-11-08 event.
- Refused or unreachable: leevmatcha.com, exploretock, thecraftmap, findcoffeecarts, boisedev.com, matchahouseaz.com, yumiscoffee.com, yamarimatcha.com, totonoeru-cha.com.

## Worth an adapter or a regular read
- Kettl class pages (LA and New York): dates in the variant picker. One request a minute; the host rate-limits.
- popuptopopup.com sitemap: dated event pages with venue and address, several cities.
- eventlist.la topic pages (matcha, coffee).
- Press for account names: Salt Lake Tribune food, WhatNow, Phoenix New Times, LAist food, MSU Exponent.

## Worth `data/hosts.json`
- The McKinley Club, Phoenix: https://www.themckinleyclub.com/events
- JAMsj, San Jose: https://jamsj.org/upcoming-events
- Loki Coffee, Salt Lake City: https://www.lokicoffeeco.com/events
