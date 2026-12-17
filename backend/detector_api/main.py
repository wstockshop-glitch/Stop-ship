from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError
from starlette.datastructures import UploadFile

from detector_api.config import Settings, get_settings
from detector_api.detector import build_analysis, to_check_response
from detector_api.models import (
    AnalyzeJsonRequest,
    AnalyzeResponse,
    CheckJsonRequest,
    CheckResponse,
    HealthResponse,
)
from detector_api.providers import (
    ProviderConfigError,
    ProviderRequestError,
    TempImageStore,
    get_mock_matches,
    resolve_public_image_url,
    search_with_serpapi,
)

ALLOWED_IMAGE_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
}


@dataclass
class _ParsedInput:
    image_url: str | None = None
    image_bytes: bytes | None = None
    image_content_type: str | None = None
    listing_price: float | None = None
    listing_currency: str = "USD"
    listing_url: str | None = None
    listing_title: str | None = None


def _validate_http_url(url: str, field_name: str) -> str:
    cleaned = url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(
            status_code=400,
            detail=f"{field_name} must be a valid http:// or https:// URL.",
        )
    return cleaned


def _format_validation_error(exc: ValidationError) -> str:
    errors = exc.errors()
    if not errors:
        return "Invalid JSON payload."
    first = errors[0]
    loc = ".".join(str(part) for part in first.get("loc", []))
    msg = first.get("msg", "Invalid value.")
    return f"{loc}: {msg}" if loc else msg


def _check_content_length(request: Request, max_bytes: int) -> None:
    raw = request.headers.get("content-length")
    if not raw:
        return
    try:
        length = int(raw)
    except ValueError:
        return
    if length > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Request body exceeds max allowed size ({max_bytes} bytes).",
        )


async def _read_bounded_body(request: Request, max_bytes: int) -> bytes:
    _check_content_length(request, max_bytes)
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Request body exceeds max allowed size ({max_bytes} bytes).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


async def _parse_analyze_input(
    request: Request,
    *,
    settings: Settings,
    require_image: bool,
    camel_case_json: bool = False,
) -> _ParsedInput:
    content_type = request.headers.get("content-type", "").lower()

    if "multipart/form-data" in content_type:
        _check_content_length(request, settings.max_image_bytes + 1024 * 1024)
        form = await request.form()
        image_field = form.get("image")
        image_bytes: bytes | None = None
        image_ct: str | None = None

        if isinstance(image_field, UploadFile):
            image_ct = (image_field.content_type or "").lower()
            if image_ct not in ALLOWED_IMAGE_TYPES:
                raise HTTPException(
                    status_code=400,
                    detail="Unsupported image type. Use JPEG, PNG, WebP, or GIF.",
                )
            image_bytes = await image_field.read(settings.max_image_bytes + 1)
            if not image_bytes:
                raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
            if len(image_bytes) > settings.max_image_bytes:
                raise HTTPException(
                    status_code=413,
                    detail=f"Image exceeds max size of {settings.max_image_bytes // (1024 * 1024)}MB.",
                )

        raw_image_url = form.get("image_url") or form.get("imageUrl")
        image_url = (
            _validate_http_url(str(raw_image_url), "image_url")
            if raw_image_url and str(raw_image_url).strip()
            else None
        )

        listing_price: float | None = None
        raw_price = form.get("listing_price") or form.get("price")
        if raw_price is not None and str(raw_price).strip() != "":
            try:
                listing_price = float(str(raw_price).strip())
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="listing_price must be a number.") from exc
            if listing_price < 0:
                raise HTTPException(status_code=400, detail="listing_price must be non-negative.")

        raw_currency = form.get("listing_currency") or form.get("currency")
        listing_currency = str(raw_currency).strip() if raw_currency and str(raw_currency).strip() else "USD"

        raw_listing_url = form.get("listing_url") or form.get("pageUrl")
        listing_url = (
            _validate_http_url(str(raw_listing_url), "listing_url")
            if raw_listing_url and str(raw_listing_url).strip()
            else None
        )

        raw_title = form.get("listing_title") or form.get("title")
        listing_title = str(raw_title).strip() if raw_title and str(raw_title).strip() else None

        parsed = _ParsedInput(
            image_url=image_url,
            image_bytes=image_bytes,
            image_content_type=image_ct,
            listing_price=listing_price,
            listing_currency=listing_currency,
            listing_url=listing_url,
            listing_title=listing_title,
        )
    else:
        body = await _read_bounded_body(request, settings.max_json_bytes)
        if not body.strip():
            parsed = _ParsedInput()
        elif camel_case_json:
            try:
                payload = CheckJsonRequest.model_validate_json(body)
            except ValidationError as exc:
                raise HTTPException(status_code=400, detail=_format_validation_error(exc)) from exc

            image_url = (
                _validate_http_url(payload.imageUrl, "imageUrl")
                if payload.imageUrl and payload.imageUrl.strip()
                else None
            )
            listing_url = (
                _validate_http_url(payload.pageUrl, "pageUrl")
                if payload.pageUrl and payload.pageUrl.strip()
                else None
            )
            parsed = _ParsedInput(
                image_url=image_url,
                listing_price=payload.price,
                listing_currency=payload.currency,
                listing_url=listing_url,
                listing_title=payload.title,
            )
        else:
            try:
                payload = AnalyzeJsonRequest.model_validate_json(body)
            except ValidationError as exc:
                raise HTTPException(status_code=400, detail=_format_validation_error(exc)) from exc

            image_url = (
                _validate_http_url(payload.image_url, "image_url")
                if payload.image_url and payload.image_url.strip()
                else None
            )
            listing_url = (
                _validate_http_url(payload.listing_url, "listing_url")
                if payload.listing_url and payload.listing_url.strip()
                else None
            )
            parsed = _ParsedInput(
                image_url=image_url,
                listing_price=payload.listing_price,
                listing_currency=payload.listing_currency,
                listing_url=listing_url,
                listing_title=payload.listing_title,
            )

    if require_image and not parsed.image_url and not parsed.image_bytes:
        raise HTTPException(
            status_code=400,
            detail="Provide either an uploaded 'image' file or an 'image_url'.",
        )

    return parsed


