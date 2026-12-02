# Brand socials

`data/brand-socials.json` keeps one record per matcha pop-up brand in the US with every channel it publishes, so a brand's dates can be found where it posts them. Schema: `data/schema/brand-socials.schema.json`. Code: `ingest/lib/brand-socials.js` (pure) and `tools/brand-socials.js` (the builder).

## Who has a record

- Every row of `data/sources.json` (id = the source id).
- Every account of `data/watchlist.json` that is not a host (`role: "host"` belongs to `data/hosts.json`) and is `watching` or has produced a pop-up (`hits` > 0). An account whose `source_id` or handle matches a source row joins that row's record; the rest get `ig:<handle>` or `tt:<handle>`.

## Channels

`instagram`, `tiktok`, `website`, `link_in_bio`, `eventbrite` (organizer page `/o/<slug>-<id>`), `luma` (calendar page, with its public ICS in `ics`), `mato` (venue slug), `newsletter` (Substack, Mailchimp, Beehiiv and the like). Each is `{value, from, checked}`.

`from` says where the channel is printed:

- an http(s) URL: the public page that prints it (the brand's own site, its link-in-bio page, or a finder page that names the brand's own Instagram handle);
- `graph:website`, `graph:bio`, `graph:username`: the account's Instagram Graph profile fields as the hourly watch last read them;
- `data/sources.json`, `data/watchlist.json`: a row an earlier lane checked by hand. The read pass upgrades these to a page when one prints the same value.

Never a guess: a ma.to slug that equals the Instagram handle counts only when the venue page links that same Instagram account. A second value for a channel (a Graph website that points at a vote page, another handle a site links) goes to `also`. Finder pages that still need resolving (an Eventbrite event, a Luma page that may be an event, a MATO event) and Partiful or Posh links are `leads`. `misses` records each finder looked for and not found, with the pages read; `read` logs the pages the read pass fetched.

## Commands

```
node tools/brand-socials.js            # rebuild from sources + watch list (no network), keep what read passes found
node tools/brand-socials.js --report   # coverage per channel
```

## The read pass

`node tools/brand-socials.js --read` (header of `tools/brand-socials.js` has the rules) reads, through the project fetcher (robots.txt, one request a second a host, 6 hour cache): each brand's website home page and link-in-bio page; the Luma pages, Eventbrite event pages and MATO event pages those link (to tell a calendar from an event and to find the organizer or venue); the ma.to venue page of the slug we hold or of the Instagram handle; and the finder pages of the Eventbrite, Luma and ma.to events already on the map. Eventbrite search pages are not used (they answer 429 after about 30 fetches a run, and they name an organizer, never a handle).

What counts:

