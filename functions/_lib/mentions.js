// Instagram mention webhooks (docs/STORY-MENTIONS.md): the signature check and the mentions a delivery carries. Pure functions plus Web
// Crypto, shared by functions/webhooks/instagram.js, functions/api/mentions.js and the tests. No KV here.
//
// Meta signs every POST with X-Hub-Signature-256: "sha256=" and the hex HMAC-SHA256 of the raw request body, keyed by the app secret.
// A story mention (someone tags the account in a story) arrives on the `messages` field as an attachment of type "story_mention" whose
// payload.url is the story's media on Meta's CDN (it stops working when the story ends, 24 hours, or is deleted). A caption or comment
// mention arrives on the `mentions` field with the media id (and the comment id). Nothing else in a delivery is kept: a plain direct
// message is somebody's private words and is never stored.

export const MAX_BODY = 1000000; // Meta batches up to 1000 updates a delivery; a story mention is about 400 bytes
export const PENDING = "mention:"; // waiting for the reader (ingest/mentions.js)
export const READ = "mention-read:"; // read, with what came of it
export const PENDING_TTL = 14 * 86400; // the record outlives the story so a person can still see what arrived
export const READ_TTL = 30 * 86400;
export const KEY_RE = /^[a-f0-9]{24}$/;

const enc = new TextEncoder();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Constant-time compare of two strings (no early exit on the first differing character).
export function safeEqual(a, b) {
  a = String(a ?? ""); b = String(b ?? "");
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function hmacHex(secret, bytes) {
  const key = await crypto.subtle.importKey("raw", enc.encode(String(secret)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, bytes));
}
export const sha256Hex = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes));

// header: the X-Hub-Signature-256 value; bytes: the raw body (Uint8Array or ArrayBuffer). true only for "sha256=<the right hex>".
export async function verifySignature(header, bytes, secret) {
  const m = /^sha256=([a-f0-9]{64})$/i.exec(String(header || "").trim());
  if (!m || !secret) return false;
  return safeEqual(m[1].toLowerCase(), await hmacHex(secret, bytes));
}

// Meta's times are seconds in some fields and milliseconds in others (both appear in its own examples).
export function isoOf(t) {
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n < 1e12 ? n * 1000 : n).toISOString();
}

// Direct-message attachments that can carry a pop-up flyer (Meta's Instagram messaging webhook lists audio, file, image, share, story_mention,
// video, ig_reel, reel, ig_post, story, ig_story, media; "share" is the legacy post share). Pictures and shares are read; a video or reel is
// kept so the reader can record that it had no picture to read; a view-once ("ephemeral") attachment carries no URL. Audio, files, stickers
// and fallbacks are not flyers and are not kept.
// A shared post's id: Meta prints it as a JSON number, and ids past 2^53 lose digits in JSON.parse; such an id is left out, never kept wrong.
export const postIdOf = (v) => (typeof v === "string" && /^\d+$/.test(v) ? v : typeof v === "number" && Number.isSafeInteger(v) ? String(v) : null);
export const DM_TYPES = new Set(["image", "media", "share", "post", "ig_post", "story", "ig_story", "video", "reel", "ig_reel", "ephemeral"]);

