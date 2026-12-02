# Accuracy audit

Steven, 2026-12-01: "accuracy is SOOOOO important here, no one wants to show up to an event that's not taking place". The rule: an event is published only when a public source prints its date and place (an Instagram caption, OCR of the post image, or an event finder: ma.to, Eventbrite, Luma, Allevents, Meetup, a host's own feed or calendar, a community calendar). A series projection or a hashtag sighting alone is not a source.

This file is the audit's ledger: what was checked, what came off the map and why, what could not be checked, and the systemic causes for the validation-gate lane (code in `ingest/lib/extract.js`, `ingest/lib/series.js`, `ingest/lib/write.js`, the adapters). The audit changes no code; it takes events off through `data/overrides.json` (`drop`, `series:<id>`, city fixes). The full per-event ledger (418 rows, verdict and reason each) is in the shared notes folder as `accuracy-ledger-2026-12-01.json`.

## Rung 1, 2026-12-01: every upcoming event

Snapshot: the main checkout's `data/events.json` generated 2026-12-01T23:11:47Z, 424 upcoming, 6 of them already dropped (the Saiko, Big Wiss and Central Matcha rows of the capture lane's fix), so **418 audited**.

How each was checked:

- **Web pages** (141 events on 132 pages: Eventbrite, ma.to, Allevents, Luma, Meetup, Do713, brand and host pages): every page read with the project fetcher (`ingest/lib/fetch.js`: its User-Agent, robots.txt, one request a second a host); the event's day looked up in the page's JSON-LD `startDate` and, failing that, in the page text (month and day, or m/d); the JSON-LD `addressLocality` compared with the row's city; every page with five or fewer mentions of matcha read for what the matcha actually is.
- **Series** (105 events from 11 records of `data/series.json`): each record's own source read (the newsletter issue, the KQED guide, the brand's find-us page, its site) for a printed date.
- **Instagram and TikTok** (172 events on 105 posts): instagram.com cannot be opened and the event row keeps no caption, only its first line (`description`, cut at 200 characters, and sometimes from a different post than `source_url`). What was used: that first line, the 80-character caption head and timestamp in `data/watchlist.json` `recent`, the search snippets quoted in `data/review/*.json` notes, and the post's own date, decoded from its shortcode (the media id's top bits are milliseconds since 2011-08-24T21:07:01.721Z; it matches every `recent` timestamp to the second). A post was also checked against other sources for the same brand and day (ma.to, Eventbrite, Luma, the brand's site, matchafest.com, Westfield's holiday page).

### Numbers

| | events |
|---|---|
| audited | 418 |
| kept, date and place printed by a source | 190 |
| dropped | 147 |
| unchecked (kept on the map, listed below) | 81 |
| city fixed (kept) | 8 |

Upcoming on the map after this rung: 271 (from 418).

Kept, by `validated_by` (the field the upstream code writes: "caption", "ocr", "finder" or "manual"; absent means not validated):

