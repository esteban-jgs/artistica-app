import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { escalasTexto } from '@/theme';

export type EscalaTextoId = (typeof escalasTexto)[number]['id'];

type PreferenciasState = {
  escalaTexto: EscalaTextoId;
  setEscalaTexto: (id: EscalaTextoId) => void;
  // La guia del atajo para publicar (mantener Inicio y deslizar) ya se vio
  vioAtajoPublicar: boolean;
  marcarAtajoVisto: () => void;
};

// Preferencias del telefono, no de la cuenta: sobreviven al cerrar sesion
export const usePreferenciasStore = create<PreferenciasState>()(
  persist(
    (set) => ({
      escalaTexto: 'normal',
      setEscalaTexto: (escalaTexto) => set({ escalaTexto }),
      vioAtajoPublicar: false,
      marcarAtajoVisto: () => set({ vioAtajoPublicar: true }),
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

// Si ya se leyo lo guardado en el telefono. Antes de eso los valores son los
// de fabrica: algo que solo se muestra una vez tiene que esperar a saberlo
export function usePreferenciasCargadas() {
  return useSyncExternalStore(
    (avisar) => usePreferenciasStore.persist.onFinishHydration(avisar),
    () => usePreferenciasStore.persist.hasHydrated(),
  );
}
