import type { ReactNode } from 'react';
import { mensajeDe, tipoDeError } from '../lib/api';

export function Cargando({ filas = 4, etiqueta = 'Cargando' }: { filas?: number; etiqueta?: string }) {
  return (
    <div className="esqueleto" role="status" aria-label={etiqueta}>
      {Array.from({ length: filas }, (_, i) => (
        <span key={i} className="esqueleto-fila" />
      ))}
    </div>
  );
}

export function Vacio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="estado">
      <p className="estado-titulo">{titulo}</p>
      {children && <p className="estado-texto">{children}</p>}
    </div>
  );
}

const TITULOS: Record<ReturnType<typeof tipoDeError>, string> = {
  red: 'Sin conexión con el servidor',
  sesion: 'La sesión venció',
  permiso: 'Sin permiso',
  'no-existe': 'No existe',
  enlace: 'El enlace no es válido',
  servidor: 'El servidor tuvo un problema',
  otro: 'Algo salió mal',
};

/** Un error nunca se muestra como "vacío": dice qué pasó y deja reintentar. */
export function ErrorEstado({ error, onReintentar }: { error: unknown; onReintentar?: () => void }) {
  const tipo = tipoDeError(error);
  const reintentable = tipo === 'red' || tipo === 'servidor' || tipo === 'otro';
  return (
    <div className="estado estado-error" role="alert">
      <p className="estado-titulo">{TITULOS[tipo]}</p>
      <p className="estado-texto">{mensajeDe(error)}</p>
      {reintentable && onReintentar && (
        <button type="button" className="boton boton-secundario" onClick={onReintentar}>
          Reintentar
        </button>
      )}
    </div>
  );
}

export function NoDisponible({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="estado estado-pronto">
      <span className="insignia insignia-aviso">Aún no disponible</span>
      <p className="estado-titulo">{titulo}</p>
      <p className="estado-texto">{children}</p>
    </div>
  );
}

export function CargarMas({
  hayMas,
  cargando,
  onCargar,
}: {
  hayMas: boolean;
  cargando: boolean;
  onCargar: () => void;
}) {
  if (!hayMas) return null;
  return (
    <div className="cargar-mas">
      <button type="button" className="boton boton-secundario" onClick={onCargar} disabled={cargando}>
        {cargando ? 'Cargando…' : 'Cargar más'}
      </button>
    </div>
  );
}
