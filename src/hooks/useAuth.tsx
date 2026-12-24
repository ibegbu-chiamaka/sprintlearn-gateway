import {
  useState,
  useEffect,
  useRef,
  useCallback,
  createContext,
  useContext,
  ReactNode,
} from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface Profile {
  id: string;
  user_id: string;
  email: string;
  full_name: string | null;
  role: "student" | "instructor";
  is_verified_expert: boolean | null;
  avatar_url: string | null;
  bio: string | null;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  /** True until the initial session (and, for a signed-in user, their
   * profile + admin-role check) has resolved. */
  loading: boolean;
  /** True while the profile for the current session is being (re)loaded. */
  profileLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    role: "student" | "instructor"
  ) => Promise<{ error: Error | null; session: Session | null; user: User | null }>;
  signOut: () => Promise<void>;
  isAdmin: boolean;
  /** Re-fetch the current user's profile (and admin flag). Resolves to the
   * fresh profile, or null when signed out / no profile row exists. */
  refreshProfile: () => Promise<Profile | null>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  resendVerification: (email: string) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // Refs mirror the latest auth identity so async fetches that resolve after
  // a sign-out / account switch cannot resurrect stale state.
  const currentUserIdRef = useRef<string | null>(null);
  const profileRef = useRef<Profile | null>(null);
  // User id whose profile + admin check have fully resolved, plus the
  // in-flight resolution promise (dedupe getSession vs onAuthStateChange).
  const resolvedUserIdRef = useRef<string | null>(null);
  const resolvingRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);

  const applyProfile = useCallback((next: Profile | null) => {
    profileRef.current = next;
    setProfile(next);
  }, []);

  const fetchProfile = useCallback(
    async (userId: string): Promise<Profile | null> => {
      // The profile row is created by a DB trigger on signup, so right after
      // a fresh sign-up it may lag the session by a moment. Retry briefly
      // before concluding there is no profile.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await supabase
          .from("profiles")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle();

        if (currentUserIdRef.current !== userId) {
          // Signed out or switched accounts while fetching; drop the result.
          return null;
        }

        if (data && !error) {
          const next = data as Profile;
          applyProfile(next);
          return next;
        }

        if (error) {
          console.error("Failed to fetch profile:", error);
          // Keep any profile we already have rather than blanking the UI on
          // a transient error.
          return profileRef.current?.user_id === userId ? profileRef.current : null;
        }

        if (attempt < 2) await delay(300 * (attempt + 1));
      }

      if (currentUserIdRef.current === userId) {
        applyProfile(null);
      }
      return null;
    },
    [applyProfile]
  );

  const checkAdminRole = useCallback(async (userId: string): Promise<boolean> => {
    const { data, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "admin")
      .maybeSingle();

    const admin = !error && !!data;
    if (error) console.error("Failed to check admin role:", error);
    if (currentUserIdRef.current === userId) {
      setIsAdmin(admin);
    }
    return admin;
  }, []);

  /**
   * Resolve profile + admin flag for a session user, keeping `loading` true
   * until both settle so route guards never act on a half-loaded state
   * (e.g. bouncing an admin to the student dashboard). Repeat calls for an
   * already-resolved user (token refresh, duplicate auth events) are no-ops
   * so protected pages don't unmount/remount.
   */
  const ensureResolved = useCallback(
    (userId: string): Promise<void> => {
      if (resolvedUserIdRef.current === userId) return Promise.resolve();
      if (resolvingRef.current?.userId === userId) return resolvingRef.current.promise;

      setLoading(true);
      setProfileLoading(true);

      const promise = (async () => {
        try {
          await Promise.all([fetchProfile(userId), checkAdminRole(userId)]);
        } finally {
          if (currentUserIdRef.current === userId) {
            resolvedUserIdRef.current = userId;
            setProfileLoading(false);
            setLoading(false);
          }
          if (resolvingRef.current?.userId === userId) {
            resolvingRef.current = null;
          }
        }
      })();

      resolvingRef.current = { userId, promise };
      return promise;
    },
    [fetchProfile, checkAdminRole]
  );

  const clearAuthState = useCallback(() => {
    currentUserIdRef.current = null;
    resolvedUserIdRef.current = null;
    resolvingRef.current = null;
    setUser(null);
    setSession(null);
    applyProfile(null);
    setIsAdmin(false);
    setProfileLoading(false);
    setLoading(false);
  }, [applyProfile]);

  const handleSession = useCallback(
    (nextSession: Session | null) => {
      const nextUser = nextSession?.user ?? null;

      if (!nextUser) {
        clearAuthState();
        return;
      }

      const isNewUser = currentUserIdRef.current !== nextUser.id;
      currentUserIdRef.current = nextUser.id;
      setSession(nextSession);
      setUser(nextUser);

      if (isNewUser) {
        // Don't carry the previous account's profile/admin flag over.
        resolvedUserIdRef.current = null;
        applyProfile(null);
        setIsAdmin(false);
        setLoading(true);
        setProfileLoading(true);
      }

      // Defer Supabase queries out of the auth callback to avoid the
      // known onAuthStateChange deadlock.
      setTimeout(() => {
        if (currentUserIdRef.current === nextUser.id) {
          void ensureResolved(nextUser.id);
        }
      }, 0);
    },
    [applyProfile, clearAuthState, ensureResolved]
  );

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      handleSession(nextSession);
    });

    supabase.auth
      .getSession()
      .then(({ data: { session: existingSession } }) => {
        handleSession(existingSession);
      })
      .catch((error) => {
        console.error("Failed to restore session:", error);
        clearAuthState();
      });

    return () => subscription.unsubscribe();
  }, [handleSession, clearAuthState]);

  const refreshProfile = useCallback(async (): Promise<Profile | null> => {
    const userId = currentUserIdRef.current;
    if (!userId) return null;
    setProfileLoading(true);
    try {
      const [freshProfile] = await Promise.all([
        fetchProfile(userId),
        checkAdminRole(userId),
      ]);
      if (currentUserIdRef.current === userId) {
        resolvedUserIdRef.current = userId;
      }
      return freshProfile;
    } finally {
      if (currentUserIdRef.current === userId) {
        setProfileLoading(false);
        setLoading(false);
      }
    }
  }, [fetchProfile, checkAdminRole]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signUp = async (
    email: string,
    password: string,
    fullName: string,
    role: "student" | "instructor"
  ) => {
    const redirectUrl = `${window.location.origin}/`;

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
          role: role,
        },
      },
    });
    // `session` is null when email confirmation is required, and present
    // when the user is signed in immediately — callers use this to show an
    // accurate next step instead of always saying "check your email".
    return { error, session: data.session, user: data.user };
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return { error };
  };

  const resendVerification = async (email: string) => {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${window.location.origin}/` },
    });
    return { error };
  };

  const signOut = async () => {
    try {
      await supabase.auth.signOut();
    } finally {
      clearAuthState();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        profileLoading,
        signIn,
        signUp,
        signOut,
        isAdmin,
        refreshProfile,
        resetPassword,
        resendVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
