import { useCallback, useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { Confirmar } from './confirmar';

/**
 * Con cambios sin guardar, avisa antes de salir: al cambiar de pantalla dentro
 * del panel y al cerrar o recargar la pestana. Con tambienBusqueda, elegir
 * otro elemento o cambiar un filtro (?reporte=...) tambien avisa.
 *
 * Devuelve el dialogo para dibujar y permitirSalida(), que se llama despues de
 * guardar: la guardia lee el estado al momento de navegar, no el del ultimo
 * render, asi no frena una salida que ya es segura.
 */
export function useGuardiaDeCambios(activo: boolean, { tambienBusqueda = false } = {}) {
  const activoRef = useRef(activo);
  const permitido = useRef(false);
  activoRef.current = activo;
  if (activo === false) permitido.current = false;

  const bloqueo = useBlocker(
    ({ currentLocation, nextLocation }) =>
      activoRef.current &&
      !permitido.current &&
      (currentLocation.pathname !== nextLocation.pathname || (tambienBusqueda && currentLocation.search !== nextLocation.search)),
  );

  useEffect(() => {
    if (!activo) return;
    const antesDeSalir = (e: BeforeUnloadEvent) => {
      if (!permitido.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', antesDeSalir);
    return () => window.removeEventListener('beforeunload', antesDeSalir);
  }, [activo]);

  const permitirSalida = useCallback(() => {
    permitido.current = true;
  }, []);

  const dialogo = (
    <Confirmar
      abierto={bloqueo.state === 'blocked'}
      titulo="¿Descartar lo que escribiste?"
      textoConfirmar="Descartar y salir"
      peligro
      onConfirmar={() => bloqueo.proceed?.()}
      onCancelar={() => bloqueo.reset?.()}>
      <p>Si salís ahora, se pierde lo que escribiste y no se guarda nada.</p>
    </Confirmar>
  );

  return { dialogo, permitirSalida };
}
