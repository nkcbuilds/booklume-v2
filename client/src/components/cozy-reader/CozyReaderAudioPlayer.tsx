import { motion, AnimatePresence } from 'motion/react';
import { Music, X, Play, Pause, SkipBack, SkipForward, Check } from 'lucide-react';
import { AuthenticatedImage } from '../AuthenticatedImage';

interface CozyReaderAudioPlayerProps {
  brightness: 'day' | 'night';
  playerOpen: boolean;
  setPlayerOpen: (open: boolean) => void;
  coverImage: string;
  bookTitle?: string;
  leftPage: any;
  isPlaying: boolean;
  isPaused: boolean;
  progressRatio: number;
  isAudioLoading: boolean;
  currentPart: any;
  audioReady: boolean;
  audioCapability: string | null;
  audioManifest: any[];
  currentSpread: number;
  totalSpreads: number;
  goToPreviousPage: () => void;
  goToNextPage: () => void;
  handleAudioToggle: () => void;
  showSpeedMenu: boolean;
  setShowSpeedMenu: (show: boolean) => void;
  playbackSpeed: number;
  setPlaybackSpeed: (speed: number) => void;
  showChapterList: boolean;
  setShowChapterList: (show: boolean) => void;
  spreads: any[];
  stopPlayback: () => void;
  setCurrentSpread: (index: number) => void;
}

