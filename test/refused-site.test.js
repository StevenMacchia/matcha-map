// popupped.com's terms forbid automated reading (2027-01-02): nothing is kept with it as the source, unless a person found the same date
// on the brand's own account or the venue's page, and then that page is the source.
import test from "node:test";
import assert from "node:assert/strict";
import { refusedSite, listingOnly } from "../ingest/lib/validated.js";
import { keepEvent, ownSource } from "../ingest/lib/write.js";

const POP = "https://www.popupped.com/listing/?id=b-matcha-pop-up-1";
const ev = (o = {}) => ({ id: "0123456789ab", source_id: "b-matcha", brand: "B Matcha", title: "B Matcha pop-up", start: "2027-01-10T10:00:00-05:00", city: "Orlando", state: "FL", country: "US", source_url: POP, evidence: [POP], posts: { instagram: null, tiktok: null, other: POP }, ...o });

test("an event found only on popupped.com is not kept", () => {
  assert.equal(keepEvent(ev()), false);
  assert.equal(keepEvent(ev({ validated_from: POP })), false);
  assert.equal(keepEvent(ev({ source_url: "https://www.instagram.com/p/abc/", evidence: [] })), true);
});

test("one backed by the brand's or the venue's page is kept with that page as its source", () => {
  const own = "https://luma.com/b-matcha", e = ev({ validated_by: "manual", validated_from: own });
  assert.equal(keepEvent(e), true);
  const o = ownSource(e);
  assert.deepEqual([o.source_url, o.evidence, o.posts.other], [own, [own], null]);
  const plain = ev({ source_url: own, evidence: [own] });
  assert.equal(ownSource(plain), plain);
});

test("a refused site is a listing site too, and only that host", () => {
  for (const u of [POP, "http://popupped.com/", "https://popupped.com?x=1"]) assert.ok(refusedSite(u) && listingOnly(u), u);
  for (const u of ["https://notpopupped.com/", "https://popupped.com.example/", "https://popabout.app/e/1", "", null]) assert.ok(!refusedSite(u), String(u));
});
