# Stop-ship Chrome extension

Open a Depop listing, or a product page on any other online shop, and Stop-ship checks its main photo automatically:

- **Red "Dropshipped · AliExpress"**: shown only when Google finds a supplier product page (AliExpress, Temu, Alibaba, 1688, DHgate, SHEIN, Wish, Amazon, Banggood, Made-in-China, CJdropshipping, Taobao) with the exact same photo. Click it to open that exact listing. The **i** button shows every match, with the Depop photo and the supplier photo side by side.
- **Purple "AI image · 97%"**: the photo looks AI-generated (Sightengine detector, flagged only at 90% or more).
- **Green "No supplier match"**: checked, and no supplier listing uses that photo.

On other websites it works on any single-product page that has standard product markup, which is most shops (Shopify, WooCommerce, Etsy, eBay, Amazon and more). It stays quiet on category pages and non-shop pages, skips wholesale sites like AliExpress and Temu themselves, and ignores matches from the same website you're on. You can turn other websites off in settings.

Listings you've checked keep their badge in the Depop feed. Settings has an option to check feed listings as you scroll too.

## Install

1. Download `stop-ship-extension.zip`, right-click it and choose **Extract All**. You get a `stop-ship-extension` folder.
2. In Chrome, go to `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `stop-ship-extension` folder.
4. The settings page opens. Paste your Google Cloud Vision key (and optionally the free Sightengine keys) and click **Save**. Steps for getting them are on that page. Clicking the Stop-ship toolbar icon opens settings again.

## Cost

- Google Cloud Vision: first 1,000 checks a month free, then $3.50 per 1,000.
- Sightengine (AI check): free plan, 2,000 checks a month.
- Each listing is checked once and remembered. A daily limit (default 100) protects your bill.

## How reliable it is

- "Dropshipped" is shown only with a real supplier listing link, so it's rarely wrong. It can miss items when the seller took their own photo of a dropshipped item, or when the supplier page isn't indexed by Google.
- AI detection is a probability, not proof. That's why it only flags at 90% or more and shows the score.