export function CozyReaderAudioPlayer({
  brightness,
  playerOpen,
  setPlayerOpen,
  coverImage,
  bookTitle,
  leftPage,
  isPlaying,
  isPaused,
  progressRatio,
  isAudioLoading,
  currentPart,
  audioReady,
  audioCapability,
  audioManifest,
  currentSpread,
  totalSpreads,
  goToPreviousPage,
  goToNextPage,
  handleAudioToggle,
  showSpeedMenu,
  setShowSpeedMenu,
  playbackSpeed,
  setPlaybackSpeed,
  showChapterList,
  setShowChapterList,
  spreads,
  stopPlayback,
  setCurrentSpread,
}: CozyReaderAudioPlayerProps) {
  return (
    <>
      {!playerOpen && (
        <motion.button
          initial={{ x: -100, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ delay: 0.5 }}
          onClick={() => setPlayerOpen(true)}
          className={`fixed left-0 top-1/2 -translate-y-1/2 py-6 px-4 rounded-r-xl border-4 border-l-0 border-[#18181B] shadow-[6px_6px_0px_0px_#000000] hover:shadow-[8px_8px_0px_0px_#000000] hover:translate-x-[2px] transition-all duration-200 z-50 flex flex-col items-center gap-2 bg-[#A78BFA] text-[#18181B]`}
        >
          <Music className="w-6 h-6" strokeWidth={3} />
          <div
            className="text-xs font-black uppercase tracking-wider"
            style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
          >
            Player
          </div>
        </motion.button>
      )}

      <AnimatePresence>
        {playerOpen && (
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className={`fixed left-0 top-0 bottom-0 w-[380px] ${brightness === 'day' ? 'bg-[#18181B]' : 'bg-[#1A140E]'} border-r-4 border-[#18181B] shadow-[8px_0px_0px_0px_#18181B] z-50 flex flex-col`}
          >
            <div className="px-6 py-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#A78BFA] flex items-center justify-center">
                  <Music className="w-5 h-5 text-[#18181B]" strokeWidth={3} />
                </div>
                <div>
                  <h3 className="text-xl font-black text-white">NOW READING</h3>
                  <p className="text-xs font-bold text-[#A8A29E]">Audio Book Player</p>
                </div>
              </div>
              <button
                onClick={() => setPlayerOpen(false)}
                className="w-10 h-10 rounded-lg border-3 border-[#52443A] bg-[#2A2520] hover:bg-[#3A342E] transition-colors flex items-center justify-center shadow-[3px_3px_0px_0px_rgba(0,0,0,0.5)] hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:translate-x-[-1px] hover:translate-y-[-1px]"
              >
                <X className="w-5 h-5 text-white" strokeWidth={3} />
              </button>
            </div>

            <div className="px-6 pb-6 flex-1 flex flex-col">
              <div className="relative w-full aspect-square rounded-2xl overflow-hidden border-4 border-[#52443A] shadow-[8px_8px_0px_0px_rgba(168,162,158,0.3)]">
                <AuthenticatedImage
                  src={coverImage}
                  alt="Book Cover"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                <div className="absolute bottom-0 left-0 right-0 p-6">
                  <h2 className="text-2xl font-black text-white mb-1" style={{ fontFamily: 'Georgia, serif' }}>
                    {bookTitle || 'Your Book'}
                  </h2>
                  <p className="text-sm font-semibold text-[#A8A29E]">
                    {leftPage ? `Page ${leftPage.pageNumber}` : ''}
                  </p>
                </div>

                {isPlaying && !isPaused && (
                  <div className="absolute top-4 right-4">
                    <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#22C55E] border-2 border-[#18181B]">
                      <motion.div
                        className="w-1 h-3 bg-[#18181B] rounded-full"
                        animate={{ scaleY: [1, 1.5, 0.8, 1.2, 1] }}
                        transition={{ repeat: Infinity, duration: 0.8 }}
                      />
                      <motion.div
                        className="w-1 h-3 bg-[#18181B] rounded-full"
                        animate={{ scaleY: [1.2, 0.8, 1.5, 1, 1.2] }}
                        transition={{ repeat: Infinity, duration: 0.8, delay: 0.1 }}
                      />
                      <motion.div
                        className="w-1 h-3 bg-[#18181B] rounded-full"
                        animate={{ scaleY: [0.8, 1.2, 1, 1.5, 0.8] }}
                        transition={{ repeat: Infinity, duration: 0.8, delay: 0.2 }}
                      />
                      <span className="text-xs font-black text-[#18181B] ml-1">LIVE</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-6 px-2">
                <div className="relative h-2 bg-[#2A2520] rounded-full border-2 border-[#52443A] overflow-hidden">
                  <motion.div
                    className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-[#A78BFA] to-[#C4B5FD] rounded-full"
                    initial={{ width: '0%' }}
                    animate={{ width: `${Math.max(progressRatio * 100, isAudioLoading ? 8 : 0)}%` }}
                    transition={{ duration: 0.4, ease: 'easeOut' }}
                  />
                </div>
                <div className="flex items-center justify-between mt-2">
                  <span className="text-xs font-bold text-[#A8A29E]">
                    {isAudioLoading
                      ? 'Preparing audio...'
                      : isPlaying
                        ? `Speaking as ${currentPart?.speaker_label || 'Narrator'}`
                        : !audioReady
                          ? 'Audio warming up'
                          : audioCapability === 'starter_ready'
                            ? 'Starter ready'
                            : audioCapability === 'partial'
                              ? 'More audio generating'
                              : audioManifest.length > 0
                                ? 'Audiobook ready'
                                : 'Not Started'}
                  </span>
                  <span className="text-xs font-bold text-[#A8A29E]">
                    {currentPart ? `Page ${currentPart.page_number}` : totalSpreads === 0 ? 'Loading...' : `Spread ${currentSpread + 1} of ${totalSpreads}`}
                  </span>
                </div>
              </div>

              <div className="mt-8">
                <div className="flex items-center justify-center gap-4">
                  <button
                    onClick={goToPreviousPage}
                    disabled={currentSpread === 0}
                    className="w-12 h-12 rounded-full bg-[#2A2520] border-3 border-[#52443A] hover:border-[#A78BFA] hover:bg-[#3A342E] transition-all flex items-center justify-center shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.5)] hover:translate-x-[-2px] hover:translate-y-[-2px] disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0"
                  >
                    <SkipBack className="w-5 h-5 text-white" strokeWidth={2.5} />
                  </button>

                  <button
                    onClick={handleAudioToggle}
                    disabled={!audioReady}
                    className="w-16 h-16 rounded-full bg-[#A78BFA] border-4 border-[#18181B] hover:bg-[#C4B5FD] hover:scale-110 transition-all flex items-center justify-center shadow-[6px_6px_0px_0px_#000000] hover:shadow-[8px_8px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px]"
                  >
                    {isPlaying ? (
                      isPaused ? (
                        <Play className="w-7 h-7 text-[#18181B] ml-1" strokeWidth={3} fill="#18181B" />
                      ) : (
                        <Pause className="w-7 h-7 text-[#18181B]" strokeWidth={3} fill="#18181B" />
                      )
                    ) : (
                      <Play className="w-7 h-7 text-[#18181B] ml-1" strokeWidth={3} fill="#18181B" />
                    )}
                  </button>

                  <button
                    onClick={goToNextPage}
                    disabled={totalSpreads === 0 || currentSpread === totalSpreads - 1}
                    className="w-12 h-12 rounded-full bg-[#2A2520] border-3 border-[#52443A] hover:border-[#A78BFA] hover:bg-[#3A342E] transition-all flex items-center justify-center shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.5)] hover:translate-x-[-2px] hover:translate-y-[-2px] disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0"
                  >
                    <SkipForward className="w-5 h-5 text-white" strokeWidth={2.5} />
                  </button>
                </div>
              </div>

              <div className="mt-auto pt-6 border-t-2 border-[#52443A] space-y-3">
                <div className="relative">
                  <button
                    onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-lg border-3 border-[#52443A] bg-[#2A2520] hover:bg-[#3A342E] transition-all text-white font-bold text-sm shadow-[3px_3px_0px_0px_rgba(0,0,0,0.5)] hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:translate-x-[-1px] hover:translate-y-[-1px]"
                  >
                    <span className="text-[#A8A29E]">SPEED:</span>
                    <span className="text-white">{playbackSpeed}x</span>
                  </button>

                  <AnimatePresence>
                    {showSpeedMenu && (
                      <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className="absolute bottom-full left-0 right-0 mb-2 bg-[#2A2520] border-3 border-[#52443A] rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] overflow-hidden z-50"
                      >
                        {[0.5, 0.75, 0.9, 1.0, 1.25, 1.5, 1.75, 2.0].map((speed) => (
                          <button
                            key={speed}
                            onClick={() => {
                              setPlaybackSpeed(speed);
                              setShowSpeedMenu(false);
                            }}
                            className={`w-full px-4 py-3 text-left font-bold text-sm transition-all ${playbackSpeed === speed
                              ? 'bg-[#A78BFA] text-[#18181B]'
                              : 'text-white hover:bg-[#3A342E]'
                              }`}
                          >
                            <div className="flex items-center justify-between">
                              <span>{speed}x</span>
                              {playbackSpeed === speed && (
                                <Check className="w-4 h-4" strokeWidth={3} />
                              )}
                            </div>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="relative">
                  <button
                    onClick={() => setShowChapterList(!showChapterList)}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-lg border-3 border-[#52443A] bg-[#2A2520] hover:bg-[#3A342E] transition-all text-white font-bold text-sm shadow-[3px_3px_0px_0px_rgba(0,0,0,0.5)] hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:translate-x-[-1px] hover:translate-y-[-1px]"
                  >
                    <span className="text-[#A8A29E]">SPREADS</span>
                    <span className="text-white">{totalSpreads === 0 ? '0/0' : `${currentSpread + 1}/${totalSpreads}`}</span>
                  </button>

                  <AnimatePresence>
                    {showChapterList && (
                      <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className="absolute bottom-full left-0 right-0 mb-2 bg-[#2A2520] border-3 border-[#52443A] rounded-lg shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] overflow-hidden z-50 max-h-[400px] overflow-y-auto"
                      >
                        {spreads.map((spread, index) => (
                          <button
                            key={index}
                            onClick={() => {
                              stopPlayback();
                              setCurrentSpread(index);
                              setShowChapterList(false);
                            }}
                            className={`w-full px-4 py-3 text-left transition-all border-b border-[#52443A] last:border-b-0 ${currentSpread === index
                              ? 'bg-[#A78BFA] text-[#18181B]'
                              : 'text-white hover:bg-[#3A342E]'
                              }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-black uppercase tracking-wide">
                                SPREAD {index + 1}
                              </span>
                              {currentSpread === index && (
                                <Check className="w-4 h-4" strokeWidth={3} />
                              )}
                            </div>
                            <div className="text-xs font-semibold line-clamp-1" style={{ fontFamily: 'Georgia, serif' }}>
                              Pages {spread.leftPage?.pageNumber || '-'} - {spread.rightPage?.pageNumber || '-'}
                            </div>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
