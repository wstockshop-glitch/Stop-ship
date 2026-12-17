# Stop-ship Chrome extension

Open a Depop listing, or a product page on another shop (Amazon, eBay, Etsy, Shopify stores and more), and Stop-ship checks the listing's photos automatically.

- **Red "Dropshipped · AliExpress"** appears only when all of these are true:
  1. Google finds a product page on a dropshipping supplier (AliExpress, Temu, Alibaba, 1688, DHgate, Taobao, SHEIN, ROMWE, Wish, Banggood, LightInTheBox, Joom, Made-in-China, CJdropshipping) with an exact copy of the photo.
  2. Stop-ship downloads the supplier's photo and confirms, pixel by pixel, that it's the same picture.
  3. The photo isn't also on the brand's own site (that would mean it's the brand's official photo, which honest resellers use too).
  Click it to open that exact supplier listing.
- **Amber "Brand photo · also on AliExpress"**: the same photo is on a supplier site, but also on the brand's own site. Not flagged as dropshipped.
- **Amber "Possible match"**: Google found a copy, but the supplier's photo couldn't be loaded to confirm it. Check the link.
- **Grey "Same photo on Amazon"**: a big retailer, not a dropshipping supplier. Not flagged.
- **Green "No supplier match"**: checked, nothing found. If the first photo finds nothing, the second photo is checked too (setting).
- **Purple "AI image"** (optional, can be turned off): the photo looks AI-generated.
- The **i** button shows every match with both photos side by side.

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

- "Dropshipped" needs a real supplier listing whose photo is confirmed identical, so false flags should be very rare.
- It can't be 100%. It misses dropshipped items when the seller took their own photos, used a heavily edited or cropped supplier photo, or the supplier page isn't in Google's index.
- AI detection is a probability, not proof. That's why it only flags at 90% or more and shows the score.
