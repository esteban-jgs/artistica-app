import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors, NOTE_SHADOW } from '@/theme';

// La guia que muestra, una sola vez, que mantener Inicio y deslizar hacia
// arriba abre una publicacion nueva. Son dos piezas que van dentro de la
// barra, asi se esconden con ella al bajar el feed:
// - FantasmaAtajo flota sobre el icono y repite el gesto. No recibe toques.
// - BurbujaAtajo va en el flujo, encima de la barra: en Android lo que se
//   dibuja fuera de su contenedor no recibe toques, y Entendido tiene que andar

// Un respiro antes de aparecer: primero se ve el inicio, despues la guia
const ESPERA_MS = 900;
// Una vuelta del fantasma: aparece, sube, se arma, se apaga
const VUELTA_MS = 2600;
// Lo que sube el fantasma por encima del "+" real al armarse
export const SUBIDA_FANTASMA = 18;

function useEntrada() {
  const entrada = useSharedValue(0);
  useEffect(() => {
    entrada.set(withDelay(ESPERA_MS, withTiming(1, { duration: 260 })));
  }, [entrada]);
  return entrada;
}

export function FantasmaAtajo({ left, top, size }: { left: number; top: number; size: number }) {
  const reducirMovimiento = useReducedMotion();
  const entrada = useEntrada();
  const vuelta = useSharedValue(0);

  useEffect(() => {
    if (reducirMovimiento) return;
    vuelta.set(withDelay(ESPERA_MS, withRepeat(withTiming(1, { duration: VUELTA_MS, easing: Easing.linear }), -1)));
  }, [vuelta, reducirMovimiento]);

  // El mismo recorrido que el gesto real: sale del icono, sube, se arma
  // (crece un poco) y se apaga para volver a empezar. Sin movimiento, quieto
  const estilo = useAnimatedStyle(() => {
    if (reducirMovimiento) return { opacity: 0.8 * entrada.value, transform: [{ translateY: 0 }, { scale: 1 }] };
    const p = vuelta.value;
    return {
      opacity: interpolate(p, [0, 0.15, 0.7, 0.85, 1], [0, 0.8, 0.8, 0, 0]) * entrada.value,
      transform: [
        { translateY: interpolate(p, [0, 0.25, 0.5, 1], [-top, 0, -SUBIDA_FANTASMA, -SUBIDA_FANTASMA]) },
        { scale: interpolate(p, [0, 0.25, 0.5, 1], [0.6, 1, 1.18, 1.18]) },
      ],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, top }, estilo]}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 2,
          borderStyle: 'dashed',
          borderColor: colors.accent.DEFAULT,
          backgroundColor: 'rgba(194,101,59,0.25)',
        }}>
        <Ionicons name="add" size={22} color={colors.sand[50]} />
      </View>
    </Animated.View>
  );
}

// La burbuja con el texto. `ancho` es el de la barra y `punta` la x del
// centro del "+", para que la punta lo senale. Fuera del boton deja pasar los toques
export function BurbujaAtajo({
  ancho,
  punta,
  separacion,
  onEntendido,
}: {
  ancho: number;
  punta: number;
  separacion: number;
  onEntendido: () => void;
}) {
  const entrada = useEntrada();
  const estilo = useAnimatedStyle(() => ({
    opacity: entrada.value,
    transform: [{ translateY: interpolate(entrada.value, [0, 1], [8, 0]) }],
  }));

  return (
    <Animated.View pointerEvents="box-none" style={[{ width: ancho, marginBottom: separacion }, estilo]}>
      <View pointerEvents="box-none" className="flex-row items-center gap-3 rounded-2xl bg-sand-50 p-3" style={NOTE_SHADOW}>
        <View pointerEvents="none" className="flex-1 gap-0.5" accessible accessibilityLiveRegion="polite">
          <Text className="text-cuerpo font-semibold text-ink">Atajo para publicar</Text>
          <Text className="text-meta text-stone-800">Mantené presionado Inicio y deslizá hacia arriba.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Entendido, ocultar el atajo"
          onPress={onEntendido}
          hitSlop={8}
          className="rounded-full bg-accent px-3 py-2">
          <Text className="text-meta font-semibold text-sand-50">Entendido</Text>
        </Pressable>
      </View>
      {/* La punta de la burbuja, sobre el "+" */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          bottom: -6,
          left: punta - 6,
          width: 12,
          height: 12,
          backgroundColor: colors.sand[50],
          transform: [{ rotate: '45deg' }],
        }}
      />
    </Animated.View>
  );
}
