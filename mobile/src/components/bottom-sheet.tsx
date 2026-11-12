import { Ionicons } from '@expo/vector-icons';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { type GestureType, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';

import { colors } from '@/theme';

// La parte visible de una hoja inferior; la animacion y el arrastre salen de
// useBottomSheet (lib/use-bottom-sheet)

// Fondo oscuro que cierra al tocarlo y la hoja de papel que sube desde abajo.
// `alto` fija su tamano (height) o su tope (maxHeight)
export function HojaInferior({
  backdropStyle,
  sheetStyle,
  onCerrar,
  alto,
  paddingBottom,
  children,
}: {
  backdropStyle: AnimatedStyle<ViewStyle>;
  sheetStyle: AnimatedStyle<ViewStyle>;
  onCerrar: () => void;
  alto: { height: number } | { maxHeight: number };
  // Lo que ocupa el teclado, cuando la hoja tiene que subir sobre el
  paddingBottom?: number;
  children: ReactNode;
}) {
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom }}>
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, backdropStyle]}>
        <Pressable className="flex-1 bg-ink/40" onPress={onCerrar} />
      </Animated.View>
      <Animated.View className="rounded-t-3xl bg-sand-50" style={[alto, sheetStyle]}>
        {children}
      </Animated.View>
    </View>
  );
}

// La manija de arriba: arrastrarla hacia abajo cierra la hoja
export function ManijaHoja({ gesture }: { gesture: GestureType }) {
  return (
    <GestureDetector gesture={gesture}>
      <View className="items-center py-3">
        <View className="h-1 w-10 rounded-full bg-sand-300" />
      </View>
    </GestureDetector>
  );
}

export function TituloHoja({
  titulo,
  onCerrar,
  etiquetaCerrar = 'Cerrar',
}: {
  titulo: string;
  onCerrar: () => void;
  etiquetaCerrar?: string;
}) {
  return (
    <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
      <Text className="text-destacado font-semibold text-ink">{titulo}</Text>
      <Pressable onPress={onCerrar} accessibilityRole="button" accessibilityLabel={etiquetaCerrar}>
        <Ionicons name="close" size={22} color={colors.ink.DEFAULT} />
      </Pressable>
    </View>
  );
}
