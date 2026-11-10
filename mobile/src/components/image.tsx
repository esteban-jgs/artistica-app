import { Image as ExpoImage, type ImageProps } from 'expo-image';
import { cssInterop } from 'nativewind';

import { colors } from '@/theme';

// expo-image cachea en memoria y disco, y aparece con un fundido en vez de
// saltar. NativeWind no lo conoce: cssInterop le habilita className
cssInterop(ExpoImage, { className: 'style' });

export function Image({
  transition = 180,
  cachePolicy = 'memory-disk',
  contentFit = 'cover',
  style,
  ...props
}: ImageProps & { className?: string }) {
  return (
    <ExpoImage
      transition={transition}
      cachePolicy={cachePolicy}
      contentFit={contentFit}
      // Papel mientras carga, no un hueco transparente sobre el corcho
      style={[{ backgroundColor: colors.sand[200] }, style]}
      {...props}
    />
  );
}
