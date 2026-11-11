// Contratos de la API de moderacion (backend/src/schemas). Los montos llegan
// como texto sin decimales fijos ("28000"): se convierten con Number al mostrar.

export type Pagina<T> = { items: T[]; siguiente_cursor: string | null };

export type PerfilPropio = { id: string; handle: string; nombre: string; rol: 'publico' | 'artista' | 'admin' };

export type PerfilResumido = { handle: string; nombre: string; verificado: boolean; es_artista: boolean };

export type EstadoReporte = 'pendiente' | 'revisado' | 'descartado';
export type TipoObjetivo = 'publicacion' | 'comentario' | 'obra' | 'servicio' | 'perfil' | 'medio';

export type Reporte = {
  id: string;
  objetivo_tipo: TipoObjetivo | string;
  objetivo_id: string;
  motivo: string;
  estado: EstadoReporte;
  origen: 'ia' | 'usuario';
  created_at: string;
};

export type ResolucionReporte = { decision: 'descartar' | 'retirar'; nota?: string };

export type Cobro = {
  id: string;
  tipo: 'anticipo' | 'saldo' | 'total' | string;
  estado: 'pendiente' | 'autorizado' | 'capturado' | 'cancelado' | 'reembolsado' | 'vencido' | string;
  monto: string;
  monto_reembolsado: string;
  autorizado_hasta: string | null;
  capturado_en: string | null;
  esperando_autenticacion: boolean;
};

export type ImagenPublica = { id: string; url: string; miniatura_url: string | null };

export type Disputa = {
  estado: 'abierta' | 'en_revision' | 'resuelta' | string;
  motivo: string;
  abierta_por: PerfilResumido;
  created_at: string;
  resolucion: string | null;
  resuelta_en: string | null;
};

export type Pedido = {
  id: string;
  consulta_id: string;
  tipo: 'encargo' | 'evento' | 'obra_disponible' | string;
  estado: string;
  cliente: PerfilResumido;
  artista: PerfilResumido;
  descripcion: string;
  monto_total: string;
  moneda: string;
  tarifa_porcentaje: string;
  anticipo_porcentaje: string | null;
  obra_id: string | null;
  fecha_evento: string | null;
  lugar_evento: string | null;
  fecha_entrega_estimada: string | null;
  guia_envio: string | null;
  disputable_hasta: string | null;
  created_at: string;
  updated_at: string;
  cobros: Cobro[];
  vistas_previas: { id: string; nota: string | null; created_at: string; imagen: ImagenPublica }[];
  finales: { id: string; nota: string | null; created_at: string; content_type: string | null }[];
  disputa: Disputa | null;
};

export type MensajeModeracion = {
  remitente: PerfilResumido;
  texto: string;
  aviso_contacto: boolean;
  created_at: string;
};

export type ResolucionDisputa = {
  destino: 'completado' | 'cancelado';
  resolucion: string;
  reembolsos: { cobro_id: string; monto: string }[];
};

export type EventoPasarela = {
  id: string;
  proveedor: string;
  tipo: string;
  intentos: number;
  error: string | null;
  procesado_en: string | null;
  created_at: string;
};

export type ObraPublica = {
  id: string;
  artista_id: string;
  artista_handle: string;
  titulo: string;
  descripcion: string | null;
  estado: string;
  precio: string | null;
  categorias: string[];
  medios: ImagenPublica[];
  created_at: string;
};

export type PublicacionPublica = {
  id: string;
  artista: { id: string; handle: string; nombre: string; verificado: boolean };
  texto: string;
  medios: ImagenPublica[];
  obra: { id: string; titulo: string; disponible: boolean } | null;
  created_at: string;
};
