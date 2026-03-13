"""
Pydantic Models for Book-related data
"""

from typing import Optional, List
from datetime import datetime
from pydantic import BaseModel, Field


class BookCreate(BaseModel):
    """Request model for creating a new book."""
    title: Optional[str] = None  # Will be extracted from PDF if not provided


class BookMetadata(BaseModel):
    """Book metadata stored in Firestore."""
    id: str
    user_id: str
    title: str
    author: str = "Unknown"
    page_count: int = 0
    cache_resource_name: Optional[str] = None
    cache_expires_at: Optional[datetime] = None
    pdf_gcs_uri: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    

class BookPage(BaseModel):
    """A single page of a book."""
    page_number: int
    text_content: str
    image_url: Optional[str] = None
    image_prompt: Optional[str] = None


class StreamChunk(BaseModel):
    """A chunk of streamed content."""
    type: str  # "text" | "image_trigger" | "image_ready" | "error" | "done"
    page: int = 0
    content: Optional[str] = None
    image_url: Optional[str] = None
    scene: Optional[str] = None
    error: Optional[str] = None


class DebateRequest(BaseModel):
    """Request for debate mode Q&A."""
    book_id: str
    question: str
    chat_history: Optional[List[dict]] = None


class DebateResponse(BaseModel):
    """Response from debate mode."""
    answer: str
    book_id: str


class BookListItem(BaseModel):
    """Book item for list view."""
    id: str
    title: str
    author: str
    page_count: int
    created_at: datetime
    has_cache: bool = False
