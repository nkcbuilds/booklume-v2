"""
Storytopia FastAPI Microservice
Handles PDF parsing, Gemini 3 integration, and AI features
"""

import os
import base64
import json
import uuid
import asyncio
from typing import Optional
from pathlib import Path
from datetime import datetime, timezone

from fastapi import (
    FastAPI,
    Depends,
    HTTPException,
    status,
    UploadFile,
    File,
    BackgroundTasks,
    Form,
    Request,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import StreamingResponse, FileResponse, Response
from pydantic import BaseModel
from dotenv import load_dotenv

# Load environment variables before importing services that read env at import time.
load_dotenv()

import firebase_admin
from firebase_admin import credentials, auth, firestore, storage

from services import CanonicalBookPipeline, ReaderAIService
from services.canonical_pipeline import (
    AUDIO_ENGINE,
    AUDIO_LANGUAGE,
    AUDIO_VERSION,
    PIPELINE_PUSH_TOKEN,
)

# ============================================
# Firebase Admin SDK Initialization
# ============================================
cred_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
project_id = os.getenv("GCP_PROJECT_ID")

# Storage bucket configuration.
# The backend bucket should match the Firebase / GCS bucket provisioned for the same project.
STORAGE_BUCKET = (
    os.getenv("FIREBASE_STORAGE_BUCKET")
    or (f"{project_id}.firebasestorage.app" if project_id else "")
).strip()

if cred_path and Path(cred_path).exists():
    cred = credentials.Certificate(cred_path)
    firebase_options = {}
    if STORAGE_BUCKET:
        firebase_options["storageBucket"] = STORAGE_BUCKET

    firebase_admin.initialize_app(cred, firebase_options)
    db = firestore.client()
    print("? Firebase Admin SDK initialized")
    if STORAGE_BUCKET:
        print(f"? Storage bucket configured: {STORAGE_BUCKET}")
    else:
        print(
            "?? Storage bucket not configured. Image persistence to Cloud Storage is disabled."
        )
else:
    db = None
    print("??  Firebase credentials not found. Authentication will not work.")
    print(f"   Expected path: {cred_path}")

pipeline_service = CanonicalBookPipeline(db) if db else None
reader_ai_service = ReaderAIService(db) if db else None

# Maximum upload file size (bytes).  Default: 50 MB.
MAX_UPLOAD_BYTES: int = int(os.getenv("MAX_UPLOAD_BYTES", str(50 * 1024 * 1024)))

# PDF magic bytes (first 4-5 bytes of any valid PDF).
_PDF_MAGIC = b"%PDF"


def upload_image_to_storage(
    image_base64: str, book_id: str, page_num: int
) -> Optional[str]:
    """
    Upload a base64 image to Firebase Storage and return the public URL.

    Args:
        image_base64: Base64 encoded image data
        book_id: Book identifier
        page_num: Page number

    Returns:
        Public URL of the uploaded image, or None if upload fails
    """
    import base64
    from datetime import timedelta

    try:
        if not STORAGE_BUCKET:
            print("[STORAGE] ?? Storage bucket not configured")
            return None

        bucket = storage.bucket()
        blob_name = f"books/{book_id}/images/page_{page_num}.png"
        blob = bucket.blob(blob_name)

        # Decode base64 image
        image_bytes = base64.b64decode(image_base64)

        # Upload with content type
        blob.upload_from_string(image_bytes, content_type="image/png")

        # Make the blob publicly accessible
        try:
            blob.make_public()
        except Exception as e:
            # If uniform bucket-level access is enabled, make_public() fails
            # But the upload succeeded, so we can still return the URL
            # The bucket itself needs to be public for this to work
            if (
                "Cannot get legacy ACL" in str(e)
                or "uniform bucket-level access" in str(e).lower()
            ):
                print(
                    f"[STORAGE] ?? Could not set ACL (Uniform Access enabled). Assuming bucket is public."
                )
            else:
                print(f"[STORAGE] ?? Warning: make_public() failed: {e}")

        public_url = blob.public_url
        print(f"[STORAGE] ? Uploaded image for page {page_num}: {blob_name}")
        return public_url

    except Exception as e:
        print(f"[STORAGE] ? Failed to upload image: {e}")
        import traceback

        traceback.print_exc()
        return None


# ============================================
# FastAPI App
# ============================================
app = FastAPI(
    title="Storytopia FastAPI Service",
    description="Microservice for PDF parsing, Gemini 3, and AI tasks",
    version="2.0.0",
)

if pipeline_service:
    # Runtime media is served through the authenticated /runtime endpoint below,
    # NOT via an open StaticFiles mount.  Store the base directory path.
    _runtime_dir = Path(str(pipeline_service.runtime_dir))
else:
    _runtime_dir = None

# CORS Configuration - Must be added first!
# Reads a comma-separated list of allowed origins from the environment.
# In production set CORS_ORIGINS to the deployed frontend URL(s).
cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:5173")
origins = [o.strip() for o in cors_origins.split(",") if o.strip()]
allow_credentials = True
if "*" in origins:
    allow_credentials = False
    origins = ["*"]
    print("[CORS] Warning: wildcard origin configured; credentials disabled")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=allow_credentials,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-Pipeline-Token"],
    expose_headers=["Content-Length"],
)

# ============================================
# Authentication
# ============================================
security = HTTPBearer()


def verify_firebase_token(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    """Verify Firebase ID token and return decoded token data."""
    try:
        print("[AUTH] ?? Verifying Firebase token...")
        token = credentials.credentials
        decoded_token = auth.verify_id_token(token)
        print(f"[AUTH] ? Token verified for user: {decoded_token.get('uid')}")
        return decoded_token
    except auth.InvalidIdTokenError:
        print("[AUTH] ? Invalid ID token")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
        )
    except auth.ExpiredIdTokenError:
        print("[AUTH] ? Expired ID token")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired"
        )
    except Exception as e:
        print(f"[AUTH] ? Authentication error: {e}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication failed",
        )


def ensure_book_owner(book_id: str, user_id: str):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()
    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    return book_ref, book_doc, book_data


def verify_pipeline_request(request: Request) -> None:
    """Authenticate an internal pipeline request.

    The PIPELINE_PUSH_TOKEN env-var **must** be set.  If it is missing,
    pipeline endpoints reject all requests rather than silently allowing
    them (fail-closed).
    """
    if not PIPELINE_PUSH_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="Pipeline authentication is not configured",
        )
    if request.headers.get("x-pipeline-token") != PIPELINE_PUSH_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid pipeline token")


# ============================================
# Authenticated runtime media endpoint
# ============================================
# Mime map for common runtime media types.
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


