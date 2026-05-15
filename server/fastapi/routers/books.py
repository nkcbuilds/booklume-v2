import json
import os
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from firebase_admin import firestore
from google.cloud.firestore_v1.base_query import FieldFilter
from cachetools import TTLCache
from deps import (
    db,
    pipeline_service,
    verify_firebase_token,
    ensure_book_owner,
    normalize_lifecycle_status,
    derive_capabilities,
    derive_feature_state,
    upload_image_to_storage,
)
from models import BookStatusResponse

router = APIRouter()

# Cache up to 50 PDFs, evict after 30 minutes
pdf_cache: TTLCache = TTLCache(maxsize=50, ttl=1800)


@router.get("/api/books")
async def list_books(token: dict = Depends(verify_firebase_token)):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    def get_created_at(d):
        val = d.to_dict().get("created_at")
        if not val:
            return datetime.min.replace(tzinfo=timezone.utc)

        if isinstance(val, str):
            try:
                val = datetime.fromisoformat(val.replace("Z", "+00:00"))
            except ValueError:
                return datetime.min.replace(tzinfo=timezone.utc)
        elif isinstance(val, (int, float)):
            try:
                timestamp = val / 1000 if val > 1e11 else val
                val = datetime.fromtimestamp(timestamp, tz=timezone.utc)
            except (ValueError, OSError, OverflowError):
                return datetime.min.replace(tzinfo=timezone.utc)
        elif not isinstance(val, datetime):
            return datetime.min.replace(tzinfo=timezone.utc)

        if getattr(val, "tzinfo", None) is None:
            return val.replace(tzinfo=timezone.utc)
        return val

    use_server_side_sort = os.getenv(
        "BOOKS_QUERY_SERVER_SORT", "false"
    ).strip().lower() not in {"", "0", "false", "no"}

    if use_server_side_sort:
        try:
            print("[DEBUG] Fetching books for user with server-side sort")
            books_ref = (
                db.collection("books")
                .where(filter=FieldFilter("user_id", "==", user_id))
                .order_by("created_at", direction=firestore.Query.DESCENDING)
            )
            docs = list(books_ref.stream())
        except Exception as e:
            print(f"[WARNING] Firestore validation failed (likely missing index): {e}")
            print("[INFO] Falling back to client-side sorting")
            books_ref = db.collection("books").where(
                filter=FieldFilter("user_id", "==", user_id)
            )
            docs = list(books_ref.stream())
            docs.sort(key=get_created_at, reverse=True)
    else:
        books_ref = db.collection("books").where(
            filter=FieldFilter("user_id", "==", user_id)
        )
        docs = list(books_ref.stream())
        docs.sort(key=get_created_at, reverse=True)

    books = []

    for doc in docs:
        data = doc.to_dict()
        lifecycle_status = normalize_lifecycle_status(
            data.get("lifecycle_status"),
            data.get("status"),
        )
        audio_count = 0
        if not data.get("capabilities"):
            audio_count = sum(
                1
                for _ in db.collection("books")
                .document(doc.id)
                .collection("audio_segments")
                .stream()
            )
        capabilities = derive_capabilities(
            data,
            lifecycle_status,
            audio_count=audio_count,
        )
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
                "created_at": (
                    data["created_at"].isoformat()
                    if isinstance(data.get("created_at"), datetime)
                    else str(data.get("created_at"))
                    if data.get("created_at")
                    else None
                ),
                "has_cache": reader_ready,
                "reader_ready": reader_ready,
                "lifecycle_status": lifecycle_status,
                "status": lifecycle_status,
                "capabilities": capabilities,
                "feature_state": feature_state,
            }
        )

    return {"books": books}


