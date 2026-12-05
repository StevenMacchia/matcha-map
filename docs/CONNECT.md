# Connect your Instagram (door 5)

A brand that posts its pop-up dates in Instagram stories can connect its account at `matchamap.app/connect/`. It logs in on Instagram's own page and agrees to share its basic profile and media with Matcha Map. From then on we read that account's current stories once an hour and put the dates on the map through the same reader as a tagged story (`docs/STORY-MENTIONS.md`). We never store a picture, never post, and never see the brand's password.

This is the only door where we read another account's stories, and only because the account gave us its own token. The Graph API's Business Discovery (what the watch reads) never returns stories.

## How it works

```
brand presses "Connect with Instagram" on /connect/
  -> GET /api/ig/start: 302 to https://www.instagram.com/oauth/authorize (our Instagram app id, scope instagram_business_basic,
     redirect_uri https://matchamap.app/api/ig/callback, a signed state good for 10 minutes)
  -> the brand logs in and agrees on Instagram's page
  -> GET /api/ig/callback?code&state: state checked; code -> short-lived token (POST api.instagram.com/oauth/access_token)
     -> long-lived token, 60 days (graph.instagram.com/access_token, ig_exchange_token) -> /me (user_id, username)
     -> KV INTAKE connected:<user_id> = {username, token, expires_at, connected_at, token_at, scopes, status}
     -> 302 to /connect/?done=<username>   (any failure: /connect/?error=<short code>)
hourly, third step of npm run hourly:
  -> ingest/connected.js: GET /api/ig/stories (INTAKE_TOKEN)
     -> the route, on Cloudflare: per account, refresh the token when under 10 days are left, then GET /{user_id}/stories
        (id, media_type, media_url, timestamp, permalink); error 190 marks the row revoked
  -> each new IMAGE story: the picture read in memory by the post OCR, then readItem and settle (ingest/mentions.js)
  -> data/events.json (via "connected"), data/mentions.json (id connected:<story id>, kind story, via connected)
brand removes Matcha Map in Instagram's Apps and websites settings
  -> Meta POST /api/ig/deauthorize (signed_request) -> the row and its token are deleted at once
```

| Route | Who calls it | What it does |
|---|---|---|
| `GET /api/ig/start` | the brand's browser | Sends the brand to Instagram's login and consent page. |
| `GET /api/ig/callback` | Instagram, through the brand's browser | Exchanges the code, stores the row, sends the brand back to `/connect/`. Error codes: `denied` (pressed Cancel), `setup` (a secret is missing), `state`, `expired` (over 10 minutes), `code`, `exchange`, `token`, `profile`. |
| `POST /api/ig/deauthorize` | Meta | Checks `signed_request` with `INSTAGRAM_APP_SECRET` (and `IG_APP_SECRET`), deletes the row. Answers `{url, confirmation_code}`, so it also works as a Data Deletion callback. |
| `GET /api/ig/connected` | a moderator, `Authorization: Bearer <INTAKE_TOKEN>` | `{accounts: [{username, connected_at, expires_at, status}]}`. Never a token. |
| `GET /api/ig/stories` | `ingest/connected.js`, Bearer `INTAKE_TOKEN` | `{items: [{story_id, username, ig_user_id, media_type, media_url, timestamp, permalink}], errors: [{username, code}], next}`. 40 accounts a page (`?cursor=`). The tokens never leave Cloudflare. |

The `/api/` routes answer `X-Robots-Tag: noindex` and are not in the sitemap. `/connect/` is an ordinary page (canonical, indexable). Like `/add/` and `/privacy/`, it is not listed in the sitemap, which holds the generated pages only.

**Rate.** One Graph call per connected account per hour, plus a refresh about once every 50 days per account.

**Evidence.** The story is the account's own, read with its own token, so its username is the handle. A picture that prints a date and a place is `validated_by: "ocr"`, `validated_from` the story's permalink, exactly like a tagged story. Otherwise the event is written unconfirmed with the validator's reason, or held for review when it has no state. `connected` is in `MENTION` in `ingest/lib/validated.js`, so the writer keeps a connected story's event even when the flyer never prints the word matcha. An account on no list joins the watch list (`found_via: "connected"`) and the roster (`how_found: "connected"`). A video story is recorded `not written` ("a video story: no picture read").

**What is stored.** In KV: the username, the token, its expiry, when the account connected, and the scopes. A row is dropped by KV a week after its token expires. A revoked row loses its token and is kept 30 days so a moderator can see who to ask again. In the repo: the `data/mentions.json` row (no picture, no picture address) and the event.

## Steven's steps, in order

### 1. Meta App Dashboard

