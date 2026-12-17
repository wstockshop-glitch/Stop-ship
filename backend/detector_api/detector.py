import re
from urllib.parse import urlparse

from detector_api.models import (
    AnalyzeResponse,
    CheckMatch,
    CheckResponse,
    PriceComparison,
    ResponseMeta,
    ShortVerdict,
    Verdict,
    VisualMatch,
)

# Domain suffix -> canonical marketplace name for mass-seller / wholesale platforms.
WHOLESALE_DOMAINS: dict[str, str] = {
    "aliexpress.com": "AliExpress",
    "aliexpress.us": "AliExpress",
    "aliexpress.ru": "AliExpress",
    "temu.com": "Temu",
    "dhgate.com": "DHgate",
    "alibaba.com": "Alibaba",
    "1688.com": "1688",
    "cjdropshipping.com": "CJdropshipping",
    "banggood.com": "Banggood",
    "wish.com": "Wish",
    "shein.com": "Shein",
    "romwe.com": "Romwe",
    "lightinthebox.com": "LightInTheBox",
    "gearbest.com": "GearBest",
    "made-in-china.com": "Made-in-China",
    "globalsources.com": "Global Sources",
    "taobao.com": "Taobao",
    "tmall.com": "Tmall",
    "pandabuy.com": "Pandabuy",
}

_MARKETPLACE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b" + re.escape(name.lower()) + r"\b"), name)
    for name in sorted(set(WHOLESALE_DOMAINS.values()))
]

CURRENCY_SYMBOLS: dict[str, str] = {
    "$": "USD",
    "US$": "USD",
    "USD": "USD",
    "€": "EUR",
    "EUR": "EUR",
    "£": "GBP",
    "GBP": "GBP",
    "CN¥": "CNY",
    "CNY": "CNY",
    "JP¥": "JPY",
    "JPY": "JPY",
    "CA$": "CAD",
    "CAD": "CAD",
    "A$": "AUD",
    "AUD": "AUD",
}


def normalize_currency(raw: str | None) -> str | None:
    if not raw:
        return None
    stripped = raw.strip()
    if not stripped:
        return None
    upper = stripped.upper()
    if upper in CURRENCY_SYMBOLS:
        return CURRENCY_SYMBOLS[upper]
    if stripped in CURRENCY_SYMBOLS:
        return CURRENCY_SYMBOLS[stripped]
    if len(upper) == 3 and upper.isalpha():
        return upper
    return None


def extract_domain(url: str) -> str:
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""
    for prefix in ("www.", "m.", "us.", "uk.", "shop."):
        if host.startswith(prefix):
            host = host[len(prefix):]
    return host


def identify_wholesale_marketplace(url: str, source: str = "") -> str | None:
    domain = extract_domain(url)
    for suffix, name in WHOLESALE_DOMAINS.items():
        if domain == suffix or domain.endswith("." + suffix):
            return name

    source_lower = source.lower()
    for pattern, name in _MARKETPLACE_PATTERNS:
        if pattern.search(source_lower):
            return name
    return None


def classify_match(match: VisualMatch) -> VisualMatch:
    marketplace = match.marketplace or identify_wholesale_marketplace(match.url, match.source)
    return match.model_copy(
        update={
            "marketplace": marketplace,
            "is_wholesale": marketplace is not None,
            "currency": normalize_currency(match.currency),
        }
    )


