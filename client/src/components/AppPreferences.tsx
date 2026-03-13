import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Save, Moon, Volume2, BookOpen, Palette, CheckCircle } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';

interface AppPreferencesProps {
  onBack: () => void;
}

export default function AppPreferences({ onBack }: AppPreferencesProps) {
  const {
    fontSize,
    darkMode,
    autoSave,
    soundEffects,
    pageAnimation,
    readingGoal,
    notifications,
    aiSuggestions,
    setFontSize,
    setDarkMode,
    setAutoSave,
    setSoundEffects,
    setPageAnimation,
    setReadingGoal,
    setNotifications,
    setAiSuggestions,
    playSound,
  } = useSettings();

  const [saved, setSaved] = useState(false);

  const handleSavePreferences = () => {
    playSound('success');
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const handleToggle = (currentValue: boolean, setter: (value: boolean) => void) => {
    playSound('toggle');
    setter(!currentValue);
  };

  return (
    <div className={`min-h-screen p-8 ${darkMode ? 'bg-[#2C2416]' : 'bg-[#FDFCF6]'}`}>
      {/* Header */}
      <motion.div
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="max-w-4xl mx-auto mb-8"
      >
        <button
          onClick={() => {
            playSound('click');
            onBack();
          }}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg font-bold hover:translate-x-1 hover:translate-y-1 shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] transition-all duration-200 mb-6 ${
            darkMode
              ? 'bg-[#2A2520] border-4 border-[#A8A29E] text-[#E7E5E4]'
              : 'bg-white border-4 border-[#18181B] text-[#18181B]'
          }`}
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Profile
        </button>

        <h1 className={`text-6xl font-black mb-2 ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>App Preferences</h1>
        <p className={`text-xl font-bold ${darkMode ? 'text-[#94A3B8]' : 'text-[#52525B]'}`}>
          Customize your reading experience
        </p>
      </motion.div>

      {/* Success Message */}
      {saved && (
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
          className="max-w-4xl mx-auto mb-6"
        >
          <div className={`rounded-xl p-4 shadow-[4px_4px_0px_0px_#000000] flex items-center gap-3 ${
            darkMode
              ? 'bg-[#34D399] border-4 border-[#A1A1AA]'
              : 'bg-[#A7F3D0] border-4 border-[#18181B]'
          }`}>
            <CheckCircle className="w-6 h-6 text-[#18181B]" strokeWidth={3} />
            <p className="text-lg font-black text-[#18181B]">Preferences saved successfully!</p>
          </div>
        </motion.div>
      )}

      <div className="max-w-4xl mx-auto space-y-8">
        {/* Reading Settings */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className={`rounded-2xl shadow-[8px_8px_0px_0px_#000000] overflow-hidden ${
            darkMode
              ? 'bg-[#27272A] border-4 border-[#A1A1AA]'
              : 'bg-white border-4 border-[#18181B]'
          }`}
        >
          <div className={`p-6 flex items-center gap-4 ${
            darkMode
              ? 'bg-[#3B82F6] border-b-4 border-[#A1A1AA]'
              : 'bg-[#BAE6FD] border-b-4 border-[#18181B]'
          }`}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
              darkMode
                ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                : 'bg-white border-3 border-[#18181B]'
            }`}>
              <BookOpen className={`w-6 h-6 ${darkMode ? 'text-white' : 'text-[#18181B]'}`} strokeWidth={3} />
            </div>
            <div>
              <h2 className={`text-3xl font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Reading Settings</h2>
              <p className={`text-base font-semibold mt-1 ${darkMode ? 'text-[#E4E4E7]' : 'text-[#52525B]'}`}>
                Adjust how you read your books
              </p>
            </div>
          </div>

          <div className="p-8 space-y-6">
            {/* Font Size */}
            <div>
              <label className={`block text-sm font-bold mb-3 uppercase tracking-wide ${
                darkMode ? 'text-[#A1A1AA]' : 'text-[#52525B]'
              }`}>
                Font Size
              </label>
              <div className="grid grid-cols-3 gap-4">
                {['small', 'medium', 'large'].map((size) => (
                  <button
                    key={size}
                    onClick={() => {
                      playSound('click');
                      setFontSize(size);
                    }}
                    className={`py-4 px-6 text-lg font-black rounded-xl transition-all shadow-[4px_4px_0px_0px_#000000] ${
                      fontSize === size
                        ? darkMode
                          ? 'bg-[#FACC15] border-4 border-[#E4E4E7] text-[#18181B]'
                          : 'bg-[#FDE047] border-4 border-[#18181B] text-[#18181B]'
                        : darkMode
                        ? 'bg-[#3F3F46] border-4 border-[#71717A] text-[#E4E4E7] hover:border-[#A1A1AA]'
                        : 'bg-white border-4 border-[#18181B] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px]'
                    }`}
                  >
                    {size.charAt(0).toUpperCase() + size.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            {/* Reading Goal */}
            <div>
              <label className={`block text-sm font-bold mb-3 uppercase tracking-wide ${
                darkMode ? 'text-[#A1A1AA]' : 'text-[#52525B]'
              }`}>
                Daily Reading Goal (minutes)
              </label>
              <input
                type="number"
                value={readingGoal}
                onChange={(e) => setReadingGoal(e.target.value)}
                min="5"
                max="180"
                className={`w-full px-6 py-4 text-xl font-semibold rounded-xl focus:outline-none shadow-[4px_4px_0px_0px_#000000] focus:shadow-[2px_2px_0px_0px_#000000] focus:translate-x-[2px] focus:translate-y-[2px] transition-all ${
                  darkMode
                    ? 'bg-[#3F3F46] border-3 border-[#71717A] text-[#E4E4E7] focus:border-[#A1A1AA]'
                    : 'bg-white border-3 border-[#18181B] text-[#18181B]'
                }`}
              />
            </div>

            {/* Page Animations Toggle */}
            <div className={`flex items-center justify-between rounded-xl p-5 ${
              darkMode
                ? 'bg-[#3F3F46] border-3 border-[#71717A]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B]'
            }`}>
              <div>
                <p className={`text-lg font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Page Turn Animations</p>
                <p className={`text-sm font-semibold mt-1 ${darkMode ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                  Smooth page transitions in Cozy Mode
                </p>
              </div>
              <button
                onClick={() => handleToggle(pageAnimation, setPageAnimation)}
                className={`relative w-16 h-8 rounded-full transition-all ${
                  pageAnimation 
                    ? darkMode
                      ? 'bg-[#FACC15] border-3 border-[#E4E4E7]'
                      : 'bg-[#FDE047] border-3 border-[#18181B]'
                    : darkMode
                    ? 'bg-[#27272A] border-3 border-[#71717A]'
                    : 'bg-white border-3 border-[#18181B]'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-6 h-6 rounded-full transition-all ${
                    darkMode
                      ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                      : 'bg-white border-3 border-[#18181B]'
                  } ${pageAnimation ? 'right-0.5' : 'left-0.5'}`}
                />
              </button>
            </div>

            {/* Auto Save Toggle */}
            <div className={`flex items-center justify-between rounded-xl p-5 ${
              darkMode
                ? 'bg-[#3F3F46] border-3 border-[#71717A]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B]'
            }`}>
              <div>
                <p className={`text-lg font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Auto Save Progress</p>
                <p className={`text-sm font-semibold mt-1 ${darkMode ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                  Automatically bookmark your place
                </p>
              </div>
              <button
                onClick={() => handleToggle(autoSave, setAutoSave)}
                className={`relative w-16 h-8 rounded-full transition-all ${
                  autoSave 
                    ? darkMode
                      ? 'bg-[#FACC15] border-3 border-[#E4E4E7]'
                      : 'bg-[#FDE047] border-3 border-[#18181B]'
                    : darkMode
                    ? 'bg-[#27272A] border-3 border-[#71717A]'
                    : 'bg-white border-3 border-[#18181B]'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-6 h-6 rounded-full transition-all ${
                    darkMode
                      ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                      : 'bg-white border-3 border-[#18181B]'
                  } ${autoSave ? 'right-0.5' : 'left-0.5'}`}
                />
              </button>
            </div>
          </div>
        </motion.div>

        {/* Visual & Audio Settings */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className={`rounded-2xl shadow-[8px_8px_0px_0px_#000000] overflow-hidden ${
            darkMode
              ? 'bg-[#27272A] border-4 border-[#A1A1AA]'
              : 'bg-white border-4 border-[#18181B]'
          }`}
        >
          <div className={`p-6 flex items-center gap-4 ${
            darkMode
              ? 'bg-[#EC4899] border-b-4 border-[#A1A1AA]'
              : 'bg-[#FBCFE8] border-b-4 border-[#18181B]'
          }`}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
              darkMode
                ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                : 'bg-white border-3 border-[#18181B]'
            }`}>
              <Palette className={`w-6 h-6 ${darkMode ? 'text-white' : 'text-[#18181B]'}`} strokeWidth={3} />
            </div>
            <div>
              <h2 className={`text-3xl font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Visual & Audio</h2>
              <p className={`text-base font-semibold mt-1 ${darkMode ? 'text-[#E4E4E7]' : 'text-[#52525B]'}`}>
                Customize appearance and sounds
              </p>
            </div>
          </div>

          <div className="p-8 space-y-6">
            {/* Dark Mode Toggle */}
            <div className={`flex items-center justify-between rounded-xl p-5 ${
              darkMode
                ? 'bg-[#3F3F46] border-3 border-[#71717A]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B]'
            }`}>
              <div className="flex items-center gap-3">
                <Moon className={`w-6 h-6 ${darkMode ? 'text-[#FACC15]' : 'text-[#18181B]'}`} strokeWidth={2.5} />
                <div>
                  <p className={`text-lg font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Dark Mode</p>
                  <p className={`text-sm font-semibold mt-1 ${darkMode ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                    Easier on the eyes in low light
                  </p>
                </div>
              </div>
              <button
                onClick={() => handleToggle(darkMode, setDarkMode)}
                className={`relative w-16 h-8 rounded-full transition-all ${
                  darkMode 
                    ? 'bg-[#FACC15] border-3 border-[#E4E4E7]'
                    : 'bg-[#18181B] border-3 border-[#18181B]'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-6 h-6 rounded-full transition-all ${
                    darkMode
                      ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                      : 'bg-white border-3 border-[#18181B]'
                  } ${darkMode ? 'right-0.5' : 'left-0.5'}`}
                />
              </button>
            </div>

            {/* Sound Effects Toggle */}
            <div className={`flex items-center justify-between rounded-xl p-5 ${
              darkMode
                ? 'bg-[#3F3F46] border-3 border-[#71717A]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B]'
            }`}>
              <div className="flex items-center gap-3">
                <Volume2 className={`w-6 h-6 ${darkMode ? 'text-white' : 'text-[#18181B]'}`} strokeWidth={2.5} />
                <div>
                  <p className={`text-lg font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Sound Effects</p>
                  <p className={`text-sm font-semibold mt-1 ${darkMode ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                    Play sounds for interactions
                  </p>
                </div>
              </div>
              <button
                onClick={() => handleToggle(soundEffects, setSoundEffects)}
                className={`relative w-16 h-8 rounded-full transition-all ${
                  soundEffects 
                    ? darkMode
                      ? 'bg-[#FACC15] border-3 border-[#E4E4E7]'
                      : 'bg-[#FDE047] border-3 border-[#18181B]'
                    : darkMode
                    ? 'bg-[#27272A] border-3 border-[#71717A]'
                    : 'bg-white border-3 border-[#18181B]'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-6 h-6 rounded-full transition-all ${
                    darkMode
                      ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                      : 'bg-white border-3 border-[#18181B]'
                  } ${soundEffects ? 'right-0.5' : 'left-0.5'}`}
                />
              </button>
            </div>
          </div>
        </motion.div>

        {/* AI Features */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className={`rounded-2xl shadow-[8px_8px_0px_0px_#000000] overflow-hidden ${
            darkMode
              ? 'bg-[#27272A] border-4 border-[#A1A1AA]'
              : 'bg-white border-4 border-[#18181B]'
          }`}
        >
          <div className={`p-6 flex items-center gap-4 ${
            darkMode
              ? 'bg-[#34D399] border-b-4 border-[#A1A1AA]'
              : 'bg-[#A7F3D0] border-b-4 border-[#18181B]'
          }`}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl ${
              darkMode
                ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                : 'bg-white border-3 border-[#18181B]'
            }`}>
              🤖
            </div>
            <div>
              <h2 className={`text-3xl font-black ${darkMode ? 'text-[#18181B]' : 'text-[#18181B]'}`}>AI Features</h2>
              <p className={`text-base font-semibold mt-1 ${darkMode ? 'text-[#18181B]' : 'text-[#52525B]'}`}>
                Control AI-powered enhancements
              </p>
            </div>
          </div>

          <div className="p-8 space-y-6">
            {/* AI Suggestions Toggle */}
            <div className={`flex items-center justify-between rounded-xl p-5 ${
              darkMode
                ? 'bg-[#3F3F46] border-3 border-[#71717A]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B]'
            }`}>
              <div>
                <p className={`text-lg font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Smart Suggestions</p>
                <p className={`text-sm font-semibold mt-1 ${darkMode ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                  Get AI-powered book recommendations
                </p>
              </div>
              <button
                onClick={() => handleToggle(aiSuggestions, setAiSuggestions)}
                className={`relative w-16 h-8 rounded-full transition-all ${
                  aiSuggestions 
                    ? darkMode
                      ? 'bg-[#FACC15] border-3 border-[#E4E4E7]'
                      : 'bg-[#FDE047] border-3 border-[#18181B]'
                    : darkMode
                    ? 'bg-[#27272A] border-3 border-[#71717A]'
                    : 'bg-white border-3 border-[#18181B]'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-6 h-6 rounded-full transition-all ${
                    darkMode
                      ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                      : 'bg-white border-3 border-[#18181B]'
                  } ${aiSuggestions ? 'right-0.5' : 'left-0.5'}`}
                />
              </button>
            </div>

            {/* Notifications Toggle */}
            <div className={`flex items-center justify-between rounded-xl p-5 ${
              darkMode
                ? 'bg-[#3F3F46] border-3 border-[#71717A]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B]'
            }`}>
              <div>
                <p className={`text-lg font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Reading Reminders</p>
                <p className={`text-sm font-semibold mt-1 ${darkMode ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                  Get notified about your daily reading goal
                </p>
              </div>
              <button
                onClick={() => handleToggle(notifications, setNotifications)}
                className={`relative w-16 h-8 rounded-full transition-all ${
                  notifications 
                    ? darkMode
                      ? 'bg-[#FACC15] border-3 border-[#E4E4E7]'
                      : 'bg-[#FDE047] border-3 border-[#18181B]'
                    : darkMode
                    ? 'bg-[#27272A] border-3 border-[#71717A]'
                    : 'bg-white border-3 border-[#18181B]'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-6 h-6 rounded-full transition-all ${
                    darkMode
                      ? 'bg-[#27272A] border-3 border-[#E4E4E7]'
                      : 'bg-white border-3 border-[#18181B]'
                  } ${notifications ? 'right-0.5' : 'left-0.5'}`}
                />
              </button>
            </div>
          </div>
        </motion.div>

        {/* Save Button */}
        <motion.button
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.4 }}
          whileHover={{ y: -2 }}
          whileActive={{ y: 2 }}
          onClick={handleSavePreferences}
          className={`w-full rounded-xl py-5 px-8 text-2xl font-black shadow-[6px_6px_0px_0px_#000000] hover:shadow-[8px_8px_0px_0px_#000000] active:shadow-[2px_2px_0px_0px_#000000] transition-all duration-200 flex items-center justify-center gap-2 ${
            darkMode
              ? 'bg-[#FACC15] border-4 border-[#E4E4E7] text-[#18181B]'
              : 'bg-[#FDE047] border-4 border-[#18181B] text-[#18181B]'
          }`}
        >
          <Save className="w-6 h-6" strokeWidth={3} />
          Save All Preferences
        </motion.button>
      </div>
    </div>
  );
}