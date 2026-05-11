"""
Base Agent Class for Vertex AI SDK Integration
Provides a reusable foundation for building specialized agents.
"""

import os
from typing import Optional, AsyncGenerator
from dataclasses import dataclass, field

from services.vertex_runtime import ensure_vertex_initialized

# Initialize Vertex AI with project and location from environment
# This MUST be called before any GenerativeModel is created
LOCATION = os.getenv("GCP_LOCATION", "global")
ensure_vertex_initialized(LOCATION)

from vertexai.generative_models import (
    GenerativeModel,
    GenerationConfig,
    Content,
    Part,
)


@dataclass
class AgentConfig:
    """Configuration for an Agent."""

    name: str
    system_instruction: str
    model_name: str = "gemini-3-flash-preview"  # Supports up to 65k output tokens
    temperature: float = 0.7
    max_output_tokens: int = 65536  # Gemini 2.5 Flash supports 65k output
    response_mime_type: Optional[str] = None  # e.g. "application/json"


class Agent:
    """
    Base Agent class for Gemini-powered agents.

    Usage:
        agent = Agent(config=AgentConfig(
            name="narrator",
            system_instruction="You are a book narrator..."
        ))
        response = await agent.generate("Parse this book")
    """

    def __init__(self, config: AgentConfig):
        self.config = config
        self._model: Optional[GenerativeModel] = None
        self._cached_model: Optional[GenerativeModel] = None

    @property
    def model(self) -> GenerativeModel:
        """Lazy-load the GenerativeModel."""
        if self._model is None:
            self._model = GenerativeModel(
                self.config.model_name,
                system_instruction=self.config.system_instruction,
            )
        return self._model

    def with_cache(self, cache_resource_name: str) -> "Agent":
        """
        Return a new agent instance that uses cached content.
        Useful for Context Caching with large documents.
        """
        from vertexai.preview import caching

        cached_content = caching.CachedContent(cached_content_name=cache_resource_name)

        # Create new agent with cached model
        new_agent = Agent(self.config)
        new_agent._cached_model = GenerativeModel.from_cached_content(
            cached_content=cached_content,
            system_instruction=self.config.system_instruction,
        )
        return new_agent

    def _get_active_model(self) -> GenerativeModel:
        """Get the active model (cached or regular)."""
        return self._cached_model if self._cached_model else self.model

    def _get_generation_config(self) -> GenerationConfig:
        """Get generation configuration."""
        return GenerationConfig(
            temperature=self.config.temperature,
            max_output_tokens=self.config.max_output_tokens,
            response_mime_type=self.config.response_mime_type,
        )

    async def generate(self, prompt: str, parts: list[Part] = None) -> str:
        """
        Generate a response for the given prompt.

        Args:
            prompt: The text prompt
            parts: Optional additional parts (images, PDFs, etc.)

        Returns:
            The generated text response
        """
        content_parts = []
        if parts:
            content_parts.extend(parts)
        content_parts.append(Part.from_text(prompt))

        response = await self._get_active_model().generate_content_async(
            content_parts,
            generation_config=self._get_generation_config(),
        )

        return response.text

    async def stream(
        self, prompt: str, parts: list[Part] = None
    ) -> AsyncGenerator[str, None]:
        """
        Stream a response for the given prompt.

        Args:
            prompt: The text prompt
            parts: Optional additional parts (images, PDFs, etc.)

        Yields:
            Text chunks as they are generated
        """
        content_parts = []
        if parts:
            content_parts.extend(parts)
        content_parts.append(Part.from_text(prompt))

        response = await self._get_active_model().generate_content_async(
            content_parts,
            generation_config=self._get_generation_config(),
            stream=True,
        )

        chunk_count = 0
        try:
            async for chunk in response:
                chunk_count += 1
                try:
                    if chunk.text:
                        yield chunk.text

                    # Log finish reason for debugging
                    if hasattr(chunk, "candidates") and chunk.candidates:
                        candidate = chunk.candidates[0]
                        if (
                            hasattr(candidate, "finish_reason")
                            and candidate.finish_reason
                        ):
                            finish_reason = str(candidate.finish_reason)
                            if finish_reason not in ["FinishReason.STOP", "1", "STOP"]:
                                print(
                                    f"[Agent] ⚠️ Unexpected finish reason at chunk {chunk_count}: {finish_reason}"
                                )
                except ValueError as ve:
                    # Often happens if content was blocked by safety filters
                    finish_reason = "Unknown"
                    if hasattr(chunk, "candidates") and chunk.candidates:
                        finish_reason = (
                            str(chunk.candidates[0].finish_reason)
                            if hasattr(chunk.candidates[0], "finish_reason")
                            else "Unknown"
                        )
                    print(
                        f"[Agent] Warning: Chunk {chunk_count} was blocked or empty. Finish reason: {finish_reason}"
                    )
        except Exception as e:
            print(f"[Agent] Stream error at chunk {chunk_count}: {e}")
            raise e

        print(f"[Agent] Stream completed. Total chunks: {chunk_count}")

    async def chat(self, messages: list[dict], new_message: str) -> str:
        """
        Continue a conversation with message history.

        Args:
            messages: List of previous messages [{"role": "user"|"model", "content": "..."}]
            new_message: The new user message

        Returns:
            The model's response
        """
        contents = []
        for msg in messages:
            role = msg.get("role", "user")
            contents.append(Content(role=role, parts=[Part.from_text(msg["content"])]))

        contents.append(Content(role="user", parts=[Part.from_text(new_message)]))

        response = await self._get_active_model().generate_content_async(
            contents,
            generation_config=self._get_generation_config(),
        )

        return response.text
