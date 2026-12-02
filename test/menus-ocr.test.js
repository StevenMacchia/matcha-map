// ingest/menus-ocr.js: finding a site's picture menu, and keeping OCR menus under the ones read as text or by eye.
import test from "node:test";
import assert from "node:assert/strict";
import { menuLink, pageImages, siteList, mergeOcr, storeEntry, readSiteMenu, OCR_NOTE } from "../ingest/menus-ocr.js";

test("the menu link: same site, says menu, not a PDF", () => {
  const base = "https://www.cafe.example/";
  assert.equal(menuLink(`<a href="/about">About</a><a href="/our-menu">Menu</a>`, base), "https://www.cafe.example/our-menu");
  assert.equal(menuLink(`<a href="https://order.toasttab.com/x">Menu</a><a href="/menu-2">Drinks</a>`, base), "https://www.cafe.example/menu-2");
  assert.equal(menuLink(`<a href="/files/menu.pdf">Menu</a>`, base), null);
  assert.equal(menuLink(`<a href="/shop">Shop</a>`, base), null);
});

test("page pictures: the widest copy, menu-named first, no logos or icons", () => {
  const html = `<img src="/logo.png"><img src="/a/photo.jpg" alt="our cafe">
    <img srcset="https://x.example/b/menu-board.jpg 500w, https://x.example/b/menu-board-big.jpg 1500w" src="https://x.example/b/menu-board.jpg">
    <img data-src="https://images.squarespace-cdn.com/content/v1/1/2/drinks.png" src="data:image/gif;base64,AAA">
    <a href="/files/price-list.jpg">prices</a><img src="/i/icon-cart.svg">`;
  const got = pageImages(html, "https://x.example/menu").map((x) => x.url);
  assert.deepEqual(got.slice(0, 3).sort(), ["https://images.squarespace-cdn.com/content/v1/1/2/drinks.png", "https://x.example/b/menu-board-big.jpg", "https://x.example/files/price-list.jpg"].sort());
  assert.ok(got.includes("https://x.example/a/photo.jpg"));
  assert.ok(!got.some((u) => /logo|icon|data:/.test(u)));
});

test("the site list: brand, shop and source websites by host, social and ordering hosts out", () => {
  const list = siteList({ brands: [{ website: "https://www.saiko.example/" }, { website: "https://linktr.ee/x" }], shops: [{ website: "saiko.example/menu" }, { website: "https://instagram.com/y" }], sources: [{ website: "https://cart.example" }] });
  assert.deepEqual(list.map((s) => s.host).sort(), ["cart.example", "saiko.example"]);
  assert.deepEqual([...list.find((s) => s.host === "saiko.example").kinds].sort(), ["brand", "shop"]);
});

test("merge: shown OCR menus only, never over a menu read as text or by eye", () => {
  const menus = { "a.example": { kind: "html", items: [{ name: "Latte" }] }, "b.example": { kind: "image", items: [{ name: "Matcha" }] } };
  const sites = {
    "a.example": { status: "shown", kind: "ocr", source_url: "https://a.example/menu", image_url: "https://a.example/m.png", read: "2026-12-01", items: [{ name: "Matcha Latte", price: "$7" }] },
    "c.example": { status: "shown", kind: "ocr", source_url: "https://c.example/menu", image_url: "https://c.example/m.png", read: "2026-12-01", items: [{ name: "Matcha Latte", price: "$7" }, { name: "Hojicha Latte", price: null }, { name: "Yuzu Tea", price: "$5" }] },
    "d.example": { status: "review", kind: "ocr", items: [{ name: "x" }] },
  };
  const out = mergeOcr(menus, sites);
  assert.equal(out["a.example"].kind, "html");
  assert.equal(out["b.example"].kind, "image");
  assert.equal(out["d.example"], undefined);
  assert.deepEqual(out["c.example"], { kind: "ocr", source_url: "https://c.example/menu", image_url: "https://c.example/m.png", read: "2026-12-01", note: OCR_NOTE, items: [{ name: "Matcha Latte", price: "$7", note: null }, { name: "Hojicha Latte", price: null, note: null }, { name: "Yuzu Tea", price: "$5", note: null }] });
  assert.equal(storeEntry(sites["c.example"]).items.length, 3);
  // a stored "shown" that does not meet the bar any more is not merged
  assert.equal(mergeOcr({}, { "e.example": { status: "shown", items: [{ name: "Tea Lounge" }, { name: "Isla Tea Lounge" }, { name: "Tea on Romance" }] } })["e.example"], undefined);
});

test("a menu written as text is left to the text readers; a site with no menu page is skipped", async () => {
  const pages = {
    "https://text.example": `<a href="/menu">Menu</a>`, "https://text.example/menu": `<p>Matcha Latte $7</p><p>Hojicha Latte $7</p><p>Yuzu Tea $5</p>`,
    "https://none.example": `<a href="/about">About</a>`,
  };
  const fetcher = { get: async (u) => (pages[u.replace(/\/$/, "")] != null ? { ok: true, status: 200, text: pages[u.replace(/\/$/, "")] } : { ok: false, status: 404, text: "" }), allowed: async () => true, throttle: async () => {} };
  const ocr = { read: async () => { throw new Error("no picture should be read"); } };
  assert.deepEqual(await readSiteMenu("https://text.example", { fetcher, ocr }), { status: "none", why: "menu is text" });
  assert.deepEqual(await readSiteMenu("https://none.example", { fetcher, ocr }), { status: "none", why: "no menu page" });
});
