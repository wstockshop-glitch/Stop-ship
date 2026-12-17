// Stop-ship for Depop (free version, no keys or paid services).
// As listings scroll into view, each one gets a badge. Listings with strong
// warning signs (supplier-style stock photo, markup price, made-up factory
// brand, store wording) get an amber "Warning signs" badge. Nothing is ever
// called dropshipped: proof needs the exact supplier listing, which the
// one-click exact-photo searches in the badge's panel find.

const seen = new WeakSet();
const queue = [];
let running = 0;
const MAX_AT_ONCE = 3;

const LABELS = { likely: "Warning signs · find source", possible: "Find source", unlikely: "Find source" };

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    observer.unobserve(e.target);
    queue.push(e.target);
  }
  pump();
}, { rootMargin: "300px" });

function findTiles() {
  for (const link of document.querySelectorAll('a[href*="/products/"]')) {
    if (seen.has(link) || !link.querySelector("img")) continue;
    if (location.pathname.startsWith("/products/") && link.pathname === location.pathname) continue;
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

// Tiles on this page, so an earlier tile can be updated when a later one
// turns out to share its photo.
const liveTiles = [];

async function check(link) {
  const img = link.querySelector("img");
  const badge = makeBadge(link);
  try {
    const [page, photo] = await Promise.all([readProductPage(link.href), readPhoto(img)]);
    const tile = { price: parsePrice(link.textContent), brand: link.querySelector("p")?.textContent.trim() || "" };
    const reused = photo && photo.hash ? await recordPhoto(photo.hash, link.pathname) : 0;
    const t = { tile, page, photo, reused, badge, img, path: link.pathname };
    liveTiles.push(t);
    render(t);
    // Tell earlier tiles on this page that share the photo.
    if (reused) for (const other of liveTiles) {
      if (other !== t && other.photo?.hash && hashDistance(other.photo.hash, photo.hash) <= 5) {
        other.reused = Math.max(other.reused, 1);
        render(other);
      }
    }
  } catch (err) {
    badge.remove();
  }
}

function render(t) {
  showResult(t.badge, score(t), t.img.currentSrc || t.img.src);
}

// Remembers photo fingerprints from listings you've scrolled past (kept in
// this browser only). Returns how many other listings used the same photo.
let bookLoad = null;
async function recordPhoto(hash, path) {
  bookLoad = bookLoad || chrome.storage.local.get({ photos: {} }).then((r) => r.photos);
  const photoBook = await bookLoad;
  let others = 0;
  for (const [h, paths] of Object.entries(photoBook)) {
    if (hashDistance(h, hash) <= 5) others += paths.filter((p) => p !== path).length;
  }
  const list = photoBook[hash] || (photoBook[hash] = []);
  if (!list.includes(path)) list.push(path);
  if (list.length > 20) list.shift();
  const keys = Object.keys(photoBook);
  if (keys.length > 5000) keys.slice(0, 1000).forEach((k) => delete photoBook[k]);
  chrome.storage.local.set({ photos: photoBook });
  return others;
}

// ---------- signals ----------

async function readProductPage(url) {
  try {
    const html = await (await fetch(url, { credentials: "omit" })).text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    let product = null;
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const all = [].concat(JSON.parse(s.textContent)).flatMap((i) => i["@graph"] || [i]);
        product = all.find((i) => [].concat(i["@type"]).includes("Product")) || product;
      } catch (e) {}
    }
    doc.querySelectorAll("script, style, noscript").forEach((n) => n.remove());
    // Join text pieces with spaces so separate page elements don't run together.
    const text = doc.body ? Array.from(doc.body.querySelectorAll("*"), (n) => n.childNodes.length === 1 && n.firstChild.nodeType === 3 ? n.textContent.trim() : "").filter(Boolean).join(" \n ") : "";
    const description =
      product?.description ||
      doc.querySelector('meta[name="description"]')?.content ||
      doc.querySelector('meta[property="og:description"]')?.content || "";
    const title = doc.querySelector("title")?.textContent || "";
    const images = [].concat(product?.image || []).map((i) => (typeof i === "object" ? i.url : i)).filter(Boolean);
    return {
      description,
      title,
      brand: (typeof product?.brand === "object" ? product.brand.name : product?.brand) || "",
      brandNew: /brand[\s_]?new|NewCondition/i.test(String(product?.itemCondition || product?.offers?.itemCondition || "")) || /(^|\n )Brand new( \n|$)/.test(text),
      shipsSlow: /ships? in (\d+)\s*(?:-|to)\s*(\d+)\s*days/i.test(text),
      imageCount: images.length,
      priceText: String([].concat(product?.offers || [])[0]?.price || ""),
    };
  } catch (e) {
    return null;
  }
}

