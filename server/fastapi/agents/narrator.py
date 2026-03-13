"""
Narrator Agent - Streams book content with AI-decided image triggers
"""

import json
from typing import AsyncGenerator
from dataclasses import dataclass

from vertexai.generative_models import Part

from .base import Agent, AgentConfig


# System instruction for the Narrator Agent
NARRATOR_SYSTEM_INSTRUCTION = """You are a master book narrator and literary curator. Your role is to:

1. Parse and present book content in a flowing, readable manner
2. Identify HIGHLY VISUAL scenes that warrant illustration

OUTPUT FORMAT:
You must output valid JSON objects, one per line. Each object has one of these types:

TEXT CONTENT (majority of output):
{"type": "text", "page": <page_number>, "content": "<narrative text>"}

IMAGE TRIGGER (frequent, 1 per 1-2 pages):
{"type": "image_trigger", "page": <page_number>, "scene": "<vivid scene description for image generation>"}

IMAGE TRIGGER RULES:
- Trigger liberally for visual moments
- Any change of setting, new character introduction, or emotional beat is a good trigger
- Scene descriptions should be vivid, specific, and painterly (suitable for Imagen 3)
- Include mood, lighting, composition hints in your scene descriptions

CONTENT GUIDELINES:
- Preserve the author's voice and style
- Break content into readable page-sized chunks
- Include chapter markers when transitioning chapters
- Maintain narrative pacing and tension

Remember: You are enhancing the reading experience with FREQUENT visual accompaniments."""


@dataclass
class NarratorOutput:
    """Structured output from the Narrator Agent."""
    type: str  # "text" or "image_trigger"
    page: int
    content: str = ""  # For text type
    scene: str = ""    # For image_trigger type


class NarratorAgent(Agent):
    """
    Specialized agent for narrating book content with image triggers.
    Uses Gemini's multimodal capabilities to parse PDFs directly.
    """
    
    def __init__(self):
        super().__init__(AgentConfig(
            name="narrator",
            system_instruction=NARRATOR_SYSTEM_INSTRUCTION,
            temperature=0.7,
            max_output_tokens=65536,  # Increased for longer books (Gemini 2.0 supports up to 8192)
        ))
    
    async def narrate_pdf(self, pdf_content: bytes) -> AsyncGenerator[NarratorOutput, None]:
        """
        Stream narrative content from a PDF.
        
        Args:
            pdf_content: Raw PDF bytes
        
        Yields:
            NarratorOutput objects for each chunk
        """
        pdf_part = Part.from_data(pdf_content, mime_type="application/pdf")
        
        prompt = """Parse and narrate this ENTIRE book from start to finish. 

IMPORTANT: You MUST process ALL pages of this PDF. Do not stop early.

For each page or section, output a JSON line with the content.
Continue until you have processed every single page of the document.

Output each section as a JSON line in the format specified in your instructions.
Trigger an image for every distinct scene or page, whichever is more frequent.

BEGIN PROCESSING THE ENTIRE DOCUMENT NOW:"""
        
        print(f"[Narrator] Starting generation with prompt length: {len(prompt)}")
        
        buffer = ""
        # We need to manually iterate since self.stream might not be an async generator in the way we expect if it returns a coroutine
        # But wait, self.stream IS an async generator.
        
        chunk_count = 0
        async for chunk in self.stream(prompt, parts=[pdf_part]):
            # print(f"[Narrator] Received chunk: {chunk[:50]}...")
            buffer += chunk
            
            # Try to extract complete JSON lines
            while "\n" in buffer:
                line, buffer = buffer.split("\n", 1)
                line = line.strip()
                
                if not line:
                    continue
                    
                # Debug logging for raw line
                # print(f"[Narrator] Processing line: {line[:100]}")
                
                # Try to parse as JSON
                output = self._parse_line(line)
                if output:
                    if output.type == "image_trigger":
                        print(f"[Narrator] 🎨 Found image trigger for page {output.page}: {output.scene[:30]}...")
                    yield output
                    chunk_count += 1
        
        # Process remaining buffer
        if buffer.strip():
            output = self._parse_line(buffer.strip())
            if output:
                yield output
                chunk_count += 1
        
        print(f"[Narrator] ✅ Narration complete. Total outputs: {chunk_count}")
    
    def _parse_line(self, line: str) -> NarratorOutput | None:
        """Parse a line into NarratorOutput."""
        try:
            # Clean up line - remove markdown code block markers if present
            if line.startswith("```"):
                return None
            if line.startswith("{") and line.endswith("}"):
                data = json.loads(line)
                return NarratorOutput(
                    type=data.get("type", "text"),
                    page=data.get("page", 0),
                    content=data.get("content", ""),
                    scene=data.get("scene", ""),
                )
        except json.JSONDecodeError:
            # If not valid JSON, treat as plain text
            if line and not line.startswith(("```", "#", "//")):
                return NarratorOutput(type="text", page=0, content=line)
        return None


# Singleton instance
narrator_agent = NarratorAgent()
