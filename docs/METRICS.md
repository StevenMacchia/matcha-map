# Metrics: what is counted and how

Branch `claude/lane-metrics-962e28`, not deployed. Dashboard at `/m/` (noindex, token gate), data from `GET /api/metrics`.

## What is counted

- **Page views** (`functions/_middleware.js` -> `functions/_lib/metrics.js`): every GET that answers 200 with HTML, except `/api/*` and `/m/*`. Per view: day, path (first 90 chars), path group (home, city, state, brand, event, weekend, other), US state from `request.cf.regionCode` (country code outside the US, `??` unknown), device class (mobile, tablet, desktop), referrer host (`direct`, `(this site)`, or the host), visitor class, and on a map open from a city page that page's tag (below).
- **Bot or human**: bot when `request.cf.verifiedBotCategory` is set, the user agent is empty, or it matches the crawler list (`BOT_UA`: bot, crawl, spider, slurp, facebookexternalhit, preview, headless, lighthouse, python-requests, curl and similar). Everything else is human. Bots are counted as views and visitors, and left out of every other chart.
- **Unique visitors per day**: a row `mv:<day>:<salted SHA-256 of address + user agent + day>` with a two-day TTL. First sight of the hash that day marks the view `u:1`. The address is never stored, the hash cannot be turned back, and it changes every day, so nobody can be followed across days.
- **Feature taps** (`site/metrics.js` -> `POST /api/ev`): map moved, zoom in/out, pin tap, card opened (event or shop id), I'm going, Directions, Calendar, Share, Near me, search, date filter, list tap, Promote, Report, alerts sign-up, theme toggle. The Mattie nudge to the filters (`nudge_shown`, `nudge_show_cafes`, `nudge_not_now`) and `serves_auto` were counted from 2026-12-01 to 2026-12-04; the nudge and the sparse-view rule are gone (the 2026-11-28 view is the default again), so those names only hold old rows. The first-open card that replaced the nudge ("What should the map show you?") sends nothing: the visitor's pick stays on their device. No identifiers. Nothing is sent when `navigator.doNotTrack` is "1" or `globalPrivacyControl` is true.

## Real people (from 2026-12-24)

The "human" class above is only "not a declared bot". From about December 15 to 23 it was mostly crawlers passing as desktop browsers: on December 22, 4,308 "human" visitors made 82 taps, 98% were desktop, and most opened a deep page as their first of the day while naming this site as the referrer. Do not steer by it.

- `site/metrics.js` sends `{ k: "visit", v: <referrer host>, p: <path> }` once per page load, after the first trusted touch, mouse, wheel or key event, and never when `navigator.webdriver` is set.
- `POST /api/ev` writes one `mf:` row for it, with `u: 1` on the first of the day for that salted hash (`mr:<day>:<hash>`, two-day TTL, same hash as page views).
- `GET /api/metrics`: `series[].people` (null before counting began) and `windows[w].real` (`people`, `visits`, `referrers`, `states`, `countries`, `groups`, `devices`; all but `visits` and `groups` count each person once a day).
- Misses: anyone with Do Not Track or Global Privacy Control, and anyone who leaves without touching the page. So it is a floor.

## City pages to the map

