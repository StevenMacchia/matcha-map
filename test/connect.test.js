// "Connect your Instagram" (docs/CONNECT.md): the signed state, Meta's signed_request, the KV row, the five routes under functions/api/ig/
// with Instagram's answers stubbed (globalThis.fetch, shaped like Meta's documented examples), and door 5 of the reader (ingest/connected.js)
// with a composed flyer through the real OCR and writer in a temporary folder. No real token, no real Meta call.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { signState, checkState, authorizeUrl, cleanCode, parseSignedRequest, makeSignedRequest, makeRow, publicRow, refreshDue, rowTtl, mapStories, unwrap, graphError, STATE_TTL_MS, REDIRECT_URI, SCOPE } from "../functions/_lib/ig.js";
import { onRequest as start } from "../functions/api/ig/start.js";
import { onRequest as callback } from "../functions/api/ig/callback.js";
import { onRequest as deauthorize } from "../functions/api/ig/deauthorize.js";
import { onRequest as connected } from "../functions/api/ig/connected.js";
import { onRequest as stories } from "../functions/api/ig/stories.js";
import { runConnected, storyReading } from "../ingest/connected.js";
import { STEPS } from "../ingest/hourly.js";
import { ocrAvailable } from "../ingest/lib/ocr.js";
import { evidenceClass, MENTION } from "../ingest/lib/validated.js";
import { keepEvent } from "../ingest/lib/write.js";
import { HOW_FOUND } from "../ingest/lib/roster.js";

const STATE_SECRET = "test-state-secret", APP_ID = "1234567890", APP_SECRET = "test-ig-app-secret", FB_SECRET = "test-fb-app-secret", INTAKE = "test-intake-token";
const IG_ID = "17841400000000077", APP_SCOPED = "9988776655";

function fakeKV() {
  const m = new Map();
  return {
    m,
    async put(k, v, o = {}) { m.set(k, { v, ttl: o.expirationTtl }); },
    async get(k) { return m.get(k)?.v ?? null; },
    async delete(k) { m.delete(k); },
    async list({ prefix = "", limit = 1000, cursor } = {}) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
      const from = Number(cursor) || 0, page = keys.slice(from, from + limit);
      return { keys: page.map((name) => ({ name })), list_complete: from + limit >= keys.length, cursor: String(from + limit) };
    },
  };
}
const env = (kv = fakeKV(), o = {}) => ({ INTAKE: kv, INSTAGRAM_APP_ID: APP_ID, INSTAGRAM_APP_SECRET: APP_SECRET, IG_STATE_SECRET: STATE_SECRET, IG_APP_SECRET: FB_SECRET, INTAKE_TOKEN: INTAKE, ...o });
const get = (url, headers = {}) => new Request(url, { headers });
const auth = { authorization: `Bearer ${INTAKE}` };
const res = (j, status = 200) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });

// globalThis.fetch, stubbed for one test: handler(url, opts) -> Response. Every call is recorded.
async function withFetch(handler, fn) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, opts = {}) => { calls.push({ url: String(url), opts }); return handler(new URL(String(url)), opts); };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}

// ---- state and signed_request ---------------------------------------------------------------------------------------------------------------
test("state: signed with IG_STATE_SECRET, good for ten minutes, refused when changed, old or signed by another secret", async () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const s = await signState(STATE_SECRET, { now });
  assert.match(s, /^\d{13}\.[a-f0-9]+\.[a-f0-9]{64}$/);
  assert.equal(await checkState(s, STATE_SECRET, { now }), "ok");
  assert.equal(await checkState(s, STATE_SECRET, { now: now + STATE_TTL_MS - 1 }), "ok");
  assert.equal(await checkState(s, STATE_SECRET, { now: now + STATE_TTL_MS + 1 }), "expired");
  assert.equal(await checkState(s, "other-secret", { now }), "bad");
  const [exp, nonce, sig] = s.split(".");
  assert.equal(await checkState(`${Number(exp) + 600000}.${nonce}.${sig}`, STATE_SECRET, { now }), "bad"); // a longer life is not ours
  for (const x of ["", "abc", null, `${exp}.${nonce}`, `${exp}.${nonce}.${"0".repeat(64)}`]) assert.equal(await checkState(x, STATE_SECRET, { now }), "bad");
  assert.notEqual(await signState(STATE_SECRET, { now }), s); // a fresh nonce each time
});

