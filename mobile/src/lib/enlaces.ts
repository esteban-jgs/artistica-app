import * as WebBrowser from 'expo-web-browser';

import { ApiError } from '@/lib/api';

// Solo se abren paginas https: una URL de la API nunca puede lanzar otra app
// (intent://), ejecutar codigo (javascript:) ni abrir un archivo local (file://)
export function esEnlaceSeguro(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function exigir(url: string | null | undefined): string {
  if (!esEnlaceSeguro(url)) throw new ApiError(0, 'El enlace que mandó el servidor no es seguro y no se abrió.');
  return url;
}

export const abrirNavegador = (url: string | null | undefined) => WebBrowser.openBrowserAsync(exigir(url));

export const abrirSesionDeAutenticacion = (url: string | null | undefined, retorno: string) =>
  WebBrowser.openAuthSessionAsync(exigir(url), retorno);
