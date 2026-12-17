// Finds supplier listings that use the exact same photo.
// Uses Google Cloud Vision "web detection", which returns web pages that
// contain a full (exact) copy of the image. Only pages on mass-seller sites
// count, and only product pages, never search pages.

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
];

function supplierFor(pageUrl) {
  let u;
  try { u = new URL(pageUrl); } catch (e) { return null; }
  for (const [name, host, path] of SUPPLIERS) {
    if (host.test(u.hostname) && path.test(u.pathname + u.search)) return name;
  }
  return null;
}

async function findExactMatches(imageUrl, apiKey) {
  const bytes = await (await fetch(imageUrl)).arrayBuffer();
  let bin = "";
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 0x8000) bin += String.fromCharCode(...view.subarray(i, i + 0x8000));

  const res = await fetch("https://vision.googleapis.com/v1/images:annotate?key=" + encodeURIComponent(apiKey), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ image: { content: btoa(bin) }, features: [{ type: "WEB_DETECTION", maxResults: 50 }] }] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error((body.error && body.error.message) || "Image search failed (" + res.status + ")");
  const r = body.responses && body.responses[0];
  if (r && r.error) throw new Error(r.error.message);

  const pages = (r && r.webDetection && r.webDetection.pagesWithMatchingImages) || [];
  const seen = new Set();
  const matches = [];
  for (const p of pages) {
    const exact = p.fullMatchingImages || [];
    if (!exact.length) continue;
    const marketplace = supplierFor(p.url);
    if (!marketplace || seen.has(p.url)) continue;
    seen.add(p.url);
    matches.push({
      marketplace,
      url: p.url,
      title: (p.pageTitle || "").replace(/<[^>]+>/g, ""),
      image: exact[0].url,
    });
  }
  return matches;
}
