import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';

import { api, ApiError } from '@/lib/api';
import { abrirNavegador, abrirSesionDeAutenticacion } from '@/lib/enlaces';
import type { PerfilResumido } from '@/lib/artistas';
import { prepararImagen, subirImagen } from '@/lib/medios';
import type { ImagenPublica, Pagina } from '@/lib/publicaciones';

// Respuestas de la API (backend/src/schemas/pedidos.py)
export type EstadoPedido =
  | 'cotizado'
  | 'anticipo_pagado'
  | 'en_proceso'
  | 'vista_previa_entregada'
  | 'saldo_pagado'
  | 'completado'
  | 'rechazado'
  | 'cancelado'
  | 'en_disputa';

export type Cobro = {
  id: string;
  tipo: 'anticipo' | 'saldo' | 'total';
  estado: 'pendiente' | 'autorizado' | 'capturado' | 'cancelado' | 'vencido' | 'reembolsado';
  monto: string;
  monto_reembolsado: string;
  autorizado_hasta: string | null;
  capturado_en: string | null;
  esperando_autenticacion: boolean;
};

export type Pedido = {
  id: string;
  consulta_id: string;
  tipo: 'encargo' | 'evento' | 'obra_disponible';
  estado: EstadoPedido;
  soy: 'cliente' | 'artista' | null;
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
  disputa: { estado: string; motivo: string; abierta_por: PerfilResumido; created_at: string; resolucion: string | null } | null;
};

export type ResultadoPago = {
  resultado: 'completado' | 'requiere_accion' | 'rechazado';
  url_autenticacion: string | null;
  mensaje: string | null;
  cobro: Cobro | null;
  pedido: Pedido | null;
};

export type DatosCotizacion = {
  descripcion: string;
  monto_total: string;
  anticipo_porcentaje: string;
  fecha_entrega_estimada?: string;
  // Solo en un evento: la fecha es obligatoria y futura, el lugar opcional
  fecha_evento?: string;
  lugar_evento?: string;
};

// Metodos de la pasarela simulada de la demo (D32): no hay tarjeta real
export const METODOS_DEMO = [
  { id: 'medio_falso_ok', label: 'Tarjeta de prueba aprobada', detalle: 'Se aprueba al instante' },
  { id: 'medio_falso_3ds', label: 'Tarjeta con verificación del banco', detalle: 'Abre la página del banco (3D Secure)' },
  { id: 'medio_falso_rechazado', label: 'Tarjeta sin fondos', detalle: 'La pasarela la rechaza' },
] as const;

// A donde vuelve la pagina del banco al terminar el 3DS (URL_RETORNO_PAGO del backend)
const RETORNO_PAGO = 'artistica://pago';

const cursor = (valor?: string) => (valor ? `cursor=${encodeURIComponent(valor)}` : '');

