"""
Worker entrypoint compatibility module.

This checkout primarily uses inline pipeline dispatch for local development,
but some scripts still expect `uvicorn worker:app` to exist.
"""

from main import app


__all__ = ["app"]