test("the authorize address: Instagram's login page, our app id, our callback, code, instagram_business_basic and the state", () => {
  const u = new URL(authorizeUrl({ appId: APP_ID, state: "S" }));
  assert.equal(u.origin + u.pathname, "https://www.instagram.com/oauth/authorize");
  assert.deepEqual(Object.fromEntries(u.searchParams), { client_id: APP_ID, redirect_uri: "https://matchamap.app/api/ig/callback", response_type: "code", scope: "instagram_business_basic", state: "S" });
  assert.equal(REDIRECT_URI, "https://matchamap.app/api/ig/callback");
  assert.equal(SCOPE, "instagram_business_basic");
  assert.equal(cleanCode("AQBx#_"), "AQBx"); // Meta: the #_ on the end is not part of the code
});

test("signed_request: Meta's format checked with either app secret; a wrong signature, algorithm or body is refused; long ids keep their digits", async () => {
  const p = { algorithm: "HMAC-SHA256", issued_at: 1733400000, user_id: IG_ID };
  const sr = await makeSignedRequest(p, APP_SECRET);
  assert.deepEqual(await parseSignedRequest(sr, [APP_SECRET]), p);
  assert.deepEqual(await parseSignedRequest(await makeSignedRequest(p, FB_SECRET), [APP_SECRET, FB_SECRET]), p);
  assert.equal(await parseSignedRequest(sr, ["nope"]), null);
  assert.equal(await parseSignedRequest(await makeSignedRequest({ ...p, algorithm: "none" }, APP_SECRET), [APP_SECRET]), null);
  const [sig, body] = sr.split(".");
  assert.equal(await parseSignedRequest(`${sig}.${body}x`, [APP_SECRET]), null);
  assert.equal(await parseSignedRequest("", [APP_SECRET]), null);
  // a JSON number past 2^53
  const enc = (s) => Buffer.from(s).toString("base64url");
  const crypto = await import("node:crypto");
  const pay = enc(`{"algorithm":"HMAC-SHA256","issued_at":1,"user_id":17841400000000077}`);
  const big = `${crypto.createHmac("sha256", APP_SECRET).update(pay).digest("base64url")}.${pay}`;
  assert.equal((await parseSignedRequest(big, [APP_SECRET])).user_id, "17841400000000077");
});

test("the KV row: {username, token, expires_at, connected_at, scopes}; moderators see no token; refresh under 10 days and over a day old", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const row = makeRow({ username: "TestBrand", token: "LONG", expiresIn: 5184000, scopes: "instagram_business_basic", now });
  assert.deepEqual(Object.keys(row).sort(), ["connected_at", "expires_at", "scopes", "status", "token", "token_at", "username"]);
  assert.equal(row.username, "testbrand");
  assert.equal(row.expires_at, "2027-02-03T12:00:00.000Z");
  assert.deepEqual(row.scopes, ["instagram_business_basic"]);
  assert.deepEqual(publicRow(row, now), { username: "testbrand", connected_at: row.connected_at, expires_at: row.expires_at, status: "active" });
  assert.equal(refreshDue(row, now), null);
  assert.equal(refreshDue(row, Date.parse(row.expires_at) - 5 * 86400e3), "refresh");
  assert.equal(refreshDue({ ...row, expires_at: new Date(now + 5 * 86400e3).toISOString(), token_at: new Date(now - 3600e3).toISOString() }, now), null); // under a day old
  assert.equal(refreshDue(row, Date.parse(row.expires_at) + 1), "expired");
  assert.equal(rowTtl(row, now).expirationTtl, 5184000 + 7 * 86400);
  assert.deepEqual(unwrap({ data: [{ access_token: "A", user_id: "1" }] }), { access_token: "A", user_id: "1" });
  assert.deepEqual(unwrap({ access_token: "A" }), { access_token: "A" });
  assert.equal(graphError({ error: { code: 190, error_subcode: 463 } }).revoked, true);
  assert.equal(graphError({ error: { code: 4 } }).revoked, false);
});

