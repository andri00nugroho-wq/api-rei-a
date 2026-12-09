import re
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(Path(__file__).resolve().parents[2] / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5433/api_rei"
    postgres_url: str | None = None
    postgres_url_non_pooling: str | None = None
    google_sheet_id: str = "1DYolz_6VzpFRNp5O3pj5xUbWURjcVwhAL2SzW7jAhLQ"
    google_sheet_gid: str = "0"
    google_service_account_file: str | None = None

    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000"

    auth_secret_key: str = "rei-dev-secret-change-in-production"
    session_ttl_hours: int = 24
    superadmin_username: str = "superadmin"
    superadmin_password: str = "superadmin123"

    @property
    def sync_database_url(self) -> str:
        default_local = "postgresql+psycopg://postgres:postgres@localhost:5433/api_rei"
        raw = self.database_url.strip()
        if raw == default_local:
            raw = (self.postgres_url_non_pooling or self.postgres_url or raw).strip()

        url = raw
        if url.startswith("postgresql+asyncpg://"):
            url = "postgresql+psycopg://" + url[len("postgresql+asyncpg://") :]
        elif url.startswith("postgres://"):
            url = "postgresql+psycopg://" + url[len("postgres://") :]
        elif url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url[len("postgresql://") :]
        url = re.sub(r"(?<![a-zA-Z0-9_])ssl=require", "sslmode=require", url)
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
