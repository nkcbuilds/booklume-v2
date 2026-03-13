"""
Vertex AI Service - Gemini 3 and Imagen 3 Integration
"""

import os
import json
import asyncio
from typing import Optional, AsyncGenerator
from datetime import datetime, timedelta

import vertexai
from vertexai.generative_models import (
    GenerativeModel,
    Part,
    Content,
    GenerationConfig,
    SafetySetting,
    HarmCategory,
    HarmBlockThreshold,
)
from vertexai.preview import caching
from vertexai.preview.vision_models import ImageGenerationModel

# Initialize Vertex AI
PROJECT_ID = os.getenv("GCP_PROJECT_ID", "your-project-id")
LOCATION = os.getenv("GCP_LOCATION", "global")

vertexai.init(project=PROJECT_ID, location=LOCATION)

# Safety settings - relaxed for fiction content
SAFETY_SETTINGS = [
    SafetySetting(
        category=HarmCategory.HARM_CATEGORY_HARASSMENT,
        threshold=HarmBlockThreshold.BLOCK_ONLY_HIGH,
    ),
    SafetySetting(
        category=HarmCategory.HARM_CATEGORY_HATE_SPEECH,
        threshold=HarmBlockThreshold.BLOCK_ONLY_HIGH,
    ),
    SafetySetting(
        category=HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
        threshold=HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
    ),
    SafetySetting(
        category=HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
        threshold=HarmBlockThreshold.BLOCK_ONLY_HIGH,
    ),
]


class VertexAIService:
    """Service for interacting with Vertex AI Gemini and Imagen."""
    
    def __init__(self):
        self.model_name = "gemini-3-flash-preview"  # Supports high output tokens
        self.imagen_model = None
        
    def get_model(self, system_instruction: Optional[str] = None) -> GenerativeModel:
        """Get a GenerativeModel instance with optional system instruction."""
        return GenerativeModel(
            self.model_name,
            system_instruction=system_instruction,
            safety_settings=SAFETY_SETTINGS,
        )
    
    async def create_context_cache(
        self,
        pdf_content: bytes,
        display_name: str,
        ttl_hours: int = 24
    ) -> dict:
        """
        Create a context cache for a PDF file.
        Returns cache info including resource name.
        """
        # Upload PDF as a Part
        pdf_part = Part.from_data(pdf_content, mime_type="application/pdf")
        
        # Create cached content
        cached_content = caching.CachedContent.create(
            model_name=self.model_name,
            contents=[Content(role="user", parts=[pdf_part])],
            display_name=display_name,
            ttl=timedelta(hours=ttl_hours),
        )
        
        return {
            "cache_resource_name": cached_content.name,
            "expires_at": datetime.utcnow() + timedelta(hours=ttl_hours),
            "display_name": display_name,
        }
    
    def get_cached_model(self, cache_resource_name: str, system_instruction: Optional[str] = None) -> GenerativeModel:
        """Get a model that uses a cached context."""
        cached_content = caching.CachedContent(cached_content_name=cache_resource_name)
        return GenerativeModel.from_cached_content(
            cached_content=cached_content,
            system_instruction=system_instruction,
        )
    
    async def stream_book_content(
        self,
        pdf_content: bytes,
        system_instruction: str
    ) -> AsyncGenerator[dict, None]:
        """
        Stream book content from a PDF using Gemini's multimodal capabilities.
        Yields JSON chunks with text or image triggers.
        """
        model = self.get_model(system_instruction)
        pdf_part = Part.from_data(pdf_content, mime_type="application/pdf")
        
        prompt = """
Parse this book and stream the content. For each section of content, output a JSON object on its own line.

OUTPUT FORMAT (one JSON per line):
- For text content: {"type": "text", "page": 1, "content": "The story begins..."}
- For image triggers: {"type": "image_trigger", "page": 1, "scene": "A vivid description for image generation"}

Remember:
- Only trigger images for HIGHLY visual, dramatic scenes (max 1 per 3-4 pages)
- Stream the full narrative content
- Maintain the story flow and pacing
"""
        
        response = await model.generate_content_async(
            [pdf_part, prompt],
            generation_config=GenerationConfig(
                temperature=0.7,
                max_output_tokens=8192,
            ),
            stream=True,
        )
        
        buffer = ""
        async for chunk in response:
            if chunk.text:
                buffer += chunk.text
                # Try to parse complete JSON objects from buffer
                lines = buffer.split("\n")
                buffer = lines[-1]  # Keep incomplete line in buffer
                
                for line in lines[:-1]:
                    line = line.strip()
                    if line:
                        try:
                            data = json.loads(line)
                            yield data
                        except json.JSONDecodeError:
                            # Not valid JSON, treat as text
                            yield {"type": "text", "page": 0, "content": line}
        
        # Process remaining buffer
        if buffer.strip():
            try:
                data = json.loads(buffer.strip())
                yield data
            except json.JSONDecodeError:
                yield {"type": "text", "page": 0, "content": buffer.strip()}
    
    async def generate_image(self, prompt: str) -> Optional[bytes]:
        """
        Generate an image using Imagen 3.
        Returns image bytes or None if generation fails.
        """
        try:
            if self.imagen_model is None:
                self.imagen_model = ImageGenerationModel.from_pretrained("imagen-3.0-generate-002")
            
            # Add style modifiers for book illustration look
            styled_prompt = f"""Book illustration style, atmospheric and evocative:
{prompt}

Style: Warm, painterly, reminiscent of classic book illustrations. 
Mood: Cinematic lighting, rich colors, slightly dreamy atmosphere."""
            
            images = self.imagen_model.generate_images(
                prompt=styled_prompt,
                number_of_images=1,
                aspect_ratio="4:5",  # Portrait for book page
                safety_filter_level="block_few",
            )
            
            if images and len(images) > 0:
                return images[0]._image_bytes
            return None
            
        except Exception as e:
            print(f"Image generation error: {e}")
            return None
    
    async def debate_query(
        self,
        cache_resource_name: str,
        question: str,
        chat_history: list[dict] = None
    ) -> str:
        """
        Query the cached book content with a question.
        Uses Context Caching for efficient, full-context responses.
        """
        system_instruction = """You are a focused literary analyst. Your knowledge is strictly limited to the book content provided in the cache.

STRICT RULES:
1. Answer ONLY questions related to the book's plot, characters, themes, or writing style.
2. If the user asks about unrelated topics (e.g., coding, general knowledge, cooking), you MUST refuse politely.
   - Example: "I can only answer questions about the story and characters in this book."
3. Do not engage in general assistance or unrelated tasks.
4. Use markdown for your answers."""
        
        model = self.get_cached_model(cache_resource_name, system_instruction)
        
        # Build conversation history
        contents = []
        if chat_history:
            for msg in chat_history:
                role = "user" if msg["type"] == "user" else "model"
                contents.append(Content(role=role, parts=[Part.from_text(msg["text"])]))
        
        contents.append(Content(role="user", parts=[Part.from_text(question)]))
        
        response = await model.generate_content_async(
            contents,
            generation_config=GenerationConfig(
                temperature=0.7,
                max_output_tokens=1024,
            ),
        )
        
        return response.text


# Singleton instance
vertex_ai_service = VertexAIService()
