const $ = (id) => document.getElementById(id);

// Runs inside the shopping page: pull the main image, title and price
// from standard product markup (JSON-LD, Open Graph, schema.org itemprop).
function readListing() {
  const meta = (sel) => document.querySelector(sel)?.content || null;
  let product = null;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const items = [].concat(JSON.parse(s.textContent));
      const all = items.flatMap((i) => i["@graph"] || [i]);
      product = all.find((i) => [].concat(i["@type"]).includes("Product"));
      if (product) break;
    } catch (e) {}
  }
  const offer = product && [].concat(product.offers || [])[0];
  let image = product && [].concat(product.image || [])[0];
  if (image && typeof image === "object") image = image.url;
  const priceText =
    offer?.price ?? offer?.lowPrice ??
    meta('meta[property="product:price:amount"]') ?? meta('meta[property="og:price:amount"]') ??
    document.querySelector('[itemprop="price"]')?.getAttribute("content") ??
    document.querySelector('[itemprop="price"]')?.textContent;
  const price = priceText != null ? parseFloat(String(priceText).replace(/[^0-9.]/g, "")) : null;
  return {
    title: product?.name || meta('meta[property="og:title"]') || document.title,
    imageUrl: image || meta('meta[property="og:image"]') || document.querySelector("main img, img")?.src || null,
    price: Number.isFinite(price) ? price : null,
    pageUrl: location.href,
  };
}

async function run() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result: listing }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readListing });
    if (!listing.imageUrl) throw new Error("No product photo found on this page.");

    $("img").src = listing.imageUrl;
    $("title").textContent = listing.title;
    $("price").textContent = listing.price != null ? "$" + listing.price.toFixed(2) : "";
    $("item").hidden = false;
    $("status").hidden = true;

    const u = encodeURIComponent(listing.imageUrl);
    const links = [
      ["Google Lens: exact matches", "https://lens.google.com/uploadbyurl?url=" + u],
      ["Yandex: often finds AliExpress copies", "https://yandex.com/images/search?rpt=imageview&url=" + u],
      ["Bing visual search", "https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:" + u],
    ];
    $("matches").replaceChildren(...links.map(([label, href]) => {
      const li = document.createElement("li");
      li.append(Object.assign(document.createElement("a"), { href, target: "_blank", rel: "noopener", textContent: label }));
      return li;
    }));
    $("result").hidden = false;
  } catch (err) {
    $("status").textContent = /Cannot access|chrome:\/\//.test(err.message)
      ? "This page can't be checked. Open a product page and try again."
      : err.message;
    $("status").classList.add("error");
  }
}

run();
