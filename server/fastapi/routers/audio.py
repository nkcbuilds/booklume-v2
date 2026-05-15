from fastapi import APIRouter, Depends, HTTPException
from deps import pipeline_service, verify_firebase_token, ensure_book_owner
from models import AudioManifestResponse

router = APIRouter()


@router.get("/api/books/{book_id}/audio/manifest", response_model=AudioManifestResponse)
async def get_audio_manifest(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    book_ref, _, book_data = ensure_book_owner(book_id, token.get("uid"))
    if pipeline_service:
        book_data, _ = pipeline_service.invalidate_legacy_audio_if_needed(
            book_id, book_ref, book_data
        )
    segments = [
        doc.to_dict()
        for doc in book_ref.collection("audio_segments").order_by("page_start").stream()
    ]
    return AudioManifestResponse(
        book_id=book_id,
        lifecycle_status=book_data.get(
            "lifecycle_status", book_data.get("status", "uploaded")
        ),
        generation_started=book_data.get("audio_generation_started", False),
        audio_engine=book_data.get("audio_engine"),
        audio_version=book_data.get("audio_version"),
        audio_language=book_data.get("audio_language"),
        voice_cast=book_data.get("voice_cast"),
        segments=segments,
    )


@router.post("/api/books/{book_id}/audio/generate")
async def generate_audio_manifest(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    ensure_book_owner(book_id, token.get("uid"))
    if not pipeline_service:
        raise HTTPException(status_code=503, detail="Pipeline service unavailable")
    jobs = await pipeline_service.ensure_remaining_audio(book_id)
    return {
        "status": "queued",
        "jobs_created": len(jobs),
        "job_ids": [job["job_id"] for job in jobs],
    }
