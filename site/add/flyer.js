// The flyer form on /add/ ("Send us a pop-up flyer and it goes on the map"): sends the pictures to /api/flyer as a form, one or many at
// once. The function checks everything again; this only keeps a phone user from sending nothing or a 50 MB album.
(function () {
  "use strict";
  var form = document.getElementById("flyer-form");
  if (!form || !window.FormData || !window.fetch) return; // without them the form still posts the plain way
  var btn = form.querySelector("button[type=submit]"), top = document.getElementById("flyer-error"), done = document.getElementById("flyer-done");
  var MAX = 20, EACH = 8 * 1024 * 1024;
  function err(name, msg) { var o = form.querySelector('[data-ferr="' + name + '"]'); if (o) o.textContent = msg || ""; }
  // the drop zone (design wave 2, finding 35): after a pick it says how many and shows small copies (data: URLs; the page's CSP has no blob:)
  var input = form.elements.files, drop = document.getElementById("files-drop"), say = document.getElementById("files-say"), thumbs = document.getElementById("files-thumbs");
  var SHOW = 8, pick = 0;
  function showPicked() {
    var files = input.files || [], n = files.length, me = ++pick;
    say.textContent = n ? n + (n === 1 ? " picture" : " pictures") + " ready" : "Add pictures";
    thumbs.textContent = ""; thumbs.hidden = !n;
    for (var i = 0; i < Math.min(n, SHOW); i++) (function (f) {
      var li = document.createElement("li"); thumbs.appendChild(li);
      if (!/^image\//.test(f.type) || !window.FileReader || f.size > EACH) return;
      var r = new FileReader();
      r.onload = function () { if (me !== pick) return; var im = new Image(); im.alt = ""; im.decoding = "async"; im.src = String(r.result); li.appendChild(im); };
      r.readAsDataURL(f);
    })(files[i]);
    if (n > SHOW) { var more = document.createElement("li"); more.textContent = "+" + (n - SHOW); thumbs.appendChild(more); }
    if (n) err("files", "");
  }
  if (input && drop && say && thumbs) {
    input.addEventListener("change", showPicked);
    form.addEventListener("reset", function () { setTimeout(showPicked, 0); });
    ["dragenter", "dragover"].forEach(function (t) { input.addEventListener(t, function () { drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (t) { input.addEventListener(t, function () { drop.classList.remove("over"); }); });
  }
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
