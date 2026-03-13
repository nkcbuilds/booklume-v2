import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface RegisterProps {
  onRegister: () => void;
  onLogin: () => void;
  onBack: () => void;
}

export default function Register({ onRegister, onLogin, onBack }: RegisterProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    isAnonymous,
    register,
    loginWithGoogle,
    upgradeWithGoogle,
    error,
    clearError
  } = useAuth();

  const title = isAnonymous ? 'Save Your Guest Library' : 'Join BookLume';
  const subtitle = isAnonymous
    ? 'Create a permanent account and keep the same books, progress, and pipeline history.'
    : 'Start your AI-powered reading adventure';
  const submitLabel = isAnonymous ? 'SAVE MY LIBRARY' : 'CREATE ACCOUNT';
  const submittingLabel = isAnonymous ? 'LINKING ACCOUNT...' : 'CREATING ACCOUNT...';
  const googleLabel = isAnonymous ? 'Save with Google' : 'Continue with Google';
  const footerText = isAnonymous
    ? 'Already decided against saving this session?'
    : 'Already have an account?';
  const footerButton = isAnonymous ? 'Back to guest reading' : 'Sign In';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    clearError();

    const success = await register(email, password, name);
    if (success) {
      onRegister();
    }

    setIsSubmitting(false);
  };

  const handleGoogleRegister = async () => {
    setIsSubmitting(true);
    clearError();

    const success = isAnonymous
      ? await upgradeWithGoogle()
      : await loginWithGoogle();

    if (success) {
      onRegister();
    }

    setIsSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-[#FDFCF6] flex items-center justify-center p-8">
      <motion.div
        initial={{ scale: 0.9, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="w-full max-w-2xl"
      >
        <div className="bg-white border-4 border-[#18181B] rounded-xl shadow-[8px_8px_0px_0px_#18181B] overflow-hidden">
          <div className="bg-[#C4B5FD] border-b-4 border-[#18181B] p-8 text-center relative">
            <button
              type="button"
              onClick={onBack}
              className="absolute left-6 top-6 flex items-center gap-2 rounded-lg border-3 border-[#18181B] bg-white px-3 py-2 text-sm font-black text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] transition-all duration-200 hover:translate-x-[-1px] hover:translate-y-[-1px] hover:shadow-[5px_5px_0px_0px_#18181B]"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>

            <motion.div
              initial={{ rotate: 10, scale: 0.8 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ delay: 0.2, duration: 0.5 }}
              className="w-20 h-20 bg-white border-4 border-[#18181B] rounded-2xl flex items-center justify-center mx-auto mb-4"
            >
              <Sparkles className="w-10 h-10 text-[#18181B]" strokeWidth={3} />
            </motion.div>
            <h1 className="text-5xl font-black text-[#18181B] mb-2">{title}</h1>
            <p className="text-lg font-bold text-[#52525B]">{subtitle}</p>
          </div>

          <form onSubmit={handleSubmit} className="p-8 space-y-6">
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-100 border-3 border-red-500 rounded-xl p-4 text-red-700 font-semibold"
              >
                {error}
              </motion.div>
            )}

            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Display Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={() => setFocusedField('name')}
                onBlur={() => setFocusedField(null)}
                placeholder="Jane Austen"
                className={`w-full px-6 py-5 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'name'
                  ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                  : 'shadow-[4px_4px_0px_0px_#18181B]'
                  }`}
                required={!isAnonymous}
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                placeholder="your@email.com"
                className={`w-full px-6 py-5 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'email'
                  ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                  : 'shadow-[4px_4px_0px_0px_#18181B]'
                  }`}
                required
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
                placeholder="Create a secure password"
                className={`w-full px-6 py-5 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'password'
                  ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                  : 'shadow-[4px_4px_0px_0px_#18181B]'
                  }`}
                required
              />
              <p className="mt-2 text-xs font-semibold text-[#71717A]">
                At least 6 characters
              </p>
            </div>

            <div className="bg-[#F5F2E9] border-3 border-[#18181B] rounded-xl p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  className="w-6 h-6 mt-1 border-3 border-[#18181B] rounded"
                />
                <span className="text-sm font-semibold text-[#52525B]">
                  {isAnonymous
                    ? 'I understand this will attach a permanent account to my current guest library on this device.'
                    : 'I agree to the Terms of Service and Privacy Policy. I understand BookLume uses AI to enhance my reading experience.'}
                </span>
              </label>
            </div>

            {isAnonymous && (
              <div className="rounded-xl border-3 border-[#18181B] bg-[#FFF8D6] p-4">
                <p className="text-sm font-black text-[#18181B] mb-1">UID-safe upgrade</p>
                <p className="text-sm font-semibold text-[#52525B]">
                  Your guest books stay attached to the same Firebase user by linking this account instead of replacing it.
                </p>
              </div>
            )}

            <motion.button
              type="submit"
              disabled={isSubmitting}
              whileHover={{ y: -2 }}
              whileTap={{ y: 2 }}
              className="w-full bg-[#C4B5FD] border-4 border-[#18181B] rounded-xl py-6 px-8 text-2xl font-black text-[#18181B] shadow-[6px_6px_0px_0px_#18181B] hover:shadow-[8px_8px_0px_0px_#18181B] active:shadow-[2px_2px_0px_0px_#18181B] transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-3"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin" />
                  {submittingLabel}
                </>
              ) : (
                submitLabel
              )}
            </motion.button>

            <div className="relative py-4">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t-2 border-[#E5E1D8]"></div>
              </div>
              <div className="relative flex justify-center">
                <span className="bg-white px-4 text-sm font-bold text-[#71717A]">
                  OR CONTINUE WITH
                </span>
              </div>
            </div>

            <motion.button
              type="button"
              onClick={handleGoogleRegister}
              disabled={isSubmitting}
              whileHover={{ y: -2 }}
              whileTap={{ y: 2 }}
              className="w-full bg-white border-4 border-[#18181B] rounded-xl py-5 px-8 text-xl font-black text-[#18181B] shadow-[4px_4px_0px_0px_#18181B] hover:shadow-[6px_6px_0px_0px_#18181B] transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-4"
            >
              <svg className="w-6 h-6" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              {googleLabel}
            </motion.button>

            <div className="text-center pt-4">
              <p className="text-base font-semibold text-[#52525B] mb-4">{footerText}</p>
              <button
                type="button"
                onClick={isAnonymous ? onBack : onLogin}
                disabled={isSubmitting}
                className="w-full bg-white border-4 border-[#18181B] rounded-xl py-4 px-8 text-xl font-black text-[#18181B] shadow-[4px_4px_0px_0px_#18181B] hover:shadow-[6px_6px_0px_0px_#18181B] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {footerButton}
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </div>
  );
}
