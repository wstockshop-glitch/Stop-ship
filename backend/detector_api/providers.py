import base64
import secrets
import time
from dataclasses import dataclass

import httpx

from detector_api.config import Settings
from detector_api.detector import normalize_currency
from detector_api.models import VisualMatch


class ProviderConfigError(RuntimeError):
    """Raised when live search is requested without required configuration."""


class ProviderRequestError(RuntimeError):
    """Raised when an upstream reverse image search request fails."""


@dataclass
class _StoredImage:
    data: bytes
    content_type: str
    expires_at: float


class TempImageStore:
    """Short-lived in-memory image store used when PUBLIC_BASE_URL is configured."""

    def __init__(self, ttl_seconds: int = 300, max_items: int = 100) -> None:
        self._ttl = ttl_seconds
        self._max_items = max_items
        self._items: dict[str, _StoredImage] = {}

    def put(self, data: bytes, content_type: str) -> str:
        self._prune()
        if len(self._items) >= self._max_items:
            oldest_key = next(iter(self._items))
            self._items.pop(oldest_key, None)
        token = secrets.token_urlsafe(18)
        self._items[token] = _StoredImage(
            data=data,
            content_type=content_type,
            expires_at=time.monotonic() + self._ttl,
        )
        return token

    def get(self, token: str) -> tuple[bytes, str] | None:
        self._prune()
        item = self._items.get(token)
        if not item:
            return None
        return item.data, item.content_type

    def _prune(self) -> None:
        now = time.monotonic()
        expired = [k for k, v in self._items.items() if v.expires_at <= now]
        for k in expired:
            self._items.pop(k, None)


async def resolve_public_image_url(
    *,
    image_url: str | None,
    image_bytes: bytes | None,
    image_content_type: str | None,
    settings: Settings,
    temp_store: TempImageStore,
) -> str:
    if image_url:
        return image_url

    if not image_bytes:
        raise ValueError("Provide either image_url or an uploaded image file.")

    if settings.imgbb_api_key:
        encoded = base64.b64encode(image_bytes).decode("ascii")
        async with httpx.AsyncClient(timeout=settings.http_timeout_seconds) as client:
            resp = await client.post(
                "https://api.imgbb.com/1/upload",
                params={"key": settings.imgbb_api_key, "expiration": 600},
                data={"image": encoded},
            )
        if resp.status_code >= 400:
            raise ProviderRequestError(f"Failed to upload temporary image to imgbb ({resp.status_code}).")
        payload = resp.json()
        hosted_url = payload.get("data", {}).get("url")
        if not hosted_url:
            raise ProviderRequestError("imgbb did not return an image URL.")
        return hosted_url

    if settings.public_base_url:
        token = temp_store.put(image_bytes, image_content_type or "image/jpeg")
        return f"{settings.public_base_url}/api/v1/temp-image/{token}"

    raise ProviderConfigError(
        "Uploading local image files for live search requires IMGBB_API_KEY or PUBLIC_BASE_URL. "
        "Pass image_url instead, or use /api/v1/analyze/mock for testing."
    )


async def search_with_serpapi(image_url: str, settings: Settings) -> list[VisualMatch]:
    if not settings.serpapi_api_key:
        raise ProviderConfigError(
            "SERPAPI_API_KEY is not set. Set SERPAPI_API_KEY for live searches, "
            "or use /api/v1/analyze/mock for mock responses."
        )

    params = {
        "engine": "google_lens",
        "url": image_url,
        "api_key": settings.serpapi_api_key,
    }
    try:
        async with httpx.AsyncClient(timeout=settings.http_timeout_seconds) as client:
            resp = await client.get("https://serpapi.com/search.json", params=params)
    except httpx.HTTPError as exc:
        raise ProviderRequestError(f"SerpAPI request failed: {exc}") from exc

    if resp.status_code >= 400:
        raise ProviderRequestError(f"SerpAPI returned HTTP {resp.status_code}.")

    data = resp.json()
    if "error" in data:
        raise ProviderRequestError(f"SerpAPI error: {data['error']}")

    matches: list[VisualMatch] = []
    for item in data.get("visual_matches", []):
        link = item.get("link")
        if not link:
            continue
        price_obj = item.get("price") or {}
        extracted_price = price_obj.get("extracted_value")
        price_value = float(extracted_price) if isinstance(extracted_price, (int, float)) else None
        currency = normalize_currency(price_obj.get("currency"))

        matches.append(
            VisualMatch(
                title=item.get("title") or "Untitled listing",
                url=link,
                source=item.get("source") or "",
                price=price_value,
                currency=currency,
                thumbnail_url=item.get("thumbnail"),
            )
        )
    return matches


def get_mock_matches(scenario: str = "likely") -> list[VisualMatch]:
    if scenario == "unlikely":
        return [
            VisualMatch(
                title="Handmade Ceramic Mug Small Batch Studio",
                url="https://www.etsy.com/listing/123456789/handmade-ceramic-mug",
                source="etsy.com",
                price=32.00,
                currency="USD",
                thumbnail_url="https://placehold.co/300x300?text=Etsy+Match",
            ),
            VisualMatch(
                title="Local Pottery Workshop Feature",
                url="https://example.com/blog/pottery-feature",
                source="example.com",
                price=None,
                currency=None,
                thumbnail_url="https://placehold.co/300x300?text=Blog+Match",
            ),
        ]

    if scenario == "possible":
        return [
            VisualMatch(
                title="Minimalist Silver Chain Necklace Unisex",
                url="https://www.aliexpress.com/item/1005000000099.html",
                source="aliexpress.com",
                price=11.50,
                currency="USD",
                thumbnail_url="https://placehold.co/300x300?text=AliExpress",
            ),
            VisualMatch(
                title="Sterling Chain Jewelry Boutique Listing",
                url="https://example-boutique.com/products/silver-chain",
                source="example-boutique.com",
                price=29.00,
                currency="USD",
                thumbnail_url="https://placehold.co/300x300?text=Boutique",
            ),
        ]

    return [
        VisualMatch(
            title="Y2K Washed Zip Up Hoodie Streetwear Oversized",
            url="https://www.aliexpress.com/item/1005000000001.html",
            source="aliexpress.com",
            price=8.49,
            currency="USD",
            thumbnail_url="https://placehold.co/300x300?text=AliExpress+1",
        ),
        VisualMatch(
            title="Retro Graphic Zip Jacket Casual Fleece",
            url="https://www.temu.com/goods.html?goods_id=6010990000001",
            source="temu.com",
            price=9.99,
            currency="USD",
            thumbnail_url="https://placehold.co/300x300?text=Temu",
        ),
        VisualMatch(
            title="Bulk Streetwear Zip Hoodie Wholesale Factory",
            url="https://www.dhgate.com/product/y2k-zip-hoodie/900000001.html",
            source="dhgate.com",
            price=11.20,
            currency="USD",
            thumbnail_url="https://placehold.co/300x300?text=DHgate",
        ),
        VisualMatch(
            title="Vintage Style Streetwear Hoodie Resale",
            url="https://example-store.com/products/vintage-hoodie",
            source="example-store.com",
            price=48.00,
            currency="USD",
            thumbnail_url="https://placehold.co/300x300?text=Store",
        ),
    ]
