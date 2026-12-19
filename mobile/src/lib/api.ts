import { supabase } from '@/lib/supabase';
import { useRedStore } from '@/stores/red-store';

const API_URL = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
const API_PREFIX = '/api/v1';
// Pasado este tiempo sin respuesta se muestra el aviso de servidor despertando
const LENTA_MS = 7000;

export const isBackendConfigured = Boolean(API_URL && supabase);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// FastAPI responde {detail: string} en los errores del dominio y
// {detail: [{msg, loc}]} en los 422 de validacion
// Los errores de validacion propios del backend ya vienen en espanol; los
// genericos de Pydantic llegan en ingles y se traducen por su tipo
const VALIDACION: Record<string, (ctx: Record<string, unknown>) => string> = {
  missing: () => 'Falta completar un dato obligatorio.',
  string_too_short: (c) =>
    c.min_length === 1 ? 'Hay un campo vacío.' : `El texto es demasiado corto (mínimo ${c.min_length}).`,
  string_too_long: (c) => `El texto es demasiado largo (máximo ${c.max_length} caracteres).`,
  too_long: (c) => `Hay demasiados elementos (máximo ${c.max_length}).`,
  too_short: (c) => `Faltan elementos (mínimo ${c.min_length}).`,
  greater_than: () => 'El valor tiene que ser mayor.',
  less_than: () => 'El valor tiene que ser menor.',
  uuid_parsing: () => 'El identificador no es válido.',
  decimal_parsing: () => 'El monto no es un número válido.',
  datetime_parsing: () => 'La fecha no es válida.',
  timezone_aware: () => 'La fecha necesita zona horaria.',
  literal_error: () => 'El valor elegido no es válido.',
  enum: () => 'El valor elegido no es válido.',
  extra_forbidden: () => 'Se mandó un dato que no corresponde.',
};

function readDetail(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('detail' in body)) return null;
  const { detail } = body as { detail: unknown };
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const { type, msg, ctx } = item as { type?: string; msg?: unknown; ctx?: Record<string, unknown> };
        // "Value error, ..." es un validador propio del backend: su texto ya esta en espanol
        if (type === 'value_error' && msg) return String(msg).replace(/^Value error, /, '');
        if (type && VALIDACION[type]) return VALIDACION[type](ctx ?? {});
        return msg ? String(msg) : null;
      })
      .filter(Boolean);
    if (messages.length > 0) return [...new Set(messages)].join(' ');
  }
  return null;
}

// Los ids de las rutas pueden llegar de un deep link (artistica://...), asi que
// ninguna parte variable puede cambiar a que endpoint se llama: cada segmento
// del camino es un id, un handle o una palabra fija, y la consulta (lo que va
// despues de "?") la arman las funciones de lib con encodeURIComponent
const SEGMENTO = /^[A-Za-z0-9_-]+$/;

export function rutaSegura(path: string) {
  const [camino, ...resto] = path.split('?');
  const consulta = resto.join('?');
  const segmentos = camino.split('/').slice(1);
  if (!camino.startsWith('/') || segmentos.some((s) => !SEGMENTO.test(s))) return false;
  // Un "?" o un "#" de mas, o una barra en la consulta, delatan un valor que se metio en el camino
  return resto.length <= 1 && !/[/?#\\]/.test(consulta);
}

// La sesion vencio o la revocaron: el layout decide que hacer (cerrar sesion
// y volver a la bienvenida). Se avisa una sola vez aunque fallen varias a la vez
let alVencerSesion: (() => void) | null = null;
let avisando = false;

export function cuandoVenzaLaSesion(fn: () => void) {
  alVencerSesion = fn;
  return () => {
    if (alVencerSesion === fn) alVencerSesion = null;
  };
}

// Moderacion suspendio la cuenta: la API responde 403 "Cuenta suspendida" en
// todo (lote 17b). El layout manda a la pantalla del aviso, una sola vez
export const CUENTA_SUSPENDIDA = 'Cuenta suspendida';
let alSuspender: (() => void) | null = null;
let avisandoSuspension = false;

export function cuandoSeSuspenda(fn: () => void) {
  alSuspender = fn;
  return () => {
    if (alSuspender === fn) alSuspender = null;
  };
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

export async function api<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  if (!API_URL || !supabase) throw new ApiError(0, 'La app no está conectada al servidor.');
  if (!rutaSegura(path)) throw new ApiError(400, 'El enlace no es válido.');

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  // getSession refresca el token si esta por vencer
  const { data } = await supabase.auth.getSession();
  if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;

  let response: Response;
  let lenta = false;
  const aviso = setTimeout(() => {
    lenta = true;
    useRedStore.getState().sumar();
  }, LENTA_MS);
  try {
    response = await fetch(`${API_URL}${API_PREFIX}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch {
    throw new ApiError(0, 'No pudimos conectar con el servidor. Revisá tu conexión.');
  } finally {
    clearTimeout(aviso);
    if (lenta) useRedStore.getState().restar();
  }

  if (response.status === 401 && headers.Authorization && alVencerSesion && !avisando) {
    avisando = true;
    alVencerSesion();
    setTimeout(() => {
      avisando = false;
    }, 3000);
  }

  if (response.status === 204) return undefined as T;

  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 403 && readDetail(payload) === CUENTA_SUSPENDIDA && alSuspender && !avisandoSuspension) {
    avisandoSuspension = true;
    alSuspender();
    setTimeout(() => {
      avisandoSuspension = false;
    }, 3000);
  }
  if (!response.ok) {
    throw new ApiError(response.status, readDetail(payload) ?? `Error ${response.status} del servidor.`);
  }
  return payload as T;
}
