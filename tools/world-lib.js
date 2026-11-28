// Shared by the world pages (tools/gen-world-pages.js) and the SEO gate (tools/seo-gate.js, docs/SEO-RULES.md, "World pages").
// A world page is /world/<cc>/<slug>/ (a city outside the US), /world/<cc>/ (a country hub) or /world/ (the index).

export const COUNTRY_NAMES = {
  GB: "United Kingdom", FR: "France", NL: "Netherlands", PL: "Poland", SG: "Singapore", AE: "United Arab Emirates", CA: "Canada", DE: "Germany", ES: "Spain",
  IT: "Italy", PT: "Portugal", AT: "Austria", BE: "Belgium", IE: "Ireland", DK: "Denmark", SE: "Sweden", CZ: "Czechia", CH: "Switzerland", NO: "Norway",
  FI: "Finland", MX: "Mexico", JP: "Japan", KR: "South Korea", AU: "Australia", NZ: "New Zealand", HK: "Hong Kong", TW: "Taiwan", BR: "Brazil", AR: "Argentina",
  CL: "Chile", CO: "Colombia", PE: "Peru", GR: "Greece", HU: "Hungary", RO: "Romania", HR: "Croatia", SK: "Slovakia", SI: "Slovenia", LT: "Lithuania",
  LV: "Latvia", EE: "Estonia", LU: "Luxembourg", IS: "Iceland", TH: "Thailand", MY: "Malaysia", ID: "Indonesia", PH: "Philippines", VN: "Vietnam", IN: "India",
  SA: "Saudi Arabia", QA: "Qatar", IL: "Israel", TR: "Turkey", ZA: "South Africa",
};
export const countryName = (cc) => COUNTRY_NAMES[cc] || cc;

export const slugOfCity = (name) => String(name).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/\./g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const worldPath = (cc, slug) => `world/${String(cc).toLowerCase()}/${slug ? slug + "/" : ""}`;

// A world city page earns an index like a US one, a little stricter because the shops here come mostly from Overture and not from the shop's own
// page: at least one upcoming pop-up, OR at least two shops, OR one shop whose own site confirmed it (verified). One unconfirmed Overture shop
// alone is a noindex page: it exists and links, it is not offered to search engines (docs/SEO-RULES.md, rule 1).
export const WORLD_RULE = { ups: 1, shops: 2, verified: 1 };
export function worldIndexable({ ups = 0, shops = 0, verified = 0 } = {}) {
  const reasons = [];
  if (ups >= WORLD_RULE.ups) reasons.push("popup");
  if (shops >= WORLD_RULE.shops) reasons.push("shops");
  if (verified >= WORLD_RULE.verified) reasons.push("verified");
  return { indexable: reasons.length > 0, reasons };
}
// A country hub or the index is indexable when it lists at least this many indexable city pages: a hub of one or two cities only repeats them.
export const WORLD_HUB_MIN_CITIES = 3;
export const worldSeoAttr = (c) => `u${c.ups} s${c.shops} v${c.verified}`;
export const parseWorldSeo = (s) => {
  const m = /^u(\d+) s(\d+) v(\d+)$/.exec(s || ""), h = /^h(\d+)$/.exec(s || "");
  return m ? { ups: +m[1], shops: +m[2], verified: +m[3] } : h ? { hub: true, cities: +h[1] } : null; // a city page, or a hub (country or index) with its count of indexable city pages
};
