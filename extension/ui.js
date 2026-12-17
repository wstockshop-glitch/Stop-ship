// Stop-ship shared page UI: badges, details panel and the corner pill.
// Used by depop.js (Depop) and site.js (any other shop).

const $make = (tag, props) => Object.assign(document.createElement(tag), props || {});
const stop = (e) => { e.preventDefault(); e.stopPropagation(); };

// ---------- badges and panel ----------
// Red "Dropshipped" appears only for a supplier listing whose photo Stop-ship
// itself confirmed is the same picture, and never when the photo is also on
// the brand's own site (then it's likely the brand's official photo).

function verdictOf(r) {
  const proven = (r.matches || []).filter((m) => m.kind === "wholesale");
  if (proven.length && !(r.brandSites || []).length) return { kind: "dropshipped", m: proven[0] };
  if (proven.length) return { kind: "brandphoto", m: proven[0] };
  if ((r.possible || []).length) return { kind: "possible", m: r.possible[0] };
  if ((r.retail || []).length) return { kind: "retail", m: r.retail[0] };
  return { kind: "none" };
}

function badgesFor(r) {
  const out = [];
  const v = verdictOf(r);
  const btn = (cls, text, title, onclick) => {
    const b = $make("button", { type: "button", className: "sship-badge " + cls, textContent: text, title });
    b.onclick = (e) => { stop(e); onclick(b); };
    return b;
  };
  if (v.kind === "dropshipped") out.push(btn("sship-likely", "Dropshipped · " + v.m.marketplace, "Open the " + v.m.marketplace + " listing with the same photo", () => window.open(v.m.url, "_blank", "noopener")));
  else if (v.kind === "brandphoto") out.push(btn("sship-possible", "Brand photo · also on " + v.m.marketplace, "The brand's own site uses this photo too, so it may be an honest resale", (b) => openPanel(b, r)));
  else if (v.kind === "possible") out.push(btn("sship-possible", "Possible match · " + v.m.marketplace, "Google found this photo on " + v.m.marketplace + " but Stop-ship couldn't confirm it", (b) => openPanel(b, r)));
  else if (v.kind === "retail") out.push(btn("sship-neutral", "Same photo on " + v.m.marketplace, "Not a dropshipping site, so not flagged", (b) => openPanel(b, r)));
  if (r.aiFlag) out.push(btn("sship-ai", "AI image · " + Math.round(r.ai * 100) + "%", "This photo looks AI-generated", (b) => openPanel(b, r)));
  if (!out.length) out.push($make("span", { className: "sship-badge sship-unlikely", textContent: "No supplier match", title: "No supplier listing with this exact photo was found" }));
  const info = $make("button", { type: "button", className: "sship-info", textContent: "i", title: "Details" });
  info.onclick = (e) => { stop(e); openPanel(info, r); };
  out.push(info);
  return out;
}

function matchRow(m) {
  const a = $make("a", { href: m.url, target: "_blank", rel: "noopener", className: "sship-match" });
  const pics = $make("span", { className: "sship-pics" });
  pics.append($make("img", { src: m.photo, alt: "Listing photo", title: "This listing's photo" }), $make("img", { src: m.image, alt: m.marketplace + " photo", title: m.marketplace + " photo" }));
  const text = $make("span", { className: "sship-text" });
  text.append($make("b", { textContent: m.marketplace + (m.verified ? " · photo confirmed identical" : " · not confirmed") }), $make("small", { textContent: m.title || m.url }));
  a.append(pics, text);
  return a;
}

