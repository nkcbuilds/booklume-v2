"""
Centralized server settings for BookLume.

Import ``settings`` anywhere in the backend instead of calling
``os.getenv`` directly.  This gives a single source of truth,
validates required values at import-time, and provides clear error
messages when the deployment is misconfigured.

Usage::

    from config import settings

    bucket = settings.firebase_storage_bucket
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import List


def _require(name: str) -> str:
    """Return an env-var value or raise with a helpful message."""
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(
            f"[BookLume] Required environment variable {name!r} is not set. "
            f"Check your .env file or deployment configuration."
        )
    return value


def _optional(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name, str(default)).strip().lower()
    return raw not in {"0", "false", "no", ""}


def _int(name: str, default: int) -> int:
    raw = os.getenv(name, str(default)).strip()
    try:
        return int(raw)
    except ValueError:
        return default


def _list(name: str, default: str = "") -> List[str]:
    raw = os.getenv(name, default).strip()
    if not raw:
        return []
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    """Immutable snapshot of all server configuration."""

    # --- Firebase / GCP ---
    google_application_credentials: str = field(
        default_factory=lambda: _optional(
            "GOOGLE_APPLICATION_CREDENTIALS", "./service-account-key.json"
        ),
    )
    gcp_project_id: str = field(default_factory=lambda: _require("GCP_PROJECT_ID"))
    gcp_location: str = field(
        default_factory=lambda: _optional("GCP_LOCATION", "global")
    )
    firebase_storage_bucket: str = field(
        default_factory=lambda: _optional("FIREBASE_STORAGE_BUCKET"),
    )

    # --- Server ---
    host: str = field(default_factory=lambda: _optional("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _int("PORT", 8000))
    cors_origins: List[str] = field(
        default_factory=lambda: _list(
            "CORS_ORIGINS", "http://localhost:3000,http://localhost:5173"
        ),
    )

    # --- Pipeline ---
    pipeline_pubsub_topic: str = field(
        default_factory=lambda: _optional("PIPELINE_PUBSUB_TOPIC"),
    )
    pipeline_push_token: str = field(
        default_factory=lambda: _optional("PIPELINE_PUSH_TOKEN"),
    )
    pipeline_job_lease_seconds: int = field(
        default_factory=lambda: _int("PIPELINE_JOB_LEASE_SECONDS", 900),
    )
    pipeline_inline_dispatch: bool = field(
        default_factory=lambda: _bool("PIPELINE_INLINE_DISPATCH", True),
    )


# Singleton – created once at import time (after dotenv has loaded).
settings = Settings()
