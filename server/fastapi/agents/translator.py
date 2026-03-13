"""
Translation Agent - Literary Translation using Gemini
Translates book content while preserving style and tone.
"""

from typing import Optional
from .base import Agent, AgentConfig


class TranslationAgent:
    """
    Agent specialized for literary translation.
    Preserves the author's style, tone, and literary devices.
    """
    
    # Supported languages
    SUPPORTED_LANGUAGES = {
        'en': 'English',
        'es': 'Spanish',
        'fr': 'French',
        'de': 'German',
        'it': 'Italian',
        'pt': 'Portuguese',
        'ru': 'Russian',
        'zh': 'Chinese (Simplified)',
        'ja': 'Japanese',
        'ko': 'Korean',
        'ar': 'Arabic',
        'hi': 'Hindi',
    }
    
    def __init__(self):
        self._agents: dict[str, Agent] = {}
    
    def _get_agent(self, target_language: str) -> Agent:
        """Get or create an agent for a specific target language."""
        if target_language not in self._agents:
            language_name = self.SUPPORTED_LANGUAGES.get(target_language, target_language)
            
            self._agents[target_language] = Agent(AgentConfig(
                name=f"translator_{target_language}",
                system_instruction=f"""You are an expert literary translator specializing in {language_name}.

YOUR TASK:
Translate the provided text into {language_name} while preserving:
- The author's unique writing style and voice
- Literary devices (metaphors, similes, alliteration, etc.)
- Emotional tone and atmosphere
- Cultural nuances (adapt where necessary for the target audience)
- Paragraph structure and formatting

RULES:
1. Maintain the same paragraph breaks as the original.
2. Do NOT add explanations or notes - output ONLY the translated text.
3. If the text is already in {language_name}, return it unchanged.
4. Preserve any proper nouns, character names, and place names in their original form unless there's a well-known translation.
5. Keep the same level of formality as the original.

OUTPUT: Only the translated text, nothing else.""",
                temperature=0.3,  # Lower temperature for more consistent translations
                max_output_tokens=8192,
            ))
        
        return self._agents[target_language]
    
    async def translate(self, text: str, target_language: str) -> str:
        """
        Translate text to the target language.
        
        Args:
            text: The text to translate
            target_language: Language code (e.g., 'es', 'fr', 'de')
            
        Returns:
            Translated text
        """
        if not text or not text.strip():
            return text
            
        agent = self._get_agent(target_language)
        
        prompt = f"""Translate the following text to {self.SUPPORTED_LANGUAGES.get(target_language, target_language)}:

---
{text}
---

Remember: Output ONLY the translated text, no explanations."""

        try:
            translated = await agent.generate(prompt)
            return translated.strip()
        except Exception as e:
            print(f"[TranslationAgent] Error translating to {target_language}: {e}")
            raise
    
    async def translate_batch(self, texts: list[str], target_language: str) -> list[str]:
        """
        Translate multiple texts to the target language.
        
        Args:
            texts: List of texts to translate
            target_language: Language code
            
        Returns:
            List of translated texts
        """
        results = []
        for text in texts:
            translated = await self.translate(text, target_language)
            results.append(translated)
        return results
    
    @classmethod
    def is_supported(cls, language_code: str) -> bool:
        """Check if a language is supported."""
        return language_code in cls.SUPPORTED_LANGUAGES
    
    @classmethod
    def get_language_name(cls, language_code: str) -> Optional[str]:
        """Get the full name of a language from its code."""
        return cls.SUPPORTED_LANGUAGES.get(language_code)


# Singleton instance
translation_agent = TranslationAgent()
