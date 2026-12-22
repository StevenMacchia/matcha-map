Daily run 2026-12-21: FAILED smoke

Run: 2026-12-21 14:16 ET / 2026-12-21 19:16 UTC. Total 1h 16m.

- Events: 1203 total, 142 upcoming
- Shops shown: 750
- Cities with an upcoming pop-up: 52
- Coverage: 90 of 737 target cities have an upcoming pop-up (234 have any, 229 one in the last 30 days; 38 of 51 states covered, none in AK AL AR DE ID ME MS MT ND NE NH RI VT)
- Biggest holes (3 or fewer upcoming): Los Angeles, CA 3, Phoenix, AZ 0, Philadelphia, PA 1, San Antonio, TX 3, San Diego, CA 3, Dallas, TX 1, Jacksonville, FL 0, Fort Worth, TX 1, San Jose, CA 2, Austin, TX 2
- By country: US shops 3921, events 1203 (142 upcoming); JP shops 44, events 0 (0 upcoming); GB shops 32, events 0 (0 upcoming); DE shops 29, events 0 (0 upcoming); CA shops 25, events 0 (0 upcoming); FR shops 25, events 0 (0 upcoming); ES shops 23, events 0 (0 upcoming); NL shops 20, events 0 (0 upcoming); PL shops 18, events 0 (0 upcoming); MX shops 16, events 0 (0 upcoming); AU shops 13, events 0 (0 upcoming); CH shops 11, events 0 (0 upcoming); SG shops 10, events 0 (0 upcoming); AT shops 7, events 0 (0 upcoming); AE shops 6, events 0 (0 upcoming); KR shops 6, events 0 (0 upcoming); IT shops 4, events 0 (0 upcoming); BE shops 3, events 0 (0 upcoming); CZ shops 3, events 0 (0 upcoming); SE shops 2, events 0 (0 upcoming); DK shops 1, events 0 (0 upcoming); PT shops 1, events 0 (0 upcoming)
- Pages: city 2420, brand 2133, event 1060, weekend 43
- SEO pace queue: 1 newly indexable admitted, 0 earned and waiting (100 per run)
- New today (32) by source: hashtag:centralfl-matcha 2, longevity-cities 2, prosperitea-sd 2, balancemeoutnow 1, dream-tea-nyc 1, harumatcha-nc 1, hashtag:event 1, hashtag:indyclover-plano 1, hashtag:littlesweethi 1, hashtag:matchaandcreme 1, hashtag:sipfinity 1, honourcoffeempls 1, isshiki-matcha 1, joon-miami 1, kyrumatcha 1, matcha-amor-ct 1, matcha-house-nyc 1, matcha-pop-hawaii 1, nami-matcha 1, partea-nyc 1, plantdsf 1, plentea-matcha 1, ritual-grounds 1, saintcha-matcha 1, sonder-matcha-pdx 1, tenzo-matcha 1, the-matcha-edit 1, the-matcha-market-atl 1, tsukime-matcha 1
- Keyed calls today: yelp 250
- Social outbox: tools/brand/outbox/2026-12-21 (2 items)
- Failures: smoke (exit 1: map gate (reduced): 21 of 22 cases passed (screens in qa/brands/2026-11-23/map-fail/))

Steps:
- pull: ok 6s
- discover: ok 1767s
- watch: ok 388s
- mentions: FAILED (soft) 1s (mentions FAILED (soft): exit 3221226505: Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 76)
- roster-check: ok 552s (roster check: 217 accounts checked (2123 were due); channels 209 answered, 6 failed, 42 blocked; 4 dated events from them: 4 validated, 0 unconfirmed; 1 new watch-list candidates)
- ingest: ok 336s
- yelp-leads: ok 541s
- overture: off (no adapter yet)
- deepen: ok 436s
- shops-images: ok 64s
- chains: ok 0s
- pages: ok 35s
- seo-gate: ok 9s (seo gate: 9 rules, 0 failed; indexable 1923, noindex 3941, lastmod moved 34, pace queue 0)
- social: ok 24s
- smoke: FAILED 347s (exit 1: map gate (reduced): 21 of 22 cases passed (screens in qa/brands/2026-11-23/map-fail/))
- perf-gate: ok 69s (perf gate: 4 pages within budget)
- coverage: ok 0s (- Coverage: 90 of 737 target cities have an upcoming pop-up (234 have any, 229 one in the last 30 days; 38 of 51 states covered, none in AK AL AR DE ID ME MS MT ND NE NH RI VT))
- report: ok (docs/DAILY.md)
- daily-status: ok 0s
- commit: skipped (smoke did not pass)
- push: skipped (smoke did not pass)
- deploy: skipped (smoke did not pass)
- indexnow: skipped (no deploy this run)
