/**
 * Firebase Configuration for Storytopia
 * 
 * SETUP INSTRUCTIONS:
 * 1. Go to https://console.firebase.google.com/
 * 2. Create a new project or select an existing one
 * 3. Go to Project Settings > General > Your apps
 * 4. Click "Add app" and select Web (</>)
 * 5. Register the app and copy the firebaseConfig object
 * 6. Replace the placeholder values below with your config
 * 7. Enable Google Sign-In:
 *    - Go to Authentication > Sign-in method
 *    - Enable "Google" provider
 *    - Add your domain to authorized domains
 */

import { initializeApp } from 'firebase/app';
import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signInAnonymously as firebaseSignInAnonymously,
    signOut,
    onAuthStateChanged,
    linkWithPopup,
    linkWithCredential,
    updateProfile,
    EmailAuthProvider,
    type User
} from 'firebase/auth';

// ============================================
// Firebase Configuration
// ============================================
// TODO: Replace with your Firebase project configuration
const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "YOUR_API_KEY",
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "YOUR_PROJECT.firebaseapp.com",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "YOUR_PROJECT_ID",
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "YOUR_PROJECT.appspot.com",
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "YOUR_SENDER_ID",
    appId: import.meta.env.VITE_FIREBASE_APP_ID || "YOUR_APP_ID"
};

import { getFirestore } from 'firebase/firestore';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// Configure Google Provider
googleProvider.setCustomParameters({
    prompt: 'select_account'
});

export type ClientAuthPhase = 'bootstrapping' | 'ready' | 'signed_out_choice';

let clientAuthPhase: ClientAuthPhase = auth.currentUser ? 'ready' : 'bootstrapping';
let authPhaseWaiters: Array<(phase: ClientAuthPhase) => void> = [];

export function setClientAuthPhase(phase: ClientAuthPhase) {
    clientAuthPhase = phase;

    if (authPhaseWaiters.length === 0) {
        return;
    }

    const pendingWaiters = authPhaseWaiters;
    authPhaseWaiters = [];
    pendingWaiters.forEach((resolve) => resolve(phase));
}

export function getClientAuthPhase() {
    return clientAuthPhase;
}

export async function waitForClientAuthPhase(): Promise<ClientAuthPhase> {
    if (clientAuthPhase !== 'bootstrapping') {
        return clientAuthPhase;
    }

    return await new Promise<ClientAuthPhase>((resolve) => {
        authPhaseWaiters.push(resolve);
    });
}

// ============================================
// Auth Functions
// ============================================

/**
 * Sign in with Google popup
 */
export const signInWithGoogle = async () => {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        return { user: result.user, error: null };
    } catch (error: any) {
        console.error('Google sign-in error:', error);
        return { user: null, error: error.message };
    }
};

/**
 * Create or restore an anonymous session for guest users.
 */
export const ensureAnonymousSession = async () => {
    if (auth.currentUser) {
        return { user: auth.currentUser, error: null };
    }

    try {
        const result = await firebaseSignInAnonymously(auth);
        return { user: result.user, error: null };
    } catch (error: any) {
        console.error('Anonymous sign-in error:', error);
        return { user: null, error: getAuthErrorMessage(error.code) };
    }
};

/**
 * Sign in with email and password
 */
export const signInWithEmail = async (email: string, password: string) => {
    try {
        const result = await signInWithEmailAndPassword(auth, email, password);
        return { user: result.user, error: null };
    } catch (error: any) {
        console.error('Email sign-in error:', error);
        return { user: null, error: getAuthErrorMessage(error.code) };
    }
};

/**
 * Create account with email and password
 */
export const registerWithEmail = async (email: string, password: string, displayName?: string) => {
    try {
        const result = await createUserWithEmailAndPassword(auth, email, password);
        if (displayName?.trim()) {
            await updateProfile(result.user, { displayName: displayName.trim() });
        }
        return { user: result.user, error: null };
    } catch (error: any) {
        console.error('Registration error:', error);
        return { user: null, error: getAuthErrorMessage(error.code) };
    }
};

