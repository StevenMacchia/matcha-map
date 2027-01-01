import { test } from "node:test";
import assert from "node:assert/strict";
import * as pop from "../ingest/lib/sites/popabout.js";
import { validationFor, legacyValidation, gateEvents, HOLD } from "../ingest/lib/validate.js";
import { validated } from "../ingest/lib/validated.js";
import { NAMES } from "../ingest/lib/sites/index.js";

const NOW = new Date("2027-01-01T12:00:00Z");
const page = (o = {}) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Event", name: "Matcha pop-up at Solidcore Addison", startDate: "2027-01-02T09:00:00-06:00", endDate: "2027-01-02T13:00:00-06:00", description: "Their own words.", image: ["https://popabout.app/og.png"], location: { "@type": "Place", name: "Solidcore Addison", address: { "@type": "PostalAddress", streetAddress: "5455 Belt Line Rd, Suite 120", addressLocality: "Addison", addressRegion: "TX", postalCode: "75254", addressCountry: "US" } }, organizer: { "@type": "Organization", name: "Drinkity Dinkity" }, ...o })}</script>`;
const ID = "fd627165-fe8e-57b8-84ed-74500b69188a", URL_ = `https://popabout.app/e/${ID}`;

test("popabout: an event page gives the brand, the hours and the address, never the site's own words or picture", () => {
  const r = pop.parseEventPage(page(), URL_, NOW);
  assert.equal(r.organizer.name, "Drinkity Dinkity");
  assert.equal(r.hints.start, "2027-01-02T09:00:00-06:00");
  assert.equal(r.hints.venue, "Solidcore Addison");
  assert.match(r.hints.address, /^5455 Belt Line Rd/);
  assert.ok(!JSON.stringify(r).includes("Their own words") && !JSON.stringify(r).includes("og.png"));
});

test("popabout: a shop's own hours, a day that is over and a page with no street are left out", () => {
  const loc = (name, street) => ({ "@type": "Place", name, address: { "@type": "PostalAddress", streetAddress: street, addressLocality: "Phoenix", addressRegion: "AZ", addressCountry: "US" } });
  assert.equal(pop.parseEventPage(page({ organizer: { name: "999 Matcha Bar" }, location: loc("999 Matcha Bar", "4002 W Van Buren St") }), URL_, NOW), null);
  assert.equal(pop.parseEventPage(page({ startDate: "2026-12-30T09:00:00-06:00", endDate: "2026-12-30T13:00:00-06:00" }), URL_, NOW), null);
  assert.equal(pop.parseEventPage(page({ location: loc("Somewhere", "") }), URL_, NOW), null);
});

test("popabout: discover reads the sitemap's matcha pages, then each listing once", async () => {
  const site = { "/robots.txt": "User-agent: *\nDisallow: /open/", "/sitemap.xml": "<loc>https://popabout.app/dallas/matcha/</loc><loc>https://popabout.app/dallas/tacos/</loc>", "/dallas/matcha/": `<a href="/e/${ID}">x</a><a href="/e/${ID}">x</a>`, [`/e/${ID}`]: page() };
  const asked = [];
  const fetcher = { get: async (u) => { const p = new URL(u).pathname; asked.push(p); return p in site ? { ok: true, status: 200, text: site[p] } : { ok: false, status: 404, text: "" }; } };
  const r = await pop.discover({ fetcher, now: NOW, sources: [] });
  assert.deepEqual(asked, ["/robots.txt", "/sitemap.xml", "/dallas/matcha/", `/e/${ID}`]);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].source_hint.id, "popabout:drinkity-dinkity");
  assert.ok(NAMES.includes("popabout"));
});

test("popabout: its listing alone is never proof; a hand check against the brand's post is", () => {
  const raw = { ...pop.parseEventPage(page(), URL_, NOW) };
  assert.equal(validationFor(raw, { id: "popabout:drinkity-dinkity" }, { start: raw.hints.start, date_from: "hint" }).hold, HOLD.listing);
  const e = { id: "aaaaaaaaaaaa", brand: "Drinkity Dinkity", title: "Matcha pop-up", kind: "popup", source_id: "sweep:drinkity-dinkity", extracted_by: "sweep", source_url: URL_, start: "2027-01-02T09:00:00-06:00", venue: "Solidcore Addison", validated_by: "manual", validated_from: URL_ };
  assert.equal(validated(e), false);
  assert.equal(legacyValidation(e).hold, HOLD.listing);
  const held = gateEvents([e], { now: NOW }).publish[0];
  assert.equal(held.hold, HOLD.listing);
  assert.equal(held.validated_by, undefined);
  const ok = gateEvents([e], { now: NOW, overrides: { aaaaaaaaaaaa: { validated_by: "caption", validated_from: "https://www.instagram.com/p/DhZwKGGACnv/", why: "the brand's own post" } } }).publish[0];
  assert.equal(validated(ok), true);
  assert.equal(ok.hold, undefined);
});
