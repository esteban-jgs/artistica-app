import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { type ImagenPublica, type Pagina, type Publicacion, TERMINO_MINIMO } from '@/lib/publicaciones';

// Respuestas de la API (schemas/perfiles.py, social.py y catalogo.py)
export type PerfilPublico = {
  id: string;
  handle: string;
  nombre: string;
  bio: string | null;
  categorias: string[];
  provincia: string | null;
  es_artista: boolean;
  verificado: boolean;
  foto_url?: string | null;
};

// foto_url: lote 14b. Opcional para los datos de la demo, que no la traen
export type PerfilResumido = { handle: string; nombre: string; verificado: boolean; es_artista: boolean; foto_url?: string | null };

// GET /buscar/artistas: por nombre o @usuario. La usan Explorar y reportar
export const buscarArtistas = (termino: string, signal?: AbortSignal) =>
  api<Pagina<PerfilResumido>>(`/buscar/artistas?q=${encodeURIComponent(termino)}`, { signal });

// Solo artistas, y solo desde la cantidad minima de letras de cualquier busqueda
export function useArtistasBuscados(termino: string, enabled: boolean, cuantos = 5) {
  const busqueda = termino.trim();
  const activa = enabled && busqueda.length >= TERMINO_MINIMO;
  const consulta = useQuery({
    queryKey: ['buscar', 'artistas', busqueda],
    queryFn: ({ signal }) => buscarArtistas(busqueda, signal),
    enabled: activa,
  });
  const artistas = activa ? (consulta.data?.items ?? []).filter((p) => p.es_artista).slice(0, cuantos) : [];
  return { activa, artistas, cargando: activa && consulta.isFetching, error: activa && consulta.isError };
}

export type ResumenSocial = { seguidores: number; siguiendo: number; lo_sigo: boolean | null };

export type Obra = {
  id: string;
  artista_id: string;
  artista_handle: string;
  titulo: string;
  descripcion: string | null;
  estado: 'exhibicion' | 'disponible' | 'vendida';
  precio: string | null;
  categorias: string[];
  medios: ImagenPublica[];
  created_at: string;
};

export type Servicio = {
  id: string;
  artista_id: string;
  artista_handle: string;
  titulo: string;
  descripcion: string | null;
  precio_base: string;
  tipo: 'encargo' | 'evento';
  activo: boolean;
};

export type ListaSocial = 'seguidores' | 'siguiendo';

const cursor = (valor?: string) => (valor ? `?cursor=${encodeURIComponent(valor)}` : '');

// Las paginas de una lista por cursor, con carga infinita
function usePaginado<T>(key: readonly unknown[], ruta: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => api<Pagina<T>>(`${ruta}${cursor(pageParam)}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.siguiente_cursor ?? undefined,
    enabled,
  });
}

export function useArtista(handle: string, enabled: boolean) {
  const perfil = useQuery({
    queryKey: ['artista', handle, 'perfil'],
    queryFn: () => api<PerfilPublico>(`/perfiles/${handle}`),
    enabled,
  });
  const social = useQuery({
    queryKey: ['artista', handle, 'social'],
    queryFn: () => api<ResumenSocial>(`/perfiles/${handle}/social`),
    enabled,
  });
  const publicaciones = usePaginado<Publicacion>(
    ['artista', handle, 'publicaciones'],
    `/artistas/${handle}/publicaciones`,
    enabled,
  );
  const obras = usePaginado<Obra>(['artista', handle, 'obras'], `/artistas/${handle}/obras`, enabled);
  const servicios = usePaginado<Servicio>(['artista', handle, 'servicios'], `/artistas/${handle}/servicios`, enabled);
  return { perfil, social, publicaciones, obras, servicios };
}

// Las publicaciones de un artista, con la misma clave que su perfil publico:
// lo que se publica o comenta desde una pantalla queda al dia en la otra
export function usePublicacionesDe(handle: string, enabled: boolean) {
  return usePaginado<Publicacion>(['artista', handle, 'publicaciones'], `/artistas/${handle}/publicaciones`, enabled);
}

export function useListaSocial(handle: string, lista: ListaSocial) {
  return usePaginado<PerfilResumido>(['artista', handle, lista], `/perfiles/${handle}/${lista}`, true);
}

export function useObra(obraId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['obras', obraId],
    queryFn: () => api<Obra>(`/obras/${obraId}`),
    enabled: enabled && Boolean(obraId),
  });
}

// Obras con un estilo parecido (lote 11b, similitud por embeddings). Lista
// simple, no paginada; vacia si la obra todavia no tiene su embedding
export function useSimilares(obraId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['obras', obraId, 'similares'],
    queryFn: () => api<Obra[]>(`/obras/${obraId}/similares?limite=6`),
    enabled: enabled && Boolean(obraId),
    staleTime: 5 * 60 * 1000,
  });
}

// Seguir es optimista: el boton y el contador cambian al instante
export function useSeguir(handle: string) {
  const queryClient = useQueryClient();
  const key = ['artista', handle, 'social'];

  return useMutation({
    mutationFn: (seguir: boolean) =>
      api<void>(`/artistas/${handle}/seguir`, { method: seguir ? 'POST' : 'DELETE' }),
    onMutate: async (seguir) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previo = queryClient.getQueryData<ResumenSocial>(key);
      if (previo && previo.lo_sigo !== seguir) {
        queryClient.setQueryData<ResumenSocial>(key, {
          ...previo,
          lo_sigo: seguir,
          seguidores: Math.max(0, previo.seguidores + (seguir ? 1 : -1)),
        });
      }
      return { previo };
    },
    onError: (_error, _seguir, context) => {
      queryClient.setQueryData(key, context?.previo);
      haptics.error();
    },
    onSuccess: () => {
      // Seguidos cambia: lo que se pida de nuevo ya trae (o deja de traer) a este artista
      queryClient.invalidateQueries({ queryKey: ['feed', 'seguidos'] });
      queryClient.invalidateQueries({ queryKey: ['artista', handle, 'seguidores'] });
    },
  });
}

// "₡45 000" para un monto que la API manda como texto decimal
export function colones(monto: string | null) {
  if (monto === null) return '';
  const valor = Math.round(Number(monto));
  return `₡${valor.toLocaleString('es-CR')}`;
}
