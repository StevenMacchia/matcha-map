# Discovery recall (Population lane, 2026-11-23)

Steven's question: how many independent matcha pop-ups does the map miss, how were they announced, and what do we build to find them? This is the first measurement. Everything here comes from `data/recall/*.json` (three files, 30 brands, 44 dated pop-ups); the sample is hand-built from public pages, not from our own data, and it is biased in ways stated below. Read the number as a ceiling.

## 1. Case study: Saikō Matcha House, Raleigh (Nov 27 and 28, 2026, The Village District)

Steven named the brand; our pipeline had never heard of it. Where its pop-ups were announced, and what we can read without a login:

| Place | Carried | Readable by us | Note |
|---|---|---|---|
| Its own website, saikomatchahouse.com ("Upcoming Events" block) | Nov 27 10-2 at MODE, Nov 28 11-3 at Maeve | yes, plain text | The only public page with the two dates; it produced the find. The domain was found by a name search, not by any crawler. |
| The host's web calendar, shopvillagedistrict.com/events | Earlier autumn: Aug 29-30 and a series "every other weekend Sept 12 to Nov 1" (last item Oct 24) | yes | Not Nov 27 or 28. A host-calendar adapter would have caught the autumn series for free. |
| Saikō's Instagram posts and stories | almost certainly the first announcement | no (login wall); the Graph API cannot read the account ("Invalid user id": not a business or creator account) | The channel that announced first is the one we cannot read. |
| The host shops' Instagram (MODE, Maeve) | probably tagged | no; they are not in our watch list | |
| Instagram hashtags | unknown | the Graph hashtag cap (30 unique tags per rolling 7 days) is full until about Nov 29 | |
| Do919, Eventbrite, Partiful, Luma, local press, Google Business, TikTok | nothing found for these dates | | |

## 2. Recall study

Method. Three workers, two metros each, five independent matcha pop-up brands per metro (the Triangle, Austin, Denver, Seattle, Atlanta, Phoenix), each with a dated pop-up on a public page. Brands were found from the open web (web search, local press, host calendars, ma.to, newsletters), not from our data; only afterwards did each worker check `data/events.json`, `data/sources.json` and `data/watchlist.json`. Instagram and TikTok pages were never fetched, so Instagram evidence is links printed on other pages or search snippets ("partial" readability by rule). Reddit could not be searched.

### Headline

| Measure | Result |
|---|---|
| Brands sampled | 30 in 6 metros |
| Brands with at least one dated pop-up on any public page | 22 of 30 (73%) |
| Brands with no dated page we could find (schedule lives on Instagram) | 8 of 30 (27%): Mazay ka Matcha, Mori Matcha, The Sen (Denver), Notcha Matcha, Stroll, Yumi's, Soundtrack, plus Nakama Matcha Co, whose only pop-up has no exact date |
| Brands already in `data/sources.json` | 20 of 30 (67%); on the watch list 11 of 30 (37%) |
| Dated pop-ups collected | 44 |
| of which already in our data | 13 (30%) |
| of which inside our data's window (events start 2026-10-24) | 18 |
| inside the window and found | 13 of 18 (72%); without amatō's six recurring dates 7 of 12 (58%) |

The 26 pop-ups before 2026-10-24 say nothing about discovery (the events file does not go back that far), so the in-window figure is the fair one, and the 18 pop-ups in it are few. The honest range is 58 to 72 percent for brands that announce on a public page, and unknown (probably low) for the 27 percent that announce only on Instagram.

Per metro (pop-ups found / in our data; in window found / in window):

