// ingest/menus-events.js: link-in-bio menu links, finder pictures, a brand's website, upcoming events.
import test from "node:test";
import assert from "node:assert/strict";
import { bioMenuLink, finderImages, brandSite, upcoming, isFinder, LINK_IN_BIO } from "../ingest/menus-events.js";

test("link-in-bio: the link that says menu, from anchors or Linktree's page data", () => {
  assert.equal(bioMenuLink(`<a href="https://shop.example">Shop</a><a href="https://cafe.example/drinks">Our Menu</a>`, "https://linktr.ee/x"), "https://cafe.example/drinks");
  assert.equal(bioMenuLink(`<script>{"links":[{"title":"Order online","url":"https://order.example"},{"title":"Fall menu","url":"https:\\u002F\\u002Fcafe.example\\u002Fmenu.jpg"}]}</script>`, "https://linktr.ee/x"), "https://cafe.example/menu.jpg");
  assert.equal(bioMenuLink(`<a href="https://cafe.example/menu.pdf">Menu</a>`, "https://linktr.ee/x"), null);
  assert.ok(LINK_IN_BIO.test("linktr.ee") && LINK_IN_BIO.test("beacons.ai") && !LINK_IN_BIO.test("cafe.example"));
});

test("finder pictures: og:image first, then the finder's own image hosts", () => {
  const html = `<meta property="og:image" content="https://img.evbuc.com/a.jpg?x=1&amp;y=2"><img src="https://cdn.evbuc.com/images/1/2/original.jpg"><img src="https://www.example.com/logo.png"><img src="https://mato.s3.us-east-1.amazonaws.com/event/p.webp">`;
  assert.deepEqual(finderImages(html, "https://www.eventbrite.com/e/x"), ["https://img.evbuc.com/a.jpg?x=1&y=2", "https://cdn.evbuc.com/images/1/2/original.jpg", "https://mato.s3.us-east-1.amazonaws.com/event/p.webp"]);
  assert.ok(isFinder("https://ma.to/event/x") && isFinder("https://www.eventbrite.com/e/y") && !isFinder("https://www.instagram.com/p/z/"));
});

test("a brand's website: the source row, then the brand row by handle, then the event's links", () => {
  const ctx = { sourcesById: new Map([["a", { id: "a", website: "https://a.example", instagram: "a_ig" }], ["b", { id: "b", instagram: "b_ig" }]]), brandsByHandle: new Map([["b_ig", { handle: "b_ig", website: "https://b.example" }]]) };
  assert.equal(brandSite({ source_id: "a" }, ctx), "https://a.example");
  assert.equal(brandSite({ source_id: "b" }, ctx), "https://b.example");
  assert.equal(brandSite({ source_id: "c", links: { website: "https://c.example" } }, ctx), "https://c.example");
  assert.equal(brandSite({ source_id: "d" }, ctx), null);
});

test("upcoming: ends today or later and is not marked past", () => {
  assert.ok(upcoming({ start: "2026-12-05T10:00:00-05:00" }, "2026-12-01"));
  assert.ok(upcoming({ start: "2026-11-28", end: "2026-12-02" }, "2026-12-01"));
  assert.ok(!upcoming({ start: "2026-11-30T10:00:00-05:00" }, "2026-12-01"));
  assert.ok(!upcoming({ start: "2026-12-01", status: "past" }, "2026-12-01"));
});
