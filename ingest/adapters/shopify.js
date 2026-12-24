// A brand whose Shopify store sells dated tickets: the store's own /products.json, read by lib/sites/shop-events.js (a dated product, or a
// product whose variants are the days). Used by a source row with adapter "shopify" and that address as schedule_url. One fetch a run.
import { shopifyItems } from "../lib/sites/shop-events.js";

export default {
  name: "shopify",
  matches: (source) => source.adapter === "shopify" && !!source.schedule_url,
  async fetch(source, ctx) {
    const r = await ctx.fetcher.get(source.schedule_url);
    if (!r.ok) throw new Error(r.blocked ? "blocked by robots.txt" : `HTTP ${r.status || "error"}`);
    // An event's id is its source, day and place, so a room that runs two classes in one day gives one row: the first of the day.
    const seen = new Set();
    return shopifyItems(r.text, source, source.schedule_url, new Date(ctx.now || Date.now()))
      .sort((a, b) => String(a.hints?.start || "").localeCompare(String(b.hints?.start || "")))
      .filter((x) => { if (!x.hints) return true; const k = `${x.hints.start.slice(0, 10)}|${x.hints.address}`; return seen.has(k) ? false : seen.add(k); });
  },
};