// payload (the parsed body) -> the mentions it carries, each {kind, account_id, sender_id, media_id, comment_id, mid, media_url, timestamp, raw}:
//   kind "story"    messaging[].message.attachments[] of type story_mention (sender_id: the poster's Instagram-scoped id, mid: the message id,
//                   media_url: the story's CDN address, which the reader may read until the story ends)
//   kind "dm"       a direct message to us with a picture, a shared post, a shared story or a reel (attachment_type, part: its place in
//                   the message, title: a shared post's title, post_id: a shared post's id). The sender's own words are never kept.
//   kind "caption"  changes[] field "mentions" with a media_id only (our handle in a post's caption)
//   kind "comment"  the same with a comment_id (our handle in a comment)
// raw is the messaging or change element as Meta sent it (a direct message without its text). Echoes of our own messages and anything
// else are left out.
export function extractMentions(payload) {
  const out = [];
  if (!payload || typeof payload !== "object" || payload.object !== "instagram" || !Array.isArray(payload.entry)) return out;
  for (const entry of payload.entry) {
    if (!entry || typeof entry !== "object") continue;
    const account = entry.id != null ? String(entry.id) : null;
    for (const m of Array.isArray(entry.messaging) ? entry.messaging : []) {
      const msg = m && m.message;
      if (!msg || msg.is_echo || !Array.isArray(msg.attachments)) continue;
      const sender = m.sender?.id != null ? String(m.sender.id) : null, mid = msg.mid ? String(msg.mid) : null, at = isoOf(m.timestamp) || isoOf(entry.time);
      msg.attachments.forEach((att, part) => {
        if (!att || typeof att !== "object") return;
        const url = typeof att.payload?.url === "string" ? att.payload.url : null;
        if (att.type === "story_mention") { out.push({ kind: "story", account_id: account, sender_id: sender, media_id: null, comment_id: null, mid, media_url: url, timestamp: at, raw: m }); return; }
        if (!DM_TYPES.has(att.type)) return;
        const { text, ...quiet } = msg; // the sender's words stay out of the store
        out.push({ kind: "dm", account_id: account, sender_id: sender, media_id: null, comment_id: null, mid, part, attachment_type: att.type, media_url: url, title: typeof att.payload?.title === "string" ? att.payload.title.slice(0, 2200) : null, post_id: postIdOf(att.payload?.id), timestamp: at, raw: { ...m, message: quiet } });
      });
    }
    for (const c of Array.isArray(entry.changes) ? entry.changes : []) {
      if (!c || c.field !== "mentions" || !c.value || typeof c.value !== "object") continue;
      const v = c.value;
      if (v.media_id == null) continue;
      out.push({ kind: v.comment_id != null ? "comment" : "caption", account_id: account, sender_id: null, media_id: String(v.media_id), comment_id: v.comment_id != null ? String(v.comment_id) : null, mid: null, media_url: null, timestamp: isoOf(entry.time), raw: c });
    }
  }
  return out;
}

// The one identity of a mention across Meta's retries: the message id of a story mention, else the media (and comment) id.
export const mentionId = (m) => (m.kind === "story" ? `story:${m.mid || m.media_url || ""}` : m.kind === "dm" ? `dm:${m.mid || m.media_url || ""}#${m.part || 0}` : `${m.kind}:${m.media_id}${m.comment_id ? `/${m.comment_id}` : ""}`);

// ---- flyer uploads (functions/api/flyer.js, the /add/ page) -------------------------------------------------------------------------------
export const FLYER = "flyer:"; // a picture waiting for the reader (bytes as the value, the form's fields as metadata)
export const FLYER_READ = "flyer-read:"; // read: the metadata and the reader's result, never the picture
export const FLYER_TTL = 30 * 86400;
export const FLYER_MAX_FILES = 20; // pictures in one send (a phone's batch of story screenshots)
export const FLYER_MAX_BYTES = 8 * 1024 * 1024; // one picture
export const FLYER_MAX_TOTAL = 60 * 1024 * 1024;
export const FLYER_DAILY = 10; // sends per IP per day
// The picture's own first bytes: JPEG, PNG, WebP, GIF, HEIC/AVIF. -> its type, or "" when it is not a picture.
export function imageType(b) {
  b = new Uint8Array(b.slice ? b.slice(0, 16) : b);
  const s = (i, j) => String.fromCharCode(...b.slice(i, j));
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e) return "image/png";
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return "image/webp";
  if (s(0, 3) === "GIF") return "image/gif";
  const f = s(4, 12);
  if (/^ftyp(heic|heix|mif1)/.test(f)) return "image/heic";
  if (/^ftypavif/.test(f)) return "image/avif";
  return "";
}
