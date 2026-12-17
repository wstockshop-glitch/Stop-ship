const $ = (id) => document.getElementById(id);

chrome.storage.local.get({ apiKey: "", dailyLimit: 200, usedDate: "", usedCount: 0 }, (s) => {
  $("key").value = s.apiKey;
  $("limit").value = s.dailyLimit;
  const today = new Date().toISOString().slice(0, 10);
  $("used").textContent = "Checks used today: " + (s.usedDate === today ? s.usedCount : 0) + ". Listings you've already seen are remembered and don't count again.";
});

$("save").addEventListener("click", () => {
  const limit = Math.max(1, parseInt($("limit").value, 10) || 200);
  chrome.storage.local.set({ apiKey: $("key").value.trim(), dailyLimit: limit }, () => {
    $("saved").hidden = false;
    setTimeout(() => ($("saved").hidden = true), 2000);
  });
});
