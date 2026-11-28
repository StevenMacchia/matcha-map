// GET /api/metrics -> JSON for the dashboard at /m/. Needs "Authorization: Bearer <INTAKE_TOKEN>" like /api/queue.
// Visitors human vs bot per day, by state, path group, top paths and referrers, devices, feature counts, top clicked cards
// (resolved to names from the data files), RSVP totals per day and top pop-ups, map size, and the last daily run.
import { json, kvOf, guard, methodNot } from "../_lib/http.js";
import { dayOf, lastDays, dayCounts, summarize, listAll, hourlySeries, rowsInLast, rollup, ROW_TTL } from "../_lib/metrics.js";

async function asset(env, request, path) {
  try { const r = await env.ASSETS.fetch(new URL(path, request.url)); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function rsvpRows(kv, cap = 1500) {
  const keys = (await listAll(kv, "rsvp:")).slice(0, cap), rows = [];
  for (let i = 0; i < keys.length; i += 25) {
    await Promise.all(keys.slice(i, i + 25).map(async (k) => {
      const ev = k.name.split(":")[1]; let at = "";
      try { const v = await kv.get(k.name, "json"); at = (v && v.at) || ""; } catch { /* keep the row, no date */ }
      rows.push({ event: ev, at: at || "1970-01-01T00:00:00Z" });
    }));
  }
  return { rows, capped: keys.length >= cap };
}

// When counting began: the first row's creation time (KV gives each row's expiry, which is creation + ROW_TTL), else the first day.
export async function countingSince(kv) {
  const first = (await kv.list({ prefix: "mp:", limit: 1 })).keys[0];
  if (!first) return null;
  const day = first.name.split(":")[1], rows = await listAll(kv, `mp:${day}:`);
  const exp = Math.min(...rows.map((r) => r.expiration || Infinity));
  return Number.isFinite(exp) ? new Date((exp - ROW_TTL) * 1000).toISOString() : day + "T00:00:00Z";
}

// The last 24 hours come from the live rows of the last two UTC days (a finished day's rollup has no hours): the hour by hour series for the
// chart, and the whole-dashboard counts for the 24 hours window. Rows written before the "h" field existed fall outside both.
export async function last24(kv, now = new Date()) {
  const days = lastDays(2, dayOf(now)), [p, f] = await Promise.all([Promise.all(days.map((d) => listAll(kv, `mp:${d}:`))), Promise.all(days.map((d) => listAll(kv, `mf:${d}:`)))]);
  const pages = p.flat(), feats = f.flat(), since = new Date(Math.floor(now.getTime() / 3600e3) * 3600e3 - 23 * 3600e3).toISOString();
  return { hourly: hourlySeries(pages, feats, now, 24), counts: rollup(rowsInLast(pages, now, 24), rowsInLast(feats, now, 24)), since };
}

export async function onRequestGet({ request, env }) {
  const denied = guard(request, env); if (denied) return denied;
  const kv = kvOf(env); if (!kv) return json({ error: "KV is not bound." }, 503);
  const today = dayOf();
  const [perDay, slim, shops, daily] = await Promise.all([
    Promise.all(lastDays(30, today).map(async (day) => ({ day, counts: await dayCounts(kv, day, today) }))),asset(env, request, "/data/events-slim.json"), asset(env, request, "/data/shops.json"), asset(env, request, "/data/daily-status.json")]);
  const events = (slim && slim.events) || [], names = {};
  for (const e of events) names["e:" + e.id] = `${e.brand || e.title}${e.city ? ", " + e.city : ""}${e.state ? " " + e.state : ""}${e.start ? " (" + String(e.start).slice(5, 10) + ")" : ""}`;
  const now = Date.now(), upcoming = events.filter((e) => Date.parse(e.end || e.start) >= now).length;
  const [rsvp, live] = await Promise.all([rsvpRows(kv), last24(kv).catch(() => null)]);
  const out = summarize(perDay, { names, rsvp, last24: live });
  out.hourly = live ? live.hourly : null;
  out.today = today; out.since = await countingSince(kv); out.generatedAt = new Date().toISOString();
  out.map = { shops: shops ? (shops.shops || []).length : null, events: events.length, upcoming, dataGenerated: slim ? slim.generated : null };
  out.run = daily || null;
  return json(out, 200, { "cache-control": "private, no-store" });
}
export const onRequest = () => methodNot("GET");
