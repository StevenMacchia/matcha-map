// The Instagram mention webhook (functions/webhooks/instagram.js) and the reader's queue (functions/api/mentions.js): the verification
// handshake, the signature check on the raw body, what is stored for a story mention and a caption mention, and that a plain direct message
// and anything unsigned or wrongly signed is never stored. Fixtures: test/fixtures/webhooks/*.json, shaped like Meta's documented examples.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { onRequest as hook } from "../functions/webhooks/instagram.js";
import { onRequest as api } from "../functions/api/mentions.js";
import { extractMentions, verifySignature, isoOf, mentionId, safeEqual } from "../functions/_lib/mentions.js";

const SECRET = "test-app-secret", VERIFY = "test-verify-token", INTAKE = "test-intake-token";
const STORY = fs.readFileSync("test/fixtures/webhooks/ig-story-mention.json", "utf8");
const CAPTION = fs.readFileSync("test/fixtures/webhooks/ig-caption-mention.json", "utf8");

function fakeKV() {
  const m = new Map();
  return {
    m,
    async put(k, v, o = {}) { m.set(k, { v, ttl: o.expirationTtl, md: o.metadata }); },
    async get(k) { return m.get(k)?.v ?? null; },
    async getWithMetadata(k) { const r = m.get(k); return r ? { value: r.v, metadata: r.md ?? null } : { value: null, metadata: null }; },
    async delete(k) { m.delete(k); },
    async list({ prefix = "", limit = 1000 } = {}) { const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(); return { keys: keys.slice(0, limit).map((name) => ({ name, metadata: m.get(name).md })), list_complete: keys.length <= limit }; },
  };
}
const env = (kv = fakeKV()) => ({ INTAKE: kv, IG_APP_SECRET: SECRET, IG_WEBHOOK_VERIFY_TOKEN: VERIFY, INTAKE_TOKEN: INTAKE });
const sign = (body, secret = SECRET) => "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
const post = (body, headers = {}) => new Request("https://matchamap.app/webhooks/instagram", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

test("GET: the handshake answers hub.challenge only for the right verify token", async () => {
  const e = env();
  const ok = await hook({ request: new Request(`https://matchamap.app/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158201444`), env: e });
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "1158201444");
  assert.match(ok.headers.get("content-type"), /^text\/plain/);
  for (const q of [`hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`, `hub.mode=unsubscribe&hub.verify_token=${VERIFY}&hub.challenge=1`, `hub.mode=subscribe&hub.verify_token=${VERIFY}`, ""]) {
    const r = await hook({ request: new Request(`https://matchamap.app/webhooks/instagram?${q}`), env: e });
    assert.equal(r.status, 403, q);
  }
  const off = await hook({ request: new Request(`https://matchamap.app/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1`), env: { INTAKE: fakeKV() } });
  assert.equal(off.status, 503); // no token set: never answers the challenge
});

test("POST: a signed story mention is stored with sender, message id, media address, time and the raw element; a plain DM is not", async () => {
  const kv = fakeKV();
  const r = await hook({ request: post(STORY, { "x-hub-signature-256": sign(STORY) }), env: env(kv) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, stored: 1 });
  const keys = [...kv.m.keys()];
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^mention:[a-f0-9]{24}$/);
  assert.equal(kv.m.get(keys[0]).ttl, 14 * 86400);
  const rec = JSON.parse(kv.m.get(keys[0]).v);
  assert.equal(rec.mentions.length, 1);
  const m = rec.mentions[0];
  assert.equal(m.kind, "story");
  assert.equal(m.sender_id, "1234567890123456");
  assert.equal(m.account_id, "17841400000000001");
  assert.match(m.mid, /^aWdfZAG1/);
  assert.match(m.media_url, /^https:\/\/lookaside\.fbsbx\.com\//);
  assert.equal(m.timestamp, "2026-12-05T14:59:59.000Z");
  assert.equal(m.raw.message.attachments[0].type, "story_mention");
  assert.ok(!kv.m.get(keys[0]).v.includes("do you list pop-ups"), "a plain direct message is never stored");
  // Meta retries a delivery it thinks failed: the same body lands on the same key.
  await hook({ request: post(STORY, { "x-hub-signature-256": sign(STORY) }), env: env(kv) });
  assert.equal(kv.m.size, 1);
});

