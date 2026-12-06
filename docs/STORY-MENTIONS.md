# Story mentions

Pop-up brands post most of their dates in Instagram stories. The Graph API never shows us another account's stories, and we never log in to instagram.com to look. Steven, 2026-12-05: "most announce via a story not a post; we need to capture both."

## The four doors

Every door ends in the same reader (`ingest/mentions.js`). Each picture is read in memory by the OCR we already use for posts (`ingest/lib/ocr.js`), and the date and place go through the same extractor, validator and writer as everything else (`processItems`, `finalize`, `validate.js`, `write.js`).

The evidence rule is the same for every door: `validated_by: "ocr"` when the picture prints a date and a place. Otherwise the event is written `validated: false` with the reason, or held for review when it cannot be placed or credited. No picture and no picture address is ever kept.

| Door | How a picture reaches us | Event `via` | New account `how_found` | Command |
|---|---|---|---|---|
| 1. Story mention | A brand tags @matcha.map.app in its story. Meta's `messages` webhook carries a `story_mention`. | `mention` | `mention` | hourly, `npm run mentions` |
| 2. Direct message | Anyone sends @matcha.map.app a picture, or shares a post or a story, by DM. Meta's `messages` webhook carries an `image`, `ig_post`, `share`, `story`, `ig_story`... attachment. | `dm` | `dm` | hourly, same run |
| 3. The site's form | Anyone uploads one or many pictures at `matchamap.app/add/` ("Send us a pop-up flyer and it goes on the map", linked from the map's Show menu). | `intake` | `intake` | hourly, same run |
| 4. The tray | A person with the tray account swipes the story tray, screenshots flyers with dates, drops them in a folder. | `tray` | `tray` | `node ingest/mentions.js --from-dir <folder>` |

Doors 1 and 2 need Meta's webhook, so until App Review passes they only fire for accounts with a role on the app. Doors 3 and 4 work today.

**The fifth door: a connected account** (`docs/CONNECT.md`). A brand logs in with Instagram at `matchamap.app/connect/` (Business Login for Instagram, `instagram_business_basic`) and gives us a token for its own account. The hourly run's third step, `ingest/connected.js` (`npm run connected`), asks `/api/ig/stories`, which calls `GET /{user_id}/stories` with each stored token on Cloudflare, and reads every new picture story through the same `readItem` and `settle` as a tagged story: via `connected`, `how_found` `connected`, the story's permalink as the link, `validated_by: "ocr"` when the picture prints a date and a place. A video story is recorded unread. Until Meta's review passes, only accounts that accepted an Instagram Tester invite can connect.

A picture from doors 2, 3 and 4 may be a phone screenshot of a story. Those are read the same way, see "The tray" below.

This page has two parts: what Meta's documentation says (read 2026-12-05, with the page for each fact), and how our side works. The App Review packet that turns doors 1 and 2 on for every account is `docs/META-APP-REVIEW.md`.

## What Meta delivers

### Story mentions come on `messages`, not on `mentions`

This is the one thing that is easy to get wrong. A story mention arrives on the **`messages`** webhook field, as a direct-message attachment of type `story_mention`. The `mentions` field carries @mentions in post captions and comments only. The messaging webhook page says: "Only story mentions will trigger a webhook. Tagging on regular posts will not trigger a webhook." The `mentioned_media` reference says: "Mentions on Stories are not supported."

