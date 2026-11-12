import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { escalasTexto } from '@/theme';

export type EscalaTextoId = (typeof escalasTexto)[number]['id'];

type PreferenciasState = {
  escalaTexto: EscalaTextoId;
  setEscalaTexto: (id: EscalaTextoId) => void;
};

// Preferencias del telefono, no de la cuenta: sobreviven al cerrar sesion
export const usePreferenciasStore = create<PreferenciasState>()(
  persist(
    (set) => ({
      escalaTexto: 'normal',
      setEscalaTexto: (escalaTexto) => set({ escalaTexto }),
    }),
    {
      name: 'artistica-preferencias',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);

export function factorDeEscala(id: EscalaTextoId) {
  return escalasTexto.find((escala) => escala.id === id)?.factor ?? 1;
}
