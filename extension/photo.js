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
  let total = 0, light = 0, sum = [0, 0, 0], sumSq = 0;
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
      sum[0] += r; sum[1] += g; sum[2] += b;
    }
  }
  const mean = samples.reduce((a, v) => a + v, 0) / samples.length;
  const spread = Math.sqrt(samples.reduce((a, v) => a + (v - mean) ** 2, 0) / samples.length);
  return {
    whiteBorder: light / total,      // share of the frame that is near-white
    borderSpread: spread,            // low = flat, even background
    borderBrightness: mean,
  };
}
