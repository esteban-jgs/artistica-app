import { api } from '@/lib/api';
import type { PerfilResumido } from '@/lib/artistas';
import type { Pagina } from '@/lib/publicaciones';

// POST /reportes (lote 11). Moderacion lo revisa en la misma cola que las
// marcas de la IA; nada se oculta solo por un reporte (principio 1)
export type ObjetivoReporte = 'publicacion' | 'comentario' | 'obra' | 'servicio' | 'perfil' | 'medio' | 'resena';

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
  // Solo en un plagio (lote 17, E15): el perfil que se copió
  original_perfil_id?: string;
}) => api<{ id: string; estado: string }>('/reportes', { method: 'POST', body: datos });

// Plagio: a quien le copiaron. La busqueda no trae el id del perfil; se pide
// por su usuario al enviar, y va en original_perfil_id (lote 17, E15)
export const buscarArtistas = (termino: string, signal?: AbortSignal) =>
  api<Pagina<PerfilResumido>>(`/buscar/artistas?q=${encodeURIComponent(termino)}`, { signal });

export const idDelPerfil = async (handle: string) => (await api<{ id: string }>(`/perfiles/${handle}`)).id;

export const DETALLE_MAXIMO = 500;
