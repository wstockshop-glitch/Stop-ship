// Exact-match supplier search with Google Cloud Vision "web detection".
// Vision returns web pages that contain a full, exact copy of the photo.
// A listing counts as dropshipped only if one of those pages is a product
// page on a mass-seller site; search, category and social pages never count.

const SUPPLIERS = [
  ["AliExpress", /(^|\.)aliexpress\.(com|us|ru)$/, /\/item\//],
  ["Temu", /(^|\.)temu\.com$/, /-g-\d+|goods\.html/],
  ["Alibaba", /(^|\.)alibaba\.com$/, /\/product-detail\//],
  ["1688", /(^|\.)1688\.com$/, /\/offer\//],
  ["DHgate", /(^|\.)dhgate\.com$/, /\/product\//],
  ["SHEIN", /(^|\.)shein\.(com|co\.uk)$/, /-p-\d+/],
  ["Wish", /(^|\.)wish\.com$/, /\/product\//],
  ["Amazon", /(^|\.)amazon\.(com|co\.uk|ca|de|fr|com\.au)$/, /\/dp\/|\/gp\/product\//],
  ["Banggood", /(^|\.)banggood\.com$/, /-p-\d+/],
  ["Made-in-China", /(^|\.)made-in-china\.com$/, /\/product\//],
  ["CJdropshipping", /(^|\.)cjdropshipping\.com$/, /\/product\//],
  ["Taobao", /(^|\.)(taobao|tmall)\.com$/, /item\.htm/],
];

function supplierFor(pageUrl) {
  let u;
  try { u = new URL(pageUrl); } catch (e) { return null; }
  for (const [name, host, path] of SUPPLIERS) {
    if (host.test(u.hostname) && path.test(u.pathname + u.search)) return name;
  }
  return null;
}

async function imageForVision(imageUrl) {
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error();
    const view = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    for (let i = 0; i < view.length; i += 0x8000) bin += String.fromCharCode(...view.subarray(i, i + 0x8000));
    return { content: btoa(bin) };
  } catch (e) {
    return { source: { imageUri: imageUrl } }; // let Google fetch the public photo itself
  }
}

async function findExactMatches(imageUrl, apiKey) {
  const res = await fetch("https://vision.googleapis.com/v1/images:annotate?key=" + encodeURIComponent(apiKey), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ image: await imageForVision(imageUrl), features: [{ type: "WEB_DETECTION", maxResults: 50 }] }] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(friendlyVisionError(body.error, res.status));
  const r = body.responses && body.responses[0];
  if (r && r.error) throw new Error(friendlyVisionError(r.error, 200));

  const pages = (r && r.webDetection && r.webDetection.pagesWithMatchingImages) || [];
  const seen = new Set();
  const matches = [];
  for (const p of pages) {
    const exact = p.fullMatchingImages || [];
    if (!exact.length) continue;
    const marketplace = supplierFor(p.url);
    if (!marketplace || seen.has(p.url)) continue;
    seen.add(p.url);
    matches.push({ marketplace, url: p.url, title: (p.pageTitle || "").replace(/<[^>]+>/g, ""), image: exact[0].url });
  }
  return matches;
}

function friendlyVisionError(err, status) {
  const msg = (err && err.message) || "";
  if (/API key not valid/i.test(msg)) return "Your Google key isn't valid. Check it in Stop-ship settings.";
  if (/billing/i.test(msg)) return "Billing isn't turned on for your Google Cloud project.";
  if (/has not been used|disabled/i.test(msg)) return "Cloud Vision API isn't enabled in your Google Cloud project.";
  return msg || "Image search failed (" + status + ")";
}
