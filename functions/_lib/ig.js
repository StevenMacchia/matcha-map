// "Connect your Instagram" (docs/CONNECT.md): a brand logs in with Instagram (Business Login for Instagram, scope instagram_business_basic)
// and lets us read its own stories, once an hour, for pop-up dates. Pure helpers for functions/api/ig/*: the signed state, Meta's
// signed_request, the KV row and the stories mapping. No network here; the routes do the calls.
//
// Endpoints, from Meta's docs (read 2026-12-05):
//   authorize      https://www.instagram.com/oauth/authorize ?client_id &redirect_uri &response_type=code &scope &state
//                  (business-login page; the code comes back with "#_" on the end, which is not part of it; valid 1 hour, once)
//   short-lived    POST https://api.instagram.com/oauth/access_token (form: client_id, client_secret, grant_type=authorization_code,
//                  redirect_uri, code) -> {data: [{access_token, user_id, permissions}]} on the business-login page
//   long-lived     GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret&access_token
//                  -> {access_token, token_type, expires_in} (60 days)
//   refresh        GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token
//                  (the token must be at least 24 hours old and not expired) -> {access_token, token_type, expires_in}
//   profile        GET https://graph.instagram.com/v27.0/me?fields=user_id,username (user_id is the professional account id the
//                  /{ig-user-id}/ edges take; id is app-scoped). The reference shows the answer both bare and inside data[].
//   stories        GET https://graph.instagram.com/v27.0/{ig-user-id}/stories?fields=id,media_type,media_url,timestamp,permalink
//                  Not confirmed for Instagram Login: Meta's stories page shows the Facebook Login host only. Coded to the IG Media
//                  shape (media_url may be missing on a video), and an error from it is reported per account, never thrown.
//   deauthorize    POST, form field signed_request = base64url(HMAC-SHA256 of the payload part, app secret) "." base64url(JSON payload
//                  {algorithm: "HMAC-SHA256", issued_at, user_id}). Which secret an Instagram-Login app signs with is not said; both of
//                  ours are tried. user_id may be the app-scoped id, so the callback keeps an index from it.
//   error 190      the token has expired or been revoked (Graph error-handling page).
import { hmacHex, safeEqual } from "./mentions.js";

export const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
export const TOKEN_URL = "https://api.instagram.com/oauth/access_token";
export const GRAPH = "https://graph.instagram.com";
export const VERSION = "v27.0";
export const REDIRECT_URI = "https://matchamap.app/api/ig/callback";
export const SCOPE = "instagram_business_basic";
export const STORY_FIELDS = "id,media_type,media_url,timestamp,permalink";
export const STATE_TTL_MS = 10 * 60 * 1000;
export const CONNECTED = "connected:"; // connected:<ig_user_id> -> the row (token included; it never leaves Cloudflare)
export const APP_INDEX = "connected-app:"; // connected-app:<app-scoped id> -> ig_user_id, for a deauthorize that names the app-scoped id
export const REFRESH_WITHIN_MS = 10 * 86400e3; // refresh a token with under 10 days left
export const MIN_REFRESH_AGE_MS = 24 * 3600e3; // Meta refuses a refresh of a token under 24 hours old
export const AFTER_EXPIRY_S = 7 * 86400; // a row outlives its token by a week, then KV drops it
export const REVOKED_TTL_S = 30 * 86400; // a revoked row (token removed) is kept 30 days so a moderator can see who to ask again
export const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/;
export const IG_ID_RE = /^\d{1,24}$/;

const enc = new TextEncoder();
export const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function fromB64url(s) {
  const t = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const hexToBytes = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));

// ---- state ------------------------------------------------------------------------------------------------------------------------------
// "<expiry ms>.<nonce>.<HMAC-SHA256 hex of 'ig-state|<expiry>.<nonce>' keyed by IG_STATE_SECRET>". Ten minutes, then refused.
export async function signState(secret, { now = Date.now(), nonce = crypto.randomUUID().replace(/-/g, "") } = {}) {
  if (!secret) throw new Error("IG_STATE_SECRET is not set");
  const body = `${now + STATE_TTL_MS}.${nonce}`;
  return `${body}.${await hmacHex(secret, enc.encode(`ig-state|${body}`))}`;
}
// -> "ok" | "expired" | "bad"
export async function checkState(state, secret, { now = Date.now() } = {}) {
  const m = /^(\d{13})\.([a-f0-9]{16,64})\.([a-f0-9]{64})$/.exec(String(state || ""));
  if (!m || !secret) return "bad";
  if (!safeEqual(m[3], await hmacHex(secret, enc.encode(`ig-state|${m[1]}.${m[2]}`)))) return "bad";
  return Number(m[1]) < now ? "expired" : "ok";
}

