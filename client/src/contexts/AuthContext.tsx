import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
    ClientAuthPhase,
    User,
    subscribeToAuthChanges,
    ensureAnonymousSession,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    upgradeAnonymousWithGoogle,
    upgradeAnonymousWithEmail,
    logOut,
    getAuthToken,
    setClientAuthPhase
} from '../lib/firebase';

// ============================================
// Types
// ============================================
interface AuthContextType {
    user: User | null;
    loading: boolean;
    authState: ClientAuthPhase;
    isAnonymous: boolean;
    isGuestReady: boolean;
    error: string | null;
    // Auth methods
    loginWithGoogle: () => Promise<boolean>;
    loginWithEmail: (email: string, password: string) => Promise<boolean>;
    register: (email: string, password: string, displayName?: string) => Promise<boolean>;
    upgradeWithGoogle: () => Promise<boolean>;
    upgradeWithEmail: (email: string, password: string, displayName?: string) => Promise<boolean>;
    continueAsGuest: () => Promise<boolean>;
    logout: () => Promise<void>;
    // Token for API calls
    getToken: () => Promise<string | null>;
    // Clear error
    clearError: () => void;
}

// ============================================
// Context
// ============================================
const AuthContext = createContext<AuthContextType | undefined>(undefined);

// ============================================
// Provider Component
// ============================================
export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [authState, setAuthState] = useState<ClientAuthPhase>('bootstrapping');
    const [error, setError] = useState<string | null>(null);
    const isCreatingGuestRef = useRef(false);
    const autoGuestBootstrapRef = useRef(true);

    const syncAuthState = useCallback((nextState: ClientAuthPhase) => {
        setAuthState(nextState);
        setClientAuthPhase(nextState);
    }, []);

    const enterReadyState = useCallback((nextUser: User) => {
        setUser(nextUser);
        isCreatingGuestRef.current = false;
        autoGuestBootstrapRef.current = true;
        setError(null);
        syncAuthState('ready');
    }, [syncAuthState]);

    const enterSignedOutChoice = useCallback((nextError: string | null = null) => {
        setUser(null);
        isCreatingGuestRef.current = false;
        setError(nextError);
        syncAuthState('signed_out_choice');
    }, [syncAuthState]);

    const bootstrapGuestSession = useCallback(async (): Promise<boolean> => {
        if (isCreatingGuestRef.current) {
            return true;
        }

        isCreatingGuestRef.current = true;
        syncAuthState('bootstrapping');
        setError(null);

        const result = await ensureAnonymousSession();

        if (result.error) {
            enterSignedOutChoice(result.error);
            return false;
        }

        return true;
    }, [enterSignedOutChoice, syncAuthState]);

    // Subscribe to auth state changes
    useEffect(() => {
        let isMounted = true;
        syncAuthState('bootstrapping');

        const unsubscribe = subscribeToAuthChanges(async (nextUser) => {
            if (!isMounted) {
                return;
            }

            if (nextUser) {
                enterReadyState(nextUser);
                return;
            }

            setUser(null);

            if (!autoGuestBootstrapRef.current) {
                enterSignedOutChoice();
                return;
            }

            if (isCreatingGuestRef.current) {
                return;
            }

            const started = await bootstrapGuestSession();

            if (!isMounted || started) {
                return;
            }
        });

        return () => {
            isMounted = false;
            unsubscribe();
        };
    }, [bootstrapGuestSession, enterReadyState, enterSignedOutChoice, syncAuthState]);

    // Auth methods
    const loginWithGoogle = async (): Promise<boolean> => {
        setError(null);
        const result = user?.isAnonymous
            ? await upgradeAnonymousWithGoogle()
            : await signInWithGoogle();
        if (result.error) {
            setError(result.error);
            return false;
        }
        return true;
    };

    const loginWithEmail = async (email: string, password: string): Promise<boolean> => {
        setError(null);
        if (user?.isAnonymous) {
            setError('Guest sessions can only be saved as a new account. Use Save Library instead.');
            return false;
        }
        const result = await signInWithEmail(email, password);
        if (result.error) {
            setError(result.error);
            return false;
        }
        return true;
    };

    const register = async (email: string, password: string, displayName?: string): Promise<boolean> => {
        setError(null);
        const result = user?.isAnonymous
            ? await upgradeAnonymousWithEmail(email, password, displayName)
            : await registerWithEmail(email, password, displayName);
        if (result.error) {
            setError(result.error);
            return false;
        }
        return true;
    };

    const upgradeWithGoogle = async (): Promise<boolean> => {
        setError(null);
        const result = await upgradeAnonymousWithGoogle();
        if (result.error) {
            setError(result.error);
            return false;
        }
        return true;
    };

    const upgradeWithEmail = async (
        email: string,
        password: string,
        displayName?: string
    ): Promise<boolean> => {
        setError(null);
        const result = await upgradeAnonymousWithEmail(email, password, displayName);
        if (result.error) {
            setError(result.error);
            return false;
        }
        return true;
    };

    const continueAsGuest = async (): Promise<boolean> => {
        autoGuestBootstrapRef.current = true;
        return await bootstrapGuestSession();
    };

    const logout = async (): Promise<void> => {
        setError(null);
        autoGuestBootstrapRef.current = false;
        const result = await logOut();
        if (result.error) {
            autoGuestBootstrapRef.current = true;
            setError(result.error);
        }
    };

    const getToken = async (): Promise<string | null> => {
        return await getAuthToken();
    };

    const clearError = () => setError(null);
    const loading = authState === 'bootstrapping';

    const value: AuthContextType = {
        user,
        loading,
        authState,
        isAnonymous: Boolean(user?.isAnonymous),
        isGuestReady: authState === 'ready' && Boolean(user),
        error,
        loginWithGoogle,
        loginWithEmail,
        register,
        upgradeWithGoogle,
        upgradeWithEmail,
        continueAsGuest,
        logout,
        getToken,
        clearError
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

// ============================================
// Hook
// ============================================
export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
