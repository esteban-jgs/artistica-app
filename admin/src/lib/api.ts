import { supabase } from './supabase';

// El navegador llama al mismo origen: en local Vite lo reenvia a la API (ver
// vite.config.ts). Asi nunca se arma una URL con datos de afuera
const PREFIJO = '/api/v1';
const LIMITE_MS = 60_000;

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
// {detail: [{type, msg, ctx}]} en los 422 de validacion. Los de Pydantic llegan
// en ingles y se traducen por su tipo; los validadores propios ya vienen en espanol
const VALIDACION: Record<string, (ctx: Record<string, unknown>) => string> = {
  missing: () => 'Falta completar un dato obligatorio.',
  string_too_short: (c) =>
    c.min_length === 1 ? 'Hay un campo vacío.' : `El texto es demasiado corto (mínimo ${c.min_length}).`,
  string_too_long: (c) => `El texto es demasiado largo (máximo ${c.max_length} caracteres).`,
  too_long: (c) => `Hay demasiados elementos (máximo ${c.max_length}).`,
  greater_than: () => 'El monto tiene que ser mayor que cero.',
  decimal_parsing: () => 'El monto no es un número válido.',
  decimal_max_places: () => 'El monto admite hasta dos decimales.',
  uuid_parsing: () => 'El identificador no es válido.',
  literal_error: () => 'El valor elegido no es válido.',
  enum: () => 'El valor elegido no es válido.',
  extra_forbidden: () => 'Se mandó un dato que no corresponde.',
};

function leerDetalle(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== 'object' || !('detail' in cuerpo)) return null;
  const { detail } = cuerpo as { detail: unknown };
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const mensajes = detail
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const { type, msg, ctx } = item as { type?: string; msg?: unknown; ctx?: Record<string, unknown> };
        if (type === 'value_error' && msg) return String(msg).replace(/^Value error, /, '');
        if (type && VALIDACION[type]) return VALIDACION[type](ctx ?? {});
        return msg ? String(msg) : null;
      })
      .filter(Boolean);
    if (mensajes.length > 0) return [...new Set(mensajes)].join(' ');
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const esUuid = (valor: unknown): valor is string => typeof valor === 'string' && UUID.test(valor);

/** Un id que viene de la URL del navegador no puede cambiar a que endpoint se llama. */
export function idSeguro(valor: string | undefined): string {
  if (!esUuid(valor)) throw new ApiError(400, 'El enlace no es válido.');
  return valor;
}

// Cada segmento del camino es un id o una palabra fija; la consulta la arman
// las funciones de moderacion.ts con URLSearchParams
// Un nombre con una extension al final (pedidos.csv) tambien vale; ".." no
const SEGMENTO = /^[A-Za-z0-9_-]+(\.[a-z0-9]+)?$/;

