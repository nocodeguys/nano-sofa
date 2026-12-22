"""Every setting of the app, read once from environment variables."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]
APP_ROOT = REPO_ROOT / "app-v3"


class Settings(BaseSettings):
    # An empty variable (`FAKE_AI=` in Coolify) counts as "not set".
    model_config = SettingsConfigDict(env_file=None, extra="ignore", env_ignore_empty=True)

    # postgres://… as Coolify shows it; `sqlalchemy_url` turns it into our driver.
    database_url: str = "postgresql://nano@127.0.0.1:5432/nano"
    # The shared folder of the web app and the worker: photos, renders, catalogue files.
    data_dir: Path = APP_ROOT / "data"
    frontend_dir: Path = APP_ROOT / "frontend" / "dist"

    # Company keys; the browser never sees them.
    gemini_api_key: str = ""
    openrouter_api_key: str = ""
    openai_api_key: str = ""
    # 1 = no call leaves this machine: the engine gets drawn pictures instead.
    fake_ai: bool = False
    fake_ai_delay_s: float = 0.2

    # The first administrator, created when the database has no users.
    admin_email: str = ""
    admin_password: str = ""
    session_days: int = 30

    # Renders at the same time: batches, and single renders next to them.
    batch_concurrency: int = Field(3, ge=1, le=20)
    single_concurrency: int = Field(2, ge=1, le=20)
    video_concurrency: int = Field(2, ge=1, le=20)
    max_attempts: int = 3
    retry_wait_s: float = 10.0
    max_batch_photos: int = 200
    max_upload_mb: int = 40

    # How long files stay (days). Originals and finished pictures: until the batch is deleted.
    keep_intermediate_days: int = 30
    keep_test_days: int = 7
    disk_warn_percent: int = 80
    # With less free space nothing is ordered: a paid photo could not be stored.
    min_free_mb: int = 500

    # Nightly copy of originals and finished pictures (S3-type storage). Empty = off.
    backup_s3_endpoint: str = ""
    backup_s3_region: str = "auto"
    backup_s3_bucket: str = ""
    backup_s3_access_key: str = ""
    backup_s3_secret_key: str = ""
    backup_s3_prefix: str = "nano-sofa"

    # Coolify gives the running container SOURCE_COMMIT; CI sets BUILD_SHA.
    build_sha: str = Field("dev", validation_alias=AliasChoices("BUILD_SHA", "SOURCE_COMMIT"))
    log_level: str = "INFO"

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        for prefix in ("postgresql+psycopg://", "postgresql://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix) :]
        raise ValueError("DATABASE_URL must start with postgres:// or postgresql://")

    @property
    def outputs_dir(self) -> Path:
        """Flat folder the engine writes into; served as /api/outputs/<name>."""
        return self.data_dir / "outputs"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def thumbs_dir(self) -> Path:
        return self.data_dir / "thumbs"

    @property
    def catalogue_dir(self) -> Path:
        return self.data_dir / "catalogue"

    @property
    def engine_dir(self) -> Path:
        return self.data_dir / "engine"

    @property
    def backup_enabled(self) -> bool:
        return bool(self.backup_s3_bucket and self.backup_s3_access_key and self.backup_s3_secret_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
