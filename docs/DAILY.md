Daily run 2026-12-24: FAILED live-smoke

Run: 2026-12-24 14:09 ET / 2026-12-24 19:09 UTC. Total 1h 09m. Graphs: https://matchamap.app/stats/

- Events: 1294 total, 301 upcoming
- Shops shown: 750
- Cities with an upcoming pop-up: 64
- Coverage: 118 of 737 target cities have an upcoming pop-up (252 have any, 232 one in the last 30 days; 39 of 51 states covered, none in AK AL AR DE ID ME MT ND NE NH RI VT)
- Biggest holes (3 or fewer upcoming): Phoenix, AZ 0, Jacksonville, FL 0, Fort Worth, TX 1, San Jose, CA 0, Charlotte, NC 0, Columbus, OH 0, Indianapolis, IN 1, Oklahoma City, OK 2, El Paso, TX 0, Las Vegas, NV 2
- By country: US shops 3921, events 1294 (301 upcoming); JP shops 44, events 0 (0 upcoming); GB shops 32, events 0 (0 upcoming); DE shops 29, events 0 (0 upcoming); CA shops 25, events 0 (0 upcoming); FR shops 25, events 0 (0 upcoming); ES shops 23, events 0 (0 upcoming); NL shops 20, events 0 (0 upcoming); PL shops 18, events 0 (0 upcoming); MX shops 16, events 0 (0 upcoming); AU shops 13, events 0 (0 upcoming); CH shops 11, events 0 (0 upcoming); SG shops 10, events 0 (0 upcoming); AT shops 7, events 0 (0 upcoming); AE shops 6, events 0 (0 upcoming); KR shops 6, events 0 (0 upcoming); IT shops 4, events 0 (0 upcoming); BE shops 3, events 0 (0 upcoming); CZ shops 3, events 0 (0 upcoming); SE shops 2, events 0 (0 upcoming); DK shops 1, events 0 (0 upcoming); PT shops 1, events 0 (0 upcoming)
- Pages: city 2420, brand 2219, event 1114, weekend 56
- SEO pace queue: 0 newly indexable admitted, 0 earned and waiting (100 per run)
- New today (122) by source: kettl 49, hami-cafe 20, snobbyorlando 8, sweep:kita-matcha 4, allevents:yu-yubu 3, allevents:the-philly-coffee-tour 2, atlchinatown 2, hashtag:drinkmatchapop 2, matcha-house-nyc 2, partea-nyc 2, tenzo-matcha 2, allevents:anhs-bread-therapy 1, allevents:empress-matcha 1, bearly-awake-cafe 1, caribe-and-co 1, cha-cha-matcha 1, dallas-matcha-club 1, dostuff:kyoto-coast-matcha 1, dream-tea-nyc 1, instagram:aloha.matcha 1, instagram:drinkmatchapop 1, instagram:oohyou.co 1, instagram:thematchafest 1, isshiki-matcha 1, jane-coffee-and-matcha 1, kyomatchausa 1, kyrumatcha 1, littlefootmatcha 1, magnaye-sd 1, necessitymatcha 1, plentea-matcha 1, review:capricorn-cafe 1, rockys-matcha 1, shogun-matcha 1, sml-wrld-cafe 1, sweep:the-day-shift-okc 1, uma-matcha-fl 1
- Keyed calls today: yelp 1
- Social outbox: tools/brand/outbox/2026-12-24 (2 items)
- Failures: live-smoke (exit 1: map gate (reduced): 22 of 22 cases passed)

Steps:
- pull: ok 2s
- discover: ok 1851s
- watch: ok 58s
- mentions: FAILED (soft) 1s (mentions FAILED (soft): exit 3221226505: Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 76)
- roster-check: ok 418s (roster check: 217 accounts checked (2182 were due); channels 217 answered, 5 failed, 30 blocked; 53 dated events from them: 53 validated, 0 unconfirmed; 4 new watch-list candidates)
- ingest: ok 342s
- yelp-leads: ok 1s
- overture: off (no adapter yet)
- deepen: ok 425s
- shops-images: ok 91s
- chains: ok 0s
- pages: ok 51s
- seo-gate: ok 6s (seo gate: 9 rules, 0 failed; indexable 1997, noindex 4020, lastmod moved 91, pace queue 0)
- social: ok 25s
- smoke: ok 347s
- perf-gate: FAILED (soft) 79s (perf-gate FAILED (soft): perf gate: http://127.0.0.1:59659 (Lighthouse 12, mobile, simulated throttling); FAIL home: performance 75 under 80; perf gate: 1 budget missed)
- coverage: ok 0s (- Coverage: 118 of 737 target cities have an upcoming pop-up (252 have any, 232 one in the last 30 days; 39 of 51 states covered, none in AK AL AR DE ID ME MT ND NE NH RI VT))
- report: ok (docs/DAILY.md)
- daily-status: ok 0s
- commit: ok 16s
- push: ok 10s
- deploy: ok 25s
- live-smoke: FAILED 391s (exit 1: map gate (reduced): 22 of 22 cases passed)
- indexnow: ok 1s (indexnow: 1998 pages in the sitemap may be sent; 399 new or with a moved lastmod against .cache/indexnow-state.json; 1 call; indexnow: POST https://api.indexnow.org/indexnow with 399 URLs -> 200)
