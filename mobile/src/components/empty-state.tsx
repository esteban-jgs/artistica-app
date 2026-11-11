import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { colors, NOTE_SHADOW } from '@/theme';

// Nota de papel para cuando una lista no tiene nada, o no se pudo cargar.
// Siempre dice que paso y, si se puede, que hacer
export function EmptyState({
  icon,
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View className="items-center gap-2 rounded-xl bg-sand-50 px-6 py-10" style={NOTE_SHADOW}>
      <View className="mb-1 h-14 w-14 items-center justify-center rounded-full bg-sand-200">
        <Ionicons name={icon} size={26} color={colors.stone[800]} />
      </View>
      <Text className="text-center font-serif text-xl italic text-ink">{title}</Text>
      {message && <Text className="text-center text-sm text-stone-700">{message}</Text>}
      {actionLabel && onAction && (
        <Pressable accessibilityRole="button" onPress={onAction} className="mt-3 rounded-full bg-accent px-5 py-2.5">
          <Text className="text-sm font-semibold text-sand-50">{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

// Error compacto, para dentro de una tarjeta: nunca se muestra como si no hubiera datos
export function ErrorInline({ texto, onRetry }: { texto: string; onRetry: () => void }) {
  return (
    <View className="flex-row items-center gap-2 rounded-xl bg-sand-100 px-3 py-2.5">
      <Ionicons name="cloud-offline-outline" size={16} color={colors.stone[800]} />
      <Text className="flex-1 text-xs text-stone-800">{texto}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8}>
        <Text className="text-xs font-semibold text-accent-dark">Reintentar</Text>
      </Pressable>
    </View>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon="cloud-offline-outline"
      title="No pudimos cargar esto"
      message="Revisá tu conexión e intentá de nuevo."
      actionLabel="Reintentar"
      onAction={onRetry}
    />
  );
}
