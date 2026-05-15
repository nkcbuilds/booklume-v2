import React, { createContext, useContext, useState, useEffect } from 'react';

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (sharedAudioContext) {
      return sharedAudioContext;
    }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) {
      return null;
    }
    sharedAudioContext = new Ctx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

interface SettingsContextType {
  darkMode: boolean;
  soundEffects: boolean;
  fontSize: string;
  pageAnimation: boolean;
  autoSave: boolean;
  readingGoal: string;
  notifications: boolean;
  aiSuggestions: boolean;
  setDarkMode: (value: boolean) => void;
  setSoundEffects: (value: boolean) => void;
  setFontSize: (value: string) => void;
  setPageAnimation: (value: boolean) => void;
  setAutoSave: (value: boolean) => void;
  setReadingGoal: (value: string) => void;
  setNotifications: (value: boolean) => void;
  setAiSuggestions: (value: boolean) => void;
  playSound: (soundType: 'click' | 'toggle' | 'success' | 'page-turn') => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [darkMode, setDarkMode] = useState(false);
  const [soundEffects, setSoundEffects] = useState(true);
  const [fontSize, setFontSize] = useState('medium');
  const [pageAnimation, setPageAnimation] = useState(true);
  const [autoSave, setAutoSave] = useState(true);
  const [readingGoal, setReadingGoal] = useState('30');
  const [notifications, setNotifications] = useState(true);
  const [aiSuggestions, setAiSuggestions] = useState(true);

  // Load settings from localStorage on mount
  useEffect(() => {
    try {
      const savedSettings = localStorage.getItem('booklume-settings');
      if (savedSettings) {
        const settings = JSON.parse(savedSettings);
        setDarkMode(settings.darkMode ?? false);
        setSoundEffects(settings.soundEffects ?? true);
        setFontSize(settings.fontSize ?? 'medium');
        setPageAnimation(settings.pageAnimation ?? true);
        setAutoSave(settings.autoSave ?? true);
        setReadingGoal(settings.readingGoal ?? '30');
        setNotifications(settings.notifications ?? true);
        setAiSuggestions(settings.aiSuggestions ?? true);
      }
    } catch {
      // Corrupted or invalid JSON in localStorage — use defaults.
      console.warn('[SettingsContext] Failed to parse saved settings, using defaults.');
    }
  }, []);

  // Save settings to localStorage whenever they change
  useEffect(() => {
    const settings = {
      darkMode,
      soundEffects,
      fontSize,
      pageAnimation,
      autoSave,
      readingGoal,
      notifications,
      aiSuggestions,
    };
    localStorage.setItem('booklume-settings', JSON.stringify(settings));
  }, [darkMode, soundEffects, fontSize, pageAnimation, autoSave, readingGoal, notifications, aiSuggestions]);

  // Sound effect player
  const playSound = (soundType: 'click' | 'toggle' | 'success' | 'page-turn') => {
    if (!soundEffects) return;

    const audioContext = getAudioContext();
    if (!audioContext) return;

    if (audioContext.state === 'suspended') {
      void audioContext.resume();
    }

    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    // Different sounds for different interactions
    switch (soundType) {
      case 'click':
        oscillator.frequency.value = 800;
        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.1);
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.1);
        break;
      case 'toggle':
        oscillator.frequency.value = 600;
        gainNode.gain.setValueAtTime(0.2, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.15);
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.15);
        break;
      case 'success':
        oscillator.frequency.value = 1000;
        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.2);
        break;
      case 'page-turn':
        oscillator.frequency.value = 400;
        gainNode.gain.setValueAtTime(0.15, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.3);
        break;
    }
  };

  return (
    <SettingsContext.Provider
      value={{
        darkMode,
        soundEffects,
        fontSize,
        pageAnimation,
        autoSave,
        readingGoal,
        notifications,
        aiSuggestions,
        setDarkMode,
        setSoundEffects,
        setFontSize,
        setPageAnimation,
        setAutoSave,
        setReadingGoal,
        setNotifications,
        setAiSuggestions,
        playSound,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}
