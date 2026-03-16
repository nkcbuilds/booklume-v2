"""
Dedicated pipeline worker service for Pub/Sub-driven job execution.
"""

import base64
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request

load_dotenv()

import firebase_admin
from firebase_admin import credentials, firestore

from services import CanonicalBookPipeline
from services.canonical_pipeline import PIPELINE_PUSH_TOKEN


cred_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")

if cred_path and Path(cred_path).exists():
    cred = credentials.Certificate(cred_path)
    if not firebase_admin._apps:
        firebase_admin.initialize_app(cred)
    db = firestore.client()
else:
    db = None

pipeline_service = CanonicalBookPipeline(db) if db else None

app = FastAPI(
    title="BookLume Pipeline Worker",
    description="Worker service for durable pipeline job execution",
    version="1.0.0",
)


def verify_pipeline_request(request: Request) -> None:
    """Authenticate an internal pipeline request (fail-closed)."""
    if not PIPELINE_PUSH_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="Pipeline authentication is not configured",
        )
    if request.headers.get("x-pipeline-token") != PIPELINE_PUSH_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid pipeline token")


@app.get("/health")
async def health_check():
    return {
        "status": "ok" if pipeline_service else "degraded",
        "service": "pipeline-worker",
    }


@app.post("/internal/pipeline/jobs/{job_id}/run")
async def run_pipeline_job(job_id: str, request: Request):
    verify_pipeline_request(request)
    if not pipeline_service:
        raise HTTPException(status_code=503, detail="Pipeline service unavailable")
    return await pipeline_service.run_job(job_id)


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
    try:
        decoded = json.loads(base64.b64decode(data).decode("utf-8"))
    except (base64.binascii.Error, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(status_code=400, detail=f"Malformed Pub/Sub payload: {exc}")
    job_id = decoded.get("job_id")
    if not job_id:
        raise HTTPException(status_code=400, detail="Missing job_id")
    result = await pipeline_service.run_job(job_id)
    return {"acknowledged": True, "result": result}
