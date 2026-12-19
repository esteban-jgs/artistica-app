import { Image } from 'expo-image';
import { Redirect } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { intentar } from '@/lib/intentar';
import { irALaRaiz } from '@/lib/navegar';
import { cargarMiPerfil, cerrarSesion, DESTINO } from '@/lib/sesion';
import { useAuthStore } from '@/stores/auth-store';
import { colors } from '@/theme';

// Arranque de la app. No es una pantalla: decide a donde ir. Con sesion
// guardada carga el perfil y entra al feed; sin sesion manda a la bienvenida.
// Se ve igual que el splash nativo para que el paso entre los dos no se note
export default function ArranqueScreen() {
  const authLoading = useAuthStore((state) => state.isLoading);
  const hasSession = useAuthStore((state) => state.session !== null);
  const [fallo, setFallo] = useState(false);
  const cargando = useRef(false);

  const entrar = () => {
    if (cargando.current) return;
    cargando.current = true;
    setFallo(false);
    intentar(cargarMiPerfil).then((resultado) => {
      cargando.current = false;
      if (resultado.ok) irALaRaiz(DESTINO[resultado.valor]);
      else setFallo(true);
    });
  };

  useEffect(() => {
    if (!authLoading && hasSession) entrar();
  }, [authLoading, hasSession]);

  if (!authLoading && !hasSession) return <Redirect href="/bienvenida" />;

  // La sesion sigue guardada pero el servidor no respondio: se reintenta sin
  // pedir el correo de nuevo
  const usarOtraCuenta = async () => {
    await intentar(cerrarSesion);
    irALaRaiz('/bienvenida');
  };

  return (
    <View className="flex-1 items-center justify-center bg-sand-100 px-8">
      <Image
        source={require('@/assets/images/logo-mark.png')}
        style={{ width: 120, height: 120 }}
        contentFit="contain"
        transition={0}
      />
      {fallo ? (
        <Animated.View entering={FadeIn} className="mt-6 items-center gap-3">
          <Text className="text-center text-cuerpo text-stone-700">
            No pudimos conectar con el servidor. Tu sesión sigue guardada.
          </Text>
          <Pressable accessibilityRole="button" onPress={entrar} className="rounded-full bg-accent px-6 py-3">
            <Text className="text-cuerpo font-semibold text-sand-50">Reintentar</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={usarOtraCuenta} className="px-4 py-2">
            <Text className="text-cuerpo text-stone-700">Usar otra cuenta</Text>
          </Pressable>
        </Animated.View>
      ) : (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.stone[700]} />
      )}
    </View>
  );
}