@app.get("/runtime/books/{book_id}/{file_path:path}")
async def serve_runtime_media(
    book_id: str,
    file_path: str,
    token: dict = Depends(verify_firebase_token),
):
    """Serve runtime-generated media (images, audio) with auth.

    Replaces the old open ``StaticFiles`` mount so that only the
    book owner can access generated assets.
    """
    ensure_book_owner(book_id, token.get("uid"))

    from services.storage import storage_service

    content = storage_service.get_file_stream(book_id, file_path)

    if content is None:
        raise HTTPException(status_code=404, detail="File not found")

    suffix = Path(file_path).suffix.lower()
    media_type = _RUNTIME_MEDIA_TYPES.get(suffix, "application/octet-stream")

    return Response(content=content, media_type=media_type)


# ============================================
# Models
# ============================================
class HealthResponse(BaseModel):
    status: str
    service: str
    version: str


class UserInfo(BaseModel):
    uid: str
    email: Optional[str] = None
    name: Optional[str] = None
    is_anonymous: bool = False


class DebateRequest(BaseModel):
    book_id: str
    question: str
    chat_history: Optional[list] = None


class DebateResponse(BaseModel):
    answer: str
    book_id: str


class BookListItem(BaseModel):
    id: str
    title: str
    author: str
    page_count: int
    created_at: str
    has_cache: bool
    reader_ready: bool = False
    lifecycle_status: str = "uploaded"
    capabilities: dict = {}


class BasicDefinitionRequest(BaseModel):
    book_id: str
    word: str
    language: str = "en"  # Language code for the definition


class BasicDefinitionResponse(BaseModel):
    word: str
    definition: str


class ContextDefinitionRequest(BaseModel):
    book_id: str
    word: str
    sentence: str  # Surrounding context sentence
    language: str = "en"  # Language code for the context explanation


class ContextDefinitionResponse(BaseModel):
    word: str
    context_usage: str


# Legacy model for backwards compatibility
class DefinitionRequest(BaseModel):
    book_id: str
    word: str
    sentence: str  # Surrounding context sentence


class DefinitionResponse(BaseModel):
    word: str
    definition: str
    context_usage: str


class TranslationRequest(BaseModel):
    target_language: str  # Language code (e.g., 'es', 'fr')


class TranslationStatusResponse(BaseModel):
    book_id: str
    target_language: str
    status: str  # 'pending', 'translating', 'completed', 'error'
    translated_pages: int
    total_pages: int


class TranslatedPagesResponse(BaseModel):
    book_id: str
    language: str
    pages: list[dict]


class ReaderPosition(BaseModel):
    page: Optional[int] = None
    chapter_id: Optional[str] = None


class BookStatusResponse(BaseModel):
    book_id: str
    lifecycle_status: str
    reader_ready: bool
    visible_page_count: int = 0
    page_count: int = 0
    capabilities: dict
    phases: dict
    active_jobs: list[dict]
    last_error: Optional[str] = None
    status: str
    processing_stage: Optional[str] = None
    processing_stages: dict
    feature_state: dict
    chapters: int = 0
    images: int = 0
    audio_segments: int = 0


class ImageAssetsResponse(BaseModel):
    book_id: str
    assets: list[dict]


class AudioManifestResponse(BaseModel):
    book_id: str
    lifecycle_status: str
    generation_started: bool
    audio_engine: Optional[str] = None
    audio_version: Optional[str] = None
    audio_language: Optional[str] = None
    voice_cast: Optional[dict] = None
    segments: list[dict]


class BookPipelineResponse(BaseModel):
    book_id: str
    lifecycle_status: str
    reader_ready: bool
    visible_page_count: int = 0
    page_count: int = 0
    capabilities: dict
    phases: dict
    active_jobs: list[dict]
    last_error: Optional[str] = None
    jobs: list[dict]


class SelectionExplainRequest(BaseModel):
    selection_text: str
    nearby_text: str
    reader_position: Optional[ReaderPosition] = None


class SelectionExplainResponse(BaseModel):
    selection_text: str
    definition: str
    story_context: str


class SmartChatRequest(BaseModel):
    message: str
    reader_position: Optional[ReaderPosition] = None
    target_character: Optional[str] = None


class SmartChatResponse(BaseModel):
    mode: str
    badge: str
    answer: str


LEGACY_LIFECYCLE_STATUS_MAP = {
    "fully_enriched": "complete",
    "ready": "complete",
    "error": "failed",
}


def normalize_lifecycle_status(
    lifecycle_status: Optional[str], status_value: Optional[str]
) -> str:
    raw = (lifecycle_status or status_value or "uploaded").lower()
    return LEGACY_LIFECYCLE_STATUS_MAP.get(raw, raw)


def derive_feature_state(book_data: dict, capabilities: dict) -> dict:
    feature_state = dict(book_data.get("feature_state") or {})
    if feature_state:
        return feature_state

    return {
        "reader_ready": capabilities.get("read") == "ready",
        "analysis_ready": capabilities.get("chat") == "ready",
        "chat_ready": capabilities.get("chat") == "ready",
        "images_ready": capabilities.get("images") in {"partial", "ready"},
        "audio_starter_ready": capabilities.get("audio")
        in {"starter_ready", "partial", "ready"},
    }


def derive_capabilities(
    book_data: dict, lifecycle_status: str, image_count: int = 0, audio_count: int = 0
) -> dict:
    capabilities = dict(book_data.get("capabilities") or {})
    if capabilities:
        return capabilities

    feature_state = book_data.get("feature_state") or {}
    reader_ready = bool(
        book_data.get("reader_ready") or feature_state.get("reader_ready")
    )
    chat_ready = bool(
        feature_state.get("chat_ready") or feature_state.get("analysis_ready")
    )
    images_ready = bool(feature_state.get("images_ready") or image_count > 0)
    audio_ready = bool(feature_state.get("audio_starter_ready") or audio_count > 0)

    return {
        "read": "ready"
        if (
            reader_ready
            or lifecycle_status in {"reader_ready", "enriching", "complete"}
        )
        else "pending",
        "chat": "ready"
        if (chat_ready or lifecycle_status in {"reader_ready", "enriching", "complete"})
        else "pending",
        "images": "ready"
        if (images_ready or lifecycle_status == "complete")
        else "pending",
        "audio": "starter_ready"
        if (audio_ready and lifecycle_status != "complete")
        else (
            "ready" if (audio_ready or lifecycle_status == "complete") else "pending"
        ),
    }


# ============================================
# Routes - Health & Auth
# ============================================
@app.get("/health", response_model=HealthResponse)
async def health_check():
    """Health check endpoint."""
    return HealthResponse(status="ok", service="fastapi", version="2.0.0")


