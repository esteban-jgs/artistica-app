import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { GlassSurface } from '@/components/glass-surface';
import { colors } from '@/theme';

type GlassButtonVariant = 'primary' | 'glass' | 'ghost';

export function GlassButton({
  variant,
  icon,
  label,
  onPress,
  style,
}: {
  variant: GlassButtonVariant;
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

  if (variant === 'glass') {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={[styles.glassWrap, style]}>
        {({ pressed }) => (
          <GlassSurface tone="light" radius={17} style={pressed && styles.glassPressed}>
            <View style={styles.glassContent}>
              {icon}
              <Text className="text-cuerpo" style={styles.glassLabel}>{label}</Text>
            </View>
          </GlassSurface>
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
  glassWrap: {
    flex: 1,
  },
  glassPressed: {
    opacity: 0.85,
  },
  glassContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  glassLabel: {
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
