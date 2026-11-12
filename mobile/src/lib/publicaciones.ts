import { api } from '@/lib/api';
import { conteoCorto, haceCuanto } from '@/lib/tiempo';
import type { Post, PostColor } from '@/stores/posts-store';

// Respuestas de la API (backend/src/schemas/publicaciones.py)
export type Pagina<T> = { items: T[]; siguiente_cursor: string | null };

export type ImagenPublica = { id: string; url: string; miniatura_url: string | null };

export type Publicacion = {
  id: string;
  artista: { id: string; handle: string; nombre: string; verificado: boolean; foto_url?: string | null };
  texto: string;
  medios: ImagenPublica[];
  obra: { id: string; titulo: string; disponible: boolean } | null;
  created_at: string;
  nuevo_talento: boolean | null;
  me_gusta_total: number;
  mi_me_gusta: boolean | null;
  comentarios_total: number;
};

function query(params: Record<string, string | string[] | undefined>) {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) parts.push(`${key}=${encodeURIComponent(item)}`);
    }
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

export const feedSeguidos = (cursor?: string) =>
  api<Pagina<Publicacion>>(`/feed/seguidos${query({ cursor })}`);

export const feedExplorar = (cursor?: string, categorias?: string[]) =>
  api<Pagina<Publicacion>>(`/feed/explorar${query({ cursor, categorias })}`);

// Busca en el texto de las publicaciones (GET /buscar/publicaciones), de 2 a 100 caracteres
export const TERMINO_MINIMO = 2;

export const buscarPublicaciones = (termino: string, cursor?: string) =>
  api<Pagina<Publicacion>>(`/buscar/publicaciones${query({ q: termino, cursor })}`);

export const darMeGusta = (id: string) => api<void>(`/publicaciones/${id}/me-gusta`, { method: 'PUT' });

export const quitarMeGusta = (id: string) => api<void>(`/publicaciones/${id}/me-gusta`, { method: 'DELETE' });

// Handle a partir de un nombre, igual que sugiere el registro: "Luna Atelier" -> "lunaatelier".
// Sirve para los datos de prueba, que tienen nombre pero no handle
export function aHandle(nombre: string) {
  return nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '');
}

const COLORES: PostColor[] = ['terracota', 'verde', 'mostaza', 'taupe'];

// El color de un artista sale de su handle: siempre el mismo, sin guardarlo
export function colorDe(handle: string): PostColor {
  let hash = 0;
  for (const char of handle) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return COLORES[Math.abs(hash) % COLORES.length];
}

// Lo que dibuja la tarjeta del feed. Lo que la API todavia no da (oficio,
// provincia, etiquetas, compartidos) queda vacio en vez de inventarse
export function aPost(publicacion: Publicacion): Post {
  const imagen = publicacion.medios[0];
  return {
    id: publicacion.id,
    name: publicacion.artista.nombre,
    role: '',
    initial: publicacion.artista.nombre.charAt(0).toUpperCase(),
    photo: publicacion.artista.foto_url ?? null,
    color: colorDe(publicacion.artista.handle),
    time: haceCuanto(publicacion.created_at),
    place: '',
    // Las miniaturas llegan con el lote 11; mientras tanto, la imagen original
    image: imagen ? (imagen.miniatura_url ?? imagen.url) : '',
    medios: publicacion.medios.map((medio) => medio.miniatura_url ?? medio.url),
    originales: publicacion.medios.map((medio) => medio.url),
    caption: publicacion.texto,
    tags: [],
    likes: conteoCorto(publicacion.me_gusta_total),
    comments: publicacion.comentarios_total,
    shares: 0,
    acceptsCommissions: publicacion.obra?.disponible ?? false,
    remote: {
      handle: publicacion.artista.handle,
      artistId: publicacion.artista.id,
      liked: publicacion.mi_me_gusta ?? false,
      // Solo Explorar lo informa: un artista con pocos seguidores
      newTalent: publicacion.nuevo_talento ?? false,
      // Si la publicacion muestra una obra, la consulta la referencia (pendientes, D2)
      obraId: publicacion.obra?.id ?? null,
    },
  };
}
