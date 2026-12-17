// Stop-ship for Depop.
// - Open a listing: its main photo is checked automatically. A pill in the
//   bottom-right corner says "Dropshipped · AliExpress" (linking straight to
//   the supplier listing with the same photo), "AI image", or "No supplier match".
// - In the feed: listings you've already checked show the same badge.
//   (Optional setting: check feed listings as you scroll.)

const $make = (tag, props) => Object.assign(document.createElement(tag), props || {});
const stop = (e) => { e.preventDefault(); e.stopPropagation(); };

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
      .then((src) => src && chrome.runtime.sendMessage({ type: "check", listing: link.pathname, imageUrl: src }))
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

// ---------- badges and panel ----------

function badgesFor(r) {
  const out = [];
  if (r.matches && r.matches.length) {
    const first = r.matches[0];
    const b = $make("button", { type: "button", className: "sship-badge sship-likely", textContent: "Dropshipped · " + first.marketplace, title: "Open the " + first.marketplace + " listing with the same photo" });
    b.onclick = (e) => { stop(e); window.open(first.url, "_blank", "noopener"); };
    out.push(b);
  }
  if (r.aiFlag) {
    const b = $make("button", { type: "button", className: "sship-badge sship-ai", textContent: "AI image · " + Math.round(r.ai * 100) + "%", title: "This photo looks AI-generated" });
    b.onclick = (e) => { stop(e); openPanel(b, r); };
    out.push(b);
  }
  if (!out.length) out.push($make("span", { className: "sship-badge sship-unlikely", textContent: "No supplier match", title: "No supplier listing with this exact photo was found" }));
  const info = $make("button", { type: "button", className: "sship-info", textContent: "i", title: "Details" });
  info.onclick = (e) => { stop(e); openPanel(info, r); };
  out.push(info);
  return out;
}

function openPanel(anchor, r) {
  document.querySelector(".sship-panel")?.remove();
  const panel = $make("div", { className: "sship-panel" });
  const close = $make("button", { type: "button", textContent: "×", className: "sship-close" });
  close.onclick = () => panel.remove();
  panel.append(close);

  if (r.matches && r.matches.length) {
    panel.append($make("b", { textContent: "Dropshipped: same photo on " + r.matches.length + (r.matches.length === 1 ? " supplier listing" : " supplier listings") }));
    for (const m of r.matches) {
      const a = $make("a", { href: m.url, target: "_blank", rel: "noopener", className: "sship-match" });
      const pics = $make("span", { className: "sship-pics" });
      pics.append($make("img", { src: r.imageUrl, alt: "Depop photo", title: "Depop photo" }), $make("img", { src: m.image, alt: m.marketplace + " photo", title: m.marketplace + " photo" }));
      const text = $make("span", { className: "sship-text" });
      text.append($make("b", { textContent: m.marketplace }), $make("small", { textContent: m.title || m.url }));
      a.append(pics, text);
      panel.append(a);
    }
  } else {
    panel.append($make("b", { textContent: "No supplier listing uses this exact photo" }));
    panel.append($make("small", { className: "sship-note", textContent: "Searched AliExpress, Temu, Alibaba, 1688, DHgate, SHEIN, Wish, Amazon, Banggood, Made-in-China, CJdropshipping and Taobao via Google." }));
  }

  if (r.ai != null) {
    const pct = Math.round(r.ai * 100);
    panel.append($make("p", { className: r.aiFlag ? "sship-ai-text" : "", textContent: r.aiFlag
      ? "AI-generated photo: the detector is " + pct + "% sure this was made by an AI image generator."
      : "AI check: " + pct + "% chance of AI (not flagged; Stop-ship flags at 90% or more)." }));
  } else if (r.aiError) {
    panel.append($make("small", { className: "sship-note", textContent: "AI check failed: " + r.aiError }));
  } else {
    const set = $make("a", { href: "#", textContent: "Turn on the free AI-image check in settings" });
    set.onclick = (e) => { stop(e); chrome.runtime.sendMessage({ type: "settings" }); };
    panel.append(set);
  }

  panel.addEventListener("click", (e) => e.stopPropagation());
  document.body.append(panel);
  const rect = anchor.getBoundingClientRect();
  panel.style.top = Math.max(window.scrollY + 8, Math.min(window.scrollY + rect.bottom + 6, window.scrollY + window.innerHeight - panel.offsetHeight - 8)) + "px";
  panel.style.left = Math.max(8, Math.min(window.scrollX + rect.left, window.scrollX + window.innerWidth - panel.offsetWidth - 8)) + "px";
}

document.addEventListener("click", () => document.querySelector(".sship-panel")?.remove());

// ---------- listing page: automatic check ----------

let pillFor = null;
async function listingPage() {
  if (!location.pathname.startsWith("/products/")) { pillFor = null; document.querySelector(".sship-pill")?.remove(); return; }
  if (pillFor === location.pathname) return;
  const path = (pillFor = location.pathname);
  document.querySelector(".sship-pill")?.remove();
  const pill = $make("span", { className: "sship-wrap sship-pill" });
  pill.append($make("span", { className: "sship-badge sship-loading", textContent: "Checking for supplier listings…" }));
  document.body.append(pill);

  const imageUrl = await mainPhoto();
  if (pillFor !== path) return;
  if (!imageUrl) { pill.replaceChildren($make("span", { className: "sship-badge", textContent: "Couldn't find the listing photo" })); return; }
  const r = await chrome.runtime.sendMessage({ type: "check", listing: path, imageUrl });
  if (pillFor !== path) return;
  pill.replaceChildren(...pillContent(r));
}

function pillContent(r) {
  if (r.status === "checked") return badgesFor(r);
  const b = $make("button", { type: "button", className: "sship-badge" });
  if (r.status === "nokey") b.textContent = "Set up Stop-ship to check this listing";
  else if (r.status === "limit") b.textContent = "Today's check limit reached";
  else { b.textContent = "Couldn't check: " + (r.message || "unknown error"); }
  b.onclick = (e) => { stop(e); chrome.runtime.sendMessage({ type: "settings" }); };
  return [b];
}

// The listing's main photo: Open Graph image, else the largest photo on the page.
async function mainPhoto() {
  for (let i = 0; i < 40; i++) {
    const og = document.querySelector('meta[property="og:image"]')?.content;
    if (og && /^https?:/.test(og)) return og;
    const big = [...document.querySelectorAll("main img, img")]
      .filter((im) => im.naturalWidth >= 300 && !im.closest('a[href*="/products/"]'))
      .sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)[0];
    if (big) return big.currentSrc || big.src;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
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
