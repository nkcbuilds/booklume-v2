import os
from pathlib import Path
from typing import Optional
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

import firebase_admin
from firebase_admin import credentials, auth, firestore, storage

from services import CanonicalBookPipeline, ReaderAIService
from services.canonical_pipeline import PIPELINE_PUSH_TOKEN

# ============================================
# Firebase Admin SDK Initialization
# ============================================
cred_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
project_id = os.getenv("GCP_PROJECT_ID")

STORAGE_BUCKET = (
    os.getenv("FIREBASE_STORAGE_BUCKET")
    or (f"{project_id}.firebasestorage.app" if project_id else "")
).strip()

if cred_path and Path(cred_path).exists():
    if not firebase_admin._apps:
        cred = credentials.Certificate(cred_path)
        firebase_options = {}
        if STORAGE_BUCKET:
            firebase_options["storageBucket"] = STORAGE_BUCKET
        firebase_admin.initialize_app(cred, firebase_options)
    db = firestore.client()
    print("✓ Firebase Admin SDK initialized")
    if STORAGE_BUCKET:
        print(f"✓ Storage bucket configured: {STORAGE_BUCKET}")
    else:
        print("⚠️ Storage bucket not configured.")
else:
    db = None
    print("⚠️ Firebase credentials not found.")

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
            print("[STORAGE] ⚠️ Storage bucket not configured")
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
                    f"[STORAGE] ⚠️ Could not set ACL (Uniform Access enabled). Assuming bucket is public."
                )
            else:
                print(f"[STORAGE] ⚠️ Warning: make_public() failed: {e}")

        public_url = blob.public_url
        print(f"[STORAGE] ✓ Uploaded image for page {page_num}: {blob_name}")
        return public_url
    except Exception as e:
        print(f"[STORAGE] ❌ Failed to upload image: {e}")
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
    try:
        token = credentials.credentials
        decoded_token = auth.verify_id_token(token)
        return decoded_token
    except auth.InvalidIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
        )
    except auth.ExpiredIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired"
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication failed"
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
