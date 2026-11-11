import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const clave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// La sesion de moderacion vive en sessionStorage: se borra al cerrar la
// pestana y no queda en el navegador como en localStorage
export const supabase =
  url && clave
    ? createClient(url, clave, {
        auth: {
          storage: window.sessionStorage,
          storageKey: 'artistica-admin-sesion',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      })
    : null;