def build_analysis(
    raw_matches: list[VisualMatch],
    *,
    provider: str,
    is_mock: bool,
    listing_price: float | None = None,
    listing_currency: str = "USD",
) -> AnalyzeResponse:
    norm_listing_currency = normalize_currency(listing_currency) or "USD"
    classified = [classify_match(m) for m in raw_matches]

    wholesale_matches = [m for m in classified if m.is_wholesale]
    other_matches = [m for m in classified if not m.is_wholesale]

    wholesale_matches.sort(key=lambda m: (m.price is None, m.price or 0.0))

    priced_wholesale = [m for m in wholesale_matches if m.price is not None and m.price > 0]
    same_currency_wholesale = [
        m for m in priced_wholesale if m.currency == norm_listing_currency
    ]

    lowest_match: VisualMatch | None = None
    if same_currency_wholesale:
        lowest_match = min(same_currency_wholesale, key=lambda m: m.price or 0.0)
    else:
        known_currencies = {m.currency for m in priced_wholesale if m.currency}
        if len(known_currencies) == 1:
            single_currency = next(iter(known_currencies))
            same_known = [m for m in priced_wholesale if m.currency == single_currency]
            lowest_match = min(same_known, key=lambda m: m.price or 0.0)

    lowest_price = lowest_match.price if lowest_match else None
    wholesale_currency = lowest_match.currency if lowest_match else None

    markup_ratio: float | None = None
    estimated_overpay: float | None = None
    if (
        listing_price is not None
        and listing_price > 0
        and lowest_price is not None
        and lowest_price > 0
        and wholesale_currency == norm_listing_currency
    ):
        markup_ratio = round(listing_price / lowest_price, 2)
        estimated_overpay = round(max(listing_price - lowest_price, 0.0), 2)

    score = 0
    reasons: list[str] = []

    wholesale_count = len(wholesale_matches)
    distinct_marketplaces = sorted(
        {m.marketplace for m in wholesale_matches if m.marketplace}
    )

    if wholesale_count == 1:
        score += 45
    elif wholesale_count == 2:
        score += 60
    elif wholesale_count >= 3:
        score += 70

    if wholesale_count > 0:
        market_list = ", ".join(distinct_marketplaces)
        noun = "match" if wholesale_count == 1 else "matches"
        reasons.append(f"Found {wholesale_count} {noun} on wholesale marketplaces ({market_list}).")

    if len(distinct_marketplaces) >= 2:
        score += 10
        reasons.append(
            f"Matched across {len(distinct_marketplaces)} different wholesale platforms."
        )

    if markup_ratio is not None and lowest_price is not None and listing_price is not None:
        if markup_ratio >= 2.5:
            score += 20
            reasons.append(
                f"Listing price ({norm_listing_currency} {listing_price:.2f}) is "
                f"{markup_ratio}x the lowest wholesale price ({wholesale_currency} {lowest_price:.2f})."
            )
        elif markup_ratio >= 1.5:
            score += 10
            reasons.append(
                f"Listing price ({norm_listing_currency} {listing_price:.2f}) is "
                f"{markup_ratio}x the lowest wholesale price ({wholesale_currency} {lowest_price:.2f})."
            )
        elif markup_ratio < 1.1:
            score -= 10
            reasons.append(
                f"Listing price ({norm_listing_currency} {listing_price:.2f}) is close to "
                f"the wholesale price ({wholesale_currency} {lowest_price:.2f})."
            )

    if wholesale_count == 0:
        reasons.append("No matching listings found on known wholesale marketplaces.")

    score = max(0, min(100, score))

    if score >= 65:
        verdict: Verdict = "likely_dropship"
    elif score >= 35:
        verdict = "possibly_dropship"
    else:
        verdict = "unlikely_dropship"

    summary = _build_summary(
        verdict=verdict,
        wholesale_count=wholesale_count,
        marketplaces=distinct_marketplaces,
        lowest_price=lowest_price,
        wholesale_currency=wholesale_currency,
    )

    return AnalyzeResponse(
        verdict=verdict,
        score=score,
        summary=summary,
        reasons=reasons,
        price_comparison=PriceComparison(
            listing_price=listing_price,
            listing_currency=norm_listing_currency,
            lowest_wholesale_price=lowest_price,
            wholesale_currency=wholesale_currency,
            markup_ratio=markup_ratio,
            estimated_overpay=estimated_overpay,
        ),
        wholesale_matches=wholesale_matches,
        other_matches=other_matches,
        meta=ResponseMeta(
            provider=provider,
            is_mock=is_mock,
            total_matches=len(classified),
            wholesale_match_count=wholesale_count,
        ),
    )


def to_check_response(analysis: AnalyzeResponse) -> CheckResponse:
    verdict_map: dict[Verdict, ShortVerdict] = {
        "likely_dropship": "likely",
        "possibly_dropship": "possible",
        "unlikely_dropship": "unlikely",
    }
    short_verdict = verdict_map[analysis.verdict]
    if short_verdict == "unlikely":
        confidence = round(max(0.5, (100 - analysis.score) / 100.0), 2)
    else:
        confidence = round(analysis.score / 100.0, 2)

    all_matches = analysis.wholesale_matches + analysis.other_matches
    check_matches = [
        CheckMatch(
            marketplace=m.marketplace or m.source or extract_domain(m.url) or "Unknown",
            title=m.title,
            price=m.price,
            currency=m.currency,
            url=m.url,
            image=m.thumbnail_url,
            similarity=None,
        )
        for m in all_matches
    ]

    return CheckResponse(
        verdict=short_verdict,
        confidence=confidence,
        reasons=analysis.reasons,
        listingPrice=analysis.price_comparison.listing_price,
        matches=check_matches,
    )


def _build_summary(
    *,
    verdict: Verdict,
    wholesale_count: int,
    marketplaces: list[str],
    lowest_price: float | None,
    wholesale_currency: str | None,
) -> str:
    if verdict == "likely_dropship":
        prefix = "Likely dropshipped."
    elif verdict == "possibly_dropship":
        prefix = "Possibly dropshipped."
    else:
        prefix = "Unlikely to be dropshipped."

    if wholesale_count == 0:
        return f"{prefix} No matches found on major wholesale marketplaces."

    market_list = ", ".join(marketplaces)
    noun = "match" if wholesale_count == 1 else "matches"
    if lowest_price is not None and wholesale_currency:
        return (
            f"{prefix} Found {wholesale_count} {noun} on {market_list} "
            f"starting at {wholesale_currency} {lowest_price:.2f}."
        )
    return f"{prefix} Found {wholesale_count} {noun} on {market_list}."
