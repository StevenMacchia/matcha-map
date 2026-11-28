// The markets of the international expansion (lane-international, docs/INTERNATIONAL.md): ISO country, scope (1 = where the traffic already is,
// 2 = Dubai, Canada and the big European capitals, 3 = the rest) and a bounding box [west, south, east, north] used only to keep the Overture
// pull small (the Parquet is read by bounding box). The country of a place is Overture's own addresses[1].country, never the box.
export const MARKETS = [
  // scope 1: UK, Netherlands, France, Poland, Singapore
  { cc: "GB", name: "United Kingdom", scope: 1, bbox: [-8.7, 49.8, 1.9, 60.9] },
  { cc: "NL", name: "Netherlands", scope: 1, bbox: [3.2, 50.7, 7.3, 53.7] },
  { cc: "FR", name: "France", scope: 1, bbox: [-5.3, 41.3, 9.7, 51.2] },
  { cc: "PL", name: "Poland", scope: 1, bbox: [14.0, 48.9, 24.3, 55.0] },
  { cc: "SG", name: "Singapore", scope: 1, bbox: [103.55, 1.15, 104.1, 1.5] },
  // scope 2: Dubai and the UAE, Canada, the big European capitals
  { cc: "AE", name: "United Arab Emirates", scope: 2, bbox: [51.5, 22.6, 56.5, 26.2] },
  { cc: "CA", name: "Canada", scope: 2, bbox: [-141, 41.6, -52, 60] },
  { cc: "DE", name: "Germany", scope: 2, bbox: [5.8, 47.2, 15.1, 55.1] },
  { cc: "ES", name: "Spain", scope: 2, bbox: [-9.5, 35.9, 4.4, 43.9] },
  { cc: "IT", name: "Italy", scope: 2, bbox: [6.6, 36.5, 18.6, 47.1] },
  { cc: "PT", name: "Portugal", scope: 2, bbox: [-9.6, 36.9, -6.1, 42.2] },
  { cc: "AT", name: "Austria", scope: 2, bbox: [9.5, 46.3, 17.2, 49.1] },
  { cc: "BE", name: "Belgium", scope: 2, bbox: [2.5, 49.4, 6.5, 51.6] },
  { cc: "IE", name: "Ireland", scope: 2, bbox: [-10.7, 51.3, -5.9, 55.5] },
  { cc: "DK", name: "Denmark", scope: 2, bbox: [8.0, 54.5, 12.8, 57.8] },
  { cc: "SE", name: "Sweden", scope: 2, bbox: [10.9, 55.2, 24.2, 69.1] },
  { cc: "CZ", name: "Czechia", scope: 2, bbox: [12.0, 48.5, 18.9, 51.1] },
  { cc: "CH", name: "Switzerland", scope: 2, bbox: [5.9, 45.8, 10.6, 47.9] },
  // scope 3: the rest
  { cc: "MX", name: "Mexico", scope: 3, bbox: [-118.5, 14.5, -86.7, 32.8] },
  { cc: "JP", name: "Japan", scope: 3, bbox: [129.3, 31.0, 142.0, 41.7] },
  { cc: "KR", name: "South Korea", scope: 3, bbox: [124.5, 33.0, 129.6, 38.7] },
  { cc: "AU", name: "Australia", scope: 3, bbox: [112.9, -39.2, 153.7, -10.5] },
];
export const marketCodes = (scope) => MARKETS.filter((m) => !scope || m.scope <= scope).map((m) => m.cc);
