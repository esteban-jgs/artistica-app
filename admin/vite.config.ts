import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

// Cabeceras de seguridad para el servidor local. La CSP va aparte (en el HTML
// del build) porque en desarrollo Vite inyecta un script en linea para recargar
const CABECERAS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

/** Politica de contenido del build: solo scripts propios, y conexiones a la
 * propia API y a Supabase (login y las imagenes firmadas). */
function politicaDeContenido(supabase: string | undefined): Plugin {
  const origenSupabase = supabase ? new URL(supabase).origin : '';
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `img-src 'self' data: blob: ${origenSupabase}`,
    "font-src 'self'",
    `connect-src 'self' ${origenSupabase}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'politica-de-contenido',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const api = env.VITE_API_URL?.replace(/\/+$/, '');
  // El navegador llama a /api del mismo origen y Vite lo reenvia a la API:
  // asi el panel funciona en local aunque la API no tenga CORS (P11)
  const proxy = api ? { '/api': { target: api, changeOrigin: true, secure: true } } : undefined;

  return {
    plugins: [react(), politicaDeContenido(env.VITE_SUPABASE_URL)],
    server: { host: 'localhost', port: 5174, strictPort: true, proxy, headers: CABECERAS },
    preview: { host: 'localhost', port: 5174, strictPort: true, proxy, headers: CABECERAS },
    build: {
      sourcemap: false,
      rollupOptions: {
        output: { manualChunks: { supabase: ['@supabase/supabase-js'], react: ['react', 'react-dom', 'react-router'] } },
      },
    },
  };
});
