
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    app_env: str = "development"
    database_url: str

    @field_validator("database_url", mode="before")
    @classmethod
    def use_installed_postgres_driver(cls, value):
        # Managed hosts supply a standard PostgreSQL URL. SQLAlchemy otherwise
        # selects psycopg2, but this project installs psycopg (version 3).
        if isinstance(value, str):
            for prefix in ("postgres://", "postgresql://"):
                if value.startswith(prefix):
                    return "postgresql+psycopg://" + value[len(prefix):]
        return value

    cors_origins: list[str] = Field(default_factory=lambda: [
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "https://localhost",  # Capacitor Android WebView.
        "capacitor://localhost",  # Capacitor iOS WebView.
    ])

    # Optional until live SerpApi discovery is enabled.
    serpapi_api_key: str | None = None

    gemini_api_key: SecretStr | None = None
    razorpay_key_id: str | None = None
    razorpay_key_secret: SecretStr | None = None
    razorpay_webhook_secret: SecretStr | None = None
    gemini_model: str = Field(
        default="gemini-3.8-flash", pattern=r"^gemini-[A-Za-z0-9._-]+$",
    )

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
