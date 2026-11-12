import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Surface } from '@/components/surface';
import { colors } from '@/theme';

type ActionButtonVariant = 'primary' | 'surface' | 'ghost';

export function ActionButton({
  variant,
  icon,
  label,
  onPress,
  style,
}: {
  variant: ActionButtonVariant;
  icon: ReactNode;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (variant === 'primary') {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={style}>
        {({ pressed }) => (
          <View style={[styles.primary, pressed && styles.primaryPressed]}>
            {icon}
            <Text className="text-destacado" style={styles.primaryLabel}>{label}</Text>
          </View>
        )}
      </Pressable>
    );
  }

  if (variant === 'surface') {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={[styles.surfaceWrap, style]}>
        {({ pressed }) => (
          <Surface tone="light" radius={17} style={pressed && styles.surfacePressed}>
            <View style={styles.surfaceContent}>
              {icon}
              <Text className="text-cuerpo" style={styles.surfaceLabel}>{label}</Text>
            </View>
          </Surface>
        )}
      </Pressable>
    );
  }

  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={style}>
      {({ pressed }) => (
        <View style={[styles.ghost, pressed && styles.ghostPressed]}>
          <Text className="text-cuerpo" style={styles.ghostLabel}>{label}</Text>
          {icon}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.accent.DEFAULT,
    borderRadius: 19,
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    shadowColor: colors.accent.DEFAULT,
    shadowOpacity: 0.5,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  primaryPressed: {
    backgroundColor: colors.accent.dark,
  },
  primaryLabel: {
    fontWeight: '600',
    color: '#ffffff',
  },
  surfaceWrap: {
    flex: 1,
  },
  surfacePressed: {
    opacity: 0.85,
  },
  surfaceContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  surfaceLabel: {
    fontWeight: '600',
    color: '#ffffff',
  },
  ghost: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 20,
  },
  ghostPressed: {
    opacity: 0.6,
  },
  ghostLabel: {
    fontWeight: '600',
    color: 'rgba(255,255,255,0.82)',
  },
});
