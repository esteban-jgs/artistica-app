import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import 'react-native-url-polyfill/auto';

import { almacenSeguro } from '@/lib/almacen-seguro';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

// Solo para Auth: los datos se piden a la API, nunca a las tablas con la anon key.
// Sin variables de entorno queda en null y la app corre con la cuenta de la demo.
export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          // Cifrado del sistema, no AsyncStorage: ver lib/almacen-seguro.ts
          storage: almacenSeguro,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          // Sin esto, dos pedidos a la vez pueden refrescar el token en paralelo:
          // el segundo usa un refresh token ya gastado, Supabase lo rechaza y
          // borra la sesion guardada, y la app vuelve a pedir ingresar
          lock: processLock,
        },
      })
    : null;

// En React Native el refresco del token solo corre con la app en primer plano
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
