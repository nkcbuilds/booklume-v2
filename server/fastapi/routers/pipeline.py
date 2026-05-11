import json
import base64
from fastapi import APIRouter, Depends, HTTPException, Request
from google.cloud.firestore_v1.base_query import FieldFilter
from deps import (
    db,
    pipeline_service,
    verify_firebase_token,
    ensure_book_owner,
    verify_pipeline_request,
    normalize_lifecycle_status,
    derive_capabilities,
    derive_feature_state,
)
from models import BookPipelineResponse

router = APIRouter()


@router.get("/api/books/{book_id}/pipeline", response_model=BookPipelineResponse)
async def get_book_pipeline(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    book_ref, _, _ = ensure_book_owner(book_id, token.get("uid"))
    active_jobs = pipeline_service.list_active_jobs(book_id) if pipeline_service else []
    jobs = []
    if db:
        for doc in (
            db.collection("pipeline_jobs")
            .where(filter=FieldFilter("book_id", "==", book_id))
            .stream()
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


@router.post("/internal/pipeline/jobs/{job_id}/run")
async def run_pipeline_job(job_id: str, request: Request):
    verify_pipeline_request(request)
    if not pipeline_service:
        raise HTTPException(status_code=503, detail="Pipeline service unavailable")
    result = await pipeline_service.run_job(job_id)
    return result


@router.post("/internal/pipeline/pubsub")
async def process_pipeline_pubsub(request: Request):
    verify_pipeline_request(request)
    if not pipeline_service:
        raise HTTPException(status_code=503, detail="Pipeline service unavailable")
    body = await request.json()
    message = body.get("message") or {}
    data = message.get("data")
    if not data:
        raise HTTPException(status_code=400, detail="Missing Pub/Sub message data")
    try:
        decoded = json.loads(base64.b64decode(data).decode("utf-8"))
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
        raise HTTPException(status_code=400, detail="Malformed Pub/Sub message data")
    job_id = decoded.get("job_id")
    if not job_id:
        raise HTTPException(status_code=400, detail="Missing job_id")
    result = await pipeline_service.run_job(job_id)
    return {"acknowledged": True, "result": result}
