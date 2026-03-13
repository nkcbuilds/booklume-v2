import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

type MockUser = {
  uid: string;
  isAnonymous: boolean;
  displayName?: string | null;
  email?: string | null;
  metadata?: { creationTime?: string | null };
};

const firebaseState = vi.hoisted(() => {
  let currentUser: MockUser | null = null;
  let listeners = new Set<(user: MockUser | null) => void>();

  const emitAuthState = (user: MockUser | null) => {
    currentUser = user;
    listeners.forEach((listener) => listener(user));
  };

  return {
    getCurrentUser: () => currentUser,
    reset: () => {
      currentUser = null;
      listeners = new Set();
    },
    emitAuthState,
    ensureAnonymousSessionMock: vi.fn(async () => ({ user: null, error: null })),
    logOutMock: vi.fn(async () => {
      emitAuthState(null);
      return { error: null };
    }),
    subscribe: (callback: (user: MockUser | null) => void) => {
      listeners.add(callback);
      callback(currentUser);
      return () => listeners.delete(callback);
    },
  };
});

vi.mock('./lib/firebase', () => ({
  ensureAnonymousSession: firebaseState.ensureAnonymousSessionMock,
  signInWithGoogle: vi.fn(async () => ({ user: null, error: null })),
  signInWithEmail: vi.fn(async () => ({ user: null, error: null })),
  registerWithEmail: vi.fn(async () => ({ user: null, error: null })),
  upgradeAnonymousWithGoogle: vi.fn(async () => ({ user: null, error: null })),
  upgradeAnonymousWithEmail: vi.fn(async () => ({ user: null, error: null })),
  logOut: firebaseState.logOutMock,
  getAuthToken: vi.fn(async () => firebaseState.getCurrentUser() ? 'token' : null),
  setClientAuthPhase: vi.fn(),
  subscribeToAuthChanges: firebaseState.subscribe,
}));

vi.mock('./components/LandingPage', () => ({
  default: ({ onSelectCozy, onViewProfile }: { onSelectCozy: () => void; onViewProfile: () => void }) => (
    <div>
      <p>landing-view</p>
      <button type="button" onClick={onSelectCozy}>open-library</button>
      <button type="button" onClick={onViewProfile}>open-profile</button>
    </div>
  ),
}));

vi.mock('./components/Login', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>login-view</p>
      <button type="button" onClick={onBack}>login-back</button>
    </div>
  ),
}));

vi.mock('./components/Register', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>register-view</p>
      <button type="button" onClick={onBack}>register-back</button>
    </div>
  ),
}));

vi.mock('./components/UserProfile', () => ({
  default: ({ onBack, onLogout }: { onBack: () => void; onLogout: () => void }) => (
    <div>
      <p>profile-view</p>
      <button type="button" onClick={onBack}>profile-back</button>
      <button type="button" onClick={onLogout}>profile-logout</button>
    </div>
  ),
}));

vi.mock('./components/AccountSettings', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <button type="button" onClick={onBack}>account-back</button>
  ),
}));

vi.mock('./components/AppPreferences', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <button type="button" onClick={onBack}>preferences-back</button>
  ),
}));

vi.mock('./components/LibraryView', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>library-view</p>
      <button type="button" onClick={onBack}>library-back</button>
    </div>
  ),
}));

vi.mock('./components/CozyReader', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <button type="button" onClick={onBack}>reader-back</button>
  ),
}));

describe('App guest-first flow', () => {
  beforeEach(() => {
    firebaseState.reset();
    firebaseState.ensureAnonymousSessionMock.mockReset();
    firebaseState.logOutMock.mockClear();
  });

  it('lands in the product after guest bootstrap instead of redirecting to login', async () => {
    firebaseState.ensureAnonymousSessionMock.mockImplementationOnce(async () => ({ user: null, error: null }));

    render(<App />);

    await waitFor(() => {
      expect(firebaseState.ensureAnonymousSessionMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      firebaseState.emitAuthState({ uid: 'guest-1', isAnonymous: true });
    });

    await screen.findByText('landing-view');
    expect(screen.queryByText('login-view')).not.toBeInTheDocument();
  });

  it('shows the auth choice after logout and can continue with a fresh guest', async () => {
    firebaseState.ensureAnonymousSessionMock.mockImplementation(async () => ({ user: null, error: null }));

    render(<App />);

    await waitFor(() => {
      expect(firebaseState.ensureAnonymousSessionMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      firebaseState.emitAuthState({ uid: 'guest-1', isAnonymous: true });
    });

    await screen.findByText('landing-view');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'open-profile' }));
    await screen.findByText('profile-view');

    await user.click(screen.getByRole('button', { name: 'profile-logout' }));
    await screen.findByText('Session Ended');

    firebaseState.ensureAnonymousSessionMock.mockClear();
    await user.click(screen.getByRole('button', { name: /continue as guest/i }));

    await waitFor(() => {
      expect(firebaseState.ensureAnonymousSessionMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      firebaseState.emitAuthState({ uid: 'guest-2', isAnonymous: true });
    });

    await screen.findByText('landing-view');
  });
});
