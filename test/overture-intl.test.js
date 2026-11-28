// International Overture rows (lane-international, rung 2): what becomes a core shop row outside the US.
import test from "node:test";
import assert from "node:assert/strict";
import { usableIntl, usable, isMatchaNamed, coreRowIntl, toCandidateIntl } from "../ingest/shops-overture.js";
import { checkRow } from "../ingest/lib/shops/curated.js";
import { MARKETS, marketCodes } from "../ingest/lib/shops/markets-intl.js";
import { COUNTRY_CODES } from "../ingest/lib/country.js";

const place = (o = {}) => ({ id: "ov-1", name: "Matcha Room", tax: "cafe", conf: 0.9, status: "open", street: "Prinsengracht 12", city: "Amsterdam", region: "NH", zip: "1015 CJ", country: "NL", website: "https://matcharoom.example/", socials: ["https://instagram.com/matcharoom"], phone: "+31201234567", lat: 52.37, lng: 4.88, sources: [{ dataset: "meta", license: "CDLA-Permissive-2.0", record_id: "1" }], ...o });

test("every market is a real country with a scope and a box", () => {
  for (const m of MARKETS) {
    assert.ok(COUNTRY_CODES.has(m.cc), m.cc);
    assert.ok([1, 2, 3].includes(m.scope));
    assert.ok(m.bbox[0] < m.bbox[2] && m.bbox[1] < m.bbox[3]);
  }
  assert.deepEqual(marketCodes(1), ["GB", "NL", "FR", "PL", "SG"]);
});

test("usableIntl: a street with a digit anywhere, a city, a market country, open, 0.6 confidence; never a US place", () => {
  assert.ok(usableIntl(place()));
  assert.ok(usableIntl(place({ street: "12 Old Compton St", country: "GB" })));
  assert.ok(!usableIntl(place({ street: "Prinsengracht" })), "no street number");
  assert.ok(!usableIntl(place({ conf: 0.5 })));
  assert.ok(!usableIntl(place({ status: "permanently_closed" })));
  assert.ok(!usableIntl(place({ country: "US" })));
  assert.ok(!usableIntl(place({ country: "BR" })), "not a market yet");
  assert.ok(!usableIntl(place({ city: "" })));
  assert.ok(!usable(place()), "the US rule is unchanged: a Dutch place is not a US place");
});

test("matcha names in Latin, Japanese and Korean script", () => {
  for (const n of ["Matcha Room", "抹茶カフェ", "マッチャ堂", "말차 스튜디오", "MATCHA & Co"]) assert.ok(isMatchaNamed(place({ name: n })), n);
  assert.ok(!isMatchaNamed(place({ name: "Cafe Central" })));
  assert.ok(!isMatchaNamed(place({ name: "Matcha Hair Studio", tax: "beauty_salon" })), "a salon is not a cafe");
});

test("coreRowIntl is a row curated.js accepts: country set, no state, region kept, shown as overture-confirmed", () => {
  const r = coreRowIntl(place(), "2026-11-28");
  assert.equal(r.country, "NL");
  assert.equal(r.state, null);
  assert.equal(r.region, "NH");
  assert.equal(r.confirmed_via, "overture");
  const c = checkRow(r);
  assert.ok(c.shop, JSON.stringify(c));
  assert.equal(c.shop.country, "NL");
  assert.match(c.shop.id, /^brand:web-matcha-room-nl-amsterdam-/);
  assert.equal(c.shop.verified, false, "overture rows are shown, unverified until the shop's own site confirms");
  assert.equal(c.shop.lat, 52.37);
});

test("a regional code like GB-ENG loses the country prefix; the Maiko hold carries over", () => {
  assert.equal(coreRowIntl(place({ country: "GB", region: "GB-ENG", street: "1 High St" })).region, "ENG");
  assert.equal(coreRowIntl(place({ name: "Matcha Cafe Maiko" })).confirmed_via, undefined);
});

test("toCandidateIntl has no US state and carries the country", () => {
  const c = toCandidateIntl(place());
  assert.equal(c.state, "");
  assert.equal(c.country, "NL");
  assert.equal(c.website, "https://matcharoom.example/");
});

test("one shop held twice by Overture, a few hundred metres apart, is one row", async () => {
  const { dedupeSameAddress } = await import("../ingest/lib/country.js");
  const a = { name: "Matcha Mochi Cafe", city: "London", address: "Central, 72-76 Eversholt St" };
  const b = { name: "Matcha Mochi Cafe", city: "London", address: "72-76 Eversholt Street", website: "https://x.example/" };
  const c = { name: "Matcha Mochi Cafe by Mincha", city: "London", address: "163 City Rd" };
  assert.deepEqual(dedupeSameAddress([a, b, c]), [b, c], "the row with a website stays");
  assert.equal(dedupeSameAddress([{ name: "Moya Matcha", city: "London", address: "45 Commercial Street" }, { name: "Moya Matcha", city: "London", address: "4 Market Street" }]).length, 2, "two branches stay two");
});
