# Stop-ship Chrome extension

## Install

1. Download `stop-ship-extension.zip`, right-click it and choose **Extract All**. You get a `stop-ship-extension` folder.
2. In Chrome, go to `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `stop-ship-extension` folder.
4. A settings tab opens. Paste your Google Cloud Vision API key (steps are on that page) and click Save.
5. Open depop.com and scroll.

To update later: unzip the new version over the old folder, then click the reload arrow on the Stop-ship card in `chrome://extensions`.

## What it does

Each Depop listing photo is searched with Google Cloud Vision web detection. A listing is flagged **only** when a supplier **product page** (AliExpress, Temu, Alibaba, 1688, DHgate, SHEIN, Wish, Amazon, Banggood, Made-in-China, CJdropshipping) contains a full, exact copy of the same photo.

- Red **"Dropshipped · AliExpress"**: click it to see the exact supplier listing(s), with the Depop photo and the supplier photo side by side. Click a row to open that listing.
- Green **"No supplier match"**: no supplier page with that exact photo was found.

The toolbar popup does the same check for the main photo on any product page.

## Cost

Google Cloud Vision gives 1,000 checks a month free, then charges $3.50 per 1,000. Each listing is checked once and remembered. A daily limit (default 200) in settings stops scrolling from running up a bill.
