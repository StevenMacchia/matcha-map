# Meta App Review checklist: "Matcha Map"

Needed to move the app out of development mode so Instagram data from accounts without a role on the app can be read. Setup steps are in `docs/INSTAGRAM-SETUP.md`.

## Permissions and features the app actually uses

From INSTAGRAM-SETUP.md: `instagram_basic`, `pages_show_list`, `pages_read_engagement`, `instagram_manage_insights` (Meta's Business Discovery page lists it as required), plus the **Instagram Public Content Access** feature for hashtag search. Request only these. If review says one is unused, drop it and keep `instagram_basic` and Business Discovery.

To be added: **`instagram_content_publish`**, for posting the daily outbox to @matcha.map.app (`docs/SOCIAL.md`, `tools/social/publish.js`). It needs `instagram_basic` and `pages_read_engagement`, which are already on the list.

To be added for story mentions (2026-12-05, `docs/STORY-MENTIONS.md`): **`instagram_manage_messages`**, **`instagram_manage_comments`** and **`pages_manage_metadata`**, with Advanced Access. The full packet is the next section.

## Story mentions: the packet (twenty minutes)

Brands tag @matcha.map.app in their stories; Meta sends that mention to our webhook; we read the date and place off the story picture and put the pop-up on the map with a link back to the story. Everything on our side is built and tested (`docs/STORY-MENTIONS.md`). What is left is Meta's side, and only Steven can click it.

### What to request (names as Meta prints them)

| Permission or feature | Access | Why we need it |
|---|---|---|
| `instagram_manage_messages` | Advanced | Two uses, both on the `messages` webhook field. Story mentions arrive as a `story_mention` attachment, and reading the story's link (`GET /{message-id}?fields=story`) needs it. Pop-up flyers people send to @matcha.map.app by direct message (a picture, a shared post or a shared story) arrive as `image`, `ig_post`, `share`, `story` or `ig_story` attachments, and the sender's username (`fields=from`) needs it too. We read only pictures and shares, never the words of a message, and we never send messages. Meta's messaging webhook page lists `instagram_basic`, `instagram_manage_messages` and `pages_manage_metadata` for receiving messages. |
| `instagram_manage_comments` | Advanced | The `mentions` webhook field (our handle in a post caption or comment) and the `mentioned_media` field that names the post's account. |
| `pages_manage_metadata` | Advanced | Subscribing the Page linked to @matcha.map.app to the app's webhooks (`POST /{page-id}/subscribed_apps`). Meta lists it for every Instagram webhook field. |
| `instagram_basic`, `pages_read_engagement`, `pages_show_list` | already requested | Listed by Meta as needed with each of the above. |

Do not request `story_insights` or `instagram_manage_insights` for this; `story_insights` is our own stories' metrics and has nothing to do with mentions. Request only what is on this table; if a reviewer says one is unused, drop it, but `instagram_manage_messages` is the one story mentions cannot work without.

### Use-case text (paste into each of the three)

`instagram_manage_messages` has two uses, so paste both paragraphs:

> Story mentions. Matcha Map (matchamap.app) is a free map of matcha pop-ups. Small matcha brands announce their pop-up dates in Instagram stories. When a brand tags @matcha.map.app in its story, Instagram sends us a story mention. We read only that mention: the story's link and its picture, which we read once to find the date, time and place printed on it, and then we show the pop-up on our map with a link back to the brand's story. We never store the picture.

> Flyers sent to us by direct message. People and brands send us pop-up flyers, and we put the dates on the map. When someone sends @matcha.map.app a picture of a flyer, or shares a brand's post or story with us by direct message, we read the picture once, in memory, for the date, time and place it prints, and show the pop-up on the map credited to the brand that posted it. We read only pictures and shared posts or stories, never the words of a message, and we never send messages. We keep no picture, no message text and no Instagram-scoped id. A flyer we cannot credit to a brand is checked by a person before anything is shown.

`instagram_manage_comments`:

> When a business tags @matcha.map.app in a post caption, we use the mentions webhook and the mentioned_media field to learn which account posted it, so our map can read that account's public posts for pop-up dates and link back to them. We do not create, hide or delete comments, and we do not reply.

`pages_manage_metadata`:

> We use this only to subscribe our own Page (the one linked to @matcha.map.app) to our app's Instagram webhooks for the messages and mentions fields, so story mentions, flyers sent to us by direct message and caption mentions of our account reach our server.

### Data use and deletion (paste where the form asks, and keep the privacy page in step)

> What we keep from a mention or a flyer sent to us by direct message: the posting account's public handle (and, for a direct message, the sender's public username), the story or post link, the time it was posted, and the event details printed on the picture (date, time, place). We read the picture in memory once and never store it or the picture's address on our site. We do not keep message text, and we do not keep the sender's Instagram-scoped id in our records. The raw webhook record is deleted from our store automatically after 14 days (30 days once read). The pop-up stays on the map until 30 days after its date. Any brand can ask us to remove a listing at https://matchamap.app/data-deletion/ or by email, and we remove it. We do not sell or share data.

