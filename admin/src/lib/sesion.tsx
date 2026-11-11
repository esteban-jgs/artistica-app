import { useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, cuandoVenzaLaSesion, mensajeDe } from './api';
import { supabase } from './supabase';
import type { PerfilPropio } from './tipos';

// Sin actividad por este tiempo se cierra la sesion: es un panel con poder
const INACTIVIDAD_MS = 30 * 60 * 1000;

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'fuera'; aviso?: string }
  | { tipo: 'dentro'; perfil: PerfilPropio };

type Sesion = {
  estado: Estado;
  ingresar: (correo: string, clave: string) => Promise<void>;
  salir: (aviso?: string) => Promise<void>;
};

const Contexto = createContext<Sesion | null>(null);

export function ProveedorDeSesion({ children }: { children: ReactNode }) {
  const cliente = useQueryClient();
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const verificando = useRef<string | null>(null);

  const salir = useCallback(
    async (aviso?: string) => {
      // Nada de lo que se vio queda en memoria para la siguiente persona
      cliente.cancelQueries();
      cliente.clear();
      verificando.current = null;
      await supabase?.auth.signOut().catch(() => undefined);
      setEstado({ tipo: 'fuera', aviso });
    },
    [cliente],
  );

  // Con sesion de Supabase, el backend dice si la cuenta es de moderacion
  const verificar = useCallback(
    async (sesion: Session | null) => {
      if (!sesion) {
        setEstado((e) => (e.tipo === 'fuera' ? e : { tipo: 'fuera' }));
        return;
      }
      if (verificando.current === sesion.user.id) return;
      verificando.current = sesion.user.id;
      try {
        const perfil = await api<PerfilPropio>('/perfiles/yo');
        if (perfil.rol !== 'admin') {
          await salir('Esta cuenta no es de moderación. Ingresá con una cuenta de administración.');
          return;
        }
        setEstado({ tipo: 'dentro', perfil });
      } catch (error) {
        const aviso =
          error instanceof ApiError && error.status === 404
            ? 'Esta cuenta no tiene perfil en ArtísTica.'
            : `No pudimos verificar la cuenta: ${mensajeDe(error)}`;
        await salir(aviso);
      }
    },
    [salir],
  );

  useEffect(() => {
    if (!supabase) {
      setEstado({ tipo: 'fuera', aviso: 'Falta configurar el panel: copiá admin/.env.example a admin/.env.local.' });
      return;
    }
    supabase.auth.getSession().then(({ data }) => verificar(data.session));
    const { data } = supabase.auth.onAuthStateChange((evento, sesion) => {
      if (evento === 'SIGNED_OUT') setEstado((e) => (e.tipo === 'fuera' ? e : { tipo: 'fuera' }));
      if (evento === 'SIGNED_IN') verificar(sesion);
    });
    return () => data.subscription.unsubscribe();
  }, [verificar]);

  useEffect(() => cuandoVenzaLaSesion(() => salir('La sesión venció. Ingresá de nuevo.')), [salir]);

  // Cierre por inactividad, solo con la sesion abierta
  useEffect(() => {
    if (estado.tipo !== 'dentro') return;
    let temporizador = window.setTimeout(() => salir('Cerramos la sesión por inactividad.'), INACTIVIDAD_MS);
    const reiniciar = () => {
      window.clearTimeout(temporizador);
      temporizador = window.setTimeout(() => salir('Cerramos la sesión por inactividad.'), INACTIVIDAD_MS);
    };
    const eventos = ['pointerdown', 'keydown', 'scroll'] as const;
    for (const e of eventos) window.addEventListener(e, reiniciar, { passive: true });
    return () => {
      window.clearTimeout(temporizador);
      for (const e of eventos) window.removeEventListener(e, reiniciar);
    };
  }, [estado.tipo, salir]);

  const ingresar = useCallback(async (correo: string, clave: string) => {
    if (!supabase) throw new Error('Falta configurar el panel.');
    const { error } = await supabase.auth.signInWithPassword({ email: correo.trim(), password: clave });
    if (error) {
      // Mismo mensaje para correo o clave incorrectos: no se revela cual fallo
      if (error.status === 400) throw new Error('Correo o contraseña incorrectos.');
      if (error.status === 429) throw new Error('Demasiados intentos. Esperá unos minutos.');
      throw new Error('No pudimos conectar para ingresar. Revisá tu conexión.');
    }
  }, []);

  const valor = useMemo(() => ({ estado, ingresar, salir }), [estado, ingresar, salir]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSesion() {
  const sesion = useContext(Contexto);
  if (!sesion) throw new Error('useSesion fuera de ProveedorDeSesion');
  return sesion;
}