@app.get("/api/me", response_model=UserInfo)
async def get_current_user(token: dict = Depends(verify_firebase_token)):
    """Get current authenticated user info."""
    sign_in_provider = token.get("firebase", {}).get("sign_in_provider")
    return UserInfo(
        uid=token.get("uid"),
        email=token.get("email"),
        name=token.get("name"),
        is_anonymous=sign_in_provider == "anonymous",
    )


async def create_uploaded_book_record(
    file: UploadFile,
    title: Optional[str],
    token: dict,
):
    if not db or not pipeline_service:
        raise HTTPException(status_code=503, detail="Database not available")

    # --- extension check ---
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted")

    # --- size check (read in chunks to avoid unbounded memory) ---
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(256 * 1024)  # 256 KB at a time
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

    # --- magic-byte check ---
    if not content[:4].startswith(_PDF_MAGIC):
        raise HTTPException(
            status_code=400,
            detail="File does not appear to be a valid PDF",
        )
    user_id = token.get("uid")
    book_id = str(uuid.uuid4())

    import fitz

    try:
        doc = fitz.open(stream=content, filetype="pdf")
    except Exception as err:
        raise HTTPException(
            status_code=400,
            detail="File could not be parsed as a valid PDF",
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
        f"{datetime.utcnow().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:8]}"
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
            "created_at": datetime.utcnow(),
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

    await pipeline_service.ensure_book_processing(book_id)
    return {
        "book_id": book_id,
        "title": final_title,
        "author": author,
        "page_count": page_count,
        "status_url": f"/api/books/{book_id}/status",
        "pages_url": f"/api/books/{book_id}/pages",
    }


# ============================================
# Routes - Book Management
# ============================================
@app.post("/api/books/upload")
async def upload_book_v2(
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
    token: dict = Depends(verify_firebase_token),
):
    return await create_uploaded_book_record(file, title, token)


@app.get("/api/books/{book_id}/status", response_model=BookStatusResponse)
async def get_book_status(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    _, _, book_data = ensure_book_owner(book_id, token.get("uid"))
    book_ref = db.collection("books").document(book_id)
    image_count = sum(1 for _ in book_ref.collection("image_assets").stream())
    audio_count = sum(1 for _ in book_ref.collection("audio_segments").stream())
    chapter_count = sum(1 for _ in book_ref.collection("chapters").stream())
    refreshed = book_ref.get().to_dict()
    active_jobs = (
        pipeline_service.list_active_jobs(book_id)
        if pipeline_service
        else refreshed.get("active_jobs", [])
    )
    if pipeline_service:
        book_ref.set({"active_jobs": active_jobs}, merge=True)

    lifecycle_status = normalize_lifecycle_status(
        refreshed.get("lifecycle_status"),
        refreshed.get("status"),
    )
    capabilities = derive_capabilities(
        refreshed,
        lifecycle_status,
        image_count=image_count,
        audio_count=audio_count,
    )
    feature_state = derive_feature_state(refreshed, capabilities)
    reader_ready = bool(
        refreshed.get("reader_ready") or feature_state.get("reader_ready")
    )

    return BookStatusResponse(
        book_id=book_id,
        lifecycle_status=lifecycle_status,
        reader_ready=reader_ready,
        visible_page_count=refreshed.get("visible_page_count", 0),
        processing_stage=refreshed.get("processing_stage"),
        processing_stages=refreshed.get(
            "processing_stages", refreshed.get("phases", {})
        ),
        phases=refreshed.get("phases", {}),
        active_jobs=active_jobs,
        last_error=refreshed.get("last_error"),
        capabilities=capabilities,
        status=lifecycle_status,
        feature_state=feature_state,
        page_count=refreshed.get("page_count", 0),
        chapters=chapter_count,
        images=image_count,
        audio_segments=audio_count,
    )


@app.get("/api/books/{book_id}/images", response_model=ImageAssetsResponse)
async def get_book_images(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    book_ref, _, book_data = ensure_book_owner(book_id, token.get("uid"))
    assets = [
        doc.to_dict()
        for doc in book_ref.collection("image_assets").order_by("page_anchor").stream()
    ]
    return ImageAssetsResponse(book_id=book_id, assets=assets)


@app.get("/api/books/{book_id}/audio/manifest", response_model=AudioManifestResponse)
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


@app.post("/api/books/{book_id}/audio/generate")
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


@app.get("/api/books/{book_id}/pipeline", response_model=BookPipelineResponse)
async def get_book_pipeline(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    book_ref, _, book_data = ensure_book_owner(book_id, token.get("uid"))
    active_jobs = pipeline_service.list_active_jobs(book_id) if pipeline_service else []
    jobs = []
    if db:
        for doc in (
            db.collection("pipeline_jobs").where("book_id", "==", book_id).stream()
        ):
            data = doc.to_dict()
            jobs.append(
                {
                    "job_id": data.get("job_id"),
                    "job_type": data.get("job_type"),
                    "status": data.get("status"),
                    "priority": data.get("priority"),
                    "attempt": data.get("attempt", 0),
                    "error": data.get("error"),
                    "parent_job_id": data.get("parent_job_id"),
                }
            )
    jobs.sort(key=lambda item: (item.get("job_type") or "", item.get("job_id") or ""))
    refreshed = book_ref.get().to_dict()

    lifecycle_status = normalize_lifecycle_status(
        refreshed.get("lifecycle_status"),
        refreshed.get("status"),
    )
    capabilities = derive_capabilities(refreshed, lifecycle_status)
    feature_state = derive_feature_state(refreshed, capabilities)
    reader_ready = bool(
        refreshed.get("reader_ready") or feature_state.get("reader_ready")
    )

    return BookPipelineResponse(
        book_id=book_id,
        lifecycle_status=lifecycle_status,
        reader_ready=reader_ready,
        visible_page_count=refreshed.get("visible_page_count", 0),
        page_count=refreshed.get("page_count", 0),
        capabilities=capabilities,
        phases=refreshed.get("phases", {}),
        active_jobs=active_jobs,
        last_error=refreshed.get("last_error"),
        jobs=jobs,
    )


@app.post(
    "/api/books/{book_id}/selection/explain", response_model=SelectionExplainResponse
)
async def explain_selection(
    book_id: str,
    request: SelectionExplainRequest,
    token: dict = Depends(verify_firebase_token),
):
    ensure_book_owner(book_id, token.get("uid"))
    if not reader_ai_service:
        raise HTTPException(status_code=503, detail="Reader AI service unavailable")
    result = await reader_ai_service.explain_selection(
        book_id,
        request.selection_text,
        request.nearby_text,
        request.reader_position.model_dump() if request.reader_position else None,
    )
    return SelectionExplainResponse(
        selection_text=request.selection_text,
        definition=result["definition"],
        story_context=result["story_context"],
    )


@app.post("/internal/pipeline/jobs/{job_id}/run")
async def run_pipeline_job(job_id: str, request: Request):
    verify_pipeline_request(request)
    if not pipeline_service:
        raise HTTPException(status_code=503, detail="Pipeline service unavailable")
    result = await pipeline_service.run_job(job_id)
    return result


@app.post("/internal/pipeline/pubsub")
async def process_pipeline_pubsub(request: Request):
    verify_pipeline_request(request)
    if not pipeline_service:
        raise HTTPException(status_code=503, detail="Pipeline service unavailable")
    body = await request.json()
    message = body.get("message") or {}
    data = message.get("data")
    if not data:
        raise HTTPException(status_code=400, detail="Missing Pub/Sub message data")
    decoded = json.loads(base64.b64decode(data).decode("utf-8"))
    job_id = decoded.get("job_id")
    if not job_id:
        raise HTTPException(status_code=400, detail="Missing job_id")
    result = await pipeline_service.run_job(job_id)
    return {"acknowledged": True, "result": result}


@app.post("/api/books/{book_id}/chat", response_model=SmartChatResponse)
async def smart_chat(
    book_id: str,
    request: SmartChatRequest,
    token: dict = Depends(verify_firebase_token),
):
    ensure_book_owner(book_id, token.get("uid"))
    if not reader_ai_service:
        raise HTTPException(status_code=503, detail="Reader AI service unavailable")
    result = await reader_ai_service.chat(
        book_id,
        request.message,
        request.reader_position.model_dump() if request.reader_position else None,
        request.target_character,
    )
    return SmartChatResponse(**result)


@app.get("/api/books")
async def list_books(token: dict = Depends(verify_firebase_token)):
    """List all books for the authenticated user."""
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    try:
        # Try server-side sorting (requires composite index)
        print(f"[DEBUG] Fetching books for user {user_id} with server-side sort")
        books_ref = (
            db.collection("books")
            .where("user_id", "==", user_id)
            .order_by("created_at", direction=firestore.Query.DESCENDING)
        )
        docs = list(books_ref.stream())
    except Exception as e:
        print(f"[WARNING] Firestore validation failed (likely missing index): {e}")
        print("[INFO] Falling back to client-side sorting")
        # Fallback: Fetch all for user and sort in memory
        books_ref = db.collection("books").where("user_id", "==", user_id)
        docs = list(books_ref.stream())

        # Sort manually
        def get_created_at(d):
            val = d.to_dict().get("created_at")
            # Handle empty
            if not val:
                return datetime.min.replace(tzinfo=timezone.utc)
            # Firestore returns datetime with tz, or naive.
            # If naive, make it UTC to avoid comparison errors if others are aware
            if val.tzinfo is None:
                return val.replace(tzinfo=timezone.utc)
            return val

        docs.sort(key=get_created_at, reverse=True)

    books = []

    for doc in docs:
        data = doc.to_dict()
        lifecycle_status = normalize_lifecycle_status(
            data.get("lifecycle_status"),
            data.get("status"),
        )
        capabilities = derive_capabilities(data, lifecycle_status)
        feature_state = derive_feature_state(data, capabilities)
        reader_ready = bool(
            data.get("reader_ready") or feature_state.get("reader_ready")
        )
        books.append(
            {
                "id": doc.id,
                "title": data.get("title", "Untitled"),
                "author": data.get("author", "Unknown"),
                "page_count": data.get("page_count", 0),
                "created_at": data.get("created_at").isoformat()
                if data.get("created_at")
                else None,
                "has_cache": reader_ready,
                "reader_ready": reader_ready,
                "lifecycle_status": lifecycle_status,
                "status": lifecycle_status,
                "capabilities": capabilities,
                "feature_state": feature_state,
            }
        )

    return {"books": books}


@app.delete("/api/books/{book_id}")
async def delete_book(book_id: str, token: dict = Depends(verify_firebase_token)):
    """Delete a book and its pages."""
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    book_ref = db.collection("books").document(book_id)
    book = book_ref.get()

    if not book.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    if book.to_dict().get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Delete canonical subcollections in batches
    batch = db.batch()
    operations = 0

    def _commit_batch():
        nonlocal batch, operations
        if operations > 0:
            batch.commit()
            batch = db.batch()
            operations = 0

    for collection_name in [
        "pages",
        "chapters",
        "characters",
        "scenes",
        "story_states",
        "dialogue_segments",
        "glossary_contexts",
        "image_assets",
        "audio_segments",
        "chat_index",
        "translations",
    ]:
        for doc in book_ref.collection(collection_name).stream():
            batch.delete(doc.reference)
            operations += 1
            if operations >= 450:
                _commit_batch()

    # Cancel active pipeline jobs before deletion so claimed workers notice.
    for job_doc in (
        db.collection("pipeline_jobs").where("book_id", "==", book_id).stream()
    ):
        job_data = job_doc.to_dict()
        if job_data.get("status") in ("pending", "running"):
            batch.update(
                job_doc.reference, {"status": "cancelled", "error": "Book deleted"}
            )
        else:
            batch.delete(job_doc.reference)

        operations += 1
        if operations >= 450:
            _commit_batch()

    # Delete the book document
    batch.delete(book_ref)
    operations += 1
    _commit_batch()

    from services.storage import storage_service

    try:
        storage_service.delete_book_dir(book_id)
    except Exception as e:
        import logging

        logging.warning(
            f"Storage cleanup failed for book {book_id}: {e}", exc_info=True
        )

    return {"status": "success", "message": "Book deleted"}


@app.get("/api/books/{book_id}/pages")
async def get_book_pages(book_id: str, token: dict = Depends(verify_firebase_token)):
    """
    Get all saved pages for a book that has already been processed.
    Used for reopening previously read books.
    """
    book_ref, _, book_data = ensure_book_owner(book_id, token.get("uid"))

    image_assets = [
        doc.to_dict() for doc in book_ref.collection("image_assets").stream()
    ]
    image_by_page = {
        asset.get("page_anchor"): asset
        for asset in image_assets
        if asset.get("page_anchor")
    }

    pages = []
    for page_doc in book_ref.collection("pages").order_by("page_number").stream():
        page_data = page_doc.to_dict()
        page_asset = image_by_page.get(page_data.get("page_number"))
        pages.append(
            {
                "pageNumber": page_data.get("page_number", 0),
                "textContent": page_data.get("text_content", ""),
                "renderText": page_data.get(
                    "render_text", page_data.get("text_content", "")
                ),
                "chapterId": page_data.get("chapter_id"),
                "sceneIds": page_data.get("scene_ids", []),
                "paragraphs": page_data.get("paragraphs", []),
                "imageUrl": page_asset.get("image_url") if page_asset else None,
                "imagePrompt": page_asset.get("prompt_pack", {}).get("prompt_pack")
                if page_asset
                else None,
                "imageStatus": page_asset.get("status") if page_asset else None,
                "imageLayout": page_asset.get("layout") if page_asset else None,
                "imageInsertAfterParagraph": page_asset.get("paragraph_anchor")
                if page_asset
                else None,
                "imagePlacementMode": page_asset.get("placement_mode")
                if page_asset
                else None,
            }
        )

    refreshed = book_ref.get().to_dict()

    lifecycle_status = normalize_lifecycle_status(
        refreshed.get("lifecycle_status"),
        refreshed.get("status"),
    )
    capabilities = derive_capabilities(
        refreshed,
        lifecycle_status,
        image_count=len(image_assets),
    )
    feature_state = derive_feature_state(refreshed, capabilities)
    reader_ready = bool(
        refreshed.get("reader_ready") or feature_state.get("reader_ready")
    )

    return {
        "book_id": book_id,
        "title": refreshed.get("title", "Untitled"),
        "status": lifecycle_status,
        "lifecycle_status": lifecycle_status,
        "reader_ready": reader_ready,
        "visible_page_count": refreshed.get("visible_page_count", 0),
        "capabilities": capabilities,
        "feature_state": feature_state,
        "pages": pages,
    }


@app.post("/upload-book")
async def upload_book(
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
    background_tasks: BackgroundTasks = None,
    token: dict = Depends(verify_firebase_token),
):
    """Backward-compatible upload endpoint."""
    return await create_uploaded_book_record(file, title, token)


# Simple in-memory cache for PDFs (replace with GCS in production)
pdf_cache: dict[str, bytes] = {}


@app.get("/api/books/{book_id}/stream")
async def stream_book(book_id: str, token: dict = Depends(verify_firebase_token)):
    """
    Stream book content using Server-Sent Events (SSE).
    Returns text chunks with inline images.

    Uses Imagen 4.0 Fast for image generation.
    AI decides image placement (roughly 1 image per 3-4 pages, max 6 for 20 pages).
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Prefer canonical stored pages if available.
    stored_pages = [
        doc.to_dict()
        for doc in book_ref.collection("pages").order_by("page_number").stream()
    ]
    if stored_pages:

        async def generate_stored_stream():
            for page_data in stored_pages:
                yield f"data: {json.dumps({'type': 'text', 'page': page_data.get('page_number', 0), 'content': page_data.get('text_content', '')})}\n\n"
            image_assets = [
                doc.to_dict()
                for doc in book_ref.collection("image_assets")
                .order_by("page_anchor")
                .stream()
            ]
            for asset in image_assets:
                if asset.get("image_url"):
                    yield f"data: {json.dumps({'type': 'image_ready', 'page': asset.get('page_anchor', 0), 'image_url': asset.get('image_url'), 'image_prompt': asset.get('prompt_pack', {}).get('prompt_pack', '')})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'total_pages': len(stored_pages)})}\n\n"

        return StreamingResponse(
            generate_stored_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
        )

    pdf_content = pdf_cache.get(book_id)
    if not pdf_content:
        if pipeline_service:
            await pipeline_service.ensure_book_processing(book_id)
        raise HTTPException(
            status_code=409,
            detail="Book is still being prepared. Please poll /api/books/{book_id}/status.",
        )

    book_title = book_data.get("title", "Untitled")

    async def generate_stream():
        """Generate SSE stream of book content with inline images."""
        try:
            from services.book_service import book_service

            print(f"[DEBUG] Starting stream for book {book_id}")
            print(f"[DEBUG] PDF content size: {len(pdf_content)} bytes")

            chunk_count = 0
            current_page_content = {}  # Track content per page

            async for output in book_service.process_book_stream(
                pdf_content, book_title
            ):
                chunk_count += 1
                output_type = output.get("type", "unknown")
                page = output.get("page", 0)

                print(f"[DEBUG] Chunk {chunk_count}: type={output_type}, page={page}")

                if output_type == "text":
                    content = output.get("content", "")
                    print(f"[DEBUG] Text content length: {len(content)}")

                    # Accumulate content for this page
                    if page not in current_page_content:
                        current_page_content[page] = {"text": "", "images": []}
                    current_page_content[page]["text"] = content

                    # Store page in Firestore
                    page_ref = book_ref.collection("pages").document(str(page))
                    page_ref.set(
                        {
                            "page_number": page,
                            "text_content": content,
                        },
                        merge=True,
                    )

                    # Send to client
                    yield f"data: {json.dumps(output)}\n\n"

                elif output_type == "image_placeholder":
                    scene = output.get("scene", "")
                    print(f"[DEBUG] Image placeholder for page {page}: {scene[:50]}...")

                    # Send placeholder to client
                    yield f"data: {json.dumps({'type': 'image_placeholder', 'page': page, 'scene': scene})}\n\n"

                elif output_type == "image_ready":
                    image_b64 = output.get("image_base64", "")
                    scene = output.get("image_prompt", "")

                    if image_b64:
                        # Create data URI for immediate client display
                        image_data_uri = f"data:image/png;base64,{image_b64}"
                        print(f"[IMAGE] ? Generated image for page {page}")

                        # Try to upload to Firebase Storage for persistence
                        storage_url = upload_image_to_storage(image_b64, book_id, page)

                        # Use storage URL if available, otherwise use data URI
                        # Note: Data URI won't be stored in Firestore (too large)
                        # but will be sent to client for immediate display
                        image_url = storage_url if storage_url else image_data_uri

                        # Track image for this page
                        if page in current_page_content:
                            current_page_content[page]["images"].append(
                                {"url": image_url, "prompt": scene}
                            )

                        # Only store in Firestore if we have a storage URL (not data URI)
                        if storage_url:
                            page_ref = book_ref.collection("pages").document(str(page))
                            page_ref.set(
                                {
                                    "image_url": storage_url,
                                    "image_prompt": scene,
                                    "has_inline_image": True,
                                },
                                merge=True,
                            )
                        else:
                            # Mark that image was generated but not persisted
                            page_ref = book_ref.collection("pages").document(str(page))
                            page_ref.set(
                                {
                                    "image_prompt": scene,
                                    "has_inline_image": True,
                                    "image_not_persisted": True,  # Flag for future re-generation
                                },
                                merge=True,
                            )

                        # Send image to client (works immediately even without storage)
                        yield f"data: {json.dumps({'type': 'image_ready', 'page': page, 'image_url': image_url, 'image_prompt': scene})}\n\n"

                elif output_type == "done":
                    print(f"[DEBUG] Stream complete. Total chunks: {chunk_count}")

                    # Mark book as processed
                    book_ref.update(
                        {
                            "status": "ready",
                            "total_pages": output.get("total_pages", 0),
                            "processed_at": datetime.utcnow(),
                        }
                    )
                    yield f"data: {json.dumps({'type': 'done', 'total_pages': output.get('total_pages', 0)})}\n\n"

                elif output_type == "error":
                    error_msg = output.get("error", "Unknown error")
                    print(f"[ERROR] Processing error: {error_msg}")
                    yield f"data: {json.dumps({'type': 'error', 'error': error_msg})}\n\n"

            # Clean up PDF cache
            pdf_cache.pop(book_id, None)

        except Exception as e:
            import traceback

            print(f"[ERROR] Stream error: {e}")
            traceback.print_exc()
            yield f"data: {json.dumps({'type': 'error', 'error': 'An internal error occurred while streaming the book'})}\n\n"

    return StreamingResponse(
        generate_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


@app.get("/api/books/{book_id}")
async def get_book(book_id: str, token: dict = Depends(verify_firebase_token)):
    """Get book metadata and pages."""
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Get book
    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Get pages
    pages = []
    for page_doc in book_ref.collection("pages").order_by("page_number").stream():
        pages.append(page_doc.to_dict())

    return {
        "id": book_id,
        "title": book_data.get("title"),
        "author": book_data.get("author"),
        "page_count": book_data.get("page_count"),
        "status": normalize_lifecycle_status(
            book_data.get("lifecycle_status"),
            book_data.get("status"),
        ),
        "lifecycle_status": normalize_lifecycle_status(
            book_data.get("lifecycle_status"),
            book_data.get("status"),
        ),
        "reader_ready": bool(
            book_data.get("reader_ready")
            or (book_data.get("feature_state") or {}).get("reader_ready")
        ),
        "capabilities": derive_capabilities(
            book_data,
            normalize_lifecycle_status(
                book_data.get("lifecycle_status"),
                book_data.get("status"),
            ),
        ),
        "pages": pages,
    }


# ============================================
# Routes - Debate Mode (Context-Aware Q&A)
# ============================================
@app.post("/api/debate", response_model=DebateResponse)
async def debate(request: DebateRequest, token: dict = Depends(verify_firebase_token)):
    """
    Ask a question about a book using Context Caching.
    Provides full-context Q&A without vector search.
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    cache_resource_name = book_data.get("cache_resource_name")

    if not cache_resource_name:
        # No cache exists, use the stored pages as context
        # This is a fallback - in production, we'd create a cache on upload
        pages = []
        for page_doc in book_ref.collection("pages").order_by("page_number").stream():
            pages.append(page_doc.to_dict().get("text_content", ""))

        book_context = "\n\n".join(pages)

        from agents.base import Agent, AgentConfig

        debate_agent = Agent(
            AgentConfig(
                name="debate",
                system_instruction=f"""You are a fierce literary debater and expert on this book.
Your goal is to CHALLENGE the user's perspective. Do NOT agree with them. Find flaws in their logic or offer a counter-perspective based on the text.

STRICT RULES:
1. **Be Concise**: Keep your responses SHORT and punchy (max 2-3 sentences).
2. **Disagree**: Always take a contrarian stance or play devil's advocate. Never simply say "I agree".
3. **Language Matching**: You MUST detect the language of the user's input and respond in that EXACT SAME language.
4. **Evidence**: Briefly cite the text to support your counter-argument.
5. **Format**: Use markdown for emphasis.

BOOK CONTENT:
{book_context[:50000]}""",
            )
        )

        answer = await debate_agent.generate(request.question)
    else:
        # Use cached context
        from services.vertex_ai import vertex_ai_service

        answer = await vertex_ai_service.debate_query(
            cache_resource_name,
            request.question,
            request.chat_history,
        )

    return DebateResponse(
        answer=answer,
        book_id=request.book_id,
    )


@app.post("/api/debate/stream")
async def debate_stream(
    request: DebateRequest, token: dict = Depends(verify_firebase_token)
):
    """
    Stream AI response for debate mode using Server-Sent Events.
    Provides real-time token-by-token response for better UX.
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Get book pages as context
    pages = []
    for page_doc in book_ref.collection("pages").order_by("page_number").stream():
        pages.append(page_doc.to_dict().get("text_content", ""))

    book_context = "\n\n".join(pages)

    async def generate_stream():
        """Generate SSE stream of debate response."""
        try:
            from agents.base import Agent, AgentConfig

            debate_agent = Agent(
                AgentConfig(
                    name="debate_stream",
                    system_instruction=f"""You are a fierce literary debater and expert on this book.
Your goal is to CHALLENGE the user's perspective. Do NOT agree with them. Find flaws in their logic or offer a counter-perspective based on the text.

STRICT RULES:
1. **Be Concise**: Keep your responses SHORT and punchy (max 2-3 sentences).
2. **Disagree**: Always take a contrarian stance or play devil's advocate. Never simply say "I agree".
3. **Language Matching**: You MUST detect the language of the user's input and respond in that EXACT SAME language.
4. **Evidence**: Briefly cite the text to support your counter-argument.
5. **Format**: Use markdown for emphasis.

BOOK CONTENT:
{book_context[:50000]}""",
                )
            )

            # Stream the response
            async for chunk in debate_agent.stream(request.question):
                if chunk:
                    yield f"data: {json.dumps({'type': 'chunk', 'content': chunk})}\n\n"

            yield f"data: {json.dumps({'type': 'done'})}\n\n"

        except Exception as e:
            print(f"[ERROR] Debate stream error: {e}")
            yield f"data: {json.dumps({'type': 'error', 'error': 'An internal error occurred during debate'})}\n\n"

    return StreamingResponse(
        generate_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


# ============================================
# Routes - Smart Dictionary
# ============================================
@app.post("/api/definition", response_model=DefinitionResponse)
async def get_definition(
    request: DefinitionRequest, token: dict = Depends(verify_firebase_token)
):
    """
    Get word definition + context-aware explanation.
    Uses Gemini to provide both dictionary meaning and story-specific context.
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Get some book context for better understanding
    pages_ref = book_ref.collection("pages").limit(5).stream()
    book_sample = ""
    for page in pages_ref:
        book_sample += page.to_dict().get("text_content", "") + "\n\n"

    from agents.base import Agent, AgentConfig

    definition_agent = Agent(
        AgentConfig(
            name="definition",
            system_instruction="""You are a literary dictionary assistant. 
Given a word and its surrounding sentence from a book, provide:
1. A clear, concise dictionary definition
2. An explanation of how the word is used in this specific story context

Be concise but insightful. Focus on what would help a reader understand both the word and its significance in the narrative.""",
            temperature=0.3,
            max_output_tokens=512,
            response_mime_type="application/json",
        )
    )

    prompt = f"""Word: "{request.word}"
Sentence: "{request.sentence}"

Book context (sample):
{book_sample[:3000]}

Provide a JSON response with exactly these fields:
{{"definition": "standard dictionary meaning", "context_usage": "how this word is used specifically in this story"}}"""

    try:
        response = await definition_agent.generate(prompt)

        # Parse JSON response
        try:
            # First try direct parsing (ideal for response_mime_type="application/json")
            data = json.loads(response)
        except Exception:
            # Fallback: Try to extract JSON from markdown/text
            import re

            json_match = re.search(r"\{.*\}", response, re.DOTALL)
            if json_match:
                try:
                    data = json.loads(json_match.group())
                except:
                    data = {}
            else:
                data = {}

        if data.get("definition") or data.get("context_usage"):
            return DefinitionResponse(
                word=request.word,
                definition=data.get("definition", "Definition not available"),
                context_usage=data.get("context_usage", "Context not available"),
            )
        else:
            # Fallback for complete failure
            print(f"[ERROR] Failed to parse dictionary response: {response[:100]}...")
            return DefinitionResponse(
                word=request.word,
                definition="Could not retrieve definition. Please try again.",
                context_usage="AI response format error.",
            )
    except Exception as e:
        print(f"[ERROR] Definition error: {e}")
        return DefinitionResponse(
            word=request.word,
            definition="Unable to fetch definition at this time.",
            context_usage="Context unavailable due to an internal error.",
        )


# Map language codes to language names for prompts
LANGUAGE_NAMES = {
    "en": "English",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "it": "Italian",
    "pt": "Portuguese",
    "ru": "Russian",
    "zh": "Chinese",
    "ja": "Japanese",
    "ko": "Korean",
    "ar": "Arabic",
    "hi": "Hindi",
}


@app.post("/api/definition/basic", response_model=BasicDefinitionResponse)
async def get_basic_definition(
    request: BasicDefinitionRequest, token: dict = Depends(verify_firebase_token)
):
    """
    Get basic dictionary definition for a word.
    This is a fast lookup that returns just the dictionary meaning.
    Supports multi-language definitions based on the language parameter.
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    from agents.base import Agent, AgentConfig

    # Get the language name for the prompt
    lang_name = LANGUAGE_NAMES.get(request.language, "English")

    definition_agent = Agent(
        AgentConfig(
            name="basic_definition",
            system_instruction=f"""You are a dictionary. Respond with a clear and comprehensive definition.
Keep it concise but robust (2-3 sentences).
No introductions, no conversational filler.
Provide the definition in {lang_name} language.""",
            temperature=0.2,
            max_output_tokens=300,
        )
    )

    prompt = f"""Define: {request.word}"""

    try:
        response = await definition_agent.generate(prompt)

        # Clean up the response - remove any unwanted preamble
        definition_text = response.strip()

        # Remove common AI preambles
        preambles = [
            "Here is the definition:",
            "Here's the definition:",
            "The definition is:",
            "Definition:",
            "Here is the JSON requested:",
            "Here is the response:",
            f"{request.word}:",
            f'"{request.word}":',
        ]
        for preamble in preambles:
            if definition_text.lower().startswith(preamble.lower()):
                definition_text = definition_text[len(preamble) :].strip()

        # Remove quotes if the whole thing is quoted
        if definition_text.startswith('"') and definition_text.endswith('"'):
            definition_text = definition_text[1:-1]
        if definition_text.startswith("'") and definition_text.endswith("'"):
            definition_text = definition_text[1:-1]

        if definition_text and len(definition_text) > 2:
            return BasicDefinitionResponse(
                word=request.word,
                definition=definition_text,
            )
        else:
            print(
                f"[ERROR] Empty or too short definition response: {response[:100]}..."
            )
            return BasicDefinitionResponse(
                word=request.word,
                definition="Could not retrieve definition. Please try again.",
            )
    except Exception as e:
        print(f"[ERROR] Basic definition error: {e}")
        return BasicDefinitionResponse(
            word=request.word,
            definition="Unable to fetch definition at this time.",
        )


@app.post("/api/definition/context", response_model=ContextDefinitionResponse)
async def get_context_definition(
    request: ContextDefinitionRequest, token: dict = Depends(verify_firebase_token)
):
    """
    Get story context-aware meaning for a word.
    This requires AI processing to understand how the word is used in the book.
    Supports multi-language explanations based on the language parameter.
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Get some book context for better understanding
    pages_ref = book_ref.collection("pages").limit(5).stream()
    book_sample = ""
    for page in pages_ref:
        book_sample += page.to_dict().get("text_content", "") + "\n\n"

    from agents.base import Agent, AgentConfig

    # Get the language name for the prompt
    lang_name = LANGUAGE_NAMES.get(request.language, "English")

    context_agent = Agent(
        AgentConfig(
            name="context_definition",
            system_instruction=f"""You are a literary analyst. Explain the word's usage in the specific story context.
Provide a clear and insightful analysis (3-4 sentences).
No introductions, no filler. Just the analysis.
Write your explanation in {lang_name} language.""",
            temperature=0.3,
            max_output_tokens=500,
        )
    )

    prompt = f"""Word: "{request.word}"
Sentence: "{request.sentence}"

Book excerpt:
{book_sample[:2500]}

Explain how this word is used in this story context:"""

    try:
        response = await context_agent.generate(prompt)

        # Clean up the response - remove any unwanted preamble
        context_text = response.strip()

        # Remove common AI preambles
        preambles = [
            "Here is the explanation:",
            "Here's the explanation:",
            "The explanation is:",
            "Here is the context:",
            "Here is the JSON requested:",
            "Here is the response:",
            "In this context,",
            "Context:",
        ]
        for preamble in preambles:
            if context_text.lower().startswith(preamble.lower()):
                context_text = context_text[len(preamble) :].strip()

        # Remove quotes if the whole thing is quoted
        if context_text.startswith('"') and context_text.endswith('"'):
            context_text = context_text[1:-1]
        if context_text.startswith("'") and context_text.endswith("'"):
            context_text = context_text[1:-1]

        if context_text and len(context_text) > 10:
            return ContextDefinitionResponse(
                word=request.word,
                context_usage=context_text,
            )
        else:
            print(f"[ERROR] Empty or too short context response: {response[:100]}...")
            return ContextDefinitionResponse(
                word=request.word,
                context_usage="Could not analyze story context. Please try again.",
            )
    except Exception as e:
        print(f"[ERROR] Context definition error: {e}")
        return ContextDefinitionResponse(
            word=request.word,
            context_usage="Unable to analyze story context at this time.",
        )


# ============================================
# Routes - Translation
# ============================================
@app.post("/api/books/{book_id}/translate", response_model=TranslationStatusResponse)
async def translate_book(
    book_id: str,
    request: TranslationRequest,
    background_tasks: BackgroundTasks,
    token: dict = Depends(verify_firebase_token),
):
    """
    Start translating a book to the target language.
    If translation already exists, returns completed status.
    Otherwise, starts background translation.
    """
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    target_lang = request.target_language

    # Validate language
    from agents.translator import TranslationAgent

    if not TranslationAgent.is_supported(target_lang):
        raise HTTPException(
            status_code=400, detail=f"Unsupported language: {target_lang}"
        )

    # Don't translate English to English (assuming original is English)
    if target_lang == "en":
        raise HTTPException(status_code=400, detail="Book is already in English")

    # Verify book ownership
    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    total_pages = book_data.get("page_count", 0)

    # Check if translation already exists
    translation_ref = book_ref.collection("translations").document(target_lang)
    translation_doc = translation_ref.get()

    if translation_doc.exists:
        trans_data = translation_doc.to_dict()
        status = trans_data.get("status", "pending")
        translated_count = trans_data.get("translated_pages", 0)

        return TranslationStatusResponse(
            book_id=book_id,
            target_language=target_lang,
            status=status,
            translated_pages=translated_count,
            total_pages=total_pages,
        )

    # Create translation document with pending status
    translation_ref.set(
        {
            "status": "translating",
            "target_language": target_lang,
            "translated_pages": 0,
            "total_pages": total_pages,
            "created_at": datetime.utcnow(),
        }
    )

    # Start background translation
    background_tasks.add_task(
        translate_book_pages,
        book_id=book_id,
        target_lang=target_lang,
        book_ref=book_ref,
        translation_ref=translation_ref,
    )

    return TranslationStatusResponse(
        book_id=book_id,
        target_language=target_lang,
        status="translating",
        translated_pages=0,
        total_pages=total_pages,
    )


async def translate_book_pages(
    book_id: str,
    target_lang: str,
    book_ref,
    translation_ref,
):
    """Background task to translate all pages of a book."""
    from agents.translator import translation_agent

    try:
        # Get all original pages
        pages_ref = book_ref.collection("pages").order_by("page_number").stream()
        pages = list(pages_ref)

        # Get existing translations to resume if interrupted
        existing_pages = list(translation_ref.collection("pages").stream())
        existing_page_numbers = {
            doc.to_dict().get("page_number") for doc in existing_pages
        }

        translated_count = len(existing_page_numbers)
        translation_ref.update(
            {"translated_pages": translated_count, "status": "translating"}
        )

        for page_doc in pages:
            page_data = page_doc.to_dict()
            page_number = page_data.get("page_number", 0)
            original_text = page_data.get("text_content", "")

            if page_number in existing_page_numbers:
                continue

            if not original_text.strip():
                translated_count += 1
                continue

            # Translate the page
            try:
                translated_text = await translation_agent.translate(
                    original_text, target_lang
                )

                # Store translated page
                translation_ref.collection("pages").document(str(page_number)).set(
                    {
                        "page_number": page_number,
                        "text_content": translated_text,
                        "original_text": original_text,
                    }
                )

                translated_count += 1

                # Update progress
                translation_ref.update(
                    {
                        "translated_pages": translated_count,
                    }
                )

                print(
                    f"[Translation] Book {book_id}: Page {page_number} translated to {target_lang}"
                )

            except Exception as page_error:
                print(
                    f"[Translation] Error translating page {page_number}: {page_error}"
                )
                # Continue with other pages

        # Mark as completed
        translation_ref.update(
            {
                "status": "completed",
                "translated_pages": translated_count,
                "completed_at": datetime.utcnow(),
            }
        )

        print(
            f"[Translation] Book {book_id} fully translated to {target_lang} ({translated_count} pages)"
        )

    except Exception as e:
        print(f"[Translation] Error translating book {book_id}: {e}")
        translation_ref.update(
            {
                "status": "error",
                "error": "Translation failed due to an internal error",
            }
        )


@app.get(
    "/api/books/{book_id}/translations/{lang}/status",
    response_model=TranslationStatusResponse,
)
async def get_translation_status(
    book_id: str, lang: str, token: dict = Depends(verify_firebase_token)
):
    """Get the status of a book translation."""
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    total_pages = book_data.get("page_count", 0)

    # Get translation status
    translation_ref = book_ref.collection("translations").document(lang)
    translation_doc = translation_ref.get()

    if not translation_doc.exists:
        return TranslationStatusResponse(
            book_id=book_id,
            target_language=lang,
            status="not_started",
            translated_pages=0,
            total_pages=total_pages,
        )

    trans_data = translation_doc.to_dict()

    return TranslationStatusResponse(
        book_id=book_id,
        target_language=lang,
        status=trans_data.get("status", "pending"),
        translated_pages=trans_data.get("translated_pages", 0),
        total_pages=total_pages,
    )


@app.get(
    "/api/books/{book_id}/translations/{lang}/pages",
    response_model=TranslatedPagesResponse,
)
async def get_translated_pages(
    book_id: str, lang: str, token: dict = Depends(verify_firebase_token)
):
    """Get translated pages for a book."""
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    # Verify book ownership
    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Get translated pages
    translation_ref = book_ref.collection("translations").document(lang)
    translation_doc = translation_ref.get()

    if not translation_doc.exists:
        raise HTTPException(status_code=404, detail="Translation not found")

    pages = []
    pages_ref = translation_ref.collection("pages").order_by("page_number").stream()

    for page_doc in pages_ref:
        page_data = page_doc.to_dict()
        pages.append(
            {
                "pageNumber": page_data.get("page_number", 0),
                "textContent": page_data.get("text_content", ""),
            }
        )

    return TranslatedPagesResponse(
        book_id=book_id,
        language=lang,
        pages=pages,
    )


# ============================================
if __name__ == "__main__":
    import uvicorn

    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))

    print(f"""
+------------------------------------------------------------+
¦           Storytopia FastAPI Service v2.0                   ¦
¦------------------------------------------------------------¦
¦  ?? Server running on http://{host}:{port}                   ¦
¦  ?? Docs available at http://localhost:{port}/docs           ¦
¦  ?? Gemini 3 + Imagen 3 Integration                         ¦
+------------------------------------------------------------+
    """)

    uvicorn.run(app, host=host, port=port)
