// Montos, fechas y etiquetas legibles. Un valor que el panel no conoce se
// muestra con una etiqueta armada a partir del codigo, nunca en blanco.

const colones = new Intl.NumberFormat('es-CR', { style: 'currency', currency: 'CRC', maximumFractionDigits: 2 });
const colonesEnteros = new Intl.NumberFormat('es-CR', { style: 'currency', currency: 'CRC', maximumFractionDigits: 0 });
const fechaCorta = new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeStyle: 'short' });
const relativa = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

export function dinero(valor: string | number | null | undefined, moneda = 'CRC') {
  const n = Number(valor);
  if (valor === null || valor === undefined || Number.isNaN(n)) return 'sin dato';
  if (moneda !== 'CRC') return `${n.toLocaleString('es-CR')} ${moneda}`;
  return colones.format(n);
}

/** Sin decimales, para indicadores y gráficas: los céntimos ahí son ruido. */
export function dineroEntero(valor: string | number | null | undefined) {
  const n = Number(valor);
  return valor === null || valor === undefined || Number.isNaN(n) ? 'sin dato' : colonesEnteros.format(n);
}

export function fecha(valor: string | null | undefined) {
  if (!valor) return 'sin fecha';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? 'fecha inválida' : fechaCorta.format(d);
}

export function hace(valor: string | null | undefined) {
  if (!valor) return '';
  const segundos = (new Date(valor).getTime() - Date.now()) / 1000;
  if (Number.isNaN(segundos)) return '';
  const pasos: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unidad, s] of pasos) {
    if (Math.abs(segundos) >= s) return relativa.format(Math.round(segundos / s), unidad);
  }
  return 'recién';
}

/** "generado_por_ia" -> "Generado por ia", para codigos que no estan en las tablas. */
export const legible = (codigo: string) => {
  const t = codigo.replace(/_/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Sin dato';
};

const tabla = (t: Record<string, string>) => (codigo: string | null | undefined) =>
  codigo ? (t[codigo] ?? legible(codigo)) : 'Sin dato';

const etiquetaMotivo = tabla({
  generado_por_ia: 'Posible IA',
  ia_posible_generada: 'Posible IA',
  ia_contenido_sensible: 'Contenido sensible',
  posible_duplicado: 'Copia detectada',
  contenido_sensible: 'Contenido sensible',
  plagio: 'Plagio (reportado)',
  spam: 'Spam',
  acoso: 'Acoso',
  otro: 'Otro',
});

/** Los reportes de la IA traen "codigo: detalle" en el motivo. */
export function partesMotivo(m: string) {
  const i = m.indexOf(':');
  if (i < 0) return { codigo: m, detalle: null };
  const detalle = m.slice(i + 1).trim();
  return { codigo: m.slice(0, i).trim(), detalle: detalle && detalle !== 'sin detalle' ? detalle : null };
}

export const motivo = (m: string | null | undefined) => (m ? etiquetaMotivo(partesMotivo(m).codigo) : 'Sin dato');

/** "posible_duplicado: obra <id>" -> el id de la obra original. */
export function obraOriginal(m: string) {
  const { codigo, detalle } = partesMotivo(m);
  const id = codigo === 'posible_duplicado' ? detalle?.match(/^obra ([0-9a-f-]{36})$/i)?.[1] : undefined;
  return id ?? null;
}

/** Solo una URL https de la propia Supabase se muestra como imagen. */
export function urlSegura(url: string | null | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const supabase = new URL(import.meta.env.VITE_SUPABASE_URL as string);
    return u.protocol === 'https:' && u.host === supabase.host ? u.href : null;
  } catch {
    return null;
  }
}

export const tipoObjetivo = tabla({
  publicacion: 'Publicación',
  comentario: 'Comentario',
  obra: 'Obra',
  servicio: 'Servicio',
  perfil: 'Perfil',
  medio: 'Imagen',
});

export const estadoReporte = tabla({ pendiente: 'Pendiente', revisado: 'Retirado', descartado: 'Descartado' });

export const tipoPedido = tabla({ encargo: 'Encargo', evento: 'Evento', obra_disponible: 'Obra disponible' });

export const estadoPedido = tabla({
  cotizado: 'Cotizado',
  anticipo_pagado: 'Anticipo pagado',
  en_proceso: 'En proceso',
  vista_previa_entregada: 'Vista previa entregada',
  saldo_pagado: 'Saldo pagado',
  completado: 'Completado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
  en_disputa: 'En disputa',
});

export const tipoCobro = tabla({ anticipo: 'Anticipo', saldo: 'Saldo', total: 'Pago total' });

export const estadoCobro = tabla({
  pendiente: 'Pendiente',
  autorizado: 'Autorizado',
  capturado: 'Cobrado',
  cancelado: 'Liberado',
  reembolsado: 'Reembolsado',
  vencido: 'Vencido',
});

export const estadoDisputa = tabla({ abierta: 'Abierta', en_revision: 'En revisión', resuelta: 'Resuelta' });

/** Lo que todavia se puede devolver de un cobro, en colones. */
export const reembolsable = (monto: string, reembolsado: string) =>
  Math.max(0, Math.round((Number(monto) - Number(reembolsado)) * 100) / 100);
