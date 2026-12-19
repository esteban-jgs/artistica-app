import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';

import { supabase } from '@/lib/supabase';

type AuthState = {
  session: Session | null;
  isLoading: boolean;
  setSession: (session: Session | null) => void;
  setLoading: (isLoading: boolean) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  session: null,
  isLoading: supabase !== null,
  setSession: (session) => set({ session }),
  setLoading: (isLoading) => set({ isLoading }),
}));

// Se llama una vez desde el layout raiz. Devuelve la funcion para desuscribirse
export function listenToAuth() {
  if (!supabase) return () => {};
  const { setSession, setLoading } = useAuthStore.getState();

  supabase.auth
    .getSession()
    .then(({ data }) => setSession(data.session))
    .finally(() => setLoading(false));

  const { data } = supabase.auth.onAuthStateChange((_event, session) => setSession(session));
  return () => data.subscription.unsubscribe();
}
