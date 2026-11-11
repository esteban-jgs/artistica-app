import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import type { PerfilResumido } from '@/lib/artistas';
import type { Pagina } from '@/lib/publicaciones';

// Resenas al terminar un pedido (lote 14, backend/src/schemas/resenas.py). Las
// dejan el cliente o el artista con el pedido en saldo_pagado o completado,
// una por persona: la segunda da 409 y un telefono en el texto da 422
export type Resena = {
  id: string;
  pedido_id: string;
  tipo_pedido: 'encargo' | 'evento' | 'obra_disponible';
  calificacion: number;
  texto: string | null;
  created_at: string;
  autor: PerfilResumido;
};

// El promedio llega como texto con un decimal ("4.5"), o null sin resenas
export type ResumenResenas = { total: number; promedio: string | null };

export const ESTADOS_RESENABLES = ['saldo_pagado', 'completado'];
export const TEXTO_MAXIMO = 1000;

const cursor = (valor?: string) => (valor ? `?cursor=${encodeURIComponent(valor)}` : '');

/** Las resenas del pedido; solo las ven sus dos partes. */
export const useResenasPedido = (pedidoId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['resenas', 'pedido', pedidoId],
    queryFn: () => api<Resena[]>(`/pedidos/${pedidoId}/resenas`),
    enabled,
  });

export function useDejarResena(pedidoId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (datos: { calificacion: number; texto?: string }) =>
      api<Resena>(`/pedidos/${pedidoId}/resenas`, { method: 'POST', body: datos }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['resenas'] });
    },
  });
}

/** Las resenas que recibio un perfil, de la mas nueva a la mas vieja. */
export const useResenasPerfil = (handle: string, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: ['resenas', 'perfil', handle],
    queryFn: ({ pageParam }) => api<Pagina<Resena>>(`/perfiles/${handle}/resenas${cursor(pageParam)}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (ultima) => ultima.siguiente_cursor ?? undefined,
    enabled,
  });

export const useResumenResenas = (handle: string, enabled: boolean) =>
  useQuery({
    queryKey: ['resenas', 'resumen', handle],
    queryFn: () => api<ResumenResenas>(`/perfiles/${handle}/resenas/resumen`),
    enabled,
  });

/** "4.5" -> "4,5", como se escribe en Costa Rica. */
export const promedioLegible = (promedio: string | null) =>
  promedio === null ? null : Number(promedio).toLocaleString('es-CR', { maximumFractionDigits: 1 });
