# Validation: what may be published

Owner rule (Steven, 2026-12-01): an event is published only when a public source prints its date. Never from a series projection or a hashtag sighting alone. Every event that is validated shows by default, unsure ones included.

Code: `ingest/lib/validate.js` (the rules), `ingest/lib/extract.js` (where each date came from), `ingest/lib/pipeline.js` (sets the validation on every candidate), `ingest/lib/write.js` (the gate, the legacy rule), `ingest/lib/review.js` (review items). Tests: `test/validation.test.js`.

## The fields

The contract with the trust lane (2026-12-01):

| field | what |
|---|---|
| `validated_by` | exactly one of `caption`, `ocr`, `finder`, `manual`. **Absent means not validated.** |
| `validated_from` | the URL that prints the date: the post, the listing, the page or the cited source. Always set with `validated_by`. The `evidence` array keeps every URL as before. |
| `validated_quote` | the date as printed ("Dec 6", "December 5th", "12/5") when the rules read it from text. Absent for a finder's structured date, an OCR reading, and events classified by the legacy rule (except a hashtag find, whose quote is its first caption line's date). |

The trust lane owns everything downstream: its `validated(event)` predicate, the `validated` flag, and every publisher (`tools/slim-events.js`, `gen-pages.js`, `gen-event-pages.js`, `gen-weekend.js`, `gen-feeds.js`, `tools/social/plan.js`). This side writes the three fields and keeps anything unvalidated out of `data/events.json`.

## The kinds

| kind | when | set by |
|---|---|---|
| `caption` | the brand's or a host's own post prints the date: a Graph read of the account, a pasted caption, a TikTok video title. A relative day ("this Saturday") counts here only because the post's own timestamp places it. A hashtag post counts only when its caption prints an explicit date and a place (a venue or a street). A post found by a web search (`instagram:`, `tiktok:` pseudo-sources) counts only with an explicit date (the snippet's post date is a search engine's). | default by source kind (pipeline) |
| `ocr` | the date read from the post image | the ocr-menus lane sets `raw.validation = "ocr"` and `raw.ocr_text` on the item; nothing else |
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
| one post spread over days it does not name | a range of three days or more ("Dec 1-6", "Dec 1 - 12"): it names a span, not each day a pop-up is there. Two days ("Dec 5-6") and lists ("Dec 5 & 12", "Dec 5, 12, 19") name each day and publish. |
| hashtag post with no printed date | a hashtag find whose date is a relative word |
| hashtag post with no printed place | a hashtag find with a date but no venue or street in its caption (a city from the tag or the account's home is not printed) |
| date read by the model | a day the model added that the rules did not read (`ingest/lib/llm.js`, off without a key) |
| no evidence URL | nothing to cite |
| no validator for this source | `bluesky:`, `mastodon:`, `reddit:`, `gnews:`, `yelpevents:`, or a crawler find with no finder behind it |

## Events stored before the gate (the legacy rule)

Captions are not stored, so an event written before `validated_by` existed cannot be re-read. `readEvents` classifies it from its stored fields on every read, until the writer stores the result (main's data is gated on its next run, with no migration step):

1. A projected series date: held.
2. A hashtag find or a search-found post: `caption` only when its stored first caption line (`description`) prints a date that is this event's day (not a range day), and, for a hashtag find, a venue or street is on record. Otherwise held.
3. One post that made three or more all-day events on consecutive days: held as a range spread (Alma Matcha's reel `DgIjIFBuX9u` became Dec 1 to 13).
3b. A web-page reading from before the explicit-date fix (a website-adapter source whose stored URL is not a post or a finder host, or an `ownsites:`, `linktree:` or `beacons:` find): held as unproven. A stored event keeps no marker of whether its date was relative, so none is trusted; the daily run reads the page again and a line that prints the date comes back validated (a fresh reading of the same id replaces the held one). On 2026-12-01 this rule matched four upcoming events (Big Wiss Dec 5, Central Matcha Dec 5 twice and Dec 6), the same rows the capture lane had dropped in `data/overrides.json`; the accuracy-audit lane checks the rest by hand.
4. An event-site pseudo-source: `finder`. A hand entry (`extracted_by` manual or sweep) with a URL: `manual`. A post: `caption`. A `review:` find: `manual`. A source read by a finder adapter: `finder`.
5. Anything else: held.

`data/overrides.json` (the accuracy-audit lane's file) can validate an event by hand: `{"<id>": {"validated_by": "manual", "validated_from": "<url>", "why": "..."}}`. It applies to stored events; for a held one, the id is in its review notes.

`node tools/validation-report.js` prints what the gate keeps and holds on the current data, by kind and reason (`--list` lists the held events; `--write` writes the gated files).

## Merges

A fresh reading of the same page decides: if it no longer validates, the event loses its validation. A validation from another page stands when a fresh reading has none. A duplicate folded into another (`ingest/lib/dedupe.js`) and a review item merged into an event (`review.js mergeInto`) give their validation to a record that has none.
