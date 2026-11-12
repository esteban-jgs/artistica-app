import { router } from 'expo-router';
import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

// Hoja que sube desde abajo sobre un fondo oscuro: comentarios, compartir,
// opciones de una publicacion, solicitar un encargo. Entra al montarse,
// sale con close() y vuelve atras al terminar. heightRatio es la fraccion
// del alto de la ventana que ocupa
export function useBottomSheet(heightRatio: number) {
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.round(windowHeight * heightRatio);

  const backdropOpacity = useSharedValue(0);
  const translateY = useSharedValue(sheetHeight);

  useEffect(() => {
    backdropOpacity.set(withTiming(1, { duration: 220 }));
    translateY.set(withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) }));
    // Los shared values son referencias estables: corre una sola vez, al montarse.
    // Sin supresion de lint, para que React Compiler no se salte este hook
  }, [backdropOpacity, translateY]);

  const close = () => {
    backdropOpacity.set(withTiming(0, { duration: 160 }));
    translateY.set(withTiming(sheetHeight, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(router.back)();
    }));
  };

  // Devuelve la hoja a su lugar: tras un arrastre corto, o mientras se
  // pregunta si descartar lo escrito. Worklet para usarla desde el gesto
  const restore = () => {
    'worklet';
    translateY.set(withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }));
    backdropOpacity.set(withTiming(1, { duration: 200 }));
  };

  // Arrastrar la manija apenas (poca distancia o un tiron rapido) cierra la
  // hoja entera. onDismiss decide como: close directo, o preguntar antes
  const drag = (onDismiss: () => void) =>
    Gesture.Pan()
      .onUpdate((event) => {
        const nextY = Math.max(0, event.translationY);
        translateY.set(nextY);
        backdropOpacity.set(interpolate(nextY, [0, sheetHeight], [1, 0], 'clamp'));
      })
      .onEnd((event) => {
        if (event.translationY > 36 || event.velocityY > 700) runOnJS(onDismiss)();
        else restore();
      });

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  return { sheetHeight, backdropStyle, sheetStyle, close, restore, drag };
}
