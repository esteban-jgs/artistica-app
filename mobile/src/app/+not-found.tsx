import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { colors } from '@/theme';

// Un enlace que no lleva a ninguna pantalla (roto, viejo o armado a mano)
export default function NoEncontrado() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View className="flex-1 items-center justify-center gap-3 bg-sand-100 px-8">
        <Ionicons name="compass-outline" size={44} color={colors.accent.DEFAULT} />
        <Text className="text-center font-serif text-encabezado italic text-ink">Este enlace no lleva a ningún lado</Text>
        <Text className="text-center text-cuerpo text-stone-700">Puede que esté roto o que ya no exista.</Text>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/')} className="mt-2 rounded-full bg-accent px-6 py-3">
          <Text className="text-cuerpo font-semibold text-sand-50">Ir al inicio</Text>
        </Pressable>
      </View>
    </>
  );
}
