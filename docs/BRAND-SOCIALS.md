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

## Coverage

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