export function rutaSegura(ruta: string) {
  const [camino = '', ...resto] = ruta.split('?');
  const segmentos = camino.split('/').slice(1);
  if (!camino.startsWith('/') || segmentos.some((s) => !SEGMENTO.test(s))) return false;
  return resto.length <= 1 && !/[/?#\\]/.test(resto.join('?'));
}

// La sesion vencio o la revocaron: sesion.tsx cierra y vuelve a Ingresar.
// Se avisa una sola vez aunque fallen varias solicitudes a la vez
let alVencer: (() => void) | null = null;
let avisando = false;

export function cuandoVenzaLaSesion(fn: () => void) {
  alVencer = fn;
  return () => {
    if (alVencer === fn) alVencer = null;
  };
}

type Opciones = { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; signal?: AbortSignal; sinSesion?: boolean };

export async function api<T>(ruta: string, { method = 'GET', body, signal, sinSesion }: Opciones = {}): Promise<T> {
  if (!supabase) throw new ApiError(0, 'Falta configurar el panel: revisá admin/.env.local.');
  if (!rutaSegura(ruta)) throw new ApiError(400, 'El enlace no es válido.');

  const cabeceras: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (!sinSesion) {
    // getSession refresca el token si esta por vencer
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new ApiError(401, 'La sesión se cerró. Ingresá de nuevo.');
    cabeceras.Authorization = `Bearer ${data.session.access_token}`;
  }

  // Render tarda hasta un minuto en despertar: pasado eso se corta
  const limite = AbortSignal.timeout(LIMITE_MS);
  const senal = signal ? AbortSignal.any([signal, limite]) : limite;

  let respuesta: Response;
  try {
    respuesta = await fetch(`${PREFIJO}${ruta}`, {
      method,
      headers: cabeceras,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: senal,
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch (causa) {
    if (signal?.aborted) throw causa;
    if (limite.aborted) throw new ApiError(0, 'El servidor tardó demasiado en responder. Probá de nuevo.');
    throw new ApiError(0, 'No pudimos conectar con el servidor. Revisá tu conexión.');
  }

  if (respuesta.status === 401 && !sinSesion && alVencer && !avisando) {
    avisando = true;
    alVencer();
    setTimeout(() => {
      avisando = false;
    }, 3000);
  }

  if (respuesta.status === 204) return undefined as T;
  const cuerpo: unknown = await respuesta.json().catch(() => null);
  if (!respuesta.ok) throw new ApiError(respuesta.status, leerDetalle(cuerpo) ?? mensajePorEstado(respuesta.status));
  return cuerpo as T;
}

/**
 * Un archivo que pide sesion (por ejemplo un CSV): un enlace comun no lleva el
 * token, asi que se baja con fetch y se guarda desde el navegador.
 */
export async function descargar(ruta: string, nombrePorDefecto: string): Promise<string> {
  if (!supabase) throw new ApiError(0, 'Falta configurar el panel: revisá admin/.env.local.');
  if (!rutaSegura(ruta)) throw new ApiError(400, 'El enlace no es válido.');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ApiError(401, 'La sesión se cerró. Ingresá de nuevo.');
  let respuesta: Response;
  try {
    respuesta = await fetch(`${PREFIJO}${ruta}`, {
      headers: { Authorization: `Bearer ${data.session.access_token}` },
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(LIMITE_MS),
    });
  } catch {
    throw new ApiError(0, 'No pudimos conectar con el servidor. Revisá tu conexión.');
  }
  if (!respuesta.ok) {
    const cuerpo: unknown = await respuesta.json().catch(() => null);
    throw new ApiError(respuesta.status, leerDetalle(cuerpo) ?? mensajePorEstado(respuesta.status));
  }
  // El nombre lo pone el servidor; se limpia para que sea solo un nombre de archivo
  const cabecera = respuesta.headers.get('Content-Disposition') ?? '';
  const sugerido = /filename="?([^";]+)"?/.exec(cabecera)?.[1] ?? nombrePorDefecto;
  const nombre = sugerido.replace(/[^\w.-]/g, '_');
  const url = URL.createObjectURL(await respuesta.blob());
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return nombre;
}

function mensajePorEstado(status: number) {
  if (status === 401) return 'La sesión venció. Ingresá de nuevo.';
  if (status === 403) return 'Esta cuenta no tiene permiso para esto.';
  if (status === 404) return 'No existe o ya no está disponible.';
  if (status === 409) return 'Alguien más lo cambió mientras tanto. Recargá y revisá.';
  if (status === 429) return 'Demasiadas solicitudes seguidas. Esperá un momento.';
  if (status >= 500) return 'El servidor tuvo un problema. Probá de nuevo en un momento.';
  return `El servidor respondió con un error (${status}).`;
}

/** Que tipo de falla es, para mostrar el estado de error correcto. */
export function tipoDeError(error: unknown): 'red' | 'sesion' | 'permiso' | 'no-existe' | 'enlace' | 'servidor' | 'otro' {
  if (!(error instanceof ApiError)) return 'otro';
  if (error.status === 0) return 'red';
  if (error.status === 401) return 'sesion';
  if (error.status === 403) return 'permiso';
  if (error.status === 404) return 'no-existe';
  if (error.status === 400) return 'enlace';
  if (error.status >= 500) return 'servidor';
  return 'otro';
}

export const mensajeDe = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'Algo salió mal. Probá de nuevo.';
