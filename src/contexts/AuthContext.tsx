import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { trackEvent } from '@/hooks/useAnalytics';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({ user: null, session: null, loading: true, signOut: async () => {} });

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const userIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const prevUserId = userIdRef.current;
      userIdRef.current = session?.user?.id;
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);

      if (event === 'SIGNED_IN') {
        const uid = session?.user?.id;
        const provider = session?.user?.app_metadata?.provider ?? 'email';
        // Defer analytics outside onAuthStateChange to avoid Supabase auth lock deadlocks
        setTimeout(() => {
          trackEvent('login', uid, { properties: { provider } });
        }, 0);
      } else if (event === 'SIGNED_OUT') {
        setTimeout(() => {
          trackEvent('logout', prevUserId);
        }, 0);
      }
    });

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        userIdRef.current = session?.user?.id;
        setSession(session);
        setUser(session?.user ?? null);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to get auth session:', err);
        setLoading(false);
      });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    trackEvent('logout', userIdRef.current ?? user?.id);
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};