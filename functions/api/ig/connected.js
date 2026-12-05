// /api/ig/connected: the accounts that connected their Instagram (docs/CONNECT.md), for a moderator. Needs
// "Authorization: Bearer <INTAKE_TOKEN>" like /api/mentions. GET -> {ok, accounts: [{username, connected_at, expires_at, status}]},
// status active | expired | revoked. Never a token.
import { json, kvOf, guard, methodNot, NOT_SET_UP } from "../../_lib/http.js";
import { publicRow, listRows } from "../../_lib/ig.js";

export async function onRequestGet({ request, env }) {
  const denied = guard(request, env);
  if (denied) return denied;
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  const now = Date.now();
  const accounts = (await listRows(kv)).map((x) => publicRow(x.row, now)).sort((a, b) => a.username.localeCompare(b.username));
  return json({ ok: true, accounts }, 200, { "x-robots-tag": "noindex, nofollow" });
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : methodNot("GET"));
