# The pop-up roster

Steven's design, 2026-12-05: "We need a repeatable daily pop up looker upper based on the account names that is associated with the pop up and a database and running list to constantly check and grow from as we find new ones too. so 1. find new 2. always check the old ones".

`data/roster.json` is that database. It has one row per account behind pop-ups: a brand that pops up, a host, a market, a venue or an organizer. Each row lists every channel we may check the account through and when each channel was last checked.

- **Always check the old ones** is `node ingest/roster.js --check`. It runs as the `roster-check` step of the daily run, with no model involved.
- **Find new** is the daily sweep. It is a scheduled model task (`C:\Users\swoly_uygf8xn\.claude\scheduled-tasks\matcha-popup-roster-daily\SKILL.md`) that writes what it finds to a file and hands it to `node ingest/roster.js --apply`.

## The file

`data/roster.json` holds `{note, updated, counts, accounts: [row]}`. `counts` gives rows per metro and status, recomputed on each write. Rows are sorted by handle.

| Field | What it is |
|---|---|
| `handle` | The key. For an Instagram or TikTok account it is the account name, lower case, without the @. A brand record with no social handle uses its `data/sources.json` id, with `platform` set to `"web"`. |
| `name` | The display name: the profile name, the host's name or the brand's name. |
| `kind` | `brand` (pops up), `host` (a park, district, shopping centre or organization that hosts), `market`, `venue` (a café, food hall, brewery or shop that hosts) or `organizer` (runs markets or events in several places). |
| `platform` | `instagram`, `tiktok` or `web`. |
| `metro` | `triangle`, one of the 25 metro ids (see Metros below), `other` (a place outside the 26) or `unknown` (no place on record). |
| `city`, `state`, `lat`, `lng` | Where the account is. The value comes from the watch list, the host or source record, the city's centre in `data/cities.json`, or the account's latest event. |
| `how_found` | `hashtag`, `host lineup` (a host's post or page named it), `mention`, `market page`, `own site`, `hand`, `watch list` (seeded from the shops data), `finder` (ma.to, Luma, Eventbrite or another event site) or `sweep`. |
| `found_on`, `found_from` | The day it was first found, and the page, post or file it was found on. |
| `channels` | Every way to check the account. See Channels below. Each channel has `last_checked` and, once read, a `last_status`. |
| `graph_readable` | `true` (the watch has read it through the Graph API), `false` (Graph answers "Invalid user id": a personal account) or `null` (not read yet). |
| `last_event_found` | The start day of the latest event found for it. |
| `events_found` | A running total of events found for it. It starts from what `data/events.json` holds and grows by each new event a check or an apply writes. It never goes down. |
| `status` | `active`, `quiet` (with `quiet_since`), `unreadable`, `dropped` (with `dropped_reason`) or `candidate`. |
| `watch_status` | The watch list's own status, when the account is on it. |
| `source_id` | Its `data/sources.json` record, if it has one. |
| `from` | The files the row was seeded from: `watchlist`, `hosts`, `sources`, `brand-socials`, `sweep`. |
| `hand` | A hand check: `{date, kind?, status?, why}`. A kind or status set here wins over every record's. |
| `checked_by_hand` | The day a person (or a session, on Steven's behalf) went through the row: every Triangle row on 2026-12-05. A row the sweep's `--apply` adds or updates with a quoted proof from a source page (the row's own `quote` with its `found_from` page, or an event for the same handle in the same file whose quote prints the day and names the place) also counts as checked: the field is set to the apply's day (Eastern), never another date, and only when it was empty. |
| `checked_note` | Set with a sweep's `checked_by_hand`: `sweep --apply: quoted proof on <page>: "<quote>"`. |
| `notes` | Free text. Sweep notes are appended with their date. |
| `merged_keys` | Placeholder keys merged into this row (see Placeholders). A sync that meets one of these keys (a source id) uses this row. |

### Placeholders

An Instagram or TikTok handle never has a hyphen, so a key with one (`mazay-ka-matcha`, a `data/sources.json` id, or a row added by hand) is a placeholder for an account whose handle is not proved yet.

- `--apply` accepts a placeholder key that is already on the roster, so the sweep can add a channel to that row. A new key must still look like a handle.
- When `--apply` brings a proved row (a quoted proof, a hand check, or a Graph-readable account the watch has not dropped) whose handle or name matches a placeholder's key or name (case, accents and punctuation ignored, a bracketed aside dropped), in the same metro (an `other` row also in the same state; a hand- or sweep-checked row may have no place on record), and it is the only proved row that matches, the placeholder is merged into it and removed: the union of channels and notes, `how_found`, `found_on` and `found_from` from whichever was found first (the other `how_found` noted), `checked_by_hand` and `hand` when the real row has none, the place, the source id and the event counts. The placeholder's key goes into `merged_keys`.
- `node ingest/roster.js --merge-placeholders [--dry]` does the same across the whole file, and marks every placeholder it leaves `graph_readable: false` with the note "no handle proved; key is a placeholder". It is idempotent. First run 2026-12-05: 9 merged, 84 marked.

### Channels

| Channel | Value | Read by |
|---|---|---|
| `graph` | `{readable, last_checked, by}` | The hourly watch (`ingest/watch.js`, Graph API). The roster only copies the watch's state onto the row and never calls Graph. |
| `ownsite` | `{url}` | `ingest/lib/sites/ownsites.js`: the home page's "Upcoming events" block, a Shopify store's dated products, and up to two linked events pages. Its state file, `.cache/ownsites-state.json`, is shared with `npm run discover`. |
| `linktree`, `beacons` | `{url}` | `ingest/lib/sites/linktree.js`. linktr.ee's robots.txt shuts us out, so a Linktree channel answers "robots.txt disallows /". Schedule links on a link page (a Luma calendar, an ma.to venue, an Eventbrite organizer) become channels of the row. |
| `luma` | `{url, ics}` | Only the host-published ICS (`adapters/ics.js`). A Luma page with no ICS URL known is recorded and not read. |
| `eventbrite` | `{url}` | The eventbrite-api finder in `npm run discover`. Eventbrite is never crawled. |
| `mato` | `{url, slug}` | `adapters/mato.js` (the ma.to venue page). |
| `venue_page` | `{url}` | `adapters/website.js`: every line with an explicit date. A host's lines then go through the watch's host rule (`hostItems`: a matcha pop-up that names its brand, credited to that brand). |
| `market_page` | `{url}` | `ingest/lib/sites/markets.js`: the market's dated events and its vendor roster with the dates on the same page. Vendors named with no date become watch-list candidates. |
| `ics` | `{url}` | `adapters/ics.js` (a host's calendar feed). |
| `tiktok` | `{handle}` | Never opened. |

A channel's key in `channels` is its type. A second channel of the same type with another URL (an organizer's two market pages) is kept beside the first under `<type>#2`, `<type>#3`; `--apply` adds those, a sync keeps the first page of a type. A channel set by hand may carry `off: "<why>"`, and `--check` then skips it. A URL is never two channels of one row. Meta and TikTok hosts (instagram.com, facebook.com, fb.com, threads.net, tiktok.com, cdninstagram.com, fbcdn.net) are never channels the roster reads. The roster's fetcher also refuses them before any request.

### Metros

The Triangle covers its cities (Raleigh, Durham, Chapel Hill, Cary, Apex, Morrisville, Carrboro, Wake Forest, Holly Springs, Garner, Fuquay-Varina, Hillsborough, Pittsboro, Knightdale, Rolesville, Wendell, Clayton, Zebulon, RTP) and anything within 40 km of 35.87, -78.80.

The other 25 metros are the largest US metropolitan areas by the Census 2023 estimates. An account belongs to the nearest metro centre within that metro's radius.

| Metro | Ids in the rotation (five a day, so each comes round every five days) |
|---|---|
| Day 0 | new-york, los-angeles, chicago, dallas, houston |
| Day 1 | atlanta, washington, philadelphia, miami, phoenix |
| Day 2 | boston, riverside, bay-area, detroit, seattle |
| Day 3 | minneapolis, tampa, san-diego, denver, orlando |
| Day 4 | charlotte, baltimore, st-louis, san-antonio, austin |

`node ingest/roster.js --rotation [YYYY-MM-DD]` prints the day's five metros. The day number is the count of days since 1970-01-01, modulo 5.

### Finding brands we do not know yet

A web search limited to one site gives brand handles without opening Instagram: search "<city> matcha pop-up", "<city> matcha cart" or "<city> matcha farmers market" with the results limited to `instagram.com`. Only the handle in the result's address is used; the page is never opened, and a date in the result text is a lead, not a proof. On 2026-12-31, 63 such searches gave about 156 handles that were not on the watch list. Rotate the wording and the smaller cities, because a repeated search mostly returns the same accounts.

popupped.com is not opened or read: its terms forbid scraping (`docs/LANES.md`). When a search names a pop-up there, find the brand's own account or the venue's page and cite that, or leave it out.

## Lifecycle

**How an account enters.** Every `--seed`, `--plan`, `--check` and `--apply` first syncs the roster from these sources, so the roster grows with them. Nothing is ever removed.

- Every account on `data/watchlist.json`, in every status. Hashtag finds, mentions, host lineups, finder organizers and shop handles join the watch list through their own paths and are on the roster the next day.
- Every host in `data/hosts.json`.
- Every brand in `data/sources.json`.
- Every brand-socials record (`data/brand-socials.json`).
- What `--check` finds: a host page that names a brand handle we do not know, and a market page's vendor roster. Both go to the watch list as candidates through `addCandidate`.
- What the sweep proposes through `--apply`: roster rows, merged by handle. A new Instagram handle also joins the watch list as a candidate, `found_via: "sweep"`.

A sync fills only blank fields and adds channels. A name, kind, note or channel set by hand stays as it was set.

**How its status moves.** Where an account is on the watch list, its status is the watch's: `watching` becomes `active`, and `quiet`, `unreadable`, `dropped` and `candidate` keep their names. So the watch's rules move it: 90 days with no pop-up makes it quiet, "Invalid user id" makes it unreadable, and a dropped account keeps the watch's reason. A `hand.status` (with its why) wins over the watch's. A brand record with no social handle is `active`, or `dropped` when its source is inactive.

**How it is checked.** Any row with a readable channel is due when that channel's last check is 20 hours old or more. A dropped row is due once every 7 days (every 30 days until 2026-12-12).

`--plan` lists due rows with the Triangle first, then the longest unchecked (never-read first). Among rows checked equally long ago, the ones the watch cannot read through Graph come before Graph-readable active ones. Rows with no channel `--check` can read are listed apart: they are the sweep's work.

`--check` reads every due Triangle row, then up to 150 more (`--accounts`, or the `ROSTER_ACCOUNTS_PER_RUN` env var).

**How it leaves.** It does not. A dropped row stays, with its reason, and is checked weekly, so an account that comes back is seen.

## What --check writes

Every dated item a channel gives goes through the same pipeline as the watch (`ingest/lib/pipeline.js`):

1. The extractor reads it, and `validate.js` decides its validation. Page and feed items are the finder's (`validated_by: "finder"`, `validated_from` set to the page). A relative day or a date range on a page is held.
2. The publish gate writes every event to `data/events.json`: validated, or `validated: false` with its hold reason (the pages show it as unconfirmed; the map's pins do not).
3. `via` is the finder that read it: ownsites, linktree, beacons, ics, mato, website or markets.

A brand with a `data/sources.json` record is a matcha brand. Any other account's page line must say matcha, unless the account's own name or handle does. A host's lines must be a matcha pop-up that names its brand, and are credited to that brand.

Events use the same source ids as the watch (a source's id, else the handle's slug, else `instagram:<brand>` for a host's credited vendor), so a page read here and a Graph read there give one event, not two. No images are downloaded.

`--check` updates each channel's `last_checked` and `last_status`, plus `events_found` and `last_event_found`. Outside the daily run it waits for a running watch (five minutes) and a running daily run (an hour), then holds `.cache/daily.lock`, so the hourly watch skips while it writes.

## What --apply takes

The sweep writes one JSON file per run:

```json
{
  "date": "2026-12-05",
  "metros": ["triangle", "atlanta"],
  "checked": ["saikomatchahouse", "..."],
  "roster": [{"handle": "trianglepopup", "name": "Triangle Pop-Up", "kind": "organizer", "city": "Raleigh", "state": "NC",
              "how_found": "market page", "found_from": "https://www.trianglepopup.com/events",
              "quote": "the line on found_from that names the account, as the page prints it",
              "channels": {"venue_page": "https://www.trianglepopup.com/events", "mato": "https://ma.to/venue/trianglepopup",
                           "market_page": ["https://www.trianglepopup.com/spring", "https://www.trianglepopup.com/holiday"],
                           "luma": {"url": "https://luma.com/x", "ics": "https://api.lu.ma/ics/get?entity=calendar&id=cal-..."}},
              "notes": "why it belongs"}],
  "candidates": [{"handle": "somebrand", "found_from": "https://...", "notes": "named on the vendor list"}],
  "events": [{"brand": "Matcha Co", "handle": "matchaco", "title": "optional", "start": "2026-12-12T11:00:00-05:00",
              "end": "2026-12-12T16:00:00-05:00", "venue": "Raleigh Iron Works", "address": "1101 E Whitaker Mill Rd",
              "city": "Raleigh", "state": "NC", "source_url": "https://www.trianglepopup.com/events",
              "quote": "Holiday Market at Raleigh Iron Works, Saturday Dec 12, 11am to 4pm",
              "validated_by": "sweep", "validated_from": "https://www.trianglepopup.com/events"}],
  "holes": ["free text: the biggest gaps the sweep saw"]
}
```

`--apply` works through the file in this order:

1. It takes the lock as `--check` does. If a daily run still holds the lock after an hour, it writes nothing and exits non-zero.
2. It merges the rows (no duplicate handles) and adds new Instagram handles and the file's candidates to the watch list as candidates. A channel keeps the type the file names when it is `ownsite`, `venue_page`, `market_page` or `ics`; `linktree`, `beacons`, `luma`, `mato` and `eventbrite` are known by their host, and any other key falls back to the URL's own type. A type may list several pages (an array, or keys `market_page#2`), and each page is its own channel. A row with a quoted proof from a source page gets `checked_by_hand` (see the table above).
3. An event that matches one already on file (the same id, or the same brand, start day and venue or street) is **reproved**: the record keeps its provenance (`via`, `validated_by`, `validated_from`, `validated_quote`, `source_url`, `source_text`, `description`), gets a note in `reproved` (`{on, source_url, quote}`), and takes only fields that were empty (`end`, `title`, `zip`, `handle`, `price`, `hours`, `menu`, and the sweep's validation when the record on file has none). An event the writer would fold into a record on file (`ingest/lib/dedupe.js` `isDuplicate`: same brand and day, same street, or the same place within 200 m) is **merged into** that record the same way. A matching event whose quote does not prove it leaves the record as it is and is reported unconfirmed.
4. It writes every other event through the pipeline. `validate.js` decides the validation: a hand entry citing a page is `manual`, and a pasted social post is held. On top of that, the quoted line must print the event's day and name its venue or street. If it does not, the row is still written, as `validated: false` with the hold "the quoted line does not print <day>" or "does not name the place". A row with no start or no state cannot be written, nor one the writer keeps no record of (ended more than 30 days ago, the noise rules, the publish gate); each is rejected with why.
5. It writes `data/sweeps/<date>.json` (`{date, runs: [...]}`: what was applied, each event's `result` and `why`, and the counts `written`, `merged`, `reproved`, `unconfirmed`, `rejected`).
6. It appends one line to `data/sweeps/log.md`: date, metros, accounts checked, new accounts, new candidates, and the five event counts.

It prints the log line, then one line per event:

```
  written     <start> <brand> @ <venue> -> <id>
  merged      <start> <brand> @ <venue> into <id> (note from <page> | already on file, nothing new | folded by the writer)
  reproved    <start> <brand> @ <venue> = <id> (note from <page>; filled <fields> | already on file, nothing new)
  unconfirmed <start> <brand> @ <venue> (<why>)
  rejected    <start> <brand> @ <venue> (<why>)
```

The same file applied twice changes nothing the second time: rows, candidates and events are already on file, and a reproved note is not added twice for the same day, page and quote. Then nothing is written (not even the sweep file or the log), and it prints `nothing changed: everything in <file> is already on file; nothing written`.

## The daily run

`roster-check` is the step after `watch` and before `ingest` in `ingest/daily.js`. It runs `node ingest/roster.js --check all` as a child with `MATCHA_NO_MODEL=1` and no model key, and it is soft: a failure is recorded and the run goes on.

`data/roster.json` and `data/sweeps` are in `COMMIT_PATHS`. The pull step (`tools/sync-checkout.js`) unions a dirty `data/roster.json` and `data/sweeps/<date>.json` (plain union) and `data/sweeps/log.md` (line union) instead of stopping on them.

## Commands

```
node ingest/roster.js --seed                     # sync and write data/roster.json
node ingest/roster.js --plan triangle            # today's check list for a metro (or all)
node ingest/roster.js --check triangle --from 2026-12-05 --to 2026-12-13
node ingest/roster.js --apply sweep.json         # the sweep's proposals
node ingest/roster.js --rotation 2026-12-05      # the sweep's five metros that day
node ingest/roster.js --seed-mentions [--dry]    # one-off: cached captions of 14 days -> accounts named popping up, queued
```

## Triangle fixes, 2026-12-12

Why: the Triangle's pop-ups were mostly missed. The diagnosis that day found 7 Instagram pop-up brands on file for the Triangle: amatosweetlover, littlefootmatcha, framematcha, mazaykamatcha, habibtea.xo, saikomatchahouse and cortadoraleigh. Only 5 of them can be read through Graph; saikomatchahouse and cortadoraleigh are personal accounts. The 8 live Triangle hashtags had kept 1 event in 49 runs (2,137 posts). The 21 hosts and markets on the list got the light read: 12 posts, no pictures, so no OCR, and 0 hits in four days. The organizers that publish vendor lineups had been dropped for "no matcha in last 12 posts". Three rules changed, and the Triangle was seeded.

1. **"X is popping up" accounts become brands.** A post can come from an account's own read, a host's or organizer's read, or a hashtag post. When it names another account as the one popping up, that account joins the watch list as a candidate: `found_via: "mention"`, `found_from` set to the post's permalink, and `quote` set to the caption line. Its roster row is `kind: brand`, `how_found: mention`, with the same `found_from` and `quote`. The pattern is `hashtags.js popupHandles`, and these phrasings count: "@x is popping up", "featuring @x", "vendor lineup: @a @b" and "come see @x today". On hashtag edges, where Meta strips the "@", a bare handle in the announce or featuring slot counts too.
   - The account is due for a Graph read at once (tier 1).
   - It is queued only in these cases (`watchlist.js addPopupMentions`, at most 40 a run):
     - the caption or its picture text says matcha;
     - the handle says matcha;
     - the account announces itself.
     A lineup entry needs the matcha word on its own line.
   - On a hashtag post, the account popping up is credited with the event, not a brand-looking hashtag. On 2026-12-08, harumatcha.nc's Bell Jones Franklin post went to #RoomMatcha.
   - The matcha test that can drop a candidate is now the account's own. Any of these counts: its handle, its Graph name or bio, the caption that named it, or its posts' picture text (`accountSaysMatcha`). The poster's matcha does not count.
   - `node ingest/roster.js --seed-mentions [--cache dir] [--dry]` replays the last 14 days of cached captions (`.cache/hashtag-posts.jsonl`, `.cache/ocr-posts.jsonl`) once.
2. **Hosts and markets get the full read with OCR.** These watching hosts get the full read with pictures, so their vendor-list flyers are OCR'd like a brand's posts (`watchlist.js graphHeavy`, `hostFull`):
   - every host, market, organizer and venue in the Triangle;
   - by default, the top-25 metros' hosts too.
   `WATCH_HOST_FULL` sets the scope: `triangle`, `priority` (the default), `all` or `off`.
   - The number of Graph calls is unchanged. To give back the heavier reads' weight in Meta's total_time, quiet shop candidates with no hit are read every two weeks instead of weekly (`QUIET_SHOP_HOURS`). That is about 45 fewer reads a day.
   - `hostItems` reads the caption and the picture text together. A post or flyer that names a known matcha brand credits each brand it names, at the host's place. A known brand is any of these, matched by handle or by name, accents ignored (`matchaBrandIndex`):
     - a source;
     - a watch-list account whose handle or name says matcha, or that has had a hit;
     - a roster brand that says matcha.
   - A one-site host's name is the venue. The date must still be printed by the caption or the flyer (validated `ocr` for the flyer's day), so a flyer with no date makes no event.
   - `roster.js --check` uses the same rule on host pages.
3. **Organizers are never dropped for "no matcha".** `dropIfNoMatcha` no longer applies to a watch-list host or to a roster kind of host, market, organizer or venue.
   - popupraleigh, shoplocalraleigh, trianglepopup and raleighironworks are now in `data/hosts.json`, so the next watch re-admits them as watching hosts.
   - A dropped roster row's pages are read weekly. Before, they were read every 30 days.
   - Organizers' page lines are credited to the brand they name, like a host's.

**Triangle seed** (`.cache/sweeps/2026-12-12-triangle-seed.json`, applied with `--apply`, logged in `data/sweeps/2026-12-12.json`):
- **New:** harumatcha.nc. Steven named it. Its quote is the caption of the Dec 8 #matchapopup post. No non-Meta page was found for it, so it has no `checked_by_hand`.
- **Updated, with a quote from a non-Meta page:**
  - saikomatchahouse (its own site). Graph cannot read it: it is not a business or creator account. The site is its channel.
  - amatosweetlover (ma.to)
  - littlefootmatcha (WhatNow)
  - mazaykamatcha (INDY Week; the page prints no handle)
  - iriscoffeelab (Raleigh Magazine, as a venue)
  - makrs. Its Moore Square Winterfaire page is now a `market_page`.
- **Not added:**
  - Green Ritual Matcha: on an undated vendor list, with no handle and no city.
  - Frame Matcha: only a search-snippet listing.
  - habibtea.xo and cortadoraleigh: no non-Meta page found.
