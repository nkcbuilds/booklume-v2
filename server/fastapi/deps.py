import os
from pathlib import Path
from typing import Optional

import firebase_admin
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth, credentials, firestore, storage
from pydantic import BaseModel

from services import CanonicalBookPipeline, ReaderAIService
from services.canonical_pipeline import PIPELINE_PUSH_TOKEN

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# ============================================
# Firebase Admin SDK Initialization
# ============================================
cred_path_raw = (os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or "").strip()
cred_path = Path(cred_path_raw) if cred_path_raw else None
if cred_path and not cred_path.is_absolute():
    cred_path = (BASE_DIR / cred_path).resolve()

project_id = (os.getenv("GCP_PROJECT_ID") or "").strip()
STORAGE_BUCKET = (
    os.getenv("FIREBASE_STORAGE_BUCKET")
    or (f"{project_id}.firebasestorage.app" if project_id else "")
).strip()

if cred_path and cred_path.exists():
    if not firebase_admin._apps:
        cred = credentials.Certificate(str(cred_path))
        firebase_options = {}
        if project_id:
            firebase_options["projectId"] = project_id
        if STORAGE_BUCKET:
            firebase_options["storageBucket"] = STORAGE_BUCKET
        firebase_admin.initialize_app(cred, firebase_options)
    db = firestore.client()
    print("[Firebase] Admin SDK initialized")
    print(f"[Firebase] Project ID: {firebase_admin.get_app().project_id}")
    print(f"[Firebase] Credential path: {cred_path}")
    if STORAGE_BUCKET:
        print(f"[Firebase] Storage bucket configured: {STORAGE_BUCKET}")
    else:
        print("[Firebase] Storage bucket not configured.")
else:
    db = None
    print(
        "[Firebase] Credentials not found. "
        f"Looked for: {cred_path if cred_path else 'GOOGLE_APPLICATION_CREDENTIALS not set'}"
    )

pipeline_service = CanonicalBookPipeline(db) if db else None
reader_ai_service = ReaderAIService(db) if db else None

MAX_UPLOAD_BYTES: int = int(os.getenv("MAX_UPLOAD_BYTES", str(50 * 1024 * 1024)))
_PDF_MAGIC = b"%PDF"


def upload_image_to_storage(
    image_base64: str, book_id: str, page_num: int
) -> Optional[str]:
    import base64

    try:
        if not STORAGE_BUCKET:
            print("[STORAGE] Storage bucket not configured")
            return None

        bucket = storage.bucket()
        blob_name = f"books/{book_id}/images/page_{page_num}.png"
        blob = bucket.blob(blob_name)
        image_bytes = base64.b64decode(image_base64)
        blob.upload_from_string(image_bytes, content_type="image/png")

        try:
            blob.make_public()
        except Exception as e:
            if (
                "Cannot get legacy ACL" in str(e)
                or "uniform bucket-level access" in str(e).lower()
            ):
                print(
                    "[STORAGE] Could not set ACL (Uniform Access enabled). Assuming bucket is public."
                )
            else:
                print(f"[STORAGE] Warning: make_public() failed: {e}")

        public_url = blob.public_url
        print(f"[STORAGE] Uploaded image for page {page_num}: {blob_name}")
        return public_url
    except Exception as e:
        print(f"[STORAGE] Failed to upload image: {e}")
        import traceback

        traceback.print_exc()
        return None


# ============================================
# Authentication
# ============================================
security = HTTPBearer()


def verify_firebase_token(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    if not firebase_admin._apps:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is not configured on the server",
        )

    try:
        token = credentials.credentials.strip()
        decoded_token = auth.verify_id_token(
            token,
            app=firebase_admin.get_app(),
            clock_skew_seconds=60,
        )
        return decoded_token
    except auth.InvalidIdTokenError as exc:
        print(
            f"[Auth] Invalid token for project {firebase_admin.get_app().project_id}: {exc}"
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
        )
    except auth.ExpiredIdTokenError as exc:
        print(
            f"[Auth] Expired token for project {firebase_admin.get_app().project_id}: {exc}"
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired"
        )
    except auth.RevokedIdTokenError as exc:
        print(
            f"[Auth] Revoked token for project {firebase_admin.get_app().project_id}: {exc}"
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has been revoked"
        )
    except Exception as exc:
        print(
            "[Auth] Authentication service error for project "
            f"{firebase_admin.get_app().project_id}: {type(exc).__name__}: {exc}"
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service unavailable",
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
    if not PIPELINE_PUSH_TOKEN:
        raise HTTPException(
            status_code=503, detail="Pipeline authentication is not configured"
        )
    if request.headers.get("x-pipeline-token") != PIPELINE_PUSH_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid pipeline token")


# ============================================
# Shared Models and Utils
# ============================================
class ReaderPosition(BaseModel):
    page: Optional[int] = None
    chapter_id: Optional[str] = None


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
