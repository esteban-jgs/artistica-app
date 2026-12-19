import { useEffect, useId, useRef, type ReactNode } from 'react';

type Props = {
  abierto: boolean;
  titulo: string;
  children: ReactNode;
  textoConfirmar: string;
  /** Accion destructiva: el foco arranca en Cancelar y el boton va en rojo. */
  peligro?: boolean;
  pendiente?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
};

/**
 * Dialogo modal nativo: atrapa el foco, cierra con Escape y devuelve el foco
 * a quien lo abrio. Nunca window.confirm.
 */
export function Confirmar({ abierto, titulo, children, textoConfirmar, peligro, pendiente, onConfirmar, onCancelar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const confirmar = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (abierto && !d.open) {
      d.showModal();
      (peligro ? cancelar : confirmar).current?.focus();
    } else if (!abierto && d.open) {
      d.close();
    }
  }, [abierto, peligro]);

  return (
    <dialog
      ref={dialogo}
      className="dialogo"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      onCancel={(e) => {
        e.preventDefault();
        if (!pendiente) onCancelar();
      }}>
      <h2 id={`${id}-titulo`} className="dialogo-titulo">
        {titulo}
      </h2>
      <div id={`${id}-texto`} className="dialogo-texto">
        {children}
      </div>
      <div className="dialogo-acciones">
        <button ref={cancelar} type="button" className="boton boton-secundario" onClick={onCancelar} disabled={pendiente}>
          Cancelar
        </button>
        <button
          ref={confirmar}
          type="button"
          className={`boton ${peligro ? 'boton-peligro' : 'boton-primario'}`}
          onClick={onConfirmar}
          disabled={pendiente}>
          {pendiente ? 'Procesando…' : textoConfirmar}
        </button>
      </div>
    </dialog>
  );
}
