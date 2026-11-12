import '@fontsource/instrument-serif/400.css';
import './estilos.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation } from 'react-router';
import { ProveedorDeAvisos } from './components/avisos';
import { Cargando } from './components/estados';
import { Marco } from './components/marco';
import { ApiError } from './lib/api';
import { ProveedorDeSesion, useSesion } from './lib/sesion';
import { Analitica } from './pages/analitica';
import { DetalleDisputa } from './pages/disputa';
import { Disputas } from './pages/disputas';
import { Ingresar } from './pages/ingresar';
import { Inicio } from './pages/inicio';
import { Reportes } from './pages/reportes';
import { Cuentas } from './pages/cuentas';
import { ErrorDeRuta, NoEncontrada, Pagos } from './pages/simples';

const cliente = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Un 4xx no mejora reintentando: solo la red o el servidor
      retry: (intentos, error) => intentos < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
    mutations: { retry: false },
  },
});

/** Solo una cuenta de moderacion verificada pasa; el resto vuelve a Ingresar. */
function RequiereSesion() {
  const { estado } = useSesion();
  const ubicacion = useLocation();
  if (estado.tipo === 'cargando') {
    return (
      <main className="ingreso">
        <Cargando filas={3} etiqueta="Revisando la sesión" />
      </main>
    );
  }
  if (estado.tipo !== 'dentro') return <Navigate to="/ingresar" replace state={{ desde: ubicacion.pathname + ubicacion.search }} />;
  return <Outlet />;
}

// Los proveedores van dentro del router para que useBlocker y la sesion convivan
function Raiz() {
  return (
    <ProveedorDeSesion>
      <ProveedorDeAvisos>
        <Outlet />
      </ProveedorDeAvisos>
    </ProveedorDeSesion>
  );
}

const router = createBrowserRouter([
  {
    element: <Raiz />,
    errorElement: <ErrorDeRuta />,
    children: [
      { path: '/ingresar', element: <Ingresar /> },
      {
        element: <RequiereSesion />,
        children: [
          {
            element: <Marco />,
            children: [
              { index: true, element: <Inicio /> },
              { path: 'reportes', element: <Reportes /> },
              { path: 'disputas', element: <Disputas /> },
              { path: 'disputas/:id', element: <DetalleDisputa /> },
              { path: 'pagos', element: <Pagos /> },
              { path: 'analitica', element: <Analitica /> },
              { path: 'cuentas', element: <Cuentas /> },
              { path: '*', element: <NoEncontrada /> },
            ],
          },
        ],
      },
    ],
  },
]);

const raiz = document.getElementById('root');
if (raiz) {
  createRoot(raiz).render(
    <StrictMode>
      <QueryClientProvider client={cliente}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
}
