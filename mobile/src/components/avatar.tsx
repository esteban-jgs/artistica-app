import { useState } from 'react';
import { Text, View } from 'react-native';

import { Image } from '@/components/image';
import { roleColors } from '@/theme';

/**
 * Foto de perfil, o la inicial sobre el color del rol si no hay foto o si la
 * imagen no carga (lote 14b: foto_url viene en cada perfil que se muestra).
 */
export function Avatar({
  initial,
  color = 'terracota',
  size = 44,
  uri,
}: {
  initial: string;
  color?: keyof typeof roleColors;
  size?: number;
  uri?: string | null;
}) {
  const [fallo, setFallo] = useState<string | null>(null);
  if (uri && fallo !== uri) {
    return (
      <Image
        source={{ uri }}
        accessibilityIgnoresInvertColors
        onError={() => setFallo(uri)}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: roleColors[color].base }}
      />
    );
  }
  return (
    <View
      className="items-center justify-center rounded-full"
      style={{ width: size, height: size, backgroundColor: roleColors[color].base }}>
      <Text className="font-serif text-lg text-sand-50" style={{ fontSize: size * 0.4 }}>
        {initial}
      </Text>
    </View>
  );
}
