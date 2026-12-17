// Stop-ship background worker.
// Runs the checks for a Depop listing photo, remembers results per listing so
// nothing is paid for twice, and enforces a daily limit.
importScripts("matcher.js", "aicheck.js");

const AI_THRESHOLD = 0.9; // only flag when Sightengine is at least 90% sure

const SETTINGS = { visionKey: "", seUser: "", seSecret: "", dailyLimit: 100, checkWhileScrolling: false, usedDate: "", usedCount: 0 };

chrome.runtime.onInstalled.addListener((d) => { if (d.reason === "install") chrome.runtime.openOptionsPage(); });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "check") { check(msg.listing, msg.imageUrl, msg.force).then(reply); return true; }
  if (msg.type === "cached") { cachedFor(msg.listings).then(reply); return true; }
  if (msg.type === "settings") chrome.runtime.openOptionsPage();
});

// Storage updates run one at a time so parallel checks don't overwrite each other.
let lock = Promise.resolve();
function withLock(fn) { const run = lock.then(fn); lock = run.catch(() => {}); return run; }

async function cachedFor(listings) {
  const { results = {}, checkWhileScrolling = false } = await chrome.storage.local.get(["results", "checkWhileScrolling"]);
  const out = {};
  for (const l of listings) if (results[l]) out[l] = results[l];
  return { results: out, checkWhileScrolling };
}

// listing: the Depop listing path, e.g. /products/name-item-1234/
async function check(listing, imageUrl, force) {
  const start = await withLock(async () => {
    const s = await chrome.storage.local.get({ ...SETTINGS, results: {} });
    const prev = s.results[listing];
    // Already checked: free. If only the AI check failed last time, retry just that.
    if (!force && prev && !(prev.aiError && s.seUser && s.seSecret)) return { done: prev };
    if (!force && prev) return { retryAi: prev, s };
    if (!s.visionKey) return { done: { status: "nokey" } };
    const today = new Date().toISOString().slice(0, 10);
    const used = s.usedDate === today ? s.usedCount : 0;
    if (used >= s.dailyLimit) return { done: { status: "limit" } };
    await chrome.storage.local.set({ usedDate: today, usedCount: used + 1 });
    return { s };
  });
  if (start.done) return start.done;
  const s = start.s;
  if (start.retryAi) {
    const result = { ...start.retryAi };
    try {
      result.ai = await aiScore(result.imageUrl, s.seUser, s.seSecret);
      result.aiFlag = result.ai != null && result.ai >= AI_THRESHOLD;
      result.aiError = null;
    } catch (e) {
      result.aiError = e.message;
    }
    await save(listing, result);
    return result;
  }

  const [vision, ai] = await Promise.allSettled([
    findExactMatches(imageUrl, s.visionKey),
    s.seUser && s.seSecret ? aiScore(imageUrl, s.seUser, s.seSecret) : Promise.resolve(null),
  ]);
  if (vision.status === "rejected") return { status: "error", message: vision.reason.message };

  const result = {
    status: "checked",
    imageUrl,
    matches: vision.value,                                   // exact supplier listings
    ai: ai.status === "fulfilled" ? ai.value : null,         // 0..1 or null if not checked
    aiFlag: ai.status === "fulfilled" && ai.value != null && ai.value >= AI_THRESHOLD,
    aiError: ai.status === "rejected" ? ai.reason.message : null,
    checkedAt: Date.now(),
  };
  await save(listing, result);
  return result;
}

function save(listing, result) {
  return withLock(async () => {
    const { results = {} } = await chrome.storage.local.get("results");
    const keys = Object.keys(results);
    if (keys.length > 5000) keys.slice(0, 1000).forEach((k) => delete results[k]);
    results[listing] = result;
    await chrome.storage.local.set({ results });
  });
}
