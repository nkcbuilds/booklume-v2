import React from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Edit2, Settings, Bell, LogOut, BookOpen, FileText, Brain } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useAuth } from '../contexts/AuthContext';

interface UserProfileProps {
  onBack: () => void;
  onLogout: () => void;
  onAccountSettings: () => void;
  onAppPreferences: () => void;
  onUpgradeAccount: () => void;
}

function formatMemberSince(creationTime?: string | null) {
  if (!creationTime) {
    return 'Recently joined';
  }

  const date = new Date(creationTime);
  if (Number.isNaN(date.getTime())) {
    return 'Recently joined';
  }

  return `Member since ${date.getFullYear()}`;
}

function getInitials(source: string) {
  return source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'BL';
}

export default function UserProfile({
  onBack,
  onLogout,
  onAccountSettings,
  onAppPreferences,
  onUpgradeAccount
}: UserProfileProps) {
  const { darkMode, playSound } = useSettings();
  const { user, isAnonymous } = useAuth();

  const displayName = user?.displayName || (isAnonymous ? 'Guest Reader' : 'BookLume Reader');
  const displayMeta = isAnonymous ? 'Guest session on this device' : formatMemberSince(user?.metadata?.creationTime);
  const displayEmail = user?.email || (isAnonymous ? 'Upgrade to attach an email and keep this library.' : 'No email available');
  const initials = getInitials(displayName || displayEmail);

  return (
    <div className={`min-h-screen p-8 ${darkMode ? 'bg-[#2C2416]' : 'bg-[#FDFCF6]'}`}>
      <motion.div
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="max-w-5xl mx-auto mb-8"
      >
        <button
          onClick={() => {
            playSound('click');
            onBack();
          }}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg font-bold hover:translate-x-1 hover:translate-y-1 shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] transition-all duration-200 mb-6 ${darkMode
            ? 'bg-[#2A2520] border-4 border-[#A8A29E] text-[#E7E5E4]'
            : 'bg-white border-4 border-[#18181B] text-[#18181B]'
            }`}
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Home
        </button>

        <h1 className={`text-6xl font-black mb-2 ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>My Passport</h1>
        <p className={`text-xl font-bold ${darkMode ? 'text-[#94A3B8]' : 'text-[#52525B]'}`}>
          {isAnonymous ? 'Your current guest reading identity' : 'Your BookLume reading identity'}
        </p>
      </motion.div>

      <div className="max-w-5xl mx-auto space-y-8">
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className={`rounded-2xl shadow-[8px_8px_0px_0px_#000000] overflow-hidden ${darkMode
            ? 'bg-[#2A2520] border-4 border-[#A8A29E]'
            : 'bg-white border-4 border-[#18181B]'
            }`}
        >
          <div className="p-8 flex flex-col md:flex-row items-start md:items-center gap-8">
            <div className="relative">
              <div
                className={`absolute inset-0 rounded-full overflow-hidden ${darkMode ? 'border-4 border-[#A8A29E]' : 'border-4 border-[#18181B]'}`}
                style={{
                  background: darkMode
                    ? 'repeating-linear-gradient(45deg, #FACC15, #FACC15 10px, #EAB308 10px, #EAB308 20px)'
                    : 'repeating-linear-gradient(45deg, #FDE047, #FDE047 10px, #FCD34D 10px, #FCD34D 20px)',
                }}
              />
              <div className={`relative w-32 h-32 rounded-full flex items-center justify-center text-4xl font-black ${darkMode
                ? 'bg-[#FACC15] border-4 border-[#CBD5E1] text-[#18181B]'
                : 'bg-[#FDE047] border-4 border-[#18181B] text-[#18181B]'
                }`}>
                {initials}
              </div>
            </div>

            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <h2 className={`text-4xl font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>
                  {displayName}
                </h2>
                {isAnonymous && (
                  <span className="rounded-full bg-[#FFF3BF] px-3 py-1 text-xs font-black uppercase tracking-wide text-[#18181B] border-2 border-[#18181B]">
                    Guest
                  </span>
                )}
              </div>
              <p className={`text-lg font-bold mb-4 ${darkMode ? 'text-[#94A3B8]' : 'text-[#71717A]'}`}>
                {displayMeta}
              </p>
              <p className={`text-base font-semibold ${darkMode ? 'text-[#E2E8F0]' : 'text-[#52525B]'}`}>
                {displayEmail}
              </p>
            </div>

            {!isAnonymous && (
              <button
                onClick={() => playSound('click')}
                className={`rounded-full px-6 py-3 font-black shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 flex items-center gap-2 ${darkMode
                  ? 'bg-[#A78BFA] border-4 border-[#CBD5E1] text-[#18181B]'
                  : 'bg-[#C4B5FD] border-4 border-[#18181B] text-[#18181B]'
                  }`}
              >
                <Edit2 className="w-5 h-5" strokeWidth={3} />
                Edit
              </button>
            )}
          </div>
        </motion.div>

        {isAnonymous && (
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className={`rounded-2xl p-6 shadow-[6px_6px_0px_0px_#000000] ${darkMode
              ? 'bg-[#FACC15] border-4 border-[#E7E5E4]'
              : 'bg-[#FDE047] border-4 border-[#18181B]'
              }`}
          >
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <p className="text-2xl font-black text-[#18181B]">Save this guest library before you switch devices</p>
                <p className="text-sm font-semibold text-[#3F3F46] mt-2">
                  Upgrading links your current Firebase guest identity to a permanent account without moving any books.
                </p>
              </div>
              <button
                onClick={() => {
                  playSound('click');
                  onUpgradeAccount();
                }}
                className="shrink-0 rounded-xl border-4 border-[#18181B] bg-white px-6 py-4 text-lg font-black text-[#18181B] shadow-[4px_4px_0px_0px_#18181B] transition-all duration-200 hover:translate-x-[-2px] hover:translate-y-[-2px] hover:shadow-[6px_6px_0px_0px_#18181B]"
              >
                Save My Library
              </button>
            </div>
          </motion.div>
        )}

        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6"
        >
          <div className={`rounded-2xl p-6 shadow-[6px_6px_0px_0px_#000000] text-center ${darkMode
            ? 'bg-[#14532D] border-4 border-[#CBD5E1]'
            : 'bg-[#A7F3D0] border-4 border-[#18181B]'
            }`}>
            <div className={`w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 ${darkMode
              ? 'bg-[#1E293B] border-4 border-[#CBD5E1]'
              : 'bg-white border-4 border-[#18181B]'
              }`}>
              <BookOpen className={`w-7 h-7 ${darkMode ? 'text-[#34D399]' : 'text-[#18181B]'}`} strokeWidth={3} />
            </div>
            <p className={`text-5xl font-black mb-2 ${darkMode ? 'text-[#34D399]' : 'text-[#18181B]'}`}>12</p>
            <p className={`text-sm font-bold uppercase tracking-wide ${darkMode ? 'text-[#E2E8F0]' : 'text-[#18181B]'}`}>
              Books Read
            </p>
          </div>

          <div className={`rounded-2xl p-6 shadow-[6px_6px_0px_0px_#000000] text-center ${darkMode
            ? 'bg-[#831843] border-4 border-[#CBD5E1]'
            : 'bg-[#FBCFE8] border-4 border-[#18181B]'
            }`}>
            <div className={`w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 ${darkMode
              ? 'bg-[#1E293B] border-4 border-[#CBD5E1]'
              : 'bg-white border-4 border-[#18181B]'
              }`}>
              <FileText className={`w-7 h-7 ${darkMode ? 'text-[#F472B6]' : 'text-[#18181B]'}`} strokeWidth={3} />
            </div>
            <p className={`text-5xl font-black mb-2 ${darkMode ? 'text-[#F472B6]' : 'text-[#18181B]'}`}>3,847</p>
            <p className={`text-sm font-bold uppercase tracking-wide ${darkMode ? 'text-[#E2E8F0]' : 'text-[#18181B]'}`}>
              Pages Turned
            </p>
          </div>

          <div className={`rounded-2xl p-6 shadow-[6px_6px_0px_0px_#000000] text-center ${darkMode
            ? 'bg-[#0C4A6E] border-4 border-[#CBD5E1]'
            : 'bg-[#BAE6FD] border-4 border-[#18181B]'
            }`}>
            <div className={`w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 ${darkMode
              ? 'bg-[#1E293B] border-4 border-[#CBD5E1]'
              : 'bg-white border-4 border-[#18181B]'
              }`}>
              <Brain className={`w-7 h-7 ${darkMode ? 'text-[#60A5FA]' : 'text-[#18181B]'}`} strokeWidth={3} />
            </div>
            <p className={`text-5xl font-black mb-2 ${darkMode ? 'text-[#60A5FA]' : 'text-[#18181B]'}`}>287</p>
            <p className={`text-sm font-bold uppercase tracking-wide ${darkMode ? 'text-[#E2E8F0]' : 'text-[#18181B]'}`}>
              Words Learned
            </p>
          </div>

          <div className={`rounded-2xl p-6 shadow-[6px_6px_0px_0px_#000000] text-center ${darkMode
            ? 'bg-[#7C2D12] border-4 border-[#CBD5E1]'
            : 'bg-[#FED7AA] border-4 border-[#18181B]'
            }`}>
            <div className={`w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 text-2xl ${darkMode
              ? 'bg-[#1E293B] border-4 border-[#CBD5E1]'
              : 'bg-white border-4 border-[#18181B]'
              }`}>
              🔥
            </div>
            <p className={`text-5xl font-black mb-2 ${darkMode ? 'text-[#FB923C]' : 'text-[#18181B]'}`}>28</p>
            <p className={`text-sm font-bold uppercase tracking-wide ${darkMode ? 'text-[#E2E8F0]' : 'text-[#18181B]'}`}>
              Day Streak
            </p>
          </div>
        </motion.div>

        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="space-y-4"
        >
          <h2 className={`text-3xl font-black mb-4 ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Settings</h2>

          <button
            onClick={() => {
              playSound('click');
              onAccountSettings();
            }}
            className={`w-full rounded-xl p-6 shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 flex items-center justify-between group ${darkMode
              ? 'bg-[#2A2520] border-4 border-[#A8A29E]'
              : 'bg-white border-4 border-[#18181B]'
              }`}
          >
            <div className="flex items-center gap-4">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${darkMode
                ? 'bg-[#3A342E] border-3 border-[#78716C] group-hover:bg-[#FDE047] group-hover:border-[#A8A29E]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B] group-hover:bg-[#FDE047]'
                }`}>
                <Settings className={`w-6 h-6 ${darkMode ? 'text-[#E7E5E4] group-hover:text-[#18181B]' : 'text-[#18181B]'}`} strokeWidth={2.5} />
              </div>
              <div className="text-left">
                <p className={`text-xl font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>Account Settings</p>
                <p className={`text-sm font-semibold ${darkMode ? 'text-[#D6D3D1]' : 'text-[#71717A]'}`}>
                  {isAnonymous ? 'See what gets unlocked when you save this library' : 'Manage your profile and preferences'}
                </p>
              </div>
            </div>
            <div className={`text-2xl font-black ${darkMode ? 'text-[#E7E5E4]' : 'text-[#18181B]'}`}>→</div>
          </button>

          <button
            onClick={() => {
              playSound('click');
              onAppPreferences();
            }}
            className={`w-full rounded-xl p-6 shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 flex items-center justify-between group ${darkMode
              ? 'bg-[#2A2520] border-4 border-[#A8A29E]'
              : 'bg-white border-4 border-[#18181B]'
              }`}
          >
            <div className="flex items-center gap-4">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${darkMode
                ? 'bg-[#3A342E] border-3 border-[#78716C] group-hover:bg-[#FDE047] group-hover:border-[#A8A29E]'
                : 'bg-[#F5F2E9] border-3 border-[#18181B] group-hover:bg-[#FDE047]'
                }`}>
                <Bell className={`w-6 h-6 ${darkMode ? 'text-[#E7E5E4] group-hover:text-[#18181B]' : 'text-[#18181B]'}`} strokeWidth={2.5} />
              </div>
              <div className="text-left">
                <p className={`text-xl font-black ${darkMode ? 'text-white' : 'text-[#18181B]'}`}>App Preferences</p>
                <p className={`text-sm font-semibold ${darkMode ? 'text-[#D6D3D1]' : 'text-[#71717A]'}`}>Customize your reading experience</p>
              </div>
            </div>
            <div className={`text-2xl font-black ${darkMode ? 'text-[#E7E5E4]' : 'text-[#18181B]'}`}>→</div>
          </button>

          <button
            onClick={() => {
              playSound('click');
              onLogout();
            }}
            className={`w-full rounded-xl p-6 shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 flex items-center justify-between group ${darkMode
              ? 'bg-[#DC2626] border-4 border-[#CBD5E1]'
              : 'bg-[#EF4444] border-4 border-[#18181B]'
              }`}
          >
            <div className="flex items-center gap-4">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${darkMode
                ? 'bg-[#1E293B] border-3 border-[#CBD5E1]'
                : 'bg-white border-3 border-[#18181B]'
                }`}>
                <LogOut className={`w-6 h-6 ${darkMode ? 'text-white' : 'text-[#18181B]'}`} strokeWidth={2.5} />
              </div>
              <div className="text-left">
                <p className="text-xl font-black text-white">{isAnonymous ? 'Start Fresh Guest Session' : 'Log Out'}</p>
                <p className="text-sm font-semibold text-white/80">
                  {isAnonymous ? 'Signing out clears access to this guest library on this browser.' : 'Sign out of your account'}
                </p>
              </div>
            </div>
            <div className="text-2xl font-black text-white">→</div>
          </button>
        </motion.div>
      </div>
    </div>
  );
}