Held back for Steven or the site owner: the privacy page (`site/privacy/index.html`) does not mention mentions yet. Suggested line under "Pop-up details come from": "If a business tags @matcha.map.app in an Instagram story or post, or someone sends us a flyer by direct message or on our site, we read the date and place on it, keep the link and never keep the picture. Pictures sent on our site are deleted once read."

### Screencast (one take, English captions, about 2 minutes)

Before recording: the app is published (Live) or the tester account below has a role on the app; the webhook is subscribed (steps below); `.env` has `INTAKE_URL` and `INTAKE_TOKEN`; the terminal is scrolled so no token is on screen.

1. On a phone, logged in as the **tester** Instagram account (a public professional account with a role on the app), post a story with a pop-up flyer (date, time, place printed) and tag **@matcha.map.app** with a mention sticker. Show the tag on screen. Caption: "A matcha brand tags Matcha Map in its story."
2. On the computer, in the Cloudflare dashboard, open Workers and Pages, matchamap, KV, the INTAKE namespace, and show the new `mention:` key with `"type": "story_mention"` in it. Caption: "Instagram sends the story mention to our webhook."
3. In a terminal in the repo: `npm run mentions -- --dry` and point at the line naming the tester's handle, the date and place read, and "written" (dry: nothing written). Then run `npm run mentions`. Caption: "We read the date and place on the story picture, once, in memory."
4. Open `data/mentions.json` and show the row: handle, story link, outcome, no picture and no message text. Caption: "We keep the link and the date, never the picture."
5. Open `https://matchamap.app/` after the next deploy (or the local preview, `npm run dev`), find the pop-up on the map, open its card and click the link: it opens the tester's story. Caption: "The pop-up is on the map with a link back to the brand's story."
6. For the direct-message use of `instagram_manage_messages`: from a second tester account, send @matcha.map.app a picture of a flyer by DM, and share the first tester's story with it too. Run `npm run mentions` and show the two lines: the flyer credited to the brand (the story header or the known sender), `via: "dm"` in `data/mentions.json`, and no message text there. Caption: "People send us pop-up flyers and we put the dates on the map."
7. For `instagram_manage_comments`: from the tester account, publish a post whose caption says "pop-up Saturday with @matcha.map.app"; run `npm run mentions` again and show the line "handed to the watch" and the account on `data/watchlist.json`. Caption: "A caption mention tells us which account to read."
8. For `pages_manage_metadata`: show the App Dashboard, Webhooks, Instagram, with `messages` and `mentions` subscribed and the callback URL `https://matchamap.app/webhooks/instagram`. Caption: "Our Page is subscribed to our own app's Instagram webhooks."
9. Show `https://matchamap.app/privacy/` and `https://matchamap.app/data-deletion/`.

### Test user for the reviewer

- In the App Dashboard, App roles, Roles: add the reviewer's Facebook account (or the test user Meta provides in the review form) as a **Tester**, and add your own second Instagram professional account (public, linked to a Page) as an **Instagram Tester** if the dashboard shows that role. Only accounts with a role send webhooks until review passes.
- In the review form's notes: "To test, tag @matcha.map.app in a public story from the tester account; within the hour the pop-up appears at https://matchamap.app/ with a link to that story. No login to our site is needed."

### Webhook subscription (App Dashboard)

