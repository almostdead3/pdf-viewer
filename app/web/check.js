// Plain old JavaScript on purpose: it must run on a WebView too old for viewer.js.
window.addEventListener("error", function () {
  var m = document.getElementById("message");
  if (m && m.textContent === "Loading…") {
    m.textContent = "Could not start. Please update Android System WebView.";
  }
}, true);
