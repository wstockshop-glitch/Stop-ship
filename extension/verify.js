// Pixel check: confirms two photos are the same picture (allowing for
// resizing, recompression, small brightness changes, watermarks and a
// centred crop) before Stop-ship calls anything dropshipped.
//
// Uses a 256-bit gradient fingerprint ("difference hash") of each photo.
// Same picture: only a few bits differ. Different pictures: around half do.

const HASH_W = 17, HASH_H = 16;
const SAME_PHOTO_MAX_DIFF = 40; // of 256 bits. Tests: same photo resized/recompressed/watermarked <= 37, different photos >= 54

async function loadBitmap(url) {
  const res = await fetch(url, { credentials: "omit" });
  if (!res.ok) throw new Error("photo " + res.status);
  return createImageBitmap(await res.blob());
}

// Fingerprint of the photo, centre-cropped to the given width/height ratio.
function fingerprint(bmp, ratio) {
  let sw = bmp.width, sh = bmp.height;
  if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
  const sx = (bmp.width - sw) / 2, sy = (bmp.height - sh) / 2;
  // Shrink in steps with smoothing, so fine texture and JPEG noise average out.
  const mid = new OffscreenCanvas(HASH_W * 8, HASH_H * 8);
  const mctx = mid.getContext("2d");
  mctx.imageSmoothingQuality = "high";
  mctx.fillStyle = "#fff";
  mctx.fillRect(0, 0, mid.width, mid.height);
  mctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, mid.width, mid.height);
  const canvas = new OffscreenCanvas(HASH_W, HASH_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "blur(1px)";
  ctx.drawImage(mid, 0, 0, HASH_W, HASH_H);
  ctx.filter = "none";
  const px = ctx.getImageData(0, 0, HASH_W, HASH_H).data;
  const g = [];
  for (let i = 0; i < px.length; i += 4) g.push(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114);
  const bits = new Uint8Array(256);
  let edges = 0;
  for (let y = 0; y < HASH_H; y++) {
    for (let x = 0; x < HASH_W - 1; x++) {
      const d = g[y * HASH_W + x] - g[y * HASH_W + x + 1];
      bits[y * 16 + x] = d > 0 ? 1 : 0;
      if (Math.abs(d) > 1) edges++;
    }
  }
  return { bits, edges };
}

// Number of differing bits (0..256) between two photos, after cropping the
// wider one to the narrower one's shape. null if a photo is nearly blank.
function photoDiff(a, b) {
  const ratio = Math.min(a.width / a.height, b.width / b.height);
  const fa = fingerprint(a, ratio), fb = fingerprint(b, ratio);
  if (fa.edges < 20 || fb.edges < 20) return null;
  let d = 0;
  for (let i = 0; i < 256; i++) if (fa.bits[i] !== fb.bits[i]) d++;
  return d;
}

// true = same photo, false = different, null = can't tell
function samePhoto(a, b) {
  const d = photoDiff(a, b);
  return d == null ? null : d <= SAME_PHOTO_MAX_DIFF;
}
