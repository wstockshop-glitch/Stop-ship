import os
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    serpapi_api_key: str
    imgbb_api_key: str
    public_base_url: str
    cors_origins: list[str]
    max_image_bytes: int = 10 * 1024 * 1024
    max_json_bytes: int = 64 * 1024
    http_timeout_seconds: float = 25.0

    @property
    def live_search_configured(self) -> bool:
        return bool(self.serpapi_api_key)


def get_settings() -> Settings:
    raw_origins = os.getenv("CORS_ORIGINS", "*").strip()
    if raw_origins == "*" or not raw_origins:
        origins = ["*"]
    else:
        origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

    return Settings(
        serpapi_api_key=os.getenv("SERPAPI_API_KEY", "").strip(),
        imgbb_api_key=os.getenv("IMGBB_API_KEY", "").strip(),
        public_base_url=os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/"),
        cors_origins=origins,
    )
