import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

type Tone = 'ink' | 'light';

const TONES: Record<Tone, { fill: string; border: string; highlight: string }> = {
  // Lo que flota sobre el corcho: barra de navegacion, encabezados, botones
  ink: {
    fill: 'rgba(32,29,26,0.94)',
    border: 'rgba(255,255,255,0.14)',
    highlight: 'rgba(255,255,255,0.10)',
  },
  // Panel claro sobre fotos oscuras, con texto blanco encima (bienvenida)
  light: {
    fill: 'rgba(255,255,255,0.16)',
    border: 'rgba(255,255,255,0.3)',
    highlight: 'rgba(255,255,255,0.35)',
  },
};

// Panel solido de lo que flota: un borde fino y un brillo arriba que lo
// despegan del fondo aunque el color sea parecido a lo que tiene detras
export function Surface({
  tone = 'ink',
  radius,
  style,
  children,
}: {
  tone?: Tone;
  radius: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const recipe = TONES[tone];
  return (
    <View
      style={[
        {
          borderRadius: radius,
          overflow: 'hidden',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: recipe.border,
          backgroundColor: recipe.fill,
        },
        style,
      ]}>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: radius / 2,
          right: radius / 2,
          height: 1,
          backgroundColor: recipe.highlight,
        }}
      />
      {children}
    </View>
  );
}
