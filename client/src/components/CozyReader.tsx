import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BookOpen, Sparkles, X, Loader2 } from 'lucide-react';
import { useBookStream, BookPage } from '../hooks/useBookStream';
import { usePageFlow, RenderedPage } from '../hooks/usePageFlow';
import { useDebate } from '../hooks/useDebate';
import { useDefinition } from '../hooks/useDefinition';
import { useTranslation } from '../hooks/useTranslation';
import { useAudiobook } from '../hooks/useAudiobook';
import { useAuth } from '../contexts/AuthContext';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { CozyReaderToolbar } from './cozy-reader/CozyReaderToolbar';
import { CozyReaderNavigation } from './cozy-reader/CozyReaderNavigation';
import { CozyReaderChat } from './cozy-reader/CozyReaderChat';
import { CozyReaderAudioPlayer } from './cozy-reader/CozyReaderAudioPlayer';
import { AuthenticatedImage } from './AuthenticatedImage';

interface CozyReaderProps {
  onBack: () => void;
  onUpgradeAccount: () => void;
  bookId?: string; // Optional - if provided, streams from backend
  bookTitle?: string;
}

// Fallback mock data when no bookId is provided
const MOCK_PAGES: BookPage[] = [
  {
    pageNumber: 1,
    textContent: `The old lighthouse stood sentinel at the edge of the cliff, its weathered stones telling stories of centuries past. Emma approached slowly, her footsteps muffled by the thick coastal grass that carpeted the hillside.

She had discovered her grandmother's journal just last week, tucked away in a dusty attic trunk. The elegant handwriting spoke of summer days spent here, of a love that bloomed between the keeper's daughter and a young artist who came to paint the seascapes.

"Every sunset," the journal read, "we would meet at the lighthouse. He would set up his easel, and I would bring tea in a wicker basket. The light would turn everything golden—the sea, the rocks, even our dreams."`,
    imageUrl: "https://images.unsplash.com/photo-1665078340456-1d2096a3be6c?w=1080",
  },
  {
    pageNumber: 2,
    textContent: `Emma felt a connection to this place she'd never known existed. The journal had led her here, across miles and years, following breadcrumbs of memory and longing. As she reached the lighthouse door, she noticed something extraordinary: fresh paint marks on the doorframe, in a style she'd seen in her grandmother's favorite painting that hung above the fireplace.

Could someone still be here? Could the story continue?

The door creaked open at her touch, revealing a spiral staircase that wound upward into shadow. Dust motes danced in the afternoon light that filtered through narrow windows. Emma took a deep breath and stepped inside, her heart pounding with a mixture of fear and anticipation.`,
    imageUrl: "https://images.unsplash.com/photo-1717529217879-ffed5b02ab81?w=1080",
  },
  {
    pageNumber: 3,
    textContent: `Each step upward echoed in the hollow space. The walls were cool beneath her fingertips as she steadied herself on the narrow stairs. Halfway up, she found an old photograph tucked into a crevice between stones—a young woman in a white dress standing beside a man with paint-stained hands, both smiling at the camera with the kind of joy that transcends time.

Emma recognized her grandmother's eyes in that photograph. The resemblance was unmistakable. But who was the man? Could it be the artist from the journal?

As she climbed higher, she heard something that made her freeze: the soft sound of a brush against canvas, the gentle scrape of palette knife on wood. Someone was painting in the lighthouse.`,
    imageUrl: "https://images.unsplash.com/photo-1655544242681-1e98c182d499?w=1080",
  },
  {
    pageNumber: 4,
    textContent: `Emma reached the top of the stairs and found herself in the lantern room. Sunlight poured through the glass panels, illuminating an elderly man who stood at an easel, his silver hair catching the light like a halo. He didn't turn when she entered, but she could tell he knew she was there.

"I've been waiting for you," he said softly, his voice carrying the weight of years. "Your grandmother told me you would come someday."

Emma's breath caught. "You knew my grandmother?"

"I loved her," he replied simply, finally turning to face her. His eyes were the same blue as the ocean beyond the windows. "Every day for sixty years, I've painted this view, hoping to capture what we had together. And every sunset, I remember."`,
    imageUrl: "https://images.unsplash.com/photo-1754841554317-7a967816e2fd?w=1080",
  },
];

