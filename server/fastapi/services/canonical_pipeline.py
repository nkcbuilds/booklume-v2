"""
Canonical book ingestion pipeline.
"""

from __future__ import annotations

import asyncio
import base64
import os
import re
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import fitz
import requests
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

from .book_service import book_service


PIPELINE_STAGE_ORDER = [
    "upload_store",
    "text_extract_and_paginate",
    "chapter_and_dialogue_analysis",
    "character_bible_and_scene_bible",
    "story_state_and_glossary_index",
    "key_scene_image_generation",
    "starter_audio_generation",
    "ready_for_reader",
]

BOOK_TERMINAL_STATUSES = {"fully_enriched", "failed"}
COMMON_PROPER_NOUN_STOPWORDS = {
    "The",
    "A",
    "An",
    "And",
    "But",
    "He",
    "She",
    "They",
    "His",
    "Her",
    "Their",
    "You",
    "I",
    "We",
    "It",
    "In",
    "On",
    "At",
    "For",
    "Of",
    "To",
    "From",
    "Chapter",
    "Prologue",
    "Epilogue",
    "Page",
}
VOICE_POOL = [
    "en-US-Neural2-C",
    "en-US-Neural2-D",
    "en-US-Neural2-F",
    "en-US-Neural2-G",
    "en-US-Neural2-H",
    "en-US-Neural2-I",
]


def slugify(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower())
    value = re.sub(r"-{2,}", "-", value).strip("-")
    return value or "item"


def safe_sentence_excerpt(text: str, limit: int = 260) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= limit:
        return cleaned
    excerpt = cleaned[:limit]
    last_break = max(excerpt.rfind(". "), excerpt.rfind("! "), excerpt.rfind("? "))
    if last_break > 80:
        return excerpt[: last_break + 1]
    return excerpt.rstrip() + "..."


def keyword_tone(text: str) -> str:
    lowered = text.lower()
    tone_keywords = {
        "tense": ["fear", "dark", "blood", "cold", "storm", "empty", "silence", "tremble"],
        "warm": ["smile", "sunlight", "gentle", "warm", "laugh", "tea", "home"],
        "mysterious": ["shadow", "secret", "whisper", "unknown", "hidden", "echo"],
        "urgent": ["run", "shout", "suddenly", "alarm", "hurry", "crash"],
    }
    for tone, words in tone_keywords.items():
        if any(word in lowered for word in words):
            return tone
    return "reflective"


def find_location_hint(text: str) -> str:
    patterns = [
        r"\b(?:in|inside|at|into)\s+the\s+([A-Za-z][A-Za-z\s-]{2,40})",
        r"\b(?:near|outside)\s+the\s+([A-Za-z][A-Za-z\s-]{2,40})",
    ]
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            return match.group(1).strip().rstrip(",.")
    return "Unspecified setting"


def split_paragraphs(text: str) -> list[str]:
    paragraphs = [part.strip() for part in re.split(r"\n{2,}", text) if part.strip()]
    return paragraphs or ([text.strip()] if text.strip() else [])


def split_audio_blocks(text: str) -> list[dict[str, Any]]:
    if not text.strip():
        return []

    blocks: list[dict[str, Any]] = []
    cursor = 0
    for match in re.finditer(r'"([^"]+)"', text):
        start, end = match.span()
        narration = text[cursor:start].strip()
        if narration:
            blocks.append({"kind": "narration", "text": narration})
        dialogue = match.group(1).strip()
        if dialogue:
            blocks.append({"kind": "dialogue", "text": dialogue})
        cursor = end

    trailing = text[cursor:].strip()
    if trailing:
        blocks.append({"kind": "narration", "text": trailing})

    return blocks or [{"kind": "narration", "text": text.strip()}]


