# Outreach, December 2026

Written 2026-12-05. One message to every pop-up brand, host, market and organizer on the roster in the Triangle and the 25 largest US metros, so their dates reach the map. Steven sends every message himself, from his own Instagram or email. Nothing here sends anything, and no session opens Instagram.

The list is `data/outreach/brands-2026-12.csv`: 639 accounts, the Triangle first (46, in full), then the metros by size. Within a metro, the most recent event on file comes first.

## Why these accounts

The map reads Instagram only through the Graph API, and the Graph API has two blind spots:

1. **Personal accounts.** Graph answers "Invalid user id" for any account that is not Creator or Business, so the map reads nothing they post. 103 accounts on the list (44 with a handle, the rest placeholders).
2. **Stories.** Graph reads a professional account's posts, never its stories, and pop-up brands post most dates in stories. That is every Graph-readable account here (526).

So there are two asks, and the `ask` column says which applies:

- **Switch to Creator or Business** (free, one toggle in Settings). Then the map reads their posts every day. Asked of personal accounts and of accounts we have no handle for yet.
- **Tag @matcha.map.app in pop-up stories and posts.** A tagged story reaches us as a mention (the story-mentions pipeline, being built on branch `story-mentions`). Asked of everyone.

`why_unread` gives the reason today: personal account, no channel (no Instagram handle proved, or TikTok only), quiet (Graph reads it but no pop-up post in 90 days, or the watch dropped it for no matcha), or stories only (Graph reads its posts, not its stories).

| Ask | Accounts |
|---|---:|
| Both: switch, and tag us | 111 |
| Tag us | 526 |
| None yet: check first | 2 |

## How to send it

One pass, in the CSV's order:

1. Pick the message. Personal account or no handle (`ask` starts with "both"): message (a). Business or Creator (`ask` is "tag @matcha.map.app"): message (b).
2. Pick the channel from `contact`. An email: send the email version to `email`. A form only: paste the email version into the form at `form`. "Instagram DM only": send the DM from @matcha.map.app or your own account. "No handle or contact found": search the name in the Instagram app first; send only if the account is plainly theirs (same name and city).
3. Mark it: `node tools/outreach.js --mark <handle> sent`.

When they answer, mark it again: `replied` (they wrote back), `switched` (now Creator or Business; the hourly watch reads it from its next run), `tagging` (they tagged @matcha.map.app). Add `--note "<text>"` for anything worth keeping. Every mark sets `status_on` and appends `outreach <day>: <status>` to the account's notes in `data/roster.json`, so a reply becomes roster state. `node tools/outreach.js --report` prints the counts by metro and status.

Rules for sending, as in `docs/OUTREACH.md`: one message per account, at most one nudge after two weeks, and fix or take down anything a brand asks the same day (`/data-deletion/`). Accounts with `ask` "none yet: check first" get no message until the check in their note is done.

**Timing.** The tag ask pays off once the story-mentions pipeline is live. Until it ships, a tagged story still lands in @matcha.map.app's mentions, where Steven can add the date by hand. The switch ask works today.

## The messages

Each under 70 words, plain, no emoji. Email subject for both emails: `Your pop-up dates on Matcha Map`.

**(a) Instagram DM, personal account** (62 words)

> Hi, I'm Steven. I run Matcha Map (matchamap.app), a free map of matcha pop-ups that people use to find one near them. The map can only read Instagram accounts set to Creator or Business, so it misses your dates. Switching is free: Settings, Account type and tools, Switch to professional account. Tagging @matcha.map.app in your pop-up stories helps too. Thanks either way.

**(b) Instagram DM, Business or Creator account** (65 words)

> Hi, I'm Steven. I run Matcha Map (matchamap.app), a free map of matcha pop-ups that people use to find one near them. The map reads your posts but not your stories, so it misses dates you only share there. If you tag @matcha.map.app in your pop-up stories and posts, the date and place get onto the map. Nothing to sign up for. Thanks either way.

**(c1) Email, personal account** (60 words)

> Hi, I'm Steven. I run Matcha Map (matchamap.app), a free map of matcha pop-ups that people use to find one near them. It can only read Instagram accounts set to Creator or Business, and yours is personal, so it misses your dates. Switching is free: Settings, Account type and tools. Tagging @matcha.map.app in your pop-up stories helps too. Thanks, Steven

