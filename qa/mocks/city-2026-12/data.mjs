// The Raleigh, NC city page as generated on 2026-12-01 (site/city/nc/raleigh/index.html at 608ca9ca7), word for word: the mocks render
// this and nothing else. Only additions, each from data/: shop ids for the "See on the map" links (site/data/shops.json), the Littlefoot
// note (data/shops-south-triangle.json "note"), lat/lng for direction C, and today's hours, read from each shop's opening_hours for
// Tuesday, Dec 1 (the day the mocks were made).
export const CITY = "raleigh-nc";
export const toMap = (q) => `/?${q}&amp;from=city:${CITY}`;
export const shopMap = (id) => toMap("shop=" + encodeURIComponent(id));
export const evMap = (id) => toMap("event=" + id);
export const dirs = (lat, lng) => `https://www.google.com/maps/dir/?api=1&amp;destination=${lat},${lng}`;

export const P = {
  title: "Matcha pop-ups in Raleigh, NC: this weekend and upcoming",
  desc: "6 upcoming matcha pop-ups in Raleigh, NC, 18 matcha shops and 7 brands based here, updated Dec 1, 2026.",
  canonical: "https://matchamap.app/city/nc/raleigh/",
  crumb: [["/", "Matcha Map"], ["/state/nc/", "North Carolina"], [null, "Raleigh, NC"]],
  h1a: "Matcha pop-ups in", h1b: "Raleigh, NC",
  lead: "6 upcoming matcha pop-ups in Raleigh, NC, 18 matcha shops and 7 brands based here, updated Dec 1, 2026.",
  intro: "The next one is amato on Fri Dec 4 at Maynard Crossing.",
  mapLink: [toMap("city=" + CITY), "Open Raleigh on the map"],
  wkH: "This weekend in Raleigh",
  wkP: "6 matcha pop-ups are listed for Dec 4 to Dec 6: amato on Fri Dec 4, Saiko Matcha on Sat Dec 5 and amato on Sat Dec 5 and more.",
  wkLink: ["/weekend/raleigh-nc/", "See this weekend in Raleigh"],
  upH: "Upcoming pop-ups",
  upNote: "Dates come from each brand's own posts, so check the post before you go.",
  unsure: "Date read from a post and not confirmed. Check the post before you go.",
  days: [
    { h: "Friday, Dec 4", wd: "Friday", dshort: "Fri", n: "4", evs: [
      { id: "db2c6235e7fd", brand: "amato", href: "/brand/amatosweetlover/", day: "Fri Dec 4", when: "9 AM–3 PM", venue: "Maynard Crossing", addr: "", post: "https://ma.to/event/amato-pop-up-at-maynard-crossing-04-dec-2026", at: [35.787088, -78.811547] },
    ] },
    { h: "Saturday, Dec 5", wd: "Saturday", dshort: "Sat", n: "5", evs: [
      { id: "a46f46bd3e98", brand: "Saiko Matcha", href: "", day: "Sat Dec 5", when: "All day", venue: "Village District", addr: "2020 Cameron Street", unsure: true, post: "https://www.shopvillagedistrict.com/events/", at: [35.790999, -78.659756] },
      { id: "0266997cf033", brand: "amato", href: "/brand/amatosweetlover/", day: "Sat Dec 5", when: "10:30 AM–3 PM", venue: "Maynard Crossing", addr: "", post: "https://ma.to/event/amato-pop-up-at-maynard-crossing-05-dec-2026", at: [35.787088, -78.811547] },
      { id: "da37c3a1afb7", brand: "amato", href: "/brand/amatosweetlover/", day: "Sat Dec 5", when: "11 AM–5 PM", venue: "The Exchange Raleigh", addr: "1000 Social St", menu: "Menu: matcha, japanese pastries", post: "https://shoplocalraleigh.org/jolly-raleigh-holiday-market-2", at: [35.830353, -78.624094] },
    ] },
    { h: "Sunday, Dec 6", wd: "Sunday", dshort: "Sun", n: "6", evs: [
      { id: "274b779630eb", brand: "Saiko Matcha", href: "", day: "Sun Dec 6", when: "All day", venue: "Village District", addr: "2020 Cameron Street", unsure: true, post: "https://www.shopvillagedistrict.com/events/", at: [35.790999, -78.659756] },
      { id: "9fd5e7a10b36", brand: "amato", href: "/brand/amatosweetlover/", day: "Sun Dec 6", when: "10:30 AM–3 PM", venue: "Maynard Crossing", addr: "", post: "https://ma.to/event/amato-pop-up-at-maynard-crossing-06-dec-2026", at: [35.787088, -78.811547] },
    ] },
  ],
  shopsH: "Matcha cafes and shops in Raleigh",
  more: "The nearest 12 of 18.",
  // tier "shop": the dedicated matcha places (only one in the nearest 12 for Raleigh)
  core: [
    { id: "brand:web-littlefoot-matcha-nc-raleigh-234-fayetteville-808d26", name: "Littlefoot Matcha", web: "https://littlefootmatcha.com", mi: "4 mi", addr: "234 Fayetteville Street", hours: "Mon-Fri 10 AM-4 PM", today: "10 AM-4 PM", pour: [], at: [35.777134, -78.639574], ig: "littlefootmatcha", note: "Pop-up window at Maison Neue" },
  ],
  // tier "serves", in the page's order (nearest first)
  serves: [
    { id: "brand:web-deja-brew-coffee-house-nc-raleigh-5001-falls-o-65ae8f", name: "Deja Brew Coffee House", web: "http://Dejabrewnc.com/", mi: "2 mi", addr: "5001 Falls of Neuse Road", hours: "Tue-Sat 7 AM-5 PM; Sun 7:30 AM-5 PM", today: "7 AM-5 PM", pour: ["Matcha Tea Latte", "Iced Matcha Tea Latte"], draw: "matcha-tea-latte", at: [35.849318, -78.615208] },
    { id: "brand:web-songbird-nc-raleigh-1020-e-whitaker-mill-rd-e190b0", name: "Songbird", web: "https://songbird.bar", mi: "2 mi", addr: "1020 E Whitaker Mill Rd", hours: "Mon, Sun 8 AM-2 PM; Tue-Thu 8 AM-2 PM, 4 PM-10 PM; Fri, Sat 8 AM-2 PM, 4 PM-11 PM", today: "8 AM-2 PM, 4 PM-10 PM", pour: ["Matcha Latte", "Rose Matcha Soda"], draw: "rose-matcha-soda", at: [35.807504, -78.623599] },
    { id: "brand:web-momo-house-nc-raleigh-3001-hillsborough-st-108-5e4e1c", name: "MOMO HOUSE", web: "https://www.momohouseusa.com/", mi: "4 mi", addr: "3001 Hillsborough St #108", hours: "Mon, Tue, Wed, Thu, Sun 10 AM-9 PM; Fri, Sat 10 AM-10 PM", today: "10 AM-9 PM", pour: ["Matcha", "Lavender Matcha", "Mango Matcha"], draw: "lavender-matcha", at: [35.789536, -78.676895] },
    { id: "brand:web-purple-spoon-ac-ai-nc-raleigh-3801-hillsboroug-bf5d29", name: "Purple Spoon Açaí", web: "http://Purplespoonacai.com/", mi: "4 mi", addr: "3801 Hillsborough Street", hours: "Mon-Sun 8 AM-10 PM", today: "8 AM-10 PM", pour: ["Strawberry Matcha", "Mango Matcha"], draw: "strawberry-matcha", at: [35.793913, -78.68837] },
    { id: "brand:web-heirloom-brewshop-nc-raleigh-219-s-west-st-d599ca", name: "Heirloom Brewshop", web: "https://heirloom-raleigh.com", mi: "4 mi", addr: "219 S West St", hours: "", today: "", pour: ["Matcha Tonic", "Matcha Lemonade", "Matcha Cloud"], draw: "matcha-tonic", at: [35.777546, -78.645939] },
    { id: "brand:web-bowlba-cafe-nc-raleigh-3607-falls-river-avenue-97ea99", name: "Bowlba Cafe", web: "http://bowlbacafe.com/", mi: "8 mi", addr: "3607 Falls River Avenue", hours: "Tue, Thu, Fri 11:30 AM-9 PM; Sat, Sun 1 PM-9 PM", today: "11:30 AM-9 PM", pour: ["Strawberry Matcha Latte", "Yuzu Matcha", "Matcha Latte"], draw: "yuzu-matcha", at: [35.929663, -78.564758] },
    { id: "brand:web-esteamed-coffee-nc-cary-114-s-academy-st-415c7b", name: "Esteamed Coffee", web: "https://www.esteamedcoffee.com/", mi: "8 mi", addr: "114 S. Academy St.", hours: "Tue-Thu 7:30 AM-4 PM; Fri, Sat 7:30 AM-5 PM; Sun 11 AM-4 PM", today: "7:30 AM-4 PM", pour: ["Iced Matcha", "Matcha Latte"], draw: "iced-matcha", at: [35.786873, -78.78141] },
    { id: "brand:web-sugar-koi-nc-cary-116-kilmayne-drive-f0f94d", name: "Sugar Koi", web: "http://www.sugarkoi.com/", mi: "9 mi", addr: "116 Kilmayne Drive", hours: "Mon-Sat 12 PM-9 PM; Sun 3 PM-9 PM", today: "12 PM-9 PM", pour: ["Matcha Green Tea"], draw: "matcha-green-tea", at: [35.770548, -78.782974] },
    { id: "brand:web-cha-house-cary-nc-cary-1319-kildaire-farm-rd-89a1e7", name: "Cha House Cary", web: "https://www.chahouseusa.com", mi: "9 mi", addr: "1319 Kildaire Farm Rd", hours: "Mon-Thu 11 AM-9 PM; Fri-Sun 11 AM-9:30 PM", today: "11 AM-9 PM", pour: ["Strawberry Matcha Latte", "Mango Matcha Latte", "Vanilla Matcha"], draw: "vanilla-matcha", at: [35.759928, -78.781937] },
    { id: "brand:web-great-harvest-bread-co-nc-cary-1240-nw-maynard-eccb9a", name: "Great Harvest Bread Co", web: "http://greatharvestcary.com/", mi: "10 mi", addr: "1240 NW Maynard Road", hours: "Mon-Sat 7 AM-4 PM", today: "7 AM-4 PM", pour: ["Iced Strawberry Matcha Latte", "Coffee, Espresso, Matcha & Drinks", "Matcha & Tea"], draw: "iced-strawberry-matcha-latte", at: [35.785177, -78.809444] },
    { id: "brand:web-pineapple-sol-nc-cary-302-colonades-way-ste-10-77d683", name: "Pineapple Sol", web: "https://www.pineapplesol.com/menus", mi: "10 mi", addr: "302 Colonades Way, Ste 109", hours: "Mon-Fri 7 AM-4 PM; Sat, Sun 7 AM-5 PM", today: "7 AM-4 PM", pour: ["Ube Matcha Latte", "Matcha", "Organic Matcha"], draw: "ube-matcha-latte", at: [35.738157, -78.777824] },
  ],
  mapCap: { aria: "Map of the matcha near Raleigh: 12 shops and 6 pop-ups", key: "7 farther out", go: "Open Raleigh on the live map" },
  brandsH: "Brands based in Raleigh",
  brands: [
    { name: "amato", href: "/brand/amatosweetlover/", ig: "amatosweetlover", f: "1.6k followers" },
    { name: "BalancedAF Wellness (Matcha MayFest)", href: "/brand/balancedaf-wellness/" },
    { name: "Frame Matcha", href: "/brand/framematcha/", ig: "framematcha", f: "805 followers" },
    { name: "HabibTea", href: "/brand/habibtea-raleigh/" },
    { name: "Iris Coffee Lab", href: "/brand/iriscoffeelab/", ig: "iriscoffeelab", f: "10.7k followers" },
    { name: "Little House Lattes", href: "/brand/little-house-lattes/" },
    { name: "Saikō Matcha House", href: "/brand/saikomatchahouse/", ig: "saikomatchahouse" },
  ],
  nearH: "Pop-ups near Raleigh",
  near: [
    ["Littlefoot Matcha", "Sun Dec 13 · Garner, NC · 10 miles", "/e/f52b413b3c67/"],
    ["amato", "Thu Dec 3 · Cary, NC · 10 miles", "/e/7676a9caec8e/"],
    ["amato", "Fri Dec 4 · Cary, NC · 10 miles", "/e/ef84d3db711f/"],
    ["amato", "Sat Dec 5 · Cary, NC · 10 miles", "/e/5c1f90532058/"],
    ["amato", "Sun Dec 6 · Cary, NC · 10 miles", "/e/6b6c5e8b260f/"],
  ],
  faqH: "Questions",
  faq: [
    ["Is there a matcha pop-up in Raleigh this weekend?", "Yes. 6 matcha pop-ups are listed in Raleigh, NC this weekend (Dec 4 to Dec 6): amato on Fri Dec 4, Saiko Matcha on Sat Dec 5 and amato on Sat Dec 5."],
    ["How many matcha shops are in Raleigh?", "18 verified matcha cafes and shops are listed within 15 miles of Raleigh, NC. The closest is Deja Brew Coffee House."],
    ["How do I get alerts for Raleigh?", "Pick Raleigh, NC on the alerts page and add your email. 6 upcoming pop-ups are on the map for it today."],
    ["How do I list my pop-up in Raleigh?", "Use the Add your pop-up page, choose Raleigh, NC, and give the brand, date and place. It is free. 7 brands based in Raleigh are already on the map."],
    ["Where else can I look near Raleigh?", "The closest listed cities to Raleigh, NC are Knightdale, NC (9 miles), Garner, NC (10 miles) and Cary, NC (11 miles). 5 pop-ups are listed within 40 miles of Raleigh."],
  ],
  cta: [["/alerts/?city=raleigh-nc", "Get alerts for Raleigh"], ["/add/", "Add your pop-up"], ["/add/?city=raleigh-nc", "Report a pop-up we missed"], ["/feeds/raleigh-nc.ics", "Calendar feed"]],
  citiesH: "Nearby cities",
  cities: [["/city/nc/knightdale/", "Knightdale, NC", "9 miles"], ["/city/nc/garner/", "Garner, NC", "10 miles"], ["/city/nc/cary/", "Cary, NC", "11 miles"]],
  stateLink: ["/state/nc/", "All matcha pop-ups in North Carolina"],
  howH: "How this map works",
  how: "Matcha Map collects pop-ups that brands post publicly, on their own sites, in event listings and on Instagram, matches each one to a day and a place, and puts them on one map. Dates come from those posts, so check the post before you go. When a brand has not said where, the page says so instead of guessing.",
  credit: `Every pop-up belongs to its brand: <a href="/brand/amatosweetlover/">amato</a>, Saiko Matcha, <a href="/brand/balancedaf-wellness/">BalancedAF Wellness (Matcha MayFest)</a>, <a href="/brand/framematcha/">Frame Matcha</a>, <a href="/brand/habibtea-raleigh/">HabibTea</a>, <a href="/brand/iriscoffeelab/">Iris Coffee Lab</a>, <a href="/brand/little-house-lattes/">Little House Lattes</a>, <a href="/brand/saikomatchahouse/">Saikō Matcha House</a>.`,
  foot: "Matcha Map is a free map of matcha pop-ups across America. Map data © OpenStreetMap contributors.",
  follow: `Follow <a href="https://www.instagram.com/matcha.map.app/" rel="noopener">@matcha.map.app</a> on Instagram for new pop-ups.`,
};
export const esc = (s) => String(s).replace(/&(?!amp;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// The page's <head> as generated (meta, canonical, Open Graph); the JSON-LD blocks are unchanged and left out of the mocks for size.
export const head = (css, extra = "") => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${P.title}</title>
<meta name="description" content="${P.desc}">
<link rel="canonical" href="${P.canonical}">
<meta name="color-scheme" content="light">
<meta name="robots" content="noindex">${extra}
<link rel="stylesheet" href="${css}">
<!-- Mock. The generated page keeps its full <head>: Open Graph, Twitter, BreadcrumbList, 6 Event, ItemList, 12 CafeOrCoffeeShop and FAQPage JSON-LD, unchanged. -->
</head>`;
