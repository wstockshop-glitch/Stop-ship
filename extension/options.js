const $ = (id) => document.getElementById(id);
const FIELDS = { visionKey: "", seUser: "", seSecret: "", aiCheck: true, photosPerListing: 2, dailyLimit: 100, checkWhileScrolling: false, checkOtherSites: true };

chrome.storage.local.get({ ...FIELDS, usedDate: "", usedCount: 0 }, (s) => {
  for (const k of Object.keys(FIELDS)) {
    if (typeof FIELDS[k] === "boolean") $(k).checked = s[k];
    else $(k).value = s[k];
  }
  const today = new Date().toISOString().slice(0, 10);
  $("used").textContent = "Checks used today: " + (s.usedDate === today ? s.usedCount : 0) + ". Listings already checked are remembered and never cost a second check.";
});

$("save").addEventListener("click", () => {
  chrome.storage.local.set({
    visionKey: $("visionKey").value.trim(),
    seUser: $("seUser").value.trim(),
    seSecret: $("seSecret").value.trim(),
    aiCheck: $("aiCheck").checked,
    photosPerListing: Math.max(1, Math.min(3, parseInt($("photosPerListing").value, 10) || 2)),
    dailyLimit: Math.max(1, parseInt($("dailyLimit").value, 10) || 100),
    checkWhileScrolling: $("checkWhileScrolling").checked,
    checkOtherSites: $("checkOtherSites").checked,
  }, () => { $("saved").hidden = false; setTimeout(() => ($("saved").hidden = true), 2500); });
});