export default function CozyReader({ onBack, onUpgradeAccount, bookId, bookTitle }: CozyReaderProps) {
  const { isAnonymous } = useAuth();
  // Backend hooks
  const { pages: streamedPages, isStreaming, error: streamError, startStream, retryStream, status: pipelineStatus } = useBookStream();
  const { messages: debateMessages, isLoading: isDebateLoading, streamingText, sendMessage, clearMessages, activeBadge } = useDebate();
  const {
    isDefinitionLoading,
    definitionError,
    definition,
    isContextLoading,
    contextError,
    contextUsage,
    getDefinition,
    clearResult: clearDefinition
  } = useDefinition();
  const { isTranslating, translationStatus, translatedPages, currentLanguage, translateBook, clearTranslation } = useTranslation();
  const {
    manifest: audioManifest,
    isLoading: isAudioLoading,
    isPlaying,
    isPaused,
    progressRatio,
    currentPart,
    playbackSpeed,
    setPlaybackSpeed,
    loadManifest,
    startPlayback,
    togglePlayback,
    stopPlayback,
  } = useAudiobook();

  // ── All useState declarations ── (must come before any useEffect/useCallback)
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null);
  const [selectionPosition, setSelectionPosition] = useState<{ x: number; y: number; top: number } | null>(null);
  const [fontSize, setFontSize] = useState(15);
  const [currentSpread, setCurrentSpread] = useState(0);
  const [pageDirection, setPageDirection] = useState(0);
  const [brightness, setBrightness] = useState<'day' | 'night'>('day');
  const [showLanguageMenu, setShowLanguageMenu] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState('English');
  const [selectedLanguageCode, setSelectedLanguageCode] = useState('en');
  const [showDictionary, setShowDictionary] = useState(false);
  const [showFullDictionary, setShowFullDictionary] = useState(false);
  const [showContextSection, setShowContextSection] = useState(false);
  const [debateModeOpen, setDebateModeOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [playerOpen, setPlayerOpen] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showChapterList, setShowChapterList] = useState(false);

  // ── Derived / computed values ──
  const isRealBookMode = Boolean(bookId);
  const isLoadingBook = isRealBookMode && streamedPages.length === 0 && !streamError;
  const chatReady = !bookId
    || pipelineStatus?.capabilities?.chat === 'ready'
    || Boolean(pipelineStatus?.feature_state?.chat_ready)
    || Boolean(pipelineStatus?.feature_state?.analysis_ready)
    || Boolean(pipelineStatus?.reader_ready);
  const audioCapability = pipelineStatus?.capabilities?.audio || null;
  const audioReady = audioCapability === 'ready'
    || audioCapability === 'partial'
    || audioCapability === 'starter_ready'
    || Boolean(pipelineStatus?.feature_state?.audio_starter_ready)
    || audioManifest.length > 0;

  // Build pages data with translations applied if available
  const pagesWithTranslations = useMemo(() => {
    const useTranslated = currentLanguage !== 'en' && translatedPages.length > 0;

    if (isRealBookMode && streamedPages.length > 0) {
      return streamedPages.map(p => {
        const translatedPage = useTranslated
          ? translatedPages.find(tp => tp.pageNumber === p.pageNumber)
          : null;

        return {
          pageNumber: p.pageNumber,
          textContent: translatedPage?.textContent || p.textContent,
          imageUrl: p.imageUrl,
          imagePrompt: p.imagePrompt,
          imageStatus: p.imageStatus,
          imageLayout: p.imageLayout,
          imageInsertAfterParagraph: p.imageInsertAfterParagraph,
          imagePlacementMode: p.imagePlacementMode,
          chapterId: p.chapterId,
          sceneIds: p.sceneIds,
          paragraphs: p.paragraphs,
          hasInlineImage: p.hasInlineImage,
          inlineImage: p.inlineImage
        };
      });
    }

    // Demo mode - use mock pages
    return MOCK_PAGES.map((p) => ({
      pageNumber: p.pageNumber,
      textContent: p.textContent,
      imageUrl: p.imageUrl,
      hasInlineImage: Boolean(p.imageUrl),
      inlineImage: p.imageUrl ? { imageUrl: p.imageUrl, imagePrompt: '', isLoading: false, layout: 'inline', insertAfterParagraph: 0, placementMode: 'between_paragraphs' } : undefined
    }));
  }, [isRealBookMode, streamedPages, currentLanguage, translatedPages]);

  // Page flow hook
  const { spreads, totalSpreads, totalRenderedPages } = usePageFlow(pagesWithTranslations, fontSize);

  // Clamp currentSpread when totalSpreads changes to avoid out-of-range index
  useEffect(() => {
    if (totalSpreads > 0 && currentSpread >= totalSpreads) {
      setCurrentSpread(Math.min(currentSpread, Math.max(0, totalSpreads - 1)));
    }
  }, [totalSpreads, currentSpread]);

  // Current spread data (must be before callbacks that use currentReaderPosition)
  const currentSpreadData = spreads[currentSpread] || { spreadIndex: 0, leftPage: null, rightPage: null };
  const leftPage = currentSpreadData.leftPage;
  const rightPage = currentSpreadData.rightPage;

  const currentReaderPosition = useMemo(() => {
    const page = rightPage?.pdfPageRef || leftPage?.pdfPageRef || streamedPages[0]?.pageNumber || 1;
    const sourcePage = pagesWithTranslations.find((item) => item.pageNumber === page);
    return {
      page,
      chapter_id: sourcePage?.chapterId || null,
    };
  }, [leftPage, rightPage, streamedPages, pagesWithTranslations]);

  // For TTS, combine both pages
  const currentSpreadContent = [leftPage?.content, rightPage?.content].filter(Boolean).join('\n\n');

  // ── useEffect hooks ── (all state they depend on is now declared above)

  // Start streaming when bookId is provided
  useEffect(() => {
    if (bookId) {
      startStream(bookId);
    }
  }, [bookId, startStream]);

  useEffect(() => {
    if (bookId && playerOpen) {
      loadManifest(bookId);
    }
  }, [bookId, playerOpen, loadManifest]);

  useEffect(() => {
    if (!bookId || !playerOpen) {
      return;
    }

    const interval = window.setInterval(() => {
      loadManifest(bookId);
    }, 5000);

    return () => window.clearInterval(interval);
  }, [bookId, playerOpen, loadManifest]);

  // Find first image for cover - use first available image from pages or fallback to placeholder
  const coverImage = useMemo(() => {
    const firstWithImage = pagesWithTranslations.find(p => p.imageUrl || (p.inlineImage && p.inlineImage.imageUrl));
    return firstWithImage?.imageUrl || firstWithImage?.inlineImage?.imageUrl || "https://images.unsplash.com/photo-1707948441245-9b64d3d6324b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxib29rJTIwY292ZXIlMjBsaWdodGhvdXNlJTIwdmludGFnZSUyMG5vdmVsfGVufDF8fHx8MTc3MDQ3NjA2N3ww&ixlib=rb-4.1.0&q=80&w=1080";
  }, [pagesWithTranslations]);


  const languages = [
    { code: 'en', name: 'English', flag: '🇬🇧' },
    { code: 'es', name: 'Spanish', flag: '🇪🇸' },
    { code: 'fr', name: 'French', flag: '🇫🇷' },
    { code: 'de', name: 'German', flag: '🇩🇪' },
    { code: 'it', name: 'Italian', flag: '🇮🇹' },
    { code: 'pt', name: 'Portuguese', flag: '🇵🇹' },
    { code: 'ru', name: 'Russian', flag: '🇷🇺' },
    { code: 'zh', name: 'Chinese', flag: '🇨🇳' },
    { code: 'ja', name: 'Japanese', flag: '🇯🇵' },
    { code: 'ko', name: 'Korean', flag: '🇰🇷' },
    { code: 'ar', name: 'Arabic', flag: '🇸🇦' },
    { code: 'hi', name: 'Hindi', flag: '🇮🇳' },
  ];

  // Auto-scroll for debate chat
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [debateMessages, isDebateLoading, debateModeOpen, streamingText]);

  const handleZoomIn = () => {
    if (fontSize < 24) {
      setFontSize(prev => prev + 1);
    }
  };

  const handleZoomOut = () => {
    if (fontSize > 10) {
      setFontSize(prev => prev - 1);
    }
  };

  const handleLanguageSelect = (language: string, languageCode: string) => {
    setSelectedLanguage(language);
    setSelectedLanguageCode(languageCode);
    setShowLanguageMenu(false);

    // Only translate if we have a real book
    if (!bookId) {
      console.log('Demo mode - translation not available');
      return;
    }

    // If selecting English, clear translation and show original
    if (languageCode === 'en') {
      clearTranslation();
      return;
    }

    // Trigger translation
    translateBook(bookId, languageCode);
  };

  const goToNextPage = () => {
    if (currentSpread < totalSpreads - 1) {
      setPageDirection(1);
      setCurrentSpread(prev => prev + 1);
    }
  };

  const goToPreviousPage = () => {
    if (currentSpread > 0) {
      setPageDirection(-1);
      setCurrentSpread(prev => prev - 1);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        goToNextPage();
      } else if (e.key === 'ArrowLeft') {
        goToPreviousPage();
      }
    }

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [currentSpread, totalSpreads]);

  // Handle sending debate message - uses real backend
  const handleSendMessage = useCallback(() => {
    if (!inputMessage.trim() || isDebateLoading || !chatReady) return;

    if (bookId) {
      sendMessage(bookId, inputMessage, currentReaderPosition);
    } else {
      // Fallback mock for demo mode
      setInputMessage('');
    }
    setInputMessage('');
  }, [inputMessage, isDebateLoading, chatReady, bookId, sendMessage, currentReaderPosition]);

  // Ref to the book content area for selection detection
  const bookContentRef = useRef<HTMLDivElement>(null);
  // Ref to ignore clicks for a short duration (fix for button replacement issue)
  const ignoreClickRef = useRef(false);
  const selectionTimeoutRef = useRef<number | null>(null);
  const clickTimeoutRef = useRef<number | null>(null);

  // Handle text selection using document-level event listener (more reliable with ReactMarkdown)
  useEffect(() => {
    const handleMouseUp = (e: MouseEvent) => {
      // Small delay to ensure selection is complete
      if (selectionTimeoutRef.current) {
        window.clearTimeout(selectionTimeoutRef.current);
      }
      selectionTimeoutRef.current = window.setTimeout(() => {
        const selection = window.getSelection();

        if (!selection || selection.isCollapsed) {
          return;
        }

        // Check if selection is within our book content area
        if (bookContentRef.current) {
          const range = selection.getRangeAt(0);
          if (!bookContentRef.current.contains(range.commonAncestorContainer)) {
            return; // Selection is outside book content
          }
        }

        const word = selection.toString().trim();

        if (word && word.length > 1 && word.length < 50 && !word.includes('\n')) {
          // Get surrounding sentence
          const range = selection.getRangeAt(0);
          const container = range.startContainer.parentElement;
          const paragraph = container?.closest('p, div, span')?.textContent || container?.textContent || '';
          const sentence = paragraph || word;

          // Get position for popover - use rect.bottom for better placement below text
          const rect = range.getBoundingClientRect();
          // Center naturally
          const popoverX = rect.left + rect.width / 2;
          const popoverY = rect.bottom;

          setSelectedWord(word);
          setSelectedSentence(sentence);
          setSelectionPosition({ x: popoverX, y: popoverY, top: rect.top });
          setShowDictionary(true);
          setShowFullDictionary(false);

          // Set ignore click briefly to prevent immediate closing if mouseup triggers click
          ignoreClickRef.current = true;
          setTimeout(() => ignoreClickRef.current = false, 100);
        }
      }, 50);
    };

    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      if (selectionTimeoutRef.current) {
        window.clearTimeout(selectionTimeoutRef.current);
        selectionTimeoutRef.current = null;
      }
    };
  }, []);

  // Manual clear selection handler for the close button
  const handleClearSelection = useCallback(() => {
    setSelectedWord(null);
    setSelectedSentence(null);
    setSelectionPosition(null);
    setShowDictionary(false);
    setShowFullDictionary(false);
    setShowContextSection(false);
    clearDefinition();
  }, [clearDefinition]);

  // Clear selection when clicking elsewhere (document-level)
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      // Check if we should ignore this click (e.g. it was the "See Meaning" button)
      if (ignoreClickRef.current) {
        return;
      }

      // Don't clear if clicking inside the popover
      const target = e.target as HTMLElement;
      if (target.closest('[data-dictionary-popover]')) {
        return;
      }

      // Don't clear if there's an active text selection (user is still selecting)
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) {
        return;
      }

      // Clear if popover is showing and user clicks elsewhere
      if (showDictionary) {
        setSelectedWord(null);
        setSelectedSentence(null);
        setSelectionPosition(null);
        setShowDictionary(false);
        setShowFullDictionary(false);
        setShowContextSection(false);
        clearDefinition();
      }
    };

    // Use a slight delay to avoid conflicts with selection
    const handleClickDelayed = (e: MouseEvent) => {
      if (clickTimeoutRef.current) {
        window.clearTimeout(clickTimeoutRef.current);
      }
      clickTimeoutRef.current = window.setTimeout(() => handleClick(e), 100);
    };

    document.addEventListener('click', handleClickDelayed);
    return () => {
      document.removeEventListener('click', handleClickDelayed);
      if (clickTimeoutRef.current) {
        window.clearTimeout(clickTimeoutRef.current);
        clickTimeoutRef.current = null;
      }
    };
  }, [showDictionary, clearDefinition]);

  // Handle "See Meaning" button click - fetches basic definition and shows full popover
  const handleSeeMeaning = useCallback((e?: React.MouseEvent) => {
    // Prevent document click from handling this
    if (e) {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
    }

    // Set ignore ref because this button is about to disappear from DOM
    ignoreClickRef.current = true;
    setTimeout(() => {
      ignoreClickRef.current = false;
    }, 200);

    if (!selectedWord) return;

    setShowFullDictionary(true);
    setShowContextSection(false); // Reset context section when showing new word

    if (bookId) {
      getDefinition(bookId, selectedWord, selectedSentence || selectedWord, currentReaderPosition);
    }
  }, [bookId, selectedWord, selectedSentence, getDefinition, currentReaderPosition]);

  // Handle "See in Story Context" button click - reveals context section
  const handleShowContext = useCallback((e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    setShowContextSection(true);
  }, []);

  const handleAudioToggle = useCallback(async () => {
    if (!bookId) {
      return;
    }
    if (!audioReady) {
      return;
    }
    if (!isPlaying && !isPaused) {
      await startPlayback(bookId, currentReaderPosition.page);
      return;
    }
    togglePlayback();
  }, [audioReady, bookId, currentReaderPosition.page, isPaused, isPlaying, startPlayback, togglePlayback]);

  // (currentSpreadData, leftPage, rightPage, currentReaderPosition, currentSpreadContent
  //  are now declared earlier, before the callbacks that reference them)

  const renderReaderMarkdown = (content: string) => (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ node, ...props }) => (
          <p
            className={`mb-5 leading-relaxed ${brightness === 'day' ? 'text-[#3F3F46]' : 'text-[#D6D3D1]'}`}
            {...props}
          />
        ),
        h1: ({ node, ...props }) => (
          <h1
            className={`text-2xl font-bold mb-4 mt-6 ${brightness === 'day' ? 'text-[#18181B]' : 'text-[#E7E5E4]'}`}
            {...props}
          />
        ),
        h2: ({ node, ...props }) => (
          <h2
            className={`text-xl font-bold mb-3 mt-5 ${brightness === 'day' ? 'text-[#18181B]' : 'text-[#E7E5E4]'}`}
            {...props}
          />
        ),
        h3: ({ node, ...props }) => (
          <h3
            className={`text-lg font-bold mb-2 mt-4 ${brightness === 'day' ? 'text-[#3F3F46]' : 'text-[#D6D3D1]'}`}
            {...props}
          />
        ),
        strong: ({ node, ...props }) => <strong className="font-bold" {...props} />,
        em: ({ node, ...props }) => <em className="italic" {...props} />,
        blockquote: ({ node, ...props }) => (
          <blockquote
            className={`border-l-4 pl-4 my-4 italic ${brightness === 'day' ? 'border-[#C8C4BB] text-[#52525B]' : 'border-[#52443A] text-[#A8A29E]'}`}
            {...props}
          />
        ),
        ul: ({ node, ...props }) => <ul className="list-disc pl-6 mb-4 space-y-2" {...props} />,
        ol: ({ node, ...props }) => <ol className="list-decimal pl-6 mb-4 space-y-2" {...props} />,
        li: ({ node, ...props }) => <li className="pl-1" {...props} />,
        hr: ({ node, ...props }) => (
          <hr className={`my-6 border-t-2 ${brightness === 'day' ? 'border-[#E5E1D8]' : 'border-[#52443A]'}`} {...props} />
        ),
        a: ({ node, ...props }) => (
          <a
            className={`underline ${brightness === 'day' ? 'text-[#6366F1]' : 'text-[#A78BFA]'}`}
            target="_blank"
            rel="noopener noreferrer"
            {...props}
          />
        ),
        code: ({ node, className, children, ...props }) => (
          <code
            className={`px-1.5 py-0.5 rounded text-sm font-mono ${brightness === 'day' ? 'bg-[#E5E1D8] text-[#3F3F46]' : 'bg-[#3A342E] text-[#D6D3D1]'}`}
            {...props}
          >
            {children}
          </code>
        ),
        pre: ({ children }) => (
          <pre className={`p-4 rounded-lg overflow-x-auto my-4 ${brightness === 'day' ? 'bg-[#E5E1D8]' : 'bg-[#3A342E]'}`}>
            {children}
          </pre>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );

  const renderInlineIllustration = (image: RenderedPage['inlineImage'] | undefined) => {
    if (!image) {
      return null;
    }
    const isHeroImage = image.layout === 'hero';
    if (image.isLoading) {
      return (
        <div className={`w-full ${isHeroImage ? 'max-w-xl h-72' : 'max-w-md h-48'} rounded-lg flex items-center justify-center border-2 border-dashed ${brightness === 'day' ? 'border-[#D5D1C8] bg-[#FAF8F3]' : 'border-[#3A342E] bg-[#2A2520]'}`}>
          <div className="flex flex-col items-center gap-2">
            <Loader2 className={`w-8 h-8 animate-spin ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`} />
            <p className={`text-xs ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#78716C]'}`}>
              Generating illustration...
            </p>
          </div>
        </div>
      );
    }
    if (!image.imageUrl) {
      return null;
    }
    return (
      <div
        className="relative border-3 border-[#18181B] rounded-lg overflow-hidden shadow-[4px_4px_0px_0px_rgba(0,0,0,0.2)]"
        style={{ maxWidth: '100%' }}
      >
        <AuthenticatedImage
          src={image.imageUrl}
          alt="Illustration"
          className={`w-full h-auto ${isHeroImage ? 'max-h-[26rem]' : 'max-h-64'} object-cover`}
          style={{
            filter: brightness === 'day'
              ? 'sepia(0.1) contrast(1.02)'
              : 'sepia(0.2) contrast(0.95) brightness(0.9)',
          }}
        />
      </div>
    );
  };


  return (
    <div className={`min-h-screen ${brightness === 'day' ? 'bg-[#F5F2E9]' : 'bg-[#2C2416]'} transition-colors duration-500`}>
      <CozyReaderToolbar
        brightness={brightness}
        onBack={onBack}
        onUpgradeAccount={onUpgradeAccount}
        isAnonymous={isAnonymous}
        bookId={bookId}
        fontSize={fontSize}
        handleZoomOut={handleZoomOut}
        handleZoomIn={handleZoomIn}
        showLanguageMenu={showLanguageMenu}
        setShowLanguageMenu={setShowLanguageMenu}
        isTranslating={isTranslating}
        translationStatus={translationStatus}
        selectedLanguage={selectedLanguage}
        handleLanguageSelect={handleLanguageSelect}
        languages={languages}
        setBrightness={setBrightness}
      />

      {/* Split Screen Reader Layout */}
      <div className="max-w-[1800px] mx-auto pt-20 px-8 pb-12 min-h-screen flex items-center justify-center">
        {/* 3D Open Book Component */}
        <motion.div
          initial={{ scale: 0.9, opacity: 0, y: 20 }}
          animate={{
            scale: debateModeOpen ? 0.85 : 1,
            opacity: 1,
            y: 0,
            x: debateModeOpen ? -240 : 0
          }}
          transition={{ delay: 0.2, duration: 0.6, type: 'spring', damping: 25, stiffness: 200 }}
          className="flex items-center justify-center"
          style={{ perspective: '2500px' }}
        >
          {/* Book Container with Neo-Brutalist Border and Shadow */}
          <div
            className={`relative border-[8px] border-[#18181B] rounded-lg ${brightness === 'day' ? 'bg-[#F5F2E9]' : 'bg-[#2C2416]'
              }`}
            style={{
              width: '1400px',
              height: '800px',
              boxShadow: '24px 28px 0px 0px #18181B',
              transformStyle: 'preserve-3d',
            }}
          >
            {/* Open Book */}
            <div className="relative w-full h-full flex">
              {/* Left Page */}
              <div
                className={`w-1/2 h-full ${brightness === 'day' ? 'bg-[#FAF8F3]' : 'bg-[#2A2520]'} relative overflow-hidden`}
                style={{
                  transformOrigin: 'right center',
                  transform: 'rotateY(-3deg)',
                  transformStyle: 'preserve-3d',
                  boxShadow: brightness === 'day'
                    ? 'inset -30px 0 50px -20px rgba(0,0,0,0.15), inset 5px 0 15px -5px rgba(0,0,0,0.08), -8px 12px 24px rgba(0,0,0,0.12)'
                    : 'inset -30px 0 50px -20px rgba(0,0,0,0.4), inset 5px 0 15px -5px rgba(0,0,0,0.25), -8px 12px 24px rgba(0,0,0,0.3)',
                }}
              >
                {/* Paper texture overlay */}
                <div
                  className="absolute inset-0 opacity-30 pointer-events-none"
                  style={{
                    backgroundImage: `url("data:image/svg+xml,%3Csvg width='100' height='100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' /%3E%3C/filter%3E%3Crect width='100' height='100' filter='url(%23noise)' opacity='0.05'/%3E%3C/svg%3E")`,
                  }}
                />

                {/* Left Page Stack Edge */}
                <div
                  className="absolute left-0 top-0 bottom-0 w-4"
                  style={{
                    background: brightness === 'day'
                      ? 'linear-gradient(to right, #D5D1C8 0%, #E0DCD3 20%, #E5E1D8 40%, #EAE6DD 60%, #F0ECE3 80%, #FAF8F3 100%)'
                      : 'linear-gradient(to right, #1A140E 0%, #22181E 20%, #2A1C1E 40%, #32201E 60%, #3A241E 80%, #2A2520 100%)',
                    boxShadow: brightness === 'day'
                      ? 'inset 3px 0 8px rgba(0,0,0,0.15), 0 0 4px rgba(0,0,0,0.1)'
                      : 'inset 3px 0 8px rgba(0,0,0,0.4), 0 0 4px rgba(0,0,0,0.3)',
                  }}
                >
                  {/* Individual page lines */}
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div
                      key={i}
                      className="absolute left-0 w-full"
                      style={{
                        top: `${i * 8 + 2}%`,
                        height: '1px',
                        background: brightness === 'day'
                          ? 'rgba(0,0,0,0.08)'
                          : 'rgba(0,0,0,0.2)',
                      }}
                    />
                  ))}
                </div>

                {/* Left Page Content */}
                <AnimatePresence mode="wait" custom={pageDirection}>
                  {isLoadingBook ? (
                    <motion.div
                      key="loading"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="relative h-full p-12 pl-16 flex flex-col items-center justify-center"
                    >
                      <div className="relative w-12 h-12 mb-4">
                        <svg
                          className="w-12 h-12"
                          viewBox="0 0 24 24"
                          style={{
                            animation: 'spin 1s linear infinite',
                          }}
                        >
                          <style>
                            {`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}
                          </style>
                          <circle
                            cx="12"
                            cy="12"
                            r="10"
                            stroke={brightness === 'day' ? '#E5E5E5' : '#52443A'}
                            strokeWidth="2.5"
                            fill="none"
                          />
                          <circle
                            cx="12"
                            cy="12"
                            r="10"
                            stroke={brightness === 'day' ? '#71717A' : '#A8A29E'}
                            strokeWidth="2.5"
                            fill="none"
                            strokeLinecap="round"
                            strokeDasharray="31.4 62.8"
                          />
                        </svg>
                      </div>
                      <h2 className={`text-xl font-semibold mb-2 ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#E7E5E4]'}`}>
                        Analyzing your book...
                      </h2>
                      <p className={`text-sm ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#78716C]'}`}>
                        Gemini is reading and processing your PDF
                      </p>
                    </motion.div>
                  ) : pagesWithTranslations.length === 0 && isRealBookMode ? (
                    <motion.div
                      key="waiting"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="relative h-full p-12 pl-16 flex flex-col items-center justify-center"
                    >
                      {streamError ? (
                        <>
                          <X className={`w-12 h-12 mb-4 ${brightness === 'day' ? 'text-red-400' : 'text-red-500'}`} />
                          <h2 className={`text-xl font-semibold mb-2 ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#E7E5E4]'}`}>
                            Failed to load book
                          </h2>
                          <p className={`text-sm mb-4 text-center ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#78716C]'}`}>
                            {streamError}
                          </p>
                          <button
                            onClick={retryStream}
                            className="px-5 py-2 bg-[#FDE047] border-3 border-[#18181B] rounded-lg font-bold text-[#18181B] hover:translate-x-[1px] hover:translate-y-[1px] shadow-[3px_3px_0px_0px_#18181B] transition-all duration-200"
                          >
                            Retry
                          </button>
                        </>
                      ) : (
                        <>
                          <Sparkles className={`w-12 h-12 mb-4 ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`} />
                          <h2 className={`text-xl font-semibold mb-2 ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#E7E5E4]'}`}>
                            Preparing your reading experience...
                          </h2>
                          <p className={`text-sm ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#78716C]'}`}>
                            Content will appear shortly
                          </p>
                        </>
                      )}
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`left-${currentSpread}`}
                      custom={pageDirection}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="relative h-full p-12 pl-16 flex flex-col"
                    >
                      <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-3">
                          <BookOpen className={`w-5 h-5 ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`} />
                          <h2 className={`text-lg font-semibold ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#E7E5E4]'}`}>
                            {bookTitle || 'Your Book'}
                          </h2>
                        </div>
                        <span className={`text-xs ${brightness === 'day' ? 'text-[#A1A1AA]' : 'text-[#78716C]'}`}>
                          {leftPage ? `Pg. ${leftPage.pageNumber}` : ''}
                        </span>
                      </div>

                      <div className={`flex-1 overflow-hidden pr-4 relative ${brightness === 'day' ? 'text-[#3F3F46]' : 'text-[#D6D3D1]'}`}>
                        {/* Smart Dictionary Popover - Two-step version (Portaled to body for correct positioning) */}
                        {createPortal(
                          <AnimatePresence>
                            {showDictionary && selectedWord && (
                              <motion.div
                                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                                transition={{ duration: 0.2 }}
                                className={`fixed z-[9999] ${showFullDictionary ? 'w-[320px]' : 'w-auto'}`}
                                style={{
                                  left: selectionPosition ? `${Math.min(window.innerWidth - 330, Math.max(10, selectionPosition.x - 160))}px` : '140px',
                                  top: selectionPosition
                                    ? (selectionPosition.top < window.innerHeight / 2 ? `${selectionPosition.y + 10}px` : 'auto')
                                    : '100px',
                                  bottom: selectionPosition
                                    ? (selectionPosition.top >= window.innerHeight / 2 ? `${window.innerHeight - selectionPosition.top + 10}px` : 'auto')
                                    : 'auto',
                                }}
                                data-dictionary-popover
                              >
                                {!showFullDictionary ? (
                                  /* Step 1: Mini Popover - Just "See Meaning" button */
                                  <div
                                    className="bg-white border-[3px] border-[#18181B] rounded-lg px-4 py-3 flex items-center gap-3"
                                    style={{
                                      boxShadow: '4px 4px 0px 0px #18181B',
                                    }}
                                  >
                                    <span className="font-bold text-[#18181B] font-serif text-lg">
                                      {selectedWord}
                                    </span>
                                    <button
                                      onClick={handleSeeMeaning}
                                      className="bg-[#FDE047] border-2 border-[#18181B] rounded-md px-3 py-1.5 text-sm font-bold text-[#18181B] hover:bg-[#FCD34D] transition-colors flex items-center gap-1.5"
                                    >
                                      <span>📖</span> See Meaning
                                    </button>
                                    <button
                                      onClick={handleClearSelection}
                                      className="text-[#71717A] hover:text-[#18181B] transition-colors"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                ) : (
                                  /* Step 2: Full Dictionary Popover */
                                  <div
                                    className="bg-white border-[3px] border-[#18181B] rounded"
                                    style={{
                                      boxShadow: '4px 4px 0px 0px #18181B',
                                    }}
                                  >
                                    {/* Header */}
                                    <div className="px-5 pt-5 pb-3 border-b-2 border-[#18181B] flex items-center justify-between">
                                      <div
                                        className="text-2xl font-bold text-[#18181B]"
                                        style={{ fontFamily: 'Georgia, serif' }}
                                      >
                                        {selectedWord}
                                      </div>
                                      <button
                                        onClick={handleClearSelection}
                                        className="text-[#71717A] hover:text-[#18181B] transition-colors"
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    </div>

                                    {/* Scrollable Content Area */}
                                    <div className="max-h-[350px] overflow-y-auto custom-scrollbar-themed pr-2">
                                      {/* Dictionary Definition Section */}
                                      <div className={`px-5 py-4 ${!showContextSection ? 'border-b-2 border-[#E5E5E5]' : ''}`}>
                                        <div className="text-[10px] font-bold uppercase tracking-wide text-[#71717A] mb-2">
                                          DICTIONARY
                                        </div>
                                        <div className="text-[14px] leading-relaxed text-[#3F3F46]">
                                          {isDefinitionLoading ? (
                                            <div className="flex items-center gap-2 text-[#71717A]">
                                              <Loader2 className="w-4 h-4 animate-spin" />
                                              Looking up...
                                            </div>
                                          ) : definitionError ? (
                                            <div className="text-red-500 font-medium">
                                              {definitionError}
                                            </div>
                                          ) : definition ? (
                                            <div className="[&>p]:mb-2 [&>p:last-child]:mb-0 text-[#3F3F46]">
                                              <ReactMarkdown>{definition.definition}</ReactMarkdown>
                                            </div>
                                          ) : (
                                            "Fetching definition..."
                                          )}
                                        </div>
                                      </div>

                                      {/* Show Context Button - Only shown when context section is not revealed */}
                                      {!showContextSection && bookId && (
                                        <div className="px-5 py-3">
                                          <button
                                            style={{ paddingTop: 8, paddingBottom: 8 }}
                                            onClick={handleShowContext}
                                            className="w-full bg-[#E9D5FF] border-2 border-[#18181B] rounded-md px-4 py-3.5 text-sm font-bold text-[#18181B] hover:bg-[#D8B4FE] transition-colors flex items-center justify-center gap-2"
                                          >
                                            <span>✨</span> See in Story Context
                                          </button>
                                        </div>
                                      )}

                                      {/* Story Context Section (AI Feature) - Only shown after button click */}
                                      {showContextSection && (
                                        <div className="px-5 py-4">
                                          <div
                                            className="bg-[#E9D5FF] border-2 border-[#18181B] rounded p-4"
                                          >
                                            <div className="text-[11px] font-bold uppercase tracking-wide text-[#18181B] mb-2 flex items-center gap-1">
                                              STORY CONTEXT <span className="text-sm">✨</span>
                                            </div>
                                            <div className="text-[13px] leading-relaxed text-[#3F3F46]">
                                              {isContextLoading ? (
                                                <div className="flex items-center gap-2 text-[#71717A]">
                                                  <Loader2 className="w-4 h-4 animate-spin" />
                                                  Analyzing story context...
                                                </div>
                                              ) : contextError ? (
                                                <div className="text-red-600 font-medium">
                                                  {contextError}
                                                </div>
                                              ) : contextUsage ? (
                                                <div className="[&>p]:mb-2 [&>p:last-child]:mb-0 text-[#3F3F46]">
                                                  <ReactMarkdown>{contextUsage.context_usage}</ReactMarkdown>
                                                </div>
                                              ) : (
                                                "Analyzing how this word is used in the story..."
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>,
                          document.body
                        )}

                        {/* Book content with markdown support */}
                        <div
                          ref={bookContentRef}
                          className="prose-book select-text cursor-text"
                          style={{
                            fontFamily: 'Georgia, serif',
                            fontSize: `${fontSize}px`,
                            lineHeight: '1.7'
                          }}
                        >
                          {leftPage?.contentBeforeImage && renderReaderMarkdown(leftPage.contentBeforeImage)}
                          {leftPage?.inlineImage && (
                            <div className="mb-6 flex justify-center">
                              {renderInlineIllustration(leftPage.inlineImage)}
                            </div>
                          )}
                          {leftPage?.contentAfterImage
                            ? renderReaderMarkdown(leftPage.contentAfterImage)
                            : (!leftPage?.inlineImage && renderReaderMarkdown(leftPage?.content || ''))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Central Spine */}
              <div
                className={`absolute left-1/2 top-0 bottom-0 w-10 -ml-5 ${'z-20'} ${brightness === 'day' ? 'bg-gradient-to-r from-[#E5E1D8] via-[#C8C4BB] to-[#E5E1D8]' : 'bg-gradient-to-r from-[#3A342E] via-[#1A140E] to-[#3A342E]'
                  }`}
                style={{
                  boxShadow: brightness === 'day'
                    ? 'inset 0 0 30px rgba(0,0,0,0.25), inset -3px 0 8px rgba(0,0,0,0.15), inset 3px 0 8px rgba(0,0,0,0.15), 0 4px 12px rgba(0,0,0,0.1)'
                    : 'inset 0 0 30px rgba(0,0,0,0.6), inset -3px 0 8px rgba(0,0,0,0.4), inset 3px 0 8px rgba(0,0,0,0.4), 0 4px 12px rgba(0,0,0,0.3)',
                }}
              />

              {/* Right Page */}
              <div
                className={`w-1/2 h-full ${brightness === 'day' ? 'bg-[#FAF8F3]' : 'bg-[#2A2520]'} relative overflow-visible`}
                style={{
                  transformOrigin: 'left center',
                  transform: 'rotateY(3deg)',
                  transformStyle: 'preserve-3d',
                  boxShadow: brightness === 'day'
                    ? 'inset 30px 0 50px -20px rgba(0,0,0,0.15), inset -5px 0 15px -5px rgba(0,0,0,0.08), 8px 12px 24px rgba(0,0,0,0.12)'
                    : 'inset 30px 0 50px -20px rgba(0,0,0,0.4), inset -5px 0 15px -5px rgba(0,0,0,0.25), 8px 12px 24px rgba(0,0,0,0.3)',
                }}
              >
                {/* Paper texture overlay */}
                <div
                  className="absolute inset-0 opacity-30 pointer-events-none"
                  style={{
                    backgroundImage: `url("data:image/svg+xml,%3Csvg width='100' height='100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' /%3E%3C/filter%3E%3Crect width='100' height='100' filter='url(%23noise)' opacity='0.05'/%3E%3C/svg%3E")`,
                  }}
                />

                {/* Right Page Stack Edge */}
                <div
                  className="absolute right-0 top-0 bottom-0 w-4"
                  style={{
                    background: brightness === 'day'
                      ? 'linear-gradient(to left, #D5D1C8 0%, #E0DCD3 20%, #E5E1D8 40%, #EAE6DD 60%, #F0ECE3 80%, #FAF8F3 100%)'
                      : 'linear-gradient(to left, #1A140E 0%, #22181E 20%, #2A1C1E 40%, #32201E 60%, #3A241E 80%, #2A2520 100%)',
                    boxShadow: brightness === 'day'
                      ? 'inset -3px 0 8px rgba(0,0,0,0.15), 0 0 4px rgba(0,0,0,0.1)'
                      : 'inset -3px 0 8px rgba(0,0,0,0.4), 0 0 4px rgba(0,0,0,0.3)',
                  }}
                >
                  {/* Individual page lines */}
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div
                      key={i}
                      className="absolute right-0 w-full"
                      style={{
                        top: `${i * 8 + 2}%`,
                        height: '1px',
                        background: brightness === 'day'
                          ? 'rgba(0,0,0,0.08)'
                          : 'rgba(0,0,0,0.2)',
                      }}
                    />
                  ))}
                </div>

                {/* Bottom Page Stack Edge */}
                <div
                  className="absolute left-0 right-0 bottom-0 h-4"
                  style={{
                    background: brightness === 'day'
                      ? 'linear-gradient(to top, #D5D1C8 0%, #E0DCD3 20%, #E5E1D8 40%, #EAE6DD 60%, #F0ECE3 80%, #FAF8F3 100%)'
                      : 'linear-gradient(to top, #1A140E 0%, #22181E 20%, #2A1C1E 40%, #32201E 60%, #3A241E 80%, #2A2520 100%)',
                    boxShadow: brightness === 'day'
                      ? 'inset 0 -3px 8px rgba(0,0,0,0.15), 0 4px 8px rgba(0,0,0,0.1)'
                      : 'inset 0 -3px 8px rgba(0,0,0,0.4), 0 4px 8px rgba(0,0,0,0.3)',
                  }}
                >
                  {/* Individual page lines */}
                  {Array.from({ length: 16 }).map((_, i) => (
                    <div
                      key={i}
                      className="absolute bottom-0 h-full"
                      style={{
                        left: `${i * 6 + 2}%`,
                        width: '1px',
                        background: brightness === 'day'
                          ? 'rgba(0,0,0,0.08)'
                          : 'rgba(0,0,0,0.2)',
                      }}
                    />
                  ))}
                </div>

                {/* Right Page Content */}
                <AnimatePresence mode="wait" custom={pageDirection}>
                  {isLoadingBook ? (
                    <motion.div
                      key="right-loading"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="relative h-full p-12 pr-16 flex flex-col items-center justify-center"
                    >
                      <div className={`w-32 h-32 rounded-lg flex items-center justify-center border-4 border-dashed ${brightness === 'day' ? 'border-[#D5D1C8] bg-[#FAF8F3]' : 'border-[#3A342E] bg-[#2A2520]'}`}>
                        <Sparkles className={`w-8 h-8 animate-pulse ${brightness === 'day' ? 'text-[#A1A1AA]' : 'text-[#78716C]'}`} />
                      </div>
                      <p className={`mt-4 text-sm ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#78716C]'}`}>
                        Loading content...
                      </p>
                    </motion.div>
                  ) : rightPage ? (
                    <motion.div
                      key={`right-${currentSpread}`}
                      custom={pageDirection}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="relative h-full p-12 pr-16 flex flex-col"
                    >
                      <div className="flex items-center justify-between mb-6">
                        <span className={`text-xs ${brightness === 'day' ? 'text-[#A1A1AA]' : 'text-[#78716C]'}`}></span>
                        <span className={`text-xs ${brightness === 'day' ? 'text-[#A1A1AA]' : 'text-[#78716C]'}`}>
                          Pg. {rightPage.pageNumber}
                        </span>
                      </div>

                      <div className={`flex-1 overflow-hidden pr-4 relative ${brightness === 'day' ? 'text-[#3F3F46]' : 'text-[#D6D3D1]'}`}>
                        <div
                          className="font-serif"
                          style={{
                            fontSize: `${fontSize}px`,
                            lineHeight: '1.7'
                          }}
                        >
                          {rightPage?.contentBeforeImage && renderReaderMarkdown(rightPage.contentBeforeImage)}
                          {rightPage?.inlineImage && (
                            <div className="mb-6 flex justify-center">
                              {renderInlineIllustration(rightPage.inlineImage)}
                            </div>
                          )}
                          {rightPage?.contentAfterImage
                            ? renderReaderMarkdown(rightPage.contentAfterImage)
                            : (!rightPage?.inlineImage && renderReaderMarkdown(rightPage?.content || ''))}
                        </div>
                      </div>
                    </motion.div>
                  ) : (
                    /* No right page - show end of book or decorative pattern */
                    <motion.div
                      key="right-empty"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="relative h-full p-12 pr-16 flex flex-col items-center justify-center"
                    >
                      <div className={`flex flex-col items-center justify-center p-8 rounded-lg ${brightness === 'day' ? 'bg-[#FAF8F3]' : 'bg-[#2A2520]'}`}>
                        <BookOpen className={`w-12 h-12 mb-4 ${brightness === 'day' ? 'text-[#D5D1C8]' : 'text-[#3A342E]'}`} />
                        <p className={`text-center font-serif italic ${brightness === 'day' ? 'text-[#A1A1AA]' : 'text-[#57534E]'}`}>
                          {currentSpread === totalSpreads - 1 ? 'The End' : ''}
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Page Navigation Buttons */}
      <CozyReaderNavigation
        brightness={brightness}
        debateModeOpen={debateModeOpen}
        goToPreviousPage={goToPreviousPage}
        goToNextPage={goToNextPage}
        currentSpread={currentSpread}
        totalSpreads={totalSpreads}
      />

      {/* Debate Mode Sidebar */}
      <CozyReaderChat
        brightness={brightness}
        debateModeOpen={debateModeOpen}
        setDebateModeOpen={setDebateModeOpen}
        chatReady={chatReady}
        debateMessages={debateMessages}
        isDebateLoading={isDebateLoading}
        streamingText={streamingText}
        activeBadge={activeBadge}
        inputMessage={inputMessage}
        setInputMessage={setInputMessage}
        handleSendMessage={handleSendMessage}
      />

      {/* Music Player Sidebar */}
      <CozyReaderAudioPlayer
        brightness={brightness}
        playerOpen={playerOpen}
        setPlayerOpen={setPlayerOpen}
        coverImage={coverImage}
        bookTitle={bookTitle}
        leftPage={leftPage}
        isPlaying={isPlaying}
        isPaused={isPaused}
        progressRatio={progressRatio}
        isAudioLoading={isAudioLoading}
        currentPart={currentPart}
        audioReady={audioReady}
        audioCapability={audioCapability}
        audioManifest={audioManifest}
        currentSpread={currentSpread}
        totalSpreads={totalSpreads}
        goToPreviousPage={goToPreviousPage}
        goToNextPage={goToNextPage}
        handleAudioToggle={handleAudioToggle}
        showSpeedMenu={showSpeedMenu}
        setShowSpeedMenu={setShowSpeedMenu}
        playbackSpeed={playbackSpeed}
        setPlaybackSpeed={setPlaybackSpeed}
        showChapterList={showChapterList}
        setShowChapterList={setShowChapterList}
        spreads={spreads}
        stopPlayback={stopPlayback}
        setCurrentSpread={setCurrentSpread}
      />
    </div>
  );
}
