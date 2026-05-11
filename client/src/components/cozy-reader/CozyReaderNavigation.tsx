import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CozyReaderNavigationProps {
  brightness: 'day' | 'night';
  debateModeOpen: boolean;
  goToPreviousPage: () => void;
  goToNextPage: () => void;
  currentSpread: number;
  totalSpreads: number;
}

export function CozyReaderNavigation({
  brightness,
  debateModeOpen,
  goToPreviousPage,
  goToNextPage,
  currentSpread,
  totalSpreads,
}: CozyReaderNavigationProps) {
  return (
    <motion.div
      animate={{
        x: debateModeOpen ? -240 : 0
      }}
      transition={{ type: 'spring', damping: 25, stiffness: 200 }}
      className="fixed bottom-10 left-0 right-0 flex items-center justify-center gap-4 z-50 pointer-events-none"
    >
      <button
        onClick={goToPreviousPage}
        disabled={currentSpread === 0}
        aria-label="Previous page"
        title="Previous page"
        type="button"
        className={`pointer-events-auto p-3 rounded-lg border-4 border-[#18181B] shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0 disabled:hover:shadow-[4px_4px_0px_0px_#000000] ${brightness === 'day'
          ? 'bg-white text-[#18181B]'
          : 'bg-[#2A2520] border-[#A8A29E] text-[#E7E5E4]'
          }`}
      >
        <ChevronLeft className="w-5 h-5" strokeWidth={3} />
      </button>

      <span className={`text-sm font-medium px-4 ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#A8A29E]'}`}>
        {totalSpreads > 0 ? `${currentSpread + 1} / ${totalSpreads}` : '...'}
      </span>

      <button
        onClick={goToNextPage}
        disabled={currentSpread >= totalSpreads - 1}
        aria-label="Next page"
        title="Next page"
        type="button"
        className={`pointer-events-auto p-3 rounded-lg border-4 border-[#18181B] shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0 disabled:hover:shadow-[4px_4px_0px_0px_#000000] ${brightness === 'day'
          ? 'bg-white text-[#18181B]'
          : 'bg-[#2A2520] border-[#A8A29E] text-[#E7E5E4]'
          }`}
      >
        <ChevronRight className="w-5 h-5" strokeWidth={3} />
      </button>
    </motion.div>
  );
}
