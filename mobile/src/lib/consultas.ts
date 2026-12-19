import { useFocusEffect, useIsFocused } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { api } from '@/lib/api';
import { intentar } from '@/lib/intentar';
import type { PerfilResumido } from '@/lib/artistas';
import type { Pagina } from '@/lib/publicaciones';

// Respuestas de la API (backend/src/schemas/consultas.py)
export type Mensaje = {
  id: string;
  // Para pedir los posteriores a este mensaje
  cursor: string;
  es_mio: boolean;
  texto: string;
  created_at: string;
  aviso_contacto: boolean;
  // El texto que ven los dos lados, o nulo
  aviso: string | null;
};

export type Consulta = {
  id: string;
  estado: 'abierta' | 'cotizada' | 'convertida' | 'descartada';
  soy: 'cliente' | 'artista';
  cliente: PerfilResumido;
  artista: PerfilResumido;
  servicio_id: string | null;
  obra_id: string | null;
  presupuesto: string | null;
  fecha_deseada: string | null;
  created_at: string;
  ultimo_mensaje_at: string;
  ultimo_mensaje: Mensaje | null;
  no_leidos: number;
};

export type NuevaConsulta = {
  artista_id: string;
  texto: string;
  servicio_id?: string;
  obra_id?: string;
  presupuesto?: string;
  fecha_deseada?: string;
};

// Cada cuanto se piden los mensajes nuevos con el chat abierto (D21: sin tiempo real)
const INTERVALO_CHAT = 4000;
// La bandeja y el conteo de no leidos se refrescan mas despacio
const INTERVALO_BANDEJA = 20000;

const cursor = (valor?: string) => (valor ? `?cursor=${encodeURIComponent(valor)}` : '');

export const abrirConsulta = (datos: NuevaConsulta) => api<Consulta>('/consultas', { method: 'POST', body: datos });

// La otra parte de la conversacion, segun quien mira
export const contraparte = (consulta: Consulta) => (consulta.soy === 'cliente' ? consulta.artista : consulta.cliente);

