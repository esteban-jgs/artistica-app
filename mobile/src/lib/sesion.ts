import { ApiError } from '@/lib/api';
import { aPerfilDeLaApp, hacerseArtista, obtenerMiPerfil, registrarPerfil } from '@/lib/perfiles';
import { reiniciarVistas } from '@/lib/metricas';
import { queryClient } from '@/lib/query-client';
import { supabase } from '@/lib/supabase';
import { useAvisosStore } from '@/stores/avisos-store';
import { useCommissionsStore } from '@/stores/commissions-store';
import { useLibraryStore } from '@/stores/library-store';
import { useProfileStore } from '@/stores/profile-store';

// Lo que se guarda en la cuenta de Auth al registrarse, para completar el
// perfil despues si Supabase pide confirmar el correo antes de dar sesion
export type DatosPendientes = { nombre?: string; handle?: string; es_artista?: boolean };

export type ResultadoPerfil = 'listo' | 'sin_perfil' | 'suspendida';

/** A dónde va cada resultado al entrar. */
export const DESTINO: Record<ResultadoPerfil, '/home' | '/registro' | '/suspendida'> = {
  listo: '/home',
  sin_perfil: '/registro',
  suspendida: '/suspendida',
};

function traducirErrorAuth(message: string) {
  if (/invalid login credentials/i.test(message)) return 'El correo o la contraseña no coinciden.';
  if (/email not confirmed/i.test(message)) return 'Confirmá tu correo antes de ingresar.';
  if (/already registered/i.test(message)) return 'Ya hay una cuenta con ese correo.';
  if (/password/i.test(message)) return 'La contraseña no cumple los requisitos.';
  if (/rate limit/i.test(message)) return 'Demasiados intentos. Esperá un momento.';
  return message;
}

function requireSupabase() {
  if (!supabase) throw new Error('La app no está conectada al servidor.');
  return supabase;
}

// Trae GET /perfiles/yo al store. El 404 significa que la cuenta existe en
// Auth pero falta el perfil: la app manda al registro a completarlo
export async function cargarMiPerfil(): Promise<ResultadoPerfil> {
  try {
    const perfil = await obtenerMiPerfil();
    const store = useProfileStore.getState();
    store.setProfile(aPerfilDeLaApp(perfil, store.isDemo ? undefined : store.profile));
    return perfil.suspendida ? 'suspendida' : 'listo';
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return 'sin_perfil';
    throw error;
  }
}

export async function ingresar(email: string, password: string): Promise<ResultadoPerfil> {
  const { error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(traducirErrorAuth(error.message));
  // Una cuenta real no arrastra las comisiones de la demo
  useCommissionsStore.getState().clearAccount();
  return cargarMiPerfil();
}

// Devuelve false si Supabase pide confirmar el correo: no hay sesion todavia
export async function crearCuenta(email: string, password: string, pendientes: DatosPendientes) {
  const { data, error } = await requireSupabase().auth.signUp({
    email: email.trim(),
    password,
    options: { data: pendientes },
  });
  if (error) throw new Error(traducirErrorAuth(error.message));
  return data.session !== null;
}

export async function completarPerfil(datos: { handle: string; nombre: string; esArtista: boolean }) {
  let perfil = await registrarPerfil({ handle: datos.handle, nombre: datos.nombre });
  if (datos.esArtista) perfil = await hacerseArtista();
  useCommissionsStore.getState().clearAccount();
  useProfileStore.getState().setProfile(aPerfilDeLaApp(perfil));
}

export async function datosPendientes(): Promise<DatosPendientes | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return (data.session?.user.user_metadata as DatosPendientes | undefined) ?? null;
}

export async function cerrarSesion() {
  if (supabase) await supabase.auth.signOut();
  queryClient.clear();
  reiniciarVistas();
  // Guardados y me gusta llevan nombres de artistas: no quedan en el telefono de la cuenta anterior
  useLibraryStore.getState().clear();
  useAvisosStore.getState().clear();
  useProfileStore.getState().signIn();
}
