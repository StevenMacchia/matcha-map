// node qa/mocks/city-2026-12/gen-assets.mjs <dir-with-map-pngs>
// Builds the mocks' assets: the live-map crops as WebP, the drink engine's drawings for the drinks named on the Raleigh page, and
// (for direction C) where each listed place falls on its crop.
//
// The map crops are real screenshots of https://matchamap.app taken on 2026-12-01 with tools/view-shot.js and the hero posts' MAP_ONLY
// expression (tools/social/hero/build.mjs on social/posting-kit), nothing redrawn or recoloured:
//   node tools/view-shot.js --at <lat,lng,zoom> --size <WxH> --url https://matchamap.app --wait 20000 --eval "$MAP_ONLY" --out <name>.png
// with the views in CROPS below. Basemap: OpenFreeMap tiles, map data (c) OpenStreetMap contributors.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { drinkSvg } from "../../../tools/social/drinks.js";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.argv[2];
export const CROPS = {
  "a-1440": [35.779, -78.655, 12.1, 1440, 600], "a-390": [35.774, -78.655, 11.7, 390, 480],
  "b-720": [35.795, -78.70, 11.0, 880, 880], "b-390": [35.805, -78.70, 10.1, 358, 240],
  "c0-640": [35.7985, -78.718, 11.0, 640, 420], "c0-390": [35.792, -78.718, 10.25, 390, 260],
  "c1-760": [35.7775, -78.6425, 15.3, 760, 520], "c1-390": [35.7775, -78.6425, 14.6, 390, 300],
  "c2-760": [35.7915, -78.674, 13.8, 760, 520], "c2-390": [35.7886, -78.6745, 12.6, 390, 300],
  "c3-760": [35.859, -78.592, 11.0, 760, 520], "c3-390": [35.852, -78.592, 10.2, 390, 300],
  "c4-760": [35.758, -78.7945, 12.1, 760, 520], "c4-390": [35.755, -78.7945, 11.3, 390, 300],
};
fs.mkdirSync(path.join(HERE, "assets", "map"), { recursive: true });
if (SRC) for (const k of Object.keys(CROPS)) {
  const f = path.join(SRC, k + ".png"); if (!fs.existsSync(f)) continue;
  const o = path.join(HERE, "assets", "map", k + ".webp");
  await sharp(f).webp({ quality: 74 }).toFile(o);
  console.log(o, fs.statSync(o).size);
}

// the drinks as the Raleigh page names them (menu_matcha), drawn by the engine with no Mattie and no label
const DRINKS = ["Matcha Tea Latte", "Rose Matcha Soda", "Lavender Matcha", "Strawberry Matcha", "Matcha Tonic", "Yuzu Matcha", "Iced Matcha",
  "Matcha Green Tea", "Vanilla Matcha", "Iced Strawberry Matcha Latte", "Ube Matcha Latte", "Matcha"];
fs.mkdirSync(path.join(HERE, "assets", "drinks"), { recursive: true });
DRINKS.forEach((d, i) => {
  const slug = d.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  fs.writeFileSync(path.join(HERE, "assets", "drinks", slug + ".svg"), drinkSvg(d, "d" + i).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/xmlns="http:\/\/www.w3.org\/2000\/svg" xmlns="http:\/\/www.w3.org\/2000\/svg"/, 'xmlns="http://www.w3.org/2000/svg"'));
});
console.log("drinks:", DRINKS.length);

// Where a lat/lng falls on a crop: Web Mercator, 512 px tiles, the view centred on the crop's point. The app pads the map's top for
// its own header, which moves the drawn centre 34 px down and 5 px right (measured on the downtown crop against Littlefoot's pin).
const OFF = [5, 34];
export function place(crop, lat, lng) {
  const [clat, clng, z, W, H] = CROPS[crop], ws = 512 * 2 ** z;
  const X = (g) => ((g + 180) / 360) * ws, Y = (a) => { const s = Math.sin((a * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * ws; };
  return [Math.round(W / 2 + X(lng) - X(clng) + OFF[0]), Math.round(H / 2 + Y(lat) - Y(clat) + OFF[1])];
}
const PLACES = {
  c0: { "Village District": [35.790999, -78.659756], "The Exchange Raleigh": [35.830353, -78.624094], "Maynard Crossing": [35.787088, -78.811547] },
  c1: { "Littlefoot Matcha": [35.777134, -78.639574], "Heirloom Brewshop": [35.777546, -78.645939] },
  c2: { "Village District": [35.790999, -78.659756], "MOMO HOUSE": [35.789536, -78.676895], "Purple Spoon": [35.793913, -78.68837] },
  c3: { "The Exchange Raleigh": [35.830353, -78.624094], "Songbird": [35.807504, -78.623599], "Deja Brew": [35.849318, -78.615208], "Bowlba Cafe": [35.929663, -78.564758] },
  c4: { "Maynard Crossing": [35.787088, -78.811547], "Esteamed Coffee": [35.786873, -78.78141], "Sugar Koi": [35.770548, -78.782974], "Cha House Cary": [35.759928, -78.781937], "Great Harvest": [35.785177, -78.809444], "Pineapple Sol": [35.738157, -78.777824] },
};
const out = {};
for (const [b, ps] of Object.entries(PLACES)) for (const w of b === "c0" ? ["640", "390"] : ["760", "390"]) for (const [n, [la, lo]] of Object.entries(ps)) {
  const [x, y] = place(`${b}-${w}`, la, lo); const [, , , W, H] = CROPS[`${b}-${w}`];
  (out[`${b}-${w}`] ||= {})[n] = [x, y, +(100 * x / W).toFixed(2), +(100 * y / H).toFixed(2)];
}
fs.writeFileSync(path.join(HERE, "assets", "map", "places.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
