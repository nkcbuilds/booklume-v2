import os
import threading

import vertexai

_LOCK = threading.Lock()
_CURRENT_LOCATION: str | None = None


def get_project_id() -> str | None:
    value = (os.getenv("GCP_PROJECT_ID") or "").strip()
    return value or None


def ensure_vertex_initialized(location: str) -> None:
    global _CURRENT_LOCATION

    project_id = get_project_id()
    if not project_id:
        return

    target_location = (location or "global").strip()
    if not target_location:
        target_location = "global"

    with _LOCK:
        if _CURRENT_LOCATION == target_location:
            return
        vertexai.init(project=project_id, location=target_location)
        _CURRENT_LOCATION = target_location
