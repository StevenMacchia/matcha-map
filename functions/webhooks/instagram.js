// /webhooks/instagram: Meta's Instagram webhook callback (docs/STORY-MENTIONS.md). Subscribed fields: messages (story mentions, and pictures,
// shared posts and shared stories sent to us by direct message) and mentions (caption and comment mentions).
//   GET   the verification handshake: hub.mode=subscribe and hub.verify_token equal to IG_WEBHOOK_VERIFY_TOKEN -> 200 with hub.challenge as
//         plain text; anything else 403.
//   POST  a delivery. Rejected (401) unless X-Hub-Signature-256 is the HMAC-SHA256 of the raw body keyed by IG_APP_SECRET. The mentions it
//         carries (functions/_lib/mentions.js) are stored as one record, mention:<first 24 hex of the body's SHA-256> in the INTAKE namespace
//         (14 days), so a retried delivery lands on the same key; then 200 at once. ingest/mentions.js reads them through /api/mentions.
// Environment (Pages secrets, never in the repo): IG_WEBHOOK_VERIFY_TOKEN, IG_APP_SECRET; the INTAKE KV binding (wrangler.jsonc).
// Nothing but mentions and the pictures, shared posts and shared stories sent to us by direct message is stored (never a message's words): a
// delivery with none (a text-only message, a reaction) is answered 200 and forgotten.
import { kvOf, methodNot } from "../_lib/http.js";
import { verifySignature, extractMentions, sha256Hex, safeEqual, MAX_BODY, PENDING, PENDING_TTL } from "../_lib/mentions.js";

const text = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export function onRequestGet({ request, env }) {
  const want = env && env.IG_WEBHOOK_VERIFY_TOKEN;
  if (!want) return text("IG_WEBHOOK_VERIFY_TOKEN is not set on this project.", 503);
  const q = new URL(request.url).searchParams;
  const challenge = q.get("hub.challenge");
  if (q.get("hub.mode") !== "subscribe" || !challenge || !safeEqual(q.get("hub.verify_token") || "", want)) return text("Not allowed.", 403);
  return text(challenge);
}

export async function onRequestPost({ request, env }) {
  const secret = env && env.IG_APP_SECRET;
  if (!secret) return json({ error: "IG_APP_SECRET is not set on this project." }, 503);
  const kv = kvOf(env);
  if (!kv) return json({ error: "No INTAKE namespace bound." }, 503);
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return json({ error: "Too large." }, 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BODY) return json({ error: "Too large." }, 413);
  const sig = request.headers.get("x-hub-signature-256");
  if (!sig) return json({ error: "Unsigned." }, 401);
  if (!(await verifySignature(sig, bytes, secret))) return json({ error: "Bad signature." }, 401);
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: "Not JSON." }, 400); }
  const mentions = extractMentions(payload);
  if (!mentions.length) return json({ ok: true, stored: 0 });
  const id = (await sha256Hex(bytes)).slice(0, 24);
  const record = { id, received: new Date().toISOString(), object: payload.object, mentions };
  await kv.put(PENDING + id, JSON.stringify(record), { expirationTtl: PENDING_TTL });
  return json({ ok: true, stored: mentions.length });
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : ctx.request.method === "POST" ? onRequestPost(ctx) : methodNot("GET, POST"));
