import uuid
from typing import Optional
from datetime import datetime, timezone
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    File,
    UploadFile,
    Form,
)
from deps import (
    db,
    pipeline_service,
    verify_firebase_token,
    MAX_UPLOAD_BYTES,
    _PDF_MAGIC,
)
from services.canonical_pipeline import AUDIO_ENGINE, AUDIO_VERSION, AUDIO_LANGUAGE

router = APIRouter()


async def create_uploaded_book_record(
    file: UploadFile,
    title: Optional[str],
    token: dict,
):
    if not db or not pipeline_service:
        raise HTTPException(status_code=503, detail="Database not available")

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted")

    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(256 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File too large. Maximum allowed size is {MAX_UPLOAD_BYTES // (1024 * 1024)} MB",
            )
        chunks.append(chunk)
    content = b"".join(chunks)

    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    if not content[:4].startswith(_PDF_MAGIC):
        raise HTTPException(
            status_code=400, detail="File does not appear to be a valid PDF"
        )

    user_id = token.get("uid")
    book_id = str(uuid.uuid4())

    import fitz

    try:
        doc = fitz.open(stream=content, filetype="pdf")
    except Exception as err:
        raise HTTPException(
            status_code=400, detail="File could not be parsed as a valid PDF"
        ) from err
    metadata = doc.metadata or {}
    page_count = len(doc)
    doc.close()

    final_title = title or metadata.get("title") or file.filename.replace(".pdf", "")
    author = metadata.get("author") or "Unknown Author"
    pdf_storage_path = pipeline_service.save_uploaded_pdf(
        book_id, file.filename, content
    )
    sign_in_provider = token.get("firebase", {}).get("sign_in_provider")
    artifact_version = (
        f"{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:8]}"
    )
    initial_pipeline_state = pipeline_service.build_initial_book_state()

    db.collection("books").document(book_id).set(
        {
            "user_id": user_id,
            "owner_auth_type": "anonymous"
            if sign_in_provider == "anonymous"
            else "registered",
            "title": final_title,
            "author": author,
            "page_count": page_count,
            "created_at": datetime.now(timezone.utc),
            "artifact_version": artifact_version,
            "status": initial_pipeline_state["status"],
            "lifecycle_status": initial_pipeline_state["lifecycle_status"],
            "reader_ready": initial_pipeline_state["reader_ready"],
            "visible_page_count": initial_pipeline_state["visible_page_count"],
            "processing_stage": "ingest_pdf",
            "processing_stages": initial_pipeline_state["phases"],
            "phases": initial_pipeline_state["phases"],
            "capabilities": initial_pipeline_state["capabilities"],
            "active_jobs": [],
            "feature_state": initial_pipeline_state["feature_state"],
            "pdf_storage_path": pdf_storage_path,
            "audio_engine": AUDIO_ENGINE,
            "audio_version": AUDIO_VERSION,
            "audio_language": AUDIO_LANGUAGE,
            "audio_generation_started": False,
            "audio_reset_required": False,
            "voice_cast": {},
            "visual_style_bible": {},
            "image_plan_scene_ids": [],
            "image_plan": [],
            "audio_plan": [],
            "audio_plan_total": 0,
        }
    )

    try:
        await pipeline_service.ensure_book_processing(book_id)
    except Exception:
        db.collection("books").document(book_id).delete()
        if pdf_storage_path:
            from services.storage import storage_service
            storage_service.delete_book_dir(book_id)
        raise
    return {
        "book_id": book_id,
        "title": final_title,
        "author": author,
        "page_count": page_count,
        "status_url": f"/api/books/{book_id}/status",
        "pages_url": f"/api/books/{book_id}/pages",
    }


@router.post("/api/books/upload")
async def upload_book_v2(
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
    token: dict = Depends(verify_firebase_token),
):
    return await create_uploaded_book_record(file, title, token)


@router.post("/upload-book")
async def upload_book(
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
    token: dict = Depends(verify_firebase_token),
):
    return await create_uploaded_book_record(file, title, token)