@router.delete("/api/books/{book_id}")
async def delete_book(book_id: str, token: dict = Depends(verify_firebase_token)):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    book_ref = db.collection("books").document(book_id)
    book = book_ref.get()

    if not book.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    if book.to_dict().get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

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
            if collection_name == "translations":
                for translated_page in doc.reference.collection("pages").stream():
                    batch.delete(translated_page.reference)
                    operations += 1
                    if operations >= 450:
                        _commit_batch()
            batch.delete(doc.reference)
            operations += 1
            if operations >= 450:
                _commit_batch()

    for job_doc in (
        db.collection("pipeline_jobs")
        .where(filter=FieldFilter("book_id", "==", book_id))
        .stream()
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


@router.get("/api/books/{book_id}/status", response_model=BookStatusResponse)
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
        current_jobs = refreshed.get("active_jobs", [])
        if active_jobs != current_jobs:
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


@router.get("/api/books/{book_id}/pages")
async def get_book_pages(book_id: str, token: dict = Depends(verify_firebase_token)):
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
        audio_count=sum(1 for _ in book_ref.collection("audio_segments").stream()),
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


@router.get("/api/books/{book_id}/stream")
async def stream_book(book_id: str, token: dict = Depends(verify_firebase_token)):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    stored_pages = [
        doc.to_dict()
        for doc in book_ref.collection("pages").order_by("page_number").stream()
    ]
    book_doc_full = book_ref.get().to_dict()
    total_pages_expected = book_doc_full.get("total_pages", 0) or book_doc_full.get("page_count", 0)
    processing_complete = book_doc_full.get("processing_complete", False) or (
        total_pages_expected > 0 and len(stored_pages) >= total_pages_expected
    )

    if stored_pages and processing_complete:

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
        try:
            from services.book_service import book_service

            print(f"[DEBUG] Starting stream for book {book_id}")
            print(f"[DEBUG] PDF content size: {len(pdf_content)} bytes")

            chunk_count = 0

            async for output in book_service.process_book_stream(
                pdf_content, book_title
            ):
                chunk_count += 1
                output_type = output.get("type", "unknown")
                page = output.get("page", 0)

                print(f"[DEBUG] Chunk {chunk_count}: type={output_type}, page={page}")

                if output_type == "text":
                    content = output.get("content", "")
                    page_ref = book_ref.collection("pages").document(str(page))
                    page_ref.set(
                        {
                            "page_number": page,
                            "text_content": content,
                        },
                        merge=True,
                    )
                    yield f"data: {json.dumps(output)}\n\n"

                elif output_type == "image_placeholder":
                    scene = output.get("scene", "")
                    yield f"data: {json.dumps({'type': 'image_placeholder', 'page': page, 'scene': scene})}\n\n"

                elif output_type == "image_ready":
                    image_b64 = output.get("image_base64", "")
                    scene = output.get("image_prompt", "")

                    if image_b64:
                        image_data_uri = f"data:image/png;base64,{image_b64}"
                        storage_url = upload_image_to_storage(image_b64, book_id, page)
                        image_url = storage_url if storage_url else image_data_uri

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
                            book_ref.collection("image_assets").document(str(page)).set(
                                {
                                    "page_anchor": page,
                                    "image_url": storage_url,
                                    "image_prompt": scene,
                                    "has_inline_image": True,
                                },
                                merge=True,
                            )
                        else:
                            page_ref = book_ref.collection("pages").document(str(page))
                            page_ref.set(
                                {
                                    "image_prompt": scene,
                                    "has_inline_image": True,
                                    "image_not_persisted": True,
                                },
                                merge=True,
                            )
                            book_ref.collection("image_assets").document(str(page)).set(
                                {
                                    "page_anchor": page,
                                    "image_prompt": scene,
                                    "has_inline_image": True,
                                    "image_not_persisted": True,
                                },
                                merge=True,
                            )

                        yield f"data: {json.dumps({'type': 'image_ready', 'page': page, 'image_url': image_url, 'image_prompt': scene})}\n\n"

                elif output_type == "done":
                    book_ref.update(
                        {
                            "status": "ready",
                            "total_pages": output.get("total_pages", 0),
                            "processed_at": datetime.now(timezone.utc),
                        }
                    )
                    yield f"data: {json.dumps({'type': 'done', 'total_pages': output.get('total_pages', 0)})}\n\n"

                elif output_type == "error":
                    error_msg = output.get("error", "Unknown error")
                    yield f"data: {json.dumps({'type': 'error', 'error': error_msg})}\n\n"

        except Exception as e:
            import traceback

            print(f"[ERROR] Stream error: {e}")
            traceback.print_exc()
            yield f"data: {json.dumps({'type': 'error', 'error': 'An internal error occurred while streaming the book'})}\n\n"
        finally:
            pdf_cache.pop(book_id, None)

    return StreamingResponse(
        generate_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


@router.get("/api/books/{book_id}")
async def get_book(book_id: str, token: dict = Depends(verify_firebase_token)):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")

    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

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
            audio_count=sum(1 for _ in book_ref.collection("audio_segments").stream()),
        ),
        "pages": pages,
    }
