from typing import Optional
from pydantic import BaseModel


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
    language: str = "en"


class BasicDefinitionResponse(BaseModel):
    word: str
    definition: str


class ContextDefinitionRequest(BaseModel):
    book_id: str
    word: str
    sentence: str
    language: str = "en"


class ContextDefinitionResponse(BaseModel):
    word: str
    context_usage: str


class DefinitionRequest(BaseModel):
    book_id: str
    word: str
    sentence: str


class DefinitionResponse(BaseModel):
    word: str
    definition: str
    context_usage: str


class TranslationRequest(BaseModel):
    target_language: str


class TranslationStatusResponse(BaseModel):
    book_id: str
    target_language: str
    status: str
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
