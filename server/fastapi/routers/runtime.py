from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from deps import verify_firebase_token, ensure_book_owner
from services.storage import storage_service

router = APIRouter()

_RUNTIME_MEDIA_TYPES: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".json": "application/json",
}


def _sanitize_runtime_path(file_path: str) -> str:
    normalized = file_path.replace("\\", "/")
    parts = [part for part in normalized.split("/") if part and part != "."]
    if not parts:
        raise HTTPException(status_code=400, detail="Invalid runtime file path")
    if any(part == ".." for part in parts):
        raise HTTPException(status_code=400, detail="Invalid runtime file path")
    if any(":" in part for part in parts):
        raise HTTPException(status_code=400, detail="Invalid runtime file path")
    return "/".join(parts)


@router.get("/runtime/books/{book_id}/{file_path:path}")
async def serve_runtime_media(
    book_id: str,
    file_path: str,
    token: dict = Depends(verify_firebase_token),
):
    ensure_book_owner(book_id, token.get("uid"))
    safe_path = _sanitize_runtime_path(file_path)

    content = storage_service.get_file_stream(book_id, safe_path)

    if content is None:
        raise HTTPException(status_code=404, detail="File not found")

    suffix = Path(safe_path).suffix.lower()
    media_type = _RUNTIME_MEDIA_TYPES.get(suffix, "application/octet-stream")

    from io import BytesIO
    return StreamingResponse(BytesIO(content), media_type=media_type)
