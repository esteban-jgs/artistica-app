import '@/global.css';

import {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
  useFonts,
} from '@expo-google-fonts/instrument-serif';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AvisoServidor } from '@/components/aviso-servidor';
import { queryClient } from '@/lib/query-client';
import { listenToAuth } from '@/stores/auth-store';

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
  });

  useEffect(() => listenToAuth(), []);

  if (!fontsLoaded) {
    return <View className="flex-1 bg-sand-100" />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="create" options={{ presentation: 'modal' }} />
          <Stack.Screen name="editar-perfil" options={{ presentation: 'modal' }} />
          <Stack.Screen name="cotizar" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pagar" options={{ presentation: 'modal' }} />
          <Stack.Screen name="reportar" options={{ presentation: 'modal' }} />
          <Stack.Screen
            name="comments"
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen
            name="share"
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen
            name="solicitar-comision"
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen
            name="opciones-publicacion"
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen name="ver-obra" options={{ presentation: 'fullScreenModal' }} />
        </Stack>
        <AvisoServidor />
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
