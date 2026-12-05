# Matcha Map social: Stories and Posts (the split, 2026-12-05)

Written before the mocks were designed, after Steven's note of 2026-12-05: posts look too vague and should split between Stories and Posts. This page says which piece goes where and what each one must carry. `docs/SOCIAL-DESIGN.md` still rules the look (typefaces, palette, grid, banned list); this only adds the split and the facts. Nothing here is in the daily kit until Steven says yes to the mocks (`tools/social/hero/story-*.html`, `post-mock-*.html`, sheet `out/mocks-stories-posts.png`).

## The split

| | Posts (feed) | Stories |
|---|---|---|
| Canvas | 1080 x 1350 | 1080 x 1920 |
| Lives | For good, in the grid | A day |
| Carries | Featured pieces: a featured shop, a pop-up brand profile, a city feature, a weekend roundup, new on the map | The day's facts: today's pop-ups (one per story), tomorrow, this weekend in one city, new on the map |
| Posting | Up to three a day from the kit | As many as the day has; one story per pop-up |
| Type floor | 36 px | 40 px, and nothing in the top 250 px or the bottom 340 px (Instagram's bars and reply field) |
| Rhythm | Composed by hand, one of the compositions in `DESIGNS.md` | Same type and palette, denser: the listing is the point |

"A bit more detailed" means the facts are on the image, set as a listing, legible on a phone. The ten-word rule of the design doc applies to the headline and labels; a listing (brand, venue, street, day, time, drinks) is data and does not count.

## What each format must carry

Every fact comes from `data/events.json`, `data/shops.json`, `data/menus.json` or the brand's own website, and the caption repeats it in full. Images: the brand's own photo or logo from its own site (credited in `credits.json`), a real crop of matchamap.app with the pin where the place is, one drink-engine drawing at most, Mattie once in the signature.

### Stories

**Today's pop-up (one story per pop-up), and Tomorrow**
- Brand name (logo where its site has one, otherwise the name in type)
- Label: "Pop-up today" / "Pop-up tonight" / "Pop-up tomorrow"
- Day and date, start and end time (the time is the hero)
- Venue name, full street address, city and state
- What they pour: two or three named drinks from the event row's menu or the brand's own menu
- "Check @handle before you go"
- Map crop with the pin on the venue
- Brand photo where its site has one; otherwise the drawing of one of its drinks

**This weekend in one city**
- City, the two days
- Five to eight rows, each: start and end time, brand, venue, street, town
- Grouped under the day; rules between rows
- The map crop of the metro faded to 14 to 20% as texture
- "Times change, check each account"

**New on the map**
- Label "New on the map", the shop's logo or name, city
- Photo from its site (full bleed on a story)
- Street address, hours (as the site prints them, by day group)
- Map crop with the pin

### Posts

**Featured shop**
- Logo (large lockup) and the shop's own photo
- City word, street address, hours
- Three named matcha drinks from its own menu, set as a listing
- One drink drawing, from that menu

**Pop-up brand profile**
- Logo or own photo; the city it works
- Where it pops up this month: a dated listing (day and date, time, venue, street)
- What it pours, two or three named drinks from the rows
- "Check @handle before you go" in the caption; the handle is in the listing's caption, not on the image

**City feature**
- Real map crop, the pins not recoloured
- City word; the counts (matcha shops, cafés that pour it) as a line of data
- Three places to start, with streets, as a listing
- Map credit in the caption

**Weekend roundup** (feed, Thursday or Friday): the story's listing at feed size, up to eight rows, two or three cities.

**New on the map** (feed): as the story, on 1080 x 1350, the photo as a hard-edged band rather than full bleed.

## Captions

Plainer and more specific than before: the full address with zip where the data has it, times, the drinks by name, hours by day group, the credit line for every photo and logo ("Photo and logo: @handle (domain.com)"), the map credit ("Map data © OpenStreetMap contributors, tiles by OpenFreeMap") on any map crop, "times can change, check @handle before you go" on a pop-up, matchamap.app once. Hashtags as `tools/social/hashtags.json`: the three always tags, the two city tags, two rotating, seven in all. Stories carry no hashtags on the image; the caption text is for the sticker or the reply.

## Build

`node tools/social/hero/build.mjs` renders `story-*.html` at 1080 x 1920 and `post-*.html` at 1080 x 1350 with the same overlap, overflow and size checks; stories fail under 40 px and when a text block sits inside the top 250 px or the bottom 340 px. `node tools/social/hero/mocks-sheet.mjs` draws the contact sheet of the six mocks.

## In the kit (since 2026-12-05)

Steven said yes to the six mocks on 2026-12-05 and the split is live. `tools/social/hero/DESIGNS.md` lists the compositions in two tables (Stories s01 to s05, Posts ref-shop to p03). `captions.json` entries carry `format` (`story` or `post`; entries from before the split are posts) and `design`. `node tools/social/hero/kit.mjs` builds `kit.html` in two sections, Stories first (shown at story proportions) then Posts, each entry with its image, caption, the handle to mention or invite, the location sticker text, the alt text and the green button; it inlines JPEG copies (`jpeg.mjs`, headless Chrome) so a day of stories fits the artifact limit, and drops stories older than two days before any post. The daily brief that composes the day's set is `C:\Users\swoly_uygf8xn\.claude\scheduled-tasks\matcha-posting-kit-daily\SKILL.md`.
