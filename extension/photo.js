// Photo check shared by background.js and depop.js.
// Samples the outer frame of the photo. Stock photos from suppliers almost
// always have a clean white or flat background; seller photos show floors,
// beds, mirrors and rooms.
async function photoStats(url) {
  const blob = await (await fetch(url)).blob();
  return frameStats(await createImageBitmap(blob));
}

// Works on anything drawable: an ImageBitmap or a loaded <img>.
function frameStats(bmp) {
  const size = 64;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0, size, size);
  const px = ctx.getImageData(0, 0, size, size).data;

  const band = 6;
  let total = 0, light = 0;
  const samples = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (x >= band && x < size - band && y >= band && y < size - band) continue;
      const i = (y * size + x) * 4;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      total++;
      if (r > 225 && g > 225 && b > 225 && Math.max(r, g, b) - Math.min(r, g, b) < 18) light++;
      const lum = (r + g + b) / 3;
      samples.push(lum);
    }
  }
  const mean = samples.reduce((a, v) => a + v, 0) / samples.length;
  const spread = Math.sqrt(samples.reduce((a, v) => a + (v - mean) ** 2, 0) / samples.length);
  return {
    hash: dHash(bmp),
    whiteBorder: light / total,      // share of the frame that is near-white
    borderSpread: spread,            // low = flat, even background
    borderBrightness: mean,
  };
}

// Difference hash: a 64-bit fingerprint that stays the same when a photo is
// resized or recompressed, so the same supplier photo matches across listings.
// Returns null for near-blank images, which would match each other falsely.
function dHash(bmp) {
  const canvas = new OffscreenCanvas(9, 8);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0, 9, 8);
  const px = ctx.getImageData(0, 0, 9, 8).data;
  const g = [];
  for (let i = 0; i < px.length; i += 4) g.push(px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11);
  let bits = "", changes = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const d = g[y * 9 + x] - g[y * 9 + x + 1];
      bits += d > 0 ? "1" : "0";
      if (Math.abs(d) > 4) changes++;
    }
  }
  return changes < 6 ? null : bits;
}

function hashDistance(a, b) {
  let d = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i]) d++;
  return d;
}
