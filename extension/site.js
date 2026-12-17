// Stop-ship on any other website.
// On a product page (found from the page's standard product markup), the main
// product photo is checked automatically, the same way as on Depop.

// Wholesale sites themselves: nothing to find, so don't spend checks there.
const SKIP_HOSTS = /(^|\.)(aliexpress\.\w+|temu\.com|alibaba\.com|1688\.com|dhgate\.com|taobao\.com|tmall\.com|made-in-china\.com|cjdropshipping\.com|google\.\w+|bing\.com|yandex\.\w+)$/;

// Returns the product photo URLs (main first) if this looks like a single-product page, else null.
function productPhoto() {
  const abs = (u) => { try { return u ? new URL(u, location.href).href : null; } catch (e) { return null; } };
  const meta = (sel) => document.querySelector(sel)?.content || null;

  // Big shops without standard product markup get their own rules.
  const special = shopSpecificPhotos(abs);
  if (special !== undefined) return special;

  // 1. JSON-LD (used by Shopify, WooCommerce, Etsy, eBay, Amazon-like shops...)
  const products = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const all = [].concat(JSON.parse(s.textContent)).flatMap((i) => i["@graph"] || [i]);
      for (const i of all) if ([].concat(i["@type"]).includes("Product")) products.push(i);
    } catch (e) {}
  }
  if (products.length === 1) {
    const imgs = [].concat(products[0].image || []).map((i) => abs(i && typeof i === "object" ? i.url || i.contentUrl : i)).filter(Boolean);
    const og = abs(meta('meta[property="og:image"]'));
    const all = [...new Set([...imgs, og].filter(Boolean))];
    if (all.length) return all.slice(0, 3);
  }
  if (products.length > 1) return null; // a list of products (category page)

  // 2. Open Graph product pages
  const ogType = meta('meta[property="og:type"]') || "";
  const hasPrice = meta('meta[property="product:price:amount"]') || meta('meta[property="og:price:amount"]');
  if ((/product/i.test(ogType) || hasPrice) && meta('meta[property="og:image"]')) return abs(meta('meta[property="og:image"]'));

  // 3. schema.org microdata, exactly one product
  const micro = document.querySelectorAll('[itemtype*="schema.org/Product"]');
  if (micro.length === 1) {
    const im = micro[0].querySelector('[itemprop="image"]');
    const src = im && (im.getAttribute("content") || im.getAttribute("src") || im.getAttribute("href"));
    if (abs(src)) return abs(src);
  }
  return null;
}

// Returns photo URLs for shops with their own layout, null if this shop page
// isn't a product, or undefined for shops without a special rule.
function shopSpecificPhotos(abs) {
  const host = location.hostname;
  const uniq = (list) => [...new Set(list.map(abs).filter((u) => u && !/^data:/.test(u)))].slice(0, 3);

  if (/(^|\.)amazon\.[a-z.]+$/.test(host)) {
    if (!/\/(dp|gp\/product|gp\/aw\/d)\//.test(location.pathname)) return null;
    const main = document.querySelector("#landingImage, #imgBlkFront, #ebooksImgBlkFront, #main-image, #imgTagWrapperId img");
    const urls = [];
    if (main) {
      urls.push(main.getAttribute("data-old-hires"));
      try {
        // {"url": [w, h], ...}: take the largest size
        const dyn = JSON.parse(main.getAttribute("data-a-dynamic-image") || "{}");
        const best = Object.entries(dyn).sort((a, b) => b[1][0] * b[1][1] - a[1][0] * a[1][1])[0];
        if (best) urls.push(best[0]);
      } catch (e) {}
      urls.push(main.currentSrc || main.src);
    }
    // Other gallery photos (thumbnails point at the same image IDs at larger sizes)
    for (const t of document.querySelectorAll("#altImages li.imageThumbnail img, #altImages .a-button-thumbnail img")) {
      urls.push((t.currentSrc || t.src || "").replace(/\._[^/]*_\./, "."));
    }
    const out = uniq(urls.filter(Boolean).map((u) => u.replace(/\._[^/]*_\./, ".")));
    return out.length ? out : undefined; // not found: try the standard rules
  }

  if (/(^|\.)ebay\.[a-z.]+$/.test(host)) {
    if (!/\/itm\//.test(location.pathname)) return null;
    const imgs = [...document.querySelectorAll(".ux-image-carousel-item img, #icImg, .ux-image-magnify__image--original")]
      .map((i) => i.getAttribute("data-zoom-src") || i.getAttribute("data-src") || i.currentSrc || i.src);
    const og = document.querySelector('meta[property="og:image"]')?.content;
    const out = uniq([og, ...imgs].filter(Boolean));
    return out.length ? out : undefined;
  }
  return undefined;
}

let lastUrl = null;
async function scan() {
  const key = location.origin + location.pathname;
  if (key === lastUrl) return;
  lastUrl = key;
  if (SKIP_HOSTS.test(location.hostname)) return;
  const { checkOtherSites = true } = await chrome.storage.local.get("checkOtherSites");
  if (!checkOtherSites) return;

  // Product markup can arrive a moment after the page loads.
  let photo = null;
  for (let i = 0; i < 12 && !photo; i++) {
    photo = productPhoto();
    if (!photo) await new Promise((r) => setTimeout(r, 500));
    if (key !== location.origin + location.pathname) return;
  }
  if (!photo) return hidePill();
  photo = [].concat(photo).filter((u) => !/^data:/.test(u));
  if (!photo.length) return;
  showPill(key, async () => photo, location.hostname);
}

scan();
// Single-page shops change the URL without reloading.
let t = null;
new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 400); }).observe(document.documentElement, { childList: true, subtree: true });
