"use client";

import type { Session } from "@supabase/supabase-js";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

type AuthState = { session: Session | null; loading: boolean };
const AuthContext = createContext<AuthState>({ session: null, loading: true });

export function useAuth() {
  return useContext(AuthContext);
}

/** Current access token (refreshed automatically by supabase-js). */
export async function accessToken() {
  const { data } = await supabaseBrowser().auth.getSession();
  return data.session?.access_token ?? null;
}

/** fetch() to our own API with the user's token attached. */
export async function apiFetch(url: string, init: RequestInit = {}) {
  const token = await accessToken();
  return fetch(url, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: true });
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const supabase = supabaseBrowser();
    supabase.auth.getSession().then(({ data }) => setState({ session: data.session, loading: false }));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) =>
      setState({ session, loading: false }),
    );
    return () => sub.subscription.unsubscribe();
  }, []);

  // Only signed-in users get past the login page.
  useEffect(() => {
    if (state.loading) return;
    const onLogin = pathname === "/login";
    if (!state.session && !onLogin) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    if (state.session && onLogin) router.replace("/");
  }, [state, pathname, router]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
