# Matcha Map: spec

Verdict: a quiet static map of matcha pop-ups in the US. Find one near you on a given day. Data comes from a small pipeline plus manual paste. No scraping of Instagram or TikTok.

## 1. What it does

The site shows where and when matcha pop-ups happen across America. It is for people who want to find one near them today, this weekend or next week. Each pin is one dated event with a place, a time and a link to the source post.

It is not a review site. It is not a store finder for permanent cafes. Pop-ups and limited-run events only. A permanent shop appears only when it hosts a dated event.

## 2. Source record

`data/sources.json` is an array of sources. A source is a brand we follow. Schema: `data/schema/source.schema.json`.

| Field | Meaning |
|---|---|
| id | Slug, unique. |
| brand | Display name. |
| kind | `popup`, `cafe`, `venue`, `tea-brand`, `organizer` or `festival`. What sort of source it is; definitions in `data/KINDS.md`. By default the site shows matcha events of kind `popup`, `cafe`, `organizer` and `festival`; `venue` and `tea-brand` sit under Show > More filters. |
| category | `matcha`, `coffee`, `boba`, `bakery`, `dessert` or `other`. What the brand mainly serves; `matcha` for everything today, the rest are for later expansion. |
| kind_note | One short line on why, for anything that is not `popup`; null otherwise. |
| home_city, home_state | Where the brand is based. State is two letters. |
| website | Brand site, or null. |
| instagram | Handle without `@`, or null. |
| tiktok | Handle without `@`, or null. |
| schedule_url | Linktree, Eventbrite organizer, Partiful, Shopify or Squarespace events page, or null. |
| schedule_kind | `website`, `eventbrite`, `partiful`, `linktree`, `ics`, `rss`, `manual`, `none`. |
| adapter | Name of the ingest adapter that reads it. |
| active | Bool. Inactive sources are skipped. |
| notes | Free text. |
| added | Date added. |
| verified | Date a human last checked the handles. |

Example:

```json
{
  "id": "example-matcha-co",
  "brand": "Example Matcha Co",
  "kind": "popup",
  "category": "matcha",
  "kind_note": null,
  "home_city": "Los Angeles",
  "home_state": "CA",
  "website": "https://example.com",
  "instagram": "examplematcha",
  "tiktok": null,
  "schedule_url": "https://example.com/events",
  "schedule_kind": "website",
  "adapter": "website",
  "active": true,
  "notes": "Posts pop-ups two weeks ahead.",
  "added": "2026-11-22",
  "verified": "2026-11-22"
}
```

## 3. Event record

`data/events.json` is `{generated, events: [...]}`. Schema: `data/schema/event.schema.json`.

| Field | Meaning |
|---|---|
| id | Stable. Hash of source id + start + venue. |
| brand, source_id, handle | Who. Handle is the social handle the event was seen on, or null. |
| source_url | The post or page the event came from. |
| title | Short event name. |
| start | ISO 8601 with offset, local to the venue. |
| end | ISO 8601 or null. |
| tz | IANA zone. |
| all_day | Bool. |
| venue, address, city, state, zip | Where. Address is the street. State two letters. Zip or null. |
| lat, lng | Coordinates, or null if not geocoded. |
| geocode_source | `nominatim`, `mapbox`, `manual`, `none`. |
| confidence | `confirmed`, `likely`, `unsure` (below). |
| status | `upcoming`, `past`, `cancelled`. |
| first_seen, last_seen | ISO timestamps. |
| extracted_by | `rule`, `llm`, `manual`. |
| image | `{url, local, credit, width, height}` or null. The post or page photo: `url` is the remote image, `local` the downloaded copy under `site/img/events/` (null if the download failed), `credit` the brand handle or source host, size read from the file header. |
| posts | `{instagram, tiktok, other}`, each a URL or null. Instagram `/p/` and `/reel/` links and TikTok video links go in their own key; the source page goes in `other`. |
| menu | Array of up to 8 short strings (40 chars or fewer, lowercase): flavors and items the source names, such as `strawberry matcha`, `ube latte`, `hojicha`. `[]` when unknown. |
| price | String or null, as stated: `$7–9`, `from $6`, `free`. |
| description | String or null, up to 200 chars: a cleaned first line of the caption or event description (no URLs, hashtags, mentions or emoji). Only from the brand's own words, never a scraped date line. |
| links | `{website, instagram, tiktok}` of the brand (profile URLs), copied from the source record. |

