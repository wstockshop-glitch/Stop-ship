from fastapi.testclient import TestClient

from detector_api.main import create_app
from detector_api.models import VisualMatch


def test_health_endpoint(monkeypatch):
    monkeypatch.delenv("SERPAPI_API_KEY", raising=False)
    client = TestClient(create_app())

    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "provider": "mock",
        "live_search_configured": False,
    }


def test_mock_endpoint_json_and_scenarios():
    client = TestClient(create_app())

    resp_likely = client.post(
        "/api/v1/analyze/mock",
        json={"image_url": "https://example.com/item.jpg", "listing_price": 45.0},
    )
    assert resp_likely.status_code == 200
    data = resp_likely.json()
    assert data["verdict"] == "likely_dropship"
    assert data["meta"]["is_mock"] is True
    assert data["price_comparison"]["markup_ratio"] > 4.0
    assert len(data["wholesale_matches"]) == 3

    resp_possible = client.post("/api/v1/analyze/mock?scenario=possible")
    assert resp_possible.status_code == 200
    assert resp_possible.json()["verdict"] == "possibly_dropship"

    resp_unlikely = client.post("/api/v1/analyze/mock?scenario=unlikely")
    assert resp_unlikely.status_code == 200
    assert resp_unlikely.json()["verdict"] == "unlikely_dropship"


def test_check_mock_matches_app_and_extension_contract():
    client = TestClient(create_app())

    resp = client.post(
        "/api/check/mock",
        json={
            "imageUrl": "https://example.com/item.jpg",
            "title": "Zip Hoodie",
            "price": 45.0,
            "pageUrl": "https://example.com/listing/1",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["verdict"] == "likely"
    assert 0.0 <= body["confidence"] <= 1.0
    assert body["listingPrice"] == 45.0
    assert len(body["matches"]) == 4
    assert body["matches"][0]["marketplace"] == "AliExpress"


def test_mock_endpoint_multipart_file_upload():
    client = TestClient(create_app())

    resp = client.post(
        "/api/v1/analyze/mock",
        files={"image": ("shirt.jpg", b"\xff\xd8\xff\xe0fake-jpeg-bytes", "image/jpeg")},
        data={"listing_price": "30", "listing_currency": "USD"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["verdict"] == "likely_dropship"
    assert body["price_comparison"]["listing_price"] == 30.0


def test_analyze_validation_errors_return_plain_text_detail():
    client = TestClient(create_app())

    resp_missing = client.post("/api/v1/analyze", json={"listing_price": 25.0})
    assert resp_missing.status_code == 400
    assert isinstance(resp_missing.json()["detail"], str)

    resp_bad_scheme = client.post("/api/v1/analyze", json={"image_url": "ftp://example.com/a.jpg"})
    assert resp_bad_scheme.status_code == 400

    resp_hostless = client.post("/api/v1/analyze", json={"image_url": "https:///photo.jpg"})
    assert resp_hostless.status_code == 400

    resp_bad_price = client.post(
        "/api/v1/analyze",
        json={"image_url": "https://example.com/a.jpg", "listing_price": "not-a-number"},
    )
    assert resp_bad_price.status_code == 400
    assert isinstance(resp_bad_price.json()["detail"], str)

    resp_bad_file = client.post(
        "/api/v1/analyze",
        files={"image": ("notes.txt", b"not an image", "text/plain")},
    )
    assert resp_bad_file.status_code == 400


def test_analyze_rejects_oversized_json_body():
    client = TestClient(create_app())
    oversized = '{"image_url": "https://example.com/' + ("a" * 70000) + '"}'
    resp = client.post(
        "/api/v1/analyze/mock",
        content=oversized,
        headers={"Content-Type": "application/json"},
    )
    assert resp.status_code == 413


def test_analyze_returns_503_when_serpapi_unconfigured(monkeypatch):
    monkeypatch.delenv("SERPAPI_API_KEY", raising=False)
    client = TestClient(create_app())

    resp = client.post(
        "/api/v1/analyze",
        json={"image_url": "https://example.com/product.jpg"},
    )
    assert resp.status_code == 503
    assert "SERPAPI_API_KEY" in resp.json()["detail"]


def test_analyze_live_with_mocked_serpapi(monkeypatch):
    monkeypatch.setenv("SERPAPI_API_KEY", "test-key")
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.com")

    captured: dict[str, str] = {}

    async def fake_serpapi(image_url: str, settings):
        captured["image_url"] = image_url
        return [
            VisualMatch(
                title="Cheap Hoodie",
                url="https://www.aliexpress.com/item/100500.html",
                source="aliexpress.com",
                price=9.0,
                currency="USD",
            ),
            VisualMatch(
                title="Cheap Hoodie Temu",
                url="https://www.temu.com/goods/200.html",
                source="temu.com",
                price=10.5,
                currency="USD",
            ),
        ]

    monkeypatch.setattr("detector_api.main.search_with_serpapi", fake_serpapi)

    app = create_app()
    client = TestClient(app)

    resp = client.post(
        "/api/v1/analyze",
        files={"image": ("hoodie.png", b"\x89PNG\r\n\x1a\nfake-png", "image/png")},
        data={"listing_price": "45.0"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["verdict"] == "likely_dropship"
    assert body["meta"]["provider"] == "serpapi"
    assert body["meta"]["is_mock"] is False
    assert captured["image_url"].startswith("https://api.example.com/api/v1/temp-image/")

    token = captured["image_url"].rsplit("/", 1)[-1]
    img_resp = client.get(f"/api/v1/temp-image/{token}")
    assert img_resp.status_code == 200
    assert img_resp.headers["content-type"] == "image/png"
