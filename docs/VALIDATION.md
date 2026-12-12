# Validation: what may be published

Owner rule (Steven, 2026-12-01): an event is published only when a public source prints its date. Never from a series projection or a hashtag sighting alone. Every event that is validated shows by default, unsure ones included.

Owner, 2026-12-03: "we need to fix that and revert whatever even if the pins dont show up we need them on the site and have pages". Since then the rule above decides the map's pins (`tools/slim-events.js`, `site/app.js`), the social outbox and the flyers only. Every other publisher (event, city, state, brand, world and weekend pages, feeds, sitemap, `site/data/events.json`) carries every event the junk rules keep, an unvalidated one written with its `hold` reason and `validated: false` and shown as unconfirmed (the `unsure` treatment: "Date not confirmed", STATUS:TENTATIVE). Never listed unvalidated: series projections and events not open to the public (`ingest/lib/validate.js` `gateEvents`, `neverListed`).

Code: `ingest/lib/validate.js` (the rules), `ingest/lib/extract.js` (where each date came from), `ingest/lib/pipeline.js` (sets the validation on every candidate), `ingest/lib/write.js` (the gate, the legacy rule), `ingest/lib/review.js` (review items). Tests: `test/validation.test.js`.

## The fields

The contract with the trust lane (2026-12-01):

| field | what |
|---|---|
| `validated_by` | exactly one of `caption`, `ocr`, `finder`, `manual`. **Absent means not validated.** |
| `validated_from` | the URL that prints the date: the post, the listing, the page or the cited source. Always set with `validated_by`. The `evidence` array keeps every URL as before. |
| `source_text` | the words the date was read from: the caption, page line or listing text around the date mention, at most 300 characters (`extract.js` textAround), kept on every event (validated or held) so a person or a later check can read what printed the date; null for a finder's structured date and for events stored before 2026-12-01 (accuracy-audit cause 9) |
| `validated_quote` | the date as printed ("Dec 6", "December 5th", "12/5") when the rules read it from text. Absent for a finder's structured date, an OCR reading, and events classified by the legacy rule (except a hashtag find, whose quote is its first caption line's date). |

How the two sides fit in `writeEvents` (since the merge of main, 2026-12-01): the gate runs first, so `data/events.json` holds only events with `validated_by` (an unvalidated upcoming one goes to `data/review/`); then the trust lane's `markValidated` writes `validated: true|false` on each, and `site/data/events.json` gets only `validated: true`. Its predicate also fails an `unsure` event and one with no venue or street even when `validated_by` is set, so a gated event can be in `data/events.json` with `validated: false`. A row that reaches the gate with neither `validated_by` nor a `hold` is classified there by the legacy rule below. Both sides carry `via` (the reader, the trust lane's field) unchanged.

The trust lane owns everything downstream: its `validated(event)` predicate, the `validated` flag, and every publisher (`tools/slim-events.js`, `gen-pages.js`, `gen-event-pages.js`, `gen-weekend.js`, `gen-feeds.js`, `tools/social/plan.js`). This side writes the three fields and keeps anything unvalidated out of `data/events.json`.

## The kinds

