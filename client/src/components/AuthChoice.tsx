import React, { useState } from 'react';
import { motion } from 'motion/react';
import { BookOpen, Loader2, LogIn, Mail, UserRoundPlus } from 'lucide-react';

interface AuthChoiceProps {
  onContinueAsGuest: () => Promise<void> | void;
  onLogin: () => void;
  onRegister: () => void;
}

export default function AuthChoice({ onContinueAsGuest, onLogin, onRegister }: AuthChoiceProps) {
  const [isContinuing, setIsContinuing] = useState(false);

  const handleContinue = async () => {
    setIsContinuing(true);
    try {
      await onContinueAsGuest();
    } finally {
      setIsContinuing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFCF6] flex items-center justify-center p-8">
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 24 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-3xl"
      >
        <div className="overflow-hidden rounded-[28px] border-4 border-[#18181B] bg-white shadow-[10px_10px_0px_0px_#18181B]">
          <div className="border-b-4 border-[#18181B] bg-[linear-gradient(135deg,#FDE047_0%,#FB7185_100%)] px-8 py-10 text-center">
            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-3xl border-4 border-[#18181B] bg-white">
              <BookOpen className="h-10 w-10 text-[#18181B]" strokeWidth={3} />
            </div>
            <h1 className="text-5xl font-black text-[#18181B]">Session Ended</h1>
            <p className="mt-3 text-lg font-bold text-[#3F3F46]">
              Pick how you want to continue in BookLume.
            </p>
          </div>

          <div className="grid gap-5 p-8 md:grid-cols-3">
            <button
              type="button"
              onClick={handleContinue}
              disabled={isContinuing}
              className="flex min-h-[220px] flex-col items-start justify-between rounded-2xl border-4 border-[#18181B] bg-[#FDE047] p-6 text-left shadow-[6px_6px_0px_0px_#18181B] transition-all duration-200 hover:translate-x-[-2px] hover:translate-y-[-2px] hover:shadow-[8px_8px_0px_0px_#18181B] disabled:cursor-not-allowed disabled:opacity-70"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border-4 border-[#18181B] bg-white">
                {isContinuing ? (
                  <Loader2 className="h-7 w-7 animate-spin text-[#18181B]" strokeWidth={3} />
                ) : (
                  <UserRoundPlus className="h-7 w-7 text-[#18181B]" strokeWidth={3} />
                )}
              </div>
              <div>
                <p className="text-2xl font-black text-[#18181B]">Continue as Guest</p>
                <p className="mt-2 text-sm font-semibold text-[#3F3F46]">
                  Start a fresh anonymous library on this device right away.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onLogin}
              className="flex min-h-[220px] flex-col items-start justify-between rounded-2xl border-4 border-[#18181B] bg-[#DBEAFE] p-6 text-left shadow-[6px_6px_0px_0px_#18181B] transition-all duration-200 hover:translate-x-[-2px] hover:translate-y-[-2px] hover:shadow-[8px_8px_0px_0px_#18181B]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border-4 border-[#18181B] bg-white">
                <LogIn className="h-7 w-7 text-[#18181B]" strokeWidth={3} />
              </div>
              <div>
                <p className="text-2xl font-black text-[#18181B]">Log In</p>
                <p className="mt-2 text-sm font-semibold text-[#3F3F46]">
                  Return to an existing permanent account and library.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onRegister}
              className="flex min-h-[220px] flex-col items-start justify-between rounded-2xl border-4 border-[#18181B] bg-[#FBCFE8] p-6 text-left shadow-[6px_6px_0px_0px_#18181B] transition-all duration-200 hover:translate-x-[-2px] hover:translate-y-[-2px] hover:shadow-[8px_8px_0px_0px_#18181B]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border-4 border-[#18181B] bg-white">
                <Mail className="h-7 w-7 text-[#18181B]" strokeWidth={3} />
              </div>
              <div>
                <p className="text-2xl font-black text-[#18181B]">Register</p>
                <p className="mt-2 text-sm font-semibold text-[#3F3F46]">
                  Create a permanent account before you jump back into reading.
                </p>
              </div>
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
