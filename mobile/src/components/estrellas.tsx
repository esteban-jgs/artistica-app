import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { colors } from '@/theme';

/** Calificacion de 1 a 5. Sin onChange solo se muestra. */
export function Estrellas({
  value,
  onChange,
  size = 30,
  disabled,
}: {
  value: number;
  onChange?: (estrellas: number) => void;
  size?: number;
  disabled?: boolean;
}) {
  const editable = Boolean(onChange) && !disabled;
  if (!onChange) {
    return (
      <View
        className="flex-row gap-0.5"
        accessible
        accessibilityRole="image"
        accessibilityLabel={value === 1 ? '1 estrella de 5' : `${value} estrellas de 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Ionicons key={n} name={n <= value ? 'star' : 'star-outline'} size={size} color={colors.gold} />
        ))}
      </View>
    );
  }
  return (
    <View className="flex-row justify-center gap-2" accessibilityRole="radiogroup">
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          onPress={() => onChange(n)}
          disabled={!editable}
          hitSlop={4}
          accessibilityRole="radio"
          accessibilityLabel={n === 1 ? '1 estrella' : `${n} estrellas`}
          accessibilityState={{ checked: n === value, disabled: !editable }}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={size} color={colors.gold} />
        </Pressable>
      ))}
    </View>
  );
}
