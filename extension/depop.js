// Stop-ship for Depop.
// As listings scroll into view, each listing photo is searched for an exact
// copy on supplier sites (AliExpress, Temu, Alibaba, SHEIN, Amazon...).
// A listing is flagged only when a supplier product page with the same photo
// is found, and the badge links straight to that page.

const seen = new WeakSet();
const queue = [];
let running = 0;
const MAX_AT_ONCE = 3;

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    observer.unobserve(e.target);
    queue.push(e.target);
  }
  pump();
}, { rootMargin: "200px" });

function findTiles() {
  for (const link of document.querySelectorAll('a[href*="/products/"]')) {
    if (seen.has(link) || !link.querySelector("img")) continue;
    seen.add(link);
    observer.observe(link);
  }
}

function pump() {
  while (running < MAX_AT_ONCE && queue.length) {
    const link = queue.shift();
    if (!link.isConnected) continue;
    running++;
    check(link).finally(() => { running--; pump(); });
  }
}

async function check(link) {
  const img = link.querySelector("img");
  const imageUrl = await loadedSrc(img);
  if (!imageUrl) return;
  const badge = makeBadge(img);
  const res = await new Promise((resolve) => chrome.runtime.sendMessage({ type: "match", imageUrl }, resolve));
  showResult(badge, res || { status: "error" }, imageUrl);
}

// Depop lazy-loads photos; wait until the real one is in place.
function loadedSrc(img) {
  return new Promise((resolve) => {
    const ok = () => { const s = img.currentSrc || img.src; return s && !s.startsWith("data:") ? s : null; };
    if (ok() && img.complete) return resolve(ok());
    img.addEventListener("load", () => resolve(ok()), { once: true });
    setTimeout(() => resolve(ok()), 5000);
  });
}

function makeBadge(img) {
  const host = img.parentElement;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "sship-badge sship-loading";
  badge.textContent = "Checking…";
  badge.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
  host.append(badge);
  return badge;
}

function showResult(badge, res, imageUrl) {
  if (res.status === "match") {
    const first = res.matches[0];
    badge.className = "sship-badge sship-likely";
    badge.textContent = "Dropshipped · " + first.marketplace;
    badge.title = "Same photo found on " + res.matches.map((m) => m.marketplace).join(", ");
    badge.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openPanel(badge, res.matches, imageUrl); };
  } else if (res.status === "none") {
    badge.className = "sship-badge sship-unlikely";
    badge.textContent = "No supplier match";
    badge.title = "No supplier listing with this exact photo was found";
  } else if (res.status === "nokey") {
    badge.className = "sship-badge";
    badge.textContent = "Set up Stop-ship";
    badge.onclick = (e) => { e.preventDefault(); e.stopPropagation(); chrome.runtime.sendMessage({ type: "settings" }); };
  } else if (res.status === "limit") {
    badge.className = "sship-badge";
    badge.textContent = "Daily limit reached";
    badge.onclick = (e) => { e.preventDefault(); e.stopPropagation(); chrome.runtime.sendMessage({ type: "settings" }); };
  } else {
    badge.className = "sship-badge";
    badge.textContent = "Couldn't check";
    badge.title = res.message || "";
  }
}

function openPanel(badge, matches, imageUrl) {
  document.querySelector(".sship-panel")?.remove();
  const panel = document.createElement("div");
  panel.className = "sship-panel";
  const close = Object.assign(document.createElement("button"), { type: "button", textContent: "×", className: "sship-close" });
  close.onclick = () => panel.remove();
  const h = Object.assign(document.createElement("b"), { textContent: "Same photo found on " + matches.length + (matches.length === 1 ? " supplier listing" : " supplier listings") });
  panel.append(close, h);

  for (const m of matches) {
    const a = Object.assign(document.createElement("a"), { href: m.url, target: "_blank", rel: "noopener", className: "sship-match" });
    const pics = document.createElement("span");
    pics.className = "sship-pics";
    pics.append(Object.assign(document.createElement("img"), { src: imageUrl, alt: "Depop photo", title: "Depop" }));
    pics.append(Object.assign(document.createElement("img"), { src: m.image, alt: m.marketplace + " photo", title: m.marketplace }));
    const text = document.createElement("span");
    text.append(Object.assign(document.createElement("b"), { textContent: m.marketplace }));
    text.append(Object.assign(document.createElement("small"), { textContent: m.title || m.url }));
    a.append(pics, text);
    panel.append(a);
  }
  panel.addEventListener("click", (e) => e.stopPropagation());
  document.body.append(panel);
  const r = badge.getBoundingClientRect();
  panel.style.top = Math.min(window.scrollY + r.bottom + 6, window.scrollY + window.innerHeight - panel.offsetHeight - 8) + "px";
  panel.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - panel.offsetWidth - 8)) + "px";
}

document.addEventListener("click", () => document.querySelector(".sship-panel")?.remove());

findTiles();
new MutationObserver(findTiles).observe(document.body, { childList: true, subtree: true });
