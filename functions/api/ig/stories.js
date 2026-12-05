// /api/ig/stories: the current stories of every connected account (docs/CONNECT.md), for the reader, ingest/connected.js. Needs
// "Authorization: Bearer <INTAKE_TOKEN>". The tokens never leave Cloudflare: this route calls Instagram itself and hands back only the
// stories' fields.
//   GET ?limit=15&cursor=<n>  accounts in username order, <limit> at a time (each account costs one or two Instagram calls plus a KV read,
//                            and a Pages Function has a per-request subrequest ceiling, so the page stays small; the reader pages)
//   -> {ok, items: [{story_id, username, ig_user_id, media_type, media_url, timestamp, permalink}], errors: [{username, code}], next}
// Per account: a token with under 10 days left (and at least a day old) is refreshed first (graph.instagram.com/refresh_access_token)
// and the row saved; then one call to GET /{ig-user-id}/stories. Error 190 (expired or revoked) marks the row revoked and drops its
// token; the row stays 30 days so a moderator sees who to ask again. Error codes: expired, revoked, refresh, graph_<code>, http_<status>.
import { json, kvOf, guard, methodNot, NOT_SET_UP } from "../../_lib/http.js";
import { GRAPH, CONNECTED, storiesUrl, mapStories, graphError, refreshDue, rowTtl, revokedRow, listRows, parseIds } from "../../_lib/ig.js";

const readJson = async (r) => { try { return parseIds(await r.text()); } catch { return null; } }; // story ids stay exact

export async function onRequestGet({ request, env }) {
  const denied = guard(request, env);
  if (denied) return denied;
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  const q = new URL(request.url).searchParams;
  const limit = Math.max(1, Math.min(15, Number(q.get("limit")) || 15));
  const start = Math.max(0, Number(q.get("cursor")) || 0);
  const all = (await listRows(kv)).sort((a, b) => a.row.username.localeCompare(b.row.username) || a.ig_user_id.localeCompare(b.ig_user_id));
  const slice = all.slice(start, start + limit);
  const items = [], errors = [];
  for (const { ig_user_id, row: row0 } of slice) {
    let row = row0;
    const now = Date.now();
    if (row.status === "revoked" || !row.token) { errors.push({ username: row.username, code: "revoked" }); continue; }
    const due = refreshDue(row, now);
    if (due === "expired") { errors.push({ username: row.username, code: "expired" }); continue; }
    if (due === "refresh") {
      try {
        const r = await fetch(`${GRAPH}/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: row.token })}`);
        const j = await readJson(r);
        if (r.ok && j && j.access_token) {
          row = { ...row, token: j.access_token, token_at: new Date(now).toISOString(), expires_at: new Date(now + (Number(j.expires_in) || 5184000) * 1000).toISOString() };
          await kv.put(CONNECTED + ig_user_id, JSON.stringify(row), rowTtl(row, now));
        } else if (graphError(j, r.status).revoked) {
          await kv.put(CONNECTED + ig_user_id, JSON.stringify(revokedRow(row, now)), rowTtl(revokedRow(row, now), now));
          errors.push({ username: row.username, code: "revoked" });
          continue;
        } else errors.push({ username: row.username, code: "refresh" }); // the old token still works until it expires: read anyway
      } catch { errors.push({ username: row.username, code: "refresh" }); }
    }
    try {
      const r = await fetch(storiesUrl(ig_user_id, row.token));
      const j = await readJson(r);
      if (r.ok && j && !j.error) { items.push(...mapStories(j, { igUserId: ig_user_id, username: row.username })); continue; }
      const e = graphError(j, r.status);
      if (e.revoked) {
        const dead = revokedRow(row, now);
        await kv.put(CONNECTED + ig_user_id, JSON.stringify(dead), rowTtl(dead, now));
        errors.push({ username: row.username, code: "revoked" });
      } else errors.push({ username: row.username, code: e.code ? `graph_${e.code}` : `http_${r.status}` });
    } catch { errors.push({ username: row.username, code: "network" }); }
  }
  const next = start + limit < all.length ? String(start + limit) : null;
  return json({ ok: true, items, errors, next }, 200, { "x-robots-tag": "noindex, nofollow" });
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : methodNot("GET"));