**(c2) Email, Business or Creator account** (64 words)

> Hi, I'm Steven. I run Matcha Map (matchamap.app), a free map of matcha pop-ups that people use to find one near them. It reads your Instagram posts but not your stories, so it misses dates you only share there. If you tag @matcha.map.app in your pop-up stories and posts, the date and place get onto the map. No sign-up and no cost. Thanks, Steven

For a market, host or organizer, change "your pop-up stories" to "your market stories" or "stories about pop-ups you host".

**Connect your account** (door 5, `docs/CONNECT.md`). Send after Steven has added the account as an Instagram Tester (App roles), until Meta's review passes. A DM or an email; same subject.

**(e1) Connect, personal account** (68 words)

> Hi, I'm Steven. I run Matcha Map (matchamap.app), a free map of matcha pop-ups. Most pop-up dates go up in stories, which the map cannot see. To fix that, switch to a free Creator or Business account (Settings, Account type and tools), then connect it at matchamap.app/connect. We read your stories once an hour and put dates on the map with a link to you. Thanks either way.

**(e2) Connect, Business or Creator account** (68 words)

> Hi, I'm Steven. I run Matcha Map (matchamap.app), a free map of matcha pop-ups. Most pop-up dates go up in stories, which the map cannot see on its own. Connect your Instagram at matchamap.app/connect and we read your stories once an hour and put the dates on the map with a link back to you. We never post or keep your pictures. Disconnect any time. Thanks either way.

**(e3) Tester-invite line**, added under (e1) or (e2) while the app is in review (35 words)

> Before you connect: I have sent your account a tester invite (Meta is still reviewing the app). Accept it in Instagram, Settings, Website permissions, Apps and websites, Tester invites, then press the button at matchamap.app/connect.

**(d) Story sticker text** a brand can reuse: `Find our next pop-up on matchamap.app`

**What Matcha Map is** (paste when asked)

> Matcha Map (matchamap.app) is a free map of matcha pop-ups in the US, with matcha cafés on it too. I'm Steven Macchia and I run it. It is updated every day from what brands publish: their Instagram posts, their own sites and calendars, and the markets they sell at. Each pop-up shows its date, time and place and links back to the brand. There is nothing to sign up for and nothing to pay. A brand can claim its page at matchamap.app/claim, and I fix or take down anything a brand asks me to.

No visitor numbers are given: `docs/METRICS.md` describes how visits are counted but states no figures, so nothing here claims any.

## Counts

639 accounts. 208 with a public email, 256 with a contact form (125 of them with a form and no email), 213 Instagram DM only, 24 with no handle or contact found, 69 not looked up yet.

| Metro | Listed | Email | Form, no email | Instagram DM only | No handle yet | Not looked up yet | Personal accounts |
|---|---:|---:|---:|---:|---:|---:|---:|
| triangle | 46 | 23 | 8 | 11 | 4 | 0 | 11 |
| new-york | 75 | 23 | 16 | 28 | 6 | 2 | 11 |
| los-angeles | 37 | 20 | 5 | 8 | 3 | 1 | 6 |
| chicago | 31 | 8 | 7 | 10 | 2 | 4 | 5 |
| dallas | 37 | 12 | 4 | 7 | 0 | 14 | 12 |
| houston | 31 | 5 | 5 | 17 | 0 | 4 | 6 |
| atlanta | 28 | 7 | 5 | 11 | 2 | 3 | 4 |
| washington | 25 | 4 | 8 | 10 | 0 | 3 | 3 |
| philadelphia | 18 | 8 | 3 | 5 | 0 | 2 | 1 |
| miami | 29 | 8 | 9 | 8 | 0 | 4 | 5 |
| phoenix | 25 | 10 | 5 | 6 | 0 | 4 | 3 |
| boston | 27 | 10 | 4 | 10 | 1 | 2 | 3 |
| riverside | 8 | 1 | 3 | 4 | 0 | 0 | 0 |
| bay-area | 36 | 10 | 8 | 13 | 1 | 4 | 5 |
| detroit | 8 | 0 | 4 | 4 | 0 | 0 | 0 |
| seattle | 38 | 12 | 16 | 6 | 0 | 4 | 5 |
| minneapolis | 15 | 5 | 3 | 4 | 0 | 3 | 2 |
| tampa | 16 | 3 | 1 | 8 | 3 | 1 | 2 |
| san-diego | 20 | 7 | 1 | 9 | 1 | 2 | 3 |
| denver | 21 | 12 | 3 | 6 | 0 | 0 | 1 |
| orlando | 14 | 3 | 0 | 9 | 0 | 2 | 3 |
| charlotte | 15 | 4 | 2 | 4 | 0 | 5 | 4 |
| baltimore | 8 | 2 | 2 | 3 | 0 | 1 | 2 |
| st-louis | 9 | 4 | 1 | 2 | 1 | 1 | 2 |
| san-antonio | 9 | 3 | 1 | 5 | 0 | 0 | 1 |
| austin | 13 | 4 | 1 | 5 | 0 | 3 | 3 |
| **all** | **639** | **208** | **125** | **213** | **24** | **69** | **103** |