1. Pages secrets, once (terminal in the repo, logged in to Cloudflare): `npx wrangler pages secret put IG_WEBHOOK_VERIFY_TOKEN --project-name matchamap` (paste a long random string you make up and keep in your password manager) and `npx wrangler pages secret put IG_APP_SECRET --project-name matchamap` (paste App settings, Basic, App secret). Then the command center deploys.
2. App Dashboard, your app "Matcha Map", **Webhooks** (left menu, or Instagram, then API setup with Facebook login, then Configure webhooks). Pick the object **Instagram**.
3. **Callback URL**: `https://matchamap.app/webhooks/instagram`. **Verify token**: the same string as `IG_WEBHOOK_VERIFY_TOKEN`. Click **Verify and save**. It turns green only if the deploy with the secret is live.
4. In the field list, **Subscribe** to both, side by side, and leave the rest off:

   | Field | What it brings | Permission |
   |---|---|---|
   | `messages` | Story mentions (`story_mention`) and flyers sent to us by direct message (`image`, `ig_post`, `share`, `story`, `ig_story`) | `instagram_manage_messages` |
   | `mentions` | Our handle in a post caption or a comment | `instagram_manage_comments` |
5. Subscribe the Page: in Graph API Explorer, pick the app, then a **Page** token for the Page linked to @matcha.map.app (with `pages_manage_metadata`), and send `POST /{page-id}/subscribed_apps?subscribed_fields=messages,mentions`. The answer should be `{"success": true}`.
6. Instagram app, @matcha.map.app, Settings, Privacy, Messages (or "Connected tools"): turn on **Allow access to messages** if Meta asks for it; story mentions are delivered as messages.
7. Optional: put a Page token with `instagram_manage_messages` in `.env` as `INSTAGRAM_PAGE_TOKEN`. Without it the reader asks Meta for one each run with `INSTAGRAM_TOKEN`.
8. Test from the tester account (screencast step 1). The App Dashboard's Webhooks page can also send a **Test** for `mentions`; a test payload has made-up ids, so the reader records it as waiting or not readable, which is expected.

### The twenty-minute checklist

Done on our side (branch `story-mentions`, command center ships it):
- [x] Webhook receiver at `/webhooks/instagram` with the handshake and the signature check, storing mentions in KV.
- [x] `/api/mentions` queue for the reader, behind `INTAKE_TOKEN`.
- [x] `npm run mentions`: story picture read in memory, events written through the same validator and writer, ledger `data/mentions.json`, new accounts on the watch list and roster.
- [x] The hourly task runs it after the watch (`npm run hourly`); the daily run has a `mentions` step.
- [x] Screenshot path (`--from-file`) for today, while only testers send webhooks.
- [x] Direct messages: pictures and shared posts or stories sent to @matcha.map.app read the same way (`via: "dm"`), never the words, never credited to a stranger who forwarded them.
- [x] Needs no review, works today: the site's flyer form at `/add/` (many pictures at once, linked from the map's Show menu) and the tray (`node ingest/mentions.js --from-dir <folder>`, docs/STORY-MENTIONS.md "The tray").
- [x] Tests for every outcome, no Graph calls.

Only Steven can click (in this order):
- [ ] (2 min) Make up a verify token; run the two `wrangler pages secret put` commands above.
- [ ] (wait) Command center deploys the branch.
- [ ] (4 min) App Dashboard, Webhooks, Instagram: callback URL, verify token, Verify and save; subscribe `messages` and `mentions`.
- [ ] (2 min) Graph API Explorer: `POST /{page-id}/subscribed_apps?subscribed_fields=messages,mentions` with the Page token.
- [ ] (1 min) Instagram app: allow access to messages for @matcha.map.app.
- [ ] (2 min) App roles: add a tester Instagram account; tag @matcha.map.app in a test story, and DM @matcha.map.app a flyer picture from it; tell the command center so it checks `data/mentions.json` after the next hour.
- [ ] (separate, no Meta review) Make the tray account: a new Instagram account that follows the handles from `node ingest/roster.js --follow-list triangle` first, then the other metros.
- [ ] (6 min) App Review: request `instagram_manage_messages`, `instagram_manage_comments`, `pages_manage_metadata` (Advanced Access); paste the use-case text and the data-use text above.
- [ ] (3 min) Record the screencast (steps above) once the tester's story shows on the map, and upload it with the request.
- [ ] After approval: switch the app to **Live** (it must be published for webhooks to reach app users at all).

## Before you apply