def create_app() -> FastAPI:
    settings = get_settings()
    temp_store = TempImageStore()

    app = FastAPI(
        title="Stop-ship Dropship Detector API",
        version="0.1.0",
        description="General-purpose dropship detection backend using reverse image search.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.temp_store = temp_store

    async def _run_live_analysis(parsed: _ParsedInput, current: Settings) -> AnalyzeResponse:
        try:
            public_url = await resolve_public_image_url(
                image_url=parsed.image_url,
                image_bytes=parsed.image_bytes,
                image_content_type=parsed.image_content_type,
                settings=current,
                temp_store=app.state.temp_store,
            )
            matches = await search_with_serpapi(public_url, current)
        except ProviderConfigError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ProviderRequestError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

        return build_analysis(
            matches,
            provider="serpapi",
            is_mock=False,
            listing_price=parsed.listing_price,
            listing_currency=parsed.listing_currency,
        )

    @app.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        current = get_settings()
        return HealthResponse(
            status="ok",
            provider="serpapi" if current.live_search_configured else "mock",
            live_search_configured=current.live_search_configured,
        )

    @app.post("/api/v1/analyze/mock", response_model=AnalyzeResponse)
    async def analyze_mock(
        request: Request,
        scenario: Literal["likely", "possible", "unlikely"] = Query(
            default="likely",
            description="Sample result scenario for frontend and extension testing.",
        ),
    ) -> AnalyzeResponse:
        current = get_settings()
        parsed = await _parse_analyze_input(request, settings=current, require_image=False)
        default_price = 45.0 if parsed.listing_price is None and scenario == "likely" else parsed.listing_price
        matches = get_mock_matches(scenario)
        return build_analysis(
            matches,
            provider="mock",
            is_mock=True,
            listing_price=default_price,
            listing_currency=parsed.listing_currency,
        )

    @app.post("/api/v1/analyze", response_model=AnalyzeResponse)
    async def analyze(request: Request) -> AnalyzeResponse:
        current = get_settings()
        parsed = await _parse_analyze_input(request, settings=current, require_image=True)
        return await _run_live_analysis(parsed, current)

    @app.post("/api/check", response_model=CheckResponse)
    async def check(request: Request) -> CheckResponse:
        current = get_settings()
        parsed = await _parse_analyze_input(
            request,
            settings=current,
            require_image=True,
            camel_case_json=True,
        )
        analysis = await _run_live_analysis(parsed, current)
        return to_check_response(analysis)

    @app.post("/api/check/mock", response_model=CheckResponse)
    async def check_mock(
        request: Request,
        scenario: Literal["likely", "possible", "unlikely"] = Query(default="likely"),
    ) -> CheckResponse:
        current = get_settings()
        parsed = await _parse_analyze_input(
            request,
            settings=current,
            require_image=False,
            camel_case_json=True,
        )
        default_price = 45.0 if parsed.listing_price is None and scenario == "likely" else parsed.listing_price
        analysis = build_analysis(
            get_mock_matches(scenario),
            provider="mock",
            is_mock=True,
            listing_price=default_price,
            listing_currency=parsed.listing_currency,
        )
        return to_check_response(analysis)

    @app.get("/api/v1/temp-image/{token}", include_in_schema=False)
    async def get_temp_image(token: str) -> Response:
        item = app.state.temp_store.get(token)
        if not item:
            raise HTTPException(status_code=404, detail="Temporary image not found or expired.")
        data, media_type = item
        return Response(content=data, media_type=media_type)

    return app


app = create_app()
