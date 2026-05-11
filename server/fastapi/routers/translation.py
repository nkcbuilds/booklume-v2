from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from deps import db, verify_firebase_token
from models import (
    TranslationRequest,
    TranslationStatusResponse,
    TranslatedPagesResponse,
)

router = APIRouter()


async def translate_book_pages(
    book_id: str,
    target_lang: str,
    book_ref,
    translation_ref,
):
    from agents.translator import translation_agent

    try:
        pages_ref = book_ref.collection("pages").order_by("page_number").stream()
        pages = list(pages_ref)

        existing_pages = list(translation_ref.collection("pages").stream())
        existing_page_numbers = {
            doc.to_dict().get("page_number") for doc in existing_pages
        }

        translated_count = len(existing_page_numbers)
        translation_ref.update(
            {"translated_pages": translated_count, "status": "translating"}
        )

        failed_pages: list[int] = []

        for page_doc in pages:
            page_data = page_doc.to_dict()
            page_number = page_data.get("page_number", 0)
            original_text = page_data.get("text_content", "")

            if page_number in existing_page_numbers:
                continue

            if not original_text.strip():
                translation_ref.collection("pages").document(str(page_number)).set(
                    {
                        "page_number": page_number,
                        "text_content": "",
                        "original_text": original_text,
                    }
                )
                translated_count += 1
                continue

            try:
                translated_text = await translation_agent.translate(
                    original_text, target_lang
                )

                translation_ref.collection("pages").document(str(page_number)).set(
                    {
                        "page_number": page_number,
                        "text_content": translated_text,
                        "original_text": original_text,
                    }
                )

                translated_count += 1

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
                failed_pages.append(page_number)

        if failed_pages:
            translation_ref.update(
                {
                    "status": "error",
                    "translated_pages": translated_count,
                    "completed_at": datetime.now(timezone.utc),
                    "error": f"Failed to translate {len(failed_pages)} page(s)",
                    "failed_pages": failed_pages,
                }
            )
            print(
                f"[Translation] Book {book_id} translation finished with errors: {len(failed_pages)} page(s) failed"
            )
        else:
            translation_ref.update(
                {
                    "status": "completed",
                    "translated_pages": translated_count,
                    "completed_at": datetime.now(timezone.utc),
                    "error": None,
                    "failed_pages": [],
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


@router.post("/api/books/{book_id}/translate", response_model=TranslationStatusResponse)
async def translate_book(
    book_id: str,
    request: TranslationRequest,
    background_tasks: BackgroundTasks,
    token: dict = Depends(verify_firebase_token),
):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    target_lang = request.target_language

    from agents.translator import TranslationAgent

    if not TranslationAgent.is_supported(target_lang):
        raise HTTPException(
            status_code=400, detail=f"Unsupported language: {target_lang}"
        )

    if target_lang == "en":
        raise HTTPException(
            status_code=400, detail="Target language matches source language"
        )

    book_ref = db.collection("books").document(book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    total_pages = book_data.get("page_count", 0)

    translation_ref = book_ref.collection("translations").document(target_lang)
    translation_doc = translation_ref.get()

    if translation_doc.exists:
        trans_data = translation_doc.to_dict()
        status = trans_data.get("status", "pending")
        translated_count = trans_data.get("translated_pages", 0)

        if status != "completed" and translated_count < total_pages:
            translation_ref.update({"status": "pending"})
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
                status="pending",
                translated_pages=translated_count,
                total_pages=total_pages,
            )

        return TranslationStatusResponse(
            book_id=book_id,
            target_language=target_lang,
            status=status,
            translated_pages=translated_count,
            total_pages=total_pages,
        )

    translation_ref.set(
        {
            "status": "translating",
            "target_language": target_lang,
            "translated_pages": 0,
            "total_pages": total_pages,
            "created_at": datetime.now(timezone.utc),
        }
    )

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


@router.get(
    "/api/books/{book_id}/translations/{lang}/status",
    response_model=TranslationStatusResponse,
)
async def get_translation_status(
    book_id: str, lang: str, token: dict = Depends(verify_firebase_token)
):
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

    total_pages = book_data.get("page_count", 0)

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


@router.get(
    "/api/books/{book_id}/translations/{lang}/pages",
    response_model=TranslatedPagesResponse,
)
async def get_translated_pages(
    book_id: str, lang: str, token: dict = Depends(verify_firebase_token)
):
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