test("POST: caption and comment mentions keep the media id (and comment id) and the time", async () => {
  const kv = fakeKV();
  const r = await hook({ request: post(CAPTION, { "x-hub-signature-256": sign(CAPTION) }), env: env(kv) });
  assert.deepEqual(await r.json(), { ok: true, stored: 2 });
  const rec = JSON.parse([...kv.m.values()][0].v);
  assert.deepEqual(rec.mentions.map((m) => [m.kind, m.media_id, m.comment_id, m.timestamp]), [["caption", "18000000000000222", null, "2026-12-05T15:00:00.000Z"], ["comment", "18000000000000333", "18000000000000444", "2026-12-05T15:00:00.000Z"]]);
  assert.deepEqual(rec.mentions.map(mentionId), ["caption:18000000000000222", "comment:18000000000000333/18000000000000444"]);
});

test("POST: unsigned, wrongly signed, signed with another secret, or a changed body is rejected and nothing is stored", async () => {
  const kv = fakeKV();
  const cases = [
    [{}, 401],
    [{ "x-hub-signature-256": "sha256=" + "0".repeat(64) }, 401],
    [{ "x-hub-signature-256": sign(STORY, "another-secret") }, 401],
    [{ "x-hub-signature-256": sign(STORY).replace("sha256=", "sha1=") }, 401],
    [{ "x-hub-signature-256": sign(STORY + " ") }, 401], // signature of a different body
  ];
  for (const [h, status] of cases) {
    const r = await hook({ request: post(STORY, h), env: env(kv) });
    assert.equal(r.status, status, JSON.stringify(h));
  }
  assert.equal(kv.m.size, 0);
  const noSecret = await hook({ request: post(STORY, { "x-hub-signature-256": sign(STORY) }), env: { INTAKE: kv } });
  assert.equal(noSecret.status, 503);
  const notJson = "not json";
  assert.equal((await hook({ request: post(notJson, { "x-hub-signature-256": sign(notJson) }), env: env(kv) })).status, 400);
  const nothing = JSON.stringify({ object: "instagram", entry: [{ id: "1", time: 1, messaging: [{ sender: { id: "2" }, message: { mid: "m", text: "hello" } }] }] });
  const r = await hook({ request: post(nothing, { "x-hub-signature-256": sign(nothing) }), env: env(kv) });
  assert.deepEqual(await r.json(), { ok: true, stored: 0 });
  assert.equal(kv.m.size, 0);
  assert.equal((await hook({ request: new Request("https://matchamap.app/webhooks/instagram", { method: "PUT" }), env: env(kv) })).status, 405);
});

test("signature and time helpers", async () => {
  const body = new TextEncoder().encode('{"a":1}');
  assert.equal(await verifySignature(sign('{"a":1}'), body, SECRET), true);
  assert.equal(await verifySignature(sign('{"a":1}').toUpperCase().replace("SHA256=", "sha256="), body, SECRET), true); // hex case does not matter
  assert.equal(await verifySignature(sign('{"a":1}'), body, ""), false);
  assert.equal(isoOf(1796482800), "2026-12-05T15:00:00.000Z");
  assert.equal(isoOf(1796482800000), "2026-12-05T15:00:00.000Z");
  assert.equal(isoOf("x"), null);
  assert.ok(safeEqual("abc", "abc") && !safeEqual("abc", "abd") && !safeEqual("abc", "abcd"));
  assert.deepEqual(extractMentions({ object: "page", entry: [] }), []);
  assert.deepEqual(extractMentions(null), []);
  // an echo of our own message is not a mention
  assert.deepEqual(extractMentions({ object: "instagram", entry: [{ id: "1", messaging: [{ sender: { id: "1" }, message: { mid: "e", is_echo: true, attachments: [{ type: "story_mention", payload: { url: "https://x" } }] } }] }] }), []);
});

