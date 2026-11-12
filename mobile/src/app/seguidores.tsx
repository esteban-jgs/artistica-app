import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { Skeleton } from '@/components/skeleton';
import { type ListaSocial, type PerfilResumido, useListaSocial } from '@/lib/artistas';
import { colorDe } from '@/lib/publicaciones';
import { colors, NOTE_SHADOW } from '@/theme';

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<PerfilResumido>);

const TITULOS: Record<ListaSocial, string> = { seguidores: 'Seguidores', siguiendo: 'Siguiendo' };

// Seguidores o seguidos de un perfil (GET /perfiles/{handle}/seguidores y /siguiendo)
export default function SeguidoresScreen() {
  const params = useLocalSearchParams<{ handle: string; lista?: ListaSocial }>();
  const lista: ListaSocial = params.lista === 'siguiendo' ? 'siguiendo' : 'seguidores';
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const { bottom } = useSafeAreaInsets();
  const query = useListaSocial(params.handle, lista);
  const perfiles = query.data?.pages.flatMap((page) => page.items) ?? [];

  const empty = (() => {
    if (query.isPending) {
      return (
        <View className="gap-3">
          {[0, 1, 2].map((key) => (
            <View key={key} className="flex-row items-center gap-3 rounded-xl bg-sand-50 p-3">
              <Skeleton width={40} height={40} radius={20} />
              <Skeleton width="50%" height={14} />
            </View>
          ))}
        </View>
      );
    }
    if (query.isError) return <ErrorState onRetry={() => query.refetch()} />;
    return (
      <EmptyState
        icon="people-outline"
        title={lista === 'seguidores' ? 'Todavía no tiene seguidores' : 'Todavía no sigue a nadie'}
      />
    );
  })();

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <AnimatedFlashList
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={perfiles}
        keyExtractor={(perfil) => perfil.handle}
        contentContainerStyle={{ paddingTop: headerOffset + 8, paddingBottom: bottom + 24, paddingHorizontal: 20 }}
        ItemSeparatorComponent={() => <View className="h-3" />}
        ListEmptyComponent={empty}
        refreshing={query.isRefetching && !query.isFetchingNextPage}
        onRefresh={() => query.refetch()}
        progressViewOffset={headerOffset}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
        }}
        ListFooterComponent={
          query.isFetchingNextPage ? (
            <View className="items-center py-6">
              <ActivityIndicator color={colors.sand[50]} />
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/artista/[id]', params: { id: item.handle } })}
            className="flex-row items-center gap-3 rounded-xl bg-sand-50 p-3 active:bg-sand-200"
            style={NOTE_SHADOW}>
            <Avatar initial={item.nombre.charAt(0).toUpperCase()} color={colorDe(item.handle)} size={40} uri={item.foto_url} />
            <View className="flex-1">
              <View className="flex-row items-center gap-1">
                <Text className="text-cuerpo font-semibold text-ink">{item.nombre}</Text>
                {item.verificado && <Ionicons name="checkmark-circle" size={14} color={colors.accent.DEFAULT} />}
              </View>
              <Text className="text-meta text-stone-700">
                @{item.handle}
                {item.es_artista ? ' · Artista' : ''}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.stone[600]} />
          </Pressable>
        )}
      />

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={24} color={color} />
            </Pressable>
            <Text className="text-destacado font-semibold" style={{ color }}>
              {TITULOS[lista]}
            </Text>
            <View style={{ width: 24 }} />
          </>
        )}
      </FloatingHeader>
    </View>
  );
}
