# Metrics: what is counted and how

Branch `claude/lane-metrics-962e28`, not deployed. Dashboard at `/m/` (noindex, token gate), data from `GET /api/metrics`.

## What is counted

- **Page views** (`functions/_middleware.js` -> `functions/_lib/metrics.js`): every GET that answers 200 with HTML, except `/api/*` and `/m/*`. Per view: day, path (first 90 chars), path group (home, city, state, brand, event, weekend, other), US state from `request.cf.regionCode` (country code outside the US, `??` unknown), device class (mobile, tablet, desktop), referrer host (`direct`, `(this site)`, or the host), visitor class.
- **Bot or human**: bot when `request.cf.verifiedBotCategory` is set, the user agent is empty, or it matches the crawler list (`BOT_UA`: bot, crawl, spider, slurp, facebookexternalhit, preview, headless, lighthouse, python-requests, curl and similar). Everything else is human. Bots are counted as views and visitors, and left out of every other chart.
- **Unique visitors per day**: a row `mv:<day>:<salted SHA-256 of address + user agent + day>` with a two-day TTL. First sight of the hash that day marks the view `u:1`. The address is never stored, the hash cannot be turned back, and it changes every day, so nobody can be followed across days.
- **Feature taps** (`site/metrics.js` -> `POST /api/ev`): map moved, zoom in/out, pin tap, card opened (event or shop id), I'm going, Directions, Calendar, Share, Near me, search, date filter, list tap, Promote, Report, alerts sign-up, theme toggle. No identifiers. Nothing is sent when `navigator.doNotTrack` is "1" or `globalPrivacyControl` is true.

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