test("the stories answer -> items; ids stay strings; a video with no media_url keeps media_url null", () => {
  const j = { data: [{ id: "18000000000000001", media_type: "IMAGE", media_url: "https://scontent.cdninstagram.com/a.jpg", timestamp: "2026-12-05T10:00:00+0000", permalink: "https://www.instagram.com/stories/testbrand/18000000000000001/" }, { id: "18000000000000002", media_type: "VIDEO", timestamp: "2026-12-05T11:00:00+0000" }, { media_type: "IMAGE" }] };
  const items = mapStories(j, { igUserId: IG_ID, username: "testbrand" });
  assert.equal(items.length, 2);
  assert.deepEqual(Object.keys(items[0]).sort(), ["ig_user_id", "media_type", "media_url", "permalink", "story_id", "timestamp", "username"]);
  assert.equal(items[0].story_id, "18000000000000001");
  assert.equal(items[1].media_url, null);
  assert.deepEqual(mapStories({}, { igUserId: IG_ID, username: "x" }), []);
});

// ---- the routes -----------------------------------------------------------------------------------------------------------------------------
test("/api/ig/start: a 302 to Instagram's login with a state that checks; without its secrets it goes back to /connect/?error=setup", async () => {
  const r = await start({ request: get("https://matchamap.app/api/ig/start"), env: env() });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(r.headers.get("x-robots-tag"), /noindex/);
  const u = new URL(r.headers.get("location"));
  assert.equal(u.host, "www.instagram.com");
  assert.equal(await checkState(u.searchParams.get("state"), STATE_SECRET), "ok");
  const off = await start({ request: get("https://matchamap.app/api/ig/start"), env: { INTAKE: fakeKV() } });
  assert.equal(off.headers.get("location"), "https://matchamap.app/connect/?error=setup");
  assert.equal((await start({ request: new Request("https://matchamap.app/api/ig/start", { method: "POST" }), env: env() })).status, 405);
});

// Instagram's three answers in the documented shapes (the short-lived one inside data[], /me inside data[] too).
function instagram({ shortOk = true, longOk = true, username = "TestBrand", meWrapped = true } = {}) {
  return (u, opts) => {
    if (u.href === "https://api.instagram.com/oauth/access_token") {
      assert.equal(opts.method, "POST");
      const f = new URLSearchParams(String(opts.body));
      assert.deepEqual({ client_id: f.get("client_id"), client_secret: f.get("client_secret"), grant_type: f.get("grant_type"), redirect_uri: f.get("redirect_uri"), code: f.get("code") }, { client_id: APP_ID, client_secret: APP_SECRET, grant_type: "authorization_code", redirect_uri: "https://matchamap.app/api/ig/callback", code: "THE-CODE" });
      return shortOk ? res({ data: [{ access_token: "SHORT-TOKEN", user_id: IG_ID, permissions: "instagram_business_basic" }] }) : res({ error_type: "OAuthException", code: 400, error_message: "Invalid code" }, 400);
    }
    if (u.origin === "https://graph.instagram.com" && u.pathname === "/access_token") {
      assert.deepEqual(Object.fromEntries(u.searchParams), { grant_type: "ig_exchange_token", client_secret: APP_SECRET, access_token: "SHORT-TOKEN" });
      return longOk ? res({ access_token: "LONG-TOKEN", token_type: "bearer", expires_in: 5184000 }) : res({ error: { code: 190 } }, 400);
    }
    if (u.origin === "https://graph.instagram.com" && u.pathname === "/v27.0/me") {
      assert.equal(u.searchParams.get("access_token"), "LONG-TOKEN");
      const me = { user_id: IG_ID, username, id: APP_SCOPED };
      return res(meWrapped ? { data: [me] } : me);
    }
    throw new Error(`unexpected call ${u.href}`);
  };
}

