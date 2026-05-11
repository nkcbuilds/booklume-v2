"""
Book Processing Service - Handles PDF parsing with inline image generation
Uses Imagen 4.0 Fast for image generation and Gemini for content processing
"""

import os
import json
import base64
import io
import asyncio
from typing import Optional, AsyncGenerator, List
from dataclasses import dataclass, field

from vertexai.preview.vision_models import ImageGenerationModel

from google import genai
from google.genai import types
from .vertex_runtime import ensure_vertex_initialized


def _safe_log(message: str) -> None:
    try:
        print(message)
    except UnicodeEncodeError:
        print(message.encode("ascii", "replace").decode("ascii"))


# Initialize Vertex AI
PROJECT_ID = os.getenv("GCP_PROJECT_ID")

# Region configuration:
# - Imagen 4.0 Fast requires 'us-central1'
# - Gemini 3 Flash Preview requires 'global'
IMAGEN_LOCATION = "us-central1"
GEMINI_LOCATION = "global"

if not PROJECT_ID:
    print("Warning: GCP_PROJECT_ID not set. Vertex AI calls may fail.")
else:
    # Initialize Vertex AI with us-central1 for Imagen
    ensure_vertex_initialized(IMAGEN_LOCATION)

# Initialize the Gen AI client for Gemini with 'global' region
try:
    gemini_client = genai.Client(
        vertexai=True, project=PROJECT_ID, location=GEMINI_LOCATION
    )
except Exception as e:
    print(f"Failed to initialize Gemini client: {e}")
    gemini_client = None


@dataclass
class BookChunk:
    """A chunk of book content that can contain text and optionally an image."""

    type: str  # "text", "image_placeholder", "image_ready"
    content: str = ""  # Text content
    image_base64: Optional[str] = None  # Base64 encoded image
    image_prompt: Optional[str] = None  # Prompt used to generate image
    chunk_index: int = 0  # Position in the book


@dataclass
class ProcessedBook:
    """Complete processed book with content chunks."""

    title: str
    total_chunks: int
    chunks: List[BookChunk] = field(default_factory=list)
    image_count: int = 0


