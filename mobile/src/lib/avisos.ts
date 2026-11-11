import type { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { contraparte, useBandeja } from '@/lib/consultas';
import { proximoPaso, usePedidos } from '@/lib/pedidos';

export type Aviso = { id: string; icono: keyof typeof Ionicons.glyphMap; texto: string; quien: string; handle: string; cuando: string; ir: () => void };

// Sin notificaciones push en el MVP (D22): los avisos salen de lo que ya da la
// API, mensajes sin leer y encargos donde le toca actuar a quien mira
export type Avisos = { lista: Aviso[]; cargando: boolean; error: boolean; reintentar: () => void };

export function useAvisos(enabled: boolean): Avisos {
  const bandeja = useBandeja(enabled);
  const pedidos = usePedidos(enabled);
  const avisos: Aviso[] = [];
  for (const c of bandeja.data?.pages.flatMap((page) => page.items) ?? []) {
    if (c.no_leidos === 0) continue;
    const otro = contraparte(c);
    avisos.push({
      id: `chat-${c.id}`,
      icono: 'chatbubble-ellipses-outline',
      texto: c.no_leidos === 1 ? 'te escribió' : `te dejó ${c.no_leidos} mensajes`,
      quien: otro.nombre,
      handle: otro.handle,
      cuando: c.ultimo_mensaje_at,
      ir: () => router.push({ pathname: '/chat/[id]', params: { id: c.id } }),
    });
  }
  for (const p of pedidos.data?.pages.flatMap((page) => page.items) ?? []) {
    const paso = proximoPaso(p);
    if (!paso.mio) continue;
    const otro = p.soy === 'cliente' ? p.artista : p.cliente;
    avisos.push({
      id: `pedido-${p.id}`,
      icono: 'document-text-outline',
      texto: paso.texto.replace(/^Te toca: /, ''),
      quien: otro.nombre,
      handle: otro.handle,
      cuando: p.updated_at,
      ir: () => router.push({ pathname: '/comision/[id]', params: { id: p.id } }),
    });
  }
  return {
    lista: avisos.sort((a, b) => b.cuando.localeCompare(a.cuando)),
    cargando: bandeja.isPending || pedidos.isPending,
    // Si una de las dos fuentes fallo, la lista no esta completa: no se dice "al dia"
    error: bandeja.isError || pedidos.isError,
    reintentar: () => {
      bandeja.refetch();
      pedidos.refetch();
    },
  };
}

