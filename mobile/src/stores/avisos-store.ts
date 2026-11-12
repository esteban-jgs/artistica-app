import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

// Lo que hace falta para volver a dibujar un aviso y abrir su destino
export type AvisoGuardado = {
  id: string;
  icono: string;
  texto: string;
  quien: string;
  handle: string;
  cuando: string;
  destino: { tipo: 'chat' | 'pedido'; id: string };
};

const MAXIMO = 40;

type AvisosState = {
  // Handle de la cuenta duena del historial: otra cuenta en el mismo telefono empieza de cero
  duenio: string | null;
  historial: AvisoGuardado[];
  registrar: (duenio: string, avisos: AvisoGuardado[]) => void;
  clear: () => void;
};

// Sin notificaciones push (D22) los avisos salen de lo que esta pendiente:
// un mensaje leido dejaba de ser aviso y desaparecia de la lista. Este
// historial los conserva en el telefono, ya leidos, como cualquier bandeja
export const useAvisosStore = create<AvisosState>()(
  persist(
    (set, get) => ({
      duenio: null,
      historial: [],
      registrar: (duenio, avisos) => {
        const previo = get().duenio === duenio ? get().historial : [];
        const nuevos = new Map(avisos.map((a) => [a.id, a]));
        const cambio =
          get().duenio !== duenio ||
          avisos.some((a) => {
            const antes = previo.find((p) => p.id === a.id);
            return !antes || antes.cuando !== a.cuando || antes.texto !== a.texto;
          });
        if (!cambio) return;
        const historial = [...avisos, ...previo.filter((p) => !nuevos.has(p.id))]
          .sort((a, b) => b.cuando.localeCompare(a.cuando))
          .slice(0, MAXIMO);
        set({ duenio, historial });
      },
      clear: () => set({ duenio: null, historial: [] }),
    }),
    {
      name: 'artistica-avisos',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ duenio, historial }) => ({ duenio, historial }),
    },
  ),
);
