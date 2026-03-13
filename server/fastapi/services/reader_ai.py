"""
Reader-facing AI services for explanation and smart chat.
"""

from __future__ import annotations

import asyncio
import re
from typing import Any, Optional

from agents.base import Agent, AgentConfig


def clamp_reader_page(reader_position: Optional[dict[str, Any]], fallback: int) -> int:
    if not reader_position:
        return fallback
    page = reader_position.get("page") or reader_position.get("pageNumber") or fallback
    try:
        return max(1, int(page))
    except Exception:
        return fallback


class ReaderAIService:
    def __init__(self, db):
        self.db = db

    def _page_docs_until(self, book_id: str, page_limit: int) -> list[dict[str, Any]]:
        book_ref = self.db.collection("books").document(book_id)
        docs = []
        for page_doc in book_ref.collection("pages").order_by("page_number").stream():
            data = page_doc.to_dict()
            if data.get("page_number", 0) <= page_limit:
                docs.append(data)
        return docs

    def _chapter_for_page(self, book_id: str, page_number: int) -> Optional[dict[str, Any]]:
        book_ref = self.db.collection("books").document(book_id)
        for chapter_doc in book_ref.collection("chapters").order_by("chapter_number").stream():
            chapter = chapter_doc.to_dict()
            if chapter.get("page_start", 0) <= page_number <= chapter.get("page_end", 0):
                return chapter
        return None

    def _scene_for_page(self, book_id: str, page_number: int) -> Optional[dict[str, Any]]:
        book_ref = self.db.collection("books").document(book_id)
        for scene_doc in book_ref.collection("scenes").stream():
            scene = scene_doc.to_dict()
            if scene.get("page_start", 0) <= page_number <= scene.get("page_end", 0):
                return scene
        return None

    def _characters_for_page(self, book_id: str, page_number: int) -> list[dict[str, Any]]:
        scene = self._scene_for_page(book_id, page_number)
        if not scene:
            return []
        book_ref = self.db.collection("books").document(book_id)
        characters = []
        for character_doc in book_ref.collection("characters").stream():
            data = character_doc.to_dict()
            if data.get("character_id") in scene.get("participants", []):
                characters.append(data)
        return characters

    def _visible_context(self, book_id: str, reader_position: Optional[dict[str, Any]]) -> dict[str, Any]:
        page_number = clamp_reader_page(reader_position, 99999)
        pages = self._page_docs_until(book_id, page_number)
        chapter = self._chapter_for_page(book_id, page_number)
        scene = self._scene_for_page(book_id, page_number)
        characters = self._characters_for_page(book_id, page_number)
        return {
            "page_number": page_number,
            "pages": pages,
            "chapter": chapter,
            "scene": scene,
            "characters": characters,
        }

    async def explain_selection(
        self,
        book_id: str,
        selection_text: str,
        nearby_text: str,
        reader_position: Optional[dict[str, Any]] = None,
    ) -> dict[str, str]:
        context = self._visible_context(book_id, reader_position)
        chapter = context["chapter"]
        scene = context["scene"]
        visible_text = "\n\n".join(page.get("text_content", "") for page in context["pages"][-6:])

        definition_agent = Agent(
            AgentConfig(
                name="selection_definition",
                system_instruction="You are a precise literary dictionary. Give a concise definition in 1-2 sentences.",
                temperature=0.2,
                max_output_tokens=180,
            )
        )
        context_agent = Agent(
            AgentConfig(
                name="selection_context",
                system_instruction="You explain how a selected word or phrase functions in a story without spoilers beyond the visible reading position.",
                temperature=0.3,
                max_output_tokens=350,
            )
        )

        async def get_definition() -> str:
            return await definition_agent.generate(f'Define this selection: "{selection_text}"')

        async def get_story_context() -> str:
            prompt = f"""
Selection: "{selection_text}"
Nearby passage:
{nearby_text}

Visible story context through page {context["page_number"]}:
{visible_text[:5000]}

Current chapter summary:
{chapter.get("summary", "") if chapter else ""}

Current scene:
{scene.get("description", "") if scene else ""}

Explain the meaning of the selection in this story context. Stay spoiler-safe.
"""
            return await context_agent.generate(prompt)

        definition, story_context = await asyncio.gather(get_definition(), get_story_context())
        return {"definition": definition.strip(), "story_context": story_context.strip()}

    async def _classify_mode(
        self,
        message: str,
        characters: list[dict[str, Any]],
        target_character: Optional[str],
    ) -> tuple[str, str]:
        if target_character:
            return "character", "Character"

        lowered = message.lower()
        character_names = [character.get("primary_name", "").lower() for character in characters]
        if any(phrase in lowered for phrase in ["what does", "explain", "meaning of", "why does", "summarize", "simpler"]):
            return "explain", "Explain"
        if any(name and name in lowered for name in character_names) and any(
            phrase in lowered for phrase in ["talk to", "as ", "pretend", "roleplay", "speak like", "say to"]
        ):
            return "character", "Character"
        return "story", "Story"

    async def chat(
        self,
        book_id: str,
        message: str,
        reader_position: Optional[dict[str, Any]] = None,
        target_character: Optional[str] = None,
    ) -> dict[str, str]:
        context = self._visible_context(book_id, reader_position)
        pages = context["pages"]
        visible_text = "\n\n".join(page.get("text_content", "") for page in pages[-8:])
        chapter = context["chapter"]
        scene = context["scene"]
        characters = context["characters"]
        mode, badge = await self._classify_mode(message, characters, target_character)

        if mode == "character":
            character = next(
                (item for item in characters if item.get("character_id") == target_character)
                if target_character
                else (characters[0] if characters else None),
                None,
            )
            system = (
                "You answer in-character using only the visible story context. "
                "Do not reveal future plot points. Keep the voice grounded in the story."
            )
            prompt = f"""
Message: {message}

Character profile:
{character if character else "No specific character. Reply like the most relevant visible character."}

Current scene:
{scene if scene else "Unknown scene"}

Visible context:
{visible_text[:6000]}
"""
        elif mode == "explain":
            system = (
                "You are a reading companion. Explain clearly and helpfully using only the visible story context. "
                "Do not spoil future events."
            )
            prompt = f"""
Reader question: {message}

Current chapter:
{chapter if chapter else "Unknown chapter"}

Current scene:
{scene if scene else "Unknown scene"}

Visible context:
{visible_text[:6000]}
"""
        else:
            system = (
                "You are a grounded literary assistant. Discuss the story using only the visible context and avoid spoilers."
            )
            prompt = f"""
Reader question: {message}

Current chapter:
{chapter if chapter else "Unknown chapter"}

Current scene:
{scene if scene else "Unknown scene"}

Visible context:
{visible_text[:6000]}
"""

        agent = Agent(
            AgentConfig(
                name=f"smart_chat_{mode}",
                system_instruction=system,
                temperature=0.5,
                max_output_tokens=500,
            )
        )
        answer = await agent.generate(prompt)
        return {"mode": mode, "badge": badge, "answer": answer.strip()}


__all__ = ["ReaderAIService"]
