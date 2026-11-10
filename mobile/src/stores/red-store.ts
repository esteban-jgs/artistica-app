import { create } from 'zustand';

// Cuantas solicitudes llevan mas de unos segundos sin respuesta. Render
// duerme la API sin trafico y tarda cerca de un minuto en despertar (D33)
type RedState = { lentas: number; sumar: () => void; restar: () => void };

export const useRedStore = create<RedState>((set) => ({
  lentas: 0,
  sumar: () => set((state) => ({ lentas: state.lentas + 1 })),
  restar: () => set((state) => ({ lentas: Math.max(0, state.lentas - 1) })),
}));