export function useBandeja(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['consultas'],
    queryFn: ({ pageParam }) => api<Pagina<Consulta>>(`/consultas${cursor(pageParam)}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.siguiente_cursor ?? undefined,
    refetchInterval: INTERVALO_BANDEJA,
    // Las pestanas quedan montadas detras: solo sondea la pantalla que se ve
    subscribed: useIsFocused(),
    enabled,
  });
}

export function useNoLeidos(enabled: boolean) {
  return useQuery({
    queryKey: ['consultas', 'no-leidos'],
    queryFn: () => api<{ consultas: number; mensajes: number }>('/consultas/no-leidos'),
    refetchInterval: INTERVALO_BANDEJA,
    // Las pestanas quedan montadas detras: solo sondea la pantalla que se ve
    subscribed: useIsFocused(),
    enabled,
  });
}

// Lo posterior al ultimo mensaje, pagina por pagina; cada una se entrega al
// llegar. Devuelve si hubo algo nuevo. Fuera del hook, para que el bucle no
// quede dentro de un try que React Compiler no sabe compilar
async function traerNuevos(consultaId: string, desde: () => string | undefined, agregar: (items: Mensaje[]) => void) {
  let hubo = false;
  let siguiente: string | undefined;
  do {
    const pagina = await api<Pagina<Mensaje>>(`/consultas/${consultaId}/mensajes/nuevos${cursor(siguiente ?? desde())}`);
    if (pagina.items.length > 0) hubo = true;
    agregar(pagina.items);
    siguiente = pagina.siguiente_cursor ?? undefined;
  } while (siguiente);
  return hubo;
}

// Una conversacion: historial, mensajes nuevos cada pocos segundos mientras
// la pantalla esta abierta y la app en primer plano, enviar y descartar
export function useChat(consultaId: string) {
  const queryClient = useQueryClient();
  const claveHistorial = useMemo(() => ['consultas', consultaId, 'historial'] as const, [consultaId]);
  const ultimoCursor = useRef<string | null>(null);

  const consulta = useQuery({
    queryKey: ['consultas', consultaId],
    queryFn: () => api<Consulta>(`/consultas/${consultaId}`),
  });

  const marcarLeido = useCallback(() => {
    api(`/consultas/${consultaId}/leido`, { method: 'PUT' })
      .then(() => queryClient.invalidateQueries({ queryKey: ['consultas', 'no-leidos'] }))
      .catch(() => {});
  }, [consultaId, queryClient]);

  // Historial completo al abrir. La API lo da del mas nuevo al mas viejo
  const historial = useQuery({
    queryKey: claveHistorial,
    queryFn: async () => {
      const todos: Mensaje[] = [];
      let siguiente: string | undefined;
      do {
        const pagina = await api<Pagina<Mensaje>>(`/consultas/${consultaId}/mensajes${cursor(siguiente)}`);
        todos.push(...pagina.items);
        siguiente = pagina.siguiente_cursor ?? undefined;
      } while (siguiente);
      marcarLeido();
      return todos.reverse();
    },
    // Lo que llega despues lo trae la consulta periodica, no un refetch
    staleTime: Infinity,
  });

  const mensajes = useMemo(() => historial.data ?? [], [historial.data]);

  useEffect(() => {
    ultimoCursor.current = mensajes.length > 0 ? mensajes[mensajes.length - 1].cursor : null;
  }, [mensajes]);

  // Suma mensajes del mas viejo al mas nuevo al historial guardado en la
  // cache, sin repetidos. Antes vivian en un estado de la pantalla y al
  // salir del chat y volver se perdian: quedaba solo el historial viejo
  const agregar = useCallback(
    (nuevos: Mensaje[]) => {
      if (nuevos.length === 0) return;
      ultimoCursor.current = nuevos[nuevos.length - 1].cursor;
      queryClient.setQueryData<Mensaje[]>(claveHistorial, (previos = []) => {
        const vistos = new Set(previos.map((m) => m.id));
        const sinRepetir = nuevos.filter((m) => !vistos.has(m.id));
        return sinRepetir.length > 0 ? [...previos, ...sinRepetir] : previos;
      });
    },
    [claveHistorial, queryClient],
  );

  const cargando = historial.isPending;
  const error = historial.error;
  const reintentar = () => historial.refetch();

  const pedirNuevos = useCallback(async () => {
    // Sin red se reintenta en la siguiente vuelta, desde el mismo cursor
    const resultado = await intentar(() => traerNuevos(consultaId, () => ultimoCursor.current ?? undefined, agregar));
    if (resultado.ok && resultado.valor) {
      marcarLeido();
      queryClient.invalidateQueries({ queryKey: ['consultas', consultaId] });
    }
  }, [agregar, consultaId, marcarLeido, queryClient]);

  // Actualizar a mano: lo nuevo desde el ultimo mensaje y el estado de la consulta
  const [actualizando, setActualizando] = useState(false);
  const actualizar = useCallback(async () => {
    setActualizando(true);
    await Promise.all([pedirNuevos(), consulta.refetch()]);
    setActualizando(false);
  }, [consulta, pedirNuevos]);

  // Solo con la pantalla enfocada y la app activa. Al volver al chat se
  // pide lo nuevo enseguida, sin esperar la primera vuelta
  useFocusEffect(
    useCallback(() => {
      if (cargando) return undefined;
      pedirNuevos();
      let timer: ReturnType<typeof setInterval> | null = setInterval(pedirNuevos, INTERVALO_CHAT);
      const sub = AppState.addEventListener('change', (estado) => {
        if (estado === 'active') {
          pedirNuevos();
          if (!timer) timer = setInterval(pedirNuevos, INTERVALO_CHAT);
        } else if (timer) {
          clearInterval(timer);
          timer = null;
        }
      });
      return () => {
        if (timer) clearInterval(timer);
        sub.remove();
      };
    }, [cargando, pedirNuevos]),
  );

  const enviar = useMutation({
    mutationFn: (texto: string) =>
      api<Mensaje>(`/consultas/${consultaId}/mensajes`, { method: 'POST', body: { texto } }),
    onSuccess: (mensaje) => {
      agregar([mensaje]);
      queryClient.invalidateQueries({ queryKey: ['consultas'] });
    },
  });

  const descartar = useMutation({
    mutationFn: () => api<Consulta>(`/consultas/${consultaId}/descartar`, { method: 'POST' }),
    onSuccess: (actualizada) => {
      queryClient.setQueryData(['consultas', consultaId], actualizada);
      queryClient.invalidateQueries({ queryKey: ['consultas'] });
    },
  });

  return { consulta, mensajes, cargando, error, reintentar, enviar, descartar, actualizar, actualizando };
}
