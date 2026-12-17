# Stop-ship

General-purpose dropship detector (`https://github.com/wstockshop-glitch/Stop-ship`) that checks whether a product listing is being resold from mass-seller / wholesale marketplaces (AliExpress, Temu, DHgate, Alibaba, 1688, Shein, Wish, CJdropshipping, etc.) at a markup. Works for any online listing or product image, not just Depop.

## Repo Layout & Work Split

- `backend/`: Reverse image search and dropship detection REST API (Python / FastAPI).
- `app/`: Web app UI for uploading images or pasting URLs.
- `extension/`: Chrome extension for checking product listings while browsing.

Workflow rules:
- Never push directly to the default branch. Work on a branch and open a PR for human review.
- Pull the latest changes before starting a new task.
- Keep backend changes in `backend/` and UI/extension changes in `app/` and `extension/`.

## Running the Backend Locally

Requirements: Python 3.11+

```bash
cd backend
pip install -r requirements.txt
cp .env.example .env
uvicorn detector_api.main:app --reload --port 8000
```

Interactive OpenAPI docs are available at `http://localhost:8000/docs`.

Run tests:

```bash
cd backend
pytest
```

## Live Search Configuration

`/api/v1/analyze/mock` and `/api/check/mock` work out of the box with no API keys.

For live reverse image search on `/api/v1/analyze` and `/api/check`, set `SERPAPI_API_KEY` in `backend/.env` (uses SerpAPI Google Lens).

Because Google Lens requires a publicly reachable image URL, uploading local image files to live search endpoints also requires one of:
- `IMGBB_API_KEY`: uploads the image temporarily to imgbb (auto-expires after 10 minutes), OR
- `PUBLIC_BASE_URL`: public URL of this backend (serves uploaded bytes briefly at `/api/v1/temp-image/{token}` with a 5-minute TTL).

Passing `image_url` / `imageUrl` directly only needs `SERPAPI_API_KEY`.

## API Contract

Base URL (local): `http://localhost:8000`

### `GET /health`

Check server status and whether live search is configured.

Response (`200 OK`):

```json
{
  "status": "ok",
  "provider": "serpapi",
  "live_search_configured": true
}
```

### `POST /api/check` and `POST /api/check/mock` (Web App & Extension Endpoint)

Matches the contract used by `app/api.js` and `extension/api.js`. Accepts either:
- `multipart/form-data` with an `image` file (JPEG, PNG, WebP, or GIF, up to 10MB), OR
- `application/json` with `{ "imageUrl": "https://...", "title": "...", "price": 45.0, "pageUrl": "https://..." }`.

Response (`200 OK`):

```json
{
  "verdict": "likely",
  "confidence": 1.0,
  "reasons": [
    "Found 3 matches on wholesale marketplaces (AliExpress, DHgate, Temu).",
    "Matched across 3 different wholesale platforms.",
    "Listing price (USD 45.00) is 5.3x the lowest wholesale price (USD 8.49)."
  ],
  "listingPrice": 45.0,
  "matches": [
    {
      "marketplace": "AliExpress",
      "title": "Y2K Washed Zip Up Hoodie Streetwear Oversized",
      "price": 8.49,
      "currency": "USD",
      "url": "https://www.aliexpress.com/item/1005000000001.html",
      "image": "https://placehold.co/300x300?text=AliExpress+1",
      "similarity": null
    }
  ]
}
```

### `POST /api/v1/analyze` and `POST /api/v1/analyze/mock` (Detailed Endpoint)

Full analysis endpoint with separated `wholesale_matches`, `other_matches`, `price_comparison`, and `meta`. Accepts either `application/json` or `multipart/form-data`.

#### Option A: `application/json`

```json
{
  "image_url": "https://example.com/product.jpg",
  "listing_price": 45.0,
  "listing_currency": "USD",
  "listing_url": "https://example.com/listing/123",
  "listing_title": "Vintage Y2K Zip Hoodie"
}
```

#### Option B: `multipart/form-data`

Form fields:
- `image` (file, optional if `image_url` is set): JPEG, PNG, WebP, or GIF, up to 10MB.
- `image_url` (string, optional if `image` is set): Public `http://` or `https://` image URL.
- `listing_price` (number, optional)
- `listing_currency` (string, optional, default `"USD"`)
- `listing_url` (string, optional)
- `listing_title` (string, optional)

Mock endpoints accept `?scenario=likely|possible|unlikely` (default `likely`).

#### Response Schema (`200 OK`)

```json
{
  "verdict": "likely_dropship",
  "score": 100,
  "summary": "Likely dropshipped. Found 3 matches on AliExpress, DHgate, Temu starting at USD 8.49.",
  "reasons": [
    "Found 3 matches on wholesale marketplaces (AliExpress, DHgate, Temu).",
    "Matched across 3 different wholesale platforms.",
    "Listing price (USD 45.00) is 5.3x the lowest wholesale price (USD 8.49)."
  ],
  "price_comparison": {
    "listing_price": 45.0,
    "listing_currency": "USD",
    "lowest_wholesale_price": 8.49,
    "wholesale_currency": "USD",
    "markup_ratio": 5.3,
    "estimated_overpay": 36.51
  },
  "wholesale_matches": [
    {
      "title": "Y2K Washed Zip Up Hoodie Streetwear Oversized",
      "url": "https://www.aliexpress.com/item/1005000000001.html",
      "source": "aliexpress.com",
      "marketplace": "AliExpress",
      "is_wholesale": true,
      "price": 8.49,
      "currency": "USD",
      "thumbnail_url": "https://placehold.co/300x300?text=AliExpress+1"
    }
  ],
  "other_matches": [],
  "meta": {
    "provider": "mock",
    "is_mock": true,
    "total_matches": 4,
    "wholesale_match_count": 3
  }
}
```

Verdict thresholds:
- `likely_dropship` (`likely`): `score >= 65`
- `possibly_dropship` (`possible`): `35 <= score < 65`
- `unlikely_dropship` (`unlikely`): `score < 35`

### Error Responses

All errors return `{"detail": "..."}`:
- `400 Bad Request`: Missing image/URL, invalid URL, unsupported image type, or invalid price.
- `413 Payload Too Large`: Request body or uploaded image exceeds size limit.
- `502 Bad Gateway`: Upstream reverse image search provider error.
- `503 Service Unavailable`: Live search requested without `SERPAPI_API_KEY` (or file upload without `IMGBB_API_KEY` / `PUBLIC_BASE_URL`).