test("/api/ig/callback: state, code -> short -> long-lived token, /me; stores connected:<user_id> and lands on /connect/?done=<username>", async () => {
  const kv = fakeKV();
  const state = await signState(STATE_SECRET);
  await withFetch(instagram(), async (calls) => {
    const r = await callback({ request: get(`https://matchamap.app/api/ig/callback?code=THE-CODE%23_&state=${state}`), env: env(kv) });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "https://matchamap.app/connect/?done=testbrand");
    assert.equal(calls.length, 3);
  });
  const row = JSON.parse(kv.m.get(`connected:${IG_ID}`).v);
  assert.equal(row.username, "testbrand");
  assert.equal(row.token, "LONG-TOKEN");
  assert.deepEqual(row.scopes, ["instagram_business_basic"]);
  assert.equal(row.status, "active");
  assert.ok(Date.parse(row.expires_at) > Date.now() + 59 * 86400e3);
  assert.ok(kv.m.get(`connected:${IG_ID}`).ttl > 60 * 86400);
  assert.equal(kv.m.get(`connected-app:${APP_SCOPED}`).v, IG_ID);
  // connecting again keeps the first connected_at; /me answered bare works too
  await withFetch(instagram({ meWrapped: false }), async () => {
    await callback({ request: get(`https://matchamap.app/api/ig/callback?code=THE-CODE&state=${await signState(STATE_SECRET)}`), env: env(kv) });
  });
  assert.equal(JSON.parse(kv.m.get(`connected:${IG_ID}`).v).connected_at, row.connected_at);
});

test("/api/ig/callback failures: each lands on /connect/?error=<code>, stores nothing, and never puts the code or a token in the address", async () => {
  const cases = [
    [async () => `code=THE-CODE&state=${await signState(STATE_SECRET)}`, env(fakeKV(), { INSTAGRAM_APP_SECRET: "" }), instagram(), "setup"],
    [async () => `error=access_denied&error_reason=user_denied&state=${await signState(STATE_SECRET)}`, env(), instagram(), "denied"],
    [async () => `code=THE-CODE&state=nope`, env(), instagram(), "state"],
    [async () => `code=THE-CODE&state=${await signState(STATE_SECRET, { now: Date.now() - STATE_TTL_MS - 1000 })}`, env(), instagram(), "expired"],
    [async () => `code=THE-CODE&state=${await signState("someone-else")}`, env(), instagram(), "state"],
    [async () => `state=${await signState(STATE_SECRET)}`, env(), instagram(), "code"],
    [async () => `code=THE-CODE&state=${await signState(STATE_SECRET)}`, env(), instagram({ shortOk: false }), "exchange"],
    [async () => `code=THE-CODE&state=${await signState(STATE_SECRET)}`, env(), instagram({ longOk: false }), "token"],
    [async () => `code=THE-CODE&state=${await signState(STATE_SECRET)}`, env(), instagram({ username: "not a handle!" }), "profile"],
  ];
  for (const [q, e, handler, code] of cases) {
    await withFetch(handler, async () => {
      const r = await callback({ request: get(`https://matchamap.app/api/ig/callback?${await q()}`), env: e });
      const loc = r.headers.get("location");
      assert.equal(loc, `https://matchamap.app/connect/?error=${code}`, code);
      assert.ok(!/THE-CODE|TOKEN/.test(loc));
      assert.equal([...e.INTAKE.m.keys()].filter((k) => k.startsWith("connected")).length, 0, code);
    });
  }
});

test("/api/ig/deauthorize: a signed request deletes the row, by professional or app-scoped id; a bad signature changes nothing", async () => {
  const kv = fakeKV();
  const put = () => { kv.m.set(`connected:${IG_ID}`, { v: JSON.stringify(makeRow({ username: "testbrand", token: "LONG", expiresIn: 5184000 })) }); kv.m.set(`connected-app:${APP_SCOPED}`, { v: IG_ID }); };
  const post = (body) => new Request("https://matchamap.app/api/ig/deauthorize", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } });
  put();
  const bad = await deauthorize({ request: post(`signed_request=${await makeSignedRequest({ algorithm: "HMAC-SHA256", user_id: IG_ID }, "wrong")}`), env: env(kv) });
  assert.equal(bad.status, 400);
  assert.ok(kv.m.has(`connected:${IG_ID}`));
  const ok = await deauthorize({ request: post(`signed_request=${await makeSignedRequest({ algorithm: "HMAC-SHA256", issued_at: 1, user_id: IG_ID }, APP_SECRET)}`), env: env(kv) });
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.match(j.confirmation_code, /^[a-z0-9]+$/);
  assert.match(j.url, /^https:\/\/matchamap\.app\/data-deletion\//);
  assert.ok(!kv.m.has(`connected:${IG_ID}`));
  put();
  const byApp = await deauthorize({ request: post(`signed_request=${await makeSignedRequest({ algorithm: "HMAC-SHA256", user_id: APP_SCOPED }, FB_SECRET)}`), env: env(kv) });
  assert.equal(byApp.status, 200);
  assert.equal([...kv.m.keys()].length, 0);
  assert.equal((await deauthorize({ request: post("signed_request="), env: env(kv) })).status, 400);
  assert.equal((await deauthorize({ request: get("https://matchamap.app/api/ig/deauthorize"), env: env(kv) })).status, 405);
});

