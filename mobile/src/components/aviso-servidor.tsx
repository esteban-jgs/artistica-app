import { ActivityIndicator, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface } from '@/components/glass-surface';
import { useRedStore } from '@/stores/red-store';
import { colors } from '@/theme';

// Aviso flotante mientras alguna solicitud tarda: casi siempre es la API
// despertando, y asi nadie cree que la app se colgo
export function AvisoServidor() {
  const lentas = useRedStore((state) => state.lentas);
  const { top } = useSafeAreaInsets();
  if (lentas === 0) return null;
  return (
    <Animated.View
      entering={FadeInUp}
      exiting={FadeOutUp}
      pointerEvents="none"
      style={{ position: 'absolute', top: top + 8, left: 0, right: 0, alignItems: 'center', zIndex: 100 }}>
      <GlassSurface radius={999} style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
        <View className="flex-row items-center gap-2" accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={colors.sand[50]} />
          <Text className="text-meta font-semibold text-sand-50">Despertando el servidor, puede tardar un minuto…</Text>
        </View>
      </GlassSurface>
    </Animated.View>
  );
}
