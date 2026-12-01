import { track } from '@/src/lib/telemetry';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ClerkProvider,
  useAuth as useClerkSession,
  useClerk,
  useSignIn,
  useSignUp,
  useUser,
} from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import * as authApi from '@/src/api/auth';
import { clearToken, getToken as getStoredToken, setToken } from '@/src/api/tokenStorage';
import { setAuthTokenProvider } from '@/src/api/http';
import type { Credentials } from '@/src/api/auth';
import { enableMockApi } from '@/src/api/mock';
import { DEV_LOGIN_ENABLED, DEV_USER, USE_MOCK_API } from '@/src/lib/devBypass';
import type { User } from '@/src/types';

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;
  login: (credentials: Credentials) => Promise<AuthActionResult>;
  register: (credentials: Credentials) => Promise<AuthActionResult>;
  verificationPending: boolean;
  verificationEmail: string | null;
  verifyEmail: (code: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  cancelVerification: () => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  /** Dev-only: signs in as a throwaway mock user. Undefined outside the dev bypass. */
  devLogin?: () => Promise<void>;
}

export type AuthActionResult = 'authenticated' | 'verification_required';
type VerificationKind = 'signup' | 'signin';

const AuthContext = createContext<AuthContextValue | null>(null);

function MockAuthProvider({
  children,
  autoDevLogin = false,
}: {
  children: React.ReactNode;
  /** Sign in the dev user on mount (used when switching over from the real API). */
  autoDevLogin?: boolean;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const devLoginRef = React.useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    (async () => {
      if (autoDevLogin) {
        try {
          await devLoginRef.current();
        } catch {
          // Fall through to the login screen with the mock API active.
        }
        setIsLoading(false);
        return;
      }
      const token = await getStoredToken();
      // We don't persist the user profile separately; a stored token is enough
      // to consider the session valid until the API rejects it.
      if (token) setUser({ id: 'restored', email: '' });
      setIsLoading(false);
    })();
  }, []);

  const login = useCallback(async (credentials: Credentials): Promise<AuthActionResult> => {
    setError(null);
    try {
      const { token, user } = await authApi.login(credentials);
      await setToken(token);
      setUser(user);
      return 'authenticated';
    } catch (e: any) {
      const message = e?.response?.data?.message ?? 'Could not log in. Please try again.';
      setError(message);
      throw new Error(message);
    }
  }, []);

  const register = useCallback(async (credentials: Credentials): Promise<AuthActionResult> => {
    setError(null);
    try {
      const { token, user } = await authApi.register(credentials);
      await setToken(token);
      setUser(user);
      return 'authenticated';
    } catch (e: any) {
      const message = e?.response?.data?.message ?? 'Could not create your account.';
      setError(message);
      throw new Error(message);
    }
  }, []);

  const devLogin = useCallback(async () => {
    // The mock user store is in memory, so log in if the user already exists
    // (same session) and otherwise create it.
    let result;
    try {
      result = await authApi.login(DEV_USER);
    } catch {
      result = await authApi.register(DEV_USER);
    }
    await setToken(result.token);
    setUser(result.user);
  }, []);
  devLoginRef.current = devLogin;

  const logout = useCallback(async () => {
    await clearToken();
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const deleteAccount = useCallback(async () => {
    await authApi.deleteAccount();
    await clearToken();
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        error,
        login,
        register,
        verificationPending: false,
        verificationEmail: null,
        verifyEmail: async () => undefined,
        resendVerification: async () => undefined,
        cancelVerification: async () => undefined,
        logout,
        deleteAccount,
        devLogin: DEV_LOGIN_ENABLED ? devLogin : undefined,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

const USE_MOCK = USE_MOCK_API;
const CLERK_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Dev login flips this on: the real providers unmount and the mock takes over.
  const [devSession, setDevSession] = useState(false);
  const startDevSession = useCallback(async () => {
    enableMockApi();
    setDevSession(true);
  }, []);

  if (USE_MOCK) return <MockAuthProvider>{children}</MockAuthProvider>;
  if (devSession) return <MockAuthProvider autoDevLogin>{children}</MockAuthProvider>;
  if (!CLERK_PUBLISHABLE_KEY) {
    return (
      <UnconfiguredAuthProvider onDevLogin={startDevSession}>{children}</UnconfiguredAuthProvider>
    );
  }
  return (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} tokenCache={tokenCache}>
      <ClerkAuthProvider onDevLogin={startDevSession}>{children}</ClerkAuthProvider>
    </ClerkProvider>
  );
}

function UnconfiguredAuthProvider({
  children,
  onDevLogin,
}: {
  children: React.ReactNode;
  onDevLogin: () => Promise<void>;
}) {
  const message = 'Add EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY to use the production API.';
  const reject = async (): Promise<never> => {
    throw new Error(message);
  };
  return (
    <AuthContext.Provider
      value={{
        user: null,
        isLoading: false,
        isAuthenticated: false,
        error: message,
        login: reject,
        register: reject,
        verificationPending: false,
        verificationEmail: null,
        verifyEmail: reject,
        resendVerification: reject,
        cancelVerification: async () => undefined,
        logout: async () => undefined,
        deleteAccount: reject,
        devLogin: DEV_LOGIN_ENABLED ? onDevLogin : undefined,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

function clerkMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    if ('longMessage' in error && typeof error.longMessage === 'string') return error.longMessage;
    if ('message' in error && typeof error.message === 'string') return error.message;
  }
  return fallback;
}

function ClerkAuthProvider({
  children,
  onDevLogin,
}: {
  children: React.ReactNode;
  onDevLogin: () => Promise<void>;
}) {
  const { isLoaded, isSignedIn, getToken } = useClerkSession({
    treatPendingAsSignedOut: false,
  });
  const { user: clerkUser, isLoaded: isUserLoaded } = useUser();
  const { signOut } = useClerk();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [verificationKind, setVerificationKind] = useState<VerificationKind | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  useEffect(() => {
    setAuthTokenProvider(() => getToken());
    return () => setAuthTokenProvider();
  }, [getToken]);

  const user = useMemo<User | null>(() => {
    if (!isSignedIn || !clerkUser) return null;
    return {
      id: clerkUser.id,
      email: clerkUser.primaryEmailAddress?.emailAddress ?? '',
    };
  }, [clerkUser, isSignedIn]);

  const login = useCallback(
    async ({ email, password }: Credentials): Promise<AuthActionResult> => {
      setError(null);
      const result = await signIn.password({ identifier: email, password });
      if (result.error) {
        const code = (result.error as { code?: string }).code ?? '';
        track('login_failed', {
          reason: /password_incorrect|identifier_not_found|invalid/.test(code)
            ? 'invalid_credentials'
            : /network/i.test(code)
              ? 'network'
              : 'other',
        });
        const message = clerkMessage(result.error, 'Could not log in. Please try again.');
        setError(message);
        throw new Error(message);
      }
      if (signIn.status === 'complete') {
        const finalized = await signIn.finalize();
        if (finalized.error) throw new Error(clerkMessage(finalized.error, 'Could not finish login.'));
        track('login_succeeded');
        return 'authenticated';
      }
      if (signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust') {
        const sent = await signIn.mfa.sendEmailCode();
        if (sent.error) throw new Error(clerkMessage(sent.error, 'Could not send the verification code.'));
        track('login_verification_required');
        setVerificationKind('signin');
        setVerificationEmail(email);
        return 'verification_required';
      }
      throw new Error('This account requires an authentication step the app does not support yet.');
    },
    [signIn],
  );

  const register = useCallback(
    async ({ email, password }: Credentials): Promise<AuthActionResult> => {
      setError(null);
      track('signup_started');
      const result = await signUp.password({ emailAddress: email, password });
      if (result.error) {
        const message = clerkMessage(result.error, 'Could not create your account.');
        setError(message);
        throw new Error(message);
      }
      if (signUp.status === 'complete') {
        const finalized = await signUp.finalize();
        if (finalized.error) throw new Error(clerkMessage(finalized.error, 'Could not finish sign up.'));
        track('signup_completed');
        return 'authenticated';
      }
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) throw new Error(clerkMessage(sent.error, 'Could not send the verification code.'));
      track('signup_verification_sent');
      setVerificationKind('signup');
      setVerificationEmail(email);
      return 'verification_required';
    },
    [signUp],
  );

  const verifyEmail = useCallback(
    async (code: string) => {
      setError(null);
      if (verificationKind === 'signup') {
        const result = await signUp.verifications.verifyEmailCode({ code });
        if (result.error) throw new Error(clerkMessage(result.error, 'That code is not valid.'));
        if (signUp.status !== 'complete') throw new Error('Email verification is not complete.');
        const finalized = await signUp.finalize();
        if (finalized.error) throw new Error(clerkMessage(finalized.error, 'Could not finish sign up.'));
        track('signup_completed');
      } else if (verificationKind === 'signin') {
        const result = await signIn.mfa.verifyEmailCode({ code });
        if (result.error) throw new Error(clerkMessage(result.error, 'That code is not valid.'));
        if (signIn.status !== 'complete') throw new Error('Sign-in verification is not complete.');
        const finalized = await signIn.finalize();
        if (finalized.error) throw new Error(clerkMessage(finalized.error, 'Could not finish login.'));
        track('login_succeeded');
      } else {
        throw new Error('There is no verification in progress.');
      }
      setVerificationKind(null);
      setVerificationEmail(null);
    },
    [signIn, signUp, verificationKind],
  );

  const resendVerification = useCallback(async () => {
    const result = verificationKind === 'signup'
      ? await signUp.verifications.sendEmailCode()
      : verificationKind === 'signin'
        ? await signIn.mfa.sendEmailCode()
        : null;
    if (!result) throw new Error('There is no verification in progress.');
    if (result.error) throw new Error(clerkMessage(result.error, 'Could not resend the code.'));
  }, [signIn, signUp, verificationKind]);

  const cancelVerification = useCallback(async () => {
    if (verificationKind === 'signup') await signUp.reset();
    if (verificationKind === 'signin') await signIn.reset();
    setVerificationKind(null);
    setVerificationEmail(null);
    setError(null);
  }, [signIn, signUp, verificationKind]);

  const logout = useCallback(async () => {
    track('logout');
    await signOut();
    queryClient.clear();
  }, [queryClient, signOut]);

  const deleteAccount = useCallback(async () => {
    await authApi.deleteAccount();
    track('account_deleted');
    queryClient.clear();
    try {
      await signOut();
    } catch {
      // The backend may already have deleted the Clerk identity.
    }
  }, [queryClient, signOut]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading: !isLoaded || !isUserLoaded,
        isAuthenticated: Boolean(isSignedIn),
        error,
        login,
        register,
        verificationPending: verificationKind !== null,
        verificationEmail,
        verifyEmail,
        resendVerification,
        cancelVerification,
        logout,
        deleteAccount,
        devLogin: DEV_LOGIN_ENABLED ? onDevLogin : undefined,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
