# Matcha Map social: design system (hero round, 2026-11-27)

One page. Every feed post and story follows it. The five reference posts are in `tools/social/hero/` (`post-1-shop.html` to `post-5-new.html`); render them with `node tools/social/hero/build.mjs`. This replaces the ten rotating styles: one look, made by hand, not a template with colours swapped.

## Typefaces (two, self-hosted, SIL Open Font License)

- **Display: Fraunces** (variable, `tools/social/hero/fonts/fraunces*.woff2`, from Google Fonts). A soft, high-contrast serif. Set it at optical size 144 for anything over 96 px, `SOFT 50-100`, weight 400-700. Italic carries the voice (a place name, a day); upright carries facts (a date, a time).
- **Text: Instrument Sans** (variable, width 75-100, `instrument-sans*.woff2`). Labels, listings, venue lines. Labels are set in capitals, weight 600, tracking +0.08em.
- Nothing else. No rounded display face on posts (M PLUS Rounded stays on the site).

### Scale (px on a 1080 canvas, ratio about 1.5)

| Role | Size / line | Face |
|---|---|---|
| Numeral (a date as the hero) | 560-640 / 0.8 | Fraunces 700, SOFT 100 |
| Display XL | 220-260 / 0.9 | Fraunces 500 |
| Display L | 150 / 0.95 | Fraunces 400 italic |
| Display M | 96 / 1.0 | Fraunces 500 |
| Display S | 64 / 1.1 | Fraunces 400 italic |
| Lede | 48 / 1.2 | Instrument Sans 600 |
| Body / listing | 40 / 1.25 | Instrument Sans 500 |
| Label (floor) | 36 / 1.2, caps, +0.08em | Instrument Sans 600 |

36 px is the floor (the gate fails anything smaller). It reads as about 13 px on a phone.

## Grid

- **Feed 1080 x 1350:** 12 columns, 72 px outer margins, 24 px gutters (column 56 px, content 936 px). 12 px baseline. The profile grid shows a 3:4 crop (about 34 px off each side), so nothing important sits in the outer 72 px.
- **Story 1080 x 1920:** the same 12 columns and margins. Keep type out of the top 250 px and the bottom 340 px (Instagram's own bars and reply field); images may run under them.
- Things sit on columns and baselines. Overlap is allowed only on purpose and only one per post: a drawing crossing the seam between a photo and the page, a giant numeral behind a rule.

## Palette (five)

| Name | Hex | Use |
|---|---|---|
| Matcha | `#3E6B35` | the brand green (the logo's "Map"); big numerals, labels, rules on cream |
| Cream | `#FBF5E9` | the page |
| Ink | `#2A1D16` | type (the logo's brown, darkened) |
| Usucha | `#DCE8C6` | the pale matcha of Mattie's foam; a field behind a map or a quiet post |
| Hojicha | `#B4622D` | one accent per post at most (a single word or mark), never a background |

The drawings (drink cartoons, Mattie) keep their own colours. Brand photos and logos keep theirs.

## Images

- **Photos** are a brand's own, from its own site. They run full bleed or as a hard-edged rectangle on the grid: no rounded corners, no frame, no shadow, no tilt, no sticker border. Natural colour: no duotone, no filter, no tint on someone else's photography. A wash is allowed only where type sits on the photo: Ink, linear, at most 55% at the edge, fading to 0 inside 300 px.
- **Map crops** are real screenshots of matchamap.app (`tools/view-shot.js` with the app's chrome hidden; see `build.mjs` notes), never redrawn, pins not recoloured. A Cream wash (up to 92%) may fade an edge for type. As texture behind a list, the map sits at 14-20% opacity on Cream.
- **Drawings** (drink engine, Mattie) are the accent, never the hero on a shop post: one per post, 260-360 px, allowed to break a seam.
- **Logos, two lockups.** *Large* (the hero of a shop post): 420-560 px wide or 200 px tall, whichever comes first, on Cream, clear space all round of half its height. *Small* (a pop-up or a mention): 220-300 px wide or 72 px tall, top-left on the grid, clear space of its own height. A logo keeps its own colour; a single-colour logo may be set in Cream or Ink to sit on a photo or a field. Never stretched, outlined, boxed, shadowed or redrawn.
- **Our signature:** Mattie (64-72 px) and "Matcha Map" in Fraunces 40, once per post, bottom or top edge on the grid. When Mattie is the post's drawing, the signature is the name alone. Not a footer bar, no handle, no URL.

## Copy

- Under ten words on the image: the headline and labels. A listing (brand, day, time, venue) is data and does not count, up to eight rows.
- Facts go in the caption: full address, hours, what they pour, the source of every photo and logo ("Photo and logo: janesmatcha.com"), map credit ("Map data © OpenStreetMap contributors, OpenFreeMap").
- Sentence case. Times as `10am-2pm` (en dash in type: `10–2`). Days as `Sat 28`. No exclamation marks, no emoji on the image.
- Nothing invented: every name, time, place and drink comes from `data/` or the brand's own site.

## Assets

- A brand's logo and photos may be used when they come from **the brand's own website** (og:image, logo files, press or about pages), fetched with the source URL recorded.
- **Never** copy Instagram-hosted photos (`cdninstagram.com`, `fbcdn.net`). Those reach the feed only through native reshares and collab posts.
- Every asset has a `source` (URL, date fetched, licence note) in `tools/social/hero/credits.json`, and the caption credits it.

## Banned

Rounded boxes, and boxes inside boxes. Pills, badge chips, tag rows. Tile grids. "Link in bio" footers and handle bars. Rotating pastel palettes and per-day themes. Emoji on the image. Drop shadows, glows, gradients used as decoration, stickers, confetti, sparkles. Centred-everything layouts. Anything that reads as a template or generic SaaS (cards with icons, stat tiles, three-up feature rows). Anything that looks or reads AI-made (the account was flagged for it once): no generated images, only brand photos, real map crops and the drawn art; captions written the way a person types them, with no em dashes and no "discover / elevate / journey / dive in" copy.
