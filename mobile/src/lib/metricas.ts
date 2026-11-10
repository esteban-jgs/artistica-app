import { useQuery } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { api } from '@/lib/api';

// Respuesta de GET /metricas/panel (lote 10). Los campos de Estudio llegan
// en null para el plan Taller, y `conversion` es texto ("33.33") o null
export type Panel = {
  desde: string;
  hasta: string;
  plan: 'taller' | 'estudio';
  limitado_por_plan: boolean;
  vistas: number;
  personas: number;
  consultas: number;
  consultas_convertidas: number;
  conversion: string | null;
  por_dia: { dia: string; vistas: number; consultas: number }[];
  obras_con_consultas: { obra_id: string; titulo: string; consultas: number }[] | null;
  publicaciones_mas_vistas: { publicacion_id: string; vistas: number }[] | null;
  consultas_por_dia_semana: number[] | null;
  consultas_por_hora: number[] | null;
  provincias: { provincia: string | null; consultas: number }[] | null;
};

// Fecha local en YYYY-MM-DD, la que espera la API
function dia(fecha: Date) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function usePanel(dias: number) {
  return useQuery({
    queryKey: ['metricas', 'panel', dias],
    queryFn: () => {
      const hasta = new Date();
      const desde = new Date(hasta.getTime() - (dias - 1) * 24 * 60 * 60 * 1000);
      return api<Panel>(`/metricas/panel?desde=${dia(desde)}&hasta=${dia(hasta)}`);
    },
  });
}

// Vistas: POST /metricas/vistas con hasta 50 ids, en segundo plano. Cada
// publicacion se cuenta una vez por sesion de la app; la API agrega el resto
const TANDA = 50;
const ESPERA_MS = 5000;
const pendientes = new Set<string>();
const enviadas = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function enviar() {
  timer = null;
  const tanda = [...pendientes].slice(0, TANDA);
  if (tanda.length === 0) return;
  for (const id of tanda) {
    pendientes.delete(id);
    enviadas.add(id);
  }
  try {
    await api<void>('/metricas/vistas', { method: 'POST', body: { publicaciones: tanda } });
  } catch {
    // Sin red se pierden: una metrica no justifica reintentos que gasten bateria
  }
  if (pendientes.size > 0) programar();
}

function programar() {
  if (pendientes.size >= TANDA) {
    if (timer) clearTimeout(timer);
    enviar();
  } else if (!timer) {
    timer = setTimeout(enviar, ESPERA_MS);
  }
}

export function registrarVistas(ids: string[]) {
  for (const id of ids) {
    if (!enviadas.has(id)) pendientes.add(id);
  }
  if (pendientes.size > 0) programar();
}

// Al cerrar sesion, las vistas de la cuenta anterior no se mezclan
export function reiniciarVistas() {
  pendientes.clear();
  enviadas.clear();
  if (timer) clearTimeout(timer);
  timer = null;
}

// Si la app pasa a segundo plano, se manda lo que quedo en la cola
AppState.addEventListener('change', (estado) => {
  if (estado !== 'active' && pendientes.size > 0) {
    if (timer) clearTimeout(timer);
    enviar();
  }
});

// Para una lista: cuenta como vista lo que queda al menos 60 % en pantalla
// durante casi un segundo. Solo cuentan las publicaciones de la API (con
// `remote`): las de la demo se ignoran solas. Es constante a proposito, porque
// las listas no aceptan cambiar onViewableItemsChanged sobre la marcha
const VISTAS_EN_PANTALLA = {
  viewabilityConfig: { itemVisiblePercentThreshold: 60, minimumViewTime: 800 },
  onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item?: unknown; isViewable: boolean }[] }) => {
    const ids = viewableItems
      .filter((v) => v.isViewable)
      .map((v) => v.item as { id: string; remote?: unknown } | undefined)
      .filter((item): item is { id: string; remote: unknown } => Boolean(item?.remote))
      .map((item) => item.id);
    if (ids.length > 0) registrarVistas(ids);
  },
};

export function useVistasEnPantalla() {
  return VISTAS_EN_PANTALLA;
}
