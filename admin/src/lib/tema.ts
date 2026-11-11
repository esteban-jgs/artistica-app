import { useEffect, useState } from 'react';

export type Tema = 'sistema' | 'claro' | 'oscuro';
const CLAVE = 'artistica-admin-tema';

function leer(): Tema {
  try {
    const v = window.localStorage.getItem(CLAVE);
    return v === 'claro' || v === 'oscuro' ? v : 'sistema';
  } catch {
    return 'sistema';
  }
}

/** Tema elegido por la persona; "sistema" sigue al sistema operativo. */
export function useTema() {
  const [tema, setTema] = useState<Tema>(leer);

  useEffect(() => {
    const raiz = document.documentElement;
    if (tema === 'sistema') raiz.removeAttribute('data-theme');
    else raiz.setAttribute('data-theme', tema === 'oscuro' ? 'dark' : 'light');
    try {
      window.localStorage.setItem(CLAVE, tema);
    } catch {
      // Sin almacenamiento el tema vale solo para esta visita
    }
  }, [tema]);

  return [tema, setTema] as const;
}