1. Open the app at developers.facebook.com, **App Dashboard**.
2. Left menu: **Instagram**, then **API setup with Instagram business login**.
3. Note the **Instagram app ID** and **Instagram app secret** shown there. These are the Instagram app's, not the Facebook app's (Settings, Basic). They are the values `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` must hold. Check that `.env` has these two and not the Facebook ones.
4. Section **Set up Instagram business login**, **Business login settings**:
   - **OAuth redirect URIs**: add `https://matchamap.app/api/ig/callback` exactly (https, no trailing slash). Save.
   - **Deauthorize callback URL**: `https://matchamap.app/api/ig/deauthorize`
   - **Data deletion request URL**: `https://matchamap.app/data-deletion/`. If the dashboard refuses a page there and wants a callback, use `https://matchamap.app/api/ig/deauthorize`, which answers in the data-deletion shape.
   - Save.
5. Left menu: **App roles**, then **Roles**, **Add people**, choose **Instagram Tester**, and type the brand's Instagram username. Repeat for each brand. (Until Meta's review passes, only accounts with a role on the app can connect.)

### 2. The brand accepts the invite

On the brand's Instagram (the app or instagram.com): **Settings**, then **Website permissions** (on some versions **Apps and websites**), then **Tester invites**, and accept the Matcha Map invite. Then it opens `matchamap.app/connect/` and presses **Connect with Instagram**.

### 3. The three Pages secrets

Set once, from the repo folder. Each command asks for the value; never put one in the repo or a chat.

```
npx wrangler pages secret put INSTAGRAM_APP_ID --project-name matchamap
npx wrangler pages secret put INSTAGRAM_APP_SECRET --project-name matchamap
npx wrangler pages secret put IG_STATE_SECRET --project-name matchamap
```

`IG_STATE_SECRET` is any long random string of your own. To make one and set it without seeing it:

```
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler pages secret put IG_STATE_SECRET --project-name matchamap
```

Already set and reused: the `INTAKE` KV binding, `INTAKE_TOKEN`, and `IG_APP_SECRET` (the deauthorize check also tries it). Secrets reach the site on the next deploy.

### 4. Check it

- Open `https://matchamap.app/connect/` and press the button with a tester account. You should land on `/connect/?done=<username>`.
- List the connected accounts (no tokens):

  ```
  curl -H "Authorization: Bearer <INTAKE_TOKEN>" https://matchamap.app/api/ig/connected
  ```

- Read their current stories without writing anything (needs `INTAKE_URL` and `INTAKE_TOKEN` in `.env`, as for the mentions reader):

  ```
  npm run connected -- --dry
  ```

  One line per story (`connected:<id> @handle: outcome (reason)`), one per account error (`@handle: revoked`), and a total.
- The hourly task (`npm run hourly`) runs it after the mentions reader. Nothing to register again.

## What the brand sees

1. On `/connect/`: one paragraph (we read your stories once an hour for pop-up dates and put them on the map with a link back to you; we never store your pictures or post for you; disconnect any time), the **Connect with Instagram** button, and the tester-invite note.
2. Instagram's own login page, then a consent screen naming Matcha Map and what it asks for (the basic profile and media of the account).
3. Back on `/connect/`: "@<username> is connected. We will read your stories once an hour from now on...", or a plain sentence saying what went wrong and what to do.
4. To stop: Instagram, Settings, Apps and websites, remove Matcha Map. Meta tells us and the token is deleted.

## Not confirmed from Meta's docs (read 2026-12-05)

- **The stories edge with Instagram Login.** Meta's stories page (`/docs/instagram-platform/instagram-graph-api/reference/ig-user/stories`) shows only the Facebook Login host and permissions. We call `graph.instagram.com/v27.0/{user_id}/stories` with the IG Media fields, as the IG Media page documents for Instagram Login. Check on the first tester: `npm run connected -- --dry` prints `@<handle>: graph_<code>` if the edge is refused. If it is, this door needs Facebook Login (a Page-linked account) instead.
- **Which secret signs `signed_request`** for an Instagram-Login app. Both `INSTAGRAM_APP_SECRET` and `IG_APP_SECRET` are tried.
- **Which id the deauthorize payload carries** (the professional account id or the app-scoped one). Both are looked up: the callback keeps `connected-app:<app-scoped id>`.
- **`/me` and the short-lived token answer**: shown both bare and inside `data[]` in Meta's examples. Both are read.
- **The tester-invite path** in the Instagram app ("Website permissions" or "Apps and websites", then "Tester invites") and the role name "Instagram Tester" are not on the app-roles page that was readable.

## Tests

`test/connect.test.js`: the state (signing, ten-minute expiry, tampering), `signed_request` (both secrets, a wrong signature, a 17-digit id), the KV row and what a moderator sees, each route with Instagram's answers stubbed (start, callback success and its eight failures, deauthorize, connected, stories with a refresh, a 190 and an expired row), and door 5 end to end: a composed flyer through the real OCR and writer (validated by ocr, via connected, permalink as the source), a video recorded unread, the same story twice a no-op, `--dry`, and the hourly wiring.
