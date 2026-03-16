import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from deps import db, reader_ai_service, verify_firebase_token, ensure_book_owner
from models import SmartChatRequest, SmartChatResponse, DebateRequest, DebateResponse

router = APIRouter()


@router.post("/api/books/{book_id}/chat", response_model=SmartChatResponse)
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


@router.post("/api/debate", response_model=DebateResponse)
async def debate(request: DebateRequest, token: dict = Depends(verify_firebase_token)):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    cache_resource_name = book_data.get("cache_resource_name")

    if not cache_resource_name:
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


@router.post("/api/debate/stream")
async def debate_stream(
    request: DebateRequest, token: dict = Depends(verify_firebase_token)
):
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    user_id = token.get("uid")
    book_ref = db.collection("books").document(request.book_id)
    book_doc = book_ref.get()

    if not book_doc.exists:
        raise HTTPException(status_code=404, detail="Book not found")

    book_data = book_doc.to_dict()
    if book_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    pages = []
    for page_doc in book_ref.collection("pages").order_by("page_number").stream():
        pages.append(page_doc.to_dict().get("text_content", ""))

    book_context = "\n\n".join(pages)

    async def generate_stream():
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
