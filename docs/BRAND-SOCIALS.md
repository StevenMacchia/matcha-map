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