| Metro | Brands | With a dated pop-up | Pop-ups | In our data | In window (found) |
|---|---|---|---|---|---|
| Triangle | 5 | 4 | 9 | 6 | 6 of 6 (amatō, via ma.to) |
| Austin | 5 | 4 | 4 | 1 | 1 of 1 |
| Seattle | 5 | 5 | 13 | 4 | 4 of 6 (two Oct 31 pop-ups announced in an older Let It Simmer issue were missed) |
| Denver | 5 | 3 | 6 | 0 | 0 of 0 (all six before the window; Nakama's event is stored under the wrong year, 2027-07-13) |
| Atlanta | 5 | 4 | 9 | 1 | 1 of 3 (Ponder Coffee Cart's Nov 21 and 28 missed) |
| Phoenix | 5 | 2 | 3 | 1 | 1 of 2 (Neighbor Matcha Nov 21 missed although we read that host's ma.to venue page: cause not determined) |

In-window misses and what would have caught them: three are local-press or newsletter items (the Oct 29 Let It Simmer issue for Nicho's and Standard Matcha, the AJC coffee roundups for Ponder), one is a ma.to listing we already crawl (a bug to find).

### Per-channel table (pop-ups carried, out of 44; one pop-up can use several channels)

| Channel | Pop-ups carried | Readable without a login | Our pipeline reads it today |
|---|---|---|---|
| Own Instagram post | 24 | partial: only as links on other pages; not testable by us | Graph business_discovery for business accounts on the watch list (about 180 of 1,100); personal-type accounts return "Invalid user id" (345 so marked) |
| Local press or newsletter | 22 | yes | partly: Let It Simmer (Seattle) and ma.to are ingested; older issues are not re-read; no other city has a reader (AJC, Rough Draft, Indy Week, Axios Local, Daily Texan, Denver Gazette were the carriers here) |
| ma.to, Sched and other event aggregators | 13 | yes | ma.to venue and city pages: yes; others no |
| Host-venue Instagram | 9 | partial | no (host accounts are not on the watch list) |
| Host-venue web calendar (Village District, Downtown Raleigh Partnership, RiNo Art District, Bella Cucina product pages) | 8 | yes | no generic reader; one-off sources only |
| Market organizer vendor list | 3 | yes (one partial) | only the vendor pages listed in `ingest/lib/sites/markets.js` |
| Own website | 2 | yes | brand pages with a schedule URL only (`website` adapter); the Saikō-style "Upcoming Events" block needs the brand to be in sources |
| Ticketing page (Eventbrite) | 1 | yes, but no date readable | city search crawlers (Eventbrite, Allevents, Meetup, Luma) |
| TikTok, Reddit, Linktree, Google Business, Partiful, Posh, own Instagram story | 0 observed | n/a | not measured (Reddit could not be searched; the rest simply did not carry a date) |

### What the sample can and cannot say

- By construction almost every sampled pop-up has a public non-Instagram page (43 of 44), so that number measures the sampling, not the world. The meaningful signal is the 8 of 30 brands (27%) for which no public dated page exists at all.
- The sample over-represents brands that ma.to or local press cover (three of the six metros leaned on ma.to or a newsletter we already ingest; Denver's sample is the reverse: no public Denver page carries dates outside Instagram). Real recall for the whole independent population is therefore below the 58 to 72 percent range.
- Sample size is small (22 brands with dates, 44 pop-ups, 18 in the window). Use it as a baseline for the weekly metric, not as a result.
- No Durham or Chapel Hill brand turned up in the open web at all.

## 3. Channels ranked by what carried the announcements and whether we can read them

1. **Instagram (own plus host), 33 of 44 pop-up-channel pairs: the biggest carrier and the one we cannot read.** The Graph business_discovery edge reads only business and creator accounts we already know; hashtag reads are capped at 30 tags a week; Meta App Review is the gate and only Steven can start it. Everything below is the readable remainder.
2. **Local press and newsletters, 22.** Readable and dated. This is the largest readable channel, ahead of host calendars.
3. **Event aggregators (ma.to and similar), 13.** Readable; ma.to alone carried the pop-up for 4 of the Triangle and Austin brands.
4. **Host-venue web calendars, 8.** Readable, structured, and the channel that carried Saikō's autumn series; one adapter covers many brands because the host is the key, not the brand.
5. **Market and district organizer vendor lists, 3.** Readable; small but exact.
6. **Own websites, 2; ticketing pages, 1.** Cheap per brand; ticketed pop-ups on Eventbrite, Partiful and Posh barely appeared among independents.

The expectation that host venues would carry most of the independents is only partly supported: host web calendars carried 8 pop-ups (18%) against 22 for local press (50%); host venues' Instagram posts carried 9 but are not readable.

## 4. Adapter order (from the table, not from opinion)

1. **Local newsletter and roundup reader, with back-issue crawl.** One adapter per recurring source: Let It Simmer (already read; add the Oct 29 style older issues, which caught two misses), AJC and Rough Draft (Atlanta), Indy Week (Triangle), Axios Local, Daily Texan, Denver Gazette. Each issue is a dated list; extraction exists. Biggest readable channel.
2. **Host-venue calendar adapter.** Seed it from the hosts our own events already name (shopping districts, business-improvement districts and arts districts: Village District, Downtown Raleigh Partnership, RiNo Art District; markets; breweries and cafes with a calendar page), read JSON-LD Event data or the calendar's text, and match matcha words. Catches independents by host, not by brand.
3. **ma.to completion.** We read ma.to venue pages for known brands; add every ma.to venue in a US city and fix the Neighbor Matcha miss (why a read venue page missed Nov 21).
4. **Own-site schedule reader for every brand in sources** that has a website (the Saikō "Upcoming Events" shape), and a name-and-city search to find more brand sites.
5. **"Report a pop-up we missed" on every city page** (last mile, specified below).
6. **Instagram, outside our control:** Meta App Review (Steven), follow the host business accounts that are readable, keep personal-type accounts as inbox candidates.

## 5. "Report a pop-up we missed" (spec for the site session)

On every city page and on the list view's empty state, one link: "Know a matcha pop-up we missed?" It opens the existing `/add/` form pre-filled with the city (`/add/?city=raleigh-nc`). Fields: brand name, Instagram or website, date and time, where, link to the post or flyer, optional photo; the existing `POST /api/submit` and review queue already store it (the data owner promotes by hand or the ingest reads approved submissions). Success copy: "Thanks. We read every one, and you'll see it on the map once we have checked it." Data shape unchanged; the site session owns the page and its design. Pair it with a one-line request to brands on the "Get on the map" page (`docs/GET-ON-THE-MAP-COPY.md`).

## 6. Weekly metric (for LADDER.md)

Recall sample: N brands with a dated pop-up on a public page, M dated pop-ups inside our data window, X found; reported as X/M, and separately the share of sampled brands with no public dated page. Baseline 2026-11-23: 22 brands, 18 in-window pop-ups, 13 found (72%; 58% without amatō), 8 of 30 sampled brands with no public dated page. Next: widen to 60 brands in 12 metros after the usage reset (Friday 2026-11-28 09:00Z), picking brands first and checking our data second, and store the sample under `data/recall/` so the weekly run can re-check the same pop-ups.

## 7. The hourly watch: read order, junk, Triangle (2026-11-29)

Lane `claude/lane-watcher-c319f6`, four commits. Measured on the live `data/watchlist.json` (17:25Z run), `.cache/watch.log` and `test/fixtures/graph-hashtag-sample.json` (120 real hashtag posts). No live watch was run for this; every number below is from the dry plan, the log, or a replay.

**Before.** 1720 accounts (1579 Instagram), 214 watching, 182 of them with no Graph read in 3+ days; 85 watching accounts had `last_checked` stamped during the dead window (2026-11-26 to 11-29 15:22Z) with no Graph read, so their cadence restarted on nothing. Never-read accounts went first, so the 10:25 run read 85 fresh hashtag handles (45 unreadable within the hour, 40 no matcha) before @amatosweetlover (watching, three hits, last Graph read 11-24). Back-to-back runs got 163, then 18, then 104 calls: the allowance counted the previous run's calls, which were still in the rolling hour as the next run started.

**Rung 1, order and repair.** Graph reads now go in tiers: (0) an event on the map, a hit or status watching; (1) never-read real brands; (2) candidates re-read; (3) hashtag finds; (4) guessed handles, still capped at 15 a run. Inside a tier the longest since its Graph read goes first. Dead-window repair: 89 stamps reset and 418 own-id errors cleared (the number of errors grows as the list is re-read). Event rule: 6 candidates with an event on the map became watching, including @littlefootmatcha (matched through its website, since its source has no handle), and 9 accounts went to a 24-hour read while they have an upcoming event. Hashtag-harvest events don't count as proof. Pacing: the allowance counts only calls younger than 55 minutes. The run waits at most 5 minutes for the last hourly run's calls to leave the rolling hour, and refuses at 180. Tests show two and three runs 60 minutes apart each get 180 and never pass 180. Dry plan for 18:25Z: 180 calls to accounts, all 180 from tier 0.

**Rung 2, junk out.** Only an @mention, a brand-looking hashtag or a bare handle (the @ Meta strips) proposes an account, and never a place, common word or cafe/coffee/matcha compound (`junkReason`). A name run together or a weak hashtag only names the brand on the event. On the 120 real captions: 94 candidates before, 52 after. All 16 that Graph later found posting matcha are kept; unreadable 31 to 11, no matcha 11 to 5. Replay on the live list (160-character captions in the account notes; 236 of 891 reproduce): unreadable 151 to 57, useful 71 to 67. Retired unread: 20 never-read guessed candidates.

**Rung 3, Triangle.** `data/hosts.json` holds 16 hosts, each handle read off the host's own site. They are watching, cadence 72, role host. Twelve events pages are read as well: 2 ICS, 10 dated HTML. A host's post is credited to the brand it names, placed at the host. Not sourced: Maynard Crossing, Morgan Street Food Hall, Fenton. Every week now reads the 8 general tags, the 10 Triangle tags (raleighmatcha, matcharaleigh, durhammatcha, matchadurham, raleighpopup, durhampopup, trianglematcha, ncmatcha, carymatcha, chapelhillmatcha), the 6 best-yielding city tags, then the city walk.

**Rung 4, recall.** The 11:25 run's "30 dated, 2 kept": settle() drops only dates before today, so all 28 were past dates. That hour all five tags (houstonmatcha, phoenixmatcha, phillymatcha, philadelphiamatcha, sanantoniomatcha) read top_media, and top_media is mostly old posts: 42 of 50 in the real sample were more than a week old, and all 11 past-dated drops there were really past. Not a bug. Full sample breakdown: 120 posts; 2 no matcha, 18 no brand, 58 no place, 3 recaps, 21 no date read, 11 past date, 7 kept. The bug fixed: a post naming a known host but no city now takes the host's city, plus its address and name when it is one site.

## 8. Spare Graph budget on the 737 target cities (watch2 lane, 2026-11-29)

Lane `claude/lane-watch2-b08e48`, five commits, each verified with `npm test` (901 to 913 pass; the same four failures before and after, all events-lane data: events zone, events schema, review queue over 20, slim list) and `node ingest/watch.js --dry` (the worktree has no `.env`, so no Graph read was possible from it; every number here is from the dry plan or a data pass). Goal: more pop-ups found in the 15 largest cities of every state (`data/cities.json` `rank_in_state <= 15`, 737 cities) with the roughly 4,000 spare Graph calls a day, and coverage against that target made visible.

**Rung 1, coverage board (05202ab7e).** `node tools/coverage-board.js` scores every target city: events within 20 km (all, upcoming, started in the last 30 days), distinct brands, shops within 20 km and how many carry a handle, watched accounts assigned to the city. It writes `data/coverage-board.json` and the daily run's soft `coverage` step (before `report`) puts "Coverage: N of 737 target cities have an upcoming pop-up" and the ten biggest holes into `docs/DAILY.md`. Baseline 2026-11-29: 211 of 737 with any event, 181 with an upcoming one by the 20 km rule (the command center's 164 counted by city name), 158 with one started in the last 30 days, 36 of 51 states covered, none in AK AL AR DE ID ME MS MT ND NE NH VT WI WV WY. Biggest holes: Phoenix 3 upcoming, Jacksonville 0, Fort Worth 0, San Jose 0, Charlotte 1, Columbus 2, Indianapolis 0, Denver 1, Oklahoma City 0, Nashville 2.

**Rung 2, place on accounts (3cf69efbc).** Optional `lat`, `lng`, `place_from` beside `city` and `state` on watch-list accounts (`ingest/lib/watchlist.js` `fillPlaces`, run every watch pass). Order: the account's latest event with a place, else a shop row carrying its handle, else its source's home city, else the home city read off its biography; a city-only origin takes the city's centre. Blanks only. Filled: 289 accounts got a city (150 event, 43 source, 26 shop, 70 bio), 302 a point; target cities with a watched account assigned went 3 to 71.

**Rung 3, shop handles as candidates (3a5c92cc5).** `seedShops`: every US `data/shops.json` row in or within 20 km of a target city whose handle is not on the list joins as a `found_via: "shop"` candidate with the row's source URL, city, state, lat, lng and a note naming the row; never a row without a source URL or one Yelp touched. One account per handle (chains share one), ordered by `shop_rank` (0 tier shop or pop-up words, 1 serves, 2 chains of 11+ rows), read inside a tier after every other account, not counted as backlog (so hashtags keep their 90 calls), 72 h, quiet after two reads with no dated pop-up, never dropped. Added 676 (714 qualify, 38 were on the list), ranks 70 / 584 / 22, 48 states. The audit's 1,369 counted rows: 1,419 target-city rows share a handle with another (Peet's 316, Paris Baguette 272). Dry plan after: 180 calls a run, 90 hashtags, 90 account reads (40 proven, 10 never-read real brands, 40 shop candidates), steady demand 510 reads a day (shops 225) against 2,160; target cities with a watched account 71 to 230. Bug fixed on the way: `+null` is 0, so a row with no coordinates was a point at 0,0 in the board and the place fill.

**Rung 4, the hashtag week (af7d4ad2a).** General tags trimmed to the five with kept events (matchapopup, matchaevent, matchabar, matchafest, matchamarket; matchacart, popupmatcha and matchapopups gave 0 events in 6 reads each and are retired in code, since merges take main's `data/hashtags.json`), the Triangle set kept, up to six city tags by yield (kept events per read, 2 kept at least: houstonmatcha, chicagomatcha, nycmatcha, htxmatcha today), and the rest from a state-by-state rotation: every state gets a state tag (wisconsinmatcha, texasmatcha, ...), its cities of US rank 80 or better metro tags with the nickname forms (dmvmatcha, bayareamatcha, phillymatcha, denvermatcha, chicagomatcha). States with no coverage on the board go first and read their state tag first; covered states read their biggest hole first. One tag per state per visit, the state longest unvisited first; a rotation tag at most once a week, parked 8 weeks after two zero-yield reads. The 30-tag accounting is a rolling 7-day window over each tag's last read and the rate counter, so the week never names more than 30 unique tags whatever the hours. The Washington, DC city tag collided with Washington state's and DC was never reached; DC keeps dmvmatcha and dcmatcha. Dry plans: 2026-12-01 reads 22 tags (15 fixed, 4 yield, 3 rotation: WI AL NE; 8 slots held by tags the old walk read on 11-29); 2026-12-07 reads 30 (11 rotation, the no-coverage states first). The simulation in `test/hashtag-rotation.test.js` reaches all 51 states by week 4 at 15 tags a week.

**Rung 5, unreadable hygiene and the inbox (this commit).** All 661 unreadable accounts carry the one reason Graph gives, "Invalid user id" (417 hashtag finds, 179 search, 45 mentions, 12 seeded sources, 8 manual). They cost nothing: `graphSkipped` keeps them out of every read, out of `graphOrder`'s input, out of the plan's eligible set and so out of the daily demand (`test/unreadable-hygiene.test.js` checks the live list). One retry, once, for a handle a public non-Instagram page vouches for: 17 handles from the brand's own row in `data/sources.json`, 1 from a shop's own site (`jap_matcha_panda`), 1 host (`theraleighnightmarket`); they went back to their prior status with `graph_retried_at` set, and a second "Invalid user id" is final. 642 stay unreadable. The inbox brand-name match already existed (`matchSource` in `ingest/adapters/manual.js`, commit 10f47c4cc: brand in the first 300 characters or its slug in the file name) and the three Dream Tea files match `dream-tea-nyc`; the files were simply never ingested (`npm run ingest -- --inbox`). One guard added: the brand "MATCH | A" reduces to "matcha" and claimed every paste that said matcha.

**Where it stands.** Dry plan after rung 5: 180 calls a run, 90 to hashtags (19 tags today, 30 from 12-07), 90 account reads; backlog 31 never-read real brands (12 plus the 19 retries), 676 shop candidates behind them; steady demand 518 reads a day against 2,160, well under the 3,000 that leaves room for hand runs. What to watch next week: the shop candidates' first reads (how many of the 676 are business accounts and how many post a pop-up), the state tags' yield (a tag with no posts at all is marked missing by the harvest and never asked again), and the board's "with an upcoming pop-up" count against 181.
