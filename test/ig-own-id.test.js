import test from "node:test";
import assert from "node:assert/strict";
import { graph, creds, resetHealed, ownIdFailure, findOwnBusinessId, OwnIdStop, Stop, BASE } from "../ingest/adapters/instagram-graph.js";
import { graphSkipped, isOwnIdError } from "../ingest/lib/watchlist.js";
import { findDates, refDate } from "../ingest/lib/extract.js";

const OLD = "17841409304705072", NEW = "17841414211474955";
const ownIdBody = { error: { message: `Unsupported get request. Object with ID '${OLD}' does not exist, cannot be loaded due to missing permissions, or does not support this operation.`, code: 100, error_subcode: 33 } };
const rate = { take: () => true };
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pages = (...ig) => ({ data: ig.map((a, i) => ({ id: `p${i}`, name: `Page ${i}`, ...(a ? { instagram_business_account: a } : {}) })) });

test("own id failure: code 100 subcode 33 on the id at the root of the url", () => {
  const url = `${BASE}/${OLD}?fields=x&access_token=T`;
  assert.equal(ownIdFailure(ownIdBody.error, url), OLD);
  assert.equal(ownIdFailure(ownIdBody.error, `${BASE}/99999?fields=x`), null, "another object's id is not ours");
  assert.equal(ownIdFailure({ message: "Invalid user id", code: 110 }, url), null, "an unreadable account is not our id failing");
});

test("a re-linked account: the run finds the current Matcha Map id, retries, and reads from then on", async () => {
  resetHealed();
  const seen = [];
  const http = async (url) => {
    seen.push(url);
    if (url.startsWith(`${BASE}/me/accounts`)) return reply(200, pages({ id: NEW, username: "matcha.map.app" }, { id: "1784999", username: "someones.personal" }));
    if (url.startsWith(`${BASE}/${OLD}`)) return reply(400, ownIdBody);
    return reply(200, { business_discovery: { username: "amatosweetlover" } });
  };
  const j = await graph(`${BASE}/${OLD}?fields=x&access_token=T`, rate, http);
  assert.equal(j.business_discovery.username, "amatosweetlover");
  assert.ok(seen.at(-1).startsWith(`${BASE}/${NEW}?`), "the retry goes to the new id");
  assert.equal(creds({ INSTAGRAM_TOKEN: "T", INSTAGRAM_BUSINESS_ID: OLD }).id, NEW, "later calls use the new id without asking again");
  resetHealed();
});

test("only the Matcha Map account is ever picked, never another account on the same login", async () => {
  const http = async () => reply(200, pages({ id: "1784999", username: "stevens.personal" }, { id: "1785000", username: "swoly" }));
  assert.equal(await findOwnBusinessId("T", rate, http), null);
  const two = async () => reply(200, pages({ id: "1", username: "matcha.map.app" }, { id: "2", username: "matchamap.app" }));
  assert.equal(await findOwnBusinessId("T", rate, two), null, "two candidates: ask a person");
  const one = async () => reply(200, pages(null, { id: "3", username: "matchamap.app" }));
  assert.equal(await findOwnBusinessId("T", rate, one), "3");
});

test("no current id found: the run stops without marking any account", async () => {
  resetHealed();
  const http = async (url) => (url.startsWith(`${BASE}/me/accounts`) ? reply(200, pages()) : reply(400, ownIdBody));
  await assert.rejects(() => graph(`${BASE}/${OLD}?fields=x&access_token=T`, rate, http), (e) => e instanceof OwnIdStop && e instanceof Stop && /INSTAGRAM_BUSINESS_ID/.test(e.message));
});

test("watch list: an account stamped with our own id's failure is read again, a real refusal still waits a week", () => {
  const now = new Date("2026-11-29T20:00:00Z");
  const own = { status: "watching", graph_error: `Graph API HTTP 400: Unsupported get request. Object with ID '${OLD}' does not exist, cannot be loaded`, graph_error_at: "2026-11-27T20:00:00Z" };
  assert.ok(isOwnIdError(own.graph_error));
  assert.equal(graphSkipped(own, now), false);
  const other = { status: "watching", graph_error: "Graph API HTTP 500: server error", graph_error_at: "2026-11-27T20:00:00Z" };
  assert.equal(graphSkipped(other, now), true);
  assert.equal(graphSkipped({ status: "unreadable" }, now), true);
});

test("a sale day named like a weekday is not a relative date", () => {
  const ref = refDate(new Date("2026-11-29T18:00:00Z"), "America/New_York");
  assert.deepEqual(findDates("Upcoming Events BLACK FRIDAY WEEKEND", ref), []);
  assert.deepEqual(findDates("Cyber Monday sale", ref), []);
  assert.equal(findDates("see you this Friday", ref).length, 1, "a plain Friday still counts");
  assert.equal(findDates("Black Friday weekend Nov 27 10AM-2PM", ref).length, 1, "an explicit date still counts");
});
