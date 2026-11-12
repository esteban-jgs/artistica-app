import { api } from '@/lib/api';
import { separarCategorias } from '@/lib/categorias';
import type { OwnProfile } from '@/stores/profile-store';

// Respuesta de GET /perfiles/yo (backend/src/schemas/perfiles.py)
export type PerfilPropio = {
  // Lo necesita POST /consultas (lote 12)
  id: string;
  handle: string;
  nombre: string;
  bio: string | null;
  categorias: string[];
  provincia: string | null;
  es_artista: boolean;
  verificado: boolean;
  rol: 'publico' | 'artista' | 'admin';
  plan: string | null;
  tarifa_porcentaje: string | null;
  onboarding: string;
  puede_cobrar: boolean;
  // Lote 14b: URL publica de la foto, o null
  foto_url?: string | null;
  // Lote 17b: moderacion la suspendio; la app muestra el aviso en vez de la cuenta
  suspendida?: boolean;
};

export type ActualizacionPerfil = Partial<{
  handle: string;
  nombre: string;
  bio: string;
  categorias: string[];
  provincia: string | null;
}>;

export const obtenerMiPerfil = () => api<PerfilPropio>('/perfiles/yo');

export const registrarPerfil = (datos: { handle: string; nombre: string }) =>
  api<PerfilPropio>('/perfiles', { method: 'POST', body: datos });

export const actualizarMiPerfil = (cambios: ActualizacionPerfil) =>
  api<PerfilPropio>('/perfiles/yo', { method: 'PATCH', body: cambios });

export const hacerseArtista = () => api<PerfilPropio>('/perfiles/yo/artista', { method: 'POST' });

// Foto de perfil (lote 14b): primero se sube como cualquier medio
export const ponerFoto = (medioId: string) =>
  api<PerfilPropio>('/perfiles/yo/foto', { method: 'PUT', body: { medio_id: medioId } });

export const quitarFoto = () => api<PerfilPropio>('/perfiles/yo/foto', { method: 'DELETE' });

// Plan del artista. En la demo no se cobra: el backend cambia el plan directo
export const cambiarPlan = (plan: 'taller' | 'estudio') =>
  api<PerfilPropio>('/perfiles/yo/plan', { method: 'PUT', body: { plan } });

// El backend todavia no guarda la ficha de comision ni el "sobre mi": esos
// campos se conservan del perfil que ya tenia la app
export function aPerfilDeLaApp(perfil: PerfilPropio, previo?: OwnProfile): OwnProfile {
  return {
    name: perfil.nombre,
    handle: perfil.handle,
    initial: perfil.nombre.charAt(0).toUpperCase(),
    color: previo?.color ?? 'verde',
    isArtist: perfil.es_artista,
    verified: perfil.verificado,
    // La foto sale de la API; la demo conserva la suya
    photo: perfil.foto_url ?? null,
    ...separarCategorias(perfil.categorias),
    bio: perfil.bio ?? '',
    about: previo?.about ?? '',
    place: perfil.provincia ?? 'Costa Rica',
    commissionsOpen: previo?.commissionsOpen ?? false,
    priceLow: previo?.priceLow ?? 20,
    priceHigh: previo?.priceHigh ?? 60,
    openUntil: previo?.openUntil ?? '',
    stats: null,
  };
}
