// Stop-ship for Depop.
// - Open a listing: its main photo is checked automatically. A pill in the
//   bottom-right corner says "Dropshipped · AliExpress" (linking straight to
//   the supplier listing with the same photo), "AI image", or "No supplier match".
// - In the feed: listings you've already checked show the same badge.
//   (Optional setting: check feed listings as you scroll.)


// ---------- feed tiles ----------

const tiles = new Map(); // listing path -> { link, img }
let checkWhileScrolling = false;
const queue = [];
let running = 0;

const observer = new IntersectionObserver(async (entries) => {
  const visible = entries.filter((e) => e.isIntersecting).map((e) => e.target);
  if (!visible.length) return;
  visible.forEach((l) => observer.unobserve(l));
  const paths = visible.map((l) => l.pathname);
  const res = await chrome.runtime.sendMessage({ type: "cached", listings: paths });
  checkWhileScrolling = res.checkWhileScrolling;
  for (const link of visible) {
    const r = res.results[link.pathname];
    if (r) renderTile(link, r);
    else if (checkWhileScrolling && !isCurrentListing(link)) { queue.push(link); pump(); }
  }
}, { rootMargin: "200px" });

function findTiles() {
  for (const link of document.querySelectorAll('a[href*="/products/"]')) {
    const img = link.querySelector("img");
    if (!img || link.dataset.sship) continue;
    link.dataset.sship = "1";
    tiles.set(link.pathname, link);
    observer.observe(link);
  }
}

function isCurrentListing(link) {
  return location.pathname.startsWith("/products/") && link.pathname === location.pathname;
}

function pump() {
  while (running < 2 && queue.length) {
    const link = queue.shift();
    if (!link.isConnected) continue;
    running++;
    const img = link.querySelector("img");
    const holder = tileHolder(link);
    holder.replaceChildren($make("span", { className: "sship-badge sship-loading", textContent: "Checking…" }));
    loadedSrc(img)
      .then((src) => src && chrome.runtime.sendMessage({ type: "check", listing: link.pathname, imageUrls: [src] }))
      .then((r) => (r ? renderTile(link, r) : holder.remove()))
      .finally(() => { running--; pump(); });
  }
}

function tileHolder(link) {
  const host = link.querySelector("img").parentElement;
  let wrap = host.querySelector(":scope > .sship-wrap");
  if (!wrap) {
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    wrap = $make("span", { className: "sship-wrap" });
    host.append(wrap);
  }
  return wrap;
}

function renderTile(link, r) {
  const wrap = tileHolder(link);
  if (r.status !== "checked") { wrap.remove(); return; } // feed only shows real results
  wrap.replaceChildren(...badgesFor(r));
}

// Live-update feed tiles when a check finishes elsewhere (e.g. on a listing page).
chrome.storage.onChanged.addListener((changes) => {
  if (!changes.results) return;
  const results = changes.results.newValue || {};
  for (const [path, link] of tiles) if (results[path] && link.isConnected && !isCurrentListing(link)) renderTile(link, results[path]);
});


// ---------- listing page: automatic check ----------

function listingPage() {
  if (!location.pathname.startsWith("/products/")) return hidePill();
  showPill(location.pathname, mainPhoto);
}

// The listing's photos, main one first: Open Graph image, then the listing's
// gallery ("item listed by …" photos), else the largest photos on the page.
async function mainPhoto() {
  for (let i = 0; i < 40; i++) {
    const urls = [];
    const og = document.querySelector('meta[property="og:image"]')?.content;
    if (og && /^https?:/.test(og)) urls.push(og);
    const gallery = [...document.querySelectorAll('img[alt^="item listed by"]')].map((im) => im.currentSrc || im.src);
    const big = [...document.querySelectorAll("main img")]
      .filter((im) => im.naturalWidth >= 300 && !im.closest('a[href*="/products/"]'))
      .sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)
      .map((im) => im.currentSrc || im.src);
    urls.push(...(gallery.length ? gallery : big));
    const unique = dedupePhotos(urls.filter((u) => /^https?:/.test(u)));
    if (unique.length && (gallery.length || i >= 4)) return unique.slice(0, 3);
    if (unique.length && i === 39) return unique.slice(0, 3);
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

// The same photo is often served at several sizes; keep one of each.
function dedupePhotos(urls) {
  const seen = new Set();
  return urls.filter((u) => {
    const k = u.replace(/[?#].*$/, "").replace(/\/(P\d+)\.(jpe?g|webp|png)$/i, "").replace(/_(\d+x\d+|\d+)\.(jpe?g|webp|png)$/i, "");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Depop lazy-loads feed photos; wait until the real one is in place.
function loadedSrc(img) {
  return new Promise((resolve) => {
    const ok = () => { const s = img.currentSrc || img.src; return s && !s.startsWith("data:") ? s : null; };
    if (ok() && img.complete) return resolve(ok());
    img.addEventListener("load", () => resolve(ok()), { once: true });
    setTimeout(() => resolve(ok()), 5000);
  });
}

findTiles();
listingPage();
new MutationObserver(() => { findTiles(); listingPage(); }).observe(document.body, { childList: true, subtree: true });