| validated_by | kept | what backs them |
|---|---|---|
| finder | 147 | Eventbrite 59, ma.to 42, Allevents 17 (one is happeningnext.com), Luma 5, Meetup 2, Do713 1; host and brand calendars 5 (Littlefoot's find-us page 3, Tsukime's pop-ups page, Bella Cucina's event product page); Westfield Century City's holiday page for More Than Matcha x GATO 5 (Nov 21 to Dec 27, the 4 series Saturdays and Dec 27); and 12 Instagram rows whose day and place a finder prints (ma.to, Luma, Eventbrite, Do713, matchafest.com), so the finder is their validation, not the post |
| caption | 43 | the post's own caption prints the day: 36 brand posts, 6 hashtag posts, 1 TikTok title. Of these, 16 rest on caption text quoted in `data/review/*.json` notes (search snippets of the caption), not on the stored first line; 11 are bounded runs a caption prints with both ends (Caribe & Co at SoWa, Nov 20 to Dec 27, Tuesday to Sunday; Glimpse Matcha, Nov 13 to Dec 31, Thursday to Sunday) |
| ocr | 0 | no post image was read in this rung |
| manual | 0 | none: a hand-entered row is classed by the source it cites. Of the 86 hand-entered upcoming rows, 7 cite a finder and 2 a caption (kept under those words), 76 were series projections and 1 was a wrong vendor match (both dropped) |

Not validated: the 81 unchecked rows (listed below) carry no `validated_by`; the 147 dropped rows are gone. Per-id lists, for the validation gate to apply directly:

`validated_by: "caption"` (43): 09f9bacfc164, 103fe3817233, 10d8b6b680e2, 1706d7cc5fb3, 18a451d55f1c, 1cdd1761a275, 235b58252576, 28639a3a7b71, 2f2ca344f372, 3ae7232959b7, 3c111bd17531, 47d6336baa0c, 4e582cf60260, 4f4a644ea892, 551fdb4d6c75, 56fe399aee68, 6b3b94dd29a8, 74891548a260, 7676a9caec8e, 76a0bc3d612a, 7e5b7812a852, 8510155e1e6b, 8596036981a8, 87295306f27e, 976646e44f86, 9a83cdd3cac0, 9f4c1daa3f3f, a3bd563439ef, a879867d14a2, b23d2b6828e3, b5f59baa4a46, b6b0697a0973, ba6a39aa0664, be4f4dd698bf, cd0e6b0e4240, d09f2b6b2181, d26ffe3e6493, d28febee0b1f, e4f559361ec6, edbfbfe7c201, f02c99dd6540, f305c9affc63, f527a53f934a

`validated_by: "finder"` (147): 0001653c8057, 010bb3a38a8b, 01531189a0d4, 0266997cf033, 02df4c1fbcc8, 032f5c3bc87e, 038ea7f25b4e, 047fc01a7448, 0633f4d3fb0d, 06fdf68f4174, 07d6d55344c4, 0994c21b5f64, 0d4f9752d35d, 0d840c84643f, 0d8fccb23e2e, 0d9558359ba6, 0e4806dcbc24, 0ee8a18059de, 113dac5ba552, 11ec11fcbe7a, 1592600cd51b, 15f8482753cf, 16c8d9e0fbd8, 1a0db8889222, 1baa72e3355b, 1ea3a2bd66ba, 2142362d821d, 25dabbe77179, 2613002298b6, 2633e65d95a5, 26d8e71c0024, 277b1a8e75d7, 288ec37d2e7d, 2ee0f1c6fc8f, 307c4fc83a42, 31c135dfd4cf, 33b69c501c7e, 37508a683bf8, 39470a524d45, 3ddc3fb6f82e, 3e8aec84ccfb, 3f80fb2ebff1, 42ce152c9009, 42dcce4fd361, 431237426a40, 43aeff9a1f1a, 443e0028d390, 453b49b6f1be, 45475a09eeec, 4a5c658e3668, 4caecc92c722, 514a8adbdbb5, 538d2a04d681, 53da81869171, 554c8af7cba5, 57e03416d572, 59eaf37d243c, 62b886870d67, 64410e59c7c7, 6510ccc30659, 65b5dde7dd74, 66e3d4aaa321, 69a125250524, 6d53f0b347a7, 6d61a8ba1dfd, 6e4abd99b485, 6f4e1e459d04, 73c3bf6b4515, 749f6b4f6df4, 78743c0635f5, 7896f357e6a3, 7bf0e1d0d8bc, 80067b26d6b5, 801365779da3, 823e59891f86, 834a539a877b, 8692154643bf, 8881f59edc88, 88ebbf99b672, 899e8d13e316, 8b82fe5f7ab1, 8e516037be45, 8f07696f79cb, 8f19fb53fba0, 8f4e2cc3ee02, 91ef4639fdab, 91f540993792, 92c77a645013, 93c43f078e7b, 95f3e62d1dd7, 9c74b3bee993, 9ca3c90258d2, 9fd5e7a10b36, a352375a7d75, a35f5290ae73, a4fb6dd096e1, a5572c77cbb7, a78a24b5f0fa, a7aa80da0c13, a85478b4d03f, a8b4b4445880, ace473101e9a, ad18f7388ca1, adf5e4822337, b036de5da0fa, b0cea107b5c1, b66a73e2858b, b91746053805, bca178768f03, bf9cce35d123, c49ef320b364, c5373aebda67, c5771fa18607, c63cc78bbb0c, c70276cc5411, c8bfa7fb4908, ce790cd97ec8, ceaa6e572abf, cee586ca7c02, d01c7b240800, d326866419b2, d94abc07bdab, d9ec39927f14, db2c6235e7fd, db6d550c1f4b, dcff41e4fa74, dda28c03d635, ddb3d76440a3, dfde0977547d, dff4bcf1b2e1, e0ce95bc349a, e19faebb63be, e42e6bf48a5a, e4686654c3db, e6c14c5ba8ab, e80bdc32cf0b, e9404d7e248f, e9eb92e5f447, eeee7ba2d011, efbff45b52b5, effda3422fd4, f38213be4726, f4cc086d259d, f52b413b3c67, f661d5af62d6, ff51c1b8c3d0, ff8fa8bf91ff

Dropped, by cause:

| cause | events |
|---|---|
| series projection from a standing weekly schedule | 96 |
| wrong place (another stop's venue, the wrong city, a wrong vendor match) | 19 |
| a recipe measure or a rating read as a date (1/2, 1/4, 3/4, 4/5) | 7 |
| not a pop-up post (a sale, a giveaway, a menu deadline, a collaboration's last day) | 8 |
| not a matcha pop-up (matcha only on a venue's regular menu, or not named at all) | 6 |
| an old post re-dated into 2027 | 5 |
| opening hours turned into events | 3 |
| date not on the source (the Eventbrite listing moved or never had it) | 3 |

City fixes (kept, renamed in `data/overrides.json`; an approximate pin follows the new city centre): After School Coffee House x3 at Jones Road Georgetown and Culture DC (Arlington, VA to Washington, DC; ma.to prints 3207 M St NW and 2002 Fenwick St NE, Washington), and one more of its Instagram rows; Celeste Matcha Haven at Sephora Old Town Alexandria (it said Washington, VA, and its pin sat in Washington County, southwest Virginia, 300 miles away); Dallas Matcha Club at La Souq (Dallas to Richardson, as Luma prints); Cafe 86 at the Edmonds Holiday Market x2 (Seattle to Edmonds, as its caption says).

The drop ids by cause (each one's reason, naming the source and what it says, is its `why` in `data/overrides.json`):

- opening hours as events (3): 3aedba9b157c, 7dfded4d52a6, 13d39d651287
- not a pop-up post (8): 9b0831582f08, b7b6b21460eb, 274370caf82b, 7820e6b0b0b9, 598b02c6b412, c81b1aa9180d, 8fdccd95ec58, 74fb3332ed4c
- series projection (96): feea6798bb80, 35856e945cf2, 7dbe6c549968, b1bd5bab9556, ab5f8bcab0ca, c8b564ac4229, 1c906c086543, 61833f579b5b, 775585adbb92, 29e94df118f5, 617a984ce1da, daee337501fa, 70e684670149, 2f5ee981fa69, 663ab9a0cd8b, 4e3150fc9e90, 8b021b871f0b, dbf8f22dca58, 081baf1a4f9c, 2218b083e3b3, 647804e77ba7, dd0cabc82c6a, 3327711c3213, a2f483a36f33, 69fc4df280c2, a66607817533, c4a05be3c6a9, d85e515ed683, 7e91e0e4253a, 94d6fbf20396, d721dab1182b, 0907e06b72c8, 1df39ea0c51f, d48010350f21, 65740d040b8d, 497113118cb9, 76d3886906a1, 699c73b6d9c1, 8344cbe8a120, 451d2ee7048a, 667b3776fa8e, 43904e5a6230, 8babd4f43f42, 19363e10e41b, b28b9c561422, fa57171ca8f8, 0d1476a6d255, bbc4a813fcc1, 9c464b107c01, 4a137569c087, 09730cf133ef, f9dabdf234b2, 8fd9b595dff1, efcdb72c3386, 8c600a50f002, d8aa6d7bf43d, 1e1fdabb9ead, 34fd48bc0c01, 916084f1a9d6, 56f5fef1e93b, ed61ad4bc54a, 81d99d97c145, 89d1811ad308, 3b17cac3c28f, 0a169e873a78, 514588e08711, 2cbcafb4b0e5, 4c49146064fe, 2f57f6839763, 38e61e419063, 52c43b6b1a6b, c434924e39c9, f732f0f93ab7, 8ff9853d49bb, 558b04e798b5, 63c23416ddd4, 61d169472b07, a92d06404d12, a8fb5f4b3060, 1fd24410158e, 02fa3048a01f, a891f2317172, 356d1d55e4d7, 6d86bafe5ed9, 516ace179abb, bedf81538961, f744dd131bf1, 12ff174cb152, 9a2d4fa839bf, fd1dc31e774b, e5cdf41f17e5, 66951f50046a, b0fc0d9f79ca, 4acf008b2a8c, 4be073e00cf8, 98ab810bb433
- not a matcha pop-up (6): a032f5f3206a, 64924d694143, 7195ba9f3d6b, 739ed546ab41, ca70d3bd5dcf, a794025a7eb2
- wrong place (19): ef84d3db711f, 3c6de1a2a56f, 5c1f90532058, da37c3a1afb7, 6b6c5e8b260f, db54f9cb250a, 491a6a327f77, 3d55751f22a6, da33035a8ef2, 076cd5d099bc, 688feec4b737, d6a48fe19a40, c31b89fc7536, 0cdf3bbf3eda, e4b80cfe84d7, 3c420b5d661a, d9de5afb7b7c, 110d21006dcd, ad810f67cbbb
- date not on the source (3): 74b5fa2190b2, c50e558455e4, 9059d72984b8
- fraction read as a date (7): 0f3691600007, 5dca5e383b5e, 3a298bbff452, fda962f32610, 201c6c7f216f, d7fcb7b462c0, 22426f6c3888
- old post re-dated (5): 73d7d369378c, f01add37f697, a06d4795918d, 99ada887a6d1, 739788416f80

### Systemic causes (for the validation-gate lane)

Each cause names the events, the source text and the code path. Nothing here was changed in code.

**1. Standing weekly schedules are published as dated events (96 dropped, the largest fault).** `data/series.json` records with `extend: true` and no `until` (`howdy-yall-central-library`, `muni-cafe-anh-oi`, `nichos-nakagawa-tuesdays`, `nichos-hiroshis-saturdays`, `ftlom-grand-lake-saturdays`, `ftlom-temescal-sundays`, `central-matcha-mueller`) are expanded by `ingest/lib/series.js` `limitOf` to `HORIZON_DAYS` (42) past today while `confirmed` is under 28 days old, so one Seattle newsletter issue ("This Week in Seattle Pop-Ups: November 19-26", letitsimmernewsletter.substack.com) put 76 dates through Jan 12 on the map from lines such as "Mondays-Saturdays, 10am-4pm at Seattle Central Library" and "Wednesdays-Sundays, 10am-5pm at Anh Ơi Bake Shop"; the KQED best-matcha guide put 12 from "This weekly pop-up at the Grand Lake and Temescal farmers markets"; Central Matcha's find-us page put 5 from "Sunday - Texas Farmers' Market at Mueller". `hercafe-overland-park` (`until` Dec 19) rests on "Overland Park Farmers Market | 8am-12pm | Every Saturday" on hercafekc.com while HerCafe's own Nov 13 post says "11/21 is the last day we will be at the overland park farmers market". All eight are now blocked by `series:<id>` drops (which `seriesBlocked` honours, so no new dates come). For the code: a series should publish only dates a source lists (the `extend: false` records with listed Saturdays or Thursdays), or a bounded run the source prints with both ends (Westfield's Nov 21 to Dec 27 holiday village); an open-ended `extend: true` series is a recurring-stall note for people, not map events.

**2. A post with several stops gives every date the first stop's venue (19 dropped as wrong place, 16 of them this).** `ingest/lib/extract.js` `extract()` finds one `venue` (`hints.venue` or `findVenue(text)`) and one `addr` (`parseAddress(text)`) for the whole text, then every slot from `findDates` gets that same place. Evidence:
- amatō, post DgX2LYIxVhT ("HELLO, DECEMBER! ... a new menu"): Dec 3, 4, 5, 6 all at Nail Serenity; amatō's ma.to page: "an indoor session at Nail Serenity on Thursday December 3 ... followed by three dates at Maynard Crossing: Friday December 4 ..., Saturday December 5 ..., Sunday December 6". Dropped ef84d3db711f, 5c1f90532058, 6b6c5e8b260f.
- Shōgun Matcha, post Dgajo4iHc5f ("DECEMBER WITH SHŌGUN MATCHA", Dec 1): Dec 5, 6, 12, 13, 19, 20 all at Momoko Mart; Dec 5 11-2, Dec 12 4-7 and Dec 20 11-2 are the Nobu Hotel Atlanta lobby dates and hours (Nobu's Nov 14 post: Nov 15, Dec 5, Dec 12, Dec 20). Dropped those six rows (three days, each twice, see cause 10); Dec 6, 13, 19 left unchecked.
- Celeste Matcha Haven, post DgavY5kJuyB ("Hello December", Dec 1): Dec 5, 6, 9, 13 all at "Chanel"; ma.to prints Dec 5 at Sephora Old Town Alexandria and Dec 6 at Faherty. Dropped 076cd5d099bc, 0cdf3bbf3eda; Dec 9 and 13 unchecked.
- Mellobun Cafe, reel DgYNxyaS65j and post Dgar7GjGDtU ("Where is Mellobun Cafe open this weekend?"): Dec 5 and Dec 6 both at 9639 E Stockton Blvd, Elk Grove (and "EOC"); ma.to: Dec 5 Ever After Wine Bar at that address, Dec 6 Evolution of Cuts, 411 18th St, Sacramento. Dropped db54f9cb250a, c31b89fc7536, e4b80cfe84d7.
- Caribe & Co, reel Dfzv1uCChS7 ("A Big Feeling x Caribe & Co Pop-up is coming next month"): Dec 5 and 11 in Boston at "Big Feeling December"; its own post DgF6azFoRBd says "coming to bigfeeling_pvd" (Providence, kept). Dropped 3c6de1a2a56f, 491a6a327f77.
The fix: split the text into per-date segments (a line or a sentence holding a date) and read the venue and address in each segment, falling back to the post-wide one only when the post names a single place.

**3. Recipe measures and ratings are read as dates (7 dropped).** `findDates` `RE_NUM` takes any `m/d` that passes `validMD`. Caribe & Co's "EPISODE 1: Christmas in the Caribbean Cafe Series - Jamaican Black Cake/Christmas Cake Latte" recipe reel became Jan 2, Jan 8 and Mar 4, 2027 (1/2, 1/8, 3/4: 0f3691600007, 201c6c7f216f, d7fcb7b462c0); More Than Matcha's Oct 29 "BOO-BE MATCHA LATTE" reel became Jan 2 and Jan 4 (5dca5e383b5e, fda962f32610); Caribe's Nov 10 banana-bread plantain reel became Jan 4 (3a298bbff452); "nexo cafe perfect matcha 4/5" became April 5 (22426f6c3888). The fix: a numeric date needs a date context (a weekday, "on", "at", a time, a dash range with another date) and is never followed by a unit (cup, tsp, tbsp, oz, ml, shot) or "stars"/"out of"; 1/2, 1/3, 1/4, 2/3, 3/4, 1/8 and x/5, x/10 next to a rating word are not dates.

**4. Old posts are re-dated into next year (5 dropped, plus 2 giveaways in cause 5).** The year of a year-less date comes from `inferYear(mo, d, ref)` with `ref = refDate(raw.published_at || now)`. Post dates decoded from the shortcodes: Luanne's "GIVEAWAY CLOSED" Jan 1, 2026 (on the map Feb 1, 2027), Jane's Matcha menu post Feb 12, 2026 (Jan 2, 2027), Tea Pulse NYC Mar 12, 2026 (Mar 7, 2027), Luanne's "this menu has been replaced by our fall specials 9/19" Mar 26, 2026 (Mar 22, 2027), Ritual Grounds menu post Aug 16, 2026 (Jan 3, 2027), Ritual Grounds giveaway Sep 22, 2026 (Jan 2, 2027), Bearly Awake "MOMOKO MART 11/08" Oct 30 (Jan 2, 2027). From the post date these days resolve within weeks of the post, so the year was resolved against a later reference: the post reached `extract` without `published_at` (`now` stood in), and the 150-day guard (`DEFAULT_MAX_AHEAD_DAYS`) measures from that same `ref`. The writer's backstop `STALE_YEAR` in `ingest/lib/write.js` compares the start with `first_seen` (Nov 2026), not with the post date, so it passes them. The fix: when a social post has no timestamp, take it from the shortcode (`id >> 23` ms + 1314220021721; exact against every Graph timestamp in `data/watchlist.json`), and make `STALE_YEAR` measure from the post date.

**5. Posts that are not pop-up announcements become events (8 dropped).** A brand in `data/sources.json` is exempt from `passesWatchRule` (the matcha + pop-up intent + place test applies only to watch-list accounts), so any date in its caption is an event: Matchaful "Take 25% off ... until 11:59 p.m. ET today" (74fb3332ed4c), Gishiki "Our biggest sale yet is here" (598b02c6b412), Vale Matcha "Stop by Pioneer Square before December 1st" (a drink leaving its cafe's menu; 274370caf82b), sml wrld "winterberry matcha and mfms wrld x the_mfms in AA 9/29-12/6" (the last day of a drink collaboration, in Ann Arbor, mapped to Detroit; 7820e6b0b0b9), MatchaFest "TICKETS GIVEAWAY" on Dec 1 (the festival is Sat Dec 12; 9b0831582f08), Alma Matcha "Thanksgiving week at Alma Matcha" on Dec 1 at its own cafe (b7b6b21460eb), and the two giveaways of cause 4. The fix: sources need pop-up intent near the date too, and a date next to sale, off, giveaway, winner, closed, until/before (a deadline), "leaves the menu", "last day to", "drops" (a product) is not an event date.

**6. Opening hours become weekday events (3 dropped).** "Jane's Matcha in Jersey City. A matcha tearoom at 93 Franklin Street, open Tuesday to Friday 7am–4pm and weekends 9am–5pm" gave Tue Dec 1 and Fri Dec 4 7-4 (3aedba9b157c, 13d39d651287); Bearly Awake "Opened Wednesday-SAT 11-4.00pm!" gave Wed Dec 2 (7dfded4d52a6). `findDates`'s relative pass resolves a weekday name to its next date; its `RECURRING` guard knows "every Saturday" and "weekly" but not "open Tuesday to Friday" or "Wednesday-Sat 11-4". The fix: a weekday range (Mon-Fri, Tuesday to Friday, Wed-Sat) or a weekday followed by an hours range with "open/opened/hours" nearby is a schedule, never a date. Several unchecked rows below look like this too (Matcha Bae's Tue Dec 1 and Sun Dec 6; the three Houston hashtag rows at 5 AM to 3 PM on Fri Dec 4).

**7. ma.to's city is the metro, not the venue's (4 fixed, 2 dropped).** `ingest/lib/mato-city.js` takes `addressLocality` from the event JSON-LD, and on ma.to that is the metro page's city: "Washington" for Sephora Old Town Alexandria (the row became Washington, VA and was pinned in Washington County, southwest Virginia), "San Francisco" for an art market at 1827 Houret Court, Milpitas, "Sacramento" for 9639 E Stockton Blvd, Elk Grove. The After School Coffee House rows at 3207 M St NW and 2002 Fenwick St NE (both Washington, DC) were in Arlington, VA, from the brand's home city; one of them (3d55751f22a6, from Instagram) was geocoded by Nominatim to "2002 Fenwick St" in Arlington. The fix: read the city from the end of `streetAddress` when it names one, else from the venue name, and only then fall back to `addressLocality`.

**8. A dated listing that moved keeps its old date (3 dropped).** "Matcha & Movement with Tea" (Mesa) now prints "Tuesday, December 22, 12 PM - 1:30 PM", the row says Dec 15 (74b5fa2190b2, last seen Dec 1); "Pilates & Matcha" (Orem) prints "Saturday, January 2, 2027", the row says Dec 16 (c50e558455e4, last seen Nov 23 and still upcoming); Dream Tea NYC Dec 31 (9059d72984b8) is printed nowhere (the Columbus Circle listing says "Thursday, December 3", the organizer page has no Dec 31). The event id includes the day (`eventId`), so a moved date is a new row and the old one stays. The fix: a row from an event page that is not on that page's own dates when the page is read again goes at once, not after decay.

**9. The event keeps no source text, so it cannot be audited.** For 172 social events the only stored words are the caption's first line. `source_url` is replaced by the latest post that matches the id while `description` stays from the first (Vale Matcha's row points to "WINTER DRINKS ARRIVE TOMORROW" and carries "Two more weeks until the Lemon-Huckleberry Matcha Sour leaves the menu"), so the row's source is not the post that printed its date. 81 events stay unchecked for this reason alone. The fix: store with every event the sentence (or 300 characters) its date was read from and the post it came from (`evidence_text`, `evidence_url`), and keep the first source as the evidence when a later post merges in.

**10. Hashtag finds take a hashtag word as the brand, and duplicate the brand's own rows.** `hashtag:<slug>` rows carry brands such as "Handmade" (an "AUTHENTIC SALVADORAN FOOD IN HOUSTON?!" post), "Studio", "Event", "Community", "Smiski", "Matchatok", "Vintagemarket", "Solidays", "Glendora", "Designerperfumeshut" and "Jetsetpilates Rivermark"; 34 hashtag rows are unchecked. A brand's own post also comes in twice, once as its source and once as `hashtag:<handle>` (every Shōgun Matcha December date appears twice: shogun-matcha and hashtag:sh-gun-matcha), and madewithmax/theclubinspired give the same Orlando afternoon twice. The fix: a hashtag post's brand is the poster's account, never the tag; a post already read through its owner's source is not taken again from a hashtag.

**11. A foreign street read as a US city (1 dropped).** TikTok "Pop-up Matcha Shop in Sydney — 268B Cleveland St (1/11 until 3pm)" became Cleveland, OH on Jan 11, 2027 (da33035a8ef2); in Sydney 1/11 is 1 November. A "<Name> St" is a street, not a city, and a post that names a non-US city is not a US event.

### Unchecked (81, left on the map)

None of these could be checked: the caption is not stored and no other source names the day. They are not known to be wrong. Most likely to be wrong, by the shapes above: the three Houston hashtag rows at 5 AM-3 PM on Dec 4 and Matcha Bae's Dec 1 and Dec 6 (opening hours, cause 6), the 12 Alma Matcha "12 days" rows (one Nov 24 post spread over Dec 1 to 13; it may well list 12 dated events, since Dec 12 is the one day skipped and Luma prints two of them, the Dec 4 vinyl bar and the Dec 13 Motor Co., but the post itself could not be read), Celeste's Dec 9 and 13 and Shōgun's Dec 6, 13, 19 (the multi-stop posts of cause 2, venue probably wrong), and the hashtag-word brands of cause 10. Re-check each when its caption can be read (the ocr-menus or validation-gate lane), and drop what the caption does not print.

| id | date | brand | city | source | why unchecked |
|---|---|---|---|---|---|
| 4e6c4dce8382 | 2026-12-01 | Matcha Bae / Matcha Cafe Jakarta | Hampton, VA | IG hashtag post of 2026-11-30 | first line only: "A sign to visit Matcha Bae in Hampton, GS!" |
| 61a2a7b18d9e | 2026-12-01 | Matchanz | Wellington, FL | IG hashtag post of 2026-11-30 | first line only: "when it all gets too much, PAUSE FOR MATCHA" |
| ddeaef8bcdf9 | 2026-12-01 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| 50c8fc2e476e | 2026-12-01 | Handmade | Houston, TX | IG hashtag post of 2026-12-01 | first line only: "AUTHENTIC SALVADORAN FOOD IN HOUSTON?!" |
| 5812ac0a3f6c | 2026-12-01 | More Than Matcha | Los Angeles, CA | brand IG post of 2026-11-27 | first line only: "RUN, don’t walk!!!" |
| 6d46ae370e14 | 2026-12-02 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| a71bba436c86 | 2026-12-02 | Joon (Persian matcha and coffee) | Miami, FL | brand IG post of 2026-11-27 | first line only: "One of each, please. it’s the holidays." |
| d8cdcfbe7816 | 2026-12-02 | Prosperitea | San Diego, CA | brand IG post of 2026-11-29 | first line only: "Hope everyone had a wonderful Thanksgiving break!" |
| 14a380bac1f7 | 2026-12-02 | Event | Boston, MA | IG hashtag post of 2026-11-30 | first line only: "Matcha, networking, and meaningful connections!" |
| 11871951a0da | 2026-12-02 | TO:ME Cafe (Matcha Bar Pop Up) | Charlotte, NC | brand IG post of 2026-12-01 | first line only: "Plan on studying tomorrow and need the extra caffeine?" |
| 50229775e761 | 2026-12-03 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "Seven pours. Six seats. One slow morning. We hope to see you" |
| 4a282eecc86f | 2026-12-03 | Thaiyo Cafe | San Diego, CA | IG hashtag post of 2026-11-30 | first line only: "(ironically) tried their non-matcha options & they were soo " |
| d273888ab419 | 2026-12-03 | Event | Fort Lauderdale, FL | IG hashtag post of 2026-11-30 | first line only: "December is looking festive at Eden On Wheels" |
| d55d9efdca5a | 2026-12-03 | Prosperitea | San Diego, CA | brand IG post of 2026-11-29 | first line only: "Hope everyone had a wonderful Thanksgiving break!" |
| fe4893d609ce | 2026-12-03 | Latte Syndrome | Oakland, CA | series | series record says the post listed the dates; caption not stored |
| 8d0a55b26415 | 2026-12-03 | Handmade | Houston, TX | IG hashtag post of 2026-11-30 | first line only: "December Wagashi & Tea Mini Workshop" |
| 1d87cebddf14 | 2026-12-04 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| 59ccd331678b | 2026-12-04 | Humble Matcha | Houston, TX | IG hashtag post of 2026-11-29 | first line only: "the girls have been showing up and out for this matcha we lo" |
| a7d277728a0f | 2026-12-04 | Studio | Houston, TX | IG hashtag post of 2026-11-30 | first line only: "In case you’re having a little trouble finding us, this is h" |
| eb6126b28194 | 2026-12-04 | Matchatok | Houston, TX | IG hashtag post of 2026-11-30 | first line only: "your morning matcha is calling .. she said get up & head ove" |
| 1a6a7380b14a | 2026-12-04 | Solidays | Washington DC, DC | IG hashtag post of 2026-11-30 | first line only: "Did someone say solidays and matcha?" |
| 9a4e19f85a01 | 2026-12-04 | Prosperitea | San Diego, CA | brand IG post of 2026-11-29 | first line only: "Hope everyone had a wonderful Thanksgiving break!" |
| 25d9142b97ad | 2026-12-04 | 333Matcha | Dallas, TX | brand IG post of 2026-11-16 | first line only: "a little holiday magic with 333" |
| ea972d231467 | 2026-12-04 | Glendora | Glendora, CA | IG hashtag post of 2026-11-30 | first line only: "In honor of our next mom & daughter pop-up this Friday, here" |
| 00473f9fb889 | 2026-12-05 | Staykyuurious | Detroit, MI | IG hashtag post of 2026-11-22 | first line only: "Mariah has officially defrosted… and Kyuu is next. Christmas" |
| 40925f965df3 | 2026-12-05 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| 5c1c93bd13bd | 2026-12-05 | Shinju Sushi | Chicago, IL | IG hashtag post of 2026-11-29 | first line only: "A MATCHA MOMENT IS WAITING FOR YOU." |
| 7ba5f4e0ada5 | 2026-12-05 | Capricorn Cafe | Dallas, TX | IG hashtag post of 2026-11-23 | first line only: "Pop-Up Mini Vlog!" |
| 804589d44554 | 2026-12-05 | Ahry Matcha | Houston, TX | IG hashtag post of 2026-11-23 | first line only: "Our first farmers market at oldkatyfarmersmarket !" |
| df757feb1aa3 | 2026-12-05 | Vintagemarket | San Diego, CA | IG hashtag post of 2026-11-28 | first line only: "6 spots you WILL become obsessed with" |
| 6c7c144d3ce4 | 2026-12-05 | Matcha House | Chandler, AZ | IG hashtag post of 2026-12-01 | first line only: "Matcha House is popping up all weekend! Come sip, shop, and " |
| 0f3ead32847a | 2026-12-05 | Smiski | Gainesville, GA | IG hashtag post of 2026-11-30 | first line only: "GAINESVILLE POP-UP" |
| 5c8851ad1635 | 2026-12-05 | 333Matcha | Dallas, TX | brand IG post of 2026-11-16 | first line only: "a little holiday magic with 333" |
| ebb6255487c0 | 2026-12-05 | Matcha Amor | Fairfield, CT | brand IG post of 2026-11-10 | first line only: "A new shade of tea is coming to Matcha Amor." |
| 67ea4b0c9969 | 2026-12-05 | Ritual Grounds | St. Petersburg, FL | brand IG post of 2026-11-02 | first line only: "Well slap a sleigh on a gator, ‘cuz SPOOKY ISLAND MARKET is " |
| afa1f70c3e03 | 2026-12-06 | Daily Dosa Cafe Matcha Pop-Up | Columbus, OH | brand IG post of 2026-11-28 | first line only: "Hi beautiful people! We are back for the month of December w" |
| f1797914ddac | 2026-12-06 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| 36da29340b9f | 2026-12-06 | Designerperfumeshut | Houston, TX | IG hashtag post of 2026-11-23 | first line only: "SIPS, SWEETS & SCENTS - A POP-UP AT DESIGNER PERFUMES HUT!" |
| 9c596b6663f7 | 2026-12-06 | Matcha LUV | West Des Moines, IA | brand IG post of 2026-11-02 | first line only: "OUR NOVEMBER MATCHA MENU IS HERE!" |
| 3b8f8146e5e8 | 2026-12-06 | Matcha House | Chandler, AZ | IG hashtag post of 2026-12-01 | first line only: "Matcha House is popping up all weekend! Come sip, shop, and " |
| a0a457bb5012 | 2026-12-06 | Uncertified Cafe | Brooklyn, NY | IG hashtag post of 2026-11-30 | first line only: "The Brooklyn Coquito Matcha is exactly what you need to put " |
| b5118a9f017b | 2026-12-06 | Portland Matcha & Coffee | Portland, OR | series of 2026-11-19 | series record says the post listed the dates; caption not stored |
| 9a3d6fc5d3b1 | 2026-12-06 | Matcha Bae / Matcha Cafe Jakarta | Hampton, VA | IG hashtag post of 2026-11-30 | first line only: "A sign to visit Matcha Bae in Hampton, GS!" |
| a6a0cb74e30b | 2026-12-06 | Shōgun Matcha | Atlanta, GA | IG hashtag post of 2026-12-01 | first line only: "DECEMBER WITH SHŌGUN MATCHA. THE GOOD STUFF ISN’T OVER YET." |
| cb39f1890ec0 | 2026-12-06 | Shogun Matcha | Atlanta, GA | brand IG post of 2026-12-01 | first line only: "DECEMBER WITH SHŌGUN MATCHA. THE GOOD STUFF ISN’T OVER YET." |
| 6f2dc3028fab | 2026-12-06 | Shinju Sushi | Chicago, IL | IG hashtag post of 2026-11-29 | first line only: "A MATCHA MOMENT IS WAITING FOR YOU." |
| 28a4309980a4 | 2026-12-06 | 333Matcha | Dallas, TX | brand IG post of 2026-11-16 | first line only: "a little holiday magic with 333" |
| 73cfbbf6d91f | 2026-12-07 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "Snow crab with matcha mayo. Bluefin tuna and sotosake neat. " |
| e268104796b1 | 2026-12-07 | Sml Wrld Cafe | Detroit, MI | brand IG post of 2026-12-01 | first line only: "DETROIT HAVE YOU MISSED US?" |
| 74b460ad6a4f | 2026-12-08 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| 9afbb26f5e51 | 2026-12-09 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| e717674ec940 | 2026-12-09 | Celeste Matcha Haven | Washington, DC | brand IG post of 2026-12-01 | first line only: "Hello December" |
| bf42f04c153e | 2026-12-10 | More Than Matcha | Los Angeles, CA | brand IG post of 2026-11-14 | first line only: "Full results at the end" |
| a1e2ba83c7a4 | 2026-12-10 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "Seven pours. Six seats. One slow morning. We hope to see you" |
| 3dc79823194b | 2026-12-10 | Latte Syndrome | Oakland, CA | series | series record says the post listed the dates; caption not stored |
| 233bd8716f77 | 2026-12-11 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| 9b1ef9a82774 | 2026-12-11 | HerCafe | Kansas City, MO | brand IG post of 2026-11-13 | first line only: "menu for december" |
| fba31335bf0d | 2026-12-12 | Community | Brookline, MA | IG hashtag post of 2026-12-01 | first line only: "FIND YOUR FIT - FREE CLASSES DECEMBER 12" |
| 0cf0f4854c8c | 2026-12-12 | Matchatok | San Francisco, CA | IG hashtag post of 2026-11-29 | first line only: "a veryyy quick glimpse into prepping for matcha pop-up weeke" |
| 5af3dba4915c | 2026-12-12 | Cafe 86 | Seattle, WA | brand IG post of 2026-12-01 | first line only: "Only TWO days left to catch us at the Edmonds Holiday Market"; city fixed to Edmonds |
| 45b499260876 | 2026-12-12 | Event | Fort Lauderdale, FL | IG hashtag post of 2026-11-30 | first line only: "December is looking festive at Eden On Wheels" |
| 6b2e645ce7fd | 2026-12-12 | Sistahs’Sweets Cupcakes🧁 | Baltimore, MD | brand IG post of 2026-10-29 | first line only: "2nd LOCATION?!" |
| 735759b2f3bd | 2026-12-12 | Just a Sip | Jersey City, NJ | brand IG post of 2026-12-01 | first line only: "December plans are here! We’re wrapping up the year with the" |
| f20b78aaf1b3 | 2026-12-12 | Handmade | Houston, TX | IG hashtag post of 2026-11-30 | first line only: "December Wagashi & Tea Mini Workshop" |
| 5e5092c8ecf8 | 2026-12-13 | Alma Matcha | Fort Lauderdale, FL | brand IG post of 2026-11-24 | first line only: "12 days. 12 reasons to come together" |
| b90b2726088e | 2026-12-13 | Portland Matcha & Coffee | Portland, OR | series of 2026-11-19 | series record says the post listed the dates; caption not stored |
| 31d81d07a88b | 2026-12-13 | Shogun Matcha | Atlanta, GA | brand IG post of 2026-12-01 | first line only: "DECEMBER WITH SHŌGUN MATCHA. THE GOOD STUFF ISN’T OVER YET." |
| 82eab4743937 | 2026-12-13 | Shōgun Matcha | Atlanta, GA | IG hashtag post of 2026-12-01 | first line only: "DECEMBER WITH SHŌGUN MATCHA. THE GOOD STUFF ISN’T OVER YET." |
| ddc69ea15f3d | 2026-12-13 | After School Coffee House | Arlington, VA | brand IG post of 2026-11-28 | first line only: "In celebration of Jones Road Beauty’s arrival in Washington,"; city fixed to Washington |
| 1a8b5eafbbf8 | 2026-12-13 | Celeste Matcha Haven | Washington, DC | brand IG post of 2026-12-01 | first line only: "Hello December" |
| 063bcac3a583 | 2026-12-13 | Just a Sip | Jersey City, NJ | brand IG post of 2026-12-01 | first line only: "December plans are here! We’re wrapping up the year with the" |
| d1d4a86fe418 | 2026-12-17 | Latte Syndrome | Oakland, CA | series | series record says the post listed the dates; caption not stored |
| df09bcecd4c0 | 2026-12-19 | Matchatok | San Francisco, CA | IG hashtag post of 2026-11-29 | first line only: "a veryyy quick glimpse into prepping for matcha pop-up weeke" |
| 56cd8acce536 | 2026-12-19 | Jetsetpilates Rivermark | San Francisco, CA | IG hashtag post of 2026-12-01 | first line only: "december" |
| 133dbd437262 | 2026-12-19 | Cafe 86 | Seattle, WA | brand IG post of 2026-12-01 | first line only: "Only TWO days left to catch us at the Edmonds Holiday Market"; city fixed to Edmonds |
| 0d0a845b0a26 | 2026-12-19 | Shōgun Matcha | Atlanta, GA | IG hashtag post of 2026-12-01 | first line only: "DECEMBER WITH SHŌGUN MATCHA. THE GOOD STUFF ISN’T OVER YET." |
| 35f16eeada50 | 2026-12-19 | Shogun Matcha | Atlanta, GA | brand IG post of 2026-12-01 | first line only: "DECEMBER WITH SHŌGUN MATCHA. THE GOOD STUFF ISN’T OVER YET." |
| 50eb0736bdef | 2026-12-20 | Uncertified Cafe | Brooklyn, NY | IG hashtag post of 2026-11-30 | first line only: "The Brooklyn Coquito Matcha is exactly what you need to put " |
| 088b19048bf8 | 2026-12-22 | Joon (Persian matcha and coffee) | Miami, FL | brand IG post of 2026-11-27 | first line only: "One of each, please. it’s the holidays." |
| ce2fa30d7858 | 2026-12-27 | More Than Matcha | Los Angeles, CA | brand IG post of 2026-11-27 | first line only: "RUN, don’t walk!!!" |
| 10f5f45423ee | 2026-12-31 | Isshiki Matcha | New York, NY | brand IG post of 2026-11-17 | first line only: "a little unexpected, a little indulgent" |

### Remaining risk

- **The 81 unchecked rows** (30% of what stays upcoming) are the open risk; 34 are hashtag posts with a hashtag word for a brand. If Steven wants only checked events on the map now, dropping these 81 ids is one more overrides pass; this rung did not, by its rule (never drop what could not be checked).
- **Kept web events were checked for the day only, and the city where the page gives one.** A JSON-LD time zone or a ticket listing's door time can still differ from the stall's hours; Eventbrite listings for classes ("Pilates & Matcha", "Matcha Making Workshop") were kept as matcha events, as the quality rule (`ingest/lib/quality.js`) keeps them.
- **New rows keep coming through the same paths** until causes 2 to 9 are fixed in code. The overrides hold the ids dropped here (and the eight series blocks), not the next run's new ids. Re-run this audit after the validation gate lands: `accuracy-ledger-2026-12-01.json` in the shared notes folder has the method's verdict for every id.
- **Bounded runs kept as backed:** Caribe & Co at the SoWa Christmas Market (Nov 20 to Dec 27, Tuesday to Sunday, from its own posts), Glimpse Matcha's Pearl District storefront (Nov 13 to Dec 31, Thursday to Sunday), More Than Matcha x GATO at Westfield Century City (Nov 21 to Dec 27). Each date falls inside a run the source prints with both ends; if Steven reads "prints that date" strictly, these 16 rows are the next to go.

## Rung 2, 2026-12-01: the 81 unchecked rows and the rows the gate holds

Contract (command center, 2026-12-01): a hand-checked event is recorded in `data/overrides.json` as `{"<id>": {"validated_by": "caption" | "finder" | "manual", "validated_from": "<url that prints the date>", "why": "..."}}`, only where that source prints this exact date and place; validation-gate applies it in the writer as it applies drops.

Where captions were looked for: `data/review/*.json` notes, `data/watchlist.json` `recent` (80 characters a post), and the main checkout's `.cache`. The Graph answers are not cached there: `ingest/adapters/instagram-graph.js` calls Graph with plain `fetch`, not the caching fetcher, and `watch.log`, `daily.log` and `social-seen.json` carry no caption text. So no caption beyond rung 1's could be read. What was tried instead, with the project fetcher: the ma.to venue page of every brand behind an unchecked or held row (24 handles: 4 exist, 20 answer 404), and the brand or host sites named in the data (almamatcha.com, isshikimatcha.com, montclairflea.com, Matcha LUV's Marketspread page; all draw their events by script or print none).

Results:

| | rows | ids |
|---|---|---|
| validated, `finder` | 1 | ddc69ea15f3d After School Coffee House, Dec 13, 12 to 2 PM: ma.to prints Jones Road Grand Opening at 3207 M St NW, Washington (entry carries the rung 1 city fix too) |
| validated, `caption` | 1 | 6b3b94dd29a8 (held as "hashtag post with no printed place"): the caption's first line prints both, "We are back on December 5th at solidcore The Woodlands" |
| dropped, date not on the source | 1 | 6b2e645ce7fd Sistahs'Sweets Dec 12: its finder (ma.to/venue/sistahsweets) says "No dates announced"; the Oct 29 post is "2nd LOCATION?!", a cupcake shop's second shop |
| still unchecked | 79 | 50 held by the gate, 29 published by it (see cause 12) |

Held rows I kept in rung 1 but did not validate (the source does not print this exact date and place for this row, or the row repeats a finder row that is already published, which would put the same afternoon on the map twice):
- 06fdf68f4174, efbff45b52b5 (the 2 "relative day" search finds, madewithmax and theclubinspired): the same Orlando afternoon as Eventbrite 899e8d13e316 and ma.to dcff41e4fa74, both published.
- 56fe399aee68, a3bd563439ef, b5f59baa4a46 (San Diego matcha market, brands "Friends' Matcha", "Matcha Market", "Market Studios"): the market is published as 10d8b6b680e2 (Thaiyo & Friends); these posts print no place.
- 010bb3a38a8b ("Yelp"), 431237426a40 ("Wynwood"): MatchaFest Miami, published as b0cea107b5c1. 277b1a8e75d7 Kei Coffee & Matcha at MatchaFest: the caption names the vendor, matchafest.com the day; no one source prints both.
- ce790cd97ec8 (Pistachio's, POST Houston Dec 14): Do713's row 25dabbe77179 is published.
- ba6a39aa0664 (Jetset Pilates Rivermark 12/12): the caption prints the day, no place.
- The 4 GATO x More Than Matcha series Saturdays (held as series projections): Westfield prints the holiday village run, Nov 21 to Dec 27, not these dates. Its Dec 27 row 0d4f9752d35d is published.
- The 12 Alma Matcha rows (one Nov 24 post over Dec 1 to 13): still unreadable; Luma prints two of the days as their own events (Alma Matcha After Hours Vinyl Bar, Dec 4; Alma Matcha Motor Co., Dec 13), both published as Luma rows. Left held.
- The 2 series projections in the gate's first count (one projected Howdy Y'all date and one Nicho's date) are gone: rung 1's `series:<id>` drops removed their series. The gate now holds the 5 listed-date series rows instead (latte_syndrome at Me Va Con, Dec 3, 10, 17; Portland Matcha & Coffee, Pearl District Sundays, Dec 6, 13): each record says its post listed those dates, but the post cannot be read, so they stay unchecked and held.

Seattle newsletter (76 rows) and KQED (12 rows): settled in rung 1. Every row came from an open-ended `series.json` record, the source prints no date, all are dropped and the four series are blocked; nothing to re-run.

Numbers after rung 2 (418 audited): kept 191 (`finder` 148, `caption` 43), dropped 148, unchecked 79. On the gate's dry run over main's events.json (2026-12-01T23:11Z) with these overrides: 273 upcoming, 208 published (130 finder, 76 caption, 2 manual), 65 held (39 hashtag no printed date, 12 Alma range, 9 series projections (GATO 4, latte_syndrome 3, portland-matcha 2), 3 hashtag no place, 2 relative day).

### New systemic causes

**12. The gate publishes every brand post as `caption` without reading a date in it.** `legacyValidation` (validate.js on claude/validation-gate-588654) applies `descriptionDates` only to `hashtag:` and post-site prefixes; a source's own post falls through to `if (post) return makeValidation("caption", url)`. In rung 1, 29 brand-post rows were wrong in ways the stored text shows (recipe measures, sales, giveaways, menu deadlines, another stop's venue), and all would have passed this line. Of the 79 still unchecked, these 29 are published by it with nothing that prints their date: 5812ac0a3f6c, bf42f04c153e, ce2fa30d7858 (More Than Matcha), a71bba436c86, 088b19048bf8 (Joon), d8cdcfbe7816, d55d9efdca5a, 9a4e19f85a01 (Prosperitea), 25d9142b97ad, 5c8851ad1635, 28a4309980a4 (333 Matcha), ebb6255487c0 (Matcha Amor, venue "Blue"), 67ea4b0c9969 (Ritual Grounds), afa1f70c3e03 (Daily Dosa), 9c596b6663f7 (Matcha LUV, "OUR NOVEMBER MATCHA MENU IS HERE!"), 9b1ef9a82774 (HerCafe "menu for december"), fba31335bf0d ("Community", Qi Studio free classes), 5af3dba4915c, 133dbd437262 (Cafe 86, Edmonds), 735759b2f3bd, 063bcac3a583 (Just a Sip, Montclair Flea), 10f5f45423ee (Isshiki, Togyushi), 11871951a0da (TO:ME Cafe, "studying tomorrow"), cb39f1890ec0, 31d81d07a88b, 35f16eeada50 (Shōgun, the multi-stop post of cause 2), e268104796b1 (sml wrld, Shinola), e717674ec940, 1a8b5eafbbf8 (Celeste at "Chanel", the multi-stop post of cause 2). The fix: hold a brand post as a hashtag post is held (its stored text must print the day), until the caption is stored with the event (cause 9).

**13. A hand validation in `data/overrides.json` did not reach the gate's dry run.** `tools/validation-report.js` on the gate branch (fe6c5f0e8 plus its uncommitted edits, run read-only on a copy of main's data with this branch's overrides) still holds 6b3b94dd29a8 although its override carries `validated_by: "caption"` and a `validated_from`; the uncommitted `gateEvents(events, { now, overrides })` in write.js suggests the report script does not pass the overrides yet. Worth a check when the contract lands.

## Rung 3, 2026-12-02: quality pass on what is published

Brief (command center): every published `finder` and `caption` row must be a matcha pop-up (not a class, brunch, tasting menu or networking event), with the right city, venue, date and time, and not a duplicate of another published row for the same brand, day and place. Each finder page was the copy read in rung 1 (project fetcher); its JSON-LD name, start and end, street, locality and description were compared with the row. "Pop-up" was read as: a matcha seller serving whoever walks up (a stall, a market or fair with a matcha vendor, a cafe pop-up, a festival). A ticketed class or workshop (matcha making, tastings and tea ceremonies included), a fitness class with matcha after it, and a brunch, game night, speed dating, worship night or networking meetup where matcha is one of the drinks are not pop-ups.

| | rows | dropped | city fixed | kept |
|---|---|---|---|---|
| `finder` | 148 | 93 | 5 | 55 |
| `caption` | 43 | 9 | 0 | 34 |
| all | 191 | 102 | 5 | 89 |

Dropped, by cause (each id's line in `data/overrides.json` names the row and quotes its page):

| cause | rows |
|---|---|
| class or workshop (matcha making, latte art, cultivars, candle making, pottery, tasting, tea ceremony, crafting) | 40 |
| fitness class with matcha after it (pilates, yoga, sculpt, barre, run club) | 30 |
| social, brunch, game-night, worship or networking event | 14 |
| duplicate of a published row (same brand, day and place) | 16 |
| not open to the public (UNCG students only; an invitation-only creator evening) | 2 |

City fixes: amatō at Maynard Crossing, Dec 4, 5, 6 (Raleigh to Cary, 1283 NW Maynard Rd); Mellobun at Ever After Wine Bar, Dec 5 (Sacramento to Elk Grove, 9639 E Stockton Blvd); Celeste at Faherty Mosaic, Dec 6 (Washington, VA to Fairfax, 2905 District Ave).

Duplicates dropped, keeping the finder row: Dream Tea at Cobble Hill Dec 5 (two rows from one Eventbrite page), Celeste Dec 5 and Dec 6 (Instagram rows of the ma.to rows), Mellobun Dec 5, Dallas Matcha Club Dec 6 (Instagram row of the Luma row), After School Coffee House Dec 11 (two ma.to rows for one opening), Muracha at Bella Cucina Dec 12 (its product page and its Eventbrite listing), Mochi & Matcha Fest Dec 5 (ma.to and Allevents), MatchaFest Miami Dec 12 (two hashtag rows with the brands "Yelp" and "Wynwood"), The Anime Edit Con Dec 6 (three Instagram rows of the ma.to row), and the San Diego matcha market Dec 6 (three hashtag rows of the Thaiyo & Friends row).

Caption rows re-checked: each quoted line dates its row and names its stop, and none is a past event or another stop's date. Two remarks. The 11 SoWa (Caribe & Co, Nov 20 to Dec 27) and Glimpse Matcha (Nov 13 to Dec 31) rows rest on a printed run, not this exact date; the gate's new rule (a printed date kept in `validated_quote`) will likely hold them, which is the strict reading. Caribe's own post puts it in Providence 9 AM to 1 PM on Dec 5 (cd0e6b0e4240), while the SoWa run row has it in Boston 11 AM to 4 PM that day (9f4c1daa3f3f); both are kept, as the stall can be staffed, but it is the one same-day conflict left. Rocky's Matcha Dec 4 and 5 carries the venue "Bond St"; the caption names only "Sky High Market" (skyhighfarmgoods), so the venue word is the extractor's, not the post's.

Not changed, for the code (overrides can drop, fix a city or validate; they cannot set a time):
- 28 finder rows were stored all-day at midnight while the finder's JSON-LD prints a start time; 4 of them are still published: 307c4fc83a42 Japan House Mottainai Bazaar (11 AM), c49ef320b364 Muracha at Bella Cucina (11 AM), 1a0db8889222 Chelsea New Year Pop-Up Shop (1 PM), c63cc78bbb0c Flavor & Flow Coffee & Matcha Fest (noon).
- 4 Dream Tea NYC Eventbrite rows end when they start (e9404d7e248f Columbus Circle, JSON-LD 11 AM to 1 PM; 0d840c84643f Fort Greene, 9 AM to 4 PM; b66a73e2858b Cobble Hill, 11 AM to 6 PM; 43aeff9a1f1a Time Out Market, 11 AM to 6 PM).

### New systemic causes

**14. The finder adapters publish classes, fitness sessions and social events as pop-ups (83 of 148 finder rows).** `ingest/lib/quality.js` `judge` keeps a listing that names matcha as its point; "Pilates & Matcha", "Matcha Making Class", "Matcha & Mahjong" and "Matcha Mornings - Founder + Investor Meetup" all do. By source: Eventbrite 46 of its 59 rows, ma.to 17 of 42, Allevents 11 of 17 (with happeningnext.com), Meetup 2 of 2, Luma 1, Do713 1, Littlefoot's own page 2, Instagram rows a finder backed 3. The fix, in the finder readers or the gate: a listing whose title or description says class, workshop, lesson, "learn", "101", course, tasting, ceremony, pilates, yoga, sculpt, barre, mat, run club, brunch, mahjong, speed dating, worship, networking, meetup (as a networking word) or "students only"/"invite" is not a pop-up, unless a matcha vendor is also named as serving the public (a market's vendor line).

**15. One event comes in from several sources and is kept once per source (16 duplicates).** `eventId` hashes `source_id` with the day and place, so the same stall read from ma.to, Instagram and a hashtag post (or Eventbrite and Allevents) is several rows. The fix: before publishing, merge rows of one day whose venue, street or brand match, keeping the finder row and its times.

**16. Eventbrite rows lose their time.** 28 rows were stored all-day though the event's JSON-LD prints `startDate` with a time, and 4 rows end at their start time; both look like the listing-card or organizer-page path (date only, or start copied to end) rather than the event page's own JSON-LD. The fix: read `startDate`/`endDate` from the event page whenever a row comes from an Eventbrite listing.

**17. More of cause 7 (ma.to city is the metro):** Maynard Crossing in Cary filed under Raleigh, Ever After Wine Bar in Elk Grove under Sacramento, Faherty Mosaic in Fairfax under "Washington, VA". Every ma.to row whose `streetAddress` ends in a different city than `addressLocality` has this fault.

## Rung 4, 2026-12-02: held posts against the finders

The held set was rebuilt with validation-gate's current rules (`legacyValidation` at 6a4e8a387, which holds a brand post whose kept text prints no date) over main's `data/events.json` of 2026-12-02T01:31Z plus the holds in main's `data/review/2026-12-02.json`, after this file's drops: 98 upcoming rows held, 40 brand posts with no printed date, 44 hashtag posts with no printed date, 2 hashtag posts with no place, and the 12 Alma Matcha range rows. (The command center's count of 63 was an earlier snapshot; new posts have come in since.)

Each held row was compared with every published row of the same day and state, and each brand's ma.to venue page was read (29 handles over rungs 2 and 4; ma.to has a page for 5: amatō, After School Coffee House, Celeste, Sistahs'Sweets, Isshiki). Eventbrite and Luma were not searched: Eventbrite's search pages are script-drawn and rate-limited for this fetcher, and Luma has no public search; a brand's own Eventbrite or Luma page was used where the data names one.

| | rows | ids |
|---|---|---|
| released, `finder` | 2 | 7676a9caec8e amatō at Nail Serenity, Dec 3 (ma.to event page: 11 AM to 2 PM, 1000 Darrington Dr #100, Cary); b0cea107b5c1 MatchaFest Miami, Dec 12 (matchafest.com: "Saturday, December 12 at Wynwood Marketplace") |
| released, `caption` | 3 | 28639a3a7b71, be4f4dd698bf, 3ae7232959b7 The Matcha Edit at Feria Clandestina, Dec 3, 4, 5 (the caption prints "December 3–5 ... at the Gold Dust Hotel") |
| dropped as duplicate | 4 | ce2fa30d7858 More Than Matcha Dec 27 (published as 0d4f9752d35d at Westfield Century City); a6a0cb74e30b, 82eab4743937, 0d0a845b0a26 (the hashtag copies of Shōgun's own Dec 6, 13, 19 rows) |
| dropped, other | 3 | edbfbfe7c201 Caribe & Co Dec 11 (the post now says "December 5 & 12"); 061ae5160d62 a MatchaFest giveaway post on Dec 6 (the festival is Dec 12); 1a58875b5057 "UPPER HUTT, you're first!" (Upper Hutt, Wellington, New Zealand, filed as Wellington, Florida) |
| still held | 72 + 12 | no finder prints them; the 12 Alma Matcha range rows unchanged |

No held row matched a published finder row for the same brand, day and place except the five dropped above. Remarks on the still-held: Saint Cloud Matcha Dec 5 (d28febee0b1f) prints "this Saturday" with an address in a Dec 1 post, a relative day, so it stays held by the rule; the 11 SoWa and Glimpse range rows stay held as ranges; Bblsociety SATX's five December rows (40f93dad2026 and four more, "Our December pop-up schedule is here!") are filed in Austin while the handle says San Antonio (SATX).

### Time fixes, waiting for validation-gate's time overrides

Validation-gate's time-override contract had not landed at this rung (its branch is at 6a4e8a387). These are the start and end each finder page prints in its event JSON-LD, ready to apply by id (`validated_from` is the page):

| id | row | stored | start | end | validated_from |
|---|---|---|---|---|---|
| 307c4fc83a42 | Japan House Mottainai Bazaar & Matcha Café | all day Dec 5 | 2026-12-05T11:00:00-06:00 | 2026-12-05T12:00:00-06:00 | https://www.eventbrite.com/e/japan-house-mottainai-bazaar-matcha-cafe-tickets-2005045445903 |
| c49ef320b364 | Muracha Matcha Pop-Up at Bella Cucina | all day Dec 12 | 2026-12-12T11:00:00-05:00 | 2026-12-12T14:00:00-05:00 | https://www.eventbrite.com/e/muracha-matcha-pop-up-saturday-december-12th-2026-tickets-2005395021493 |
| 1a0db8889222 | Chelsea New Year Pop-Up Shop | all day Dec 27 | 2026-12-27T13:00:00-05:00 | 2026-12-27T19:00:00-05:00 | https://www.eventbrite.com/e/chelsea-new-year-pop-up-shop-matcha-tasting-treats-local-makers-tickets-2004774934797 |
| c63cc78bbb0c | Flavor & Flow: The Remix / Coffee & Matcha Fest | all day 2027-08-14 | 2027-08-14T12:00:00-04:00 | 2027-08-14T17:00:00-04:00 | https://www.eventbrite.com/e/flavor-flow-the-remix-coffee-matcha-fest-tickets-1999705740701 |
| e9404d7e248f | Dream Tea NYC, Columbus Circle Holiday Market | 11 AM to 11 AM | 2026-12-03T11:00:00-05:00 | 2026-12-03T13:00:00-05:00 | https://www.eventbrite.com/e/dream-tea-nyc-in-columbus-circle-holiday-market-tickets-2004635604055 |
| 0d840c84643f | Dream Tea NYC in Fort Greene | 9 AM to 9 AM | 2026-12-05T09:00:00-05:00 | 2026-12-05T16:00:00-05:00 | https://www.eventbrite.com/e/dream-tea-nyc-in-fort-greene-tickets-2004635237960 |
| b66a73e2858b | Dream Tea NYC in Cobble Hill (Dec 5 of Dec 5-6, "11 AM-6 PM") | 11 AM to 11 AM | 2026-12-05T11:00:00-05:00 | 2026-12-05T18:00:00-05:00 | https://www.eventbrite.com/e/dream-tea-nyc-in-cobble-hill-brooklyn-tickets-2004635239966 |
| 43aeff9a1f1a | Dream Tea NYC at Time Out Market (Dec 14 of Dec 14-20, "11 AM-6 PM") | 11 AM to 11 AM | 2026-12-14T11:00:00-05:00 | 2026-12-14T18:00:00-05:00 | https://www.eventbrite.com/e/dream-tea-nyc-at-timeout-market-dumbo-tickets-2004635514788 |

### New systemic causes

**18. An edited caption leaves the old date on the map.** Caribe & Co changed "December 5 & 11" to "December 5 & 12" on post DgF6azFoRBd; the stored Dec 11 row (edbfbfe7c201) stayed, and the re-read description now prints a date the row does not have. When a post is read again, a row from it whose day the new text no longer prints should go (validation-gate).

**19. A printed range does not validate its days.** `descriptionDates` skips dates that come from a range (`!d.range`), so "pouring matcha December 3–5" holds all three rows although the caption names them. A range of up to about a week with both ends printed is an explicit list of days (validation-gate).

**20. Hashtag rows get a US city that the post does not support.** The "huttvalley" post (Upper Hutt, New Zealand; its place "Brewtown Farmers Market") became Wellington, Florida, most likely from a "Wellington" in its text matched against US city names; the "bblsociety-satx" posts (SATX is San Antonio) became Austin. The exact path was not traced. A hashtag row's city should come from a printed address or the poster's own account record, and a post that names a place outside the US is not a US event (validation-gate, hashtags).

## Rung 5, 2026-12-02: time fixes written

The 8 time fixes of rung 4 are now in `data/overrides.json`, in the shape of validation-gate's time overrides (commit c124877be on claude/validation-gate-588654: `{"<id>": {"start", "end", "all_day": false, "why", "validated_from"}}`, applied by `write.js applyTimeOverrides` only with a why and an http(s) `validated_from`, and only when the end falls after the start): 307c4fc83a42, c49ef320b364, 1a0db8889222, c63cc78bbb0c (stored all day; the Eventbrite page prints a time) and e9404d7e248f, 0d840c84643f, b66a73e2858b, 43aeff9a1f1a (Dream Tea NYC rows that ended at their start). Run through that function on main's `data/events.json` of 2026-12-02, all 8 rows take the page's times. **They take effect when the gate ships**: until `applyTimeOverrides` is on main, the writer ignores these fields.

## Closing summary

**Audited.** 418 upcoming events (main's `data/events.json`, 2026-12-01), then the 191 that stayed published (rung 3) and the 98 the gate held on 2026-12-02 (rung 4). Every finder page was read with the project fetcher; no Instagram, Facebook or TikTok page was opened; captions came only from what the data stores.

**Where the 418 stand now** (by `data/overrides.json` on this branch):

| | events |
|---|---|
| kept, `validated_by: "finder"` | 56 |
| kept, `validated_by: "caption"` | 32 |
| kept, `ocr` or `manual` | 0 |
| dropped | 255 |
| unchecked or held (no stored text prints the day; the gate holds them until a fresh read of the post does) | 75 |

Two more drops fall outside the 418 (rows that arrived later: a MatchaFest giveaway post, and a New Zealand post filed in Florida). In all, this audit wrote 257 event drops, 8 `series:<id>` blocks, 11 city fixes, 6 hand validations and 8 time fixes.

**Dropped, by cause (the 255):**

| cause | events |
|---|---|
| series projection from a standing weekly schedule (Seattle newsletter 76, KQED 12, Central Matcha 5, HerCafe 3) | 96 |
| class or workshop | 40 |
| fitness class with matcha | 30 |
| social, brunch, game-night or networking event | 14 |
| duplicate of a published row | 20 |
| wrong place (another stop's venue, wrong city, wrong vendor match, wrong country) | 19 |
| not a pop-up post (sale, giveaway, menu deadline, a collaboration's last day) | 8 |
| recipe measure or rating read as a date | 7 |
| not a matcha pop-up (matcha only on a venue's regular menu) | 6 |
| old post re-dated into 2027 | 5 |
| date not on the source (moved listing, edited caption, a finder with no dates) | 5 |
| opening hours turned into events | 3 |
| not open to the public | 2 |

**Systemic causes and who fixed them** (as of 2026-12-02; "gate" is claude/validation-gate-588654, "brand-socials" is claude/brand-socials-6ffcb9):

| # | cause | fixed by |
|---|---|---|
| 1 | open-ended weekly series published as dates | gate: stored series dates count as projections and are held (0b9a7b375, 6a4e8a387); this file blocks the 8 series |
| 2 | a multi-stop post gives every date the first stop's venue | gate: each date takes its nearest place (bc3e5b88c) |
| 3 | recipe measures and ratings read as dates | gate (bc3e5b88c) |
| 4 | old posts re-dated (no post time; stale-year check from first_seen) | gate: year from the shortcode, stale check from the post (bc3e5b88c) |
| 5 | sales, giveaways and menu deadlines become events | gate (bc3e5b88c) |
| 6 | opening hours read as weekday dates | gate (bc3e5b88c) |
| 7, 17 | ma.to city is the metro, not the venue's town | brand-socials: ma.to town from the street line (4f8b915e4) |
| 8 | a moved listing keeps its old date | gate: an event page that no longer prints a held row's day removes it (bc3e5b88c) |
| 9 | events keep no caption text | gate: `source_text` kept with each event (6a4e8a387) |
| 10 | hashtag words as brands; hashtag copies of a brand's own row | duplicates: gate's cross-source fold (f183ddadd); the hashtag-word brand itself is still open |
| 11 | a foreign street read as a US city | open |
| 12 | brand posts published as `caption` without a printed date | gate (6a4e8a387) |
| 13 | hand validations not applied by the report | gate (6a4e8a387) |
| 14 | finders publish classes, fitness and social events | gate: one NOT_POPUP_WORDS list (8138dbf9b) |
| 15 | one event kept once per source | gate: fold same minute and street, keep the finder row (f183ddadd) |
| 16 | Eventbrite rows lose their times | brand-socials: times from the event page (4f8b915e4); the 8 rows here by time override (gate c124877be) |
| 18 | an edited caption leaves the old date | open (reported to the gate) |
| 19 | a printed range does not validate its days | open (reported to the gate) |
| 20 | hashtag rows get a US city the post does not support | open (reported to the gate) |

**For a person to review:**
- **The 84 class, fitness and social drops of rung 3** (40 classes and workshops, 30 fitness classes with matcha, 14 social, brunch or networking events). They follow the command center's definition of a pop-up (a matcha seller serving whoever walks up); Steven's earlier rule was that every matcha event shows. Each is its own `drop` entry whose `why` begins with "a ticketed class or workshop", "a fitness class" or "a social, brunch"; deleting those entries brings them back. Done on 2026-12-02 (Steven: classes count on their own day with a ticket marker): each of the 84 is now a hand kind, `{"kind": "class", "why"}`, with its why kept (data/KINDS.md, "The event kind class"); the 2 not-public rows stay dropped.
- **The 12 Alma Matcha rows** (one Nov 24 post, "12 days. 12 reasons to come together", spread over Dec 1 to 13 at The Atelier, Fort Lauderdale). Held as a range; Dec 12 is the one day missing, which fits a list of 12 dated events, and Luma prints two of them on their own (the Dec 4 vinyl bar and the Dec 13 Motor Co., both published). Only the post itself can say which days are real.
- **The 16 rows that rest on a printed run** rather than the exact day (Caribe & Co at the SoWa Christmas Market, Nov 20 to Dec 27; Glimpse Matcha's Pearl District storefront, Nov 13 to Dec 31; More Than Matcha x GATO at Westfield Century City, Nov 21 to Dec 27): kept in rung 1; the gate now holds most of them (a printed run is not this exact day), and a strict reading drops the rest.