function readPhoto(img) {
  const url = img.currentSrc || img.src;
  if (!url || url.startsWith("data:")) return Promise.resolve(null);
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "photo", url }, (res) => {
      if (res && res.data) return resolve(res.data);
      // Fallback if the image server isn't one the extension may read:
      // load the image with CORS and measure it here.
      const copy = new Image();
      copy.crossOrigin = "anonymous";
      copy.onload = () => { try { resolve(frameStats(copy)); } catch (e) { resolve(null); } };
      copy.onerror = () => resolve(null);
      copy.src = url;
    });
  });
}

function parsePrice(text) {
  const m = text.match(/[$£€]\s?(\d+(?:[.,]\d{2})?)/);
  return m ? parseFloat(m[1].replace(",", ".")) : null;
}

const SUPPLIER_WORDS = [
  [/\b(dropship|drop ship|aliexpress|ali express|temu|shein|alibaba|dhgate|wish\.com)\b/i, 30, "Mentions a mass-seller site"],
  [/\b(\d{1,2}\s*-\s*\d{1,2}\s*(business )?days?)\b.*\b(ship|deliver)/i, 20, "Long delivery window, typical of overseas suppliers"],
  [/\b(ship|deliver)\w*\b.*\b(\d{1,2}\s*-\s*\d{1,2}\s*(business )?days?)\b/i, 20, "Long delivery window, typical of overseas suppliers"],
  [/\b(processing time|ships worldwide|free shipping|fast shipping|in stock|multiple (sizes|colou?rs) available|all sizes available|restocked?|pre-?order)\b/i, 15, "Store-style wording (stock, restock, processing time)"],
  [/\b(high quality|top quality|trendy|fashionable|elegant|unisex|casual|streetwear style|korean style|harajuku)\b.*\b(high quality|top quality|trendy|fashionable|elegant|casual)\b/i, 10, "Catalog-style product description"],
];

// Made-up, all-caps marketplace brand names (e.g. "SDNGED", "PUDOLLA") that
// are typical of Amazon and AliExpress factory listings.
function looksLikeFactoryBrand(text) {
  const words = (text.match(/\b[A-Z]{5,9}\b/g) || []).filter((w) => !COMMON_CAPS.has(w));
  return words.find((w) => (w.match(/[AEIOU]/g) || []).length <= 2) || null;
}
const COMMON_CAPS = new Set(["BRAND", "SIZE", "SMALL", "LARGE", "MEDIUM", "WOMEN", "WOMENS", "MENS", "PANTS", "JEANS", "SHIRT", "DRESS", "SKIRT", "JACKET", "HOODIE", "VINTAGE", "COLOR", "COLOUR", "BLACK", "WHITE", "GREEN", "BROWN", "PRICE", "TAGS", "FIRM", "BUNDLE", "SHIPPING", "LEVIS", "NIKE", "ADIDAS", "SUPREME", "STUSSY", "CARHARTT", "DICKIES", "UNIQLO", "GUESS", "COACH", "CHANEL", "PRADA", "GUCCI", "DIESEL", "BALENCIAGA", "CELINE", "FENDI", "LOEWE", "BURBERRY", "VERSACE", "JORDAN", "PATAGONIA", "CHAMPION", "REEBOK", "FILA", "VANS", "CONVERSE", "SKIMS", "HOLLISTER", "TARGET", "ZARA"]);

function score({ tile, page, photo, reused }) {
  let points = 0;
  const reasons = [];
  const add = (n, why) => { points += n; reasons.push(why); };

  if (reused) add(45, reused === 1
    ? "The same photo is used on another Depop listing (sellers who take their own photos don't share them)"
    : "The same photo is used on " + reused + " other Depop listings (sellers who take their own photos don't share them)");

  if (photo) {
    if (photo.whiteBorder > 0.75) add(35, "Photo has a clean white studio background, like a supplier's stock photo");
    else if (photo.borderSpread < 10 && photo.borderBrightness > 170) add(20, "Photo has a flat, even studio-style background");
  }

  const cents = tile.price != null ? Math.round((tile.price % 1) * 100) : 0;
  if (tile.price != null && ![0, 50, 99, 95, 49, 25, 75, 90].includes(cents)) {
    add(15, "Odd price (" + tile.price.toFixed(2) + "), often the result of a markup formula on a supplier price");
  }

  if (page) {
    if (page.brandNew) add(15, "Listed as brand new");
    const text = page.title + " " + page.description;
    const fake = looksLikeFactoryBrand(text);
    if (fake) add(20, "Brand \"" + fake + "\" looks like a made-up marketplace label used by Amazon and AliExpress factories");
    let wordPoints = 0;
    const said = new Set();
    for (const [re, n, why] of SUPPLIER_WORDS) {
      if (re.test(text) && !said.has(why)) { said.add(why); wordPoints += n; reasons.push(why); }
    }
    points += Math.min(wordPoints, 35);
    if (page.shipsSlow) add(10, "Seller ships slowly, as overseas suppliers do");
  }

  const verdict = points >= 55 ? "likely" : points >= 30 ? "possible" : "unlikely";
  return { verdict, points, reasons };
}