The payload, from the story-mention page (https://developers.facebook.com/docs/messenger-platform/instagram/features/story-mention):

```json
{
  "object": "instagram",
  "entry": [{
    "id": "<our Instagram professional account id>",
    "time": 1569262486134,
    "messaging": [{
      "sender": { "id": "<the poster's Instagram-scoped id>" },
      "recipient": { "id": "<our account id>" },
      "timestamp": 1569262485349,
      "message": {
        "mid": "<message id>",
        "attachments": [{ "type": "story_mention", "payload": { "url": "<CDN_URL>" } }]
      }
    }]
  }]
}
```

The same page says:

- The story lasts 24 hours, or less if its owner deletes it. After that the URL "will stop rendering". The docs give no other expiry for the address.
- "You must not store or cache the media content on your server." Storing the CDN URL is allowed. We read the picture into memory, read its text, and drop it. We never write it to disk or to the site.
- "A story mention webhook will only flow in if the user mentioning the account has their account set up as public." Private accounts send one only if they follow us.
- `GET <MESSAGE_ID>?fields=story` returns `story.mention.link` (the story's own link) and `story.mention.id`.
- Permission (Facebook Login): **`instagram_manage_messages`**. The Instagram Login equivalent is `instagram_business_manage_messages`. We use Facebook Login.

Not confirmed from the docs: the Conversations API page (`/docs/messenger-platform/instagram/features/conversations`) returned 404 on 2026-12-05, so the `from` field (`{username, id}`) on a message is from memory, not from the page. The reader asks for `fields=from,story` and takes the handle from `from.username`, else from the username in `story.mention.link` (`instagram.com/stories/<username>/<id>`). If neither is there, the mention waits in the queue with that reason. **Check this on the first real tester mention.**

### Pictures and shares sent by direct message: also `messages`

From the Instagram messaging webhook page (https://developers.facebook.com/docs/messenger-platform/instagram/features/webhook) and the Instagram webhook examples (https://developers.facebook.com/docs/instagram-platform/webhooks/examples):

- A DM's `message.attachments[].type` is one of `audio`, `file`, `image` ("image, gif, or sticker"), `video`, `share` ("legacy IG post share, deprecated after Feb 2026"), `ig_post`, `story_mention`, `ig_reel`, `reel`, `story`, `ig_story` or `media`.
- The payload is `{"url": "..."}`. The Messenger reference (https://developers.facebook.com/docs/messenger-platform/reference/webhook-events/messages) adds `title` for posts and reels, `id` ("ID of the shared post", a JSON number) for `post`/`ig_post`, and `reel_video_id` for reels.
- "Only the URL for the shared media or post is included in the notification when a customer sends a message with a share." No owner, username or permalink of a shared post is documented, and no Graph call to get one.
- A view-once picture arrives as `{"type": "ephemeral"}` with no URL.
- "Messages with gifs and stickers are not supported" on the Instagram page; the Messenger reference lists stickers. The docs don't reconcile this.
- No lifetime is documented for these addresses. The "must not store or cache" rule is written on the story-mention page; we apply it to every attachment.
- Permissions (webhook page, Requirements): "The `instagram_basic`, `instagram_manage_messages`, and `pages_manage_metadata` permissions." Until review, webhooks are sent only for people with a role on the app.

So for a DM the reader has only the picture and the sender:
- The account is the one in the picture's story header, when it is a phone screenshot of a story.
- Otherwise it is the sender, but only when the sender is already a known account (sources, watch list or roster).
- Otherwise the reading goes to review uncredited (`NO_OWNER`). A pop-up is never credited to a fan who forwarded it, and the fan is never added to the roster.
- The sender's own words are never stored, and videos and reels are recorded but not fetched.
- A shared post's id past 2^53 cannot survive `JSON.parse`, so the receiver leaves it out rather than keep it with wrong digits.

### Caption and comment mentions: the `mentions` field

From the webhook examples (https://developers.facebook.com/docs/instagram-platform/webhooks/examples), a mention in a post caption is

```json
{ "field": "mentions", "value": { "media_id": "17887498072083520" } }
```

and a mention in a comment adds `"comment_id"`. Both sit in `entry[].changes[]`.

They are read with two fields on our own account (https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/mentioned_media and `.../mentioned_comment`):

- `GET /{ig-user-id}?fields=mentioned_media.media_id({media-id}){caption,media_type,media_url,timestamp,username}`
- `GET /{ig-user-id}?fields=mentioned_comment.comment_id({comment-id}){text,timestamp,media}`

The `mentioned_media` fields are `caption, comments, comments_count, id, like_count, media_type, media_url, owner, timestamp, username`. `permalink` is not on the list, so we do not ask for it. The fields need `instagram_basic`, `instagram_manage_comments` and `pages_read_engagement`, plus `ads_management` or `ads_read` when the role came through Business Manager. Limits: no webhook for media from a private account, and "Mentions on Stories are not supported". Captions come without the @ unless our account made the media.

### `story_insights`

`story_insights` is metrics for **our own** stories ("contain only the first 24 hours of metrics"). It needs `instagram_manage_insights` and says nothing about other accounts' stories. We do not subscribe to it. The docs' own example payload for it looks like a copy-paste of a messaging example, so its real shape is not confirmed.

### Every Instagram webhook field

From the fields page (https://developers.facebook.com/documentation/instagram-platform/webhooks/fields): `comments`, `live_comments`, `mentions`, `message_echoes`, `message_reactions`, `messages`, `messaging_handover`, `messaging_optins`, `messaging_policy_enforcement`, `messaging_postbacks`, `messaging_referral`, `messaging_seen`, `response_feedback`, `standby`, `story_insights`.

Permissions with Facebook Login:

| Fields | Permissions |
|---|---|
| `comments`, `live_comments`, `mentions` | `instagram_basic`, `instagram_manage_comments`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list` |
| `messages` and the other messaging fields | `instagram_basic`, `instagram_manage_messages`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list` |
| `story_insights` | `instagram_basic`, `instagram_manage_insights`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list` |

We subscribe to **`messages`** (story mentions) and **`mentions`** (caption and comment mentions).

### Verification handshake and signature

From the setup page (https://developers.facebook.com/documentation/instagram-platform/webhooks/setup) and https://developers.facebook.com/docs/graph-api/webhooks/getting-started:

- **Verification.** Meta sends a GET with `hub.mode` (always `subscribe`), `hub.challenge` (an integer) and `hub.verify_token` (the Verify Token typed in the App Dashboard). The endpoint checks the token and responds with the `hub.challenge` value.
- **Signature.** Every POST carries **`X-Hub-Signature-256`**, `sha256=` followed by a hex signature. The docs say: "Generate a SHA256 signature using the payload and your app's App Secret" and compare it with everything after `sha256=`. Our reading, the usual one: HMAC-SHA256, keyed by the app secret, over the raw request body bytes. The docs' wording does not spell out "HMAC" or "raw body".
- **Answer fast.** "Your endpoint should respond to all Event Notifications with 200 OK HTTPS." A delivery holds up to 1000 updates ("batching cannot be guaranteed"). A failed delivery is retried "immediately, then try a few more times with decreasing frequency over the next 36 hours", then dropped. "Your server should handle deduplication."

### Development mode and Live

- "Your app must be published or Live to receive notifications for app users" (setup page). The messaging page says the same: "Your app must be published, regardless of app review status, to receive webhooks."
- While the app has not been approved, is pending, or needs no review: "Webhooks will only be sent if the person using your app has a role on the app" (messaging page). So until App Review passes, only accounts that are app testers, developers or admins send us mentions.
- Access levels (https://developers.facebook.com/docs/instagram-platform/app-review): a business-owned app with Facebook Login needs Standard Access and no review; reading accounts that have no role on the app needs **Advanced Access**, which takes App Review. The setup page says Advanced Access is required for `comments` and `live_comments`.
- An account gets every field the app subscribes to; fields cannot be chosen per account. An account must be public for comment and mention notifications.

### Subscribing the Page

With Facebook Login the app must also be subscribed on the Page linked to @matcha.map.app (setup page):

```
POST https://graph.facebook.com/<version>/<FACEBOOK_PAGE_ID>/subscribed_apps?subscribed_fields=<WEBHOOK_FIELDS>&access_token=<PAGE_ACCESS_TOKEN>
```

`<WEBHOOK_FIELDS>` is "the fields selected in the App Dashboard", comma-separated. For us that is `messages,mentions`. The answer is `{"success": true}`. The docs show only the placeholder, not a literal example, so check the answer when you run it.

## Our side

```
brand tags @matcha.map.app in a story
  -> Meta POST https://matchamap.app/webhooks/instagram   (signed, X-Hub-Signature-256)
  -> functions/webhooks/instagram.js: verify, keep the mentions, KV INTAKE mention:<id>, 200
  -> hourly: npm run hourly = watch, then mentions
  -> ingest/mentions.js: GET /api/mentions, one Graph call for the poster and the story link,
     read the picture in memory (ingest/lib/ocr.js), processItems + finalize (pipeline.js, validate.js, write.js)
  -> data/events.json (via "mention"), data/mentions.json (one row per mention), watch list and roster
  -> POST /api/mentions {id}: mention:<id> -> mention-read:<id>
```

### The receiver: `functions/webhooks/instagram.js`

- **GET** answers the handshake only when `hub.mode=subscribe` and `hub.verify_token` equals `IG_WEBHOOK_VERIFY_TOKEN`, compared in constant time. It returns `hub.challenge` as plain text. Anything else gets 403, and 503 when the variable is not set.
- **POST** rejects with 401 a delivery with no `X-Hub-Signature-256`, or one whose signature is not the HMAC-SHA256 of the raw body under `IG_APP_SECRET`. It returns 503 when the secret or the KV binding is missing, 413 above 1 MB, and 400 for a body that is not JSON.
- It keeps only mentions and DM pictures (`functions/_lib/mentions.js extractMentions`):
  - **story:** `sender_id`, `mid`, `media_url`, `timestamp`, `account_id` and `raw` (the messaging element).
  - **dm:** a picture, shared post, shared story or reel (`image`, `media`, `share`, `post`, `ig_post`, `story`, `ig_story`, `video`, `reel`, `ig_reel`, `ephemeral`). It keeps `sender_id`, `mid`, `part` (its place in the message), `attachment_type`, `media_url`, a shared post's `title` and `post_id`, `timestamp`, and `raw` with the message text removed.
  - **caption** and **comment:** `media_id`, `comment_id`, `timestamp` and `raw` (the change).
  - A text-only message, audio, a file, a sticker, a reaction or an echo is never stored, and neither are a sender's words.
- One record per delivery, `mention:<first 24 hex of the body's SHA-256>` in the INTAKE namespace, kept 14 days. A retried delivery lands on the same key. It answers 200 after one KV write.
- **`/api/mentions`** (functions/api/mentions.js, `Authorization: Bearer <INTAKE_TOKEN>`):
  - GET lists up to 40 waiting records, oldest first.
  - POST `{id, result}` moves `mention:<id>` to `mention-read:<id>` (30 days) with the reader's result.

### The reader: `ingest/mentions.js` (`npm run mentions`)

It runs after the watch in the hourly task (`ingest/hourly.js`, `npm run hourly`) and as the soft `mentions` step of the daily run and `daily:popups`. Like every child it runs with `MATCHA_NO_MODEL=1` and no model key, and it never calls a model. It is off without `INTAKE_URL` and `INTAKE_TOKEN`. It skips while the daily run holds its lock and holds `.cache/mentions.lock` itself. It spends at most 20 Graph calls a run, counted in the watch's shared `.cache/ig-rate.json`.

| Mention | What the reader does | Outcome in `data/mentions.json` |
|---|---|---|
| story, under 24 h old | Gets the Page token: `INSTAGRAM_PAGE_TOKEN`, else asked once a run of `/me/accounts?fields=access_token,instagram_business_account{id}` with `INSTAGRAM_TOKEN`. Then `GET /{mid}?fields=from,story` for the handle and `story.mention.link`. The picture is read from the webhook's `media_url` by `createPostOcr`, in memory, and the item goes through `processItems` and `finalize`. | `written` (validated by `ocr` when the picture prints a date and a place), `written unconfirmed` with the validator's reason (for example "flyer prints a date but no place"), `held for review` (a date with no state to place it; it goes to `data/review/`), or `not written` with the reason (no date on the picture, not an image, a past day) |
| story, over 24 h old | Nothing is fetched. | `not written`: expired |
| story, account not known yet | No Page token, a Graph error, or the rate stop. | `waiting`: the record stays in the queue and is tried next hour, until it expires |
| caption | `mentioned_media` gives the username. The account goes on the watch list, and the watch's Business Discovery read (which has the permalink and the pictures) reads the post. | `not written`: handed to the watch |
| comment | Recorded only. A comment that names us is not an announcement. | `not written` |
| dm picture or share | `GET /{mid}?fields=from` with the Page token gives the sender. The picture is fetched from `media_url` into memory and read by `readPicture`. The account comes from the story header if the picture is a story screenshot, else the sender if known. | as for a story, via `dm`; `held for review` with `NO_OWNER` when no account can be credited |
| dm video or reel | Nothing is fetched. | `not written`: no picture to read |

How an event is written:

- `via: "mention"`; `source_url`, `validated_from` and `posts.instagram` are the story's link (`story.mention.link`, else the account's stories page `https://www.instagram.com/stories/<handle>/`).
- `read_from` per field as for every OCR read (`date_on`, `time`, `place`, `brand`), plus `owner`.
- `image` and `image_url` stay empty: the address dies with the story, and `finalize` would otherwise download the picture into `site/img`.
- The account is resolved against `data/sources.json`, the watch list and the roster. A new account joins the watch list (`found_via: "mention"`, due for its first read) and the roster (`how_found: "mention"`).
- An account on none of them whose picture and caption carry no matcha word is written unconfirmed, with that reason.

Evidence (`ingest/lib/validated.js`): `mention`, `dm`, `intake` and `tray` are one evidence class (`MENTION`). With `validated_by` set (ocr, caption or manual), that decides, as always. Without it, the class is `image` when `read_from.date_on` is `flyer`, else `caption`.

`ingest/lib/write.js keepEvent` lets an event from any of the four doors pass the watch-list matcha rule, because sending us the flyer is the signal. Otherwise the next watch merge would drop a story flyer that never prints the word matcha.

`data/mentions.json` holds one row per mention, DM attachment, site flyer or tray screenshot:
- `id, kind, received, posted, via, handle, link, link_from, on, outcome, reason, events, date, place, read, added`
- DMs add `attachment` and `sender` (the sender's username).
- The tray and the site's form add `file`, `sha256`, `header`, `age` and `account_by`.

It keeps no picture, no picture address, no Instagram-scoped id and no message text, holds at most 1000 rows, and rides the daily commit.

### The site's flyer form

`/add/` opens with "Send us a pop-up flyer and it goes on the map". The map's Show menu links to it ("Send us a pop-up flyer", `/add/#flyer`).

- **Upload.** `POST /api/flyer` (`functions/api/flyer.js`) takes 1 to 20 pictures in one multipart form, under 8 MB each, checked by their first bytes. It also takes an optional handle, link and note, plus the honeypot. Each IP gets 10 sends a day.
- **Storage.** Each picture is `flyer:<id>` in INTAKE for 30 days, with the form's fields as KV metadata. Nothing is published from the upload itself.
- **Reading.** `runIntake` (the default run, after the webhook) lists `GET /api/flyers` and fetches each picture's bytes. It reads each with `readPicture` as `via: "intake"`:
  - A story screenshot finds its own account.
  - Otherwise the account is the handle typed with it.
  - The source is the link typed with it, else the account's profile page.
- **After reading.** `POST /api/flyers {id, result}` deletes the picture and keeps only its fields and the result in `flyer-read:<id>` for 30 days.
- **Validation.** An event is unconfirmed until the picture prints a date and a place. A moderator can validate it by id in `data/overrides.json` (`{"<id>": {"validated_by": "manual", "validated_from": "<url>", "why": "..."}}`, the existing hand rule). A reading with no account goes to `data/review/`.

## The tray

Most brands announce in a story, which only their followers see. The tray is a person doing what a follower does, once a day, with the reader doing the rest.

**The account.** One dedicated Instagram account follows every pop-up account on the roster. This command prints the list, handles only, one a line:

```
node ingest/roster.js --follow-list [metro|all]
```

It includes every Instagram row except dropped ones and placeholder keys. Accounts Graph cannot read are kept on purpose: their stories are exactly the ones only a follower sees. On 2026-12-05 the Triangle had 59 handles and all metros 2,838. Follow the Triangle and the top metros first. New accounts the tray finds join the roster, so print the list again weekly.

**The daily routine (about 10 minutes):**
1. On the phone, logged in as the tray account, swipe through the story tray.
2. Screenshot every story that shows a pop-up date, and only those. A flyer, a "this Saturday at ..." card or a market lineup all count. Keep the header (handle and age) in the shot: a normal full-screen screenshot does.
3. Drop the screenshots into one folder on the computer (AirDrop, Google Photos download, or the phone's cable).
4. Run, in the repo:

   ```
   node ingest/mentions.js --from-dir <folder>
   ```

   Add `--dry` first to see the lines without writing anything.
5. Read the lines, one per picture: `file | @handle | outcome | date | place | why`. Then fix what needs a person in `data/review/`.

The command center or the daily run can also do step 4 on a watched folder. Set `TRAY_DIR` to the folder, and the default `npm run mentions` reads it after the webhook and the site's flyers. The screenshots can also go through the site's form (door 3), up to 20 at once, which reads them the same way.

**What the reader does with each picture** (`ingest/lib/screenshot.js`, `runFromDir`):
- **Shape.** A picture at least 1.7 times as tall as it is wide is a phone screenshot.
- **Header.** The band from 2.5% to 14% of the height is read by its own OCR worker: grey, then the negative for white type on a dark story. A word in capitals is flyer type, not a handle. The handle is the handle-shaped word just before the age (`23m`, `5h`, `1d`, `Just now`).
- **Account.** The handle is matched to `data/sources.json`, the watch list and the roster: the exact handle, then the handle read loosely (dots, underscores, l/i/1, o/0; one account only), then an account whose name is that word.
  - A handle on no list is used as read, and the account joins the roster (`how_found: "tray"`) and the watch list (`found_via: "tray"`).
  - With no header at all, the reading goes to review uncredited.
- **The story's day.** It is the file's time minus the story's age, so "THIS SATURDAY" is read against the day the story went up.
- **The flyer.** Only the story picture, between the header and the reply bar, goes to the flyer OCR.
- **The event.** It is written `via: "tray"` through the same extractor and writer:
  - `validated_by: "ocr"` when the flyer prints a date and a place; otherwise `validated: false` with the reason.
  - `source_url` is the account's stories page, `read_from` is per field, and `read_from.owner` is `tray screenshot <file name>`.
  - The picture itself never goes in the repo or the site.
- **Duplicates.** The same bytes twice is `not written` ("duplicate: the same picture as ..."). The same story screenshotted again (another time, another age) produces the same event and is `merged` into it. So is a story already on file from another door.
- **Afterwards.** Each file moves to `<folder>/done/`, with `<file>.json` beside it holding what was read and what came of it. `--dry` moves nothing.

### Screenshots, until the app is Live

```
node ingest/mentions.js --from-file <png> --handle <handle> --posted <iso> [--url <story link>] [--caption <text>] [--dry]
```

A screenshot of a story Steven drops in chat goes through the identical reader and writer. The file's bytes stand in for the picture address. A picture that prints a date and a place is written `validated_by: "manual"`, quoting the flyer's date row, from `--url` or the account's stories page. Anything else is written unconfirmed with the reason. The ledger row says `via: "screenshot"`. `--dry` reads and reports and writes nothing. The screenshot file itself is never copied anywhere.

### Environment

| Name | Where | What |
|---|---|---|
| `IG_WEBHOOK_VERIFY_TOKEN` | Pages secret | Any long random string. Typed in the App Dashboard's Verify Token box. |
| `IG_APP_SECRET` | Pages secret | App settings, Basic, App secret. Checks `X-Hub-Signature-256`. |
| `INTAKE` | KV binding (wrangler.jsonc) | Already bound. Holds `mention:` and `mention-read:` records. |
| `INTAKE_TOKEN` | Pages secret and `.env` | Already set for the intake. Gates `/api/mentions`. |
| `INTAKE_URL` | `.env` | `https://matchamap.app`. The reader is off without it. |
| `INSTAGRAM_TOKEN`, `INSTAGRAM_BUSINESS_ID` | `.env` | Already there (the watch's). Used for `mentioned_media` and, with `pages_show_list`, to ask for the Page token. |
| `INSTAGRAM_PAGE_TOKEN` | `.env`, optional | A Page access token for the Page linked to @matcha.map.app, carrying `instagram_manage_messages`. Without it the reader asks `/me/accounts` once a run. |
| `TRAY_DIR` | `.env` or the task's environment, optional | A watched tray folder. The default run reads it after the webhook and the site's flyers. |

By door:
- **Mention and DM:** `IG_WEBHOOK_VERIFY_TOKEN`, `IG_APP_SECRET`, `INTAKE`, `INTAKE_TOKEN`, `INTAKE_URL`, `INSTAGRAM_TOKEN`, `INSTAGRAM_BUSINESS_ID`, and optionally `INSTAGRAM_PAGE_TOKEN`.
- **Site form:** `INTAKE`, `INTAKE_TOKEN`, `INTAKE_URL`. Nothing new.
- **Tray:** none, or `TRAY_DIR` for a watched folder.

Set the secrets with `npx wrangler pages secret put IG_WEBHOOK_VERIFY_TOKEN --project-name matchamap` and the same for `IG_APP_SECRET`. Never put a value in the repo.

### Tests

- `test/webhook-instagram.test.js`: the handshake; a signed story and a signed caption delivery (`test/fixtures/webhooks/`); bad, missing and other-secret signatures; a plain DM never stored; `/api/mentions`.
- `test/mentions.test.js`: composed flyers (sharp from SVG, no Meta picture) through the real OCR and writer in a temporary folder, with every request stubbed. It covers each outcome above, the screenshot path and the hourly runner.
- `test/webhook-instagram.test.js` also covers a DM delivery (`ig-dm-share.json`: a picture with words, a shared post, a reel, audio) and the flyer upload and its queue.
- `test/doors.test.js` composes phone screenshots (a dark story, the header, a flyer card, the reply bar) and covers:
  - five tray files: a roster account with a relative day, the same story later, a new account, an undated flyer and a byte copy;
  - `--dry`;
  - three DMs: a known sender, a stranger's share and a reel;
  - two site flyers: a story screenshot and a plain flyer with a typed handle;
  - header words, account matching and the follow list.
