// /api/ig/deauthorize: Meta's Deauthorize callback for the Instagram app (docs/CONNECT.md). When a brand removes Matcha Map in Instagram's
// "Apps and websites" settings, Meta POSTs a form with signed_request (base64url signature "." base64url JSON, HMAC-SHA256 with the app
// secret). We check it with INSTAGRAM_APP_SECRET (and IG_APP_SECRET, the Facebook app's, since Meta's pages do not say which one an
// Instagram-Login app signs with), then delete that account's row and token at once. The payload's user_id is looked up both as the
// professional account id and as the app-scoped id (connected-app:<id>).
// The answer is the data-deletion shape ({url, confirmation_code}), so the same address also works as a Data Deletion callback.
import { json, kvOf, methodNot } from "../../_lib/http.js";
import { parseSignedRequest, CONNECTED, APP_INDEX, IG_ID_RE } from "../../_lib/ig.js";

export async function onRequestPost({ request, env }) {
  const kv = kvOf(env);
  const secrets = [env && env.INSTAGRAM_APP_SECRET, env && env.IG_APP_SECRET].filter(Boolean);
  if (!kv || !secrets.length) return json({ error: "Not set up." }, 503);
  if (Number(request.headers.get("content-length") || 0) > 8000) return json({ error: "Too large." }, 413);
  const raw = await request.text();
  if (raw.length > 8000) return json({ error: "Too large." }, 413);
  let signed = new URLSearchParams(raw).get("signed_request");
  if (!signed) { try { signed = JSON.parse(raw).signed_request; } catch { signed = null; } }
  const data = await parseSignedRequest(signed, secrets);
  if (!data) return json({ error: "Bad signed_request." }, 400);
  const uid = String(data.user_id ?? "");
  if (!IG_ID_RE.test(uid)) return json({ error: "No user_id." }, 400);
  const viaApp = await kv.get(APP_INDEX + uid);
  const ids = [...new Set([uid, viaApp].filter((x) => x && IG_ID_RE.test(String(x))))];
  for (const id of ids) await kv.delete(CONNECTED + id);
  await kv.delete(APP_INDEX + uid);
  const confirmation_code = `mm${uid.slice(-6)}${Date.now().toString(36)}`;
  return json({ url: `https://matchamap.app/data-deletion/?code=${confirmation_code}`, confirmation_code });
}

export const onRequest = (ctx) => (ctx.request.method === "POST" ? onRequestPost(ctx) : methodNot("POST"));