test("/api/mentions: token gate, the waiting records oldest first, and done moves a record to mention-read", async () => {
  const kv = fakeKV(), e = env(kv);
  await hook({ request: post(STORY, { "x-hub-signature-256": sign(STORY) }), env: e });
  await hook({ request: post(CAPTION, { "x-hub-signature-256": sign(CAPTION) }), env: e });
  const get = (auth) => api({ request: new Request("https://matchamap.app/api/mentions", { headers: auth ? { authorization: auth } : {} }), env: e });
  assert.equal((await get()).status, 401);
  assert.equal((await get("Bearer wrong")).status, 401);
  const j = await (await get(`Bearer ${INTAKE}`)).json();
  assert.equal(j.ok, true);
  assert.equal(j.mentions.length, 2);
  assert.equal(j.more, false);
  assert.ok(j.mentions[0].received <= j.mentions[1].received);
  const id = j.mentions[0].id;
  const done = (body) => api({ request: new Request("https://matchamap.app/api/mentions", { method: "POST", body: JSON.stringify(body), headers: { authorization: `Bearer ${INTAKE}`, "content-type": "application/json" } }), env: e });
  assert.equal((await done({ id: "../x" })).status, 400);
  const r = await done({ id, result: { outcomes: ["written"] } });
  assert.deepEqual(await r.json(), { ok: true, id, status: "read" });
  assert.equal(await kv.get(`mention:${id}`), null);
  const read = JSON.parse(await kv.get(`mention-read:${id}`));
  assert.ok(read.read_at);
  assert.equal(read.result, JSON.stringify({ outcomes: ["written"] }));
  assert.equal(kv.m.get(`mention-read:${id}`).ttl, 30 * 86400);
  assert.equal((await done({ id, result: null })).status, 404); // already read
  assert.equal((await get(`Bearer ${INTAKE}`).then((x) => x.json())).mentions.length, 1);
});

// ---- direct messages (the second door) ----------------------------------------------------------------------------------------------------
const DM = fs.readFileSync("test/fixtures/webhooks/ig-dm-share.json", "utf8");

test("POST: a picture, a shared post and a reel sent by direct message are kept without the sender's words; audio is not", async () => {
  const kv = fakeKV();
  const r = await hook({ request: post(DM, { "x-hub-signature-256": sign(DM) }), env: env(kv) });
  assert.deepEqual(await r.json(), { ok: true, stored: 3 });
  const stored = [...kv.m.values()][0].v;
  assert.ok(!stored.includes("my friend's pop-up"), "the sender's words are never stored");
  const ms = JSON.parse(stored).mentions;
  assert.deepEqual(ms.map((m) => [m.kind, m.attachment_type, m.part]), [["dm", "image", 0], ["dm", "ig_post", 0], ["dm", "ig_reel", 0]]);
  assert.equal(ms[0].sender_id, "1234567890123460");
  assert.match(ms[0].media_url, /asset_id=18000000000000501/);
  assert.equal(ms[1].title, "Matcha pop-up Saturday Dec 12 at Lucky Tree Coffee");
  assert.equal(ms[1].post_id, null); // 18000000000000503 is past 2^53: JSON.parse cannot hold it, so it is not kept wrong
  assert.deepEqual(ms.map(mentionId), ["dm:dm-picture-and-words#0", "dm:dm-shared-post#0", "dm:dm-reel#0"]);
  assert.equal(ms[0].raw.message.text, undefined);
  assert.equal(ms[0].raw.message.attachments.length, 2); // what Meta sent, minus the words
});

