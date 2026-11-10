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
function readDetail(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('detail' in body)) return null;
  const { detail } = body as { detail: unknown };
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => (item && typeof item === 'object' && 'msg' in item ? String(item.msg) : null))
      .filter(Boolean);
    if (messages.length > 0) return messages.join('. ').replace(/^Value error, /, '');
  }
  return null;
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

export async function api<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  if (!API_URL || !supabase) throw new ApiError(0, 'La app no está conectada al servidor.');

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

  if (response.status === 204) return undefined as T;

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, readDetail(payload) ?? `Error ${response.status} del servidor.`);
  }
  return payload as T;
}
