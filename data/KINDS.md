# Source kinds

Every source in `data/sources.json` and `data/wave3/*.json` has a `kind` and a `category` (see SPEC.md section 2). Nothing is deleted for being the wrong kind; the filter does the hiding.

**Rule: the site shows category `matcha` with every kind on by default; the kind word on each card tells them apart. "Pop-up brands only" under Show narrows to kind `popup`.**

## kind

| kind | Meaning | Examples |
|---|---|---|
| popup | A brand whose thing is matcha pop-ups, carts, stands, market booths or takeovers. Strict: when unsure between popup and cafe, it is cafe. | `333-matcha` (weekend cart), `caffeine-depot` (farmers markets) |
| cafe | A permanent matcha-focused shop that also runs or hosts dated pop-ups or events. | `labora`, `tea-loft` |
| venue | A host (market, bookstore, studio, coffee shop) where matcha brands appear; matcha is not its own thing. | `iris-coffee-lab`, `they-say-that` |
| tea-brand | A tea or matcha product company that does occasional activations; matcha is one line of several. | `mizuba-tea-co`, `wakari-tea` |
| organizer | An events or community group that runs matcha-themed meetups, tastings or classes. | `dallas-matcha-club`, `whisk-and-bloom` |
| festival | A dated festival or fair. | `matcha-fest` |

## What the site calls them

The Show control in the filter row (SPEC.md section 8). Default: every kind on, category Matcha only. A first switch, "Pop-up brands only" (off), keeps kind popup only and greys out the kind checkboxes.

| kind | Checkbox label | Tiny word on cards |
|---|---|---|
| popup | Pop-ups | none |
| cafe | Cafes that pop up | cafe |
| organizer | Classes and meetups | class |
| class (events only) | under Classes and meetups | class (a ticket marker; on its day only) |
| festival | Festivals | festival |
| venue | Hosts and venues | host |
| tea-brand | Tea brands | tea brand |

Categories: Matcha (on), Coffee, Boba, Bakery, Dessert, Other. An event copies its source's `kind` and `category`; events found on MATO under a `mato:<slug>` pseudo-source, and from MATO sources promoted to a real record, are `popup` / `matcha` (the slug is nearly always the brand's own handle), and `organizer` only when the event title says class, workshop, meetup, tasting, 101 or club.

## The event kind class

An event (not a source) whose `kind` is `class` is a ticketed class, workshop, tasting, tea ceremony, fitness session with matcha, or social event where matcha is served (a mahjong night, speed dating, a worship night, a networking morning). Steven, 2026-12-02: "they can be temporary counts because some pop-ups are in class, but it should have a different icon like a ticket and only appear when the class date is."

- Set by `ingest/lib/validate.js` `gateEvents` when a finder or hand-entered listing says one of the words in `ingest/lib/quality.js` `NOT_POPUP_WORDS` (unless it also names a matcha vendor serving the public), by `judge()` for site finds (a class title, or a craft, fitness or social title with matcha in it), or by a hand kind in `data/overrides.json`: `{"<id>": {"kind": "class", "why": "..."}}`. A hand kind `"popup"` (with a why) is the way back for a row the words got wrong. Once set, an event keeps it on later reads (the source's kind is the brand's).
- The hourly watch (`ingest/watch.js`) and the host and watch-list rule (`ingest/lib/write.js` `passesWatchRule`, `hashtags.js` `hostItems`) take a post with class words as an event; one with class words and no pop-up words comes in as a class (`asClassIfClass`). Review items the gate held on 2026-12-01 as "not a pop-up" come back as classes (`ingest/lib/review.js` `oldClassHold`).
- Validation is unchanged: a class is on the map only when `validated(event)` is true, like every other event; since 2026-12-03 an unvalidated class is listed on the pages on its day, marked unconfirmed (docs/VALIDATION.md). A listing nobody can go to (`PRIVATE` in quality.js: students only, invitation only) is held, not published as a class.
- On the map from the day it is found until it is over, with its date, like any other event (owner, 2026-12-30, asked whether to show upcoming classes before their day: "Show them ahead of time"; `site/classday.js` `onMap`). Before its day its card has no event page or calendar file, so Share gives the map link.
- On the pages, lists and feeds only on its own day: from local midnight of the event's day in its own zone until its end, or the end of that day when it has none (`ingest/lib/classday.js` `classVisible`, one window constant). Upcoming lists, the weekend page, the feeds, event pages, city-page listings and the posting kit leave a class out until its day.
- On the map: a ticket-shaped marker instead of the pop-up marker; the card says "Class" and gives the ticket link when the source has one; the Show menu's Pop-ups count includes it on its day. It shows when "Classes and meetups" (kind `organizer`) is on.
- The source schema has no `class` kind: a source that runs classes is an `organizer`.

## category

`matcha` (default today), `coffee`, `boba`, `bakery`, `dessert`, `other`. These are for later expansion ("start with matcha and move to other things later"). A brand that is plainly another category and only occasionally does matcha gets that category, with the reason in `kind_note` or `notes`.

## kind_note

One short line on why, for anything that is not `popup`; null for `popup`.
