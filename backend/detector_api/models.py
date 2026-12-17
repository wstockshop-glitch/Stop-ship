from typing import Literal
from pydantic import BaseModel, Field

Verdict = Literal["likely_dropship", "possibly_dropship", "unlikely_dropship"]
ShortVerdict = Literal["likely", "possible", "unlikely"]


class AnalyzeJsonRequest(BaseModel):
    image_url: str | None = Field(default=None, description="Public HTTP(S) URL of the product image.")
    listing_price: float | None = Field(default=None, ge=0, description="Price shown on the listing.")
    listing_currency: str = Field(default="USD", description="3-letter currency code for listing_price.")
    listing_url: str | None = Field(default=None, description="Optional URL of the product listing.")
    listing_title: str | None = Field(default=None, description="Optional title of the product listing.")


class CheckJsonRequest(BaseModel):
    imageUrl: str | None = None
    title: str | None = None
    price: float | None = Field(default=None, ge=0)
    currency: str = "USD"
    pageUrl: str | None = None


class VisualMatch(BaseModel):
    title: str
    url: str
    source: str
    marketplace: str | None = None
    is_wholesale: bool = False
    price: float | None = None
    currency: str | None = None
    thumbnail_url: str | None = None


class PriceComparison(BaseModel):
    listing_price: float | None = None
    listing_currency: str = "USD"
    lowest_wholesale_price: float | None = None
    wholesale_currency: str | None = None
    markup_ratio: float | None = None
    estimated_overpay: float | None = None


class ResponseMeta(BaseModel):
    provider: str
    is_mock: bool
    total_matches: int
    wholesale_match_count: int


class AnalyzeResponse(BaseModel):
    verdict: Verdict
    score: int = Field(ge=0, le=100)
    summary: str
    reasons: list[str]
    price_comparison: PriceComparison
    wholesale_matches: list[VisualMatch]
    other_matches: list[VisualMatch]
    meta: ResponseMeta


class CheckMatch(BaseModel):
    marketplace: str
    title: str
    price: float | None = None
    currency: str | None = None
    url: str
    image: str | None = None
    similarity: float | None = None


class CheckResponse(BaseModel):
    verdict: ShortVerdict
    confidence: float = Field(ge=0.0, le=1.0)
    reasons: list[str]
    listingPrice: float | None = None
    matches: list[CheckMatch]


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    provider: str
    live_search_configured: bool