```
outreach 2026-12: 639 accounts
metro           total  to send   sent  replied  switched  tagging  email   form  dm only  no contact  not looked up
triangle           46       46      0        0         0        0     23      8       11           4              0
new-york           75       75      0        0         0        0     23     16       28           6              2
los-angeles        37       37      0        0         0        0     20      5        8           3              1
chicago            31       31      0        0         0        0      8      7       10           2              4
dallas             37       37      0        0         0        0     12      4        7           0             14
houston            31       31      0        0         0        0      5      5       17           0              4
atlanta            28       28      0        0         0        0      7      5       11           2              3
washington         25       25      0        0         0        0      4      8       10           0              3
philadelphia       18       18      0        0         0        0      8      3        5           0              2
miami              29       29      0        0         0        0      8      9        8           0              4
phoenix            25       25      0        0         0        0     10      5        6           0              4
boston             27       27      0        0         0        0     10      4       10           1              2
riverside           8        8      0        0         0        0      1      3        4           0              0
bay-area           36       36      0        0         0        0     10      8       13           1              4
detroit             8        8      0        0         0        0      0      4        4           0              0
seattle            38       38      0        0         0        0     12     16        6           0              4
minneapolis        15       15      0        0         0        0      5      3        4           0              3
tampa              16       16      0        0         0        0      3      1        8           3              1
san-diego          20       20      0        0         0        0      7      1        9           1              2
denver             21       21      0        0         0        0     12      3        6           0              0
orlando            14       14      0        0         0        0      3      0        9           0              2
charlotte          15       15      0        0         0        0      4      2        4           0              5
baltimore           8        8      0        0         0        0      2      2        3           0              1
st-louis            9        9      0        0         0        0      4      1        2           1              1
san-antonio         9        9      0        0         0        0      3      1        5           0              0
austin             13       13      0        0         0        0      4      1        5           0              3
all               639      639      0        0         0        0    208    125      213          24             69
```

## The Triangle, in full

Send means: "email" for an email or a form, "DM" for an Instagram DM; (a) or (b) is the message.

