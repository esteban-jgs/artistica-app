import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, esUuid, idSeguro } from './api';
import type {
  Analitica,
  CuentaDetalle,
  EstadoReporte,
  EventoPasarela,
  MensajeModeracion,
  Pagina,
  Pedido,
  PerfilCuenta,
  Reporte,
  ResolucionDisputa,
  ResolucionReporte,
} from './tipos';

const TAMANO = 25;

function consulta(parametros: Record<string, string | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(parametros)) if (v) p.set(k, v);
  const texto = p.toString();
  return texto ? `?${texto}` : '';
}

/** Lista paginada por cursor, con "Cargar más". */
function usePaginada<T>(clave: unknown[], ruta: string, extra: Record<string, string> = {}) {
  return useInfiniteQuery({
    queryKey: clave,
    queryFn: ({ pageParam, signal }) =>
      api<Pagina<T>>(`${ruta}${consulta({ ...extra, tamano: String(TAMANO), cursor: pageParam })}`, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
  });
}

export const claves = {
  reportes: (estado: EstadoReporte) => ['moderacion', 'reportes', estado] as const,
  disputas: ['moderacion', 'disputas'] as const,
  pedido: (id: string) => ['moderacion', 'pedido', id] as const,
  mensajes: (id: string) => ['moderacion', 'mensajes', id] as const,
  pagos: ['moderacion', 'pagos'] as const,
};

export const useReportes = (estado: EstadoReporte) =>
  usePaginada<Reporte>([...claves.reportes(estado)], '/moderacion/reportes', { estado });

export const useDisputas = () => usePaginada<Pedido>([...claves.disputas], '/moderacion/disputas');

export const usePagosConError = () => usePaginada<EventoPasarela>([...claves.pagos], '/moderacion/pagos/eventos');

export const usePedido = (id: string | undefined) =>
  useQuery({
    queryKey: claves.pedido(id ?? ''),
    queryFn: ({ signal }) => api<Pedido>(`/moderacion/pedidos/${idSeguro(id)}`, { signal }),
    enabled: esUuid(id),
  });

export const useMensajes = (id: string | undefined) =>
  useInfiniteQuery({
    queryKey: claves.mensajes(id ?? ''),
    queryFn: ({ pageParam, signal }) =>
      api<Pagina<MensajeModeracion>>(
        `/moderacion/pedidos/${idSeguro(id)}/mensajes${consulta({ tamano: '50', cursor: pageParam })}`,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: esUuid(id),
  });

/** Para el inicio: solo importa si hay pendientes y cuantos, hasta un tope. */
export const useConteo = (ruta: string, extra: Record<string, string> = {}) =>
  useQuery({
    queryKey: ['moderacion', 'conteo', ruta, extra],
    queryFn: ({ signal }) => api<Pagina<unknown>>(`${ruta}${consulta({ ...extra, tamano: '50' })}`, { signal }),
    select: (p) => ({ cantidad: p.items.length, hayMas: p.siguiente_cursor !== null }),
  });

export function useResolverReporte() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: ({ id, datos }: { id: string; datos: ResolucionReporte }) =>
      api<Reporte>(`/moderacion/reportes/${idSeguro(id)}/resolver`, { method: 'POST', body: datos }),
    onSettled: () => cliente.invalidateQueries({ queryKey: ['moderacion'] }),
  });
}

export function useResolverDisputa(id: string | undefined) {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: (datos: ResolucionDisputa) =>
      api<Pedido>(`/moderacion/pedidos/${idSeguro(id)}/disputa/resolver`, { method: 'POST', body: datos }),
    onSuccess: (pedido) => cliente.setQueryData(claves.pedido(pedido.id), pedido),
    onSettled: () => cliente.invalidateQueries({ queryKey: ['moderacion'] }),
  });
}

/** Analitica de toda la plataforma entre dos fechas de Costa Rica (AAAA-MM-DD). */
export const useAnalitica = (desde: string, hasta: string) =>
  useQuery({
    queryKey: ['moderacion', 'analitica', desde, hasta],
    queryFn: ({ signal }) => api<Analitica>(`/admin/analitica${consulta({ desde, hasta })}`, { signal }),
    // Al cambiar el rango se mantiene lo anterior a media opacidad, sin parpadeo
    placeholderData: keepPreviousData,
  });

export const rutaCsvPedidos = (desde: string, hasta: string) => `/admin/analitica/pedidos.csv${consulta({ desde, hasta })}`;

/** Cuentas por handle o nombre, de la más nueva a la más vieja. Por correo no: vive en Supabase Auth. */
export const useCuentas = (termino: string) =>
  useInfiniteQuery({
    queryKey: ['moderacion', 'cuentas', termino],
    queryFn: ({ pageParam, signal }) =>
      api<Pagina<PerfilCuenta>>(`/moderacion/cuentas${consulta({ q: termino, tamano: String(TAMANO), cursor: pageParam })}`, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: termino.length >= 2,
  });

export const useCuenta = (id: string | null) =>
  useQuery({
    queryKey: ['moderacion', 'cuenta', id],
    queryFn: ({ signal }) => api<CuentaDetalle>(`/moderacion/cuentas/${idSeguro(id ?? undefined)}`, { signal }),
    enabled: esUuid(id),
  });

export function useSuspension(id: string) {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: ({ suspender, motivo }: { suspender: boolean; motivo?: string }) =>
      api<PerfilCuenta>(`/moderacion/cuentas/${idSeguro(id)}/suspension`, {
        method: suspender ? 'POST' : 'DELETE',
        body: suspender ? { motivo } : motivo ? { motivo } : undefined,
      }),
    onSettled: () => cliente.invalidateQueries({ queryKey: ['moderacion'] }),
  });
}

/** URL firmada y corta del archivo final de un pedido en disputa (E14). */
export const descargaFinal = (pedidoId: string, entregableId: string) =>
  api<{ url: string; expira_en: string }>(`/moderacion/pedidos/${idSeguro(pedidoId)}/entregables/${idSeguro(entregableId)}/descarga`);
