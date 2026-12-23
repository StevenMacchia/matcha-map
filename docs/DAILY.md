Daily run 2026-12-22: FAILED live-smoke

Run: 2026-12-22 14:16 ET / 2026-12-22 19:16 UTC. Total 1h 16m.

- Events: 1204 total, 173 upcoming
- Shops shown: 750
- Cities with an upcoming pop-up: 53
- Coverage: 101 of 737 target cities have an upcoming pop-up (237 have any, 229 one in the last 30 days; 38 of 51 states covered, none in AK AL AR DE ID ME MS MT ND NE NH RI VT)
- Biggest holes (3 or fewer upcoming): Phoenix, AZ 0, Philadelphia, PA 2, Dallas, TX 2, Jacksonville, FL 0, Fort Worth, TX 1, San Jose, CA 2, Charlotte, NC 0, Columbus, OH 0, Indianapolis, IN 1, Oklahoma City, OK 0
- By country: US shops 3921, events 1204 (173 upcoming); JP shops 44, events 0 (0 upcoming); GB shops 32, events 0 (0 upcoming); DE shops 29, events 0 (0 upcoming); CA shops 25, events 0 (0 upcoming); FR shops 25, events 0 (0 upcoming); ES shops 23, events 0 (0 upcoming); NL shops 20, events 0 (0 upcoming); PL shops 18, events 0 (0 upcoming); MX shops 16, events 0 (0 upcoming); AU shops 13, events 0 (0 upcoming); CH shops 11, events 0 (0 upcoming); SG shops 10, events 0 (0 upcoming); AT shops 7, events 0 (0 upcoming); AE shops 6, events 0 (0 upcoming); KR shops 6, events 0 (0 upcoming); IT shops 4, events 0 (0 upcoming); BE shops 3, events 0 (0 upcoming); CZ shops 3, events 0 (0 upcoming); SE shops 2, events 0 (0 upcoming); DK shops 1, events 0 (0 upcoming); PT shops 1, events 0 (0 upcoming)
- Pages: city 2420, brand 2167, event 1058, weekend 45
- SEO pace queue: 0 newly indexable admitted, 0 earned and waiting (100 per run)
- New today (38) by source: newberyst 6, the-matcha-edit 3, allevents:event 2, cafe-revy 2, caffeine-depot 2, match-a-chicago 2, minimomatcha 2, saintcha-matcha 2, allevents:amazing-strays-rescue 1, allevents:anaqua-garden-bar 1, allevents:mat-moov 1, allevents:say-yes-social-club 1, allevents:yu-yubu 1, allevents:zelia-label 1, dream-tea-nyc 1, hashtag:health 1, hashtag:theblendcafela 1, kyrumatcha 1, magnaye-sd 1, matcha-amor-ct 1, mellobun-matte-matcha 1, partea-nyc 1, peko-peko 1, plantdsf 1, saint-cloud-matcha 1
- Keyed calls today: yelp 250
- Social outbox: tools/brand/outbox/2026-12-22 (2 items)
- Failures: live-smoke (exit 1: map gate (reduced): 22 of 22 cases passed)

Steps:
- pull: ok 1s
- discover: ok 1671s
- watch: ok 51s
- mentions: FAILED (soft) 1s (mentions FAILED (soft): exit 3221226505: Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 76)
- roster-check: ok 555s (roster check: 217 accounts checked (2143 were due); channels 206 answered, 9 failed, 37 blocked; 3 dated events from them: 3 validated, 0 unconfirmed; 2 new watch-list candidates)
- ingest: ok 408s
- yelp-leads: ok 504s
- overture: off (no adapter yet)
- deepen: ok 454s
- shops-images: ok 39s
- chains: ok 0s
- pages: ok 46s
- seo-gate: ok 9s (seo gate: 9 rules, 0 failed; indexable 1923, noindex 3975, lastmod moved 43, pace queue 0)
- social: ok 25s
- smoke: ok 337s
- perf-gate: ok 66s (perf gate: 4 pages within budget)
- coverage: ok 0s (- Coverage: 101 of 737 target cities have an upcoming pop-up (237 have any, 229 one in the last 30 days; 38 of 51 states covered, none in AK AL AR DE ID ME MS MT ND NE NH RI VT))
- report: ok (docs/DAILY.md)
- daily-status: ok 0s
- commit: ok 11s
- push: ok 10s
- deploy: ok 38s
- live-smoke: FAILED 368s (exit 1: map gate (reduced): 22 of 22 cases passed)
- indexnow: ok 2s (indexnow: 1924 pages in the sitemap may be sent; 531 new or with a moved lastmod against .cache/indexnow-state.json; 1 call; indexnow: POST https://api.indexnow.org/indexnow with 531 URLs -> 200)
