import { useEffect } from 'react';
import { View, type DimensionValue } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors, NOTE_SHADOW } from '@/theme';

// Bloque que late suave mientras llega el contenido de verdad
export function Skeleton({
  width = '100%',
  height,
  radius = 8,
}: {
  width?: DimensionValue;
  height: DimensionValue;
  radius?: number;
}) {
  const pulse = useSharedValue(0.55);

  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 750, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [pulse]);

  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: colors.sand[300] }, style]} />
  );
}

// Misma silueta que la nota de una publicacion del feed, para que al llegar
// los datos nada salte de lugar
export function PostCardSkeleton() {
  return (
    <View className="rounded-xl" style={NOTE_SHADOW}>
      <View className="gap-3 rounded-xl bg-sand-50 p-4">
        <View className="flex-row items-center gap-3">
          <Skeleton width={40} height={40} radius={20} />
          <View className="flex-1 gap-1.5">
            <Skeleton width="45%" height={12} />
            <Skeleton width="30%" height={10} />
          </View>
        </View>
        <View style={{ aspectRatio: 4 / 5 }}>
          <Skeleton height="100%" radius={16} />
        </View>
        <View className="flex-row gap-4">
          <Skeleton width={44} height={20} radius={10} />
          <Skeleton width={44} height={20} radius={10} />
          <Skeleton width={44} height={20} radius={10} />
        </View>
        <Skeleton width="80%" height={14} />
        <Skeleton width="55%" height={14} />
      </View>
    </View>
  );
}
