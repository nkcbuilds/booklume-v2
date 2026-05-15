import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, ZoomOut, ZoomIn, Languages, Check, Moon, Sun } from 'lucide-react';

interface CozyReaderToolbarProps {
  brightness: 'day' | 'night';
  onBack: () => void;
  onUpgradeAccount: () => void;
  isAnonymous: boolean;
  bookId?: string;
  fontSize: number;
  handleZoomOut: () => void;
  handleZoomIn: () => void;
  showLanguageMenu: boolean;
  setShowLanguageMenu: (show: boolean) => void;
  isTranslating: boolean;
  translationStatus: any;
  selectedLanguage: string;
  handleLanguageSelect: (language: string, code: string) => void;
  languages: Array<{ code: string; name: string; flag: string }>;
  setBrightness: (brightness: 'day' | 'night') => void;
}

export function CozyReaderToolbar({
  brightness,
  onBack,
  onUpgradeAccount,
  isAnonymous,
  bookId,
  fontSize,
  handleZoomOut,
  handleZoomIn,
  showLanguageMenu,
  setShowLanguageMenu,
  isTranslating,
  translationStatus,
  selectedLanguage,
  handleLanguageSelect,
  languages,
  setBrightness,
}: CozyReaderToolbarProps) {
  return (
    <motion.div
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      className={`fixed top-0 left-0 right-0 ${brightness === 'day' ? 'bg-[#F5F2E9]/95' : 'bg-[#2C2416]/95'} backdrop-blur-sm border-b ${brightness === 'day' ? 'border-[#E5E1D8]' : 'border-[#52443A]'} z-10`}
    >
      <div className="max-w-[1800px] mx-auto px-8 py-4 flex items-center justify-between">
        <button
          onClick={onBack}
          className={`flex items-center gap-2 px-4 py-2 ${brightness === 'day' ? 'text-[#52525B] hover:text-[#18181B]' : 'text-[#A8A29E] hover:text-white'} transition-colors font-medium rounded-lg ${brightness === 'day' ? 'hover:bg-[#E5E1D8]' : 'hover:bg-[#52443A]'}`}
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Home
        </button>

        <div className="flex items-center gap-6">
          {isAnonymous && bookId && (
            <button
              onClick={onUpgradeAccount}
              className="px-4 py-2 rounded-full bg-[#FDE047] border-4 border-[#18181B] text-[#18181B] text-sm font-black shadow-[4px_4px_0px_0px_#18181B] transition-all duration-200 hover:shadow-[6px_6px_0px_0px_#18181B] hover:translate-x-[-2px] hover:translate-y-[-2px]"
            >
              Save Library
            </button>
          )}

          <button
            onClick={handleZoomOut}
            disabled={fontSize <= 10}
            aria-label="Zoom out"
            title="Zoom out"
            type="button"
            className={`p-2 ${brightness === 'day' ? 'hover:bg-[#E5E1D8]' : 'hover:bg-[#52443A]'} rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed`}
          >
            <ZoomOut className={`w-5 h-5 ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`} />
          </button>

          <div className="relative">
            <button
              onClick={() => setShowLanguageMenu(!showLanguageMenu)}
              aria-label="Select language"
              aria-haspopup="menu"
              aria-expanded={showLanguageMenu && !isTranslating}
              title="Select language"
              type="button"
              className={`p-2 ${brightness === 'day' ? 'hover:bg-[#E5E1D8]' : 'hover:bg-[#52443A]'} rounded-lg transition-colors ${showLanguageMenu && !isTranslating ? 'bg-[#FDE047]' : ''}`}
            >
              {isTranslating ? (
                <div className="relative w-5 h-5">
                  <svg
                    className="w-5 h-5"
                    viewBox="0 0 24 24"
                    style={{ animation: 'spin 1s linear infinite' }}
                  >
                    <style>
                      {`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}
                    </style>
                    <circle cx="12" cy="12" r="10" stroke={brightness === 'day' ? '#D4D4D8' : '#52443A'} strokeWidth="2.5" fill="none" />
                    <circle cx="12" cy="12" r="10" stroke="#A855F7" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeDasharray="31.4 62.8" />
                  </svg>
                </div>
              ) : (
                <Languages className={`w-5 h-5 ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`} />
              )}
            </button>

            <AnimatePresence>
              {showLanguageMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                  className={`absolute top-12 right-0 w-72 ${brightness === 'day' ? 'bg-white' : 'bg-[#2A2520]'} border-[3px] border-[#18181B] rounded-lg shadow-[6px_6px_0px_0px_#18181B] z-50`}
                >
                  <div className={`px-4 py-3 border-b-2 ${brightness === 'day' ? 'border-[#E5E5E5]' : 'border-[#52443A]'}`}>
                    <div className={`text-[10px] font-bold uppercase tracking-wide ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'} mb-1`}>
                      TRANSLATE TO
                    </div>
                    <div className={`text-xs ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#D6D3D1]'}`}>
                      Current: {selectedLanguage}
                    </div>
                    {isTranslating && translationStatus && (
                      <div className="mt-2">
                        <div className={`text-[10px] font-semibold ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'} mb-1`}>
                          Translating: {translationStatus.translated_pages}/{translationStatus.total_pages} pages
                        </div>
                        <div className={`h-1.5 rounded-full overflow-hidden ${brightness === 'day' ? 'bg-[#E5E5E5]' : 'bg-[#52443A]'}`}>
                          <div
                            className="h-full bg-[#FDE047] transition-all duration-300"
                            style={{ width: `${translationStatus.total_pages > 0 ? (translationStatus.translated_pages / translationStatus.total_pages) * 100 : 0}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto custom-scrollbar">
                    <style>{`
                      .custom-scrollbar::-webkit-scrollbar { width: 8px; }
                      .custom-scrollbar::-webkit-scrollbar-track { background: ${brightness === 'day' ? '#F4F4F5' : '#2A2520'}; border-radius: 0px; }
                      .custom-scrollbar::-webkit-scrollbar-thumb { background: ${brightness === 'day' ? '#D4D4D8' : '#52443A'}; border-radius: 4px; border: 2px solid ${brightness === 'day' ? '#F4F4F5' : '#2A2520'}; }
                      .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: ${brightness === 'day' ? '#A1A1AA' : '#78716C'}; }
                    `}</style>
                    {languages.map((lang) => (
                      <button
                        key={lang.code}
                        onClick={() => handleLanguageSelect(lang.name, lang.code)}
                        className={`w-full flex items-center justify-between gap-3 px-4 py-3 transition-colors ${selectedLanguage === lang.name
                          ? 'bg-[#FDE047]'
                          : brightness === 'day' ? 'hover:bg-[#E5E1D8]' : 'hover:bg-[#52443A]'
                          }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">{lang.flag}</span>
                          <span className={`text-sm font-semibold ${brightness === 'day' ? 'text-[#18181B]' : 'text-[#E7E5E4]'}`}>
                            {lang.name}
                          </span>
                        </div>
                        {selectedLanguage === lang.name && (
                          <Check className="w-4 h-4 text-[#18181B]" strokeWidth={3} />
                        )}
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            onClick={handleZoomIn}
            disabled={fontSize >= 24}
            aria-label="Zoom in"
            title="Zoom in"
            type="button"
            className={`p-2 ${brightness === 'day' ? 'hover:bg-[#E5E1D8]' : 'hover:bg-[#52443A]'} rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed`}
          >
            <ZoomIn className={`w-5 h-5 ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`} />
          </button>

          <div className={`w-px h-6 ${brightness === 'day' ? 'bg-[#E5E1D8]' : 'bg-[#52443A]'}`} />

          <button
            onClick={() => setBrightness(brightness === 'day' ? 'night' : 'day')}
            aria-label={brightness === 'day' ? 'Switch to night mode' : 'Switch to day mode'}
            title={brightness === 'day' ? 'Switch to night mode' : 'Switch to day mode'}
            type="button"
            className={`p-2 ${brightness === 'day' ? 'hover:bg-[#E5E1D8]' : 'hover:bg-[#52443A]'} rounded-lg transition-colors`}
          >
            {brightness === 'day' ? (
              <Moon className="w-5 h-5 text-[#71717A]" />
            ) : (
              <Sun className="w-5 h-5 text-[#FDE047]" />
            )}
          </button>
        </div>
      </div>
    </motion.div>
  );
}
