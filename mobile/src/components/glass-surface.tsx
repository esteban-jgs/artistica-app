import { LiquidGlassView } from '@sbaiahmed1/react-native-blur';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '@/theme';

// Vidrio nativo en iOS y en Android 13+. En Android viejo la libreria cae a
// un blur que se recalcula en cada cuadro y se traba con el feed detras:
// ahi va un panel solido translucido que se ve casi igual
export const SUPPORTS_GLASS = Platform.OS === 'ios' || (Platform.OS === 'android' && Platform.Version >= 33);

type Tone = 'ink' | 'light';

const TONES: Record<Tone, { tint: string; opacity: number; fallback: string; border: string; highlight: string }> = {
  // Lo que flota sobre el corcho: barra de navegacion, encabezados, botones
  ink: {
    tint: colors.ink.DEFAULT,
    opacity: 0.72,
    fallback: 'rgba(32,29,26,0.86)',
    border: 'rgba(255,255,255,0.14)',
    highlight: 'rgba(255,255,255,0.10)',
  },
  // Vidrio claro sobre fotos oscuras, con texto blanco encima (bienvenida)
  light: {
    tint: '#ffffff',
    opacity: 0.7,
    fallback: 'rgba(255,255,255,0.16)',
    border: 'rgba(255,255,255,0.3)',
    highlight: 'rgba(255,255,255,0.35)',
  },
};

// La receta unica del vidrio. El efecto va de fondo y el contenido encima,
// con un borde fino y un brillo arriba que lo despegan del fondo aunque el
// tinte sea parecido a lo que tiene detras
export function GlassSurface({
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
          backgroundColor: SUPPORTS_GLASS ? undefined : recipe.fallback,
        },
        style,
      ]}>
      {SUPPORTS_GLASS && (
        <LiquidGlassView
          glassType="clear"
          glassTintColor={recipe.tint}
          glassOpacity={recipe.opacity}
          isInteractive={false}
          style={StyleSheet.absoluteFill}
        />
      )}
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
