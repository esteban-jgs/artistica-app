import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 60_000,
    },
  },
});

// React Query no sabe solo cuando la app pasa a segundo plano en el
// telefono: sin esto los sondeos (chat, bandeja, pedidos) siguen pidiendo
// con la app minimizada. Al volver, lo vencido se refresca solo
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (estado) => focusManager.setFocused(estado === 'active'));
}