Every link from a city page into the map carries `from=city:<slug>` (`/?city=raleigh-nc&from=city:raleigh-nc`, `/?event=<id>&from=...`, `/?shop=<id>&from=...`; built by `toMap()` in `tools/city-v2.js`; the header's "Open the map" on a city page goes to `/?city=<slug>&from=city:<slug>` too). `test/city-map-links.test.js` checks every committed city page. Without the tag a map open from a city page is a plain home view with referrer `(this site)`, indistinguishable from any other.

- **Page view row**: when the URL has `from` in exactly that shape (`city:` and a slug of lowercase letters, digits and hyphens, at most 60), the row gets one more field, `f`. Any other value is dropped, so the field never holds text a visitor typed. Rows without the tag are unchanged.
- **Tap row**: `site/metrics.js` reads the same tag from the map's URL once at load and sends it as `f` with every tap of that visit; `/api/ev` keeps it only in the same shape and stores it as `f` on the tap row.
- **Rollup**: `entry` (human map opens per tag) and `entryFeature` (human taps made in a tagged visit, per feature). Days rolled up before this existed have neither and read as zero.
- **Read it**: `GET /api/metrics`, `windows["24" | "7" | "30"].fromCity`: `cityViews` (human views of city pages, the same number as the `city` path group), `mapOpens` (human map opens from a city page), `pages` (top 15 tags by map opens), `features` (every feature with its count in those visits: `pin_tap`, `card_open`, `directions` and the rest). The dashboard at `/m/` shows it as "City pages to the map": the two counts, map opens per 100 city page views, pin taps, cards opened and Directions in those visits, and the pages that send the most.

It says which of our own pages linked the visitor to the map, nothing about the visitor: no new identifier, nothing kept beyond the row's 40 days. A reload of a tagged map URL counts again, like any page view. A visitor with Do Not Track or Global Privacy Control sends no taps (the view is still counted, as before). City page links still count as the same links for the SEO hash (`untag()` in `tools/seo-lib.js`), so adding the tag moved no lastmod.

## Why one row per event

KV is eventually consistent and has no atomic increment, so `get -> +1 -> put` on a shared counter loses counts when two requests overlap. Instead every view or tap writes its **own** row, `mp:<day>:<random>` (views) or `mf:<day>:<random>` (taps), with its facts in the row's list **metadata** (under 200 bytes). Two requests never touch the same key, so nothing is lost. A day is counted with `list()` alone (1000 rows per call, no reads). Rows live 40 days.

Finished days are rolled up once, on the first dashboard read after midnight UTC, into `m:<day>:all` (the full counters) plus `m:<day>:state`, `m:<day>:group`, `m:<day>:feature`. After that the dashboard reads one row per past day. Today is always counted live from the raw rows. This replaces the `m:<day>:<dimension>:<value>` layout in the brief: one JSON row per dimension is far fewer writes than one per value.

## The 24 hours window and the hourly chart

Every view and tap row also carries `h`, the UTC hour (0 to 23) it was written in; the row key already has the day. The switch at the top of `/m/` is **24 hours / 7 days / 30 days** (default 30). `GET /api/metrics` returns `windows["24"]` beside `windows["7"]` and `["30"]`, with the same fields (views, visitors, states, countries, groups, paths, referrers, devices, features, clicked, rsvp), so every tile and panel follows the switch.

The 24 hours window is built on read from the **live rows** (`mp:` and `mf:`) of the last two UTC days, keeping the rows whose hour is one of the last 24 hour buckets (the current, partly finished hour counts as one), then folded by the same `rollup()` as a day. Rows written before `h` existed cannot be placed in an hour and fall outside it. RSVPs are filtered by their own timestamp against the start of the first bucket. The day rollups are not touched and do not carry hours. The cost is `list()` calls for two more days of rows on each dashboard read.

`hourly` is the same 24 buckets one by one, oldest first: `{ t, human, bot, humanVisitors, botVisitors, taps }` (`humanVisitors` counts rows with the fresh flag, so it is people first seen that hour; `taps` is human feature taps). Every hour before the first row that has an `h` is `{ t, none: true }`: shaded "no data" in the chart, never zero. After counting begins, a quiet hour is a real zero. While some hours are no data, the 24 hours window is partial and the page says so.

With 24 hours selected, the "Visitors" chart is per hour in the viewer's local time, with local midnight marked and the date beside it, plus one line naming the three busiest local hours; with 7 or 30 days it is per day. Half-hour time zones round to the UTC hour boundary.

Cost: one KV write per view plus one per first visit of the day, one write per tap. At 1,000 views a day that is about 1,500 writes. If traffic ever passes the paid plan's limits, sample by writing every Nth bot view.

## Not counted, on purpose

No cookies, no local storage ids, no fingerprinting, no per-person history, no Yelp content, no search text (only that a search happened).

## Changing the dashboard files

Cloudflare serves `m.css` and `m.js` with a 4-hour browser cache whatever `_headers` says (a zone-level Browser Cache TTL overrides the shorter value). The page itself is `no-cache`, so the fix is the version on its links: bump `?v=` on the two links in `site/m/index.html` whenever `m.css` or `m.js` change, or visitors keep the old files for up to four hours.
