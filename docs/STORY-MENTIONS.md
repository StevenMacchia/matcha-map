# Story mentions

Pop-up brands post most of their dates in Instagram stories. The Graph API never shows us another account's stories, and we never log in to instagram.com to look. There is one sanctioned way in: when a brand tags @matchamap.app in its story, Meta sends that mention to our app by webhook, with the story's picture address. We read the picture in memory with the OCR reader we already use for posts, and the date and place go on the map through the same validator and writer as everything else.

This page has two parts: what Meta's documentation says (read 2026-12-05, with the page for each fact), and how our side works. The App Review packet that turns this on for every account is `docs/META-APP-REVIEW.md`.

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

With Facebook Login the app must also be subscribed on the Page linked to @matchamap.app (setup page):

```
POST https://graph.facebook.com/<version>/<FACEBOOK_PAGE_ID>/subscribed_apps?subscribed_fields=<WEBHOOK_FIELDS>&access_token=<PAGE_ACCESS_TOKEN>
```

`<WEBHOOK_FIELDS>` is "the fields selected in the App Dashboard", comma-separated. For us that is `messages,mentions`. The answer is `{"success": true}`. The docs show only the placeholder, not a literal example, so check the answer when you run it.

## Our side

```
brand tags @matchamap.app in a story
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
- It keeps only mentions (`functions/_lib/mentions.js extractMentions`):
  - **story:** `sender_id`, `mid`, `media_url`, `timestamp`, `account_id` and `raw` (the messaging element).
  - **caption** and **comment:** `media_id`, `comment_id`, `timestamp` and `raw` (the change).
  - A plain direct message, a reaction or an echo is never stored.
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

How an event is written:

- `via: "mention"`; `source_url`, `validated_from` and `posts.instagram` are the story's link (`story.mention.link`, else the account's stories page `https://www.instagram.com/stories/<handle>/`).
- `read_from` per field as for every OCR read (`date_on`, `time`, `place`, `brand`), plus `owner`.
- `image` and `image_url` stay empty: the address dies with the story, and `finalize` would otherwise download the picture into `site/img`.
- The account is resolved against `data/sources.json`, the watch list and the roster. A new account joins the watch list (`found_via: "mention"`, due for its first read) and the roster (`how_found: "mention"`).
- An account on none of them whose picture and caption carry no matcha word is written unconfirmed, with that reason.

Evidence (`ingest/lib/validated.js`): `mention` is an evidence class. With `validated_by` set (ocr, caption or manual), that decides, as always. Without it, the class is `image` when `read_from.date_on` is `flyer`, else `caption`.

`ingest/lib/write.js keepEvent` lets a mention event pass the watch-list matcha rule, because the tag is the signal. Otherwise the next watch merge would drop a story flyer that never prints the word matcha.

`data/mentions.json` holds one row per mention: `id, kind, received, posted, via, handle, link, link_from, on, outcome, reason, events, read, added`. It keeps no picture, no picture address, no sender id and no message text, holds at most 1000 rows, and rides the daily commit.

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
| `INSTAGRAM_PAGE_TOKEN` | `.env`, optional | A Page access token for the Page linked to @matchamap.app, carrying `instagram_manage_messages`. Without it the reader asks `/me/accounts` once a run. |

Set the secrets with `npx wrangler pages secret put IG_WEBHOOK_VERIFY_TOKEN --project-name matchamap` and the same for `IG_APP_SECRET`. Never put a value in the repo.

### Tests

- `test/webhook-instagram.test.js`: the handshake; a signed story and a signed caption delivery (`test/fixtures/webhooks/`); bad, missing and other-secret signatures; a plain DM never stored; `/api/mentions`.
- `test/mentions.test.js`: composed flyers (sharp from SVG, no Meta picture) through the real OCR and writer in a temporary folder, with every request stubbed. It covers each outcome above, the screenshot path and the hourly runner.
