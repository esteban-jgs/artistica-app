import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type Aviso = { id: number; texto: string; tono: 'ok' | 'error' };
type Avisar = (texto: string, tono?: Aviso['tono']) => void;

const Contexto = createContext<Avisar>(() => undefined);
let siguiente = 1;

/** Avisos cortos de exito o error que se van solos, leidos por el lector de pantalla. */
export function ProveedorDeAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);

  const avisar = useCallback<Avisar>((texto, tono = 'ok') => {
    const id = siguiente++;
    setAvisos((a) => [...a.slice(-2), { id, texto, tono }]);
    window.setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), tono === 'error' ? 8000 : 4500);
  }, []);

  const valor = useMemo(() => avisar, [avisar]);
  return (
    <Contexto.Provider value={valor}>
      {children}
      <div className="avisos" role="status" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso aviso-${a.tono}`}>
            <span>{a.texto}</span>
            <button
              type="button"
              className="aviso-cerrar"
              aria-label="Cerrar aviso"
              onClick={() => setAvisos((lista) => lista.filter((x) => x.id !== a.id))}>
              ×
            </button>
          </div>
        ))}
      </div>
    </Contexto.Provider>
  );
}

export const useAvisar = () => useContext(Contexto);
