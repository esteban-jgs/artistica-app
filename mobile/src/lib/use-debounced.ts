import { useEffect, useState } from 'react';

// El valor, pero recien cuando deja de cambiar por `ms`: evita una
// solicitud por cada letra que se escribe en la busqueda
export function useDebounced<T>(value: T, ms = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