- A brand's own page names its own channels. One Instagram (or TikTok) account linked there is the brand's; several prove none of them, unless one is the handle we already hold.
- A handle a page offers for a brand that has none yet must carry a distinctive word of the brand's name (`handleFits`): Matcha Garden's Graph website is a zola.com registry page that links @zola, and two hand-kept ma.to slugs are the venues that host the brand (But First, Matcha at `cafilmlab`, Tenzo Matcha at `gather_les`); none of those became a handle.
- A ma.to venue counts when the venue page links the brand's Instagram account (ma.to's own `mato_at_ma.to` is left out).
- A Luma calendar the brand links (or whose `instagram_handle` is the brand's) is its calendar; its ICS is `https://api.lu.ma/ics/get?entity=calendar&id=<cal-id>`. A Luma event counts only when its calendar prints the brand's handle.
- An Eventbrite organizer counts when its page prints the brand's handle or its site, or when the brand's own page linked the event and the organizer has the brand's name.

## Wiring the finders onto data/sources.json

`node tools/brand-socials.js --wire [--apply]` takes every brand whose record holds a finder (proven by a page, or hand-kept on its source row) and runs one fetch and a dry parse per finder through the real adapter (`ingest/adapters/eventbrite.js`, `luma.js`, `mato.js`; every item they return carries `validation: "finder"`). It counts the upcoming dated events and how many of those are not on the map (no event with the same source URL, nor one on the same day under the same handle). With `--apply`:

- A source row with no schedule (manual or none) gets the finder with the most upcoming events. A row that already reads a finder or its own site keeps it. A row that read a single Luma event page moves to the calendar the read pass proved (the adapter otherwise falls back to whichever calendar id the event page names first).
- A watch-list brand with no source row gets a new row, with or without an event today, when a home city that `data/cities.json` lists can be found (its Graph profile place, then the finder's events). Its kind is `popup` when its name or handle says matcha, else `venue` (a hotel, a run club, a downtown association, a café that also pours matcha), so the adapter keeps only its matcha events (`needsMatchaFilter`). `seedFromSources` in the next watch links the watch-list account to the new row, so the hourly watch and the daily ingest read the finder with no extra Graph call.

### Rung 3 (2026-12-01)

115 brands with a finder, one dry parse each: 53 upcoming dated events today, all marked `validation: "finder"`, 9 of them not on the map.

| finder (the best one per brand) | brands | upcoming | new to the map |
|---|---|---|---|
| ma.to venue | 108 | 47 | 9 |
| Luma calendar (ICS) | 4 | 2 | 0 |
| Eventbrite organizer | 3 | 4 | 0 |

| action | brands | upcoming | new |
|---|---|---|---|
| already wired | 45 | 22 | 0 |
| set on a source row (4 ma.to; Matcha Beats Club and Sunday Culture moved from an event page to their calendar) | 6 | 2 | 0 |
| new source row (48 `venue`, 5 `popup`: kyotocoastmatcha, kyrumatcha, minimomatcha, moodymatcharitual, sabzmatcha) | 53 | 24 | 7 |
| kept its own site (Cha Cha Matcha reads chachamatcha.com; its ma.to venue is empty today) | 1 | 0 | 0 |
| not wired: no listed home city | 10 | 5 | 2 |

The seven new events on new rows: Momoko Mart x Bearly Awake Pop-Up (atlchinatown, Dec 13), Cookie Swap at The Row (cookbookcourtyard, Dec 12), Café Magnaye Pop-Up and the Tao of Clay Holiday Market (magnaye.sd, Dec 6), Sustainability Stroll (mysticmoonmarkets, Dec 12), BYOB Glaze Social (potterychicago, Dec 10), Merry Matcha Bowls Workshop (songbirdcoffeehouse, Dec 11). They reach the map on the next daily ingest, through the validation gate.

Not wired for want of a listed home city (Graph place empty or a town `data/cities.json` does not list, and the finder's events name none): bluewillowteaspot, 4bidden4ruit, drink.phe, goodfolks_happyhour (Eventbrite), lionpetalmarket (The Wag Holiday Market, Dec 5, new), saintsaidso, studio.bubby, thriftywhiskersvintage, unapologeticallyplussizemarket, whereshewore (Local Love Holiday Market, Dec 6, new). A person who knows the city can add the row by hand; the record has the finder.

### For a person to check

- **But First, Matcha** (`but-first-matcha`) reads `https://ma.to/venue/cafilmlab`, and **Tenzo Matcha** (`tenzo-matcha`) reads `https://ma.to/venue/gather_les`. Both venue pages link the host venue's Instagram account (@cafilmlab, @gather_les), not the brand's, so the hand-kept slug is the venue that hosted the brand once. They are left as they are; the venue's other matcha events would come in under the brand's name.
- **Eat Bubbles Nashville**: its Graph website is a Nashville Scene voting page; the hand-kept eatbubbles.com stays the site.

## Keeping it current (rung 4)

The hourly watch (`ingest/watch.js`) calls `refresh()` from `tools/brand-socials.js` right after it saves `data/watchlist.json` (never on `--dry`; soft, a failure is one warning line). It makes no Graph call:

1. Rebuild from the sources and the profile fields the watch just stored (website, bio, place). A new source row or a new watching (or event-producing) account gets its record here.
2. `changedIds` picks the records that are new or whose Graph-derived channels moved (a new website, a new link or TikTok in the bio). A quiet hour is zero, and the file is not rewritten for a timestamp alone.
3. At most `REFRESH_MAX` (15) of those are read, through the project fetcher, never an Instagram page: own site, link-in-bio page, the finder pages they link, the ma.to venue at the handle. The rest stay "changed" against the file and are read the next hour.
4. A brand whose finders that read changed is wired (`wire`, limited to those brands): a set schedule or a new source row, by the rules above.

`node tools/brand-socials.js --refresh [--no-fetch]` runs the same step by hand. After a merge brings new source rows, the committed file lags until the next hourly watch (or a `--refresh`); the test checks the builder over the merged data instead of the file, so it cannot fall behind main.

A handle or link-in-bio page that an own page offered is re-checked on every build with `fitsBrand` (the brand's name, or the brand's Instagram handle inside it), so a page proof that a tighter rule no longer accepts drops out without a fresh read. On 2026-12-01 that removed seven TikTok accounts and a link-in-bio page that pages which are not the brand's own had offered: a news site's (La Santa Cura's Graph website is sacurrent.com), a registry's (@zola), a stockist's (@shopkaleidos), a site builder's (@wix), a festival's partner (@lemonhearted), and a link-in-bio platform's own (@getflowcode, from Nami Matcha's flow.page link). A bare link-in-bio host is no one's page; flow.page is a link-in-bio host. The daily commit carries `data/brand-socials.json` (`COMMIT_PATHS` in `ingest/daily.js`); `tools/sync-checkout.js` unions it like any other data file. A full read pass (`--read`, about 6 minutes, nothing from Graph) is worth a re-run now and then, since it also re-checks brands whose Graph fields never moved and reads the finder pages of events new to the map.

## Finding new brands (round 3, `tools/brand-discover.js`)

```
node tools/brand-discover.js --collect --only mato,mato-sitemap,luma,eventbrite,eventbrite-pages
node tools/brand-discover.js --prove
node tools/brand-discover.js --apply
node tools/brand-discover.js --fill [--apply]
```

`--collect` reads the finders' own listings: the ma.to US city pages (nearest 18 events each) and the matcha event slugs the daily run's sitemap scan cached (`.cache/mato-sitemap.json` in the checkout that runs it, read only); the Luma discover places; the Eventbrite matcha search page of each of the 50 largest cities and the event pages it lists, one every 5 seconds (Eventbrite answered 429 after 42 fetches at one a second; at 5 seconds all 119 event pages read), remembered so a later run continues. `--prove` reads each venue, calendar or organizer page (organizers one every 4 seconds) and, when it names a site, the site, under the brand-socials rules (`fitsBrand`). `--apply`: a finder whose handle, or whose site's handle, is a known brand's joins that brand's record; a new brand whose name or handle reads as food or drink becomes a watch-list candidate (rows added only, written in the file's own indent and line endings) and a source row wired to its finder (kind `venue` unless it says matcha). An organizer that hosted one matcha event (a pilates or ceramics studio, a museum, a hotel, a networking series) is a host, not a pop-up brand, and is listed, not added.

`--fill` looks for the handle of every brand that has none on the public pages our data already cites for it (its source row's evidence links, its events' pages, its schedule page): exactly one handle that fits the brand's name, and not another brand's.

### Round 3 (2026-12-01)

| listing | events read | candidates | proven new | joined a known brand |
|---|---|---|---|---|
| ma.to city pages (39 US cities, 156 pages) and sitemap slugs (68 upcoming) | 17 + 42 | 33 venues | 0 (all 33 are brands we have) | 0 |
| Luma discover (25 places, 504 entries) | 4 matcha | 1 calendar | 0 (Dallas Matcha Club) | 0 |
| Eventbrite, 50 largest cities (41 listings) | 119 matcha | 41 organizers | 1 | 2 |

- New brand: **Haraz Coffee House Fishtown** (Philadelphia, PA; @hrzcoffeefishtown on its Eventbrite organizer page; kind `venue`, wired to its organizer; 1 upcoming event, already on the map).
- Joined known brands: **KinKa** (its organizer page prints @kinka_nyc; the row moved from its empty ma.to venue to the organizer: 2 upcoming classes, 1 new to the map) and **Vale Matcha** (its organizer's site valenow.com links @valematcha; the row keeps its ma.to venue, which lists the same event).
- Handles filled (`--fill`): Damo Tea House @damoteahousela (lamag.com), Izumi Matcha @izumi.matcha (kqed.org), Matcha Garden @matchagardencart (its zola.com vendor page), Tsukime Matcha @tsukimematcha (tsukimematcha.com/popups). Littlefoot Matcha's pages print two fitting handles (@littlefootlocal, @littlefootmatcha); left for a person. The other 71 brands with no handle have no page in our data but Instagram links. Brands with a handle: 257 of 359 (72%).
- Matcha organizers with no handle or site on their organizer page (leads for a person, nothing added): Love Matcha (Atlanta), Xochi Matcha + Wellness (Overland Park, KS), Leev Matcha Atelier (Las Vegas), The People's Matcha (Santa Clara), Jiaren Cafe's organizer (Santa Clara; its site jiarencafe.com, but our Jiaren record holds no site to compare).
- Hosts left out (17): Wynwood Marketplace (MatchaFest Miami; already watched), RESOBOX, Ermantourage's four Matcha + Meetup organizers, EastWest Collective, The Connection Strategist, Two Faced Ceramics, Metanoia Toolbox, Mat & Moov, JETSET Pilates, Saint_Nicholai, Tempo by Hilton Nashville, Dov & Company, MOCA Arlington, The Royal Sonesta.

What this says: the finders' public listings hold few brands we do not already have. Every US ma.to venue with a matcha event is known, Luma's public discover lists four matcha events, and Eventbrite's matcha search is mostly hosts. The new-brand yield sits where brands post (Instagram captions and stories, read by the watch); the finders are for validating their dates.

## Round 4 (2026-12-02): finder reader fixes from the audit

**Cause 16, Eventbrite times.** Two paths. (a) The city crawler (`ingest/lib/sites/eventbrite.js`) kept an event from the date-only search listing as all-day whenever its event page could not be read, and at one fetch a second Eventbrite answered 429 after about 40 pages: 40 of the 41 all-day Eventbrite rows on the map came this way (all `eventbrite:*` pseudo-sources). (b) The organizer blob (`upcomingEvents`, `ingest/adapters/eventbrite.js`) gives some organizers an end equal to the start (Dream Tea NYC: 11:00 to 11:00, while the page says 11:00 to 13:00): 8 rows. Fix: `pacedPages` reads event pages one every 4 s after a network read (none after a cached one), at most 40 a run, none after a 429; the adapter reads the page's JSON-LD (`ldTimes`) for any blob entry with no start time, no end time or an end equal to its start, and an end equal to the start is otherwise left empty; the crawler keeps a listing-only (all-day) event only within 3 days when its page was not read, so a later one waits for a run that reads it. A recurring event's page shows one date of the series (Dream Tea's Columbus Circle page moved from Dec 1 to Dec 3; Metanoia Toolbox listed Dec 15, page Dec 22), so a page's times count only for the same day. On the map today: 35 upcoming Eventbrite rows are all-day or end at their start (30 crawler, 5 Dream Tea); all 35 event pages read, 33 give times for the row's own day (the next run's reading replaces them under the same id), 2 are other dates of a series and stay as they are.

**Cause 17, ma.to towns.** MATO's `addressLocality` is the metro its listing sits under; the street line names the town (`1283 NW Maynard Rd, Cary, NC`, locality Raleigh). `streetPlace` reads the town and state from the street line; the adapter passes them (and the street address) only when the street names a town, never the metro (with no town in the street the extractor's fallbacks already place Bellevue as Bellevue, not Seattle), and the city crawler's `parseEventPage` prefers the street town over its locality. On the map today: 8 of 43 upcoming ma.to rows change town (amatō at Maynard Crossing 3 x Raleigh -> Cary; Mellobun at Ever After Wine, Sacramento -> Elk Grove; Celeste at Sephora Old Town, Washington -> Alexandria and at Faherty Mosaic, Washington -> Fairfax; After School Coffee House at Culture DC, Arlington VA -> Washington DC; Culture Wave Collective at Knock Twice, Detroit -> West Bloomfield Township), and 25 gain their street address.

Tests: `test/brand-socials.test.js` on `test/fixtures/brand-socials-pages.json` (the ld+json blocks of the Dream Tea and Matcha Clouds event pages and the amatō and Mellobun ma.to pages, read 2026-12-02).

**Four matcha organizers with no handle**, wired as `popup` sources keyed to their organizer page (`instagram` null: the page prints no handle or site): Love Matcha (Atlanta, 1 upcoming, new), Xochi Matcha + Wellness (Overland Park, KS, 1, on the map), Leev Matcha Atelier (Las Vegas, 1, new), The People's Matcha (Santa Clara, 2, new): 5 upcoming finder-validated events, 4 new to the map. For a person: the watch list holds @thepeoplesmatcha (Graph website a linktr.ee page we cannot read), very likely the same brand, but no readable page ties the handle to the organizer; and the map holds a Leev event on Dec 6 (`1baa72e3355b`, from the old `eventbrite:leev-matcha-atelier` pseudo-source) that its organizer page no longer lists.

## Round 5 (2026-12-02): mention candidates from the watch's own reads

`ingest/watch.js`, where a non-host account's items are processed (after the host branch), collects the @handles its own Instagram posts name (`wlib.mentionsIn`): only posts with a matcha word or pop-up intent; never a handle the caption rules reject (`junkReason` short, common or generic; `isGenericTag`), except that a place word plus a brand word is a real account (@dallasmatcha) while a bare place (@texas) is not; never a handle on the list (hosts included), in sources, our own (`OWN_HANDLE`) or the poster's. Before the save, `wlib.addMentions` adds at most 20 a run (`WATCH_MENTION_CAP`) as candidates (`found_via: "mention"`, `found_from` the permalink, notes the caption around the handle), best first: 2 points for a date in the caption, 1 for a place, 1 for a matcha word, 1 less for a post naming more than five new handles (a vendor or performer list). The rest wait in `.cache/mention-wait.json` for later runs (dropped after 14 days or once the list knows them); a dry run counts and writes nothing. The planner, pacing, cadence and fast lane are untouched.

Dry estimate (read-only, main checkout): the stored captions give nothing to read. `data/watchlist.json` `recent` keeps 80 characters (1 of 2,511 has an @), `data/events.json` has no `source_text` and its descriptions carry no @handle (0 of 311 Instagram events), and the review queue keeps no caption: 0 new handles. As a stand-in for brand-written pop-up text, 248 ma.to event descriptions (often a pasted caption): 157 read as pop-up or matcha, 7 of them name new handles, 29 distinct handles in all, 22 of them from one holiday-market vendor list (hence the list rule).

Cost against the spare room: 164 hourly runs in the main checkout's `.cache/watch.log` used 6,531 of 21,495 allowed Graph calls (39 of 131 a run), about 92 spare a run, 2,200 a day. A mention candidate costs one light Graph read; one whose posts carry no matcha is dropped on it (`dropIfNoMatcha`), one that stays is read at candidate cadence. The cap holds the first reads to at most 20 a run (480 a day, under a quarter of the spare). Expected: a first-week backlog (every watched account's recent posts are new to the rule: about 900 accounts x 18 posts, at the stand-in rate a few hundred handles) drains at the cap in one to two days, then about 10 to 30 new handles a day from new posts, most dropped after their one read.

## Coverage

Rung 2 (2026-12-01, first read pass: 373 pages read, 50 closed by robots.txt, 157 failed, no 429), 357 brands (Mira Matcha's watch-list record folded into its source row once its ma.to page gave the handle):

| channel | brands | from a page | from Graph | hand-kept |
|---|---|---|---|---|
| instagram | 251 (70%) | 138 | 101 | 12 |
| tiktok | 53 (15%) | 40 | 5 | 8 |
| website | 109 (31%) | 0 | 94 | 15 |
| link_in_bio | 54 (15%) | 1 | 53 | 0 |
| eventbrite | 3 (1%) | 1 | 0 | 2 |
| luma | 5 (1%) | 5 | 0 | 0 |
| mato | 108 (30%) | 106 | 0 | 2 |
| newsletter | 0 | 0 | 0 | 0 |

Brands with an event finder: 42 before the read, 115 after. Almost all of the gain is ma.to: 68 new venues (6 on source rows, 62 on watch-list brands with no source row), each a venue page that links the brand's own Instagram account; all 40 hand-kept venue slugs but the two venue cases above are now proven by their pages. Misses: ma.to 249 brands (146 venue pages 404 at the handle, the rest had no handle to try), Eventbrite 354, Luma 352.

What did not work: link-in-bio pages are mostly closed (linktr.ee 48 closed by robots.txt, beacons.ai 3 answer 403; linkin.bio 2 and hoo.be 1 read). Eventbrite organizer pages rarely print a handle: none of the 76 organizers behind Eventbrite events on the map named a brand on our list by handle or site (The People's Matcha's organizer page has the brand's name and nothing else; a name alone is not proof, so it stays unlinked). The one new organizer (Good Folks Happy Hour) came from the brand's own Graph website, a vanity `*.eventbrite.com` page. Partiful links (3) are kept as leads. Some watch-list brands that gained a ma.to venue are venues or organizers rather than matcha brands (atlchinatown, downtown_dallas, hotelsaintaugustine, miamirunclub); their venue pages list every event, so the wiring gives them kind `venue` (matcha events only).

Rung 1 (2026-12-01, offline build from the two data files, no page read yet): 358 brands (239 source rows, 119 watch-list accounts with no source row).

| channel | brands | from a page | from Graph | hand-kept |
|---|---|---|---|---|
| instagram | 244 (68%) | 0 | 226 | 18 |
| tiktok | 18 (5%) | 0 | 5 | 13 |
| website | 108 (30%) | 0 | 93 | 15 |
| link_in_bio | 54 (15%) | 0 | 54 | 0 |
| eventbrite | 2 (1%) | 0 | 0 | 2 |
| luma | 0 | 0 | 0 | 0 |
| mato | 40 (11%) | 0 | 0 | 40 |
| newsletter | 0 | 0 | 0 | 0 |

The 114 brands with no Instagram handle are source rows found on a finder or a site (75 of them pop-ups); the read pass looks for their handle on those pages. Seven Luma pages and four Eventbrite event pages sit in `leads` until the read pass resolves them. linktr.ee holds 48 of the 54 link-in-bio pages, and its robots.txt closes it to our agent (`ingest/lib/sites/linktree.js`), so those are recorded but not read.