test("/api/ig/connected: INTAKE_TOKEN only; usernames and dates, never a token", async () => {
  const kv = fakeKV();
  kv.m.set(`connected:${IG_ID}`, { v: JSON.stringify(makeRow({ username: "testbrand", token: "SECRET-LONG", expiresIn: 5184000 })) });
  kv.m.set(`connected-app:${APP_SCOPED}`, { v: IG_ID });
  assert.equal((await connected({ request: get("https://matchamap.app/api/ig/connected"), env: env(kv) })).status, 401);
  const r = await connected({ request: get("https://matchamap.app/api/ig/connected", auth), env: env(kv) });
  const text = await r.text();
  assert.ok(!text.includes("SECRET-LONG") && !text.includes("token"));
  const j = JSON.parse(text);
  assert.equal(j.accounts.length, 1);
  assert.deepEqual(Object.keys(j.accounts[0]).sort(), ["connected_at", "expires_at", "status", "username"]);
});

test("/api/ig/stories: one call per account, a refresh when due, error 190 marks the row revoked; tokens never in the answer", async () => {
  const kv = fakeKV();
  const now = Date.now();
  const mk = (username, token, o = {}) => JSON.stringify({ ...makeRow({ username, token, expiresIn: 5184000, now: now - 2 * 86400e3 }), ...o });
  kv.m.set("connected:111", { v: mk("alpha", "TOKEN-A") });
  kv.m.set("connected:222", { v: mk("bravo", "TOKEN-B", { expires_at: new Date(now + 3 * 86400e3).toISOString() }) }); // due for refresh
  kv.m.set("connected:333", { v: mk("charlie", "TOKEN-C") }); // revoked at Instagram
  kv.m.set("connected:444", { v: mk("delta", "TOKEN-D", { expires_at: new Date(now - 1000).toISOString() }) }); // expired
  kv.m.set("connected-app:5", { v: "111" });
  const handler = (u) => {
    assert.equal(u.origin, "https://graph.instagram.com");
    if (u.pathname === "/refresh_access_token") { assert.equal(u.searchParams.get("access_token"), "TOKEN-B"); assert.equal(u.searchParams.get("grant_type"), "ig_refresh_token"); return res({ access_token: "TOKEN-B2", token_type: "bearer", expires_in: 5184000 }); }
    const m = /^\/v27\.0\/(\d+)\/stories$/.exec(u.pathname);
    assert.ok(m, u.pathname);
    assert.equal(u.searchParams.get("fields"), "id,media_type,media_url,timestamp,permalink");
    const tok = u.searchParams.get("access_token");
    if (tok === "TOKEN-C") return res({ error: { message: "Error validating access token", type: "OAuthException", code: 190, error_subcode: 460 } }, 400);
    if (tok === "TOKEN-B2") return res({ data: [{ id: "18000000000000202", media_type: "VIDEO", timestamp: new Date(now - 3600e3).toISOString() }] });
    assert.equal(tok, "TOKEN-A");
    return res({ data: [{ id: "18000000000000101", media_type: "IMAGE", media_url: "https://scontent.cdninstagram.com/a.jpg", timestamp: new Date(now - 3600e3).toISOString(), permalink: "https://www.instagram.com/stories/alpha/18000000000000101/" }] });
  };
  assert.equal((await stories({ request: get("https://matchamap.app/api/ig/stories"), env: env(kv) })).status, 401);
  await withFetch(handler, async (calls) => {
    const r = await stories({ request: get("https://matchamap.app/api/ig/stories", auth), env: env(kv) });
    const text = await r.text();
    assert.ok(!/TOKEN-/.test(text));
    const j = JSON.parse(text);
    assert.deepEqual(j.items.map((x) => [x.username, x.story_id, x.media_type]), [["alpha", "18000000000000101", "IMAGE"], ["bravo", "18000000000000202", "VIDEO"]]);
    assert.equal(j.items[0].ig_user_id, "111");
    assert.deepEqual(j.errors, [{ username: "charlie", code: "revoked" }, { username: "delta", code: "expired" }]);
    assert.equal(j.next, null);
    assert.equal(calls.length, 4); // alpha, bravo refresh + stories, charlie; delta is not called
  });
  const b = JSON.parse(kv.m.get("connected:222").v);
  assert.equal(b.token, "TOKEN-B2");
  assert.ok(Date.parse(b.expires_at) > now + 59 * 86400e3);
  const c = JSON.parse(kv.m.get("connected:333").v);
  assert.equal(c.status, "revoked");
  assert.equal(c.token, null); // kept as a row, without the dead token
  assert.equal(kv.m.get("connected:333").ttl, 30 * 86400);
  // paging: one account a page
  await withFetch(handler, async () => {
    const j = await (await stories({ request: get("https://matchamap.app/api/ig/stories?limit=1", auth), env: env(kv) })).json();
    assert.equal(j.next, "1");
  });
});

