// /api/flyers: the pictures sent through /api/flyer, for the reader (ingest/mentions.js). Needs "Authorization: Bearer <INTAKE_TOKEN>".
//   GET              ?limit=40: the waiting pictures, oldest first -> {ok, flyers: [{id, at, batch, n, type, size, name, handle, url, note}], more}
//   GET ?id=<id>     the picture's bytes, with its type
//   POST {id, result} done: the picture is deleted; flyer-read:<id> keeps its fields and the reader's result (30 days), never the picture
import { json, kvOf, readBody, guard, methodNot, NOT_SET_UP } from "../_lib/http.js";
import { FLYER, FLYER_READ, READ_TTL } from "../_lib/mentions.js";

const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

export async function onRequestGet({ request, env }) {
  const denied = guard(request, env);
  if (denied) return denied;
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  const q = new URL(request.url).searchParams;
  const id = q.get("id");
  if (id) {
    if (!ID_RE.test(id)) return json({ error: "Bad id." }, 400);
    const got = await kv.getWithMetadata(FLYER + id, "arrayBuffer");
    if (!got || !got.value) return json({ error: "Not found (it may have expired or already been read)." }, 404);
    return new Response(got.value, { status: 200, headers: { "content-type": got.metadata?.type || "application/octet-stream", "cache-control": "no-store" } });
  }
  const limit = Math.max(1, Math.min(40, Number(q.get("limit")) || 40));
  const list = await kv.list({ prefix: FLYER, limit });
  const flyers = list.keys.map((k) => ({ id: k.name.slice(FLYER.length), ...(k.metadata || {}) })).sort((a, b) => String(a.at).localeCompare(String(b.at)) || (a.n || 0) - (b.n || 0));
  return json({ ok: true, flyers, more: !list.list_complete });
}

export async function onRequestPost({ request, env }) {
  const denied = guard(request, env);
  if (denied) return denied;
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  const body = await readBody(request);
  if (!body || !ID_RE.test(String(body.id || ""))) return json({ error: "Send {id, result}." }, 400);
  const got = await kv.getWithMetadata(FLYER + body.id, "arrayBuffer");
  if (!got || !got.value) return json({ error: "Not found (it may have expired or already been read)." }, 404);
  await kv.put(FLYER_READ + body.id, JSON.stringify({ id: body.id, ...(got.metadata || {}), read_at: new Date().toISOString(), result: JSON.stringify(body.result ?? null).slice(0, 4000) }), { expirationTtl: READ_TTL });
  await kv.delete(FLYER + body.id);
  return json({ ok: true, id: body.id, status: "read" });
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : ctx.request.method === "POST" ? onRequestPost(ctx) : methodNot("GET, POST"));
