// The one place the public address is set. Every generated page, feed, sitemap, JSON-LD url, share link and outreach link
// is built from it, so a domain change is this default (or the SITE_URL env for a one-off run) and `npm run ingest`.
// Live at https://matchamap.app since 2026-11-23 (matchamap-cu7.pages.dev redirects there).
export const SITE_URL = (process.env.SITE_URL || "https://matchamap.app").replace(/\/+$/, "");
export const SITE_HOST = new URL(SITE_URL).host;
// Matcha Map's own Instagram (renamed from @matchamap.us on 2026-11-23). The page footers and the home JSON-LD link it; site/index.html
// spells the same URL in the About sheet and the empty list.
export const INSTAGRAM_HANDLE = "matcha.map.app";
export const INSTAGRAM_URL = `https://www.instagram.com/${INSTAGRAM_HANDLE}/`;
