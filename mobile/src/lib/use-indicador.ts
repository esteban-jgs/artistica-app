import { useEffect, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

// La pastilla que marca la opcion elegida en un selector de segmentos se
// desliza hasta la nueva en vez de saltar. El contenedor mide su ancho con
// `onLayout` y la pastilla, en posicion absoluta, usa `estilo`. `relleno` es
// el padding interno del contenedor, que la pastilla respeta
export function useIndicador(cantidad: number, indice: number, relleno = 4) {
  const [ancho, setAncho] = useState(0);
  const posicion = useSharedValue(indice);

  useEffect(() => {
    posicion.value = withSpring(indice, { damping: 18, stiffness: 220, mass: 0.7 });
  }, [indice, posicion]);

  const segmento = ancho > 0 ? (ancho - relleno * 2) / cantidad : 0;
  const estilo = useAnimatedStyle(() => ({
    position: 'absolute',
    top: relleno,
    bottom: relleno,
    left: relleno,
    width: segmento,
    opacity: segmento > 0 ? 1 : 0,
    transform: [{ translateX: posicion.value * segmento }],
  }));

  const onLayout = (event: LayoutChangeEvent) => setAncho(event.nativeEvent.layout.width);
  return { onLayout, estilo };
}