/**
 * Upgrade the current anonymous user with Google while preserving the uid.
 */
export const upgradeAnonymousWithGoogle = async () => {
    const user = auth.currentUser;

    if (!user) {
        return { user: null, error: 'No active guest session found.' };
    }

    if (!user.isAnonymous) {
        return { user, error: null };
    }

    try {
        const result = await linkWithPopup(user, googleProvider);
        return { user: result.user, error: null };
    } catch (error: any) {
        console.error('Anonymous Google upgrade error:', error);
        return { user: null, error: getAuthErrorMessage(error.code) };
    }
};

/**
 * Upgrade the current anonymous user with email/password while preserving the uid.
 */
export const upgradeAnonymousWithEmail = async (
    email: string,
    password: string,
    displayName?: string
) => {
    const user = auth.currentUser;

    if (!user) {
        return { user: null, error: 'No active guest session found.' };
    }

    if (!user.isAnonymous) {
        return { user, error: null };
    }

    try {
        const credential = EmailAuthProvider.credential(email, password);
        const result = await linkWithCredential(user, credential);

        if (displayName?.trim()) {
            await updateProfile(result.user, { displayName: displayName.trim() });
        }

        return { user: result.user, error: null };
    } catch (error: any) {
        console.error('Anonymous email upgrade error:', error);
        return { user: null, error: getAuthErrorMessage(error.code) };
    }
};

/**
 * Sign out the current user
 */
export const logOut = async () => {
    try {
        await signOut(auth);
        return { error: null };
    } catch (error: any) {
        console.error('Sign-out error:', error);
        return { error: error.message };
    }
};

/**
 * Get the current user's ID token for API calls after auth bootstrap finishes.
 */
export const getAuthToken = async (
    options: { waitForReady?: boolean } = {}
): Promise<string | null> => {
    const { waitForReady = true } = options;

    if (waitForReady) {
        const phase = await waitForClientAuthPhase();
        if (phase !== 'ready') {
            return null;
        }
    }

    const user = auth.currentUser;
    if (!user) return null;

    try {
        return await user.getIdToken();
    } catch (error) {
        console.error('Error getting ID token:', error);
        return null;
    }
};

/**
 * Backwards-compatible token getter for any older call sites.
 */
export const getIdToken = async (): Promise<string | null> => {
    return await getAuthToken({ waitForReady: false });
};

/**
 * Subscribe to auth state changes
 */
export const subscribeToAuthChanges = (callback: (user: User | null) => void) => {
    return onAuthStateChanged(auth, callback);
};

// ============================================
// Helper Functions
// ============================================

/**
 * Convert Firebase error codes to user-friendly messages
 */
function getAuthErrorMessage(code: string): string {
    switch (code) {
        case 'auth/admin-restricted-operation':
        case 'auth/operation-not-allowed':
            return 'This sign-in method is not enabled in Firebase yet.';
        case 'auth/invalid-email':
            return 'Invalid email address format.';
        case 'auth/user-disabled':
            return 'This account has been disabled.';
        case 'auth/user-not-found':
            return 'No account found with this email.';
        case 'auth/wrong-password':
            return 'Incorrect password.';
        case 'auth/weak-password':
            return 'Password should be at least 6 characters.';
        case 'auth/too-many-requests':
            return 'Too many failed attempts. Please try again later.';
        case 'auth/popup-closed-by-user':
            return 'Sign-in popup was closed before completing.';
        case 'auth/email-already-in-use':
        case 'auth/credential-already-in-use':
        case 'auth/account-exists-with-different-credential':
            return 'That credential already belongs to another BookLume account. Guest-library merge is not supported yet.';
        default:
            return 'An error occurred. Please try again.';
    }
}

export { auth, db };
export type { User };
