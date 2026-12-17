// Stop-ship background worker.
// Checks a listing's photos for exact copies on supplier sites, confirms each
// copy pixel by pixel, remembers results per listing (nothing is paid for
// twice) and enforces a daily limit.
importScripts("matcher.js", "verify.js", "aicheck.js");

const RESULT_VERSION = 2;
const AI_THRESHOLD = 0.9; // only flag AI when the detector is at least 90% sure
const SETTINGS = { visionKey: "", seUser: "", seSecret: "", aiCheck: true, photosPerListing: 2, dailyLimit: 100, usedDate: "", usedCount: 0 };

chrome.runtime.onInstalled.addListener((d) => { if (d.reason === "install") chrome.runtime.openOptionsPage(); });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "check") { check(msg.listing, [].concat(msg.imageUrls || msg.imageUrl), msg.force).then(reply); return true; }
  if (msg.type === "cached") { cachedFor(msg.listings).then(reply); return true; }
  if (msg.type === "settings") chrome.runtime.openOptionsPage();
});

let lock = Promise.resolve();
function withLock(fn) { const run = lock.then(fn); lock = run.catch(() => {}); return run; }

const current = (r) => r && r.v === RESULT_VERSION;

async function cachedFor(listings) {
  const { results = {}, checkWhileScrolling = false } = await chrome.storage.local.get(["results", "checkWhileScrolling"]);
  const out = {};
  for (const l of listings) if (current(results[l])) out[l] = results[l];
  return { results: out, checkWhileScrolling };
}

// Takes one paid Vision check from today's allowance. false if none left.
function takeCheck() {
  return withLock(async () => {
    const s = await chrome.storage.local.get({ dailyLimit: 100, usedDate: "", usedCount: 0 });
    const today = new Date().toISOString().slice(0, 10);
    const used = s.usedDate === today ? s.usedCount : 0;
    if (used >= s.dailyLimit) return false;
    await chrome.storage.local.set({ usedDate: today, usedCount: used + 1 });
    return true;
  });
}

async function check(listing, imageUrls, force) {
  imageUrls = [...new Set(imageUrls.filter(Boolean))];
  const s = await chrome.storage.local.get({ ...SETTINGS, results: {} });
  const prev = s.results[listing];
  const wantAi = s.aiCheck && s.seUser && s.seSecret;
  if (!force && current(prev)) {
    if (!(prev.aiError && wantAi)) return prev;
    return save(listing, await withAi(prev, wantAi, s)); // only the AI check failed last time: retry just that
  }
  if (!s.visionKey) return { status: "nokey" };
  if (!imageUrls.length) return { status: "error", message: "No listing photo found" };

  const result = { v: RESULT_VERSION, status: "checked", imageUrl: imageUrls[0], matches: [], possible: [], retail: [], brandSites: [], photosChecked: 0, checkedAt: Date.now() };
  const limit = Math.max(1, Math.min(3, s.photosPerListing || 2));
  for (const url of imageUrls.slice(0, limit)) {
    if (!(await takeCheck())) {
      if (!result.photosChecked) return { status: "limit" };
      break;
    }
    let found;
    try {
      found = await webDetect(url, s.visionKey);
    } catch (err) {
      if (!result.photosChecked) return { status: "error", message: err.message };
      break;
    }
    result.photosChecked++;
    await verifyAll(url, found, result);
    if (result.matches.some((m) => m.kind === "wholesale")) { result.imageUrl = url; break; } // proven: no need to spend more
  }
  return save(listing, await withAi(result, wantAi, s));
}

// Confirms each candidate by comparing the actual photos.
async function verifyAll(listingPhotoUrl, found, result) {
  let mine = null;
  try { mine = await loadBitmap(listingPhotoUrl); } catch (e) {}
  for (const b of found.brandSites) if (!result.brandSites.includes(b)) result.brandSites.push(b);
  for (const c of found.candidates) {
    if (result.matches.concat(result.possible, result.retail).some((m) => m.url === c.url)) continue;
    let verdict = null, image = c.images[0];
    for (const img of c.images) {
      try {
        const same = mine ? samePhoto(mine, await loadBitmap(img)) : null;
        if (same !== null) { verdict = same; image = img; if (same) break; }
      } catch (e) { /* couldn't load that copy; try the next */ }
    }
    if (verdict === false) continue; // Google's match didn't hold up: drop it
    const m = { marketplace: c.marketplace, kind: c.kind, url: c.url, title: c.title, image, verified: verdict === true, photo: listingPhotoUrl };
    if (!m.verified) result.possible.push(m);
    else if (c.kind === "retail") result.retail.push(m);
    else result.matches.push(m);
  }
}

async function withAi(result, wantAi, s) {
  result = { ...result, ai: null, aiFlag: false, aiError: null };
  if (!wantAi) return result;
  try {
    result.ai = await aiScore(result.imageUrl, s.seUser, s.seSecret);
    result.aiFlag = result.ai != null && result.ai >= AI_THRESHOLD;
  } catch (e) {
    result.aiError = e.message;
  }
  return result;
}

async function save(listing, result) {
  await withLock(async () => {
    const { results = {} } = await chrome.storage.local.get("results");
    const keys = Object.keys(results);
    if (keys.length > 5000) keys.slice(0, 1000).forEach((k) => delete results[k]);
    results[listing] = result;
    await chrome.storage.local.set({ results });
  });
  return result;
}
