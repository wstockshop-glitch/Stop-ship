// Stop-ship shared page UI: badges, details panel and the corner pill.
// Used by depop.js (Depop) and site.js (any other shop).

const $make = (tag, props) => Object.assign(document.createElement(tag), props || {});
const stop = (e) => { e.preventDefault(); e.stopPropagation(); };

// ---------- badges and panel ----------

function badgesFor(r) {
  const out = [];
  if (r.matches && r.matches.length) {
    const first = r.matches[0];
    const b = $make("button", { type: "button", className: "sship-badge sship-likely", textContent: "Dropshipped · " + first.marketplace, title: "Open the " + first.marketplace + " listing with the same photo" });
    b.onclick = (e) => { stop(e); window.open(first.url, "_blank", "noopener"); };
    out.push(b);
  }
  if (r.aiFlag) {
    const b = $make("button", { type: "button", className: "sship-badge sship-ai", textContent: "AI image · " + Math.round(r.ai * 100) + "%", title: "This photo looks AI-generated" });
    b.onclick = (e) => { stop(e); openPanel(b, r); };
    out.push(b);
  }
  if (!out.length) out.push($make("span", { className: "sship-badge sship-unlikely", textContent: "No supplier match", title: "No supplier listing with this exact photo was found" }));
  const info = $make("button", { type: "button", className: "sship-info", textContent: "i", title: "Details" });
  info.onclick = (e) => { stop(e); openPanel(info, r); };
  out.push(info);
  return out;
}

function openPanel(anchor, r) {
  document.querySelector(".sship-panel")?.remove();
  const panel = $make("div", { className: "sship-panel" });
  const close = $make("button", { type: "button", textContent: "×", className: "sship-close" });
  close.onclick = () => panel.remove();
  panel.append(close);

  if (r.matches && r.matches.length) {
    panel.append($make("b", { textContent: "Dropshipped: same photo on " + r.matches.length + (r.matches.length === 1 ? " supplier listing" : " supplier listings") }));
    for (const m of r.matches) {
      const a = $make("a", { href: m.url, target: "_blank", rel: "noopener", className: "sship-match" });
      const pics = $make("span", { className: "sship-pics" });
      pics.append($make("img", { src: r.imageUrl, alt: "Depop photo", title: "Depop photo" }), $make("img", { src: m.image, alt: m.marketplace + " photo", title: m.marketplace + " photo" }));
      const text = $make("span", { className: "sship-text" });
      text.append($make("b", { textContent: m.marketplace }), $make("small", { textContent: m.title || m.url }));
      a.append(pics, text);
      panel.append(a);
    }
  } else {
    panel.append($make("b", { textContent: "No supplier listing uses this exact photo" }));
    panel.append($make("small", { className: "sship-note", textContent: "Searched AliExpress, Temu, Alibaba, 1688, DHgate, SHEIN, Wish, Amazon, Banggood, Made-in-China, CJdropshipping and Taobao via Google." }));
  }

  if (r.ai != null) {
    const pct = Math.round(r.ai * 100);
    panel.append($make("p", { className: r.aiFlag ? "sship-ai-text" : "", textContent: r.aiFlag
      ? "AI-generated photo: the detector is " + pct + "% sure this was made by an AI image generator."
      : "AI check: " + pct + "% chance of AI (not flagged; Stop-ship flags at 90% or more)." }));
  } else if (r.aiError) {
    panel.append($make("small", { className: "sship-note", textContent: "AI check failed: " + r.aiError }));
  } else {
    const set = $make("a", { href: "#", textContent: "Turn on the free AI-image check in settings" });
    set.onclick = (e) => { stop(e); chrome.runtime.sendMessage({ type: "settings" }); };
    panel.append(set);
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

  const imageUrl = await getPhoto();
  if (pillFor !== key) return;
  if (!imageUrl) { pill.replaceChildren($make("span", { className: "sship-badge", textContent: "Couldn't find the listing photo" })); return; }
  let r = await chrome.runtime.sendMessage({ type: "check", listing: key, imageUrl });
  if (pillFor !== key) return;
  if (hideHost && r.matches) r = { ...r, matches: r.matches.filter((m) => !sameSite(m.url, hideHost)) };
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

