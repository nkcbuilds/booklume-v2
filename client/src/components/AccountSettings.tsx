import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, CheckCircle, Eye, EyeOff, Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface AccountSettingsProps {
  onBack: () => void;
  onUpgradeAccount: () => void;
}

export default function AccountSettings({ onBack, onUpgradeAccount }: AccountSettingsProps) {
  const { user, isAnonymous } = useAuth();
  const [name, setName] = useState(user?.displayName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleSaveProfile = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const handleChangePassword = () => {
    setSaved(true);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div className="min-h-screen bg-[#FDFCF6] p-8">
      <motion.div
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="max-w-4xl mx-auto mb-8"
      >
        <button
          onClick={onBack}
          className="flex items-center gap-2 px-4 py-2 bg-white border-4 border-[#18181B] rounded-lg font-bold hover:translate-x-1 hover:translate-y-1 shadow-[4px_4px_0px_0px_#18181B] hover:shadow-[6px_6px_0px_0px_#18181B] transition-all duration-200 mb-6"
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Profile
        </button>

        <h1 className="text-6xl font-black text-[#18181B] mb-2">Account Settings</h1>
        <p className="text-xl font-bold text-[#52525B]">
          {isAnonymous
            ? 'Guest sessions can read and upload immediately, but account controls unlock after upgrade'
            : 'Manage your personal information and security'}
        </p>
      </motion.div>

      {saved && !isAnonymous && (
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
          className="max-w-4xl mx-auto mb-6"
        >
          <div className="bg-[#A7F3D0] border-4 border-[#18181B] rounded-xl p-4 shadow-[4px_4px_0px_0px_#18181B] flex items-center gap-3">
            <CheckCircle className="w-6 h-6 text-[#18181B]" strokeWidth={3} />
            <p className="text-lg font-black text-[#18181B]">Changes saved successfully!</p>
          </div>
        </motion.div>
      )}

      <div className="max-w-4xl mx-auto space-y-8">
        {isAnonymous && (
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="bg-[#FDE047] border-4 border-[#18181B] rounded-2xl shadow-[8px_8px_0px_0px_#18181B] overflow-hidden"
          >
            <div className="p-8 space-y-5">
              <h2 className="text-3xl font-black text-[#18181B]">Upgrade this guest session</h2>
              <p className="text-lg font-semibold text-[#3F3F46]">
                Your current library is attached to an anonymous Firebase user on this device. Save it with Google or email to keep the same uid and avoid any book migration.
              </p>
              <div className="rounded-xl border-3 border-[#18181B] bg-white p-5">
                <p className="text-sm font-black uppercase tracking-wide text-[#18181B] mb-2">What unlocks after upgrade</p>
                <p className="text-sm font-semibold text-[#52525B]">
                  Permanent sign-in, reusable account credentials, and an attached email identity for this library.
                </p>
              </div>
              <button
                onClick={onUpgradeAccount}
                className="w-full bg-white border-4 border-[#18181B] rounded-xl py-4 px-8 text-xl font-black text-[#18181B] shadow-[6px_6px_0px_0px_#18181B] hover:shadow-[8px_8px_0px_0px_#18181B] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200"
              >
                Save My Library
              </button>
            </div>
          </motion.div>
        )}

        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="bg-white border-4 border-[#18181B] rounded-2xl shadow-[8px_8px_0px_0px_#18181B] overflow-hidden"
        >
          <div className="bg-[#FDE047] border-b-4 border-[#18181B] p-6">
            <h2 className="text-3xl font-black text-[#18181B]">Profile Information</h2>
            <p className="text-base font-semibold text-[#52525B] mt-1">
              {isAnonymous ? 'Preview of what becomes editable after upgrade' : 'Update your name and email address'}
            </p>
          </div>

          <div className="p-8 space-y-6">
            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Full Name
              </label>
              <input
                type="text"
                value={name}
                disabled={isAnonymous}
                onChange={(e) => setName(e.target.value)}
                onFocus={() => setFocusedField('name')}
                onBlur={() => setFocusedField(null)}
                placeholder={isAnonymous ? 'Guest Reader' : 'Your full name'}
                className={`w-full px-6 py-4 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'name'
                  ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                  : 'shadow-[4px_4px_0px_0px_#18181B]'
                  } ${isAnonymous ? 'opacity-60 cursor-not-allowed' : ''}`}
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                disabled={isAnonymous}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                placeholder={isAnonymous ? 'Attach an email when you upgrade' : 'your@email.com'}
                className={`w-full px-6 py-4 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'email'
                  ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                  : 'shadow-[4px_4px_0px_0px_#18181B]'
                  } ${isAnonymous ? 'opacity-60 cursor-not-allowed' : ''}`}
              />
            </div>

            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ y: 2 }}
              onClick={isAnonymous ? onUpgradeAccount : handleSaveProfile}
              className="w-full bg-[#FDE047] border-4 border-[#18181B] rounded-xl py-4 px-8 text-xl font-black text-[#18181B] shadow-[6px_6px_0px_0px_#18181B] hover:shadow-[8px_8px_0px_0px_#18181B] active:shadow-[2px_2px_0px_0px_#18181B] transition-all duration-200 flex items-center justify-center gap-2"
            >
              <Save className="w-5 h-5" strokeWidth={3} />
              {isAnonymous ? 'Upgrade to Edit Profile' : 'Save Profile Changes'}
            </motion.button>
          </div>
        </motion.div>

        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="bg-white border-4 border-[#18181B] rounded-2xl shadow-[8px_8px_0px_0px_#18181B] overflow-hidden"
        >
          <div className="bg-[#C4B5FD] border-b-4 border-[#18181B] p-6">
            <h2 className="text-3xl font-black text-[#18181B]">Change Password</h2>
            <p className="text-base font-semibold text-[#52525B] mt-1">
              {isAnonymous ? 'Available after you save this guest library' : 'Update your password to keep your account secure'}
            </p>
          </div>

          <div className="p-8 space-y-6">
            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Current Password
              </label>
              <div className="relative">
                <input
                  type={showCurrentPassword ? 'text' : 'password'}
                  value={currentPassword}
                  disabled={isAnonymous}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  onFocus={() => setFocusedField('currentPassword')}
                  onBlur={() => setFocusedField(null)}
                  placeholder={isAnonymous ? 'Upgrade first to set a password' : 'Enter current password'}
                  className={`w-full px-6 py-4 pr-14 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'currentPassword'
                    ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                    : 'shadow-[4px_4px_0px_0px_#18181B]'
                    } ${isAnonymous ? 'opacity-60 cursor-not-allowed' : ''}`}
                />
                <button
                  type="button"
                  disabled={isAnonymous}
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#18181B] disabled:opacity-40"
                >
                  {showCurrentPassword ? <EyeOff className="w-6 h-6" strokeWidth={2.5} /> : <Eye className="w-6 h-6" strokeWidth={2.5} />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  disabled={isAnonymous}
                  onChange={(e) => setNewPassword(e.target.value)}
                  onFocus={() => setFocusedField('newPassword')}
                  onBlur={() => setFocusedField(null)}
                  placeholder={isAnonymous ? 'Upgrade first to manage credentials' : 'Enter new password'}
                  className={`w-full px-6 py-4 pr-14 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'newPassword'
                    ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                    : 'shadow-[4px_4px_0px_0px_#18181B]'
                    } ${isAnonymous ? 'opacity-60 cursor-not-allowed' : ''}`}
                />
                <button
                  type="button"
                  disabled={isAnonymous}
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#18181B] disabled:opacity-40"
                >
                  {showNewPassword ? <EyeOff className="w-6 h-6" strokeWidth={2.5} /> : <Eye className="w-6 h-6" strokeWidth={2.5} />}
                </button>
              </div>
              <p className="mt-2 text-sm font-semibold text-[#71717A]">
                At least 8 characters with a mix of letters and numbers
              </p>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  disabled={isAnonymous}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  onFocus={() => setFocusedField('confirmPassword')}
                  onBlur={() => setFocusedField(null)}
                  placeholder={isAnonymous ? 'Upgrade first to manage credentials' : 'Confirm new password'}
                  className={`w-full px-6 py-4 pr-14 text-xl font-semibold border-3 border-[#18181B] rounded-xl bg-white focus:outline-none transition-all ${focusedField === 'confirmPassword'
                    ? 'shadow-[2px_2px_0px_0px_#18181B] translate-x-[2px] translate-y-[2px]'
                    : 'shadow-[4px_4px_0px_0px_#18181B]'
                    } ${isAnonymous ? 'opacity-60 cursor-not-allowed' : ''}`}
                />
                <button
                  type="button"
                  disabled={isAnonymous}
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#18181B] disabled:opacity-40"
                >
                  {showConfirmPassword ? <EyeOff className="w-6 h-6" strokeWidth={2.5} /> : <Eye className="w-6 h-6" strokeWidth={2.5} />}
                </button>
              </div>
            </div>

            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ y: 2 }}
              onClick={isAnonymous ? onUpgradeAccount : handleChangePassword}
              className="w-full bg-[#C4B5FD] border-4 border-[#18181B] rounded-xl py-4 px-8 text-xl font-black text-[#18181B] shadow-[6px_6px_0px_0px_#18181B] hover:shadow-[8px_8px_0px_0px_#18181B] active:shadow-[2px_2px_0px_0px_#18181B] transition-all duration-200 flex items-center justify-center gap-2"
            >
              <Save className="w-5 h-5" strokeWidth={3} />
              {isAnonymous ? 'Upgrade to Manage Password' : 'Update Password'}
            </motion.button>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
