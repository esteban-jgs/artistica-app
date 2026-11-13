import '@/global.css';

import {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
  useFonts,
} from '@expo-google-fonts/instrument-serif';
import { Ionicons } from '@expo/vector-icons';
import { QueryClientProvider } from '@tanstack/react-query';
import { type ErrorBoundaryProps, router, Stack } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AvisoServidor } from '@/components/aviso-servidor';
import { alerta, DialogoHost } from '@/components/dialogo';
import { EscalaTexto } from '@/components/escala-texto';
import { cuandoSeSuspenda, cuandoVenzaLaSesion } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { irALaRaiz } from '@/lib/navegar';
import { cerrarSesion } from '@/lib/sesion';
import { listenToAuth } from '@/stores/auth-store';
import { colors } from '@/theme';

// Si una pantalla falla al dibujarse, en vez de cerrarse la app muestra esto.
// expo-router lo usa para todas las rutas que cuelgan de este layout
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View className="flex-1 items-center justify-center gap-3 bg-sand-100 px-8">
      <Ionicons name="bandage-outline" size={44} color={colors.accent.DEFAULT} />
      <Text className="text-center font-serif text-encabezado italic text-ink">Algo salió mal</Text>
      <Text className="text-center text-cuerpo text-stone-700">
        Esta pantalla tuvo un problema. Podés reintentar o volver al inicio.
      </Text>
      <View className="mt-2 flex-row gap-2">
        <Pressable accessibilityRole="button" onPress={retry} className="rounded-full bg-accent px-6 py-3">
          <Text className="text-cuerpo font-semibold text-sand-50">Reintentar</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/')} className="rounded-full bg-sand-200 px-6 py-3">
          <Text className="text-cuerpo font-semibold text-ink">Ir al inicio</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
  });

  useEffect(() => listenToAuth(), []);

  // Un 401 con sesion es un token vencido o revocado: se sale limpio en vez de
  // dejar la app mostrando errores en cada pantalla
  useEffect(
    () =>
      cuandoVenzaLaSesion(() => {
        cerrarSesion().finally(() => irALaRaiz('/bienvenida'));
        alerta('Tu sesión venció', 'Ingresá de nuevo para seguir.');
      }),
    [],
  );

  // Una cuenta suspendida recibe 403 en todo: se muestra el aviso una vez
  useEffect(() => cuandoSeSuspenda(() => irALaRaiz('/suspendida')), []);

  if (!fontsLoaded) {
    return <View className="flex-1 bg-sand-100" />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <EscalaTexto>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="bienvenida" options={{ animation: 'fade' }} />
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
          <DialogoHost />
        </EscalaTexto>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
