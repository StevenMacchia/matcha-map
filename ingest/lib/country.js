// Country in the data model (international lane, rung 1). Every shop and event row carries `country`, an ISO 3166-1 alpha-2 code,
// upper case. A row written before the field existed is a US row. `state` stays the two-letter US state (or DC) for US rows and
// is optional elsewhere; `region` carries the admin-1 name (Overture's addresses[].region, "ENG", "Île-de-France", "Ontario") for
// non-US rows. See docs/INTERNATIONAL.md.

// All ISO 3166-1 alpha-2 codes that are assigned (officially, plus XK for Kosovo, which Overture and most map data use).
export const COUNTRY_CODES = new Set(`AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW`.split(/\s+/));

export const DEFAULT_COUNTRY = "US";

// "us" / " GB " / "United Kingdom" is not accepted on purpose: only a two-letter code is a country. null when it is not one.
export const normCountry = (v) => {
  const t = String(v ?? "").trim().toUpperCase();
  return COUNTRY_CODES.has(t) ? t : null;
};

// The country of a row: its own field, else US (rows written before the field existed).
export const countryOf = (row) => normCountry(row && row.country) || DEFAULT_COUNTRY;
export const isUS = (row) => countryOf(row) === "US";

// The file a shop's card details live in, under site/data/shops/. US rows keep one file per state ("NC" -> NC.json, "_" for a row
// with no usable state); every other country gets one file named for the country under intl/ ("GB" -> intl/GB.json), so the code
// "CA" (Canada) can never collide with the state file CA.json (California), also on a case-insensitive disk.
export function shardKey(row) {
  const c = countryOf(row);
  if (c !== "US") return "intl/" + c;
  return /^[A-Z]{2}$/.test(String((row && row.state) || "")) ? row.state : "_";
}

// The row with `country` set (default US), placed right after `state` so the written files read the same everywhere.
export function withCountry(row) {
  const c = countryOf(row);
  if (row.country === c) return row;
  const o = {};
  let put = false;
  for (const [k, v] of Object.entries(row)) {
    if (k === "country") continue;
    o[k] = v;
    if (k === "state") { o.country = c; put = true; }
  }
  if (!put) o.country = c;
  return o;
}

// The shop's own clock outside the US (US rows keep reading their state's zone in site/shopcard.js). Countries with one zone map straight;
// Canada, Australia and Mexico are cut into bands by longitude (and latitude for Queensland), which is right for the cities that matter
// and is the honest limit of a table with no zone database. null for a country not listed: the card then shows the hours as printed
// and never claims open or closed.
const ONE_ZONE = {
  GB: "Europe/London", IE: "Europe/Dublin", NL: "Europe/Amsterdam", FR: "Europe/Paris", PL: "Europe/Warsaw", DE: "Europe/Berlin", ES: "Europe/Madrid",
  IT: "Europe/Rome", PT: "Europe/Lisbon", AT: "Europe/Vienna", BE: "Europe/Brussels", DK: "Europe/Copenhagen", SE: "Europe/Stockholm", CZ: "Europe/Prague",
  CH: "Europe/Zurich", NO: "Europe/Oslo", FI: "Europe/Helsinki", SG: "Asia/Singapore", AE: "Asia/Dubai", JP: "Asia/Tokyo", KR: "Asia/Seoul",
  HK: "Asia/Hong_Kong", TW: "Asia/Taipei", NZ: "Pacific/Auckland",
};
export function tzOf(row) {
  const c = countryOf(row), lat = +row.lat, lng = +row.lng;
  if (c === "US") return null;
  if (ONE_ZONE[c]) return ONE_ZONE[c];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (c === "CA") return lng < -120 ? "America/Vancouver" : lng < -102 ? "America/Edmonton" : lng < -90 ? "America/Winnipeg" : lng < -67 ? "America/Toronto" : "America/Halifax";
  if (c === "AU") return lng < 129 ? "Australia/Perth" : lat > -26 && lng < 138 ? "Australia/Darwin" : lat > -29 && lng >= 138 ? "Australia/Brisbane" : lng < 141 ? "Australia/Adelaide" : "Australia/Sydney";
  if (c === "MX") return lng < -114.5 ? "America/Tijuana" : lng > -88.5 ? "America/Cancun" : "America/Mexico_City";
  return null;
}

// Countries whose addresses have no street numbers (a building or area name is the address): a place there needs a street line, not a digit.
export const ADDRESS_NUMBER_OPTIONAL = new Set(["AE", "SA", "QA", "KW", "BH", "OM"]);
export const hasStreetLine = (country, street) => {
  const s = String(street || "").trim();
  return !!s && (ADDRESS_NUMBER_OPTIONAL.has(country) || /[0-9]/.test(s));
};

// Overture prints a locality in the local script. A city page and a card need the Latin name; these are the ones seen in the markets so far.
const CITY_LATIN = { "دبي": "Dubai", "أبوظبي": "Abu Dhabi", "ابوظبي": "Abu Dhabi", "الشارقة": "Sharjah", "عجمان": "Ajman" };
export const cityLatin = (c) => CITY_LATIN[String(c || "").trim()] || c;

// An address Overture prints in capitals ("436 ECCLESALL ROAD") is title-cased; mixed case is left alone. A short token with a digit ("1C", "W1D") stays upper case.
export const tidyAddress = (a) => {
  const s = String(a || "").trim();
  if (!s || /[a-z]/.test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s\-'’.(])([a-zà-ÿ])/g, (m, pre, ch) => pre + ch.toUpperCase()).replace(/\b(\d+[a-z]{1,2})\b/g, (m) => m.toUpperCase());
};