- [ ] App icon (1024x1024) and the display name "Matcha Map".
- [ ] **Privacy policy URL:** `https://matchamap.app/privacy/` (replace `contact@matcha.map.app (filled 2026-11-28)` on that page and on `/data-deletion/` first).
- [ ] **Data deletion instructions URL:** `https://matchamap.app/data-deletion/`.
- [ ] App category (Utilities or Lifestyle) and a contact email on the app.
- [ ] Business verification, if Meta asks for it.
- [ ] A **test user** or reviewer access: add the reviewer under Roles, and make sure the connected Instagram account is a professional account linked to a Page. Give the reviewer a short note on where to click.
- [ ] A public, working site the reviewer can open without logging in.

## Screencast (1 to 2 minutes per permission, English captions, no cuts)

1. Show the live map and a pop-up card with its link back to the original Instagram post.
2. Show where the data is read: run `npm run watch` in a terminal (token hidden) and show a hashtag or Business Discovery line in the log, then the resulting card on the map.
3. Show the privacy page and the data deletion page.
4. Say clearly: the app reads only public posts of professional accounts and public hashtags, shows a link back, and stores no personal profile data. (Posting is only the separate `instagram_content_publish` screencast below, to our own account.)

### Screencast for `instagram_content_publish` (one take, English captions)

Record with a reviewer-visible test day, for example `2026-11-24`, after `npm run social -- --date 2026-11-24` and a deploy so the images are live under `https://matchamap.app/social/2026-11-24/`.

1. Show the outbox: open `tools/brand/outbox/2026-11-24/INDEX.md` and one post folder (image, caption, tags). Say: the app drafts posts about other businesses' public pop-ups, in our own drawn art, and a person picks which to publish.
2. Show the pick: run `npm run social:publish -- --date 2026-11-24 --pick 02 --dry-run` and point at the requests it would make (`/media` with `image_url`, `caption` and `user_tags`, then `/media_publish`).
3. **Feed post with user tags**: with `SOCIAL_PUBLISH=1` and the token in `.env` (keep the terminal scrolled so the token is never on screen), run `npm run social:publish -- --date 2026-11-24 --pick 02 --live`. Open the permalink it prints in a browser: the post on @matcha.map.app, the caption crediting the brand, and the tagged account shown on the image.
4. **Story**: run the same with the story's number (`--pick 01 --live`) and open @matcha.map.app's story on a phone or in the browser.
5. Show `tools/brand/outbox/2026-11-24/published.json` (the log of what was posted) and run the feed command again to show it skips an item already published.
6. Say clearly: the app posts only to our own account, only posts a person picked, tags only accounts named in the public post it credits, and uses no one else's photos.

Use-case text for `instagram_content_publish`:

> Matcha Map publishes to its own Instagram professional account (@matcha.map.app) a few posts and stories a day that list public matcha pop-ups from our map: the brand, day, time and place, drawn in our own illustration style, with a link to the city page on matchamap.app. Each post is drafted by our tool and published only after the account owner picks it. Posts credit and tag the business that announced the pop-up, using the public handle from its own post. We never post on behalf of other accounts and never reuse their photos.

## Use-case text (paste into each permission)

> Matcha Map is a free, non-commercial map of matcha pop-ups. It uses the Instagram Graph API to find public posts by business and creator accounts that announce a pop-up: the caption, date, location text, post link and image. We read public posts through Business Discovery and public hashtag search, extract the event date and place, and show the pop-up on a map with a link back to the original post. We do not post, message, or access private data, we do not store personal profile information beyond the public handle, and we do not sell data. Removal is on request (data deletion page).

## After approval

- [ ] Switch the app to **Live** mode and generate a long-lived token (60 days; note the renewal date).
- [ ] Put `INSTAGRAM_TOKEN` and `INSTAGRAM_BUSINESS_ID` in GitHub secrets (see `docs/INTAKE.md`).
- [ ] Re-check the platform rate limits in INSTAGRAM-SETUP.md.
- [ ] Once `instagram_content_publish` is granted: put `IG_ACCESS_TOKEN` (a token carrying that permission) and `IG_USER_ID` (the Instagram account id, same as `INSTAGRAM_BUSINESS_ID`) in `.env`, set `SOCIAL_PUBLISH=1` there, and publish only Steven's picks (`docs/SOCIAL.md`).
