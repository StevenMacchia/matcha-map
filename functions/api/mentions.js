// /api/mentions: the stored Instagram mentions (functions/webhooks/instagram.js) for the reader, ingest/mentions.js. Needs
// "Authorization: Bearer <INTAKE_TOKEN>" like /api/queue.
//   GET   ?limit=40 (max 40): the records still waiting, oldest first -> {ok, mentions: [{id, received, mentions: [...]}], more}
//   POST  {id, result}: the reader is done with record <id>: mention:<id> -> mention-read:<id> (30 days) with result (what it wrote or why
//         not, at most 4000 characters as JSON) and read_at.
import { json, kvOf, readBody, guard, methodNot, NOT_SET_UP } from "../_lib/http.js";
import { PENDING, READ, READ_TTL, KEY_RE } from "../_lib/mentions.js";

export async function onRequestGet({ request, env }) {
  const denied = guard(request, env);
  if (denied) return denied;
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  const limit = Math.max(1, Math.min(40, Number(new URL(request.url).searchParams.get("limit")) || 40));
  const list = await kv.list({ prefix: PENDING, limit });
  const rows = (await Promise.all(list.keys.map(async (k) => { try { return JSON.parse(await kv.get(k.name)); } catch { return null; } }))).filter(Boolean);
  rows.sort((a, b) => String(a.received).localeCompare(String(b.received)));
  return json({ ok: true, mentions: rows, more: !list.list_complete });
}

export async function onRequestPost({ request, env }) {
  const denied = guard(request, env);
  if (denied) return denied;
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  const body = await readBody(request);
  if (!body || !KEY_RE.test(String(body.id || ""))) return json({ error: "Send {id, result}." }, 400);
  const raw = await kv.get(PENDING + body.id);
  if (!raw) return json({ error: "Not found (it may have expired or already been read)." }, 404);
  let rec;
  try { rec = JSON.parse(raw); } catch { rec = { id: body.id }; }
  const result = JSON.stringify(body.result ?? null).slice(0, 4000);
  await kv.put(READ + body.id, JSON.stringify({ ...rec, read_at: new Date().toISOString(), result }), { expirationTtl: READ_TTL });
  await kv.delete(PENDING + body.id);
  return json({ ok: true, id: body.id, status: "read" });
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : ctx.request.method === "POST" ? onRequestPost(ctx) : methodNot("GET, POST"));
