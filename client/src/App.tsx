import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SettingsProvider } from './contexts/SettingsContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import LandingPage from './components/LandingPage';
import AuthChoice from './components/AuthChoice';
import Login from './components/Login';
import Register from './components/Register';
import UserProfile from './components/UserProfile';
import AccountSettings from './components/AccountSettings';
import AppPreferences from './components/AppPreferences';
import LibraryView from './components/LibraryView';
import CozyReader from './components/CozyReader';
import { Loader2 } from 'lucide-react';

type View = 'auth-choice' | 'login' | 'register' | 'profile' | 'account-settings' | 'app-preferences' | 'landing' | 'library' | 'cozy';
type AuthReturnView = Exclude<View, 'auth-choice' | 'login' | 'register'>;

// Main App Content (uses auth context)
function AppContent() {
  const { authState, loading, continueAsGuest, logout } = useAuth();
  const [currentView, setCurrentView] = useState<View>('landing');
  const [authReturnView, setAuthReturnView] = useState<AuthReturnView>('landing');
  const [selectedBook, setSelectedBook] = useState<{ id: string; title: string } | null>(null);

  const getReturnView = (): AuthReturnView => {
    if (currentView === 'landing' || currentView === 'library' || currentView === 'cozy' || currentView === 'profile' || currentView === 'account-settings' || currentView === 'app-preferences') {
      return currentView;
    }

    return 'landing';
  };

  useEffect(() => {
    if (authState === 'signed_out_choice' && currentView !== 'auth-choice' && currentView !== 'login' && currentView !== 'register') {
      setCurrentView('auth-choice');
    }
  }, [authState, currentView]);

  const openLogin = (returnView: AuthReturnView = getReturnView()) => {
    setAuthReturnView(returnView);
    setCurrentView('login');
  };

  const openRegister = (returnView: AuthReturnView = getReturnView()) => {
    setAuthReturnView(returnView);
    setCurrentView('register');
  };

  const handleAuthComplete = () => {
    setCurrentView(authReturnView);
  };

  const handleLogout = async () => {
    await logout();
    setSelectedBook(null);
    setCurrentView('auth-choice');
  };

  const handleContinueAsGuest = async () => {
    const success = await continueAsGuest();
    if (success) {
      setCurrentView('landing');
    }
  };

  // Show loading screen while checking auth state
  if (loading) {
    return (
      <div className="min-h-screen bg-[#FDFCF6] flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-16 h-16 animate-spin text-[#18181B] mx-auto mb-4" />
          <p className="text-xl font-bold text-[#52525B]">Loading BookLume...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen overflow-hidden">
      <AnimatePresence mode="wait">
        {currentView === 'auth-choice' && (
          <motion.div
            key="auth-choice"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <AuthChoice
              onContinueAsGuest={handleContinueAsGuest}
              onLogin={() => openLogin('landing')}
              onRegister={() => openRegister('landing')}
            />
          </motion.div>
        )}

        {currentView === 'login' && (
          <motion.div
            key="login"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <Login
              onLogin={handleAuthComplete}
              onRegister={() => openRegister(authReturnView)}
              onBack={() => setCurrentView(currentView === 'login' && authState === 'signed_out_choice' ? 'auth-choice' : authReturnView)}
            />
          </motion.div>
        )}

        {currentView === 'register' && (
          <motion.div
            key="register"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <Register
              onRegister={handleAuthComplete}
              onLogin={() => openLogin(authReturnView)}
              onBack={() => setCurrentView(authState === 'signed_out_choice' ? 'auth-choice' : authReturnView)}
            />
          </motion.div>
        )}

        {currentView === 'profile' && (
          <motion.div
            key="profile"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <UserProfile
              onBack={() => setCurrentView('landing')}
              onLogout={handleLogout}
              onAccountSettings={() => setCurrentView('account-settings')}
              onAppPreferences={() => setCurrentView('app-preferences')}
              onUpgradeAccount={() => openRegister('profile')}
            />
          </motion.div>
        )}

        {currentView === 'account-settings' && (
          <motion.div
            key="account-settings"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <AccountSettings
              onBack={() => setCurrentView('profile')}
              onUpgradeAccount={() => openRegister('account-settings')}
            />
          </motion.div>
        )}

        {currentView === 'app-preferences' && (
          <motion.div
            key="app-preferences"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <AppPreferences
              onBack={() => setCurrentView('profile')}
            />
          </motion.div>
        )}

        {currentView === 'landing' && (
          <motion.div
            key="landing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <LandingPage
              onSelectCozy={() => setCurrentView('library')}
              onViewProfile={() => setCurrentView('profile')}
            />
          </motion.div>
        )}

        {currentView === 'library' && (
          <motion.div
            key="library"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.4 }}
          >
            <LibraryView
              onBack={() => setCurrentView('landing')}
              onOpenBook={(bookId, bookTitle) => {
                setSelectedBook({ id: bookId, title: bookTitle });
                setCurrentView('cozy');
              }}
              onViewProfile={() => setCurrentView('profile')}
              onUpgradeAccount={() => openRegister('library')}
            />
          </motion.div>
        )}

        {currentView === 'cozy' && (
          <motion.div
            key="cozy"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.4 }}
          >
            <CozyReader
              onBack={() => {
                setSelectedBook(null);
                setCurrentView('library');
              }}
              bookId={selectedBook?.id}
              bookTitle={selectedBook?.title}
              onUpgradeAccount={() => openRegister('cozy')}
            />
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}

// Root App component with providers
export default function App() {
  return (
    <AuthProvider>
      <SettingsProvider>
        <AppContent />
      </SettingsProvider>
    </AuthProvider>
  );
}
