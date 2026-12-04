// The hashtag keep funnel, replayed offline over stored posts: no Graph call, no model, no network, nothing written unless --out.
//   node ingest/hashtag-funnel.js [--out file.json] [--posts .cache/hashtag-posts.jsonl]
// Each post goes the way ingest/lib/hashtags.js harvest() takes it (analyze -> processItems -> settle -> the validation the gate reads),
// and the first stage it fails is counted, per tag and per sample. The samples are every caption text the repo keeps:
//   posts     .cache/hashtag-posts.jsonl, the harvest's own record of each fresh post (since this file landed; full captions, tag known)
//   fixture   test/fixtures/graph-hashtag-sample.json, 120 Graph answers of #matchapopup and #matchabar (2026-11-23)
//   finds     data/watchlist.json accounts found via a hashtag: the first 160 characters of the caption that proposed each (tag unknown)
//   events    data/events.json hashtag:* events: the stored words around the date (source_text, at most 300 characters)
// Hashtag media carry no caption owner and no location tag (instagram-graph.js HASHTAG_FIELDS), so neither is replayed.
import fs from "node:fs";
import { analyze, settle, harvestCtx, postStage, STAGES } from "./lib/hashtags.js";
import { processItems } from "./lib/pipeline.js";
import { postTimeOf } from "./lib/extract.js";
import { loadHosts } from "./lib/watchlist.js";

process.env.MATCHA_NO_MODEL = "1"; // the model never reads a replayed post

const TRIANGLE_CITIES = new Set(["Raleigh", "Durham", "Chapel Hill", "Cary", "Apex", "Morrisville", "Carrboro", "Wake Forest", "Garner", "Holly Springs", "Fuquay-Varina", "Knightdale", "Wendell", "Hillsborough", "Pittsboro", "Research Triangle Park", "RTP"]);
export const isTriangle = (c) => c && c.state === "NC" && TRIANGLE_CITIES.has(c.city);

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
function readJsonl(f) {
  try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

// One post -> {stage, candidates}. stage: the first stage it falls out at, or the outcome ("validated" / "unconfirmed").
export async function replayPost(post, tag, ctx, now) {
  const a = analyze(post, tag, ctx);
  const pre = postStage(a, post);
  if (pre) return { stage: pre, a, candidates: [] };
  const { candidates: cs } = await processItems([a.item.raw], a.item.source, { now, handle: a.item.source.instagram });
  if (!cs.length) return { stage: "no date", a, candidates: [] };
  const good = settle(cs, { now, placeFrom: a.item.placeFrom, item: a.item });
  if (!good.length) return { stage: "date passed", a, candidates: [] };
  return { stage: good.some((c) => c.validated_by) ? "validated" : "unconfirmed", a, candidates: good };
}

const bump = (m, k, n = 1) => { m[k] = (m[k] || 0) + n; };

export async function run({ postsFile = ".cache/hashtag-posts.jsonl", now = new Date() } = {}) {
  const wl = readJson("data/watchlist.json", { accounts: [] });
  const sources = readJson("data/sources.json", []);
  const ctx = harvestCtx({ wl, sources: Array.isArray(sources) ? sources : sources.sources || [], hosts: loadHosts(), queried: [] });
  const samples = {};
  const add = (name, rows) => { samples[name] = rows; };

  add("posts", readJsonl(postsFile).map((r) => ({ tag: r.tag, now: new Date(r.at), post: { caption: r.caption, permalink: r.permalink, timestamp: r.timestamp, media_type: r.media_type } })));
  const fixture = readJson("test/fixtures/graph-hashtag-sample.json", []);
  add("fixture", fixture.map((p) => ({ tag: p.tag, now: new Date("2026-11-23T02:00:00Z"), post: p })));
  add("finds", wl.accounts.filter((a) => a.found_via === "hashtag" && a.notes && /instagram\.com/.test(a.found_from || "")).map((a) => ({
    tag: "", now: new Date(a.first_seen), handle: a.handle,
    post: { caption: a.notes.replace(/^retired by the caption rules \([^)]*\): /, ""), permalink: a.found_from, timestamp: postTimeOf(a.found_from), media_type: "IMAGE" },
  })));
  const events = (readJson("data/events.json", { events: [] }).events || []).filter((e) => String(e.source_id).startsWith("hashtag:") && (e.source_text || e.description));
  // A stored event passed the matcha, brand and place stages on its full caption, which is gone: its kept words get back what that read
  // had (the brand's handle, the matcha tag, the city as the tag it most likely came from), so the replay judges the date and the owner.
  const cityTag = (e) => (e.city ? `#${String(e.city).toLowerCase().replace(/[^a-z]/g, "")}${String(e.state || "").toLowerCase()}` : "");
  add("events", events.map((e) => ({ tag: "", now: new Date(e.first_seen || now), was: e, post: { caption: `${e.source_text || e.description}\n${e.handle ? `@${e.handle} ` : `#${String(e.source_id).slice(8).replace(/[^a-z0-9]/gi, "")} `}#matcha ${cityTag(e)}`, permalink: e.source_url, timestamp: postTimeOf(e.source_url), media_type: "IMAGE" } })));

  const out = {};
  for (const [name, rows] of Object.entries(samples)) {
    const s = { posts: rows.length, stages: {}, byTag: {}, triangle: { posts: 0, stages: {} }, events: [] };
    for (const r of rows) {
      const ts = r.post.timestamp ? new Date(r.post.timestamp) : null;
      // a replayed post is read as of the run that saw it: a relative day resolves against its own time, and "upcoming" is that run's
      const res = await replayPost({ ...r.post, timestamp: ts ? ts.toISOString().replace(/\.000Z$/, "+0000") : null }, r.tag, ctx, r.now);
      bump(s.stages, res.stage);
      if (r.tag) { const t = (s.byTag[r.tag] ||= { posts: 0, stages: {} }); t.posts++; bump(t.stages, res.stage); }
      const tri = isTriangle(res.a?.place) || res.candidates.some(isTriangle) || (r.was && isTriangle(r.was));
      if (tri) { s.triangle.posts++; bump(s.triangle.stages, res.stage); }
      for (const c of res.candidates) s.events.push({ brand: c.brand, handle: c.handle, start: c.start, city: c.city, state: c.state, venue: c.venue, address: c.address, validated_by: c.validated_by || null, hold: c.hold || null, quote: c.validated_quote || c.date_quote || null, read_from: c.read_from || null, url: c.source_url, text: (c.source_text || "").slice(0, 160), triangle: isTriangle(c) });
    }
    out[name] = s;
  }
  return out;
}

const STAGE_ORDER = (STAGES || []).concat(["no date", "date passed", "unconfirmed", "validated"]);
export function table(s) {
  const keys = [...new Set([...STAGE_ORDER, ...Object.keys(s.stages)])].filter((k) => s.stages[k]);
  return keys.map((k) => `${k}: ${s.stages[k]}`).join(", ");
}

if (process.argv[1] && process.argv[1].endsWith("hashtag-funnel.js")) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const res = await run({ postsFile: arg("--posts") || ".cache/hashtag-posts.jsonl" });
  for (const [name, s] of Object.entries(res)) {
    console.log(`${name}: ${s.posts} posts; ${table(s)}`);
    console.log(`  Triangle: ${s.triangle.posts} posts; ${table(s.triangle)}`);
    for (const [t, v] of Object.entries(s.byTag)) console.log(`  #${t}: ${v.posts} posts; ${table(v)}`);
  }
  if (arg("--out")) fs.writeFileSync(arg("--out"), JSON.stringify(res, null, 2) + "\n");
}