// ---- door 5: ingest/connected.js ---------------------------------------------------------------------------------------------------------
const skip = !ocrAvailable() && "tesseract.js not installed";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function composeFlyer(lines, { width = 1080, height = 1920, size = 64 } = {}) {
  const gap = Math.round(size * 1.6), top = Math.round((height - gap * (lines.length - 1)) / 2);
  const text = lines.map((l, i) => `<text x="${width / 2}" y="${top + i * gap}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="bold" fill="#1d3b1f" text-anchor="middle">${esc(l)}</text>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f3f7e9"/>${text}</svg>`)).png().toBuffer();
}
const FULL = ["MATCHA POP-UP", "SATURDAY, DECEMBER 12", "11AM - 3PM", "LUCKY TREE COFFEE", "1104 BROAD ST, DURHAM, NC"];
const NOW = new Date("2026-12-05T16:00:00Z");
const PERMALINK = "https://www.instagram.com/stories/testbrand/18000000000000301/";
const HOME = process.cwd();
test.afterEach(() => process.chdir(HOME));
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-connected-"));
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/events.json"), JSON.stringify({ generated: null, events: [] }));
  process.chdir(dir);
  return dir;
}
const geocoder = { geocode: async (c) => ({ ...c, lat: 35.9940, lng: -78.8986, geocode_source: "test" }), save() {} };
const state = () => ({ sources: [], wl: { updated: null, accounts: [] }, roster: { note: "", updated: null, accounts: [] } });
const ENV = { INTAKE_URL: "https://matchamap.test", INTAKE_TOKEN: "T" };
const quiet = () => {};
const STORIES = [
  { story_id: "18000000000000301", username: "testbrand", ig_user_id: IG_ID, media_type: "IMAGE", media_url: "https://scontent.cdninstagram.com/v/t51/flyer.jpg", timestamp: "2026-12-05T14:59:59+0000", permalink: PERMALINK },
  { story_id: "18000000000000302", username: "testbrand", ig_user_id: IG_ID, media_type: "VIDEO", media_url: null, timestamp: "2026-12-05T15:10:00+0000", permalink: null },
];
function routeStub(flyer) {
  const calls = { route: 0, image: 0 };
  const http = async (url, opts = {}) => {
    const u = new URL(url);
    assert.equal(u.host, "matchamap.test", url); // the reader never calls Instagram: the route does
    assert.equal(u.pathname, "/api/ig/stories");
    assert.equal(opts.headers.authorization, "Bearer T");
    calls.route++;
    return res({ ok: true, items: STORIES, errors: [{ username: "oldbrand", code: "revoked" }], next: null });
  };
  const imageHttp = async (url) => { calls.image++; assert.match(url, /^https:\/\/scontent\.cdninstagram\.com\//); return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => flyer.buffer.slice(flyer.byteOffset, flyer.byteOffset + flyer.length) }; };
  return { calls, http, imageHttp };
}

test("door 5: a connected story with a full flyer is written validated by ocr, via connected, from its permalink; a video is recorded unread; the same story twice is a no-op", { skip }, async () => {
  sandbox();
  const s = routeStub(await composeFlyer(FULL));
  const st = state();
  const lines = [];
  const out = await runConnected({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, state: st, log: (l) => lines.push(l) });
  assert.equal(s.calls.image, 1); // the video is not fetched
  assert.equal(out.written.length, 1);
  const [e] = JSON.parse(fs.readFileSync("data/events.json", "utf8")).events;
  assert.equal(e.via, "connected");
  assert.equal(e.validated_by, "ocr");
  assert.equal(e.validated_from, PERMALINK);
  assert.equal(e.source_url, PERMALINK);
  assert.equal(e.validated, true);
  assert.equal(e.start.slice(0, 10), "2026-12-12");
  assert.equal(e.city, "Durham");
  assert.equal(e.image_url, null);
  assert.equal(e.image, null);
  assert.match(e.read_from.owner, /connected/);
  assert.equal(evidenceClass(e), "image");
  assert.ok(!fs.readFileSync("data/events.json", "utf8").includes("cdninstagram"));
  assert.equal(keepEvent({ ...e, title: "testbrand pop-up", description: "" }, { sourceIds: new Set() }), true);
  const rows = JSON.parse(fs.readFileSync("data/mentions.json", "utf8")).mentions;
  assert.equal(rows.length, 2);
  const [img, vid] = rows;
  assert.equal(img.id, "connected:18000000000000301");
  assert.equal(img.via, "connected");
  assert.equal(img.kind, "story");
  assert.equal(img.handle, "testbrand");
  assert.equal(img.link, PERMALINK);
  assert.equal(img.outcome, "written");
  assert.deepEqual(img.events, [e.id]);
  assert.equal(vid.outcome, "not written");
  assert.match(vid.reason, /video/);
  assert.ok(!JSON.stringify(rows).includes("cdninstagram"));
  assert.ok(lines.some((l) => /@oldbrand: revoked/.test(l)));
  const r = JSON.parse(fs.readFileSync("data/roster.json", "utf8")).accounts.find((x) => x.handle === "testbrand");
  assert.equal(r.how_found, "connected");
  // the next hour: both stories are still up, and nothing is read or written again
  const again = await runConnected({ env: ENV, now: NOW, http: s.http, imageHttp: s.imageHttp, geocoder, state: st, log: quiet });
  assert.equal(again.readings.length, 0);
  assert.equal(s.calls.image, 1);
  assert.equal(JSON.parse(fs.readFileSync("data/mentions.json", "utf8")).mentions.length, 2);
});

test("door 5 --dry reads and writes nothing; off without INTAKE_URL; wired into the hourly run, validated.js and the roster", { skip }, async () => {
  sandbox();
  const s = routeStub(await composeFlyer(FULL));
  const out = await runConnected({ env: ENV, now: NOW, dry: true, http: s.http, imageHttp: s.imageHttp, geocoder, state: state(), log: quiet });
  assert.equal(out.readings.length, 2);
  assert.equal(JSON.parse(fs.readFileSync("data/events.json", "utf8")).events.length, 0);
  assert.ok(!fs.existsSync("data/mentions.json"));
  const off = await runConnected({ env: {}, http: async () => { throw new Error("no call when off"); }, log: quiet });
  assert.equal(off.off, true);
  assert.deepEqual(STEPS.map((x) => x[0]), ["watch", "mentions", "connected"]);
  assert.ok(MENTION.has("connected"));
  assert.ok(HOW_FOUND.includes("connected"));
  const old = storyReading({ ...STORIES[0], timestamp: "2026-12-03T10:00:00Z" }, { now: NOW });
  assert.match(old.why, /expired/);
  assert.equal(storyReading({ ...STORIES[0], permalink: null }, { now: NOW }).item.source_url, "https://www.instagram.com/stories/testbrand/");
});

test("parseIds keeps long numeric ids as their digits and leaves everything else alone", async () => {
  const { parseIds } = await import("../functions/_lib/ig.js");
  assert.deepEqual(parseIds('{"data":[{"access_token":"A","user_id":17841400000000077,"permissions":"instagram_business_basic"}]}'), { data: [{ access_token: "A", user_id: "17841400000000077", permissions: "instagram_business_basic" }] });
  assert.deepEqual(parseIds('{"id": 12, "expires_in": 5184000, "user_id": "17841400000000077"}'), { id: 12, expires_in: 5184000, user_id: "17841400000000077" });
});
