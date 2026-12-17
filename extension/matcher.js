// Supplier search with Google Cloud Vision "web detection".
// Vision lists web pages that contain a full, exact copy of the photo.
// Only product pages on mass-seller sites count as supplier listings;
// search, category, store-front and social pages never do.

// [name, host, product-page path, kind]  kind: "wholesale" = dropship source, "retail" = big shop
const SUPPLIERS = [
  ["AliExpress", /(^|\.)aliexpress\.(com|us|ru)$/, /\/item\/|\/i\/\d+\.html/, "wholesale"],
  ["Temu", /(^|\.)temu\.com$/, /-g-\d+\.html|goods\.html|goods_id=/, "wholesale"],
  ["Alibaba", /(^|\.)alibaba\.com$/, /\/product-detail\/|\/product\/\d+/, "wholesale"],
  ["1688", /(^|\.)1688\.com$/, /\/offer\/\d+/, "wholesale"],
  ["DHgate", /(^|\.)dhgate\.com$/, /\/product\/|\/goods\/\d+/, "wholesale"],
  ["Taobao", /(^|\.)(taobao|tmall)\.com$/, /item\.htm/, "wholesale"],
  ["SHEIN", /(^|\.)shein\.(com|co\.uk|com\.au|ca)$/, /-p-\d+/, "wholesale"],
  ["ROMWE", /(^|\.)romwe\.com$/, /-p-\d+/, "wholesale"],
  ["Wish", /(^|\.)wish\.com$/, /\/product\/|\/c\/[0-9a-f]{12,}/, "wholesale"],
  ["Banggood", /(^|\.)banggood\.com$/, /-p-\d+/, "wholesale"],
  ["LightInTheBox", /(^|\.)lightinthebox\.com$/, /_p\d+\.html|\/p\/.+_p\d+/, "wholesale"],
  ["Joom", /(^|\.)joom\.com$/, /\/products\//, "wholesale"],
  ["Made-in-China", /(^|\.)made-in-china\.com$/, /\/product\//, "wholesale"],
  ["CJdropshipping", /(^|\.)cjdropshipping\.com$/, /\/product\//, "wholesale"],
  ["Amazon", /(^|\.)amazon\.(com|co\.uk|ca|de|fr|it|es|com\.au)$/, /\/dp\/|\/gp\/product\//, "retail"],
  ["Walmart", /(^|\.)walmart\.com$/, /\/ip\//, "retail"],
];

// Official brand shops and big retailers. If the photo is on one of these, it's
// probably the brand's own product photo, which honest resellers use too.
const BRAND_SITES = /(^|\.)(nike|adidas|puma|newbalance|converse|vans|zara|hm|uniqlo|gap|levi|ralphlauren|tommy|calvinklein|asos|nordstrom|macys|bloomingdales|urbanoutfitters|freepeople|anthropologie|abercrombie|hollisterco|ae|target|bestbuy|footlocker|jdsports|selfridges|farfetch|ssense|mrporter|net-a-porter|endclothing|carhartt-wip|thenorthface|patagonia|lululemon|gymshark|skims|aritzia|revolve|apple|samsung|sephora|ulta)\.(com|co\.uk|eu|de|fr|ca|com\.au)$/;

function supplierFor(pageUrl) {
  let u;
  try { u = new URL(pageUrl); } catch (e) { return null; }
  for (const [name, host, path, kind] of SUPPLIERS) {
    if (host.test(u.hostname) && path.test(u.pathname + u.search)) return { name, kind };
  }
  return null;
}

async function imageForVision(imageUrl) {
  try {
    const res = await fetch(imageUrl, { credentials: "omit" });
    if (!res.ok) throw new Error();
    const view = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    for (let i = 0; i < view.length; i += 0x8000) bin += String.fromCharCode(...view.subarray(i, i + 0x8000));
    return { content: btoa(bin) };
  } catch (e) {
    return { source: { imageUri: imageUrl } }; // let Google fetch the public photo itself
  }
}

// Returns { candidates: [{ marketplace, kind, url, title, images: [exact copy urls] }], brandSites: [hosts] }
async function webDetect(imageUrl, apiKey) {
  const res = await fetch("https://vision.googleapis.com/v1/images:annotate?key=" + encodeURIComponent(apiKey), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ image: await imageForVision(imageUrl), features: [{ type: "WEB_DETECTION", maxResults: 100 }] }] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(friendlyVisionError(body.error, res.status));
  const r = body.responses && body.responses[0];
  if (r && r.error) throw new Error(friendlyVisionError(r.error, 200));

  const pages = (r && r.webDetection && r.webDetection.pagesWithMatchingImages) || [];
  const seen = new Set();
  const candidates = [];
  const brandSites = new Set();
  for (const p of pages) {
    const exact = (p.fullMatchingImages || []).map((i) => i.url).filter(Boolean);
    if (!exact.length) continue;
    let host = "";
    try { host = new URL(p.url).hostname.replace(/^www\./, ""); } catch (e) { continue; }
    if (BRAND_SITES.test(host)) brandSites.add(host);
    const s = supplierFor(p.url);
    if (!s || seen.has(p.url)) continue;
    seen.add(p.url);
    candidates.push({ marketplace: s.name, kind: s.kind, url: p.url, title: (p.pageTitle || "").replace(/<[^>]+>/g, ""), images: exact.slice(0, 3) });
  }
  return { candidates, brandSites: [...brandSites] };
}

function friendlyVisionError(err, status) {
  const msg = (err && err.message) || "";
  if (/API key not valid/i.test(msg)) return "Your Google key isn't valid. Check it in Stop-ship settings.";
  if (/billing/i.test(msg)) return "Billing isn't turned on for your Google Cloud project.";
  if (/has not been used|disabled/i.test(msg)) return "Cloud Vision API isn't enabled in your Google Cloud project.";
  return msg || "Image search failed (" + status + ")";
}
