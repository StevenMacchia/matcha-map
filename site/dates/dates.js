// /dates/: a brand types its handle, sees its own dates list and copies it for its website or bio. Nothing is sent anywhere.
// PLUS is the paid version (docs/REVENUE.md). It stays off the page until both a Stripe Payment Link and a price are filled in here.
(function () {
  "use strict";
  var SITE = "https://matchamap.app";
  var PLUS = { pay: "", price: "" }; // e.g. { pay: "https://buy.stripe.com/...", price: "$9 a month" }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function listUrl(h, dark) { return SITE + "/dates/show/?brand=" + encodeURIComponent(h) + (dark ? "&theme=dark" : ""); }
  function height(rows) { return Math.max(160, Math.min(rows, 6) * 88 + 130); }
  // The HTML a brand pastes. The second line is a plain link and the brand's choice: the list works the same without it.
  function snippet(h, name, o) {
    var s = '<iframe src="' + esc(listUrl(h, o.dark)) + '" title="' + esc(name) + ' upcoming dates" width="100%" height="' + height(o.rows) + '" style="border:0" loading="lazy"></iframe>';
    return o.link ? s + '\n<p><a href="' + SITE + "/brand/" + esc(h) + '/">' + esc(name) + " on Matcha Map</a></p>" : s;
  }
  function plusReady(p) { return /^https:\/\/buy\.stripe\.com\/\S+$/.test(p.pay) && !!p.price; }
  if (typeof window !== "undefined") window.MatchaDatesPage = { snippet: snippet, listUrl: listUrl, height: height, plusReady: plusReady, PLUS: PLUS };
  var form = typeof document !== "undefined" && document.getElementById ? document.getElementById("dt-form") : null;
  if (!form) return;

  var out = document.getElementById("dt-out"), inp = document.getElementById("dt-brand"), err = document.getElementById("dt-err"), D = window.MatchaDates, turn = 0;
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function card(title, sub) { var c = el("section", "fm-card pr-card"); c.appendChild(el("h2", "", title)); if (sub) c.appendChild(el("p", "pr-sub", sub)); out.appendChild(c); return c; }
  function copyBox(parent, label, rows) {
    var ta = el("textarea", "pr-ta"), b = el("button", "fm-btn", "Copy"); ta.rows = rows; ta.readOnly = true; ta.setAttribute("aria-label", label); b.type = "button";
    b.addEventListener("click", function () {
      function done() { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 2000); }
      function hand() { ta.focus(); ta.select(); b.textContent = "Press copy on your keyboard"; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, hand); else hand();
    });
    parent.appendChild(ta); parent.appendChild(b); return ta;
  }
  function check(parent, text, on, change) {
    var l = el("label", "fm-check"), i = el("input"); i.type = "checkbox"; i.checked = on; i.addEventListener("change", change);
    l.appendChild(i); l.appendChild(el("span", "", text)); parent.appendChild(l); return i;
  }
  function show(h, x) {
    var v = D.view(x, Date.now()), name = v.name || "@" + h, n = v.rows.length, c, box, dark, link, code;
    out.textContent = "";
    c = card(name, n ? "This is what people will see." : "No confirmed dates on file right now. The list fills in when your next one reaches the map.");
    var f = el("iframe", "dt-frame"); f.title = "Your dates list"; f.width = "100%"; f.height = String(height(n)); c.appendChild(f);
    if (!n) { var p = el("p", ""), a = el("a", "", "Add a date"); a.href = "/add/"; p.appendChild(a); c.appendChild(p); }

    c = card("For your website", "Paste this into an Embed, Code or Custom HTML block.");
    box = el("div", "pr-cap"); c.appendChild(box);
    dark = check(box, "My website is dark", false, paint);
    link = check(box, "Also link to my page on Matcha Map (optional)", true, paint);
    code = copyBox(box, "Code for your website", 5);
    c = card("For your bio", "No website? Put this link in your bio.");
    copyBox(c, "Link for your bio", 2).value = listUrl(h, false);
    function paint() { code.value = snippet(h, name, { rows: n, dark: dark.checked, link: link.checked }); f.src = "/dates/show/?brand=" + encodeURIComponent(h) + (dark.checked ? "&theme=dark" : ""); }
    paint();
    if (plusReady(PLUS) && v.credit) {
      c = card("Dates Plus, " + PLUS.price, "Every date instead of five, in your own colour, with no Matcha Map line. Cancel any time. Paying never changes where you show up on the map.");
      var b = el("a", "fm-btn", "Get Plus"); b.href = PLUS.pay; b.rel = "noopener"; c.appendChild(b);
    }
  }
  function go() {
    var h = D.handle(inp.value), mine = ++turn;
    err.textContent = ""; inp.removeAttribute("aria-invalid");
    if (!h) { err.textContent = "Type your Instagram handle."; inp.setAttribute("aria-invalid", "true"); out.textContent = ""; return; }
    // the brand page says whether we know the brand; extra.json is only there when it has something to show
    fetch("/brand/" + h + "/extra.json").then(function (r) {
      if (r.ok) return r.json();
      return fetch("/brand/" + h + "/", { method: "HEAD" }).then(function (p) { if (p.ok) return {}; if (p.status === 404) return null; throw new Error("data"); });
    }).then(function (x) {
      if (mine !== turn) return;
      if (x) { show(h, x); return; }
      out.textContent = "";
      var c = card("We do not have you yet", "Add one pop-up and your list starts from there."), a = el("a", "fm-btn", "Add a pop-up"); a.href = "/add/"; c.appendChild(a);
    }).catch(function () { if (mine === turn) { out.textContent = ""; err.textContent = "Your dates did not load. Try again in a moment."; } });
  }
  form.addEventListener("submit", function (e) { e.preventDefault(); go(); });
  var start = new URLSearchParams(location.search).get("brand");
  if (start) { inp.value = start; go(); }
})();
