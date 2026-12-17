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

async function check(link) {
  const img = link.querySelector("img");
  const badge = makeBadge(link);
  try {
    const [page, photo] = await Promise.all([readProductPage(link.href), readPhoto(img)]);
    const tile = { price: parsePrice(link.textContent), brand: link.querySelector("p")?.textContent.trim() || "" };
    const result = score({ tile, page, photo });
    showResult(badge, result, { img, link, page });
  } catch (err) {
    badge.remove();
  }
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

function score({ tile, page, photo }) {
  let points = 0;
  const reasons = [];
  const add = (n, why) => { points += n; reasons.push(why); };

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
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "sship-badge sship-loading";
  badge.textContent = "Checking…";
  badge.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
  host.append(badge);
  return badge;
}

function showResult(badge, result, { img, link, page }) {
  badge.className = "sship-badge" + (result.verdict === "likely" ? " sship-possible" : "");
  badge.textContent = LABELS[result.verdict];
  badge.title = result.reasons.join("\n");
  badge.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openPanel(badge, result, img.currentSrc || img.src);
  };
}

function openPanel(badge, result, imageUrl) {
  document.querySelector(".sship-panel")?.remove();
  const u = encodeURIComponent(imageUrl);
  const links = [
    ["Google Lens: exact matches", "https://lens.google.com/uploadbyurl?url=" + u],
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

findTiles();
new MutationObserver(findTiles).observe(document.body, { childList: true, subtree: true });
