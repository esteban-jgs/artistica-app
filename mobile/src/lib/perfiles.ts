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
    photo: previo?.photo ?? null,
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
