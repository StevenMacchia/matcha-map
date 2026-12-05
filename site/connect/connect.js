// /connect/: shows how the connection went. /api/ig/callback sends the brand back with ?done=<username> or ?error=<short code>.
// Text only (textContent), never HTML from the address.
(function () {
  var q = new URLSearchParams(location.search);
  var done = q.get("done"), error = q.get("error");
  var MESSAGES = {
    denied: "Nothing was connected: you pressed Cancel on Instagram. Press the button again whenever you like.",
    setup: "Connecting is not switched on yet. Try again soon, or send us a flyer instead.",
    state: "That link was not ours or was used already. Press the button again.",
    expired: "That took more than ten minutes. Press the button again.",
  };
  var FALLBACK = "Instagram did not let us finish. If your account has not accepted our tester invite yet, accept it first, then press the button again.";
  if (done && /^[A-Za-z0-9._]{1,30}$/.test(done)) {
    document.getElementById("connect-done-msg").textContent = "@" + done + " is connected. We will read your stories once an hour from now on, and dates with a place go on the map with a link back to you.";
    document.getElementById("connect-done").hidden = false;
    document.getElementById("connect-card").hidden = true;
  } else if (error) {
    var el = document.getElementById("connect-error");
    el.textContent = MESSAGES[error] || FALLBACK;
    el.hidden = false;
  }
})();