export function authorizeUrl({ appId, state }) {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("client_id", appId);
  u.searchParams.set("redirect_uri", REDIRECT_URI);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPE);
  u.searchParams.set("state", state);
  return u.toString();
}
export const cleanCode = (c) => String(c || "").replace(/#_?$/, "").trim();

// ---- Meta's signed_request ------------------------------------------------------------------------------------------------------------
// -> the payload object, or null when the signature matches none of the secrets, or the payload is not HMAC-SHA256 JSON.
export async function parseSignedRequest(signed, secrets = []) {
  const [sig, payload] = String(signed || "").split(".", 2);
  if (!sig || !payload) return null;
  let want;
  try { want = fromB64url(sig); } catch { return null; }
  let ok = false;
  for (const s of secrets.filter(Boolean)) {
    const got = hexToBytes(await hmacHex(s, enc.encode(payload)));
    if (got.length === want.length && safeEqual(String.fromCharCode(...got), String.fromCharCode(...want))) { ok = true; break; }
  }
  if (!ok) return null;
  let data, text;
  try { text = new TextDecoder().decode(fromB64url(payload)); data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== "object" || String(data.algorithm || "").toUpperCase() !== "HMAC-SHA256") return null;
  // An id sent as a JSON number past 2^53 loses digits in JSON.parse: take its digits from the text.
  if (typeof data.user_id === "number") data.user_id = /"user_id"\s*:\s*(\d+)/.exec(text)?.[1] || String(data.user_id);
  return data;
}
// For tests and a hand check: sign a payload the way Meta does.
export async function makeSignedRequest(payload, secret) {
  const p = b64url(enc.encode(JSON.stringify(payload)));
  return `${b64url(hexToBytes(await hmacHex(secret, enc.encode(p))))}.${p}`;
}

// ---- answers from Meta ------------------------------------------------------------------------------------------------------------------
// Meta documents some answers bare and some inside data[]: take either.
export const unwrap = (j) => (j && Array.isArray(j.data) && j.data.length && typeof j.data[0] === "object" && !j.access_token && !j.user_id ? j.data[0] : j || {});
export const scopesOf = (p) => (Array.isArray(p) ? p : String(p || "").split(/[,\s]+/)).map((s) => String(s).trim()).filter(Boolean);
// A Graph error answer -> {code, subcode, revoked}. 190 is an expired or revoked token.
export function graphError(j, status = 0) {
  const e = (j && j.error) || {};
  const code = Number(e.code) || null;
  return { code, subcode: Number(e.error_subcode) || null, revoked: code === 190, status };
}

// ---- the KV row --------------------------------------------------------------------------------------------------------------------------
// The stored row: {username, token, expires_at, connected_at, scopes} plus token_at (when this token was issued, for Meta's 24-hour refresh
// rule) and status ("active" | "revoked"). Nothing about the account but its username.
export function makeRow({ username, token, expiresIn, scopes = [], now = Date.now(), connectedAt = null }) {
  return {
    username: String(username).toLowerCase(),
    token,
    expires_at: new Date(now + Math.max(0, Number(expiresIn) || 0) * 1000).toISOString(),
    connected_at: connectedAt || new Date(now).toISOString(),
    token_at: new Date(now).toISOString(),
    scopes: scopesOf(scopes),
    status: "active",
  };
}
// KV options for a row: it lives until a week after its token expires (a revoked row 30 days).
export function rowTtl(row, now = Date.now()) {
  if (row.status === "revoked") return { expirationTtl: REVOKED_TTL_S };
  return { expirationTtl: Math.max(60, Math.round((Date.parse(row.expires_at) - now) / 1000) + AFTER_EXPIRY_S) };
}
export const revokedRow = (row, now = Date.now()) => ({ ...row, token: null, status: "revoked", revoked_at: new Date(now).toISOString() });
// What a moderator sees: never the token.
export function publicRow(row, now = Date.now()) {
  const status = row.status === "revoked" ? "revoked" : Date.parse(row.expires_at) <= now ? "expired" : "active";
  return { username: row.username, connected_at: row.connected_at, expires_at: row.expires_at, status };
}
// -> "refresh" when the token has under 10 days left and is at least a day old, "expired" when it is past, else null.
export function refreshDue(row, now = Date.now()) {
  const exp = Date.parse(row.expires_at);
  if (!(exp > now)) return "expired";
  if (exp - now >= REFRESH_WITHIN_MS) return null;
  return now - Date.parse(row.token_at || row.connected_at) >= MIN_REFRESH_AGE_MS ? "refresh" : null;
}

// ---- stories -------------------------------------------------------------------------------------------------------------------------------
export const storiesUrl = (igUserId, token) => `${GRAPH}/${VERSION}/${encodeURIComponent(igUserId)}/stories?fields=${encodeURIComponent(STORY_FIELDS)}&limit=50&access_token=${encodeURIComponent(token)}`;
// The stories edge's answer for one account -> the items the reader takes. Ids stay strings (Meta's ids pass 2^53).
export function mapStories(j, { igUserId, username }) {
  return (Array.isArray(j && j.data) ? j.data : [])
    .filter((s) => s && s.id != null)
    .map((s) => ({
      story_id: String(s.id),
      username,
      ig_user_id: String(igUserId),
      media_type: s.media_type ? String(s.media_type) : null,
      media_url: typeof s.media_url === "string" ? s.media_url : null,
      timestamp: s.timestamp ? String(s.timestamp) : null,
      permalink: typeof s.permalink === "string" ? s.permalink : null,
    }));
}

// ---- shared by the routes ----------------------------------------------------------------------------------------------------------------
// Every /api/ig/ answer is uncached and kept out of search (the routes are not pages; /connect/ is the page).
export const NO_INDEX = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
export const go = (location) => new Response(null, { status: 302, headers: { location, ...NO_INDEX } });
// Back to the site's page with ?done=<username> or ?error=<short code>: never the code or a token.
export const back = (request, q) => go(new URL(`/connect/?${new URLSearchParams(q)}`, request.url).toString());

// Every connected:<ig_user_id> row in the namespace -> [{ig_user_id, row}].
export async function listRows(kv) {
  const rows = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: CONNECTED, cursor, limit: 1000 });
    for (const k of page.keys) {
      try { const row = JSON.parse(await kv.get(k.name)); if (row && row.username) rows.push({ ig_user_id: k.name.slice(CONNECTED.length), row }); } catch { /* a broken row is skipped */ }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return rows;
}

// JSON text -> object, with every "user_id" and "id" that Meta sent as a bare number kept as its digits (a 17-digit id loses digits as a
// JS number).
export function parseIds(text) {
  return JSON.parse(String(text).replace(/("(?:user_id|id)"\s*:\s*)(\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
}
