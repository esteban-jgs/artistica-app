import { api } from '@/lib/api';
import type { PerfilResumido } from '@/lib/artistas';
import type { Pagina } from '@/lib/publicaciones';

// POST /reportes (lote 11). Moderacion lo revisa en la misma cola que las
// marcas de la IA; nada se oculta solo por un reporte (principio 1)
export type ObjetivoReporte = 'publicacion' | 'comentario' | 'obra' | 'servicio' | 'perfil' | 'medio';

export type MotivoReporte = 'generado_por_ia' | 'contenido_sensible' | 'plagio' | 'spam' | 'acoso' | 'otro';

export const MOTIVOS: { id: MotivoReporte; label: string; detalle: string }[] = [
  { id: 'generado_por_ia', label: 'Parece hecho con IA', detalle: 'ArtísTica es solo para arte hecho por personas' },
  { id: 'plagio', label: 'Copia la obra de otra persona', detalle: 'La imagen o la idea es de otro artista' },
  { id: 'contenido_sensible', label: 'Contenido sensible', detalle: 'Violencia, desnudos o algo que no debería verse así' },
  { id: 'acoso', label: 'Acoso o insultos', detalle: 'Ataca o molesta a alguien' },
  { id: 'spam', label: 'Spam o publicidad', detalle: 'Promociones, enlaces o mensajes repetidos' },
  { id: 'otro', label: 'Otro motivo', detalle: 'Contanos qué pasa' },
];

export const reportar = (datos: {
  objetivo_tipo: ObjetivoReporte;
  objetivo_id: string;
  motivo: MotivoReporte;
  detalle?: string;
}) => api<{ id: string; estado: string }>('/reportes', { method: 'POST', body: datos });

// Plagio: a quien le copiaron. La API todavia no tiene un campo para el
// original (E15 en docs/pendientes.md), asi que va al principio del detalle
// con un formato fijo que moderacion puede leer: "Original: @handle"
export const buscarArtistas = (termino: string, signal?: AbortSignal) =>
  api<Pagina<PerfilResumido>>(`/buscar/artistas?q=${encodeURIComponent(termino)}`, { signal });

export const DETALLE_MAXIMO = 500;
// "Original: @" mas un handle de hasta 30 y el salto de linea
export const LUGAR_DEL_ORIGINAL = 45;

export function detalleConOriginal(original: string | null, detalle: string) {
  const texto = detalle.trim();
  if (!original) return texto;
  return texto ? `Original: @${original}\n${texto}` : `Original: @${original}`;
}
