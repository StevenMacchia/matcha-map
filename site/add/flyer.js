// The flyer form on /add/ ("Send us a pop-up flyer and it goes on the map"): sends the pictures to /api/flyer as a form, one or many at
// once. The function checks everything again; this only keeps a phone user from sending nothing or a 50 MB album.
(function () {
  "use strict";
  var form = document.getElementById("flyer-form");
  if (!form || !window.FormData || !window.fetch) return; // without them the form still posts the plain way
  var btn = form.querySelector("button[type=submit]"), top = document.getElementById("flyer-error"), done = document.getElementById("flyer-done");
  var MAX = 20, EACH = 8 * 1024 * 1024;
  function err(name, msg) { var o = form.querySelector('[data-ferr="' + name + '"]'); if (o) o.textContent = msg || ""; }
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    err("files", ""); err("handle", ""); err("url", ""); top.textContent = "";
    var files = form.elements.files.files || [];
    if (!files.length) { err("files", "Add a picture of the flyer."); return; }
    if (files.length > MAX) { err("files", "Up to " + MAX + " pictures at once, please."); return; }
    for (var i = 0; i < files.length; i++) if (files[i].size > EACH) { err("files", "Each picture must be under 8 MB."); return; }
    var url = String(form.elements.url.value || "").trim();
    if (url && !/^https?:\/\/\S+\.\S+/i.test(url)) { err("url", "That link needs to start with https://"); return; }
    btn.disabled = true;
    var label = btn.textContent; btn.textContent = "Sending...";
    fetch("/api/flyer", { method: "POST", body: new FormData(form) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        btn.disabled = false; btn.textContent = label;
        if (res.j && res.j.ok) { form.reset(); done.textContent = res.j.message || "Thank you."; done.hidden = false; return; }
        var e = (res.j && res.j.errors) || {};
        Object.keys(e).forEach(function (k) { err(k, e[k]); });
        if (!Object.keys(e).length) top.textContent = (res.j && res.j.error) || (res.status >= 500 ? "Mattie is napping. Try again in a little while." : "Hmm, that did not go through. Try again.");
      })
      .catch(function () { btn.disabled = false; btn.textContent = label; top.textContent = "No connection. Check your signal and try again."; });
  });
})();
