import { type InfiniteData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '@/lib/api';
import { ajustarComentarios } from '@/lib/feed';
import { haptics } from '@/lib/haptics';
import type { Pagina } from '@/lib/publicaciones';

// Respuestas de la API (backend/src/schemas/comentarios.py)
export type Autor = { handle: string; nombre: string; verificado: boolean; es_artista: boolean; foto_url?: string | null };

export type Respuesta = {
  id: string;
  autor: Autor;
  texto: string;
  created_at: string;
  me_gusta_total: number;
  mi_me_gusta: boolean | null;
  // A quien se respondia (E1, lote 14); null en uno de primer nivel o viejo
  respondiendo_a: { handle: string; nombre: string } | null;
};

export type Comentario = Respuesta & { respuestas_total: number; respuestas: Respuesta[] };

type Lista = InfiniteData<Pagina<Comentario>, string | undefined>;

const cursor = (valor?: string) => (valor ? `?cursor=${encodeURIComponent(valor)}` : '');

export const listarComentarios = (publicacionId: string, c?: string) =>
  api<Pagina<Comentario>>(`/publicaciones/${publicacionId}/comentarios${cursor(c)}`);

export const listarRespuestas = (comentarioId: string, c?: string) =>
  api<Pagina<Respuesta>>(`/comentarios/${comentarioId}/respuestas${cursor(c)}`);

export const comentar = (publicacionId: string, texto: string, respuestaA?: string) =>
  api<Comentario>(`/publicaciones/${publicacionId}/comentarios`, {
    method: 'POST',
    body: respuestaA ? { texto, respuesta_a: respuestaA } : { texto },
  });

export const borrarComentario = (id: string) => api<void>(`/comentarios/${id}`, { method: 'DELETE' });

const meGustaComentario = (id: string, liked: boolean) =>
  api<void>(`/comentarios/${id}/me-gusta`, { method: liked ? 'PUT' : 'DELETE' });

function marcar<T extends Respuesta>(item: T, id: string, liked: boolean): T {
  if (item.id !== id || item.mi_me_gusta === liked) return item;
  return { ...item, mi_me_gusta: liked, me_gusta_total: Math.max(0, item.me_gusta_total + (liked ? 1 : -1)) };
}

// Los comentarios de una publicacion, con lo que hace falta para la pantalla:
// paginas, respuestas a pedido, comentar, borrar y me gusta
export function useComentarios(publicacionId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const key = ['comentarios', publicacionId] as const;
  // Las respuestas que se pidieron con "Ver más respuestas", por comentario
  const [extra, setExtra] = useState<Record<string, Respuesta[]>>({});

  const lista = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => listarComentarios(publicacionId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.siguiente_cursor ?? undefined,
    enabled,
  });

  const cargarRespuestas = async (comentarioId: string) => {
    const todas: Respuesta[] = [];
    let siguiente: string | undefined;
    do {
      const pagina = await listarRespuestas(comentarioId, siguiente);
      todas.push(...pagina.items);
      siguiente = pagina.siguiente_cursor ?? undefined;
    } while (siguiente);
    setExtra((prev) => ({ ...prev, [comentarioId]: todas }));
  };

  const refrescar = (padre?: string) => {
    if (padre) {
      setExtra((prev) => {
        const resto = { ...prev };
        delete resto[padre];
        return resto;
      });
    }
    return queryClient.invalidateQueries({ queryKey: key });
  };

  const enviar = useMutation({
    // respuestaA es el comentario exacto que se responde: la API etiqueta a su
    // autor y lo cuelga del primer nivel. padre es ese primer nivel, el que se refresca
    mutationFn: ({ texto, respuestaA }: { texto: string; respuestaA?: string; padre?: string }) =>
      comentar(publicacionId, texto, respuestaA),
    onSuccess: async (_nuevo, { respuestaA: objetivo, padre }) => {
      const respuestaA = padre ?? objetivo;
      ajustarComentarios(queryClient, publicacionId, 1);
      await refrescar(respuestaA);
      if (respuestaA && extra[respuestaA]) await cargarRespuestas(respuestaA);
    },
  });

  const borrar = useMutation({
    // `cuantos` es el comentario mas sus respuestas, que desaparecen con el
    mutationFn: ({ id }: { id: string; cuantos: number; padre?: string }) => borrarComentario(id),
    onSuccess: async (_vacio, { cuantos, padre }) => {
      ajustarComentarios(queryClient, publicacionId, -cuantos);
      await refrescar(padre);
      if (padre && extra[padre]) await cargarRespuestas(padre);
    },
    onError: () => haptics.error(),
  });

  const meGusta = useMutation({
    mutationFn: ({ id, liked }: { id: string; liked: boolean }) => meGustaComentario(id, liked),
    onMutate: ({ id, liked }) => {
      const previo = queryClient.getQueryData<Lista>(key);
      const previoExtra = extra;
      queryClient.setQueryData<Lista>(key, (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((c) => ({
              ...marcar(c, id, liked),
              respuestas: c.respuestas.map((r) => marcar(r, id, liked)),
            })),
          })),
        },
      );
      setExtra((prev) =>
        Object.fromEntries(Object.entries(prev).map(([padre, rs]) => [padre, rs.map((r) => marcar(r, id, liked))])),
      );
      return { previo, previoExtra };
    },
    onError: (_error, _vars, context) => {
      queryClient.setQueryData(key, context?.previo);
      if (context) setExtra(context.previoExtra);
      haptics.error();
    },
  });

  return { lista, extra, cargarRespuestas, enviar, borrar, meGusta };
}