// ---------- overlay ----------

function makeBadge(link) {
  const host = link.querySelector("img").parentElement;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  const wrap = document.createElement("span");
  wrap.className = "sship-wrap";
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "sship-badge sship-loading";
  badge.textContent = "Checking…";
  badge.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
  wrap.append(badge);
  host.append(wrap);
  return badge;
}

function lensUrl(imageUrl) {
  return "https://lens.google.com/uploadbyurl?url=" + encodeURIComponent(imageUrl);
}

function showResult(badge, result, imageUrl) {
  badge.className = "sship-badge" + (result.verdict === "likely" ? " sship-possible" : "");
  badge.textContent = LABELS[result.verdict];
  badge.title = "Open Google Lens to find the exact listing with this photo";
  badge.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.open(lensUrl(imageUrl), "_blank", "noopener");
  };
  let info = badge.nextElementSibling;
  if (!info || !info.classList.contains("sship-info")) {
    info = document.createElement("button");
    info.type = "button";
    info.className = "sship-info";
    info.textContent = "i";
    badge.after(info);
  }
  info.title = result.verdict === "likely" ? "Why this was flagged" : "More ways to find the source";
  info.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openPanel(info, result, imageUrl);
  };
}

function openPanel(badge, result, imageUrl) {
  document.querySelector(".sship-panel")?.remove();
  const u = encodeURIComponent(imageUrl);
  const links = [
    ["Google Lens: exact matches", lensUrl(imageUrl)],
    ["Yandex: often finds AliExpress copies", "https://yandex.com/images/search?rpt=imageview&url=" + u],
    ["Bing visual search", "https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:" + u],
  ];
  const panel = document.createElement("div");
  panel.className = "sship-panel";
  const close = Object.assign(document.createElement("button"), { type: "button", textContent: "×", className: "sship-close" });
  close.onclick = () => panel.remove();
  panel.append(close);
  if (result.verdict === "likely") {
    panel.append(Object.assign(document.createElement("b"), { textContent: "Warning signs" }));
    const ul = document.createElement("ul");
    for (const r of result.reasons) ul.append(Object.assign(document.createElement("li"), { textContent: r }));
    panel.append(ul);
  }
  panel.append(Object.assign(document.createElement("p"), { textContent: "Find the exact supplier listing for this photo:" }));
  const list = document.createElement("div");
  list.className = "sship-links";
  for (const [label, href] of links) list.append(Object.assign(document.createElement("a"), { textContent: label, href, target: "_blank", rel: "noopener" }));
  panel.append(list);
  panel.append(Object.assign(document.createElement("small"), { className: "sship-note", textContent: "If the same photo shows up on AliExpress, Temu, SHEIN or Amazon, it's dropshipped." }));
  panel.addEventListener("click", (e) => e.stopPropagation());
  document.body.append(panel);
  const r = badge.getBoundingClientRect();
  panel.style.top = Math.min(window.scrollY + r.bottom + 6, window.scrollY + window.innerHeight - panel.offsetHeight - 8) + "px";
  panel.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - panel.offsetWidth - 8)) + "px";
}

document.addEventListener("click", () => document.querySelector(".sship-panel")?.remove());

// ---------- single listing page ----------
// When you open a listing, a pill in the corner gives the same check and
// one-click search for that listing's main photo.

let pillFor = null;
async function productPill() {
  if (!location.pathname.startsWith("/products/") || pillFor === location.pathname) return;
  pillFor = location.pathname;
  document.querySelector(".sship-pill")?.remove();
  const imageUrl = await mainPhoto();
  if (!imageUrl || pillFor !== location.pathname) return;

  const wrap = document.createElement("span");
  wrap.className = "sship-wrap sship-pill";
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "sship-badge sship-loading";
  badge.textContent = "Checking…";
  wrap.append(badge);
  document.body.append(wrap);

  const [page, photo] = await Promise.all([readProductPage(location.href), readPhoto({ currentSrc: imageUrl })]);
  const priceText = document.querySelector('meta[property="product:price:amount"]')?.content || page?.priceText || "";
  const tile = { price: priceText ? parseFloat(priceText) : null };
  const reused = photo && photo.hash ? await recordPhoto(photo.hash, location.pathname) : 0;
  if (pillFor !== location.pathname) return;
  showResult(badge, score({ tile, page, photo, reused }), imageUrl);
}

// The main listing photo: Open Graph image, else the biggest image on the page.
async function mainPhoto() {
  for (let i = 0; i < 20; i++) {
    const og = document.querySelector('meta[property="og:image"]')?.content;
    if (og) return og;
    const big = [...document.querySelectorAll("main img")].filter((im) => im.naturalWidth >= 300).sort((a, b) => b.naturalWidth - a.naturalWidth)[0];
    if (big) return big.currentSrc || big.src;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

findTiles();
productPill();
new MutationObserver(() => { findTiles(); productPill(); }).observe(document.body, { childList: true, subtree: true });
