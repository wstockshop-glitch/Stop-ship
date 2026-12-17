// Background worker. Two jobs:
// 1. "check": general listing check for the popup's API (goes through api.js).
// 2. "photo": looks at a Depop listing photo and says whether it looks like a
//    supplier stock photo (plain white or studio background) rather than a
//    photo the seller took. Runs here because the extension may read Depop's
//    image server, which a page script can't.
importScripts("api.js", "photo.js");

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "check") {
    checkItem(msg.listing).then((data) => reply({ data }), (err) => reply({ error: err.message }));
    return true;
  }
  if (msg.type === "photo") {
    photoStats(msg.url).then((data) => reply({ data }), (err) => reply({ error: err.message }));
    return true;
  }
});
