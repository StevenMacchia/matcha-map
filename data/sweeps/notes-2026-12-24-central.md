# Central sweep, 2026-12-24

Window: 2026-12-24 to 2027-01-18. Proposals are in `2026-12-24-central-apply.json`.

## Needs a decision or a fix

- **Hami Cafe (Nashville): 10 dated stops are held, not published.** thehamicafe.com draws its schedule from its own public JSON, `https://thehamicafe.com/.netlify/functions/calendar-events` (robots.txt allows it). Each entry has a name, address, start and end, and entries run into late March 2027. The dates are ISO datetimes, which `findDates` does not read, so `quoteProof` holds every row. An adapter for this JSON, or ISO support in `findDates`, would clear them. The roster check reads the page as "0 dated lines" for the same reason. Jan 1 is a recurring Friday entry, not a stated holiday opening.
- **@letsgograbmatcha is probably not in Cleveland, OH.** letsgograbmatcha.com links that handle, prices in AUD and ships by Australia Post. The roster and watch list took "Cleveland" from a search query. The row was left alone.
- **Joodles Matcha (Indianapolis)** shows its pop-ups in an embedded Google Calendar. calendar.google.com's robots.txt disallows it, so it was not read. A person can open it on joodlesmatcha.com.
- `test/roster.test.js` fails on `harumatcha.nc` (no `checked_by_hand`) on this branch without this file too.

## Checked, no new dated matcha pop-up

- ma.to city pages: Columbus, Detroit, Fort Worth, Dallas, Kansas City, Minneapolis, Nashville. Venue pages for about 28 accounts.
- allevents.in `/matcha` pages for 25 cities gave the three validated events. Its pop-up and coffee pages were read only in part.
- 244 web pages of regional roster accounts, and 12 host ICS feeds.
- Web searches for every metro. Omaha, Lincoln, Wichita, Fargo, Louisville, Lexington, Cleveland, Cincinnati and St. Louis gave no dated event.
- Refused or broken: sagefreshbar, luxcenter, summitartspace, fwtx, columbusunderground (403); marchebleutx (404); riverfronttimes (robots.txt); mplsfarmersmarket.com (SSL).

## Left out on purpose

- Tala Matcha at Offline Tulsa Collective: Saturdays 10 to 4 was a plan in an August article, "subject to change". No dated page.
- Ouri Matcha (Memphis): the site names a Saturday market with no date or address.
- Perfume and Cologne Bar, Columbus, Jan 8: matcha is only a menu item, and the text refers to Dec 11.
- Sensual Rituals Slow Bar, Arlington TX, Jan 24: matcha or hojicha latte included, past the window. `https://allevents.in/arlington/sensual-rituals-slow-bar-vegan-pho-and-signature-lattes/4600031295719536`.
- Westfield Winter Market (IN), Saturdays Jan 16 to Mar 27: the 2027 vendor list is not posted. Lucky Maeve's sold there in 2026.
- mats matcha, San Antonio, Jan 16: `https://ma.to/event/mats-matcha-16-jan-2027`. Another lane's region, not opened.

## Sources worth an adapter or a weekly read

- MarketSpread's sitemap names 161 vendor pages with "matcha" in the address, about 60 in the US. Central ones: necessity matcha 142492 (Mustang OK), The Matcha Station 205829 (Oklahoma City), Teddy Matcha 202634 (Columbus), Joodles 261800 (Brownsburg IN), Matcha Queen 224679 (Wentzville MO), Matchacita 77016 (Kalamazoo MI), Matchacado 208555 (Clarksville TN), Element Matcha & Coffee 240503 (Duncanville TX), Choon-chees / Matcha Time 213744 (Lucas TX), Cozy Pls 214410. No handle was proved for Matcha Station, Teddy, Matcha Queen, Matchacita, Matchacado, Element or Choon-chees, so they have no roster row.
- Weekly roundups with open feeds: breakfastwithnick.com/feed/ and columbusfoodletter.substack.com/feed (both have mentioned matcha), tulsaflyer.org/feed/, choose901.com/feed/, thepitchkc.com/feed/, racketmn.com/feed, heavytable.com/feed/, indianapolismonthly.com/feed/, hourdetroit.com/feed/.

## Hosts worth `data/hosts.json`

Offline Tulsa Collective (Tulsa), Mott Cha Market (Nashville), Bench Pressed (Minneapolis), Wheeler District Farmers Market (Oklahoma City, lists Necessity Matcha), Westfield Winter Market (IN), Cooper-Young Farmers Market (Memphis, Comeback Coffee on Saturdays).
