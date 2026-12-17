// Background worker: measures Depop listing photos (see photo.js). Runs here
// because the extension may read Depop's image server; page scripts can't.
importScripts("photo.js");

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "photo") {
    photoStats(msg.url).then((data) => reply({ data }), (err) => reply({ error: err.message }));
    return true;
  }
});
