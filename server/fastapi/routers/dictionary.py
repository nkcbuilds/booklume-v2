import json
from fastapi import APIRouter, Depends, HTTPException
from deps import db, reader_ai_service, verify_firebase_token, ensure_book_owner
from models import (
    DefinitionRequest,
    DefinitionResponse,
    BasicDefinitionRequest,
    BasicDefinitionResponse,
    ContextDefinitionRequest,
    ContextDefinitionResponse,
    SelectionExplainRequest,
    SelectionExplainResponse,
)

router = APIRouter()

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


@router.post(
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


@router.post("/api/definition", response_model=DefinitionResponse)
async def get_definition(
    request: DefinitionRequest, token: dict = Depends(verify_firebase_token)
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
        try:
            data = json.loads(response)
        except Exception:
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


@router.post("/api/definition/basic", response_model=BasicDefinitionResponse)
async def get_basic_definition(
    request: BasicDefinitionRequest, token: dict = Depends(verify_firebase_token)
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

    from agents.base import Agent, AgentConfig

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
        definition_text = response.strip()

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


@router.post("/api/definition/context", response_model=ContextDefinitionResponse)
async def get_context_definition(
    request: ContextDefinitionRequest, token: dict = Depends(verify_firebase_token)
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

    pages_ref = book_ref.collection("pages").limit(5).stream()
    book_sample = ""
    for page in pages_ref:
        book_sample += page.to_dict().get("text_content", "") + "\n\n"

    from agents.base import Agent, AgentConfig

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
        context_text = response.strip()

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