| # | Account | Kind | City | Graph | Last event | Why we miss it | Contact | Ask | Send | Note |
|---:|---|---|---|---|---|---|---|---|---|---|
| 1 | Littlefoot Matcha (`littlefootmatcha`) | brand | Raleigh | true | 2026-12-13 | stories only: Graph reads its posts, not its stories | orders@littlefootmatcha.com and form littlefootmatcha.com/pages/contact | tag | email (b) | also printed: press@littlefootmatcha.com, hello@littlefootmatcha.co |
| 2 | amatō (`amatosweetlover`) | brand | Raleigh | true | 2026-12-06 | stories only: Graph reads its posts, not its stories | Instagram DM only | tag | DM (b) | no own site on file or in a web search (2026-12-05) |
| 3 | Saikō Matcha House (`saikomatchahouse`) | brand | Raleigh | false | 2026-12-04 | personal account (Graph: Invalid user id) | contact@saikomatchahouse.com and form saikomatchahouse.com/contact | both | email (a) |  |
| 4 | Village District Shopping Center (`shopvillagedistrict`) | host | Raleigh | true | 2026-12-01 | stories only: Graph reads its posts, not its stories | form shopvillagedistrict.com/contact-us | tag | email (b) | the site prints only its landlord's leasing contacts |
| 5 | Apex farmers Market (`apex_farmers_market`) | market | Apex | true | none on file | stories only: Graph reads its posts, not its stories | form apexfarmersmarket.com/contact | tag | email (b) |  |
| 6 | BalancedAF Wellness (Matcha MayFest) (`balancedaf-wellness`) | organizer | Raleigh | false | none on file | no channel: no Instagram handle proved | no handle or contact found: find by name in the Instagram app | both | DM (a) | no own site on file or in a web search (2026-12-05) |
| 7 | Bestow Baked Goods (`bestowbakedgoods`) | brand | no city on file | true | none on file | stories only: Graph reads its posts, not its stories | letseatcake@bestowbakedgoods.com | tag | email (b) | search-found site bestowbakedgoods.com links instagram.com/bestowbakedgoods |
| 8 | Black & White Coffee Roasters (`blackwhiteroasters`) | brand | no city on file | true | none on file | stories only: Graph reads its posts, not its stories | orders@blackwhiteroasters.com and form blackwhiteroasters.com/pages/contact-us | tag | email (b) | search-found site blackwhiteroasters.com links instagram.com/blackwhiteroasters |
| 9 | Boxyard at Hub RTP (`boxyardrtp`) | host | Durham | true | none on file | stories only: Graph reads its posts, not its stories | hello@boxyardrtp.com | tag | email (b) | its only form is a vendor application (https://boxyard.rtp.org/vendors/), not used |
| 10 | Carrboro Farmers Market 🍅 Est. 1979 (`carrborofarmersmarket`) | market | Carrboro | true | none on file | stories only: Graph reads its posts, not its stories | manager@carrborofarmersmarket.com | tag | email (b) | its only form is a vendor application (https://www.carrborofarmersmarket.com/apply), not used |
| 11 | Cary Farmers Market (`caryfarmersmkt`) | market | Cary | true | none on file | stories only: Graph reads its posts, not its stories | manager@caryfarmersmarket.com and form caryfarmersmarket.com/contact | tag | email (b) |  |
| 12 | cortadoraleigh (`cortadoraleigh`) | brand | no city on file | false | none on file | personal account (Graph: Invalid user id) | Instagram DM only | both | DM (a) | no own site on file or in a web search (2026-12-05) |
| 13 | cortexcogaming (`cortexcogaming`) | brand | no city on file | false | none on file | personal account (Graph: Invalid user id) | Instagram DM only | none yet: check first | none yet | no matcha pop-up on file there; check before any message (docs/OUTREACH-TRIANGLE.md); no own site on file or in a web search (2026-12-05) |
| 14 | Downtown Cary NC (`downtowncary_nc`) | host | Cary | true | none on file | stories only: Graph reads its posts, not its stories | form downtowncarync.org/about/contact | tag | email (b) |  |
| 15 | Downtown Raleigh (`downtownraleighalliance`) | host | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | info@downtownraleigh.org | tag | email (b) |  |
| 16 | Durham Central Park (`durhamcentralpark`) | host | Durham | true | none on file | stories only: Graph reads its posts, not its stories | info@durhamcentralpark.org and form durhamcentralpark.org/contact | tag | email (b) |  |
| 17 | Durham Farmers' Market (`durhamfarmersmarket`) | market | Durham | true | none on file | stories only: Graph reads its posts, not its stories | info@durhamfarmersmarket.com | tag | email (b) | also printed: assistantmanager@durhamfarmersmarket.com |
| 18 | Durham Food Hall (`durhamfoodhall`) | venue | Durham | true | none on file | stories only: Graph reads its posts, not its stories | info@durhamfoodhall.com and form forms.gle/7Vh2VeTmFzxLvXVD7 | tag | email (b) |  |
| 19 | durhamfarmersmkt (`durhamfarmersmkt`) | brand | no city on file | false | none on file | personal account (Graph: Invalid user id) | Instagram DM only | none yet: check first | none yet | likely an older account of durhamfarmersmarket, which Graph reads; check before any message (docs/OUTREACH-TRIANGLE.md); no own site on file or in a web search (2026-12-05) |
| 20 | Fenton \| Cary, NC (`fentonnc`) | host | Cary | true | none on file | stories only: Graph reads its posts, not its stories | Instagram DM only | tag | DM (b) | own site did not answer (HTTP 403) |
| 21 | Frame Matcha (`framematcha`) | brand | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | form framematcha.com/pages/contact | tag | email (b) |  |
| 22 | FRESCA Cafè and Gelato (`frescacafe`) | brand | no city on file | true | none on file | stories only: Graph reads its posts, not its stories | Instagram DM only | tag | DM (b) | own site did not answer (fetch failed) |
| 23 | HabibTea (`habibtea-raleigh`) | brand | Raleigh | false | none on file | no channel: no Instagram handle proved | no handle or contact found: find by name in the Instagram app | both | DM (a) | own site read (1 pages): no public email or form |
| 24 | Habibtea Tap Cart (`habibtea.xo`) | brand | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | Instagram DM only | tag | DM (b) | own site read (1 pages): no public email or form |
| 25 | harvyshappydayz (`harvyshappydayz`) | venue | Cary | false | none on file | personal account (Graph: Invalid user id) | info@theharvys.com and form theharvys.com/contact-us | both | email (a) |  |
| 26 | IRIS COFFEE LAB + CAFE (`iriscoffeelab`) | venue | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | hello@iriscoffeelab.com and form iriscoffeelab.com/contact | tag | email (b) |  |
| 27 | Kinoko-JP (`kinoko_sushi`) | brand | no city on file | true | none on file | stories only: Graph reads its posts, not its stories | Instagram DM only | tag | DM (b) | no own site on file or in a web search (2026-12-05) |
| 28 | Lafayette Village (`lafayettevillage`) | host | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | info@lafayettevillageraleigh.com and form lafayettevillageraleigh.com/contact | tag | email (b) | also printed: info@executiveofficesuitesraleigh.com, info@executiveofficesutiesraleigh.com |
| 29 | Little Blue Bakehouse (`littlebluebakehousenc`) | venue | Raleigh | true | none on file | quiet: no pop-up post in 90 days | info@littlebluebakehouse.com and form littlebluebakehouse.com/contact | tag | email (b) |  |
| 30 | Little House Lattes (`little-house-lattes`) | brand | Wake Forest | false | none on file | no channel: no Instagram handle proved | no handle or contact found: find by name in the Instagram app | both | DM (a) | no own site on file or in a web search (2026-12-05) |
| 31 | MAKRS: Markets and Events (`makrs`) | market | Durham | true | none on file | stories only: Graph reads its posts, not its stories | info@makrs.com and form makrs.com/contact | tag | email (b) |  |
| 32 | Market Square at Sweetwater Town Center (`sweetwaterapex`) | market | Apex | true | none on file | stories only: Graph reads its posts, not its stories | info@sweetwatertowncenter.com | tag | email (b) | its only form is a vendor application (https://sweetwatertowncenter.com/vendor-and-sponsorship/), not used |
| 33 | Matcha Matchi (`matcha-matchi`) | brand | Morrisville | false | none on file | no channel: no Instagram handle proved | no handle or contact found: find by name in the Instagram app | both | DM (a) | no own site on file or in a web search (2026-12-05) |
| 34 | Mazay Ka Matcha (`mazaykamatcha`) | brand | Morrisville | unknown | none on file | not read by Graph yet | Instagram DM only | both | DM (a) | own site read (2 pages): no public email or form |
| 35 | Midtown Farmers' Market (`midtownfarmers`) | market | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | form midtownfarmers.com/contact | tag | email (b) |  |
| 36 | mogetee.chapelhill (`mogetee.chapelhill`) | venue | Chapel Hill | false | none on file | personal account (Graph: Invalid user id) | Instagram DM only | both | DM (a) | own site read (2 pages): no public email or form |
| 37 | North Hills I Raleigh (`visitnorthhills`) | host | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | info@visitnorthhills.com and form visitnorthhills.com/contact | tag | email (b) | also printed: nhsupport@mypowerparking.com |
| 38 | Notes Coffee House (`notescoffeehouse`) | venue | Apex | true | none on file | quiet: no pop-up post in 90 days | ramona@notescoffeehouse.com | tag | email (b) |  |
| 39 | Pop-Up Markets + Events (`trianglepopup`) | organizer | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | form trianglepopup.com/contact-1 | tag | email (b) |  |
| 40 | Pop-Up Raleigh (`popupraleigh`) | organizer | Raleigh | true | none on file | quiet: dropped (no matcha in last 12 posts) | info@popupraleigh.com | tag | email (b) |  |
| 41 | Raleigh Iron Works (`raleighironworks`) | host | Raleigh | true | none on file | quiet: dropped (no matcha in last 12 posts) | form raleighironworks.com/contact | tag | email (b) |  |
| 42 | Raleigh Night Market (`theraleighnightmarket`) | market | Raleigh | false | none on file | personal account (Graph: Invalid user id) | Instagram DM only | both | DM (a) | its only form is a vendor application (https://raleighnightmarket.com/vendor-application-raleigh), not used; own site read (3 pages): no public email or form |
| 43 | Shop Local Raleigh (`shoplocalraleigh`) | organizer | Raleigh | true | none on file | quiet: dropped (no matcha in last 12 posts) | info@shoplocalraleigh.org | tag | email (b) | also printed: contactus@shoplocalraleigh.org, contactus@shoplocal.wpapps.host |
| 44 | The Black Farmers’ Market (`theblackfarmersmarketnc`) | market | Durham | true | none on file | stories only: Graph reads its posts, not its stories | adanna@blackfarmersmkt.org and form forms.gle/TKnfykbmUqsaBv8Y9 | tag | email (b) |  |
| 45 | Transfer Co. Food Hall (`transfercofoodhall`) | venue | Raleigh | true | none on file | stories only: Graph reads its posts, not its stories | info@transfercofoodhall.com and form transfercofoodhall.com/contact | tag | email (b) |  |
| 46 | YAYA TEA (`yayatea`) | venue | Chapel Hill | true | none on file | quiet: no pop-up post in 90 days | form yayatea.com/contact | tag | email (b) |  |

## How the contacts were found

- **Who is on the list.** Roster rows of kind brand, host, market and organizer in the Triangle and the 25 metros, in any status. Venues (cafés, food halls) only when the roster reads them as pop-up hosts: a venue page channel, an event credited to them, or a note that they host pop-ups; a hand check that says "not a pop-up brand" keeps a café off. The seven Overture Triangle rows with no metro on file are listed under the Triangle (no city).
- **Last event.** The later of the roster's `last_event_found` and the watch list's `last_post_with_popup`.
- **Where a contact may come from.** Only the account's own site or link page: the roster's own-site, venue, market and link channels, the website in `data/sources.json`, the website and link-in-bio in `data/brand-socials.json`, the website Graph reports for the account (`site/data/brands.json`, `data/watchlist.json`) and `data/shops.json`. Never instagram.com, Facebook, TikTok, Yelp or Google; a site that redirects to one of them is not followed. robots.txt is obeyed (linktr.ee shuts us out, so a Linktree-only account is DM only unless a search snippet shows its contact). One request a second per host.
- **What was read.** The home page, then up to three linked contact, about, booking or wholesale pages, then `/contact` (or Shopify's `/pages/contact`) when none is linked. A `mailto:` link anywhere counts; a printed address counts when it is at the site's own domain or a personal mail service. A form counts only when the page holds a message form (a text box or a form service embed); a page with only a newsletter or search box does not, and a vendor application is not used as a contact.
- **Checked by hand.** All 45 addresses at a domain other than the site's were read by hand. 17 were someone else's (a web designer, an agency, a landlord's leasing staff, a vendor, a neighbouring business, a platform's sample address) and are left out; 4 were swapped for the general address the same site also prints; 2 misprinted addresses and 1 for a school breakfast program are left out. Each has a note on its row. Event and booking platforms (Partiful, Hotplate, Eventeny, MarketSpread, SevenRooms, Venmo, Zola, Jotform, a waitlist page, a news site) are not the account's own site.
- **Web search.** The 110 budgeted accounts with no readable site on file (no site, or Linktree only) got one web search each; 7 own sites turned up, and a site is used only when its home page links the account's Instagram (5 did; aokomatcha.com and a Substack did not). No search snippet showed an email.
- **Budget.** Every Triangle account, and every account elsewhere with a site on file (read by code), were looked up. Accounts outside the Triangle and outside the 200 most recently active, with no site on file, are "not looked up yet" (69).

## Not done here

- Nothing was sent, and no session opened Instagram or sent an email.
- The 69 "not looked up yet" accounts and the 24 with no handle need a name search in the Instagram app by Steven, or a later sweep that proves a handle on a page.
