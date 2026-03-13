import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';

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

vi.mock('../lib/firebase', () => ({
  ensureAnonymousSession: firebaseState.ensureAnonymousSessionMock,
  signInWithGoogle: vi.fn(),
  signInWithEmail: vi.fn(),
  registerWithEmail: vi.fn(),
  upgradeAnonymousWithGoogle: vi.fn(),
  upgradeAnonymousWithEmail: vi.fn(),
  logOut: firebaseState.logOutMock,
  getAuthToken: vi.fn(async () => firebaseState.getCurrentUser() ? 'token' : null),
  setClientAuthPhase: vi.fn(),
  subscribeToAuthChanges: firebaseState.subscribe,
}));

function AuthHarness() {
  const { authState, isAnonymous, isGuestReady, user, continueAsGuest, logout } = useAuth();

  return (
    <div>
      <p>{`state:${authState}`}</p>
      <p>{`anonymous:${isAnonymous ? 'yes' : 'no'}`}</p>
      <p>{`guest-ready:${isGuestReady ? 'yes' : 'no'}`}</p>
      <p>{`uid:${user?.uid ?? 'none'}`}</p>
      <button type="button" onClick={() => continueAsGuest()}>continue</button>
      <button type="button" onClick={() => logout()}>logout</button>
    </div>
  );
}

describe('AuthProvider', () => {
  beforeEach(() => {
    firebaseState.reset();
    firebaseState.ensureAnonymousSessionMock.mockReset();
    firebaseState.logOutMock.mockClear();
  });

  it('bootstraps an anonymous session on first visit', async () => {
    firebaseState.ensureAnonymousSessionMock.mockImplementationOnce(async () => ({ user: null, error: null }));

    render(
      <AuthProvider>
        <AuthHarness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(firebaseState.ensureAnonymousSessionMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      firebaseState.emitAuthState({ uid: 'guest-1', isAnonymous: true });
    });

    await screen.findByText('state:ready');
    expect(screen.getByText('anonymous:yes')).toBeInTheDocument();
    expect(screen.getByText('guest-ready:yes')).toBeInTheDocument();
    expect(screen.getByText('uid:guest-1')).toBeInTheDocument();
  });

  it('moves to signed-out choice after logout and can create a fresh guest session', async () => {
    firebaseState.ensureAnonymousSessionMock.mockImplementation(async () => ({ user: null, error: null }));

    render(
      <AuthProvider>
        <AuthHarness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(firebaseState.ensureAnonymousSessionMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      firebaseState.emitAuthState({ uid: 'guest-1', isAnonymous: true });
    });

    await screen.findByText('uid:guest-1');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'logout' }));

    await screen.findByText('state:signed_out_choice');
    expect(screen.getByText('uid:none')).toBeInTheDocument();

    firebaseState.ensureAnonymousSessionMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'continue' }));

    await waitFor(() => {
      expect(firebaseState.ensureAnonymousSessionMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      firebaseState.emitAuthState({ uid: 'guest-2', isAnonymous: true });
    });

    await screen.findByText('uid:guest-2');
    expect(screen.getByText('state:ready')).toBeInTheDocument();
  });
});