class CanonicalBookPipeline:
    def __init__(self, db):
        self.db = db
        self.runtime_dir = Path(__file__).resolve().parents[1] / "runtime_data"
        self.books_dir = self.runtime_dir / "books"
        self.books_dir.mkdir(parents=True, exist_ok=True)
        self._book_jobs: dict[str, asyncio.Task] = {}
        self._audio_jobs: dict[str, asyncio.Task] = {}
        self._tts_token: Optional[str] = None
        self._tts_token_expiry: Optional[datetime] = None

    def get_book_dir(self, book_id: str) -> Path:
        book_dir = self.books_dir / book_id
        (book_dir / "images").mkdir(parents=True, exist_ok=True)
        (book_dir / "audio").mkdir(parents=True, exist_ok=True)
        return book_dir

    def get_runtime_url(self, book_id: str, relative_path: str) -> str:
        rel = relative_path.replace("\\", "/").lstrip("/")
        return f"/runtime/books/{book_id}/{rel}"

    def save_uploaded_pdf(self, book_id: str, filename: str, content: bytes) -> str:
        book_dir = self.get_book_dir(book_id)
        suffix = Path(filename).suffix or ".pdf"
        pdf_path = book_dir / f"source{suffix}"
        pdf_path.write_bytes(content)
        return str(pdf_path)

    def compute_feature_state(self, book_data: dict[str, Any]) -> dict[str, bool]:
        status = book_data.get("status", "uploaded")
        return {
            "reader_ready": status in {"text_ready", "analysis_ready", "images_partial", "audio_starter_ready", "fully_enriched"},
            "analysis_ready": status in {"analysis_ready", "images_partial", "audio_starter_ready", "fully_enriched"},
            "images_ready": status in {"images_partial", "audio_starter_ready", "fully_enriched"},
            "audio_starter_ready": status in {"audio_starter_ready", "fully_enriched"},
            "chat_ready": status in {"analysis_ready", "images_partial", "audio_starter_ready", "fully_enriched"},
        }

    def _update_book(self, book_id: str, payload: dict[str, Any]) -> None:
        self.db.collection("books").document(book_id).set(payload, merge=True)

    def _set_stage(self, book_id: str, stage: str, status: str) -> None:
        stage_map = {
            current: {
                "status": (
                    status
                    if current == stage
                    else "completed"
                    if PIPELINE_STAGE_ORDER.index(current) < PIPELINE_STAGE_ORDER.index(stage)
                    else "pending"
                ),
                "updated_at": datetime.utcnow(),
            }
            for current in PIPELINE_STAGE_ORDER
        }
        if status == "failed":
            stage_map[stage]["status"] = "failed"
        self._update_book(book_id, {"processing_stages": stage_map, "processing_stage": stage})

    async def ensure_book_processing(self, book_id: str) -> None:
        if not self.db or book_id in self._book_jobs:
            return

        book_doc = self.db.collection("books").document(book_id).get()
        if not book_doc.exists:
            return

        book_data = book_doc.to_dict()
        if book_data.get("status") in BOOK_TERMINAL_STATUSES:
            return

        task = asyncio.create_task(self.process_book(book_id))
        self._book_jobs[book_id] = task
        task.add_done_callback(lambda _: self._book_jobs.pop(book_id, None))

    async def ensure_remaining_audio(self, book_id: str) -> None:
        if not self.db or book_id in self._audio_jobs:
            return

        task = asyncio.create_task(self.generate_remaining_audio(book_id))
        self._audio_jobs[book_id] = task
        task.add_done_callback(lambda _: self._audio_jobs.pop(book_id, None))

    def _replace_collection(self, book_ref, collection_name: str, items: list[dict[str, Any]], id_key: str) -> None:
        collection = book_ref.collection(collection_name)
        for existing in collection.stream():
            existing.reference.delete()
        for item in items:
            collection.document(str(item[id_key])).set(item)

    def _extract_pages(self, pdf_path: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        doc = fitz.open(pdf_path)
        pages: list[dict[str, Any]] = []
        metadata = doc.metadata or {}
        for index, page in enumerate(doc, start=1):
            text = page.get_text("text").strip()
            paragraphs = split_paragraphs(text)
            render_text = "\n\n".join(paragraphs)
            pages.append(
                {
                    "page_id": f"page-{index:04d}",
                    "page_number": index,
                    "text_content": render_text,
                    "render_text": render_text,
                    "paragraphs": paragraphs,
                    "offset_start": 0,
                    "offset_end": len(render_text),
                }
            )
        page_count = len(pages)
        doc.close()
        return pages, {
            "title": metadata.get("title"),
            "author": metadata.get("author"),
            "page_count": page_count,
        }

    def _build_chapters(self, pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        chapters: list[dict[str, Any]] = []
        current_group: list[dict[str, Any]] = []
        chapter_index = 1
        heading_pattern = re.compile(r"^\s*(chapter|prologue|epilogue)\b[:\s-]*([A-Za-z0-9\s,'-]{0,80})", re.IGNORECASE)

        def flush_group(group: list[dict[str, Any]], explicit_title: Optional[str] = None) -> None:
            nonlocal chapter_index
            if not group:
                return
            start_page = group[0]["page_number"]
            end_page = group[-1]["page_number"]
            combined = "\n\n".join(page["text_content"] for page in group if page["text_content"])
            title = explicit_title or f"Chapter {chapter_index}"
            chapters.append(
                {
                    "chapter_id": f"chapter-{chapter_index:03d}",
                    "chapter_number": chapter_index,
                    "title": title.strip(),
                    "page_start": start_page,
                    "page_end": end_page,
                    "summary": safe_sentence_excerpt(combined, 360),
                    "status": "ready",
                }
            )
            chapter_index += 1

        current_title: Optional[str] = None
        for page in pages:
            text = page["text_content"]
            first_line = text.splitlines()[0] if text else ""
            heading_match = heading_pattern.search(first_line)
            if heading_match and current_group:
                flush_group(current_group, current_title)
                current_group = []
            if heading_match:
                current_title = heading_match.group(0).strip().title()
            current_group.append(page)
            if len(current_group) >= 8:
                flush_group(current_group, current_title)
                current_group = []
                current_title = None

        flush_group(current_group, current_title)
        if not chapters and pages:
            flush_group(pages[:], "Chapter 1")
        return chapters

    def _character_candidates(self, text: str) -> Counter:
        matches = re.findall(r"\b[A-Z][a-z]{2,}\b", text)
        return Counter(
            token
            for token in matches
            if token not in COMMON_PROPER_NOUN_STOPWORDS and len(token) > 2
        )

    def _build_characters(self, pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        full_text = "\n\n".join(page["text_content"] for page in pages)
        frequencies = self._character_candidates(full_text)
        characters: list[dict[str, Any]] = []
        for index, (name, count) in enumerate(frequencies.most_common(6), start=1):
            characters.append(
                {
                    "character_id": f"character-{slugify(name)}",
                    "primary_name": name,
                    "aliases": [],
                    "importance_rank": index,
                    "mention_count": count,
                    "appearance": {
                        "face_shape": "consistent from story context",
                        "age_band": "adult",
                        "build": "story-consistent",
                        "skin_tone": "story-consistent",
                        "hair": "story-consistent",
                        "distinguishing_features": [],
                    },
                    "speaking_style": "derived from dialogue and narration",
                    "personality": "inferred from current book context",
                    "relationships": [],
                    "visual_identity": {
                        "identity_seed": f"{slugify(name)}-core-identity",
                        "immutable_traits": [
                            "face structure stays consistent",
                            "body type stays consistent",
                            "distinguishing features persist across scenes",
                        ],
                        "mutable_traits": [
                            "clothing can change per scene",
                            "expression can change per scene",
                            "posture can change per scene",
                        ],
                    },
                }
            )
        return characters

    def _scene_participants(self, text: str, characters: list[dict[str, Any]]) -> list[str]:
        participants = []
        lowered = text.lower()
        for character in characters:
            if character["primary_name"].lower() in lowered:
                participants.append(character["character_id"])
        return participants

    def _build_scenes(
        self,
        chapters: list[dict[str, Any]],
        pages: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        page_map = {page["page_number"]: page for page in pages}
        scenes: list[dict[str, Any]] = []
        for chapter in chapters:
            chapter_pages = [
                page_map[number]
                for number in range(chapter["page_start"], chapter["page_end"] + 1)
                if number in page_map
            ]
            chapter_text = "\n\n".join(page["text_content"] for page in chapter_pages if page["text_content"])
            scenes.append(
                {
                    "scene_id": f"scene-{chapter['chapter_number']:03d}",
                    "chapter_id": chapter["chapter_id"],
                    "page_start": chapter["page_start"],
                    "page_end": chapter["page_end"],
                    "location": find_location_hint(chapter_text),
                    "description": safe_sentence_excerpt(chapter_text, 420),
                    "emotional_tone": keyword_tone(chapter_text),
                    "participants": self._scene_participants(chapter_text, characters),
                    "continuity_state": {
                        "time_of_day": "story-consistent",
                        "location_occupancy": "scene-specific",
                        "important_props": [],
                    },
                }
            )
        return scenes

    def _build_story_states(
        self,
        scenes: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        character_map = {character["character_id"]: character for character in characters}
        states: list[dict[str, Any]] = []
        for scene in scenes:
            states.append(
                {
                    "state_id": f"state-{scene['scene_id']}",
                    "scene_id": scene["scene_id"],
                    "mood": scene["emotional_tone"],
                    "time_of_day": scene["continuity_state"]["time_of_day"],
                    "location_occupancy": scene["continuity_state"]["location_occupancy"],
                    "important_props": scene["continuity_state"]["important_props"],
                    "character_states": [
                        {
                            "character_id": participant,
                            "name": character_map.get(participant, {}).get("primary_name", participant),
                            "clothing": "scene-appropriate attire",
                            "expression": scene["emotional_tone"],
                            "posture": "story-consistent",
                            "injuries": [],
                        }
                        for participant in scene["participants"]
                    ],
                }
            )
        return states

    def _assign_page_links(
        self,
        pages: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
    ) -> None:
        for page in pages:
            chapter = next(
                (
                    item
                    for item in chapters
                    if item["page_start"] <= page["page_number"] <= item["page_end"]
                ),
                None,
            )
            scene_ids = [
                scene["scene_id"]
                for scene in scenes
                if scene["page_start"] <= page["page_number"] <= scene["page_end"]
            ]
            page["chapter_id"] = chapter["chapter_id"] if chapter else None
            page["scene_ids"] = scene_ids

    def _speaker_for_dialogue(
        self,
        text: str,
        characters: list[dict[str, Any]],
    ) -> tuple[str, float]:
        matches = [
            character
            for character in characters
            if character["primary_name"].lower() in text.lower()
        ]
        if len(matches) == 1:
            return matches[0]["character_id"], 0.85
        return "narrator", 0.35

    def _build_dialogue_segments(
        self,
        pages: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        segments: list[dict[str, Any]] = []
        for page in pages:
            page_text = page["text_content"]
            dialogue_matches = list(re.finditer(r'"([^"]+)"', page_text))
            if not dialogue_matches:
                segments.append(
                    {
                        "segment_id": f"dialogue-{page['page_number']:04d}-narration",
                        "page_number": page["page_number"],
                        "text": safe_sentence_excerpt(page_text, 500),
                        "speaker_id": "narrator",
                        "speaker_confidence": 1.0,
                        "segment_type": "narration",
                    }
                )
                continue

            for index, match in enumerate(dialogue_matches, start=1):
                dialogue_text = match.group(1).strip()
                speaker_id, confidence = self._speaker_for_dialogue(page_text[: match.end() + 80], characters)
                segments.append(
                    {
                        "segment_id": f"dialogue-{page['page_number']:04d}-{index:02d}",
                        "page_number": page["page_number"],
                        "text": dialogue_text,
                        "speaker_id": speaker_id,
                        "speaker_confidence": confidence,
                        "segment_type": "dialogue",
                    }
                )
        return segments

    def _build_glossary_contexts(
        self,
        pages: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        chapter_map = {chapter["chapter_id"]: chapter for chapter in chapters}
        scene_map = {scene["scene_id"]: scene for scene in scenes}
        glossary: list[dict[str, Any]] = []
        for page in pages:
            first_scene_id = page.get("scene_ids", [None])[0]
            chapter = chapter_map.get(page.get("chapter_id"))
            scene = scene_map.get(first_scene_id)
            glossary.append(
                {
                    "context_id": f"context-{page['page_number']:04d}",
                    "page_number": page["page_number"],
                    "chapter_id": page.get("chapter_id"),
                    "scene_id": first_scene_id,
                    "chapter_summary": chapter["summary"] if chapter else "",
                    "local_context": safe_sentence_excerpt(page["text_content"], 320),
                    "scene_context": scene["description"] if scene else "",
                }
            )
        return glossary

    def _build_chat_index(
        self,
        chapters: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
        characters: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        entries = []
        for chapter in chapters:
            entries.append(
                {
                    "entry_id": chapter["chapter_id"],
                    "entry_type": "chapter",
                    "label": chapter["title"],
                    "summary": chapter["summary"],
                    "page_start": chapter["page_start"],
                    "page_end": chapter["page_end"],
                }
            )
        for scene in scenes:
            entries.append(
                {
                    "entry_id": scene["scene_id"],
                    "entry_type": "scene",
                    "label": scene["location"],
                    "summary": scene["description"],
                    "page_start": scene["page_start"],
                    "page_end": scene["page_end"],
                }
            )
        for character in characters:
            entries.append(
                {
                    "entry_id": character["character_id"],
                    "entry_type": "character",
                    "label": character["primary_name"],
                    "summary": character["personality"],
                }
            )
        return entries

    def _compose_image_prompt(
        self,
        scene: dict[str, Any],
        state: dict[str, Any],
        character_lookup: dict[str, dict[str, Any]],
    ) -> dict[str, Any]:
        participants = [character_lookup[item]["primary_name"] for item in scene["participants"] if item in character_lookup]
        absent = [
            character["primary_name"]
            for character in character_lookup.values()
            if character["character_id"] not in scene["participants"]
        ]
        identity_lines = []
        for participant in state.get("character_states", []):
            profile = character_lookup.get(participant["character_id"])
            if not profile:
                continue
            identity_lines.append(
                f"{profile['primary_name']}: face/body must stay consistent, clothing={participant['clothing']}, expression={participant['expression']}"
            )

        prompt = "\n".join(
            [
                "Illustrate a key scene in a novel.",
                f"Scene: {scene['description']}",
                f"Location: {scene['location']}",
                f"Tone: {scene['emotional_tone']}",
                f"Participants shown: {', '.join(participants) if participants else 'No named participants'}",
                f"Characters explicitly absent from frame: {', '.join(absent[:6]) if absent else 'None'}",
                "Character continuity rules:",
                *identity_lines,
                "Composition: cinematic, storybook illustration, grounded scene continuity, no text in image.",
            ]
        )
        return {
            "prompt_pack": prompt,
            "participants": participants,
            "excluded_characters": absent[:6],
            "tone": scene["emotional_tone"],
            "location": scene["location"],
        }

    async def _generate_image_asset(
        self,
        book_id: str,
        scene: dict[str, Any],
        prompt_pack: dict[str, Any],
    ) -> dict[str, Any]:
        asset_id = f"image-{scene['scene_id']}"
        relative_path = f"images/{asset_id}.png"
        asset = {
            "asset_id": asset_id,
            "scene_id": scene["scene_id"],
            "chapter_id": scene["chapter_id"],
            "page_anchor": scene["page_start"],
            "status": "prompt_ready",
            "prompt_pack": prompt_pack,
            "image_url": None,
            "created_at": datetime.utcnow(),
        }
        try:
            image_base64 = await book_service._generate_image_async(prompt_pack["prompt_pack"])
            if image_base64:
                file_path = self.get_book_dir(book_id) / relative_path
                file_path.write_bytes(base64.b64decode(image_base64))
                asset["status"] = "generated"
                asset["image_url"] = self.get_runtime_url(book_id, relative_path)
        except Exception as exc:
            asset["status"] = "error"
            asset["error"] = str(exc)
        return asset

    def _page_batches(self, pages: list[dict[str, Any]], size: int) -> list[list[dict[str, Any]]]:
        return [pages[index : index + size] for index in range(0, len(pages), size)]

    def _voice_name_for_character(self, character_id: str, character_map: dict[str, dict[str, Any]]) -> str:
        if character_id == "narrator":
            return VOICE_POOL[0]
        ids = sorted(character_map)
        try:
            position = ids.index(character_id) + 1
        except ValueError:
            position = 1
        return VOICE_POOL[position % len(VOICE_POOL)]

    def _get_tts_token(self) -> Optional[str]:
        cred_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        if not cred_path:
            return None
        resolved = Path(cred_path)
        if not resolved.is_absolute():
            resolved = (Path(__file__).resolve().parents[1] / resolved).resolve()
        if not resolved.exists():
            return None

        if self._tts_token and self._tts_token_expiry and self._tts_token_expiry > datetime.utcnow():
            return self._tts_token

        credentials = service_account.Credentials.from_service_account_file(
            str(resolved),
            scopes=["https://www.googleapis.com/auth/cloud-platform"],
        )
        credentials.refresh(GoogleAuthRequest())
        self._tts_token = credentials.token
        self._tts_token_expiry = datetime.utcnow()
        return self._tts_token

    def _synthesize_audio_part(
        self,
        book_id: str,
        segment_id: str,
        part_id: str,
        text: str,
        voice_name: str,
        speaking_rate: float,
        pitch: float,
    ) -> tuple[str, str]:
        token = self._get_tts_token()
        if not token:
            raise RuntimeError("Google TTS credentials are not configured")

        payload = {
            "input": {"ssml": f"<speak>{text}</speak>"},
            "voice": {"languageCode": "en-US", "name": voice_name},
            "audioConfig": {
                "audioEncoding": "MP3",
                "speakingRate": speaking_rate,
                "pitch": pitch,
            },
        }
        response = requests.post(
            "https://texttospeech.googleapis.com/v1/text:synthesize",
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=60,
        )
        response.raise_for_status()
        audio_content = response.json()["audioContent"]
        relative_path = f"audio/{segment_id}-{part_id}.mp3"
        file_path = self.get_book_dir(book_id) / relative_path
        file_path.write_bytes(base64.b64decode(audio_content))
        return relative_path, self.get_runtime_url(book_id, relative_path)

    def _audio_part_emotion(self, tone: str) -> tuple[float, float]:
        if tone == "urgent":
            return 1.08, 2.5
        if tone == "tense":
            return 0.94, -2.0
        if tone == "warm":
            return 1.0, 1.2
        if tone == "mysterious":
            return 0.92, -1.0
        return 1.0, 0.0

    async def _generate_audio_segment(
        self,
        book_id: str,
        segment_id: str,
        pages: list[dict[str, Any]],
        chapter_id: str,
        character_map: dict[str, dict[str, Any]],
        dialogue_lookup: dict[int, list[dict[str, Any]]],
        tone_lookup: dict[int, str],
        starter: bool,
    ) -> dict[str, Any]:
        parts: list[dict[str, Any]] = []
        combined_text = "\n\n".join(page["text_content"] for page in pages)
        page_numbers = [page["page_number"] for page in pages]
        for page in pages:
            page_dialogues = dialogue_lookup.get(page["page_number"], [])
            blocks = split_audio_blocks(page["text_content"])
            for block_index, block in enumerate(blocks, start=1):
                speaker_id = "narrator"
                confidence = 1.0
                if block["kind"] == "dialogue" and page_dialogues:
                    matched = next((item for item in page_dialogues if item["text"] in block["text"]), page_dialogues[0])
                    speaker_id = matched["speaker_id"]
                    confidence = matched["speaker_confidence"]
                    if confidence < 0.6:
                        speaker_id = "narrator"
                voice_name = self._voice_name_for_character(speaker_id, character_map)
                speaking_rate, pitch = self._audio_part_emotion(tone_lookup.get(page["page_number"], "reflective"))
                part_record = {
                    "part_id": f"part-{page['page_number']:04d}-{block_index:02d}",
                    "page_number": page["page_number"],
                    "speaker_id": speaker_id,
                    "speaker_label": character_map.get(speaker_id, {}).get("primary_name", "Narrator"),
                    "speaker_confidence": confidence,
                    "voice_name": voice_name,
                    "text": block["text"],
                    "status": "script_ready",
                    "audio_url": None,
                }
                try:
                    _, audio_url = await asyncio.to_thread(
                        self._synthesize_audio_part,
                        book_id,
                        segment_id,
                        part_record["part_id"],
                        block["text"],
                        voice_name,
                        speaking_rate,
                        pitch,
                    )
                    part_record["status"] = "ready"
                    part_record["audio_url"] = audio_url
                except Exception as exc:
                    part_record["status"] = "error"
                    part_record["error"] = str(exc)
                parts.append(part_record)

        return {
            "segment_id": segment_id,
            "chapter_id": chapter_id,
            "page_start": min(page_numbers),
            "page_end": max(page_numbers),
            "is_starter": starter,
            "status": "ready" if parts and all(part["status"] == "ready" for part in parts) else "partial",
            "script_preview": safe_sentence_excerpt(combined_text, 220),
            "parts": parts,
            "created_at": datetime.utcnow(),
        }

    async def process_book(self, book_id: str) -> None:
        book_ref = self.db.collection("books").document(book_id)
        try:
            book_doc = book_ref.get()
            if not book_doc.exists:
                return
            book_data = book_doc.to_dict()
            pdf_path = book_data.get("pdf_storage_path")
            if not pdf_path or not Path(pdf_path).exists():
                self._update_book(
                    book_id,
                    {
                        "status": "failed",
                        "last_error": "Stored PDF not found for processing.",
                    },
                )
                return

            self._set_stage(book_id, "text_extract_and_paginate", "in_progress")
            pages, extracted_metadata = self._extract_pages(pdf_path)
            chapters = self._build_chapters(pages)
            characters = self._build_characters(pages)
            scenes = self._build_scenes(chapters, pages, characters)
            story_states = self._build_story_states(scenes, characters)
            self._assign_page_links(pages, chapters, scenes)
            dialogue_segments = self._build_dialogue_segments(pages, characters)
            glossary_contexts = self._build_glossary_contexts(pages, chapters, scenes)
            chat_index = self._build_chat_index(chapters, scenes, characters)

            self._replace_collection(book_ref, "pages", pages, "page_id")
            self._update_book(
                book_id,
                {
                    "title": book_data.get("title") or extracted_metadata.get("title") or "Untitled",
                    "author": book_data.get("author") or extracted_metadata.get("author") or "Unknown Author",
                    "page_count": extracted_metadata.get("page_count", 0),
                    "status": "text_ready",
                    "processing_stage": "text_extract_and_paginate",
                    "feature_state": self.compute_feature_state({"status": "text_ready"}),
                },
            )

            self._set_stage(book_id, "chapter_and_dialogue_analysis", "in_progress")
            self._replace_collection(book_ref, "chapters", chapters, "chapter_id")
            self._replace_collection(book_ref, "dialogue_segments", dialogue_segments, "segment_id")
            self._update_book(
                book_id,
                {
                    "status": "analysis_ready",
                    "processing_stage": "chapter_and_dialogue_analysis",
                    "feature_state": self.compute_feature_state({"status": "analysis_ready"}),
                },
            )

            self._set_stage(book_id, "character_bible_and_scene_bible", "in_progress")
            self._replace_collection(book_ref, "characters", characters, "character_id")
            self._replace_collection(book_ref, "scenes", scenes, "scene_id")

            self._set_stage(book_id, "story_state_and_glossary_index", "in_progress")
            self._replace_collection(book_ref, "story_states", story_states, "state_id")
            self._replace_collection(book_ref, "glossary_contexts", glossary_contexts, "context_id")
            self._replace_collection(book_ref, "chat_index", chat_index, "entry_id")

            self._set_stage(book_id, "key_scene_image_generation", "in_progress")
            scene_state_lookup = {item["scene_id"]: item for item in story_states}
            character_lookup = {item["character_id"]: item for item in characters}
            image_assets = []
            for scene in scenes[: max(1, min(4, len(scenes)))]:
                state = scene_state_lookup.get(scene["scene_id"], {})
                prompt_pack = self._compose_image_prompt(scene, state, character_lookup)
                image_assets.append(await self._generate_image_asset(book_id, scene, prompt_pack))
            self._replace_collection(book_ref, "image_assets", image_assets, "asset_id")
            self._update_book(
                book_id,
                {
                    "status": "images_partial",
                    "processing_stage": "key_scene_image_generation",
                    "feature_state": self.compute_feature_state({"status": "images_partial"}),
                },
            )

            self._set_stage(book_id, "starter_audio_generation", "in_progress")
            starter_pages = pages[:2] if pages else []
            dialogue_lookup: dict[int, list[dict[str, Any]]] = {}
            for segment in dialogue_segments:
                dialogue_lookup.setdefault(segment["page_number"], []).append(segment)
            tone_lookup = {
                page["page_number"]: next(
                    (
                        scene["emotional_tone"]
                        for scene in scenes
                        if scene["page_start"] <= page["page_number"] <= scene["page_end"]
                    ),
                    "reflective",
                )
                for page in pages
            }
            starter_segments = []
            if starter_pages:
                starter_segments.append(
                    await self._generate_audio_segment(
                        book_id,
                        "starter-01",
                        starter_pages,
                        starter_pages[0].get("chapter_id") or "chapter-001",
                        character_lookup,
                        dialogue_lookup,
                        tone_lookup,
                        True,
                    )
                )
            self._replace_collection(book_ref, "audio_segments", starter_segments, "segment_id")
            self._update_book(
                book_id,
                {
                    "status": "fully_enriched",
                    "processing_stage": "ready_for_reader",
                    "audio_generation_started": False,
                    "feature_state": self.compute_feature_state({"status": "fully_enriched"}),
                    "processed_at": datetime.utcnow(),
                },
            )
            self._set_stage(book_id, "ready_for_reader", "completed")
        except Exception as exc:
            self._set_stage(book_id, "ready_for_reader", "failed")
            self._update_book(
                book_id,
                {
                    "status": "failed",
                    "last_error": str(exc),
                    "feature_state": self.compute_feature_state({"status": "failed"}),
                },
            )

    async def generate_remaining_audio(self, book_id: str) -> None:
        book_ref = self.db.collection("books").document(book_id)
        book_doc = book_ref.get()
        if not book_doc.exists:
            return

        pages = [page.to_dict() for page in book_ref.collection("pages").order_by("page_number").stream()]
        chapters = [chapter.to_dict() for chapter in book_ref.collection("chapters").order_by("chapter_number").stream()]
        characters = [character.to_dict() for character in book_ref.collection("characters").stream()]
        dialogue_segments = [segment.to_dict() for segment in book_ref.collection("dialogue_segments").stream()]
        scenes = [scene.to_dict() for scene in book_ref.collection("scenes").stream()]
        existing_segments = [segment.to_dict() for segment in book_ref.collection("audio_segments").stream()]
        existing_ids = {segment["segment_id"] for segment in existing_segments}
        character_lookup = {character["character_id"]: character for character in characters}
        dialogue_lookup: dict[int, list[dict[str, Any]]] = {}
        for segment in dialogue_segments:
            dialogue_lookup.setdefault(segment["page_number"], []).append(segment)
        tone_lookup = {
            page["page_number"]: next(
                (
                    scene["emotional_tone"]
                    for scene in scenes
                    if scene["page_start"] <= page["page_number"] <= scene["page_end"]
                ),
                "reflective",
            )
            for page in pages
        }

        created_segments = existing_segments[:]
        for chapter in chapters:
            chapter_pages = [
                page
                for page in pages
                if chapter["page_start"] <= page["page_number"] <= chapter["page_end"]
            ]
            for batch_index, batch in enumerate(self._page_batches(chapter_pages, 3), start=1):
                segment_id = f"{chapter['chapter_id']}-segment-{batch_index:02d}"
                if segment_id in existing_ids or (batch and batch[-1]["page_number"] <= 2):
                    continue
                created_segments.append(
                    await self._generate_audio_segment(
                        book_id,
                        segment_id,
                        batch,
                        chapter["chapter_id"],
                        character_lookup,
                        dialogue_lookup,
                        tone_lookup,
                        False,
                    )
                )
                existing_ids.add(segment_id)

        self._replace_collection(book_ref, "audio_segments", created_segments, "segment_id")
        book_ref.set({"audio_generation_started": True, "audio_generated_at": datetime.utcnow()}, merge=True)


__all__ = ["CanonicalBookPipeline", "PIPELINE_STAGE_ORDER"]
