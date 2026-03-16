from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from deps import verify_firebase_token, ensure_book_owner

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


@router.get("/runtime/books/{book_id}/{file_path:path}")
async def serve_runtime_media(
    book_id: str,
    file_path: str,
    token: dict = Depends(verify_firebase_token),
):
    ensure_book_owner(book_id, token.get("uid"))

    from services.storage import storage_service

    def iter_content():
        data = storage_service.get_file_stream(book_id, file_path)
        if data is not None:
            yield data

    content = storage_service.get_file_stream(book_id, file_path)

    if content is None:
        raise HTTPException(status_code=404, detail="File not found")

    suffix = Path(file_path).suffix.lower()
    media_type = _RUNTIME_MEDIA_TYPES.get(suffix, "application/octet-stream")

    return StreamingResponse(iter([content]), media_type=media_type)
