import type { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo } from 'react';

import { contraparte, useBandeja } from '@/lib/consultas';
import { proximoPaso, usePedidos } from '@/lib/pedidos';
import { type AvisoGuardado, useAvisosStore } from '@/stores/avisos-store';
import { useProfileStore } from '@/stores/profile-store';

export type Aviso = {
  id: string;
  icono: keyof typeof Ionicons.glyphMap;
  texto: string;
  quien: string;
  handle: string;
  cuando: string;
  // Sigue pendiente (mensaje sin leer, encargo que espera). Los demas son historial
  nuevo: boolean;
  ir: () => void;
};

// Sin notificaciones push en el MVP (D22): los avisos salen de lo que ya da la
// API, mensajes sin leer y encargos donde le toca actuar a quien mira. Los que
// ya se atendieron quedan en el historial local, marcados como leidos
export type Avisos = {
  lista: Aviso[];
  // Cuantos siguen pendientes: el numero de la pestana y el punto de la campana
  pendientes: number;
  cargando: boolean;
  error: boolean;
  reintentar: () => void;
};

function irA(destino: AvisoGuardado['destino']) {
  if (destino.tipo === 'chat') router.push({ pathname: '/chat/[id]', params: { id: destino.id } });
  else router.push({ pathname: '/comision/[id]', params: { id: destino.id } });
}

export function useAvisos(enabled: boolean): Avisos {
  const bandeja = useBandeja(enabled);
  const pedidos = usePedidos(enabled);
  const handle = useProfileStore((state) => state.profile.handle);
  const duenio = useAvisosStore((state) => state.duenio);
  const historial = useAvisosStore((state) => state.historial);

  const activos = useMemo(() => {
    const lista: AvisoGuardado[] = [];
    for (const c of bandeja.data?.pages.flatMap((page) => page.items) ?? []) {
      if (c.no_leidos === 0) continue;
      const otro = contraparte(c);
      lista.push({
        id: `chat-${c.id}`,
        icono: 'chatbubble-ellipses-outline',
        texto: c.no_leidos === 1 ? 'te escribió' : `te dejó ${c.no_leidos} mensajes`,
        quien: otro.nombre,
        handle: otro.handle,
        cuando: c.ultimo_mensaje_at,
        destino: { tipo: 'chat', id: c.id },
      });
    }
    for (const p of pedidos.data?.pages.flatMap((page) => page.items) ?? []) {
      const paso = proximoPaso(p);
      if (!paso.mio) continue;
      const otro = p.soy === 'cliente' ? p.artista : p.cliente;
      lista.push({
        // El paso va en el id: cada etapa nueva del encargo es un aviso nuevo
        id: `pedido-${p.id}-${p.estado}`,
        icono: 'document-text-outline',
        texto: paso.texto.replace(/^Te toca: /, ''),
        quien: otro.nombre,
        handle: otro.handle,
        cuando: p.updated_at,
        destino: { tipo: 'pedido', id: p.id },
      });
    }
    return lista;
  }, [bandeja.data, pedidos.data]);

  // Solo se guarda lo que llego bien: con un error no se sabe que es pendiente
  const listo = enabled && bandeja.isSuccess && pedidos.isSuccess;
  useEffect(() => {
    if (listo) useAvisosStore.getState().registrar(handle, activos);
  }, [activos, handle, listo]);

  const lista = useMemo(() => {
    const pendientes = new Set(activos.map((a) => a.id));
    const guardados = duenio === handle ? historial : [];
    const todos = [...activos, ...guardados.filter((g) => !pendientes.has(g.id))];
    return todos
      .sort((a, b) => b.cuando.localeCompare(a.cuando))
      .map(
        (a): Aviso => ({
          ...a,
          icono: a.icono as Aviso['icono'],
          nuevo: pendientes.has(a.id),
          ir: () => irA(a.destino),
        }),
      );
  }, [activos, duenio, handle, historial]);

  return {
    lista,
    pendientes: activos.length,
    cargando: bandeja.isPending || pedidos.isPending,
    // Si una de las dos fuentes fallo, la lista no esta completa: no se dice "al dia"
    error: bandeja.isError || pedidos.isError,
    reintentar: () => {
      bandeja.refetch();
      pedidos.refetch();
    },
  };
}
