// /api/ig/callback: where Instagram sends the brand back after its consent page (docs/CONNECT.md). GET ?code&state:
//   1. the state must be ours and under ten minutes old;
//   2. the code is exchanged for a short-lived token (POST api.instagram.com/oauth/access_token, with INSTAGRAM_APP_SECRET),
//   3. that for a long-lived one (60 days, graph.instagram.com/access_token, ig_exchange_token),
//   4. /me gives user_id (the professional account id) and username;
//   5. connected:<user_id> in the INTAKE namespace = {username, token, expires_at, connected_at, token_at, scopes, status}, plus an index
//      connected-app:<app-scoped id> -> user_id for a deauthorize that names the app-scoped id.
// Then the brand lands on /connect/?done=<username>. Any failure lands on /connect/?error=<short code> (denied, setup, state, expired,
// code, exchange, token, profile). The code and the token are never put in a URL we send back, a log line or an answer.
import { kvOf, methodNot } from "../../_lib/http.js";
import { checkState, cleanCode, TOKEN_URL, GRAPH, VERSION, REDIRECT_URI, CONNECTED, APP_INDEX, HANDLE_RE, IG_ID_RE, unwrap, makeRow, rowTtl, back, parseIds } from "../../_lib/ig.js";

// Ids past 2^53 sent as JSON numbers would lose digits in r.json(): parseIds keeps user_id and id as the digits Meta sent.
const readJson = async (r) => { try { return parseIds(await r.text()); } catch { return null; } };

export async function onRequestGet({ request, env }) {
  const kv = kvOf(env);
  if (!kv || !env.INSTAGRAM_APP_ID || !env.INSTAGRAM_APP_SECRET || !env.IG_STATE_SECRET) return back(request, { error: "setup" });
  const q = new URL(request.url).searchParams;
  if (q.get("error")) return back(request, { error: "denied" }); // the brand pressed Cancel (error=access_denied)
  const st = await checkState(q.get("state"), env.IG_STATE_SECRET);
  if (st !== "ok") return back(request, { error: st === "expired" ? "expired" : "state" });
  const code = cleanCode(q.get("code"));
  if (!code) return back(request, { error: "code" });

  // 2. code -> short-lived token
  let short;
  try {
    const r = await fetch(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: env.INSTAGRAM_APP_ID, client_secret: env.INSTAGRAM_APP_SECRET, grant_type: "authorization_code", redirect_uri: REDIRECT_URI, code }) });
    short = r.ok ? unwrap(await readJson(r)) : null;
  } catch { short = null; }
  if (!short || !short.access_token) return back(request, { error: "exchange" });

  // 3. short-lived -> long-lived (60 days)
  let long;
  try {
    const r = await fetch(`${GRAPH}/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: env.INSTAGRAM_APP_SECRET, access_token: short.access_token })}`);
    long = r.ok ? await readJson(r) : null;
  } catch { long = null; }
  if (!long || !long.access_token) return back(request, { error: "token" });

  // 4. who connected
  let me;
  try {
    const r = await fetch(`${GRAPH}/${VERSION}/me?${new URLSearchParams({ fields: "user_id,username,id", access_token: long.access_token })}`);
    me = r.ok ? unwrap(await readJson(r)) : null;
  } catch { me = null; }
  const igUserId = String(me?.user_id ?? (typeof short.user_id === "string" ? short.user_id : ""));
  const username = String(me?.username || "");
  if (!IG_ID_RE.test(igUserId) || !HANDLE_RE.test(username)) return back(request, { error: "profile" });

  // 5. store it; a brand connecting again keeps its first connected_at
  const now = Date.now();
  let before = null;
  try { before = JSON.parse(await kv.get(CONNECTED + igUserId)); } catch { before = null; }
  const row = makeRow({ username, token: long.access_token, expiresIn: long.expires_in || 5184000, scopes: short.permissions ?? [], now, connectedAt: before?.connected_at || null });
  await kv.put(CONNECTED + igUserId, JSON.stringify(row), rowTtl(row, now));
  const appId = me?.id != null ? String(me.id) : "";
  if (IG_ID_RE.test(appId) && appId !== igUserId) await kv.put(APP_INDEX + appId, igUserId, rowTtl(row, now));
  return back(request, { done: row.username });
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : methodNot("GET"));
