import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { EmptyState, ErrorState } from '@/components/empty-state';
import { Estrellas } from '@/components/estrellas';
import { Skeleton } from '@/components/skeleton';
import { promedioLegible, useResenasPerfil, useResumenResenas } from '@/lib/resenas';
import { haceCuanto } from '@/lib/tiempo';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

const TIPO = { encargo: 'Encargo', evento: 'Evento', obra_disponible: 'Obra' } as const;

/** "★ 4,5 · 12 reseñas" debajo del nombre. Sin reseñas no muestra nada. */
export function ResumenResenas({ handle, onPress }: { handle: string; onPress?: () => void }) {
  const { data } = useResumenResenas(handle, true);
  const promedio = promedioLegible(data?.promedio ?? null);
  if (!data || data.total === 0 || !promedio) return null;
  const texto = `${promedio} · ${data.total === 1 ? '1 reseña' : `${data.total} reseñas`}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Calificación ${promedio} de 5, ${data.total === 1 ? '1 reseña' : `${data.total} reseñas`}. Ver reseñas`}
      onPress={onPress}
      disabled={!onPress}
      hitSlop={6}
      className="flex-row items-center gap-1">
      <Ionicons name="star" size={14} color={colors.gold} />
      <Text className="text-meta font-semibold text-stone-800">{texto}</Text>
    </Pressable>
  );
}

/** Las reseñas que recibió el perfil, por páginas. */
export function ListaResenas({ handle }: { handle: string }) {
  const lista = useResenasPerfil(handle, true);
  const yo = useProfileStore((state) => state.profile.handle);
  const resenas = lista.data?.pages.flatMap((p) => p.items) ?? [];

  if (lista.isPending) {
    return (
      <View className="mt-4 gap-3">
        <Skeleton height={90} radius={12} />
        <Skeleton height={90} radius={12} />
      </View>
    );
  }
  if (lista.isError) {
    return (
      <View className="mt-4">
        <ErrorState onRetry={() => lista.refetch()} error={lista.error} />
      </View>
    );
  }
  if (resenas.length === 0) {
    return (
      <View className="mt-4">
        <EmptyState icon="star-outline" title="Todavía no tiene reseñas" />
      </View>
    );
  }
  return (
    <View className="mt-4 gap-3">
      {resenas.map((r) => (
        <View key={r.id} className="gap-1.5 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
          <View className="flex-row items-center justify-between">
            <Estrellas value={r.calificacion} size={16} />
            <Text className="text-meta text-stone-700">
              {TIPO[r.tipo_pedido] ?? 'Pedido'} · {haceCuanto(r.created_at)}
            </Text>
          </View>
          {r.texto ? <Text className="text-cuerpo text-ink">{r.texto}</Text> : null}
          <View className="flex-row items-center justify-between">
            <Text className="text-meta font-semibold text-stone-800">{r.autor.nombre}</Text>
            {/* Las reseñas ajenas se pueden reportar; las propias no */}
            {r.autor.handle !== yo && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Reportar la reseña de ${r.autor.nombre}`}
                onPress={() => router.push({ pathname: '/reportar', params: { tipo: 'resena', id: r.id } })}
                hitSlop={8}>
                <Text className="text-meta font-semibold text-stone-700">Reportar</Text>
              </Pressable>
            )}
          </View>
        </View>
      ))}
      {lista.hasNextPage && (
        <Pressable
          accessibilityRole="button"
          onPress={() => lista.fetchNextPage()}
          disabled={lista.isFetchingNextPage}
          className="items-center py-2">
          {lista.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent.DEFAULT} />
          ) : (
            <Text className="text-cuerpo font-semibold text-accent-dark">Ver más reseñas</Text>
          )}
        </Pressable>
      )}
    </View>
  );
}