All six new fields are required keys and nullable. A field is filled only when the source really gives it. Existing events are migrated on load (`migrateEvent` in `ingest/lib/write.js`): image null, posts from `source_url` when it is an Instagram or TikTok post, menu `[]`, price and description null, links from the source.

Images are the brands' own public promo photos, shown with credit and a link back to the post. Each is downloaded once to `site/img/events/<event id>.<ext>` (jpg, png or webp, 2 MB or less, at most 2 redirects, robots.txt honored, 1 request per second per host) because Instagram CDN links expire. The remote URL is kept as the fallback; the site prefers the local copy.

Confidence:

- confirmed: date, time and address all read from the source.
- likely: one field inferred, for example the time is missing.
- unsure: extracted by a model, or from a caption with ambiguity.

Example:

```json
{
  "id": "a1b2c3d4e5f6",
  "brand": "Example Matcha Co",
  "source_id": "example-matcha-co",
  "handle": "examplematcha",
  "source_url": "https://example.com/events/spring-popup",
  "title": "Spring pop-up at Sunny Books",
  "start": "2026-12-06T11:00:00-08:00",
  "end": "2026-12-06T15:00:00-08:00",
  "tz": "America/Los_Angeles",
  "all_day": false,
  "venue": "Sunny Books",
  "address": "123 Main St",
  "city": "Los Angeles",
  "state": "CA",
  "zip": "90012",
  "lat": 34.0522,
  "lng": -118.2437,
  "geocode_source": "nominatim",
  "confidence": "confirmed",
  "status": "upcoming",
  "last_seen": "2026-11-22T18:00:00Z",
  "first_seen": "2026-11-20T09:00:00Z",
  "extracted_by": "rule",
  "image": { "url": "https://cdn.example.com/spring.jpg", "local": "img/events/a1b2c3d4e5f6.jpg", "credit": "@examplematcha", "width": 1080, "height": 1350 },
  "posts": { "instagram": "https://www.instagram.com/p/AbC123/", "tiktok": null, "other": "https://example.com/events/spring-popup" },
  "menu": ["strawberry matcha", "ube latte", "hojicha"],
  "price": "$7–9",
  "description": "Our spring pop-up is back at Sunny Books.",
  "links": { "website": "https://example.com", "instagram": "https://www.instagram.com/examplematcha/", "tiktok": null }
}
```

Rules:

- Times are local to the venue.
- If only a date is known, `all_day` is true and start is 00:00 local.
- Events are deduped by id.
- An event not seen in 14 days from a live source is kept, and its confidence drops one step.
- Past events are kept 30 days, then dropped from the site file.