class BookService:
    """
    Service for processing books with intelligent image placement.
    Uses Imagen 4.0 Fast for image generation.
    """

    def __init__(self):
        self.gemini_model = "gemini-3-flash-preview"
        self.imagen_model_name = "imagen-3.0-fast-generate-001"
        self._imagen_model = None

    def _get_imagen_model(self):
        """Lazy load Imagen model."""
        if self._imagen_model is None:
            self._imagen_model = ImageGenerationModel.from_pretrained(
                self.imagen_model_name
            )
        return self._imagen_model

    def _generate_image(self, prompt: str, aspect_ratio: str = "16:9") -> Optional[str]:
        """
        Generate an image using Imagen 4.0 Fast.

        Args:
            prompt: Text prompt for image generation
            aspect_ratio: Aspect ratio string (default "16:9")

        Returns:
            Base64-encoded image or None if generation fails
        """
        try:
            _safe_log(f"[BOOK_SERVICE] Generating image with prompt: {prompt[:50]}...")

            model = self._get_imagen_model()

            # Enhanced prompt for book illustrations
            styled_prompt = f"""Book illustration style, atmospheric and evocative:
{prompt}

Style: Warm, painterly, reminiscent of classic book illustrations. 
Mood: Cinematic lighting, rich colors, slightly dreamy atmosphere.
No text or words in the image."""

            response = model.generate_images(
                prompt=styled_prompt,
                number_of_images=1,
                aspect_ratio=aspect_ratio,
                negative_prompt="text, words, letters, watermark, signature, low quality",
                person_generation="allow_all",
                safety_filter_level="block_some",
                add_watermark=False,
            )

            if response and hasattr(response, "images") and len(response.images) > 0:
                pil_image = response.images[0]._pil_image

                if pil_image:
                    if pil_image.mode != "RGB":
                        pil_image = pil_image.convert("RGB")

                    buffered = io.BytesIO()
                    pil_image.save(buffered, format="PNG")
                    img_str = base64.b64encode(buffered.getvalue()).decode("utf-8")

                    _safe_log("[BOOK_SERVICE] Image generated successfully")
                    return img_str

            _safe_log("[BOOK_SERVICE] No image generated")
            return None

        except Exception as e:
            _safe_log(f"[BOOK_SERVICE] Image generation failed: {e}")
            return None

    async def _generate_image_async(
        self, prompt: str, aspect_ratio: str = "16:9"
    ) -> Optional[str]:
        """Async wrapper for image generation."""
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(
            None, self._generate_image, prompt, aspect_ratio
        )

    def _calculate_image_positions(
        self, total_pages: int, max_images: int = 6
    ) -> List[int]:
        """
        Calculate optimal positions for images based on total pages.
        Uses a ratio approach: roughly 1 image per 3-4 pages.

        Args:
            total_pages: Total number of PDF pages
            max_images: Maximum number of images to generate

        Returns:
            List of page numbers where images should be placed
        """
        if total_pages <= 0:
            return []

        # Calculate how many images based on page count
        # Target ratio: 1 image per 3.5 pages on average
        ideal_image_count = max(1, min(max_images, total_pages // 3))

        # Distribute images evenly
        if ideal_image_count >= total_pages:
            return list(range(1, total_pages + 1))

        # Space them out evenly, avoiding first and last pages
        positions = []
        if ideal_image_count == 1:
            positions = [total_pages // 2]
        else:
            step = (total_pages - 1) / (ideal_image_count)
            for i in range(ideal_image_count):
                pos = int(1 + step * i + step / 2)
                positions.append(min(pos, total_pages))

        print(
            f"[BOOK_SERVICE] Calculated {len(positions)} image positions for {total_pages} pages: {positions}"
        )
        return positions

    async def process_book_stream(
        self, pdf_content: bytes, book_title: str
    ) -> AsyncGenerator[dict, None]:
        """
        Process a PDF book and stream content with inline image placeholders.

        This method:
        1. Uses Gemini to analyze the PDF and extract text content
        2. AI decides where to place images based on visual scenes
        3. Streams content chunks with image placeholders
        4. Generates images asynchronously

        Args:
            pdf_content: Raw PDF bytes
            book_title: Title of the book

        Yields:
            Dict chunks with content or image status
        """
        _safe_log(f"[BOOK_SERVICE] Starting to process book: {book_title}")
        _safe_log(f"[BOOK_SERVICE] PDF size: {len(pdf_content)} bytes")

        # Phase 1: Analyze book and extract content with image scene markers
        analysis_prompt = """You are a book content processor. Analyze this PDF and extract the content in a structured format.

OUTPUT FORMAT:
Output a JSON object with this structure:
{
    "total_pages": <number>,
    "pages": [
        {
            "page_number": 1,
            "content": "The actual text content from this page...",
            "has_visual_scene": true/false,
            "scene_description": "If has_visual_scene is true, describe the most visual/dramatic scene on this page in detail for image generation. Include mood, setting, characters, and visual elements."
        }
    ]
}

RULES FOR VISUAL SCENES:
1. Mark has_visual_scene as TRUE only for highly visual, dramatic, or emotionally significant moments
2. Aim for roughly 1 visual scene per 3-4 pages (sparse but impactful)
3. Good candidates: character introductions, setting changes, climactic moments, emotional peaks
4. Scene descriptions should be vivid and specific, suitable for image generation

Extract ALL text content from every page, maintaining readability.
Do NOT truncate content. Process the ENTIRE document."""

        try:
            response = gemini_client.models.generate_content(
                model=self.gemini_model,
                contents=[
                    types.Content(
                        role="user",
                        parts=[
                            types.Part.from_bytes(
                                data=pdf_content, mime_type="application/pdf"
                            ),
                            types.Part.from_text(text=analysis_prompt),
                        ],
                    )
                ],
                config=types.GenerateContentConfig(
                    temperature=0.3,
                    max_output_tokens=65536,
                    response_mime_type="application/json",
                ),
            )

            book_data = json.loads(response.text)
            pages = book_data.get("pages", [])
            total_pages = book_data.get("total_pages", len(pages))

            _safe_log(f"[BOOK_SERVICE] Extracted {len(pages)} pages from PDF")

            # Collect pages with visual scenes
            visual_pages = [p for p in pages if p.get("has_visual_scene", False)]
            _safe_log(f"[BOOK_SERVICE] Found {len(visual_pages)} visual scenes")

            # Limit to max 6 images for 20 pages ratio
            max_images = max(1, min(6, total_pages // 3))
            if len(visual_pages) > max_images:
                # Evenly sample from visual pages
                step = len(visual_pages) / max_images
                visual_pages = [visual_pages[int(i * step)] for i in range(max_images)]

            visual_page_numbers = {p.get("page_number") for p in visual_pages}
            _safe_log(
                f"[BOOK_SERVICE] Selected {len(visual_page_numbers)} pages for images: {visual_page_numbers}"
            )

            # Phase 2: Stream content with image placeholders
            chunk_index = 0
            image_tasks = []  # Track background image generation tasks

            for page in pages:
                page_num = page.get("page_number", chunk_index + 1)
                content = page.get("content", "")

                # Yield text content
                yield {
                    "type": "text",
                    "page": page_num,
                    "content": content,
                    "chunk_index": chunk_index,
                }
                chunk_index += 1

                # If this page has a visual scene, add image placeholder
                if page_num in visual_page_numbers:
                    scene_desc = page.get("scene_description", "")
                    if scene_desc:
                        # Signal that we're generating an image
                        yield {
                            "type": "image_placeholder",
                            "page": page_num,
                            "scene": scene_desc,
                            "chunk_index": chunk_index,
                        }

                        # Start image generation
                        _safe_log(
                            f"[BOOK_SERVICE] Starting image generation for page {page_num}"
                        )
                        image_b64 = await self._generate_image_async(scene_desc)

                        if image_b64:
                            yield {
                                "type": "image_ready",
                                "page": page_num,
                                "image_base64": image_b64,
                                "image_prompt": scene_desc,
                                "chunk_index": chunk_index,
                            }

                        chunk_index += 1

            yield {
                "type": "done",
                "total_pages": total_pages,
                "total_chunks": chunk_index,
            }
            _safe_log("[BOOK_SERVICE] Book processing complete")

        except Exception as e:
            _safe_log(f"[BOOK_SERVICE] Error processing book: {e}")
            import traceback

            traceback.print_exc()
            yield {"type": "error", "error": str(e)}


# Singleton instance
book_service = BookService()
