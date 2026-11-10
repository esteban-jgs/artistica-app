import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';

import { api } from '@/lib/api';
import type { Obra, Servicio } from '@/lib/artistas';
import { prepararImagen, subirImagen } from '@/lib/medios';
import type { Pagina } from '@/lib/publicaciones';

// Respuestas de la API (schemas/catalogo.py y perfiles.py)
export type Limites = {
  plan: 'taller' | 'estudio';
  servicios_activos: number;
  // Nulo: sin limite
  limite_servicios_activos: number | null;
  obras_disponibles: number;
  limite_obras_disponibles: number | null;
};

export type Onboarding = {
  estado: 'no_iniciado' | 'pendiente' | 'completado' | 'rechazado';
  url_onboarding: string | null;
  puede_cobrar: boolean;
};

export type ServicioNuevo = {
  titulo: string;
  descripcion?: string;
  precio_base: string;
  tipo: 'encargo' | 'evento';
  activo?: boolean;
};

const MIS_SERVICIOS = ['servicios', 'mios'] as const;

export type ObraNueva = {
  titulo: string;
  descripcion?: string;
  categorias: string[];
  estado: 'exhibicion' | 'disponible';
  // Solo en una obra disponible: el precio fijo de "La quiero"
  precio?: string;
};

type Foto = { uri: string; width: number; height: number };

// Las obras del artista: la galeria publica trae exhibicion, disponible y vendida
export function useMisObras(handle: string, enabled: boolean) {
  return useQuery({
    queryKey: ['obras', 'mias', handle],
    queryFn: async () => (await api<Pagina<Obra>>(`/artistas/${handle}/obras`)).items,
    enabled,
  });
}

export function useObras() {
  const queryClient = useQueryClient();
  const refrescar = () => {
    queryClient.invalidateQueries({ queryKey: ['obras', 'mias'] });
    queryClient.invalidateQueries({ queryKey: ['catalogo', 'limites'] });
    queryClient.invalidateQueries({ queryKey: ['artista'] });
  };
  const crear = useMutation({
    // La imagen sigue los tres pasos de D12 antes de crear la obra
    mutationFn: async ({ datos, foto }: { datos: ObraNueva; foto: Foto }) => {
      const medio = await subirImagen(await prepararImagen(foto));
      return api<Obra>('/obras', { method: 'POST', body: { ...datos, medios: [medio] } });
    },
    onSuccess: refrescar,
  });
  const actualizar = useMutation({
    mutationFn: ({ id, cambios }: { id: string; cambios: Partial<ObraNueva> }) =>
      api<Obra>(`/obras/${id}`, { method: 'PATCH', body: cambios }),
    onSuccess: refrescar,
  });
  const borrar = useMutation({
    mutationFn: (id: string) => api<void>(`/obras/${id}`, { method: 'DELETE' }),
    onSuccess: refrescar,
  });
  return { crear, actualizar, borrar };
}

export function useMisServicios(enabled: boolean) {
  return useQuery({
    queryKey: MIS_SERVICIOS,
    // Un artista tiene pocos servicios: la primera pagina alcanza
    queryFn: async () => (await api<Pagina<Servicio>>('/servicios/mios')).items,
    enabled,
  });
}

export function useLimites(enabled: boolean) {
  return useQuery({ queryKey: ['catalogo', 'limites'], queryFn: () => api<Limites>('/catalogo/limites'), enabled });
}

export function useServicios() {
  const queryClient = useQueryClient();
  const refrescar = () => {
    queryClient.invalidateQueries({ queryKey: MIS_SERVICIOS });
    queryClient.invalidateQueries({ queryKey: ['catalogo', 'limites'] });
    queryClient.invalidateQueries({ queryKey: ['artista'] });
  };
  const crear = useMutation({
    mutationFn: (datos: ServicioNuevo) => api<Servicio>('/servicios', { method: 'POST', body: datos }),
    onSuccess: refrescar,
  });
  const actualizar = useMutation({
    mutationFn: ({ id, cambios }: { id: string; cambios: Partial<ServicioNuevo> }) =>
      api<Servicio>(`/servicios/${id}`, { method: 'PATCH', body: cambios }),
    onSuccess: refrescar,
  });
  const borrar = useMutation({
    mutationFn: (id: string) => api<void>(`/servicios/${id}`, { method: 'DELETE' }),
    onSuccess: refrescar,
  });
  return { crear, actualizar, borrar };
}

// El estado de la cuenta de cobro. Consultarlo tambien la sincroniza con la pasarela
export function useOnboarding(enabled: boolean) {
  return useQuery({
    queryKey: ['perfil', 'onboarding'],
    queryFn: () => api<Onboarding>('/perfiles/yo/onboarding'),
    enabled,
  });
}

// Abre la pagina de la pasarela (en la demo, una pagina de la propia API) y al
// cerrarla vuelve a consultar el estado
export function useIniciarOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const inicio = await api<Onboarding>('/perfiles/yo/onboarding', { method: 'POST' });
      if (inicio.url_onboarding) await WebBrowser.openBrowserAsync(inicio.url_onboarding);
      return api<Onboarding>('/perfiles/yo/onboarding');
    },
    onSuccess: (estado) => queryClient.setQueryData(['perfil', 'onboarding'], estado),
  });
}
