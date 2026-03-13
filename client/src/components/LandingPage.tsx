import React from 'react';
import { motion } from 'motion/react';
import { BookOpen } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useAuth } from '../contexts/AuthContext';

interface LandingPageProps {
  onSelectCozy: () => void;
  onViewProfile: () => void;
}

export default function LandingPage({ onSelectCozy, onViewProfile }: LandingPageProps) {
  const { darkMode, playSound } = useSettings();
  const { user, isAnonymous } = useAuth();
  const profileLabel = isAnonymous ? 'Guest Profile' : 'My Profile';
  const sessionLabel = isAnonymous ? 'Guest session is live' : 'Your library is synced';
  const initialsSource = user?.displayName || user?.email || 'Guest Reader';
  const initials = initialsSource
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'GR';

  return (
    <div className={`min-h-screen flex flex-col items-center justify-center p-8 relative ${darkMode ? 'bg-[#2C2416]' : 'bg-[#FDFCF6]'}`}>
      {/* Header */}
      <motion.div
        initial={{ y: -50, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.2 }}
        className="absolute top-12 text-center"
      >
        <h1 className={`text-7xl font-black tracking-tight mb-2 ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>
          BookLume
        </h1>
        <p className={`text-xl font-bold ${darkMode ? 'text-[#94A3B8]' : 'text-[#52525B]'}`}>
          AI-Powered Reading & Storytelling
        </p>
        <p className={`mt-3 inline-flex rounded-full px-4 py-2 text-sm font-black ${darkMode ? 'bg-[#3A342E] text-[#FDE047]' : 'bg-[#FFF3BF] text-[#18181B]'}`}>
          {sessionLabel}
        </p>
      </motion.div>

      {/* Profile Button - Top Left */}
      <motion.button
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.5 }}
        onClick={() => {
          playSound('click');
          onViewProfile();
        }}
        className={`absolute top-8 left-8 flex items-center gap-3 px-4 py-2 rounded-full font-bold shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 ${darkMode
          ? 'bg-[#2A2520] border-4 border-[#A8A29E] text-[#E7E5E4]'
          : 'bg-white border-4 border-[#18181B] text-[#18181B]'
          }`}
      >
        <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-black ${darkMode
          ? 'bg-[#FDE047] border-3 border-[#A8A29E] text-[#18181B]'
          : 'bg-[#FDE047] border-3 border-[#18181B] text-[#18181B]'
          }`}>
          {initials}
        </div>
        <span className="pr-2">{profileLabel}</span>
      </motion.button>

      {/* Main Card Container */}
      <div className="w-full max-w-3xl mt-20">
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.7, delay: 0.4 }}
          whileHover={{ y: -8 }}
          className="group"
        >
          <div className={`rounded-3xl p-12 shadow-[12px_12px_0px_0px_#000000] hover:shadow-[16px_16px_0px_0px_#000000] transition-all duration-300 min-h-[500px] flex flex-col justify-between ${darkMode
            ? 'bg-[#2A2520] border-[6px] border-[#A8A29E]'
            : 'bg-white border-[6px] border-[#18181B]'
            }`}>
            <div>
              <div className={`w-20 h-20 rounded-2xl flex items-center justify-center mb-6 group-hover:rotate-12 transition-transform duration-300 ${darkMode
                ? 'bg-[#FDE047] border-4 border-[#A8A29E] text-[#18181B]'
                : 'bg-[#FDE047] border-4 border-[#18181B] text-[#18181B]'
                }`}>
                <BookOpen className="w-10 h-10" strokeWidth={3} />
              </div>

              <h2 className={`text-5xl font-black mb-4 leading-tight ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>
                UPLOAD<br />YOUR BOOK
              </h2>

              <p className={`text-lg font-semibold leading-relaxed ${darkMode ? 'text-[#D6D3D1]' : 'text-[#52525B]'}`}>
                Upload a story, open it in your library, and jump straight into the reading experience.
                This project now stays fully focused on books and their content.
              </p>
            </div>

            <button
              onClick={() => {
                playSound('click');
                onSelectCozy();
              }}
              className={`w-full rounded-2xl py-5 px-8 text-2xl font-black hover:translate-x-1 hover:translate-y-1 shadow-[6px_6px_0px_0px_#000000] hover:shadow-[8px_8px_0px_0px_#000000] transition-all duration-200 ${darkMode
                ? 'bg-[#FDE047] border-4 border-[#A8A29E] text-[#18181B]'
                : 'bg-[#FDE047] border-4 border-[#18181B] text-[#18181B]'
                }`}
            >
              START READING
            </button>
          </div>
        </motion.div>
      </div>

      <motion.p
        initial={{ y: 50, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.8 }}
        className="mt-16 text-center text-lg font-bold text-[#71717A]"
      >
        Upload, organize, and read your books in one focused flow
      </motion.p>
    </div>
  );
}