| kind | when | set by |
|---|---|---|
| `caption` | the brand's or a host's own post prints the date: a Graph read of the account, a pasted caption, a TikTok video title. A relative day ("this Saturday") counts here only because the post's own timestamp places it. A hashtag post counts only when its caption prints an explicit date and a place (a venue or a street). A post found by a web search (`instagram:`, `tiktok:` pseudo-sources) counts only with an explicit date (the snippet's post date is a search engine's). | default by source kind (pipeline) |
| `ocr` | the date read from the post image, only for a day in `raw.ocr.dates` (the dates that passed the OCR lane's checks); `validated_quote` is that date as the picture's row prints it | the ocr-menus lane (`ingest/lib/ocr.js` createPostOcr, commit 63caf55e3) sets `raw.validation = "ocr"`, `raw.ocr_text` (the picture's trusted lines) and `raw.ocr` (`dates`, `rows`) on a full-read Graph item whose caption names no date. The pipeline reads the caption and `raw.ocr_text` together for dates and place; card text (description, menu) stays the caption's, except that when the caption lists no drinks, the drinks the picture prints (`raw.ocr_menu`, lower case, at most 8 names of at most 40 characters; commit 70e41814e) become the event's `menu`. Another date of the same item is judged as the caption's if the caption names that day, and held otherwise ("date read from the picture without passing the OCR checks") |
| `finder` | an event finder or calendar prints it: ma.to, Luma, Eventbrite, Ticketmaster, DoStuff, Meetup, AllEvents, an ICS feed, a host's or brand's own schedule page (the website adapter, explicit dates only), a community calendar or markets reader (`markets:`, `feeds:`, `permits:`, `roundups:`), a brand's link page (`linktree:`, `beacons:`, `ownsites:`) | pseudo-source prefix (`FINDER_SITES`) or the source's adapter (mato, luma, eventbrite, ics, website, marketspread) |
| `manual` | hand-entered with a cited URL: a sweep or wave file in `data/review/`, a paste of a page that is not a post | review promote, the manual adapter |

An adapter may set `raw.validation` to one of the four. A new site reader with a new pseudo-source prefix must be added to `FINDER_SITES`, or its items are held.

### When a brand's or host's own web page is a finder

A page has no post date, so a relative word on it ("this weekend", "Saturday - Barton Creek Farmers Market") cannot be placed; before 2026-12-01 the website adapter read such lines against the day of the run and put Saiko, Big Wiss and Central Matcha on days nobody announced (docs/DISCOVERY-YIELD.md, "Accuracy fix"). Since capture commit 8e4980559 the adapter (`ingest/adapters/website.js`) keeps only page lines that print an explicit date (a month and day, or a numeric date) and sets `noRelative` on every item. The decision, in `validationFor`:

- an item from a website-adapter source is `finder` only when it carries `noRelative` and its date was read as printed (`date_from` "explicit"); without the flag it is held ("page item without the explicit-date reader's noRelative flag");
- any finder whose date was read from text as a relative word is held, whatever its post date (`relative day`);
- a finder's structured start (ma.to JSON-LD, Luma, Eventbrite, an ICS feed: `date_from` "hint") is the listing's own date.

`validated_quote` on a page finder is the line's date as printed ("Nov 28th"), so a person can check it against `validated_from`.

## What is held

A held candidate gets no validation fields and a `hold` reason. The writer never writes it to `data/events.json`; an upcoming one goes to today's review file (`data/review/<date>.json`) with `hold` set and `held: <reason> (id <event id>)` in its notes. Review promote never publishes an item with a hold, and `npm run review` lists held items with the unsure ones. A past unvalidated event is dropped with no review entry.

| reason | the case |
|---|---|
| series projection | a date made from a weekly rule (`data/series.json`). A series date publishes only when it merges into an event a source printed for that day. |
| relative day with no trusted post date | a page, a paste or a search snippet saying "this weekend". The extractor no longer places a relative day at all when the item has no `published_at` (before, it read it against the day of the run). |
| one post spread over days it does not name | a range of three days or more ("Dec 1-6", "Dec 1 - 12", and since 2026-12-05 the month on both ends: "Dec 19 - Dec 21", "Fri Dec 19 through Sun Dec 21", "Nov 30 - Dec 2"): it names a span, not each day a pop-up is there. Every form is read as one span: one row per day, each held, never two loose end days. A span of a week or less whose text says its hours hold each day ("daily", "each day", "every day", "both days", "all three days") names each day, and its days publish. Two days ("Dec 5-6", "Dec 5 - Dec 6") and lists ("Dec 5 & 12", "Dec 5, 12, 19") name each day and publish. |
| hashtag post with no printed date | a hashtag find whose date is a relative word |
| hashtag post with no printed place | a hashtag find with a date but no venue or street in its caption (a city from the tag or the account's home is not printed) |
| date read by the model | a day the model added that the rules did not read (`ingest/lib/llm.js`, off without a key) |
| no evidence URL | nothing to cite |
| pasted text of a social post | a caption pasted into data/inbox, `--paste` or a self-serve submission with an Instagram or TikTok link: it was not read from the post, so the trust lane's rule holds it (a pasted page that is not a post is `manual`) |
| no validator for this source | `bluesky:`, `mastodon:`, `reddit:`, `gnews:`, `yelpevents:`, or a crawler find with no finder behind it |

## Events stored before the gate (the legacy rule)

Captions are not stored, so an event written before `validated_by` existed cannot be re-read. `readEvents` classifies it from its stored fields on every read, until the writer stores the result (main's data is gated on its next run, with no migration step):

1. A date carrying a series record that the rules did not read from a dated post (`extracted_by` other than rule or llm): held as a series projection. Before the gate, series.js flagged a projected date "listed" once it had been written (on the next run it was a held event), and sweep files listed dates worked out from weekly schedules ("Tuesdays at Nakagawa" in a newsletter); the accuracy-audit lane found 96 such rows and none printed by its source. Since the gate, a series date counts as listed only when the held event on it is validated by a source of its own.
2. A hashtag find or a search-found post: `caption` only when its stored first caption line (`description`) prints a date that is this event's day (not a range day), and, for a hashtag find, a venue or street is on record. Otherwise held.
3. One post that made three or more all-day events on consecutive days: held as a range spread (Alma Matcha's reel `DgIjIFBuX9u` became Dec 1 to 13).
3b. A web-page reading from before the explicit-date fix (a website-adapter source whose stored URL is not a post or a finder host, or an `ownsites:`, `linktree:` or `beacons:` find): held as unproven. A stored event keeps no marker of whether its date was relative, so none is trusted; the daily run reads the page again and a line that prints the date comes back validated (a fresh reading of the same id replaces the held one). On 2026-12-01 this rule matched four upcoming events (Big Wiss Dec 5, Central Matcha Dec 5 twice and Dec 6), the same rows the capture lane had dropped in `data/overrides.json`; the accuracy-audit lane checks the rest by hand.
4. An event-site pseudo-source: `finder`. A hand entry (`extracted_by` manual or sweep) is named by what it cites: a post is `caption`, an event site (ma.to, Luma, Eventbrite, AllEvents, Meetup, Ticketmaster) or the brand's own website is `finder`, anything else (a newsletter, a news guide) is `manual`. A brand's or host's own post: `caption` only when its kept text (`source_text`, else the stored first caption line `description`) prints this event's day, with that date as `validated_quote`; otherwise held ("a stored post whose kept text prints no date for this day"). Before 2026-12-01 any post passed, and the accuracy-audit lane found 29 brand-post rows wrong in ways the stored text shows (cause 12). The hourly watch re-reads an account's latest posts (25 on a full read, 12 on a light one) on its cadence (12 to 24 hours for the Triangle and top-metro fast lane, longer for the rest), and a fresh read stores `source_text` and validates the post afresh, so a held brand post that does print its date comes back at its account's next read, as long as the post is still among the latest it reads. A `review:` find: `manual`. A source read by a finder adapter: `finder`.
5. Anything else: held.

## Hand validations

`data/overrides.json` (the accuracy-audit lane's file) validates an event a person checked: `{"<id>": {"validated_by": "caption"|"ocr"|"finder"|"manual", "validated_from": "<url>", "why": "..."}}`. The gate applies it the way the writer applies a drop: it sets `validated_by` and `validated_from` on that id and releases it from the held set (`validate.js handValidation`, `gateEvents`). Only the four words and an http(s) URL count; any other value or key in the entry is ignored, and an entry with `drop: true` still removes the event first. A held event already moved to the review folder is released by the id in its notes (`held: <reason> (id <id>)`) when review promote next reads it.

### Checked against the audit ledger (2026-12-01)

The accuracy-audit lane hand-checked 418 upcoming events (`accuracy-ledger-2026-12-01.json` in the session notes): 190 kept with a `validated_by`, 147 dropped, 81 unchecked. Against the gate on the same data (386 of the ledger ids present):

- kept rows: 160 agree, 9 agree that the event is validated but name another kind (a brand's post the audit confirmed on a finder), 12 are held by the gate: hashtag and search finds whose stored first caption line prints no date (8) and the four GATO x More Than Matcha series dates the audit confirmed on Westfield's holiday page. A stored event keeps no caption, so these come back only by hand validation.
- dropped rows the gate publishes: 35, none for a missing validation: wrong place (9), not a matcha pop-up (6), not a pop-up post (6), fractions read as dates (6), old posts re-dated (4), a date not on the source (3), opening hours (1). The audit's drops remove them; the code causes are rung 4.

`node tools/validation-report.js` prints what the gate keeps and holds on the current data, by kind and reason, applying the hand validations of `overrides.json` as the writer does (`--list` lists the held events; `--data <dir>` reads another data folder; `--write` writes the gated files).

## Merges

A fresh reading of the same page decides: if it no longer validates, the event loses its validation. A validation from another page stands when a fresh reading has none. A duplicate folded into another (`ingest/lib/dedupe.js`) and a review item merged into an event (`review.js mergeInto`) give their validation to a record that has none.

## Dates the extractor no longer invents (accuracy-audit causes, 2026-12-01)

The accuracy-audit lane traced its 147 drops to code causes (`docs/ACCURACY.md` on its branch). Each one closed here has a test in `test/validation.test.js` made from the text the audit quoted.

| cause | fix | where |
|---|---|---|
| 1. standing weekly schedules published as dated events (96) | a projected series date is never published; a stored date carrying a series record counts as a projection unless the rules read it from a post; a written projection no longer makes its date "listed" | `validate.js` legacyValidation, `series.js` seriesCandidates |
| 2. every date of a multi-stop post took the first stop (16) | with several dates and more than one place in the text, each date takes the place nearest to it (before or after, up to the neighbouring dates); a date with none takes the previous date's; one named place still serves every date. An "at Capitalized Words" venue now ends at a month or weekday word ("at Village District Dec 5" was "Village District Dec") | `extract.js` placesIn, placeNear |
| 3. recipe measures and ratings read as dates (7) | a numeric m/d followed by a unit (cup, tsp, oz, shot, stars) or "out of" is not a date; x/5 or x/10 after a rating word ("perfect matcha 4/5") is not; 1/2, 1/3, 2/3, 1/4, 3/4 and the eighths need a date context (a weekday, "on", "from", a time after) | `extract.js` notNumericDate |
| 4. old posts re-dated into 2027 (5) | a post with no timestamp takes its year from its shortcode's time (the upload time; it never places a relative day, since a scheduled post goes out hours later); the writer's stale-year check measures from that time, else from first seen | `extract.js` postTimeOf, `write.js` keepEvent |
| 5. sales, giveaways, menu deadlines as events (8) | a caption with a sale, a percent off, a giveaway, winners, a drink leaving the menu or a pre-order deadline, and no pop-up words, gives no event | `extract.js` notAnEventPost |
| 6. opening hours as events (3) | a weekday range ("Tuesday to Friday", "Wednesday-SAT") and a weekday right after "hours" are a schedule, never a date ("open Saturday" alone stays a date) | `extract.js` findDates |
| 8. a moved listing kept its old date (3) | an event page (Eventbrite /e/, ma.to /event/, a Luma event, Meetup, AllEvents) read this run that no longer prints a held row's day removes that row at once | `write.js` mergeEvents (stats.moved) |

Not closed here (other lanes' files): 7, ma.to's metro city (`ingest/lib/mato-city.js`); 10, hashtag words as brands and a brand's own post taken twice (`ingest/lib/hashtags.js`); 11, a foreign street read as a US city. Cause 9 (no caption kept) is helped by `validated_quote`, the date as printed; the stored rows of causes 2, 3, 4 and 8 from before these fixes cannot be told apart from their stored fields and are removed by the audit's drops.

## Not a pop-up: classes, fitness sessions and social events (accuracy-audit cause 14)

A finder or hand-entered listing (`validated_by` finder or manual) whose title says one of the words in `ingest/lib/quality.js` `NOT_POPUP_WORDS` (class, workshop, 101, lesson or course, making or crafting, tasting, tea ceremony, pilates, yoga, sculpt or barre, mat class, movement class, run club, brunch, mahjong, speed dating, networking, worship, students only, invitation only), or whose description does without naming matcha as the point, is held as "a class, fitness session or social event, not a pop-up (<word>)": its date is printed, but it is not a matcha seller serving whoever walks up. A class or social listing that names a vendor serving the public (a market, fair, bazaar, festival, stall, booth, a pop-up shop of makers) with matcha is a pop-up after all; a fitness session stays one even with a vendor market added. A post's caption is not judged by this list. A hand validation in `data/overrides.json` releases a held listing.

The list is one constant: whether classes belong on the map is the owner's call (with the command center on 2026-12-01); removing an entry publishes that kind of listing again. Against the audit's hand checks: it holds 76 of the rows the audit dropped as classes or social events and 0 of the rows it kept; the 6 class-like drops it misses carry no such word ("Bliss'd & Whisk'd", "Holiday Cookie Buffet") and stay dropped by hand. On 2026-12-01 it holds 74 upcoming rows.

## One event from several sources (accuracy-audit cause 15)

`eventId` hashes the source, so one stall read from ma.to, Instagram and a hashtag post was three rows (16 duplicates in the audit). `ingest/lib/dedupe.js` now folds, besides the old same-brand, same-city, same-venue rule:

- same brand and day, the same timed start to the minute, when the place texts cannot disagree (one prints only a street and the other only a venue name, one names no place, or the names match in one city): Celeste's "810 King St" and "Sephora Old Town Alexandria" at 10 AM, Mellobun's street row and its Ever After Wine Bar row at 9 AM;
- same brand and day, the same street number and name, in the same state: Dream Tea at "190 Court" (New York) and "190 Court St" (Brooklyn);
- same brand and day in another city of the same state when one row names no place: Dallas Matcha Club's city-only Dallas row and its Luma row at La Souq, Richardson;
- different brands only when one side is a venue's or organizer's own listing on an event site (the brand is the venue, or has no matcha word) or a hashtag find, on the same street and day: Muracha's pop-up and Bella Cucina's Eventbrite listing; the Mochi & Matcha Fest from ma.to and Allevents. Two matcha brands at one market stay two pop-ups.

The kept row is the validated one and, among those, the finder's (a richness bonus); it keeps its id, takes a timed start when it had none, and carries the other rows' evidence and posts. On 2026-12-01 this folds 16 upcoming rows (10 of the audit's 15 duplicate drops in the data; the others are the merge targets themselves, After School Coffee House's Arlington and Washington rows, which differ by the ma.to city fault of cause 7, and the Matcha Edit rows, which share neither a street nor a start with the ma.to row: the audit's drops remove them). `tools/validation-report.js` folds duplicates before the gate, as the writer does.

## Time overrides

`data/overrides.json` may also correct a stored event's time by id, the way a city override renames its city: `{"<id>": {"start": "2026-12-12T11:00:00-05:00", "end": "2026-12-12T14:00:00-05:00", "all_day": false, "why": "...", "validated_from": "<the page that prints the time>"}}`. `write.js applyTimeOverrides` applies it in `writeEvents` only with a `why` and an http(s) `validated_from`, and only to the fields the entry gives; a start that does not parse or an end at or before the start is ignored. The id stays the one stored. For the accuracy-audit lane's rows saved all-day although the finder prints a time (Japan House, Muracha, the Chelsea pop-up shop, Flavor & Flow) and the Dream Tea rows whose end equals their start.

## The place a post's picture prints

`raw.ocr_place` (ocr-menus lane, commit 0e43c17e9): the trusted line of a post's picture that prints a street, a grid address, a "City, ST 12345" line or an @/at/location: venue, set when the caption prints no street. `pipeline.js ocrPlaceHints` turns it into the extractor's place hints only when the caption read gives no venue and no street, and the text is read again; the caption's own place always wins. A hashtag post whose caption (or picture) prints its date then has a printed place, and leaves the "hashtag post with no printed place" hold. A time is never a venue ("at 5pm").

## Accounts that are not matcha pop-ups (2026-12-10)

On 2026-12-06 a pull of the next 14 days showed city pages carrying accounts that are not matcha pop-ups: Downtown Dallas, Inc. (7 dates, its weekly round-up of downtown events), SHE’S INVITED—Twin Cities Community (8 dates, no venue), JESSNAJEM | Australian Leather Studio (leather workshops, New York), Dog Moms of Los Angeles (Eventbrite), GLY Solutions and Bella Cucina (Atlanta), and rows titled "Matcha event" with no brand and no venue. Of 107 brands with a pop-up in the window, 39 had no matcha word in the name.

**Cause.** Two gaps in the junk rules of `ingest/lib/write.js` `keepEvent`: (1) any id in `data/sources.json` counted as the matcha signal itself ("a brand record"), but since 2026-12-02 the brand-socials lane (`tools/brand-socials.js`) adds watch-list accounts that have an event finder as sources of kind `venue` with the note "only its matcha events are kept", a filter that existed for the finder adapters (`needsMatchaFilter` in mato, eventbrite, linktree, ownsites) and never for the account's Graph posts; so every dated post of Downtown Dallas, Inc., Boxi Park, Pie or a run club became a pop-up. (2) A finder row needed matcha somewhere in title, description, venue or brand (`quality.js judge`), so a cookie class at "Matcha Boba House" and a storytelling night organized by "Dasher & Crank / Matcha Café" passed, and a listing with no venue and no organizer got the placeholder brand "Matcha event" (`ingest/lib/sites/common.js pseudoSource`).

**The rule** (`ingest/lib/popup-signal.js` `popupSignal`, applied in `keepEvent`, so a row that fails is never written and a stored one is cleaned at the next merge; it is not a hold, since a hold still lists the event on the pages as unconfirmed):

| source | published only when |
|---|---|
| a Graph post (`via` graph or graph-ocr) | a matcha word in the post text (the whole caption as read, stamped `signal: "text"` on the candidate in `pipeline.js`; on a stored row the kept text: title, description, `source_text`, menu), or in the account's name (brand, handle, the source record's brand and id, the watch-list name; letters squashed, so "MATCH \| A" counts) or its bio (`data/watchlist.json` `bio`, `data/sources.json` `about`), or the account is on `data/popup-allow.json` |
| a finder row (`via` in `validated.js` FINDER, or a pseudo-source id such as `eventbrite:`, `allevents:`, `meetup:`, `mato:`) | the same word in its title or description, and a venue or a street address. When the finder read a `data/sources.json` account's own calendar (Mira Matcha's "Craftmas Wonderland" on ma.to, Caffeine Depot's market dates), the account's name and bio count too, and a missing place is waived for such an account (whisk'd's "Holiday Studio Popup", enso matcha's site), since the map already lists a city-only event as "without a place yet". A listing site's organizer name is never the word, and the venue's name is not the listing's word. |
| any row whose brand is the finder placeholder ("Matcha event", "Matcha pop-up", empty) with no venue and no address | never |
| hashtag finds, mentions, direct messages, flyers, hand entries, sweeps, pastes, series rows | untouched: their own rules (the watch-list rule, the mention doors, the gate) |

The matcha words are the owner's list (matcha, 抹茶, whisk, tea, cha, as words) plus the kinds the finders already use (hojicha, genmaicha, usucha, koicha) and the drink names of `data/drinks.json` (`quality.js hasSignal`). A name counts with its letters run together ("MATCH | A", "M A T C H A") and when it ends in tea or cha (Prosperitea). Since 2026-12-12 a post's or a listing's text counts only the strong words (matcha, 抹茶, the kinds, the drink names): "Holiday Tea at The French Room" in Downtown Dallas, Inc.'s round-up had kept five hotel rows, and a coffee shop's "International Tea Day" three. Tea, cha and whisk still count in a name or a bio. The candidate-time stamp (`textSignal` in `popup-signal.js`) is per stop: a multi-stop caption stamps only the stop whose own text window prints a strong word; a one-stop caption stamps on the whole caption.

**Allow list.** `data/popup-allow.json`, keyed by the source id or the Instagram handle, for a real matcha pop-up whose name and bio print no matcha word; each entry says where it was checked. One entry on 2026-12-10: Himori Cafe (Houston pop-up collective; bio "🍵 Next Pop-Up", found through a matcha hashtag reel). Checked and not added: Kinsco (linktr.ee/kinsco: pastry pop-ups, no matcha), Amatō (ma.to page: "Japanese-inspired dessert and drink pop-up", no matcha named; its sources.json note says matcha pop-ups, so the owner may add it), Creamed | HTX (cheesecakes), Magnaye (coffee and goods).

**Tests.** `test/popup-signal.test.js`: the words, the squashed names, each path that publishes (text, stamp, name, bio, allow list), the finder place rule and its waiver, the placeholder brand, the untouched sources, `keepEvent` and `mergeEvents` on the real Downtown Dallas row, and the `signal` stamp from `itemToCandidates`. `test/noise.test.js`'s "brunch or coffee" meetup fixture gained a venue (a finder row needs one now), and `test/write.test.js` counts 41 keys (`signal` joined FIELDS and `data/schema/event.schema.json`).

**Tool.** `node tools/listing-quality.js [--days N] [--json]` lists what the rule removes from `data/events.json` in the next N days, one account per block with its rows, the reason and its bio, so a drop can be vetoed (add the account to `data/popup-allow.json`).

### Before and after (2026-12-10, `data/events.json` of commit f4fc7cd629, every upcoming event)

| | before | after |
|---|---|---|
| upcoming events | 497 | 379 |
| of them from Graph posts or finders | 408 | 290 |
| accounts with an upcoming event | 232 | 209 |
| rows removed, next 14 days | | 99 rows from 39 accounts |
| rows removed, all upcoming | | 118 rows from 41 accounts |
| validated upcoming events (the map's pins, `site/data/events-slim.json`) | 454 | 350 |
| URLs in `site/sitemap.xml` after `npm run pages` | 2306 | 1964 |
| rows in `data/events.json`, past ones included | 1426 | 1089 |

The after column is a local rebuild (the filtered `data/events.json` written with `writeEvents`, then `npm run pages`, 278 s); the generated files were restored and not committed, since the daily run rewrites them on its next pass and applies the rule itself through `mergeEvents`.

Accounts the rule removes (all upcoming rows; "what it is" from the account's bio, its posts and its own site or listing page, never from Instagram itself):

| account | source id | via | city | rows | reason | what it is |
|---|---|---|---|---|---|---|
| Boxi Park | `boxiparklakenona` | graph | Orlando | 7 | no matcha word | food hall and bar, Lake Nona |
| Creamed \| HTX | `creamedtx` | graph | Houston | 7 | no matcha word | dessert pop-up (cheesecakes, pastries) sold through Hotplate |
| Downtown Dallas, Inc. | `downtown-dallas` | graph | Dallas | 7 | no matcha word | downtown association; its weekly round-up of city events |
| Pie | `pie` | graph | Chicago | 7 | no matcha word | a social app; its holiday market |
| SHE’S INVITED—Twin Cities Community💌 | `shesinvited` | graph | Minneapolis | 7 | no matcha word | women's community; parties and craft nights, no venue |
| Japan Village | `japanvillagebrooklyn` | graph | New York | 6 | no matcha word | Japanese food hall; craft fair, jewelry pop-up |
| Seasons Coffee | `seasonscoffee` | graph | Sacramento | 6 | no matcha word | specialty coffee cafe |
| J O Y F L O W E R P O T | `joyflowerpotnyc` | graph | New York | 5 | no matcha word | flower and coffee shop; comedy, readings, a cake pop-up |
| NoriNori HTX | `norinorihtx` | graph | Houston | 5 | no matcha word | sushi restaurant that hosts Himori Cafe (Himori's own rows stay) |
| VINTAGE VINTAGE VINTAGE \| Washington, D.C. | `vintagevintagevintage-dc` | graph | Washington | 5 | no matcha word | vintage clothing collective; a ceramics pop-up, a ticketed vintage night |
| Atlanta Chinatown • 亞特蘭大中國城 | `atlchinatown` | mato/graph | Atlanta | 3 | no matcha word | Chinatown mall; lamp workshop, holiday market |
| Cookbook Courtyard \| DC Events & Food Community | `cookbookcourtyard` | mato/graph | Washington | 3 | no matcha word | DC food events group; cookie swap |
| Dov&Company | `dovandcompany` | graph | Washington | 3 | no matcha word | craft shop; weekly craft events (its two rows that say matcha stay) |
| Filo Cafe | `filo-cafe` | graph | North Bethesda | 3 | no matcha word | Filipino cafe that hosts guest pop-ups (a matcha guest's post names matcha and stays) |
| JESSNAJEM \| Australian Leather Studio | `jessnajem` | graph | New York | 3 | no matcha word | leather workshops |
| mystic moon ☆ orlando art + vintage markets | `mysticmoonmarkets` | mato/graph | Orlando | 3 | no matcha word | vintage and art markets (its row that says matcha stays) |
| PotteryChicago | `potterychicago` | graph | Chicago | 3 | no matcha word | pottery studio |
| The Brighton Bazaar: Curated Pop-Up Market Events 🎪 | `thebrightonbazaar` | graph | Boston | 3 | no matcha word | vendor market organizer, Boston |
| Blue Rooster Art Supplies | `blueroosterart` | graph | Los Angeles | 2 | no matcha word | art supply shop |
| CommonWealth Coffeehouse | `commonwealth-coffeehouse` | graph | San Antonio | 2 | no matcha word | coffeehouse; vendor market day |
| FUJIYA HAWAIʻI \| MOCHI in HONOLULU 🍡 | `fujiyahawaii` | graph | Honolulu | 2 | no matcha word | mochi shop; Christmas pick-up days |
| The Hometeam | `h-o-m-e-t-e-a-m` | graph | Seattle | 2 | no matcha word | sneaker and apparel shop; raffles and drops |
| Kinsco | `kinsco-cafe` | graph | Chicago | 2 | no matcha word | pastry pop-ups (cookie box); linktr.ee/kinsco never mentions matcha |
| Miami Run Club | `miamirunclub` | graph | Miami | 2 | no matcha word | run club |
| Bella Cucina | `shopbellacucina` | graph | Atlanta | 2 | no matcha word | kitchen goods shop |
| Sistahs’Sweets Cupcakes🧁 | `sistahsweets` | graph | Baltimore | 2 | no matcha word | cupcake shop (its row that says matcha stays) |
| Roots Bookstore & Market | `therootsbooksandmarket` | graph | Miami | 2 | no matcha word | bookstore; read-a-thon and music night |
| Dasher & Crank / Matcha Café | `allevents:dasher-crank-matcha-cafe` | allevents | Miami | 1 | no matcha word | storytelling night at a cafe; the organizer name is the only matcha word |
| Matcha event | `allevents:event` | allevents | New York | 1 | placeholder brand, no place | placeholder brand, no venue |
| SugarbyShelly | `allevents:sugarbyshelly` | allevents | Ashland | 1 | no matcha word | cookie class; matcha only in the venue name (Matcha Boba House) |
| Amato | `amato-raleigh` | graph | Raleigh | 1 | no matcha word | Japanese dessert and drink pop-up, Cary NC; neither its bio nor its ma.to page names matcha, while its sources.json note says matcha pop-ups: a veto candidate |
| Cafe Monet Art & Clay Studio | `cafe-monet-studio` | graph | Austin | 1 | no matcha word | paint-your-own-pottery studio |
| Café OLIVIA | `cafeoliviatx` | graph | Dallas | 1 | no matcha word | restaurant; a free Pilates class |
| AIRBRUSH PHONE CASES ☆ | `camaircases` | graph | Los Angeles | 1 | no matcha word | airbrushed phone cases; a drop |
| Hotel Saint Augustine | `hotelsaintaugustine` | graph | Houston | 1 | no matcha word | hotel; a sound bath |
| Magnaye | `magnaye-sd` | graph | San Diego | 1 | no matcha word | coffee and goods shop; a latte art class |
| Nerdy 30s Ladies of Portland | `meetup:nerdy-30s-ladies-of-portland` | meetup | Troutdale | 1 | no venue or street | meetup at a bookstore, no venue on the listing |
| PIP coffee+clay | `pipcoffeeclay` | graph | Phoenix | 1 | no matcha word | ceramics studio with a cafe |
| Lauren Washington \| Food+Travel Creator | `searchinghighwithlo` | graph | Houston | 1 | no matcha word | food creator account |
| Shop Lavecina | `shop-lavecina` | graph | Los Angeles | 1 | no matcha word | neighbourhood grocery |
| Ricky Ly | `tastychomps` | graph | Orlando | 1 | no matcha word | food blogger account |

Not covered here: hashtag finds whose brand is a hashtag word ("Snoopy", "Market Studios", "Believe"; `ingest/lib/hashtags.js`, accuracy-audit cause 10); venue accounts whose bio names a matcha tenant by a handle that does not spell the word (Roots Bookstore & Market's bio names @thematcheditmiami, The Matcha Edit's cafe inside the store; its read-a-thon and music night fall, The Matcha Edit's own account is read on its own); and whether the brand-socials lane should keep adding `venue` accounts to `data/sources.json` at all.
