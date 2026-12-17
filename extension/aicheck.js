// AI-generated photo check with Sightengine's "genai" model (free plan:
// 2,000 checks a month). Returns the probability (0..1) that the photo was
// made by an AI image generator.
async function aiScore(imageUrl, user, secret) {
  const q = new URLSearchParams({ url: imageUrl, models: "genai", api_user: user, api_secret: secret });
  const res = await fetch("https://api.sightengine.com/1.0/check.json?" + q);
  const body = await res.json().catch(() => ({}));
  if (body.status !== "success") {
    const msg = (body.error && body.error.message) || "AI check failed (" + res.status + ")";
    throw new Error(/credentials|api_user|secret/i.test(msg) ? "Your Sightengine keys aren't valid. Check them in Stop-ship settings." : msg);
  }
  return body.type && typeof body.type.ai_generated === "number" ? body.type.ai_generated : null;
}
