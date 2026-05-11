"""
Canonical book ingestion pipeline.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import fitz
from google.cloud import pubsub_v1
from google.cloud import firestore as g_firestore
from google.cloud.firestore_v1.base_query import FieldFilter
from google.genai import types

from .book_service import GEMINI_LOCATION, book_service, gemini_client
from .storage import storage_service


PIPELINE_STAGE_ORDER = [
    "ingest_pdf",
    "reader_index",
    "image_generation",
    "audio_starter",
    "audio_backfill",
]

COMMON_PROPER_NOUN_STOPWORDS = {
    "The",
    "A",
    "An",
    "And",
    "But",
    "He",
    "She",
    "They",
    "His",
    "Her",
    "Their",
    "You",
    "I",
    "We",
    "It",
    "In",
    "On",
    "At",
    "For",
    "Of",
    "To",
    "From",
    "Chapter",
    "Prologue",
    "Epilogue",
    "Page",
}
AUDIO_ENGINE = "gemini_2_5_pro_tts"
AUDIO_MODEL = "gemini-2.5-pro-tts"
AUDIO_VERSION = "v1"
AUDIO_LANGUAGE = "en-US"
NARRATOR_VOICE_POOL = ["charon", "orus", "schedar", "sulafat"]
CHARACTER_VOICE_POOL = [
    "kore",
    "leda",
    "puck",
    "zephyr",
    "umbriel",
    "vindemiatrix",
    "rasalgethi",
    "sadachbia",
    "sadaltager",
    "pulcherrima",
    "zubenelgenubi",
    "laomedeia",
]
PIPELINE_JOB_COLLECTION = "pipeline_jobs"
PAGE_CHUNK_SIZE = 5
PIPELINE_TOPIC = (os.getenv("PIPELINE_PUBSUB_TOPIC") or "").strip()
PIPELINE_PUSH_TOKEN = (os.getenv("PIPELINE_PUSH_TOKEN") or "").strip()
JOB_LEASE_SECONDS = int(os.getenv("PIPELINE_JOB_LEASE_SECONDS", "900"))
PIPELINE_INLINE_DISPATCH = os.getenv(
    "PIPELINE_INLINE_DISPATCH", "true"
).strip().lower() not in {"0", "false", "no"}
JOB_TYPE_INGEST = "ingest_pdf"
JOB_TYPE_READER_INDEX = "reader_index"
JOB_TYPE_IMAGE = "image_generation"
JOB_TYPE_AUDIO_STARTER = "audio_starter"
JOB_TYPE_AUDIO_BACKFILL = "audio_backfill"
CAPABILITY_PENDING = "pending"
CAPABILITY_READY = "ready"
CAPABILITY_PARTIAL = "partial"
CAPABILITY_ERROR = "error"
CAPABILITY_STARTER_READY = "starter_ready"
IMAGE_LAYOUT_INLINE = "inline"
IMAGE_LAYOUT_HERO = "hero"
IMAGE_MAX_PER_BOOK = 5
IMAGE_QUOTA_PER_MINUTE = 5
IMAGE_RATE_LIMIT_COLLECTION = "pipeline_rate_limits"
LOGGER = logging.getLogger(__name__)


def slugify(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower())
    value = re.sub(r"-{2,}", "-", value).strip("-")
    return value or "item"


def safe_sentence_excerpt(text: str, limit: int = 260) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= limit:
        return cleaned
    excerpt = cleaned[:limit]
    last_break = max(excerpt.rfind(". "), excerpt.rfind("! "), excerpt.rfind("? "))
    if last_break > 80:
        return excerpt[: last_break + 1]
    return excerpt.rstrip() + "..."


def keyword_tone(text: str) -> str:
    lowered = text.lower()
    tone_keywords = {
        "tense": [
            "fear",
            "dark",
            "blood",
            "cold",
            "storm",
            "empty",
            "silence",
            "tremble",
        ],
        "warm": ["smile", "sunlight", "gentle", "warm", "laugh", "tea", "home"],
        "mysterious": ["shadow", "secret", "whisper", "unknown", "hidden", "echo"],
        "urgent": ["run", "shout", "suddenly", "alarm", "hurry", "crash"],
    }
    for tone, words in tone_keywords.items():
        if any(word in lowered for word in words):
            return tone
    return "reflective"


def find_location_hint(text: str) -> str:
    patterns = [
        r"\b(?:in|inside|at|into)\s+the\s+([A-Za-z][A-Za-z\s-]{2,40})",
        r"\b(?:near|outside)\s+the\s+([A-Za-z][A-Za-z\s-]{2,40})",
    ]
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            return match.group(1).strip().rstrip(",.")
    return "Unspecified setting"


def split_paragraphs(text: str) -> list[str]:
    paragraphs = [part.strip() for part in re.split(r"\n{2,}", text) if part.strip()]
    return paragraphs or ([text.strip()] if text.strip() else [])


def split_audio_blocks(text: str) -> list[dict[str, Any]]:
    if not text.strip():
        return []

    blocks: list[dict[str, Any]] = []
    cursor = 0
    for match in re.finditer(r'"([^"]+)"', text):
        start, end = match.span()
        narration = text[cursor:start].strip()
        if narration:
            blocks.append({"kind": "narration", "text": narration})
        dialogue = match.group(1).strip()
        if dialogue:
            blocks.append({"kind": "dialogue", "text": dialogue})
        cursor = end

    trailing = text[cursor:].strip()
    if trailing:
        blocks.append({"kind": "narration", "text": trailing})

    return blocks or [{"kind": "narration", "text": text.strip()}]


class CanonicalBookPipeline:
    def __init__(self, db):
        self.db = db
        self.runtime_dir = Path(__file__).resolve().parents[1] / "runtime_data"
        self.books_dir = self.runtime_dir / "books"
        self.books_dir.mkdir(parents=True, exist_ok=True)
        self._pubsub_publisher: Optional[pubsub_v1.PublisherClient] = None
        if PIPELINE_TOPIC:
            try:
                self._pubsub_publisher = pubsub_v1.PublisherClient()
            except Exception:
                self._pubsub_publisher = None

    def get_book_dir(self, book_id: str) -> Path:
        book_dir = self.books_dir / book_id
        (book_dir / "images").mkdir(parents=True, exist_ok=True)
        (book_dir / "audio").mkdir(parents=True, exist_ok=True)
        return book_dir

    def get_runtime_url(self, book_id: str, relative_path: str) -> str:
        return storage_service.get_url(book_id, relative_path)

    def save_uploaded_pdf(self, book_id: str, filename: str, content: bytes) -> str:
        suffix = Path(filename).suffix or ".pdf"
        storage_service.save_file(
            book_id, f"source{suffix}", content, content_type="application/pdf"
        )
        return f"source{suffix}"

    def compute_feature_state(self, book_data: dict[str, Any]) -> dict[str, bool]:
        capabilities = book_data.get("capabilities") or self.default_capabilities()
        read_ready = capabilities.get("read") == CAPABILITY_READY
        chat_ready = capabilities.get("chat") == CAPABILITY_READY
        images_ready = capabilities.get("images") in {
            CAPABILITY_PARTIAL,
            CAPABILITY_READY,
        }
        audio_ready = capabilities.get("audio") in {
            CAPABILITY_STARTER_READY,
            CAPABILITY_PARTIAL,
            CAPABILITY_READY,
        }
        return {
            "reader_ready": read_ready,
            "analysis_ready": chat_ready,
            "images_ready": images_ready,
            "audio_starter_ready": audio_ready,
            "chat_ready": chat_ready,
        }

    def default_capabilities(self) -> dict[str, str]:
        return {
            "read": CAPABILITY_PENDING,
            "chat": CAPABILITY_PENDING,
            "images": CAPABILITY_PENDING,
            "audio": CAPABILITY_PENDING,
        }

    def default_phases(self) -> dict[str, dict[str, Any]]:
        return {
            phase: {
                "status": "pending",
                "progress": 0,
                "started_at": None,
                "finished_at": None,
                "error": None,
            }
            for phase in PIPELINE_STAGE_ORDER
        }

    def build_initial_book_state(self) -> dict[str, Any]:
        capabilities = self.default_capabilities()
        state = {
            "lifecycle_status": "uploaded",
            "reader_ready": False,
            "visible_page_count": 0,
            "capabilities": capabilities,
            "phases": self.default_phases(),
            "active_jobs": [],
            "feature_state": self.compute_feature_state({"capabilities": capabilities}),
        }
        state["status"] = state["lifecycle_status"]
        return state

    def _book_runtime(self, book_data: dict[str, Any]) -> dict[str, Any]:
        capabilities = self.default_capabilities()
        capabilities.update(book_data.get("capabilities") or {})
        phases = self.default_phases()
        for phase_name, phase_state in (book_data.get("phases") or {}).items():
            if phase_name in phases:
                phases[phase_name].update(phase_state or {})
        lifecycle_status = (
            book_data.get("lifecycle_status") or book_data.get("status") or "uploaded"
        )
        runtime = {
            "lifecycle_status": lifecycle_status,
            "reader_ready": bool(book_data.get("reader_ready")),
            "visible_page_count": int(book_data.get("visible_page_count") or 0),
            "page_count": int(book_data.get("page_count") or 0),
            "capabilities": capabilities,
            "phases": phases,
            "last_error": book_data.get("last_error"),
            "artifact_version": book_data.get("artifact_version") or "v1",
            "audio_generation_started": book_data.get(
                "audio_generation_started", False
            ),
            "audio_reset_required": book_data.get("audio_reset_required", False),
        }
        runtime["feature_state"] = self.compute_feature_state(
            {"capabilities": capabilities}
        )
        runtime["status"] = lifecycle_status
        return runtime

    def _merge_book_runtime(
        self, book_data: dict[str, Any], updates: dict[str, Any]
    ) -> dict[str, Any]:
        merged = dict(book_data)
        merged.update(updates)
        runtime = self._book_runtime(merged)
        runtime["lifecycle_status"] = self._derive_lifecycle_status(runtime)
        runtime["status"] = runtime["lifecycle_status"]
        merged.update(runtime)
        return merged

    def _derive_lifecycle_status(self, runtime: dict[str, Any]) -> str:
        if runtime.get("last_error") and not runtime.get("reader_ready"):
            return "failed"
        if not runtime.get("reader_ready"):
            ingest_state = runtime["phases"]["ingest_pdf"]["status"]
            return (
                "ingesting" if ingest_state in {"running", "completed"} else "uploaded"
            )
        if (
            runtime["capabilities"].get("chat") == CAPABILITY_READY
            and runtime["phases"]["image_generation"]["status"] == "completed"
            and runtime["phases"]["audio_starter"]["status"] == "completed"
        ):
            return "complete"
        if runtime["phases"]["reader_index"]["status"] in {"running", "completed"}:
            return "enriching"
        return "reader_ready"

    def _update_book(self, book_id: str, payload: dict[str, Any]) -> None:
        try:
            self.db.collection("books").document(book_id).update(payload)
        except g_firestore.exceptions.NotFound:
            # If the document does not exist, update will fail.
            # This acts as consistency protection against recreating a deleted book.
            LOGGER.warning(
                "Tombstone protection: failed to update book %s (likely deleted)",
                book_id,
                exc_info=True,
            )

    def _set_phase_state(
        self,
        book_id: str,
        book_data: dict[str, Any],
        phase: str,
        status: str,
        *,
        progress: Optional[int] = None,
        error: Optional[str] = None,
    ) -> dict[str, Any]:
        runtime = self._book_runtime(book_data)
        phase_state = runtime["phases"][phase]
        now = datetime.now(timezone.utc)
        phase_state["status"] = status
        if progress is not None:
            phase_state["progress"] = max(0, min(progress, 100))
        if status == "running" and not phase_state.get("started_at"):
            phase_state["started_at"] = now
            phase_state["finished_at"] = None
        if status in {"completed", "failed"}:
            phase_state["finished_at"] = now
        if error is not None:
            phase_state["error"] = error
        merged = self._merge_book_runtime(
            book_data,
            {
                "phases": runtime["phases"],
                "processing_stage": phase,
                "processing_stages": runtime["phases"],
            },
        )
        self._update_book(
            book_id,
            {
                "phases": merged["phases"],
                "processing_stage": phase,
                "processing_stages": merged["phases"],
                "feature_state": merged["feature_state"],
                "status": merged["status"],
                "lifecycle_status": merged["lifecycle_status"],
            },
        )
        return merged

    def _job_collection(self):
        return self.db.collection(PIPELINE_JOB_COLLECTION)

    def _job_doc_id(
        self,
        book_id: str,
        artifact_version: str,
        job_type: str,
        key: str = "root",
    ) -> str:
        return slugify(f"{book_id}-{artifact_version}-{job_type}-{key}")

    def _dispatch_job(self, job_id: str) -> None:
        if not self._pubsub_publisher or not PIPELINE_TOPIC:
            if PIPELINE_INLINE_DISPATCH:
                try:
                    asyncio.get_running_loop().create_task(self.run_job(job_id))
                except RuntimeError:
                    pass
            return
        payload = json.dumps({"job_id": job_id}).encode("utf-8")
        self._pubsub_publisher.publish(PIPELINE_TOPIC, payload)

    def _upsert_job(
        self,
        *,
        book_id: str,
        artifact_version: str,
        job_type: str,
        key: str = "root",
        priority: str = "normal",
        payload: Optional[dict[str, Any]] = None,
        parent_job_id: Optional[str] = None,
    ) -> dict[str, Any]:
        job_id = self._job_doc_id(book_id, artifact_version, job_type, key)
        job_ref = self._job_collection().document(job_id)
        existing = job_ref.get()
        now = datetime.now(timezone.utc)
        record = {
            "job_id": job_id,
            "book_id": book_id,
            "job_type": job_type,
            "status": "pending",
            "priority": priority,
            "attempt": 0,
            "payload": payload or {},
            "artifact_version": artifact_version,
            "created_at": now,
            "started_at": None,
            "finished_at": None,
            "error": None,
            "parent_job_id": parent_job_id,
            "lease_until": None,
        }
        if existing.exists:
            current = existing.to_dict()
            if current.get("status") in ("completed", "pending", "running"):
                return current
            record["attempt"] = current.get("attempt", 0)
            record["created_at"] = current.get("created_at", now)
        job_ref.set(record, merge=True)
        self._dispatch_job(job_id)
        return record

    def enqueue_ingest_job(self, book_id: str, artifact_version: str) -> dict[str, Any]:
        return self._upsert_job(
            book_id=book_id,
            artifact_version=artifact_version,
            job_type=JOB_TYPE_INGEST,
            priority="high",
        )

    def enqueue_reader_index_job(
        self, book_id: str, artifact_version: str, parent_job_id: Optional[str] = None
    ) -> dict[str, Any]:
        return self._upsert_job(
            book_id=book_id,
            artifact_version=artifact_version,
            job_type=JOB_TYPE_READER_INDEX,
            priority="high",
            parent_job_id=parent_job_id,
        )

    def enqueue_image_jobs(
        self,
        book_id: str,
        artifact_version: str,
        image_plan: list[dict[str, Any]],
        parent_job_id: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        jobs = []
        for plan in image_plan:
            jobs.append(
                self._upsert_job(
                    book_id=book_id,
                    artifact_version=artifact_version,
                    job_type=JOB_TYPE_IMAGE,
                    key=plan["asset_id"],
                    priority=plan.get("priority", "normal"),
                    payload={"image_plan": plan},
                    parent_job_id=parent_job_id,
                )
            )
        return jobs

    def enqueue_audio_starter_job(
        self,
        book_id: str,
        artifact_version: str,
        parent_job_id: Optional[str] = None,
    ) -> dict[str, Any]:
        return self._upsert_job(
            book_id=book_id,
            artifact_version=artifact_version,
            job_type=JOB_TYPE_AUDIO_STARTER,
            priority="normal",
            parent_job_id=parent_job_id,
        )

    def enqueue_audio_backfill_jobs(
        self,
        book_id: str,
        artifact_version: str,
        plan_segments: list[dict[str, Any]],
        existing_ids: set[str],
        parent_job_id: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        jobs = []
        for plan in plan_segments:
            if plan["segment_id"] in existing_ids or plan.get("is_starter"):
                continue
            jobs.append(
                self._upsert_job(
                    book_id=book_id,
                    artifact_version=artifact_version,
                    job_type=JOB_TYPE_AUDIO_BACKFILL,
                    key=plan["segment_id"],
                    priority="normal",
                    payload={"segment_id": plan["segment_id"]},
                    parent_job_id=parent_job_id,
                )
            )
        return jobs

    def list_active_jobs(self, book_id: str) -> list[dict[str, Any]]:
        jobs = []
        query = (
            self._job_collection()
            .where(filter=FieldFilter("book_id", "==", book_id))
            .stream()
        )
        for doc in query:
            data = doc.to_dict()
            if data.get("status") not in {"pending", "running"}:
                continue
            jobs.append(
                {
                    "job_id": data.get("job_id"),
                    "job_type": data.get("job_type"),
                    "status": data.get("status"),
                    "priority": data.get("priority"),
                    "attempt": data.get("attempt", 0),
                }
            )
        jobs.sort(
            key=lambda item: (
                item["priority"] != "high",
                item["job_type"],
                item["job_id"],
            )
        )
        return jobs

    def _claim_job(self, job_id: str) -> Optional[dict[str, Any]]:
        job_ref = self._job_collection().document(job_id)
        transaction = self.db.transaction()
        now = datetime.now(timezone.utc)

        @g_firestore.transactional
        def _claim(txn):
            snapshot = job_ref.get(transaction=txn)
            if not snapshot.exists:
                return None
            data = snapshot.to_dict()
            if data.get("status") == "completed":
                return data
            lease_until = data.get("lease_until")
            lease_expired = not lease_until or lease_until <= now
            if data.get("status") == "running" and not lease_expired:
                return None
            attempt = int(data.get("attempt") or 0) + 1
            updated = {
                "status": "running",
                "attempt": attempt,
                "started_at": now,
                "finished_at": None,
                "error": None,
                "lease_until": now + timedelta(seconds=JOB_LEASE_SECONDS),
            }
            txn.set(job_ref, updated, merge=True)
            data.update(updated)
            return data

        return _claim(transaction)

    def _complete_job(self, job_id: str) -> None:
        self._job_collection().document(job_id).set(
            {
                "status": "completed",
                "finished_at": datetime.now(timezone.utc),
                "lease_until": None,
                "error": None,
            },
            merge=True,
        )

    def _fail_job(self, job_id: str, error: str) -> None:
        self._job_collection().document(job_id).set(
            {
                "status": "failed",
                "finished_at": datetime.now(timezone.utc),
                "lease_until": None,
                "error": error,
            },
            merge=True,
        )

    def _replace_collection(
        self, book_ref, collection_name: str, items: list[dict[str, Any]], id_key: str
    ) -> None:
        if not book_ref.get().exists:
            return
        collection = book_ref.collection(collection_name)
        for existing in collection.stream():
            existing.reference.delete()
        for item in items:
            collection.document(str(item[id_key])).set(item)

    def _upsert_collection_items(
        self, book_ref, collection_name: str, items: list[dict[str, Any]], id_key: str
    ) -> None:
        if not book_ref.get().exists:
            return
        collection = book_ref.collection(collection_name)
        for item in items:
            collection.document(str(item[id_key])).set(item, merge=True)

    def _extract_pages_in_chunks(
        self,
        pdf_content: bytes,
        chunk_size: int = PAGE_CHUNK_SIZE,
    ) -> tuple[list[list[dict[str, Any]]], dict[str, Any]]:
        doc = fitz.open(stream=pdf_content, filetype="pdf")
        metadata = doc.metadata or {}
        chunks: list[list[dict[str, Any]]] = []
        current_chunk: list[dict[str, Any]] = []
        for index, page in enumerate(doc, start=1):
            text = page.get_text("text").strip()
            paragraphs = split_paragraphs(text)
            render_text = "\n\n".join(paragraphs)
            current_chunk.append(
                {
                    "page_id": f"page-{index:04d}",
                    "page_number": index,
                    "text_content": render_text,
                    "render_text": render_text,
                    "paragraphs": paragraphs,
                    "offset_start": 0,
                    "offset_end": len(render_text),
                    "artifact_version": None,
                }
            )
            if len(current_chunk) == chunk_size:
                chunks.append(current_chunk)
                current_chunk = []
        if current_chunk:
            chunks.append(current_chunk)
        page_count = sum(len(chunk) for chunk in chunks)
        doc.close()
        return chunks, {
            "title": metadata.get("title"),
            "author": metadata.get("author"),
            "page_count": page_count,
        }

    def _build_audio_plan(
        self,
        pages: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        if not pages:
            return []
        starter_pages = pages[:2]
        plan: list[dict[str, Any]] = []
        if starter_pages:
            plan.append(
                {
                    "segment_id": "starter-01",
                    "chapter_id": starter_pages[0].get("chapter_id") or "chapter-001",
                    "page_numbers": [page["page_number"] for page in starter_pages],
                    "page_start": starter_pages[0]["page_number"],
                    "page_end": starter_pages[-1]["page_number"],
                    "is_starter": True,
                }
            )
        for chapter in chapters:
            chapter_pages = [
                page
                for page in pages
                if chapter["page_start"] <= page["page_number"] <= chapter["page_end"]
            ]
            for batch_index, batch in enumerate(
                self._page_batches(chapter_pages, 3), start=1
            ):
                if batch and batch[-1]["page_number"] <= (
                    starter_pages[-1]["page_number"] if starter_pages else 0
                ):
                    continue
                plan.append(
                    {
                        "segment_id": f"{chapter['chapter_id']}-segment-{batch_index:02d}",
                        "chapter_id": chapter["chapter_id"],
                        "page_numbers": [page["page_number"] for page in batch],
                        "page_start": batch[0]["page_number"],
                        "page_end": batch[-1]["page_number"],
                        "is_starter": False,
                    }
                )
        return plan

    def _get_plan_segment(
        self, book_data: dict[str, Any], segment_id: str
    ) -> Optional[dict[str, Any]]:
        for item in book_data.get("audio_plan", []) or []:
            if item.get("segment_id") == segment_id:
                return item
        return None

    def _refresh_job_projection(self, book_id: str) -> list[dict[str, Any]]:
        active_jobs = self.list_active_jobs(book_id)
        self._update_book(book_id, {"active_jobs": active_jobs})
        return active_jobs

    def _refresh_image_progress(
        self, book_id: str, book_data: dict[str, Any]
    ) -> dict[str, Any]:
        image_plan = book_data.get("image_plan") or []
        plan_ids = [item["asset_id"] for item in image_plan]
        assets = [
            doc.to_dict()
            for doc in self.db.collection("books")
            .document(book_id)
            .collection("image_assets")
            .stream()
        ]
        generated = [
            asset
            for asset in assets
            if asset.get("status") == "generated" and asset.get("asset_id") in plan_ids
        ]
        status = CAPABILITY_PENDING
        if (
            not plan_ids
            and self._book_runtime(book_data)["phases"]["reader_index"]["status"]
            == "completed"
        ):
            status = CAPABILITY_READY
        if generated:
            status = CAPABILITY_PARTIAL
        if plan_ids and len(generated) >= len(plan_ids):
            status = CAPABILITY_READY
        phase_status = "pending"
        progress = 0
        if plan_ids:
            progress = int((len(generated) / len(plan_ids)) * 100)
            phase_status = "running" if len(generated) < len(plan_ids) else "completed"
        elif (
            self._book_runtime(book_data)["phases"]["reader_index"]["status"]
            == "completed"
        ):
            phase_status = "completed"
            progress = 100
        runtime = self._book_runtime(book_data)
        runtime["capabilities"]["images"] = status
        runtime["phases"]["image_generation"]["status"] = phase_status
        runtime["phases"]["image_generation"]["progress"] = progress
        if phase_status == "completed":
            runtime["phases"]["image_generation"]["finished_at"] = datetime.now(
                timezone.utc
            )
        merged = self._merge_book_runtime(
            book_data,
            {"capabilities": runtime["capabilities"], "phases": runtime["phases"]},
        )
        self._update_book(
            book_id,
            {
                "capabilities": merged["capabilities"],
                "phases": merged["phases"],
                "feature_state": merged["feature_state"],
                "status": merged["status"],
                "lifecycle_status": merged["lifecycle_status"],
            },
        )
        return merged

    def _refresh_audio_progress(
        self, book_id: str, book_data: dict[str, Any]
    ) -> dict[str, Any]:
        audio_segments = [
            doc.to_dict()
            for doc in self.db.collection("books")
            .document(book_id)
            .collection("audio_segments")
            .stream()
        ]
        ready_segment_ids = {
            segment.get("segment_id")
            for segment in audio_segments
            if segment.get("status") == "ready"
        }
        partial_segment_ids = {
            segment.get("segment_id")
            for segment in audio_segments
            if segment.get("status") == "partial"
        }
        all_available_ids = ready_segment_ids | partial_segment_ids
        plan = book_data.get("audio_plan") or []
        total_plan = len(plan)
        starter_present = "starter-01" in all_available_ids
        status = CAPABILITY_PENDING
        if starter_present:
            status = CAPABILITY_STARTER_READY
        if len(all_available_ids) > (1 if starter_present else 0):
            status = CAPABILITY_PARTIAL
        if total_plan and len(ready_segment_ids) >= total_plan:
            status = CAPABILITY_READY
        progress = int((len(all_available_ids) / total_plan) * 100) if total_plan else 0
        phase_status = "pending"
        if status in {CAPABILITY_STARTER_READY, CAPABILITY_PARTIAL, CAPABILITY_READY}:
            phase_status = "running"
        if starter_present:
            runtime = self._book_runtime(book_data)
            runtime["phases"]["audio_starter"]["status"] = "completed"
            runtime["phases"]["audio_starter"]["progress"] = 100
            runtime["phases"]["audio_starter"]["finished_at"] = datetime.now(
                timezone.utc
            )
        else:
            runtime = self._book_runtime(book_data)
        runtime["phases"]["audio_backfill"]["status"] = (
            "completed"
            if total_plan and len(ready_segment_ids) >= total_plan
            else phase_status
        )
        runtime["phases"]["audio_backfill"]["progress"] = progress
        runtime["capabilities"]["audio"] = status
        merged = self._merge_book_runtime(
            book_data,
            {"capabilities": runtime["capabilities"], "phases": runtime["phases"]},
        )
        self._update_book(
            book_id,
            {
                "capabilities": merged["capabilities"],
                "phases": merged["phases"],
                "feature_state": merged["feature_state"],
                "status": merged["status"],
                "lifecycle_status": merged["lifecycle_status"],
            },
        )
        return merged

    def _extract_pages(
        self, pdf_content: bytes
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        doc = fitz.open(stream=pdf_content, filetype="pdf")
        pages: list[dict[str, Any]] = []
        metadata = doc.metadata or {}
        for index, page in enumerate(doc, start=1):
            text = page.get_text("text").strip()
            paragraphs = split_paragraphs(text)
            render_text = "\n\n".join(paragraphs)
            pages.append(
                {
                    "page_id": f"page-{index:04d}",
                    "page_number": index,
                    "text_content": render_text,
                    "render_text": render_text,
                    "paragraphs": paragraphs,
                    "offset_start": 0,
                    "offset_end": len(render_text),
                }
            )
        page_count = len(pages)
        doc.close()
        return pages, {
            "title": metadata.get("title"),
            "author": metadata.get("author"),
            "page_count": page_count,
        }

    def _build_chapters(self, pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        chapters: list[dict[str, Any]] = []
        current_group: list[dict[str, Any]] = []
        chapter_index = 1
        heading_pattern = re.compile(
            r"^\s*(chapter|prologue|epilogue)\b[:\s-]*([A-Za-z0-9\s,'-]{0,80})",
            re.IGNORECASE,
        )

        def flush_group(
            group: list[dict[str, Any]], explicit_title: Optional[str] = None
        ) -> None:
            nonlocal chapter_index
            if not group:
                return
            start_page = group[0]["page_number"]
            end_page = group[-1]["page_number"]
            combined = "\n\n".join(
                page["text_content"] for page in group if page["text_content"]
            )
            title = explicit_title or f"Chapter {chapter_index}"
            chapters.append(
                {
                    "chapter_id": f"chapter-{chapter_index:03d}",
                    "chapter_number": chapter_index,
                    "title": title.strip(),
                    "page_start": start_page,
                    "page_end": end_page,
                    "summary": safe_sentence_excerpt(combined, 360),
                    "status": "ready",
                }
            )
            chapter_index += 1

        current_title: Optional[str] = None
        for page in pages:
            text = page["text_content"]
            first_line = text.splitlines()[0] if text else ""
            heading_match = heading_pattern.search(first_line)
            if heading_match and current_group:
                flush_group(current_group, current_title)
                current_group = []
            if heading_match:
                current_title = heading_match.group(0).strip().title()
            current_group.append(page)
            if len(current_group) >= 8:
                flush_group(current_group, current_title)
                current_group = []
                current_title = None

        flush_group(current_group, current_title)
        if not chapters and pages:
            flush_group(pages[:], "Chapter 1")
        return chapters

    def _character_candidates(self, text: str) -> Counter:
        matches = re.findall(r"\b[A-Z][a-z]{2,}\b", text)
        return Counter(
            token
            for token in matches
            if token not in COMMON_PROPER_NOUN_STOPWORDS and len(token) > 2
        )

    def _build_characters(self, pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        full_text = "\n\n".join(page["text_content"] for page in pages)
        frequencies = self._character_candidates(full_text)
        characters: list[dict[str, Any]] = []
        for index, (name, count) in enumerate(frequencies.most_common(6), start=1):
            characters.append(
                {
                    "character_id": f"character-{slugify(name)}",
                    "primary_name": name,
                    "aliases": [],
                    "importance_rank": index,
                    "mention_count": count,
                    "appearance": {
                        "face_shape": "consistent from story context",
                        "age_band": "adult",
                        "build": "story-consistent",
                        "skin_tone": "story-consistent",
                        "hair": "story-consistent",
                        "distinguishing_features": [],
                    },
                    "speaking_style": "derived from dialogue and narration",
                    "personality": "inferred from current book context",
                    "relationships": [],
                    "visual_identity": {
                        "identity_seed": f"{slugify(name)}-core-identity",
                        "immutable_traits": [
                            "face structure stays consistent",
                            "body type stays consistent",
                            "distinguishing features persist across scenes",
                        ],
                        "mutable_traits": [
                            "clothing can change per scene",
                            "expression can change per scene",
                            "posture can change per scene",
                        ],
                    },
                }
            )
        return characters

    def _scene_participants(
        self, text: str, characters: list[dict[str, Any]]
    ) -> list[str]:
        participants = []
        lowered = text.lower()
        for character in characters:
            if character["primary_name"].lower() in lowered:
                participants.append(character["character_id"])
        return participants

    def _build_scenes(
        self,
        chapters: list[dict[str, Any]],
        pages: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        page_map = {page["page_number"]: page for page in pages}
        scenes: list[dict[str, Any]] = []
        for chapter in chapters:
            chapter_pages = [
                page_map[number]
                for number in range(chapter["page_start"], chapter["page_end"] + 1)
                if number in page_map
            ]
            chapter_text = "\n\n".join(
                page["text_content"] for page in chapter_pages if page["text_content"]
            )
            scenes.append(
                {
                    "scene_id": f"scene-{chapter['chapter_number']:03d}",
                    "chapter_id": chapter["chapter_id"],
                    "page_start": chapter["page_start"],
                    "page_end": chapter["page_end"],
                    "location": find_location_hint(chapter_text),
                    "description": safe_sentence_excerpt(chapter_text, 420),
                    "emotional_tone": keyword_tone(chapter_text),
                    "participants": self._scene_participants(chapter_text, characters),
                    "continuity_state": {
                        "time_of_day": "story-consistent",
                        "location_occupancy": "scene-specific",
                        "important_props": [],
                    },
                }
            )
        return scenes

    def _build_story_states(
        self,
        scenes: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        character_map = {
            character["character_id"]: character for character in characters
        }
        states: list[dict[str, Any]] = []
        for scene in scenes:
            states.append(
                {
                    "state_id": f"state-{scene['scene_id']}",
                    "scene_id": scene["scene_id"],
                    "mood": scene["emotional_tone"],
                    "time_of_day": scene["continuity_state"]["time_of_day"],
                    "location_occupancy": scene["continuity_state"][
                        "location_occupancy"
                    ],
                    "important_props": scene["continuity_state"]["important_props"],
                    "character_states": [
                        {
                            "character_id": participant,
                            "name": character_map.get(participant, {}).get(
                                "primary_name", participant
                            ),
                            "clothing": "scene-appropriate attire",
                            "expression": scene["emotional_tone"],
                            "posture": "story-consistent",
                            "injuries": [],
                        }
                        for participant in scene["participants"]
                    ],
                }
            )
        return states

    def _assign_page_links(
        self,
        pages: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
    ) -> None:
        for page in pages:
            chapter = next(
                (
                    item
                    for item in chapters
                    if item["page_start"] <= page["page_number"] <= item["page_end"]
                ),
                None,
            )
            scene_ids = [
                scene["scene_id"]
                for scene in scenes
                if scene["page_start"] <= page["page_number"] <= scene["page_end"]
            ]
            page["chapter_id"] = chapter["chapter_id"] if chapter else None
            page["scene_ids"] = scene_ids

    def _speaker_for_dialogue(
        self,
        text: str,
        characters: list[dict[str, Any]],
    ) -> tuple[str, float]:
        matches = [
            character
            for character in characters
            if character["primary_name"].lower() in text.lower()
        ]
        if len(matches) == 1:
            return matches[0]["character_id"], 0.85
        return "narrator", 0.35

    def _build_dialogue_segments(
        self,
        pages: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        segments: list[dict[str, Any]] = []
        for page in pages:
            page_text = page["text_content"]
            dialogue_matches = list(re.finditer(r'"([^"]+)"', page_text))
            if not dialogue_matches:
                segments.append(
                    {
                        "segment_id": f"dialogue-{page['page_number']:04d}-narration",
                        "page_number": page["page_number"],
                        "text": safe_sentence_excerpt(page_text, 500),
                        "speaker_id": "narrator",
                        "speaker_confidence": 1.0,
                        "segment_type": "narration",
                    }
                )
                continue

            for index, match in enumerate(dialogue_matches, start=1):
                dialogue_text = match.group(1).strip()
                speaker_id, confidence = self._speaker_for_dialogue(
                    page_text[: match.end() + 80], characters
                )
                segments.append(
                    {
                        "segment_id": f"dialogue-{page['page_number']:04d}-{index:02d}",
                        "page_number": page["page_number"],
                        "text": dialogue_text,
                        "speaker_id": speaker_id,
                        "speaker_confidence": confidence,
                        "segment_type": "dialogue",
                    }
                )
        return segments

    def _build_glossary_contexts(
        self,
        pages: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        chapter_map = {chapter["chapter_id"]: chapter for chapter in chapters}
        scene_map = {scene["scene_id"]: scene for scene in scenes}
        glossary: list[dict[str, Any]] = []
        for page in pages:
            first_scene_id = page.get("scene_ids", [None])[0]
            chapter = chapter_map.get(page.get("chapter_id"))
            scene = scene_map.get(first_scene_id)
            glossary.append(
                {
                    "context_id": f"context-{page['page_number']:04d}",
                    "page_number": page["page_number"],
                    "chapter_id": page.get("chapter_id"),
                    "scene_id": first_scene_id,
                    "chapter_summary": chapter["summary"] if chapter else "",
                    "local_context": safe_sentence_excerpt(page["text_content"], 320),
                    "scene_context": scene["description"] if scene else "",
                }
            )
        return glossary

    def _build_chat_index(
        self,
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        entries = []
        for chapter in chapters:
            entries.append(
                {
                    "entry_id": chapter["chapter_id"],
                    "entry_type": "chapter",
                    "label": chapter["title"],
                    "summary": chapter["summary"],
                    "page_start": chapter["page_start"],
                    "page_end": chapter["page_end"],
                }
            )
        for scene in scenes:
            entries.append(
                {
                    "entry_id": scene["scene_id"],
                    "entry_type": "scene",
                    "label": scene["location"],
                    "summary": scene["description"],
                    "page_start": scene["page_start"],
                    "page_end": scene["page_end"],
                }
            )
        for character in characters:
            entries.append(
                {
                    "entry_id": character["character_id"],
                    "entry_type": "character",
                    "label": character["primary_name"],
                    "summary": character["personality"],
                }
            )
        return entries

    def _infer_visual_style_bible(
        self,
        title: str,
        pages: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
    ) -> dict[str, Any]:
        combined = " ".join(
            part
            for part in [
                title,
                " ".join(page.get("text_content", "")[:400] for page in pages[:8]),
                " ".join(scene.get("description", "") for scene in scenes[:4]),
            ]
            if part
        ).lower()

        style_key = "literary"
        medium = "editorial gouache illustration"
        palette = "warm neutrals with restrained cinematic contrast"
        era_feel = "contemporary literary"
        audience = "adult"
        if any(
            token in combined
            for token in [
                "spaceship",
                "starship",
                "galaxy",
                "robot",
                "android",
                "planet",
                "cyber",
                "future",
                "laboratory",
            ]
        ):
            style_key = "sci_fi"
            medium = "cinematic concept art"
            palette = "electric cyan, deep indigo, silver highlights"
            era_feel = "futurist speculative"
        elif any(
            token in combined
            for token in [
                "academy",
                "professor",
                "library",
                "manuscript",
                "ivy",
                "latin",
                "lecture",
                "campus",
            ]
        ):
            style_key = "dark_academia"
            medium = "painterly oil illustration"
            palette = "sepia, oxblood, candlelit amber, muted forest green"
            era_feel = "scholarly gothic"
        elif any(
            token in combined
            for token in [
                "mr.",
                "mrs.",
                "countess",
                "manor",
                "letter",
                "drawing room",
                "carriage",
                "estate",
            ]
        ):
            style_key = "classic"
            medium = "ink-and-wash book plate illustration"
            palette = "black ink, parchment cream, soft sepia wash"
            era_feel = "classic literary"
        elif any(
            token in combined
            for token in [
                "little ",
                "fairy",
                "bedtime",
                "rabbit",
                "child",
                "children",
                "princess",
                "magic forest",
            ]
        ):
            style_key = "children"
            medium = "watercolor storybook illustration"
            palette = "soft pastel, sunlit primaries, friendly contrast"
            era_feel = "timeless storybook"
            audience = "children"

        dominant_tones = [
            scene.get("emotional_tone", "reflective") for scene in scenes[:6]
        ]
        return {
            "style_key": style_key,
            "medium": medium,
            "palette": palette,
            "era_feel": era_feel,
            "audience": audience,
            "dominant_tones": dominant_tones,
            "default_layout": IMAGE_LAYOUT_INLINE,
            "negative_prompt": "no text, no captions, no watermark, no extra fingers, no duplicated characters",
        }

    def _scene_importance_score(
        self,
        scene: dict[str, Any],
        characters_by_id: dict[str, dict[str, Any]],
    ) -> float:
        score = 0.2
        tone = scene.get("emotional_tone")
        if tone in {"tense", "urgent", "mysterious"}:
            score += 0.2
        if scene.get("location") and scene.get("location") != "Unspecified setting":
            score += 0.15
        participants = scene.get("participants") or []
        if participants:
            score += min(0.25, 0.08 * len(participants))
        if any(
            (characters_by_id.get(participant) or {}).get("importance_rank", 99) <= 2
            for participant in participants
        ):
            score += 0.2
        page_span = max(
            1, int(scene.get("page_end", 0)) - int(scene.get("page_start", 0)) + 1
        )
        score += min(0.15, page_span * 0.03)
        return min(score, 1.0)

    def _select_image_plan(
        self,
        title: str,
        pages: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        style_bible = self._infer_visual_style_bible(title, pages, scenes)
        if not scenes:
            return style_bible, []

        page_map = {page["page_number"]: page for page in pages}
        characters_by_id = {
            character["character_id"]: character for character in characters
        }
        scene_candidates: list[dict[str, Any]] = []
        for scene in scenes:
            anchor_page = max(
                int(scene["page_start"]),
                min(
                    int(scene["page_end"]),
                    int((scene["page_start"] + scene["page_end"]) / 2),
                ),
            )
            page = page_map.get(anchor_page) or page_map.get(int(scene["page_start"]))
            if not page:
                continue
            importance_score = self._scene_importance_score(scene, characters_by_id)
            paragraph_count = len(page.get("paragraphs") or [])
            insert_after = 0
            if paragraph_count > 1:
                insert_after = min(
                    paragraph_count - 1, max(0, paragraph_count // 2 - 1)
                )
            layout = (
                IMAGE_LAYOUT_HERO if importance_score >= 0.82 else IMAGE_LAYOUT_INLINE
            )
            if layout == IMAGE_LAYOUT_HERO:
                insert_after = 0
            previous_page = page_map.get(anchor_page - 1, {})
            next_page = page_map.get(anchor_page + 1, {})
            surrounding_context = safe_sentence_excerpt(
                "\n\n".join(
                    part
                    for part in [
                        previous_page.get("text_content", ""),
                        page.get("text_content", ""),
                        next_page.get("text_content", ""),
                    ]
                    if part
                ),
                700,
            )
            scene_candidates.append(
                {
                    "asset_id": f"image-{scene['scene_id']}",
                    "scene_id": scene["scene_id"],
                    "chapter_id": scene["chapter_id"],
                    "page_anchor": anchor_page,
                    "paragraph_anchor": insert_after,
                    "placement_mode": "between_paragraphs",
                    "layout": layout,
                    "importance_score": round(importance_score, 3),
                    "priority": "high"
                    if layout == IMAGE_LAYOUT_HERO or importance_score >= 0.72
                    else "normal",
                    "surrounding_context": surrounding_context,
                    "prompt_focus": safe_sentence_excerpt(
                        page.get("text_content", ""), 280
                    ),
                }
            )

        scene_candidates.sort(
            key=lambda item: (item["importance_score"], -item["page_anchor"]),
            reverse=True,
        )
        image_budget = max(1, min(IMAGE_MAX_PER_BOOK, max(1, round(len(pages) / 18))))
        selected: list[dict[str, Any]] = []
        used_pages: set[int] = set()
        for candidate in scene_candidates:
            if len(selected) >= image_budget:
                break
            if any(
                abs(candidate["page_anchor"] - page_number) < 4
                for page_number in used_pages
            ):
                continue
            selected.append(candidate)
            used_pages.add(candidate["page_anchor"])
        selected.sort(key=lambda item: item["page_anchor"])
        return style_bible, selected

    def _acquire_image_generation_slot(self) -> float:
        limiter_ref = self.db.collection(IMAGE_RATE_LIMIT_COLLECTION).document(
            "global_image_generation"
        )
        transaction = self.db.transaction()
        now = datetime.now(timezone.utc)

        @g_firestore.transactional
        def _claim(txn):
            snapshot = limiter_ref.get(transaction=txn)
            data = snapshot.to_dict() if snapshot.exists else {}
            window_started_at = data.get("window_started_at") or now
            count = int(data.get("count") or 0)
            elapsed = (now - window_started_at).total_seconds()
            if elapsed >= 60:
                window_started_at = now
                count = 0
            if count >= IMAGE_QUOTA_PER_MINUTE:
                return max(0.0, 60.0 - elapsed)
            txn.set(
                limiter_ref,
                {
                    "window_started_at": window_started_at,
                    "count": count + 1,
                    "updated_at": now,
                },
                merge=True,
            )
            return 0.0

        return _claim(transaction)

    def _compose_image_prompt(
        self,
        scene: dict[str, Any],
        state: dict[str, Any],
        character_lookup: dict[str, dict[str, Any]],
        visual_style: dict[str, Any],
        image_plan: dict[str, Any],
    ) -> dict[str, Any]:
        participants = [
            character_lookup[item]["primary_name"]
            for item in scene["participants"]
            if item in character_lookup
        ]
        absent = [
            character["primary_name"]
            for character in character_lookup.values()
            if character["character_id"] not in scene["participants"]
        ]
        identity_lines = []
        for participant in state.get("character_states", []):
            profile = character_lookup.get(participant["character_id"])
            if not profile:
                continue
            identity_lines.append(
                f"{profile['primary_name']}: face/body must stay consistent, clothing={participant['clothing']}, expression={participant['expression']}"
            )

        prompt = "\n".join(
            [
                "Illustrate a key moment from a novel for an in-book reading experience.",
                f"Book visual style: {visual_style.get('style_key', 'literary')}",
                f"Medium: {visual_style.get('medium', 'editorial illustration')}",
                f"Palette: {visual_style.get('palette', 'story-consistent palette')}",
                f"Era feel: {visual_style.get('era_feel', 'story-consistent era')}",
                f"Scene: {scene['description']}",
                f"Location: {scene['location']}",
                f"Tone: {scene['emotional_tone']}",
                f"Prompt focus: {image_plan.get('prompt_focus', scene['description'])}",
                f"Surrounding context: {image_plan.get('surrounding_context', scene['description'])}",
                f"Participants shown: {', '.join(participants) if participants else 'No named participants'}",
                f"Characters explicitly absent from frame: {', '.join(absent[:6]) if absent else 'None'}",
                "Character continuity rules:",
                *identity_lines,
                (
                    "Composition: full-page hero illustration, portrait-oriented, immersive, dramatic focal point, "
                    "no text in image."
                    if image_plan.get("layout") == IMAGE_LAYOUT_HERO
                    else "Composition: inline book illustration, compact horizontal composition that fits naturally between paragraphs, no text in image."
                ),
            ]
        )
        return {
            "prompt_pack": prompt,
            "participants": participants,
            "excluded_characters": absent[:6],
            "tone": scene["emotional_tone"],
            "location": scene["location"],
            "layout": image_plan.get("layout", IMAGE_LAYOUT_INLINE),
            "aspect_ratio": "3:4"
            if image_plan.get("layout") == IMAGE_LAYOUT_HERO
            else "16:9",
            "style_bible": visual_style,
        }

    async def _generate_image_asset(
        self,
        book_id: str,
        scene: dict[str, Any],
        prompt_pack: dict[str, Any],
        image_plan: dict[str, Any],
    ) -> dict[str, Any]:
        asset_id = image_plan["asset_id"]
        relative_path = f"images/{asset_id}.png"
        asset = {
            "asset_id": asset_id,
            "scene_id": scene["scene_id"],
            "chapter_id": scene["chapter_id"],
            "page_anchor": image_plan["page_anchor"],
            "paragraph_anchor": image_plan.get("paragraph_anchor", 0),
            "placement_mode": image_plan.get("placement_mode", "between_paragraphs"),
            "layout": image_plan.get("layout", IMAGE_LAYOUT_INLINE),
            "importance_score": image_plan.get("importance_score", 0.5),
            "status": "prompt_ready",
            "prompt_pack": prompt_pack,
            "image_url": None,
            "created_at": datetime.now(timezone.utc),
        }
        try:
            wait_seconds = self._acquire_image_generation_slot()
            while wait_seconds > 0:
                await asyncio.sleep(wait_seconds)
                wait_seconds = self._acquire_image_generation_slot()
            image_base64 = await book_service._generate_image_async(
                prompt_pack["prompt_pack"],
                aspect_ratio=prompt_pack.get("aspect_ratio", "16:9"),
            )
            if image_base64 and len(image_base64) > 0:
                content = base64.b64decode(image_base64)
                if len(content) > 0:
                    storage_service.save_file(
                        book_id, relative_path, content, content_type="image/png"
                    )
                    asset["status"] = "generated"
                    asset["image_url"] = self.get_runtime_url(book_id, relative_path)
                else:
                    asset["status"] = "error"
                    asset["error"] = "Image generation returned an empty result"
            else:
                asset["status"] = "error"
                asset["error"] = "Image generation returned an empty result"
        except Exception as exc:
            asset["status"] = "error"
            asset["error"] = str(exc)
        return asset

    def _page_batches(
        self, pages: list[dict[str, Any]], size: int
    ) -> list[list[dict[str, Any]]]:
        return [pages[index : index + size] for index in range(0, len(pages), size)]

    def _hash_index(self, seed: str, pool_size: int) -> int:
        digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()
        return int(digest[:8], 16) % pool_size

    def _pick_voice(
        self, seed: str, pool: list[str], reserved: set[str] | None = None
    ) -> str:
        reserved = reserved or set()
        start = self._hash_index(seed, len(pool))
        for offset in range(len(pool)):
            candidate = pool[(start + offset) % len(pool)]
            if candidate not in reserved:
                return candidate
        return pool[start]

    def _build_voice_cast(
        self,
        book_id: str,
        character_map: dict[str, dict[str, Any]],
        existing_cast: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        existing_cast = existing_cast or {}
        narrator_entry = (existing_cast.get("narrator") or {}).copy()
        narrator_voice = narrator_entry.get("voice_name") or self._pick_voice(
            f"{book_id}:narrator",
            NARRATOR_VOICE_POOL,
        )
        narrator_entry.update(
            {
                "speaker_id": "narrator",
                "speaker_label": "Narrator",
                "voice_name": narrator_voice,
                "voice_role": "narrator",
            }
        )

        characters_cast = dict(existing_cast.get("characters") or {})
        reserved_voices = {narrator_voice}
        for entry in characters_cast.values():
            voice_name = entry.get("voice_name")
            if voice_name:
                reserved_voices.add(voice_name)

        rebuilt_characters: dict[str, dict[str, Any]] = {}
        for character_id in sorted(character_map):
            if character_id == "narrator":
                continue
            profile = character_map[character_id]
            existing_entry = dict(characters_cast.get(character_id) or {})
            voice_name = existing_entry.get("voice_name")
            if not voice_name:
                voice_name = self._pick_voice(
                    f"{book_id}:{character_id}",
                    CHARACTER_VOICE_POOL,
                    reserved_voices,
                )
            reserved_voices.add(voice_name)
            rebuilt_characters[character_id] = {
                "speaker_id": character_id,
                "speaker_label": profile.get(
                    "primary_name", character_id.replace("-", " ").title()
                ),
                "voice_name": voice_name,
                "voice_role": "character",
            }

        return {
            "narrator": narrator_entry,
            "characters": rebuilt_characters,
            "language": AUDIO_LANGUAGE,
            "audio_engine": AUDIO_ENGINE,
            "audio_version": AUDIO_VERSION,
        }

    def _resolve_cast_voice(
        self,
        voice_cast: dict[str, Any],
        speaker_id: str,
        fallback_label: str = "Narrator",
    ) -> dict[str, Any]:
        if speaker_id == "narrator":
            entry = dict(voice_cast.get("narrator") or {})
        else:
            entry = dict((voice_cast.get("characters") or {}).get(speaker_id) or {})
        if entry:
            return entry
        narrator = dict(voice_cast.get("narrator") or {})
        narrator.setdefault("speaker_id", "narrator")
        narrator.setdefault("speaker_label", fallback_label)
        narrator.setdefault("voice_name", NARRATOR_VOICE_POOL[0])
        narrator.setdefault("voice_role", "narrator")
        return narrator

    def _audio_file_extension(self, mime_type: str | None) -> str:
        normalized = (mime_type or "").lower()
        if "mpeg" in normalized or "mp3" in normalized:
            return ".mp3"
        if "wav" in normalized or "wave" in normalized:
            return ".wav"
        return ".bin"

    def _build_tts_prompt(
        self,
        text: str,
        voice_role: str,
        speaker_label: str,
        tone: str,
    ) -> str:
        style = [
            "Render this as premium audiobook narration.",
            "Speak the passage verbatim and do not add commentary.",
            "Use natural pacing, expressive prosody, and clean sentence boundaries.",
        ]
        if voice_role == "narrator":
            style.append("Treat this as descriptive prose from the primary narrator.")
        else:
            style.append(
                f"Treat this as dialogue spoken by {speaker_label} in character."
            )
        if tone != "reflective":
            style.append(f"Emotional color: {tone}.")
        style.append("Passage:")
        style.append(text)
        return "\n".join(style)

    def _synthesize_audio_part(
        self,
        book_id: str,
        segment_id: str,
        part_id: str,
        text: str,
        voice_name: str,
        voice_role: str,
        speaker_label: str,
        tone: str,
    ) -> tuple[str, str]:
        if gemini_client is None:
            raise RuntimeError("Vertex Gemini client is not configured")

        response = gemini_client.models.generate_content(
            model=AUDIO_MODEL,
            contents=self._build_tts_prompt(text, voice_role, speaker_label, tone),
            config=types.GenerateContentConfig(
                response_modalities=["AUDIO"],
                temperature=0.7,
                speech_config=types.SpeechConfig(
                    language_code=AUDIO_LANGUAGE,
                    voice_config=types.VoiceConfig(
                        prebuilt_voice_config=types.PrebuiltVoiceConfig(
                            voice_name=voice_name
                        )
                    ),
                ),
            ),
        )

        inline_data = None
        for candidate in response.candidates or []:
            for part in (
                candidate.content.parts
                if candidate.content and candidate.content.parts
                else []
            ):
                if part.inline_data and part.inline_data.data:
                    inline_data = part.inline_data
                    break
            if inline_data:
                break
        if not inline_data or not inline_data.data:
            raise RuntimeError("Gemini TTS did not return audio data")

        extension = self._audio_file_extension(inline_data.mime_type)
        relative_path = f"audio/{segment_id}-{part_id}{extension}"
        storage_service.save_file(
            book_id, relative_path, inline_data.data, content_type=inline_data.mime_type
        )
        return relative_path, self.get_runtime_url(book_id, relative_path)

    def _audio_manifest_needs_reset(
        self,
        book_data: dict[str, Any],
        segments: list[dict[str, Any]],
    ) -> bool:
        if not segments:
            return False
        if (
            book_data.get("audio_engine") != AUDIO_ENGINE
            or book_data.get("audio_version") != AUDIO_VERSION
        ):
            return True
        for segment in segments:
            if (
                segment.get("audio_engine") != AUDIO_ENGINE
                or segment.get("audio_version") != AUDIO_VERSION
            ):
                return True
            for part in segment.get("parts", []):
                if (
                    part.get("audio_engine") != AUDIO_ENGINE
                    or part.get("audio_version") != AUDIO_VERSION
                ):
                    return True
        return False

    def _clear_audio_runtime(self, book_id: str) -> None:
        storage_service.delete_prefix(book_id, "audio/")

    def invalidate_legacy_audio_if_needed(
        self,
        book_id: str,
        book_ref,
        book_data: dict[str, Any],
    ) -> tuple[dict[str, Any], bool]:
        segments = [
            doc.to_dict() for doc in book_ref.collection("audio_segments").stream()
        ]
        if not self._audio_manifest_needs_reset(book_data, segments):
            return book_data, False

        self._replace_collection(book_ref, "audio_segments", [], "segment_id")
        self._clear_audio_runtime(book_id)
        refreshed_book = {
            **book_data,
            "audio_generation_started": False,
            "audio_generated_at": None,
            "audio_reset_required": True,
            "audio_reset_at": datetime.now(timezone.utc),
            "audio_engine": AUDIO_ENGINE,
            "audio_version": AUDIO_VERSION,
            "audio_language": AUDIO_LANGUAGE,
        }
        capabilities = self.default_capabilities()
        capabilities.update(book_data.get("capabilities") or {})
        capabilities["audio"] = CAPABILITY_PENDING
        refreshed_book["capabilities"] = capabilities
        refreshed_book["feature_state"] = self.compute_feature_state(refreshed_book)
        try:
            book_ref.update(
                {
                    "audio_generation_started": False,
                    "audio_generated_at": None,
                    "audio_reset_required": True,
                    "audio_reset_at": datetime.now(timezone.utc),
                    "audio_engine": AUDIO_ENGINE,
                    "audio_version": AUDIO_VERSION,
                    "audio_language": AUDIO_LANGUAGE,
                    "capabilities": capabilities,
                    "feature_state": refreshed_book["feature_state"],
                }
            )
        except Exception as e:
            LOGGER.error(
                f"Failed to update audio invalidation fields for book {book_id}: {e}",
                exc_info=True,
            )
        return refreshed_book, True

    async def _generate_audio_segment(
        self,
        book_id: str,
        segment_id: str,
        pages: list[dict[str, Any]],
        chapter_id: str,
        character_map: dict[str, dict[str, Any]],
        voice_cast: dict[str, Any],
        dialogue_lookup: dict[int, list[dict[str, Any]]],
        tone_lookup: dict[int, str],
        starter: bool,
    ) -> dict[str, Any]:
        parts: list[dict[str, Any]] = []
        combined_text = "\n\n".join(page["text_content"] for page in pages)
        page_numbers = [page["page_number"] for page in pages]
        for page in pages:
            page_dialogues = dialogue_lookup.get(page["page_number"], [])
            blocks = split_audio_blocks(page["text_content"])
            for block_index, block in enumerate(blocks, start=1):
                speaker_id = "narrator"
                confidence = 1.0
                if block["kind"] == "dialogue" and page_dialogues:
                    matched = next(
                        (
                            item
                            for item in page_dialogues
                            if item["text"] in block["text"]
                        ),
                        page_dialogues[0],
                    )
                    speaker_id = matched["speaker_id"]
                    confidence = matched["speaker_confidence"]
                    if confidence < 0.6:
                        speaker_id = "narrator"
                cast_entry = self._resolve_cast_voice(
                    voice_cast,
                    speaker_id,
                    character_map.get(speaker_id, {}).get("primary_name", "Narrator"),
                )
                tone = tone_lookup.get(page["page_number"], "reflective")
                part_record = {
                    "part_id": f"part-{page['page_number']:04d}-{block_index:02d}",
                    "page_number": page["page_number"],
                    "speaker_id": cast_entry.get("speaker_id", speaker_id),
                    "speaker_label": cast_entry.get(
                        "speaker_label",
                        character_map.get(speaker_id, {}).get(
                            "primary_name", "Narrator"
                        ),
                    ),
                    "speaker_confidence": confidence,
                    "voice_name": cast_entry.get("voice_name"),
                    "voice_role": cast_entry.get("voice_role", "narrator"),
                    "text": block["text"],
                    "status": "script_ready",
                    "audio_url": None,
                    "audio_engine": AUDIO_ENGINE,
                    "audio_version": AUDIO_VERSION,
                    "language": AUDIO_LANGUAGE,
                }
                try:
                    _, audio_url = await asyncio.to_thread(
                        self._synthesize_audio_part,
                        book_id,
                        segment_id,
                        part_record["part_id"],
                        block["text"],
                        part_record["voice_name"],
                        part_record["voice_role"],
                        part_record["speaker_label"],
                        tone,
                    )
                    part_record["status"] = "ready"
                    part_record["audio_url"] = audio_url
                except Exception as exc:
                    part_record["status"] = "error"
                    part_record["error"] = str(exc)
                parts.append(part_record)

        return {
            "segment_id": segment_id,
            "chapter_id": chapter_id,
            "page_start": min(page_numbers),
            "page_end": max(page_numbers),
            "is_starter": starter,
            "status": "ready"
            if parts and all(part["status"] == "ready" for part in parts)
            else "partial",
            "script_preview": safe_sentence_excerpt(combined_text, 220),
            "parts": parts,
            "audio_engine": AUDIO_ENGINE,
            "audio_version": AUDIO_VERSION,
            "language": AUDIO_LANGUAGE,
            "voice_cast_version": AUDIO_VERSION,
            "created_at": datetime.now(timezone.utc),
        }

    async def ensure_book_processing(self, book_id: str) -> Optional[dict[str, Any]]:
        if not self.db:
            return None
        book_ref = self.db.collection("books").document(book_id)
        book_doc = book_ref.get()
        if not book_doc.exists:
            return None
        book_data = book_doc.to_dict()
        artifact_version = book_data.get("artifact_version") or "v1"
        return self.enqueue_ingest_job(book_id, artifact_version)

    async def ensure_remaining_audio(self, book_id: str) -> list[dict[str, Any]]:
        if not self.db:
            return []
        book_ref = self.db.collection("books").document(book_id)
        book_doc = book_ref.get()
        if not book_doc.exists:
            return []
        book_data = book_doc.to_dict()
        existing_segments = [
            segment.to_dict()
            for segment in book_ref.collection("audio_segments").stream()
        ]
        existing_ids = {
            segment["segment_id"]
            for segment in existing_segments
            if segment.get("status") in {"ready", "completed"}
        }
        return self.enqueue_audio_backfill_jobs(
            book_id,
            book_data.get("artifact_version") or "v1",
            book_data.get("audio_plan") or [],
            existing_ids,
        )

    async def run_job(self, job_id: str) -> dict[str, Any]:
        claimed = self._claim_job(job_id)
        if claimed is None:
            return {"job_id": job_id, "status": "skipped"}
        if claimed.get("status") == "completed":
            return {"job_id": job_id, "status": "completed"}

        book_ref = self.db.collection("books").document(claimed["book_id"])
        book_doc = book_ref.get()
        if not book_doc.exists:
            self._fail_job(job_id, "Book not found")
            return {"job_id": job_id, "status": "failed"}
        book_data = book_doc.to_dict()
        self._refresh_job_projection(claimed["book_id"])
        try:
            if claimed["job_type"] == JOB_TYPE_INGEST:
                await self._run_ingest_job(book_ref, book_data, claimed)
            elif claimed["job_type"] == JOB_TYPE_READER_INDEX:
                await self._run_reader_index_job(book_ref, book_data, claimed)
            elif claimed["job_type"] == JOB_TYPE_IMAGE:
                await self._run_image_job(book_ref, book_data, claimed)
            elif claimed["job_type"] == JOB_TYPE_AUDIO_STARTER:
                await self._run_audio_job(
                    book_ref, book_data, claimed, starter_only=True
                )
            elif claimed["job_type"] == JOB_TYPE_AUDIO_BACKFILL:
                await self._run_audio_job(
                    book_ref, book_data, claimed, starter_only=False
                )
            else:
                raise RuntimeError(f"Unsupported job type: {claimed['job_type']}")
            self._complete_job(job_id)
            self._refresh_job_projection(claimed["book_id"])
            return {"job_id": job_id, "status": "completed"}
        except Exception as exc:
            self._fail_job(job_id, str(exc))
            refreshed = book_ref.get().to_dict() or {}
            job_type = claimed["job_type"]
            if job_type in {JOB_TYPE_INGEST, JOB_TYPE_READER_INDEX}:
                failed = self._merge_book_runtime(refreshed, {"last_error": str(exc)})
                self._update_book(
                    claimed["book_id"],
                    {
                        "last_error": str(exc),
                        "lifecycle_status": "failed",
                        "status": "failed",
                        "feature_state": failed["feature_state"],
                    },
                )
            elif job_type == JOB_TYPE_IMAGE:
                refreshed_runtime = self._book_runtime(refreshed)
                refreshed_runtime["capabilities"]["images"] = CAPABILITY_ERROR
                refreshed_runtime["phases"]["image_generation"]["status"] = "failed"
                refreshed_runtime["phases"]["image_generation"]["error"] = str(exc)
                merged = self._merge_book_runtime(
                    refreshed,
                    {
                        "capabilities": refreshed_runtime["capabilities"],
                        "phases": refreshed_runtime["phases"],
                    },
                )
                self._update_book(
                    claimed["book_id"],
                    {
                        "capabilities": merged["capabilities"],
                        "phases": merged["phases"],
                        "feature_state": merged["feature_state"],
                        "last_error": str(exc),
                    },
                )
            self._refresh_job_projection(claimed["book_id"])
            raise

    async def _run_ingest_job(
        self, book_ref, book_data: dict[str, Any], job: dict[str, Any]
    ) -> None:
        book_id = job["book_id"]
        artifact_version = job["artifact_version"]
        pdf_path = book_data.get("pdf_storage_path")

        # Handle legacy absolute paths or relative paths
        if pdf_path and os.path.isabs(pdf_path):
            pdf_path = Path(pdf_path).name

        pdf_content = storage_service.read_file(book_id, pdf_path or "source.pdf")
        if not pdf_content or len(pdf_content) == 0:
            raise RuntimeError("Stored PDF is empty or invalid for processing.")

        merged = self._merge_book_runtime(
            book_data,
            {
                "artifact_version": artifact_version,
                "last_error": None,
                "lifecycle_status": "ingesting",
            },
        )
        merged = self._set_phase_state(
            book_id, merged, JOB_TYPE_INGEST, "running", progress=0
        )
        chunks, extracted_metadata = self._extract_pages_in_chunks(
            pdf_content, PAGE_CHUNK_SIZE
        )
        total_pages = extracted_metadata.get("page_count", 0)
        visible_pages = 0
        for chunk in chunks:
            for page in chunk:
                page["artifact_version"] = artifact_version
            self._upsert_collection_items(book_ref, "pages", chunk, "page_id")
            visible_pages += len(chunk)
            runtime = self._book_runtime(merged)
            runtime["capabilities"]["read"] = CAPABILITY_READY
            update_payload = {
                "title": book_data.get("title")
                or extracted_metadata.get("title")
                or "Untitled",
                "author": book_data.get("author")
                or extracted_metadata.get("author")
                or "Unknown Author",
                "page_count": total_pages,
                "visible_page_count": visible_pages,
                "reader_ready": True,
                "capabilities": runtime["capabilities"],
                "lifecycle_status": "reader_ready",
            }
            merged = self._merge_book_runtime(merged, update_payload)
            merged = self._set_phase_state(
                book_id,
                merged,
                JOB_TYPE_INGEST,
                "running",
                progress=int((visible_pages / max(total_pages, 1)) * 100),
            )
            self._update_book(
                book_id,
                {
                    "title": merged["title"],
                    "author": merged["author"],
                    "page_count": merged["page_count"],
                    "visible_page_count": merged["visible_page_count"],
                    "reader_ready": merged["reader_ready"],
                    "capabilities": merged["capabilities"],
                    "feature_state": merged["feature_state"],
                    "status": merged["status"],
                    "lifecycle_status": merged["lifecycle_status"],
                    "artifact_version": artifact_version,
                },
            )
        merged = self._set_phase_state(
            book_id, merged, JOB_TYPE_INGEST, "completed", progress=100
        )
        self._update_book(
            book_id,
            {
                "processed_at": datetime.now(timezone.utc),
                "feature_state": merged["feature_state"],
                "status": merged["status"],
                "lifecycle_status": merged["lifecycle_status"],
            },
        )
        self.enqueue_reader_index_job(book_id, artifact_version, job["job_id"])

    async def _run_reader_index_job(
        self, book_ref, book_data: dict[str, Any], job: dict[str, Any]
    ) -> None:
        book_id = job["book_id"]
        artifact_version = job["artifact_version"]
        merged = self._set_phase_state(
            book_id, book_data, JOB_TYPE_READER_INDEX, "running", progress=0
        )
        pages = [
            page.to_dict()
            for page in book_ref.collection("pages").order_by("page_number").stream()
        ]
        if not pages:
            raise RuntimeError("No pages extracted for reader indexing.")
        chapters = self._build_chapters(pages)
        characters = self._build_characters(pages)
        scenes = self._build_scenes(chapters, pages, characters)
        story_states = self._build_story_states(scenes, characters)
        self._assign_page_links(pages, chapters, scenes)
        dialogue_segments = self._build_dialogue_segments(pages, characters)
        glossary_contexts = self._build_glossary_contexts(pages, chapters, scenes)
        chat_index = self._build_chat_index(chapters, scenes, characters)
        for page in pages:
            page["artifact_version"] = artifact_version
        self._upsert_collection_items(book_ref, "pages", pages, "page_id")
        self._replace_collection(book_ref, "chapters", chapters, "chapter_id")
        self._replace_collection(
            book_ref, "dialogue_segments", dialogue_segments, "segment_id"
        )
        self._replace_collection(book_ref, "characters", characters, "character_id")
        self._replace_collection(book_ref, "scenes", scenes, "scene_id")
        self._replace_collection(book_ref, "story_states", story_states, "state_id")
        self._replace_collection(
            book_ref, "glossary_contexts", glossary_contexts, "context_id"
        )
        self._replace_collection(book_ref, "chat_index", chat_index, "entry_id")
        character_lookup = {item["character_id"]: item for item in characters}
        voice_cast = self._build_voice_cast(
            book_id, character_lookup, book_data.get("voice_cast")
        )
        visual_style_bible, image_plan = self._select_image_plan(
            book_data.get("title", "Untitled"),
            pages,
            chapters,
            scenes,
            characters,
        )
        audio_plan = self._build_audio_plan(pages, chapters)
        runtime = self._book_runtime(merged)
        runtime["capabilities"]["chat"] = CAPABILITY_READY
        merged = self._merge_book_runtime(
            merged,
            {
                "voice_cast": voice_cast,
                "visual_style_bible": visual_style_bible,
                "image_plan": image_plan,
                "image_plan_scene_ids": [item["scene_id"] for item in image_plan],
                "audio_plan": audio_plan,
                "audio_plan_total": len(audio_plan),
                "capabilities": runtime["capabilities"],
            },
        )
        merged = self._set_phase_state(
            book_id, merged, JOB_TYPE_READER_INDEX, "completed", progress=100
        )
        self._update_book(
            book_id,
            {
                "voice_cast": voice_cast,
                "visual_style_bible": visual_style_bible,
                "image_plan": image_plan,
                "image_plan_scene_ids": [item["scene_id"] for item in image_plan],
                "audio_plan": audio_plan,
                "audio_plan_total": len(audio_plan),
                "capabilities": merged["capabilities"],
                "feature_state": merged["feature_state"],
                "status": merged["status"],
                "lifecycle_status": merged["lifecycle_status"],
                "audio_engine": AUDIO_ENGINE,
                "audio_version": AUDIO_VERSION,
                "audio_model": AUDIO_MODEL,
                "audio_language": AUDIO_LANGUAGE,
                "audio_region": GEMINI_LOCATION,
            },
        )
        self.enqueue_image_jobs(book_id, artifact_version, image_plan, job["job_id"])
        self.enqueue_audio_starter_job(book_id, artifact_version, job["job_id"])

    async def _run_image_job(
        self, book_ref, book_data: dict[str, Any], job: dict[str, Any]
    ) -> None:
        image_plan = job.get("payload", {}).get("image_plan") or {}
        scene_id = image_plan.get("scene_id")
        if not scene_id:
            raise RuntimeError("Missing scene_id for image job")
        scene_doc = book_ref.collection("scenes").document(scene_id).get()
        if not scene_doc.exists:
            raise RuntimeError(f"Scene not found: {scene_id}")
        scene = scene_doc.to_dict()
        scene_state = None
        for state_doc in book_ref.collection("story_states").stream():
            data = state_doc.to_dict()
            if data.get("scene_id") == scene_id:
                scene_state = data
                break
        characters = [
            doc.to_dict() for doc in book_ref.collection("characters").stream()
        ]
        character_lookup = {item["character_id"]: item for item in characters}
        prompt_pack = self._compose_image_prompt(
            scene,
            scene_state or {},
            character_lookup,
            book_data.get("visual_style_bible") or {},
            image_plan,
        )
        asset = await self._generate_image_asset(
            job["book_id"], scene, prompt_pack, image_plan
        )
        if not book_ref.get().exists:
            return
        asset["artifact_version"] = job["artifact_version"]
        book_ref.collection("image_assets").document(asset["asset_id"]).set(
            asset, merge=True
        )
        refreshed_book_data = book_ref.get().to_dict()
        self._refresh_image_progress(job["book_id"], refreshed_book_data)
        if asset.get("status") != "generated":
            error_message = asset.get("error") or "Image generation failed"
            raise RuntimeError(error_message)

    async def _run_audio_job(
        self,
        book_ref,
        book_data: dict[str, Any],
        job: dict[str, Any],
        *,
        starter_only: bool,
    ) -> None:
        book_id = job["book_id"]
        book_data, _ = self.invalidate_legacy_audio_if_needed(
            book_id, book_ref, book_data
        )
        pages = [
            page.to_dict()
            for page in book_ref.collection("pages").order_by("page_number").stream()
        ]
        chapters = [
            chapter.to_dict()
            for chapter in book_ref.collection("chapters")
            .order_by("chapter_number")
            .stream()
        ]
        characters = [
            character.to_dict()
            for character in book_ref.collection("characters").stream()
        ]
        dialogue_segments = [
            segment.to_dict()
            for segment in book_ref.collection("dialogue_segments").stream()
        ]
        scenes = [scene.to_dict() for scene in book_ref.collection("scenes").stream()]
        character_lookup = {
            character["character_id"]: character for character in characters
        }
        voice_cast = self._build_voice_cast(
            book_id, character_lookup, book_data.get("voice_cast")
        )
        dialogue_lookup: dict[int, list[dict[str, Any]]] = {}
        for segment in dialogue_segments:
            dialogue_lookup.setdefault(segment["page_number"], []).append(segment)
        tone_lookup = {
            page["page_number"]: next(
                (
                    scene["emotional_tone"]
                    for scene in scenes
                    if scene["page_start"] <= page["page_number"] <= scene["page_end"]
                ),
                "reflective",
            )
            for page in pages
        }
        plan = book_data.get("audio_plan") or self._build_audio_plan(pages, chapters)
        if not plan:
            return
        target_segment = (
            plan[0]
            if starter_only
            else self._get_plan_segment(
                book_data, job.get("payload", {}).get("segment_id", "")
            )
        )
        if not target_segment:
            return
        segment_id = target_segment["segment_id"]
        if book_ref.collection("audio_segments").document(segment_id).get().exists:
            self._refresh_audio_progress(book_id, book_ref.get().to_dict())
            return
        segment_pages = [
            page
            for page in pages
            if page["page_number"] in set(target_segment["page_numbers"])
        ]
        if not segment_pages:
            raise RuntimeError(f"Missing pages for audio segment {segment_id}")
        segment = await self._generate_audio_segment(
            book_id,
            segment_id,
            segment_pages,
            target_segment["chapter_id"],
            character_lookup,
            voice_cast,
            dialogue_lookup,
            tone_lookup,
            bool(target_segment.get("is_starter")),
        )
        if not book_ref.get().exists:
            return
        book_ref.collection("audio_segments").document(segment_id).set(
            segment, merge=True
        )
        self._update_book(
            book_id,
            {
                "audio_generation_started": True,
                "audio_generated_at": datetime.now(timezone.utc),
                "audio_reset_required": False,
                "voice_cast": voice_cast,
            },
        )
        self._refresh_audio_progress(book_id, book_ref.get().to_dict())


__all__ = ["CanonicalBookPipeline", "PIPELINE_STAGE_ORDER"]
