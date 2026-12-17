from detector_api.detector import (
    build_analysis,
    extract_domain,
    identify_wholesale_marketplace,
    normalize_currency,
    to_check_response,
)
from detector_api.models import VisualMatch


def test_extract_domain_strips_common_prefixes():
    assert extract_domain("https://www.aliexpress.com/item/123.html") == "aliexpress.com"
    assert extract_domain("https://m.temu.com/goods.html") == "temu.com"
    assert extract_domain("https://us.shein.com/product/123") == "shein.com"


def test_identify_wholesale_marketplace():
    assert identify_wholesale_marketplace("https://www.aliexpress.us/item/1.html") == "AliExpress"
    assert identify_wholesale_marketplace("https://shop.temu.com/item") == "Temu"
    assert identify_wholesale_marketplace("https://www.dhgate.com/product/1") == "DHgate"
    assert identify_wholesale_marketplace("https://www.etsy.com/listing/1") is None
    assert (
        identify_wholesale_marketplace(
            "https://wishbonedesign.example.com/item/1",
            source="Wishbone Design Studio",
        )
        is None
    )


def test_normalize_currency():
    assert normalize_currency("$") == "USD"
    assert normalize_currency("€") == "EUR"
    assert normalize_currency("gbp") == "GBP"
    assert normalize_currency("CN¥") == "CNY"
    assert normalize_currency("¥") is None
    assert normalize_currency(None) is None


def test_build_analysis_likely_dropship_with_markup():
    matches = [
        VisualMatch(
            title="Zip Hoodie",
            url="https://www.aliexpress.com/item/1.html",
            source="aliexpress.com",
            price=10.0,
            currency="$",
        ),
        VisualMatch(
            title="Zip Hoodie",
            url="https://www.temu.com/goods/2",
            source="temu.com",
            price=12.0,
            currency="USD",
        ),
        VisualMatch(
            title="Zip Hoodie",
            url="https://www.dhgate.com/product/3",
            source="dhgate.com",
            price=14.0,
            currency="USD",
        ),
    ]

    result = build_analysis(
        matches,
        provider="serpapi",
        is_mock=False,
        listing_price=40.0,
        listing_currency="USD",
    )

    assert result.verdict == "likely_dropship"
    assert result.score == 100
    assert result.price_comparison.lowest_wholesale_price == 10.0
    assert result.price_comparison.markup_ratio == 4.0
    assert result.price_comparison.estimated_overpay == 30.0
    assert result.meta.wholesale_match_count == 3


def test_build_analysis_avoids_currency_guessing_and_cross_currency_minimum():
    mixed_foreign = [
        VisualMatch(
            title="Hoodie EUR",
            url="https://www.aliexpress.com/item/1.html",
            source="aliexpress.com",
            price=15.0,
            currency="EUR",
        ),
        VisualMatch(
            title="Hoodie JPY",
            url="https://www.temu.com/goods/2",
            source="temu.com",
            price=1500.0,
            currency="JPY",
        ),
        VisualMatch(
            title="Hoodie Unknown",
            url="https://www.dhgate.com/product/3",
            source="dhgate.com",
            price=5.0,
            currency=None,
        ),
    ]

    result = build_analysis(
        mixed_foreign,
        provider="serpapi",
        is_mock=False,
        listing_price=40.0,
        listing_currency="USD",
    )

    assert result.price_comparison.lowest_wholesale_price is None
    assert result.price_comparison.wholesale_currency is None
    assert result.price_comparison.markup_ratio is None


def test_build_analysis_unlikely_when_no_wholesale_matches():
    matches = [
        VisualMatch(
            title="Handmade Pottery",
            url="https://www.etsy.com/listing/999",
            source="etsy.com",
            price=35.0,
            currency="USD",
        )
    ]

    result = build_analysis(
        matches,
        provider="serpapi",
        is_mock=False,
        listing_price=38.0,
        listing_currency="USD",
    )

    assert result.verdict == "unlikely_dropship"
    assert result.score == 0
    assert len(result.wholesale_matches) == 0
    assert len(result.other_matches) == 1
    assert result.price_comparison.lowest_wholesale_price is None


def test_build_analysis_possible_single_match_without_price():
    matches = [
        VisualMatch(
            title="Generic Lamp",
            url="https://www.aliexpress.com/item/42.html",
            source="aliexpress.com",
            price=9.5,
            currency="USD",
        )
    ]

    result = build_analysis(matches, provider="serpapi", is_mock=False)

    assert result.verdict == "possibly_dropship"
    assert result.score == 45
    assert result.price_comparison.markup_ratio is None

    check = to_check_response(result)
    assert check.verdict == "possible"
    assert check.confidence == 0.45
    assert len(check.matches) == 1
    assert check.matches[0].marketplace == "AliExpress"