function openPanel(anchor, r) {
  document.querySelector(".sship-panel")?.remove();
  const panel = $make("div", { className: "sship-panel" });
  const close = $make("button", { type: "button", textContent: "×", className: "sship-close" });
  close.onclick = () => panel.remove();
  panel.append(close);
  const v = verdictOf(r);
  const wholesale = (r.matches || []).filter((m) => m.kind === "wholesale");
  const head = {
    dropshipped: "Dropshipped: the exact same photo is on " + wholesale.length + (wholesale.length === 1 ? " supplier listing" : " supplier listings"),
    brandphoto: "Same photo is on a supplier site, but also on the brand's own site (" + (r.brandSites || []).slice(0, 2).join(", ") + "). It may be an honest seller using the official photo, so it isn't flagged as dropshipped.",
    possible: "Google found this photo on a supplier site, but Stop-ship couldn't load the supplier's photo to confirm it's identical. Check the link before deciding.",
    retail: "Same photo on a big retailer, which isn't a dropshipping supplier. Not flagged.",
    none: "No supplier listing uses this exact photo",
  }[v.kind];
  panel.append($make("b", { textContent: head }));
  for (const m of wholesale.concat(r.possible || [], r.retail || [])) panel.append(matchRow(m));
  if (v.kind === "none") {
    panel.append($make("small", { className: "sship-note", textContent: "Checked " + (r.photosChecked || 1) + (r.photosChecked > 1 ? " photos" : " photo") + " against AliExpress, Temu, Alibaba, 1688, DHgate, Taobao, SHEIN, ROMWE, Wish, Banggood, LightInTheBox, Joom, Made-in-China and CJdropshipping (via Google). A seller who took their own photos of a dropshipped item can't be caught this way." }));
  }

  if (r.ai != null) {
    const pct = Math.round(r.ai * 100);
    panel.append($make("p", { className: r.aiFlag ? "sship-ai-text" : "sship-note", textContent: r.aiFlag
      ? "AI-generated photo: the detector is " + pct + "% sure this was made by an AI image generator."
      : "AI check: " + pct + "% chance of AI (flags at 90% or more)." }));
  } else if (r.aiError) {
    panel.append($make("small", { className: "sship-note", textContent: "AI check failed: " + r.aiError }));
  }

  panel.addEventListener("click", (e) => e.stopPropagation());
  document.body.append(panel);
  const rect = anchor.getBoundingClientRect();
  panel.style.top = Math.max(window.scrollY + 8, Math.min(window.scrollY + rect.bottom + 6, window.scrollY + window.innerHeight - panel.offsetHeight - 8)) + "px";
  panel.style.left = Math.max(8, Math.min(window.scrollX + rect.left, window.scrollX + window.innerWidth - panel.offsetWidth - 8)) + "px";
}

document.addEventListener("click", () => document.querySelector(".sship-panel")?.remove());

// ---------- corner pill ----------
// Checks one listing (key) and shows the result in the bottom-right corner.
// hideHost: matches on this website are ignored (a site can't dropship from itself).

let pillFor = null;
async function showPill(key, getPhoto, hideHost) {
  if (pillFor === key) return;
  pillFor = key;
  document.querySelector(".sship-pill")?.remove();
  const pill = $make("span", { className: "sship-wrap sship-pill" });
  pill.append($make("span", { className: "sship-badge sship-loading", textContent: "Checking for supplier listings…" }));
  document.body.append(pill);

  const imageUrls = [].concat(await getPhoto()).filter(Boolean);
  if (pillFor !== key) return;
  if (!imageUrls.length) { pill.replaceChildren($make("span", { className: "sship-badge", textContent: "Couldn't find the listing photo" })); return; }
  let r = await chrome.runtime.sendMessage({ type: "check", listing: key, imageUrls });
  if (pillFor !== key) return;
  if (hideHost && r.status === "checked") {
    const keep = (list) => (list || []).filter((m) => !sameSite(m.url, hideHost));
    r = { ...r, matches: keep(r.matches), possible: keep(r.possible), retail: keep(r.retail) };
  }
  pill.replaceChildren(...pillContent(r));
}

function hidePill() {
  pillFor = null;
  document.querySelector(".sship-pill")?.remove();
}

function sameSite(url, host) {
  const base = (h) => {
    const parts = h.replace(/^www\./, "").split(".");
    const n = parts.length > 2 && /^(co|com|net|org|gov|ac)$/.test(parts[parts.length - 2]) ? 3 : 2;
    return parts.slice(-n).join(".");
  };
  try { return base(new URL(url).hostname) === base(host); } catch (e) { return false; }
}

function pillContent(r) {
  if (r.status === "checked") return badgesFor(r);
  const b = $make("button", { type: "button", className: "sship-badge" });
  if (r.status === "nokey") b.textContent = "Set up Stop-ship to check this listing";
  else if (r.status === "limit") b.textContent = "Today's check limit reached";
  else { b.textContent = "Couldn't check: " + (r.message || "unknown error"); }
  b.onclick = (e) => { stop(e); chrome.runtime.sendMessage({ type: "settings" }); };
  return [b];
}

