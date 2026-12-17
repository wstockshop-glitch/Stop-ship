// Background worker: runs the exact-match image check for Depop tiles and the
// toolbar popup, with a cache and a daily limit so scrolling can't run up a bill.
importScripts("matcher.js");

const DEFAULTS = { apiKey: "", dailyLimit: 200, usedDate: "", usedCount: 0, cache: {} };

chrome.runtime.onInstalled.addListener((d) => { if (d.reason === "install") chrome.runtime.openOptionsPage(); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "match") { match(msg.imageUrl).then(reply); return true; }
  if (msg.type === "settings") { chrome.runtime.openOptionsPage(); }
});

// Storage updates run one at a time so parallel checks don't overwrite each other.
let lock = Promise.resolve();
function withLock(fn) {
  const run = lock.then(fn);
  lock = run.catch(() => {});
  return run;
}

async function match(imageUrl) {
  const key = cacheKey(imageUrl);
  const start = await withLock(async () => {
    const s = await chrome.storage.local.get(DEFAULTS);
    if (s.cache[key]) return { cached: s.cache[key] };
    if (!s.apiKey) return { cached: { status: "nokey" } };
    const today = new Date().toISOString().slice(0, 10);
    const used = s.usedDate === today ? s.usedCount : 0;
    if (used >= s.dailyLimit) return { cached: { status: "limit" } };
    await chrome.storage.local.set({ usedDate: today, usedCount: used + 1 });
    return { apiKey: s.apiKey };
  });
  if (start.cached) return start.cached;

  let result;
  try {
    const matches = await findExactMatches(imageUrl, start.apiKey);
    result = matches.length ? { status: "match", matches } : { status: "none" };
  } catch (err) {
    return { status: "error", message: err.message };
  }
  await withLock(async () => {
    const { cache } = await chrome.storage.local.get({ cache: {} });
    const keys = Object.keys(cache);
    if (keys.length > 3000) keys.slice(0, 1000).forEach((k) => delete cache[k]);
    cache[key] = result;
    await chrome.storage.local.set({ cache });
  });
  return result;
}

// Same photo can appear at different sizes; key on the path without size parts.
function cacheKey(url) {
  try { const u = new URL(url); return u.hostname + u.pathname.replace(/\/P\d+\.(jpg|webp)$/i, ""); } catch (e) { return url; }
}