// ---- flyer uploads (the third door) -------------------------------------------------------------------------------------------------------
import { onRequest as flyer } from "../functions/api/flyer.js";
import { onRequest as flyers } from "../functions/api/flyers.js";
import { imageType } from "../functions/_lib/mentions.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c636060606000000005000157a5a3a50000000049454e44ae426082", "hex");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60)]);
function upload(files, fields = {}, ip = "203.0.113.7") {
  const fd = new FormData();
  for (const [name, bytes, type] of files) fd.append("files", new Blob([bytes], { type }), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return new Request("https://matchamap.app/api/flyer", { method: "POST", body: fd, headers: { "cf-connecting-ip": ip } });
}

test("/api/flyer: many pictures at once are kept with the form's fields; anything that is not a picture, or the honeypot, is not", async () => {
  const kv = fakeKV(), e = env(kv);
  const r = await flyer({ request: upload([["a.png", PNG, "image/png"], ["b.jpg", JPG, "image/jpeg"]], { handle: "@TestBrand", url: "https://www.instagram.com/testbrand/", note: "saw it in her story" }), env: e });
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.stored, 2);
  const keys = [...kv.m.keys()].filter((k) => k.startsWith("flyer:"));
  assert.equal(keys.length, 2);
  const md = kv.m.get(keys[0]).md;
  assert.equal(md.handle, "testbrand");
  assert.equal(md.url, "https://www.instagram.com/testbrand/");
  assert.equal(md.batch, j.batch);
  assert.ok(JSON.stringify(md).length < 1024);
  assert.equal(kv.m.get(keys[0]).ttl, 30 * 86400);
  // not a picture, too many, a bad handle, the honeypot, nothing at all
  assert.equal((await flyer({ request: upload([["x.txt", Buffer.from("hello there, not an image"), "text/plain"]]), env: e })).status, 422);
  assert.equal((await flyer({ request: upload(Array.from({ length: 21 }, (_, i) => [`${i}.png`, PNG, "image/png"])), env: e })).status, 422);
  assert.equal((await flyer({ request: upload([["a.png", PNG, "image/png"]], { handle: "not a handle!" }), env: e })).status, 422);
  const hp = await flyer({ request: upload([["a.png", PNG, "image/png"]], { company: "spam inc" }), env: e });
  assert.equal((await hp.json()).stored, 0);
  assert.equal((await flyer({ request: new Request("https://matchamap.app/api/flyer", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), env: e })).status, 400);
  assert.equal([...kv.m.keys()].filter((k) => k.startsWith("flyer:")).length, 2);
  assert.equal((await flyer({ request: upload([["a.png", PNG, "image/png"]]), env: { INTAKE_TOKEN: "x" } })).status, 503);
  assert.deepEqual([imageType(PNG), imageType(JPG), imageType(Buffer.from("GIF89a....")), imageType(Buffer.from("nope"))], ["image/png", "image/jpeg", "image/gif", ""]);
});

test("/api/flyers: token gate, the list with fields, the bytes, and done deletes the picture and keeps only its fields", async () => {
  const kv = fakeKV(), e = env(kv);
  await flyer({ request: upload([["a.png", PNG, "image/png"]], { handle: "testbrand" }), env: e });
  const auth = { authorization: `Bearer ${INTAKE}` };
  assert.equal((await flyers({ request: new Request("https://matchamap.app/api/flyers"), env: e })).status, 401);
  const list = await (await flyers({ request: new Request("https://matchamap.app/api/flyers", { headers: auth }), env: e })).json();
  assert.equal(list.flyers.length, 1);
  const f = list.flyers[0];
  assert.equal(f.handle, "testbrand");
  assert.equal(f.type, "image/png");
  const bytes = await flyers({ request: new Request(`https://matchamap.app/api/flyers?id=${f.id}`, { headers: auth }), env: e });
  assert.equal(bytes.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), PNG);
  const done = await flyers({ request: new Request("https://matchamap.app/api/flyers", { method: "POST", body: JSON.stringify({ id: f.id, result: { outcome: "written" } }), headers: { ...auth, "content-type": "application/json" } }), env: e });
  assert.equal((await done.json()).status, "read");
  assert.equal(kv.m.has(`flyer:${f.id}`), false);
  const kept = JSON.parse(kv.m.get(`flyer-read:${f.id}`).v);
  assert.equal(kept.handle, "testbrand");
  assert.ok(!kv.m.get(`flyer-read:${f.id}`).v.includes("PNG"));
  assert.equal((await flyers({ request: new Request(`https://matchamap.app/api/flyers?id=${f.id}`, { headers: auth }), env: e })).status, 404);
});