export function usePedidos(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['pedidos'],
    queryFn: ({ pageParam }) => api<Pagina<Pedido>>(`/pedidos${pageParam ? `?${cursor(pageParam)}` : ''}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.siguiente_cursor ?? undefined,
    refetchInterval: 20000,
    // Las pestanas quedan montadas detras: solo sondea la pantalla que se ve
    subscribed: useIsFocused(),
    enabled,
  });
}

// El pedido que nacio de una consulta, para enlazarlo desde el chat
export function usePedidoDeConsulta(consultaId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['pedidos', 'consulta', consultaId],
    queryFn: async () =>
      (await api<Pagina<Pedido>>(`/pedidos?consulta_id=${encodeURIComponent(consultaId)}`)).items[0] ?? null,
    enabled,
  });
}

export function usePedido(id: string) {
  return useQuery({
    queryKey: ['pedidos', id],
    queryFn: () => api<Pedido>(`/pedidos/${id}`),
    // El otro lado puede avanzar el pedido: se mira cada tanto con la pantalla abierta
    refetchInterval: 15000,
    // Las pestanas quedan montadas detras: solo sondea la pantalla que se ve
    subscribed: useIsFocused(),
  });
}

export const cotizar = (consultaId: string, datos: DatosCotizacion, tipo: 'encargo' | 'evento' = 'encargo') =>
  api<Pedido>(`/consultas/${consultaId}/cotizacion`, { method: 'POST', body: { tipo, ...datos } });

export const contraofertar = (pedidoId: string, datos: DatosCotizacion) =>
  api<Pedido>(`/pedidos/${pedidoId}/cotizacion`, { method: 'PUT', body: datos });

// Si el banco pide 3DS: abre su pagina, espera la vuelta a artistica://pago
// y le pide a la API el estado real del cobro
async function completarTresDS(primero: ResultadoPago) {
  if (primero.resultado !== 'requiere_accion') return primero;
  if (!primero.url_autenticacion || !primero.cobro) {
    throw new ApiError(0, 'El banco pidió una verificación pero no llegó la página. Intentá de nuevo.');
  }
  await abrirSesionDeAutenticacion(primero.url_autenticacion, RETORNO_PAGO);
  // Se verifica igual si la persona cerro la pagina: la API consulta a la pasarela
  return verificarCobro(primero.cobro.id);
}

export const verificarCobro = (cobroId: string) =>
  api<ResultadoPago>(`/cobros/${cobroId}/verificar`, { method: 'POST' });

// Paga el anticipo o autoriza el saldo de un encargo o un evento
export async function pagar(pedidoId: string, cobro: 'anticipo' | 'saldo', metodoPagoId: string) {
  const primero = await api<ResultadoPago>(`/pedidos/${pedidoId}/${cobro}`, {
    method: 'POST',
    body: { metodo_pago_id: metodoPagoId },
  });
  return completarTresDS(primero);
}

// "La quiero": reserva una obra disponible autorizando su precio total. Se
// cobra cuando el artista la despacha. Si la pasarela rechaza, no queda pedido
export async function laQuiero(obraId: string, metodoPagoId: string) {
  const primero = await api<ResultadoPago>(`/obras/${obraId}/la-quiero`, {
    method: 'POST',
    body: { metodo_pago_id: metodoPagoId },
  });
  return completarTresDS(primero);
}

// El archivo final va al bucket privado: pedir URL, subir, confirmar y registrar
async function entregarFinal(pedidoId: string, foto: { uri: string; width: number; height: number }): Promise<Pedido> {
  const uri = await prepararImagen(foto);
  const archivo = await (await fetch(uri)).blob();
  const subida = await api<{ medio_id: string; url_subida: string }>(`/pedidos/${pedidoId}/entregables/subida`, {
    method: 'POST',
    body: { content_type: 'image/jpeg', tamano_bytes: archivo.size },
  });
  const respuesta = await fetch(subida.url_subida, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: archivo,
  });
  if (!respuesta.ok) throw new ApiError(respuesta.status, 'No pudimos subir el archivo final. Intentá de nuevo.');
  // Sin confirmar, registrar el final responde 409 (pendientes, R1)
  await api(`/medios/${subida.medio_id}/confirmar`, { method: 'POST' });
  return api<Pedido>(`/pedidos/${pedidoId}/entregables/final`, { method: 'POST', body: { medio_id: subida.medio_id } });
}

// Deja el pedido al dia en la cache y refresca listas y chats
function useGuardarPedido(pedidoId: string) {
  const queryClient = useQueryClient();
  return (pedido: Pedido | null | undefined) => {
    if (pedido) queryClient.setQueryData(['pedidos', pedidoId], pedido);
    queryClient.invalidateQueries({ queryKey: ['pedidos'] });
    queryClient.invalidateQueries({ queryKey: ['consultas'] });
  };
}

function useAccionPedido<T>(pedidoId: string, fn: (vars: T) => Promise<Pedido>) {
  const guardar = useGuardarPedido(pedidoId);
  return useMutation({ mutationFn: fn, onSuccess: guardar });
}

type Foto = { uri: string; width: number; height: number };

// Todas las acciones sobre un pedido
export function useAccionesPedido(pedidoId: string) {
  const guardar = useGuardarPedido(pedidoId);
  const post = (ruta: string, body?: unknown) => api<Pedido>(`/pedidos/${pedidoId}/${ruta}`, { method: 'POST', body });

  const rechazar = useAccionPedido<void>(pedidoId, () => post('rechazar'));
  const iniciar = useAccionPedido<void>(pedidoId, () => post('iniciar'));
  const aprobar = useAccionPedido<void>(pedidoId, () => post('aprobar'));
  const cancelar = useAccionPedido<void>(pedidoId, () => post('cancelar'));
  const disputa = useAccionPedido<string>(pedidoId, (motivo) => post('disputa', { motivo }));
  const contraoferta = useAccionPedido<DatosCotizacion>(pedidoId, (datos) => contraofertar(pedidoId, datos));
  const vistaPrevia = useAccionPedido<{ foto: Foto; nota?: string }>(pedidoId, async ({ foto, nota }) => {
    const medio = await subirImagen(await prepararImagen(foto));
    return post('vistas-previas', nota ? { medio_id: medio, nota } : { medio_id: medio });
  });
  const final = useAccionPedido<Foto>(pedidoId, (foto) => entregarFinal(pedidoId, foto));
  // Obra disponible: el artista la envia con su numero de guia y ahi se cobra
  const despachar = useAccionPedido<string>(pedidoId, (guia) => post('despacho', { guia_envio: guia }));
  // Un 3DS que quedo a medias: la API consulta a la pasarela como termino
  const verificar = useMutation({
    mutationFn: (cobroId: string) => verificarCobro(cobroId),
    onSuccess: (resultado) => guardar(resultado.pedido),
  });
  const pago = useMutation({
    mutationFn: ({ cobro, metodo }: { cobro: 'anticipo' | 'saldo'; metodo: string }) => pagar(pedidoId, cobro, metodo),
    onSuccess: (resultado) => guardar(resultado.pedido),
  });

  return { rechazar, iniciar, aprobar, cancelar, disputa, contraoferta, vistaPrevia, final, despachar, verificar, pago };
}

export async function descargarFinal(pedidoId: string, entregableId: string) {
  const { url } = await api<{ url: string; expira_en: string }>(
    `/pedidos/${pedidoId}/entregables/${entregableId}/descarga`,
  );
  await abrirNavegador(url);
}

// Lo que ve cada parte en cada estado: el texto del proximo paso y si le toca a quien mira
export function proximoPaso(pedido: Pedido): { texto: string; mio: boolean } {
  const cliente = pedido.soy === 'cliente';
  if (pedido.tipo === 'obra_disponible') return pasoObra(pedido, cliente);
  if (pedido.tipo === 'evento' && (pedido.estado === 'anticipo_pagado' || pedido.estado === 'saldo_pagado')) {
    return pasoEvento(pedido, cliente);
  }
  switch (pedido.estado) {
    case 'cotizado':
      return cliente
        ? { texto: 'Te toca: revisar la cotización y pagar el anticipo', mio: true }
        : { texto: 'Esperando que el cliente pague el anticipo', mio: false };
    case 'anticipo_pagado':
      return cliente
        ? { texto: 'El artista va a empezar a trabajar', mio: false }
        : { texto: 'Te toca: empezar a trabajar', mio: true };
    case 'en_proceso':
      return cliente
        ? { texto: pedido.vistas_previas.length > 0 ? 'Te toca: revisar la vista previa y autorizar el saldo' : 'El artista está trabajando', mio: pedido.vistas_previas.length > 0 }
        : { texto: pedido.vistas_previas.length > 0 ? 'Esperando que el cliente autorice el saldo' : 'Te toca: subir la vista previa', mio: pedido.vistas_previas.length === 0 };
    case 'vista_previa_entregada':
      return cliente
        ? { texto: 'Te toca: aprobar el trabajo', mio: true }
        : { texto: 'Esperando la aprobación del cliente', mio: false };
    case 'saldo_pagado':
      return cliente
        ? { texto: pedido.finales.length > 0 ? 'Descargá el archivo final' : 'El artista va a subir el archivo final', mio: pedido.finales.length > 0 }
        : { texto: pedido.finales.length > 0 ? 'Entregado: se completa solo si no hay disputa' : 'Te toca: subir el archivo final', mio: pedido.finales.length === 0 };
    case 'completado':
      return { texto: 'Pedido completado', mio: false };
    case 'rechazado':
      return { texto: 'Cotización rechazada', mio: false };
    case 'cancelado':
      return { texto: 'Pedido cancelado', mio: false };
    case 'en_disputa':
      return { texto: 'En disputa: moderación lo está revisando', mio: false };
  }
}

// Obra disponible: se reserva con el total autorizado y se cobra al despacharla
function pasoObra(pedido: Pedido, cliente: boolean): { texto: string; mio: boolean } {
  switch (pedido.estado) {
    case 'cotizado':
      return cliente
        ? { texto: 'Te toca: completar la verificación del banco', mio: true }
        : { texto: 'Esperando que el banco confirme el pago', mio: false };
    case 'en_proceso':
      return cliente
        ? { texto: 'Pago reservado: el artista va a enviar la obra', mio: false }
        : { texto: 'Te toca: enviar la obra y cargar la guía', mio: true };
    case 'saldo_pagado':
      return cliente
        ? { texto: `Obra enviada${pedido.guia_envio ? `: guía ${pedido.guia_envio}` : ''}`, mio: false }
        : { texto: 'Enviada: se completa sola si no hay disputa', mio: false };
    case 'completado':
      return { texto: 'Compra completada', mio: false };
    case 'cancelado':
      return { texto: 'Compra cancelada: la reserva se liberó', mio: false };
    case 'rechazado':
      return { texto: 'El pago no se completó', mio: false };
    case 'en_disputa':
      return { texto: 'En disputa: moderación lo está revisando', mio: false };
    default:
      return { texto: '', mio: false };
  }
}

// Evento: con el anticipo se reserva la fecha y el saldo se paga antes del evento
function pasoEvento(pedido: Pedido, cliente: boolean): { texto: string; mio: boolean } {
  if (pedido.estado === 'anticipo_pagado') {
    return cliente
      ? { texto: 'Te toca: pagar el saldo antes del evento', mio: true }
      : { texto: 'Fecha reservada: falta que el cliente pague el saldo', mio: false };
  }
  return { texto: 'Todo pagado: se completa después del evento si no hay disputa', mio: false };
}
