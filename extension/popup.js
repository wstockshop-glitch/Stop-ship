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
    $("status").textContent = "Searching suppliers for this exact photo…";

    const res = await chrome.runtime.sendMessage({ type: "match", imageUrl: listing.imageUrl });
    render(res, listing.imageUrl);
  } catch (err) {
    $("status").textContent = /Cannot access|chrome:\/\//.test(err.message)
      ? "This page can't be checked. Open a product page and try again."
      : err.message;
    $("status").classList.add("error");
  }
}

function render(res, imageUrl) {
  const status = $("status");
  if (res.status === "nokey" || res.status === "limit") {
    status.textContent = res.status === "nokey" ? "Add your image search key to start checking. " : "Today's check limit is reached. ";
    const a = Object.assign(document.createElement("a"), { href: "#", textContent: "Open settings" });
    a.onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
    status.append(a);
    return;
  }
  if (res.status === "error") { status.textContent = res.message || "Couldn't check."; status.classList.add("error"); return; }
  status.hidden = true;
  const v = $("verdict");
  if (res.status === "none") {
    v.className = "verdict unlikely";
    v.textContent = "No supplier listing uses this exact photo";
    $("matches").replaceChildren();
    $("matchesHead").hidden = true;
  } else {
    v.className = "verdict likely";
    v.textContent = "Dropshipped · same photo on " + res.matches[0].marketplace;
    $("matchesHead").hidden = false;
    $("matches").replaceChildren(...res.matches.map((m) => {
      const li = document.createElement("li");
      const a = Object.assign(document.createElement("a"), { href: m.url, target: "_blank", rel: "noopener" });
      const pics = Object.assign(document.createElement("span"), { className: "pics" });
      pics.append(Object.assign(document.createElement("img"), { src: imageUrl }), Object.assign(document.createElement("img"), { src: m.image }));
      const text = Object.assign(document.createElement("span"), { className: "text" });
      text.append(Object.assign(document.createElement("b"), { textContent: m.marketplace }), Object.assign(document.createElement("small"), { textContent: m.title || m.url }));
      a.append(pics, text);
      li.append(a);
      return li;
    }));
  }
  $("result").hidden = false;
}

run();
