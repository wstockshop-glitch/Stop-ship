// Stop-ship on any other website.
// On a product page (found from the page's standard product markup), the main
// product photo is checked automatically, the same way as on Depop.

// Wholesale sites themselves: nothing to find, so don't spend checks there.
const SKIP_HOSTS = /(^|\.)(aliexpress\.\w+|temu\.com|alibaba\.com|1688\.com|dhgate\.com|taobao\.com|tmall\.com|made-in-china\.com|cjdropshipping\.com|google\.\w+|bing\.com|yandex\.\w+)$/;

// Returns the product photo URL if this looks like a single-product page, else null.
function productPhoto() {
  const abs = (u) => { try { return u ? new URL(u, location.href).href : null; } catch (e) { return null; } };
  const meta = (sel) => document.querySelector(sel)?.content || null;

  // 1. JSON-LD (used by Shopify, WooCommerce, Etsy, eBay, Amazon-like shops...)
  const products = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const all = [].concat(JSON.parse(s.textContent)).flatMap((i) => i["@graph"] || [i]);
      for (const i of all) if ([].concat(i["@type"]).includes("Product")) products.push(i);
    } catch (e) {}
  }
  if (products.length === 1) {
    let img = [].concat(products[0].image || [])[0];
    if (img && typeof img === "object") img = img.url || img.contentUrl;
    if (abs(img)) return abs(img);
    if (meta('meta[property="og:image"]')) return abs(meta('meta[property="og:image"]'));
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
  if (/^data:/.test(photo)) return;
  showPill(key, async () => photo, location.hostname);
}

scan();
// Single-page shops change the URL without reloading.
let t = null;
new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 400); }).observe(document.documentElement, { childList: true, subtree: true });