What is published (the owner's rule, 2026-12-01: "Should never post ANYWHERE including Triangle for pop up events unless it's validated in Instagram / OCR in the image or event finders"). One predicate, `validated(event)` in `ingest/lib/validated.js`, decides; every publisher uses it: `site/data/events.json` and `events-slim.json` (the map), the city, state, brand, event and weekend pages with their JSON-LD and sitemap, the feeds, the brand extras, the social outbox and the flyers. When the ingest gate has written `validated_by` (`caption`, `ocr`, `finder`, `manual`: a source prints the date, docs/VALIDATION.md), the event is validated whatever its confidence, status or place say (a city-only event shows in the map's "without a place yet" row, with no pin); `unsure` is then a label the card, the weekend page note and the feeds' `STATUS:TENTATIVE` show, not a filter. Without the field the predicate derives the evidence: the event is validated only when it is not `unsure`, names a venue or a street, and its evidence is (a) an Instagram caption read through the Graph API (`via: "graph"`), (b) OCR of that post's image (`graph-ocr`), or (c) an event finder or publisher: ma.to, Eventbrite, Luma, allevents, Meetup and the other listing sites, a host feed or page (`data/feeds.json`, market rosters, a brand's own site or calendar), or a newsletter or brand page read by the sweep or by hand (only when a page that is not a social post backs it). Not validated: series-rule projections, hashtag sightings, search snippets (TikTok, Instagram, Reddit, Mastodon, Bluesky), model readings, press reads (gnews, roundups), permits, Yelp, and any event whose reader the record cannot name. Every event keeps `via` (the reader, set where the candidate is made and derived for older records) and `validated: true|false` (written by `writeEvents`); `data/events.json` keeps all of them for review, `site/data/events.json` gets only the validated ones. `node tools/validated-report.js` prints what the rule keeps and drops.

Owner, 2026-12-03: "we need to fix that and revert whatever even if the pins dont show up we need them on the site and have pages". Since then the rule above decides the map's pins (`tools/slim-events.js`, `site/app.js`), the social outbox and the flyers only. Every other publisher (event, city, state, brand, world and weekend pages, feeds, sitemap, `site/data/events.json`) carries every event the junk rules keep, an unvalidated one written with its `hold` reason and `validated: false` and shown as unconfirmed (the `unsure` treatment: "Date not confirmed", STATUS:TENTATIVE). Never listed unvalidated: series projections and events not open to the public (`ingest/lib/validate.js` `gateEvents`, `neverListed`).

## 4. Adapters

Each adapter is a module at `ingest/adapters/<name>.js`:

```js
export default {
  name: "eventbrite",
  matches(source) { /* true if this adapter reads this source */ },
  async fetch(source, ctx) { /* returns RawItem[] */ },
};
// RawItem = { source_url, text, html?, published_at?, hints?: { start?, venue?, address? },
//   image_url?, posts?: { instagram?, tiktok? }, description?, price_hint? }  (all optional; set only when the source gives them)
```

### Event sites (crawlers)

Besides per-source adapters, `npm run discover` runs one crawler per public event site: `ingest/lib/sites/<name>.js` exports `{ name, host, discover(ctx) -> { items, candidates, leads?, stats } }`. Sites, in order (the order is also the duplicate priority, real sources first): `mato` (ingest/lib/mato-city.js), `luma` (discover places + paging API), `eventbrite` (city search pages + event pages JSON-LD), `dostuff` (16 city sites with a matcha search page), `meetup` (public search, Apollo state in the page), `linktree` (bio and link titles of known brands on linktr.ee or beacons.ai; linktr.ee's robots.txt disallows us, so only Beacons pages are read), `allevents` (city pages, JSON-LD, FAQ times). Flags `--no-<name>` and `--only <name>`.

Rules for every crawler: robots.txt first (skip on 401/403/429 or a Disallow of /), project User-Agent, 1 request per second per host, the 6-hour cache, 300 network fetches per site per run, stop for the run on HTTP 429 or 403, prefer sitemaps, JSON-LD and embedded page JSON, no endpoint that needs a login, never instagram.com, tiktok.com or facebook.com, matcha events only. A RawItem carries `source_hint`: the source it belongs to. Events from a site that no source reads get the pseudo-source `<site>:<organizer slug>` (kind popup, or organizer by the title rule; category matcha; brand = organizer; handle and `links.instagram` only when the page gives an Instagram handle). A new organizer becomes a watchlist candidate with `found_via: search`, `found_from: <site>` and a note `site=<name>; org=<slug>; home=City, ST; brand=...`. The same title on the same day from two sites keeps the better-ranked one; Allevents events are never "confirmed". Linktree schedule links go to `data/discover-leads.json` under their source id. Eventbrite organizer pages are also an adapter (`ingest/adapters/eventbrite.js`, embedded `upcomingEvents`). Checked and skipped: Yelp (robots disallows all), Posh, Partiful, Resident Advisor; TikTok, Instagram and Facebook are never crawled.

Pipeline: adapters return RawItems. A shared extractor turns each into event candidates (rules first, optional LLM step). The geocoder fills lat/lng. The writer dedupes and writes `data/events.json`. Adapters never touch the map. An Instagram or TikTok adapter drops in later with the same shape.

### Sources nobody else uses (rung 23)

Four more crawlers in `ingest/lib/sites/` follow the same rules and shape; their pseudo-source prefixes are `permits:`, `markets:`, `feeds:`, `bluesky:`.
- `permits`: open-data permit tables (Socrata and one ArcGIS service; dataset ids, fields and the query are in the file header). A matcha name on a temporary food, special event or street-use permit becomes an all-day event, confidence "likely", description "Temporary food permit on file". Licences already running for more than 14 days are skipped. Deduped against existing events by brand and day.
- `markets`: vendor pages of recurring markets (config in the file). A matcha vendor on a page that lists dates becomes one event per date, vendor and dates from the same page; a roster without dates yields a watch-list candidate only. Renegade Craft Fair has a dedicated reader (city, dates and vendor grid per fair page).
- `feeds`: RSS/Atom list in `data/feeds.json` (city outlets, plus Google Alerts feeds the owner pastes in). Items need a matcha word and a pop-up word, a brand in the headline, and a future date and place the extractor finds in the text. Only the feed files are fetched.
- `bluesky`: Bluesky's open search API (`api.bsky.app`), four queries, posts under 45 days old with a US place and a future date; `published_at` is the post time.
- `ingest/lib/embed-captions.js`: public Instagram and TikTok embed pages for a link a person pasted into `data/inbox/`, with a hard inbox-only check, a cap of 30 per run and the host's robots.txt. Both hosts disallow the embed path today, so it fetches nothing until that changes. Hook for the manual path: `raw = await enrichFromEmbed(raw, { fetcher, file, state })`.

## 5. Instagram and TikTok: the honest rules

We do not scrape those apps behind their login walls or around their bot checks. It breaks their terms and gets blocked. So:

- No scraping with logged-in cookies.
- No headless-browser evasion.
- No bypassing bot detection.

What we do instead:

- Instagram Graph API: needs a connected Instagram business or creator account and a Meta app. Wired as an adapter, off until keys exist.
- TikTok Display API or Research API: needs an approved app. Wired as an adapter, off until keys exist.
- oEmbed: only for a single public post URL a human pasted. Instagram oEmbed needs a Meta app token. TikTok oEmbed (`https://www.tiktok.com/oembed`) is open and returns title and author for a public video URL.
- Manual paste (section 6) is the main way the map stays fresh while coverage grows.

The watch list. `data/watchlist.json` holds every account the map watches: handle, status (candidate, watching, quiet, dropped), when it was last checked, hits and a cadence. Watching accounts with a pop-up in the last 30 days are checked every 24 hours, other watching accounts every 72, quiet ones every 168. An account goes quiet after 90 days without a dated pop-up, and a candidate with none in 60 days is dropped. A candidate becomes watching on its first dated pop-up. `npm run watch` does the checking through the shared pipeline; `--promote` turns watching accounts with hits into records in `sources.json` for a human to finish.

Search snippets (rung 19). `ingest/lib/sites/social-search.js` is a crawler like the event sites but it opens no page of tiktok.com or instagram.com. It sends Tavily Search queries (include_domains tiktok.com and instagram.com, time_range month, 20 results) for 12 rotating cities times three query shapes plus four hashtag-style queries (40 credits a run; caps in `data/tavily-budget.json`: 120 per run, 900 per month, counted locally; the crawler logs and stops at a cap). TikTok video results go to TikTok's open oEmbed (1 request per second) for caption, author and thumbnail; Instagram results keep snippet and title only. Text goes through the normal extractor: an event needs a calendar date, a city named in the text (a hashtag never counts) and a future start; confidence is `likely` at most, `unsure` without a time or address. Events belong to `tiktok:<handle>` or `instagram:<handle>` pseudo-sources, or to the real source that owns the handle; `posts.tiktok` or `posts.instagram` holds the post. Every creator in a matcha pop-up result becomes a watch-list candidate (platform tiktok or instagram, found_from tavily); a due TikTok account is re-checked by a Tavily query, never by fetching tiktok.com.

By handle (rung 22). `npm run watch` checks every due Instagram and TikTok account on the watch list with one Tavily query `"<handle>" matcha` (include_domains instagram.com or tiktok.com, 10 results, past month; a domain path such as instagram.com/<handle> returns nothing, so the handle goes in the query). Order: accounts with a hit, then watching, then candidates, oldest last_checked first; caps per run `WATCH_IG_CAP` (60) and `WATCH_TT_CAP` (40) credits, counted in `data/tavily-budget.json`; accounts past a cap stay due. A result counts for the account when its text names the handle. `ingest/lib/sites/ig-caption.js` reads the post date and handle from the og:description shape (`<n> likes, <m> comments - <handle> on <Month D, YYYY>: "<caption>"`), the snippet tail (`- @handle on <date>.`), `Video by <name> on <date>` and raw-content `Posted:` lines; English month names only, other-language dates are not read. `published_at` is that date, so "tomorrow", "this Saturday" and "this weekend" resolve against the post, never against today; a relative day that resolves before today is dropped, and a post without a trusted date gives no relative-date events (explicit dates still count). The caption used for the event omits the header and the page's own dates. Tavily's `include_raw_content` costs no extra credit; it is requested and read only for results that already passed the matcha filter (capped at 1,500 characters) and supplies the `Posted:` date and author when the snippet lacks them. City search adds neighbourhood queries (New York, Los Angeles, San Francisco Bay Area lists in `HOODS`) and hashtag forms, rotated so a run stays near 30 credits; a post that names a neighbourhood but no city is filed under that neighbourhood's city. MarketSpread (`adapters/marketspread.js`, robots allows all): a vendor page lists markets but no dates, so the adapter reads each market's next event pages and creates an event only when the event page itself names the vendor as attending.

Discovery. `npm run discover` adds candidates from: @mentions and collabs next to pop-up words in captions the pipeline holds (inbox, cache, Graph results), Instagram hashtag search through the Graph API, the Brave Search API for `site:instagram.com` queries (key needed), and the public MATO and Luma listing pages within robots.txt. Every source is official or open. Nothing logs in, and nothing evades a check.

For brand websites and schedule pages:

- Respect robots.txt and rate limits.
- Identify with a plain User-Agent that names the project and a contact.
- Cache fetches.
- Never store personal data about commenters or followers. Store only the brand's public event facts.

## 6. Manual intake

Run `npm run ingest -- --paste`, or drop a file in `data/inbox/*.txt`. Steven pastes a post URL and/or caption.

The extractor reads, by rules: date words ("this Saturday", "Dec 6"), times ("11am-3pm"), street-address patterns, and "@venue". It asks nothing. It writes a candidate with confidence `unsure` or `likely`.

If env `CLAUDE_API_KEY` is set, an optional Claude step (model `claude-sonnet-5-5`) improves the candidate. It must work without the key.

## 7. Geocoding

- Nominatim (OpenStreetMap), with a required User-Agent, at most one request per second.
- Disk cache at `data/geocache.json`, keyed by the normalized address.
- Mapbox instead, if `MAPBOX_TOKEN` is set.
- Manual lat/lng overrides go in `data/overrides.json`, and win over any geocoder.

## 8. The site

A static page in `site/`. Plain HTML, CSS and JS. No build step to run it. MapLibre GL JS from a pinned CDN version over OpenFreeMap vector tiles, with the required OpenStreetMap attribution. It reads `site/data/events.json`, written from `data/events.json` by the ingest step with only the validated events (section 3, "What is published").

Phone first at 390px, then 1440px.

Features:

- Clustered pins.
- Date picker.
- Filters: Today, This weekend, Next 7 days.
- "Near me" through browser geolocation. Asked only on tap, never on load.
- A list view that mirrors the map.
- A card per event: brand, when, address, a link to the source post. Few words.
- Confidence shown as one small word, only when it is not confirmed.
- What counts (see data/KINDS.md): every event carries `kind` and `category` copied from its source. The default for everyone is the map of 2026-11-28 again (Steven, 2026-12-04: "revert back to what was getting us all the views with the many different stores shops"; it had been narrowed on 2026-12-01 to pop-ups and dedicated matcha places): `FILTER_DEFAULT` in app.js, category `matcha`, every kind (popup, cafe, organizer, festival, venue, tea-brand), unconfirmed on, matcha places on, cafés with matcha on the menu on, brand pins on. Event pins stay validated-only (tools/slim-events.js). One "Show" pill in the filter row, after the date chips, opens a small popover (a positioned panel, not a dialog; closes on outside tap and Escape). "On the map" holds a view row of three radio choices, the same as the first-open card's (Everything, Pop-ups and shops, Pop-ups only), then the three layer switches they set ("Matcha places", "Cafés with matcha on the menu", "Pop-up brands"; a mix of switches that is none of the three views leaves no radio checked), then Next visit, then one closed "More filters" fold with Unconfirmed, Chain cafés, the kinds (Pop-ups, Cafes that pop up, Classes and meetups, Festivals, Hosts and venues, Tea brands) and the categories (Matcha, Coffee, Boba, Bakery, Dessert, Other). The fold opens by itself when a choice inside it differs from the default. A count badge ("Show · 3") counts the choices that differ from the default; a picked view is not counted. A city view with cafés turned off says so in one list line ("19 cafés with matcha on the menu · Show"); its Show turns them on for that visit only. Chain cafés (a row with `chain: true`, set by `tools/mark-chains.js`: a name with 8 or more rows, or one on `data/chains.json`) were kept off the map on 2026-12-01 and draw again since 2026-12-04 (Steven: "show chains on the map after the initial mascot helper asking the user what they want to see"): they are cafés, so they show with the cafés layer (Everything, the default) and never in Pop-ups and shops or Pop-ups only; a "Chain cafés" switch under More filters, on by default, hides them and is saved with the other Show switches. They stay off the city pages and out of the pop-up pairing. The first-open card (2026-12-04, it replaced the 2026-12-01 Mattie nudge): on a visitor's first open, after the intro and once the map has settled, a native modal dialog with Mattie asks "What should the map show you?" with Everything (the usual pick, the default), Pop-ups and shops, Pop-ups only, and Decide later. A pick is saved through the Show switches' own keys plus `matchamap.view`, applied on every later open on that device and never asked again there; Decide later, Escape or a tap outside keep the default and ask again on the next visit. Any change in Show answers it too. Never over an open card, the Show menu, the list, a tour, a link to one item or a browser under automation; `?view=1` shows it for review. Nothing is sent anywhere. Stored choices carry a version (`matchamap.filterv`, 3 since 2026-12-04); a visitor whose choices predate it starts once from the default and gets the card. On phones (640px and under) the date chips keep their sideways-scrolling row and Show, Near me and the zip box sit in a second, non-scrolling row. The choice is kept in localStorage. Cards and rows show the kind as a tiny muted word only when it is not a pop-up.
- Zip search: a zip field and Go button next to "Near me". The first use loads `site/data/zips.json` (GeoNames centroids, CC BY 4.0), flies to the zip at zoom 10, drops Chasen there, sorts the list by distance and keeps the zip in localStorage. A "Near 27601 · Clear" row sits under the chips. An unknown zip shakes the field and says "No such zip" for 3 seconds. Near me and a zip clear each other.

Look: quiet. No dashboards, no gamified chrome, no gradients for their own sake.

## 9. Non-goals for v1, open questions

Non-goals:

- Accounts, saved lists, notifications.
- Reviews, ratings, menus, prices, ticketing.
- Outside the US.
- Any scraping of Instagram or TikTok.
- A backend. The site is static files.

Open questions:

- Who reviews `unsure` events before they show? (Since 2026-12-01 an `unsure` event shows only when a source prints its date (`validated_by`), with the label; one with no `validated_by` waits in `data/events.json` and `data/review/`.)
- Do we ask brands to submit events directly?
- Does the Graph API route get used, or does paste stay the whole story?
- When does the pipeline run: by hand, or on a schedule?

### Storefronts (rung 21)

A third layer for permanent matcha shops, from `site/data/shops.json` (`{generated, attribution, shops[]}`; each shop has id, name, lat, lng, address, city, state, zip, website, instagram, phone, opening_hours (raw OSM string), cuisine, source `osm` or `brand`, osm_url, fetched). Built by `npm run shops` (OpenStreetMap through Overpass plus the cafe-kind brands; see README).

- Pin: the `s-shop` symbol in `characters.svg` (a small shop with a striped matcha and cream awning, a round window, a door and a tiny cup sign; no face), about 26px. Its own clusters (soft mint, a count pill under the shop). Drawn under event pins and above brand mochi. Loaded after events and brands, so first paint never waits for it.
- Show popover: a "Matcha places" switch (on by default) and "Also show cafés with matcha on the menu" (off by default), each remembered under its own key (`matchamap.shops`, `matchamap.serves`); the badge counts either when it differs from the default.
- Card: the shop icon beside the name, the small word "Shop", the address, the raw hours on one line (truncated with the full text in a title), pills Website, Instagram, Directions, and a "Data: OpenStreetMap" line linking to the OSM page. No photo: a drawn placeholder (the shop symbol, the name, the city).
- List: a "Shops" section after Pop-ups and Brands. At country zoom it is one count line ("412 shops · zoom in"); rows appear from zoom 8, sorted by distance when Near me or a zip is active, otherwise by name, capped at 80 rows.
- About carries the OpenStreetMap ODbL line.
