import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { HeaderBackdrop } from '@/components/floating-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Image } from '@/components/image';
import { Skeleton } from '@/components/skeleton';
import { useTabBarSpace } from '@/components/tab-bar';
import { type PerfilResumido, useArtistasBuscados } from '@/lib/artistas';
import { CATEGORIAS } from '@/lib/categorias';
import { useExplorar } from '@/lib/feed';
import { useVistasEnPantalla } from '@/lib/metricas';
import { aPost, colorDe } from '@/lib/publicaciones';
import { useDebounced } from '@/lib/use-debounced';
import { useLibraryStore } from '@/stores/library-store';
import { type Post, usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

// FlashList expone getScrollableNode, asi que Reanimated le engancha el
// scroll en el hilo de UI igual que a un ScrollView y el corcho no se atrasa.
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<Post>);

const CATEGORIES = ['Todos', ...CATEGORIAS];

// De qué categoría es cada oficio de los artistas de la demo
const ROLE_CATEGORY: Record<string, string> = {
  Ilustradora: 'Dibujantes',
  Grabadora: 'Dibujantes',
  Tatuador: 'Dibujantes',
  Pintor: 'Pintores',
  Muralista: 'Pintores',
  Ceramista: 'Artesanos',
  Artesanos: 'Artesanos',
  Tejedora: 'Artesanos',
  Luthier: 'Artesanos',
  Escultor: 'Escultores',
  Fotógrafa: 'Fotógrafos',
};

// Artistas con pocos seguidores en la demo. Con la API lo dice `nuevo_talento` (feed.py)
const NEW_TALENT = ['Rita Telar', 'Nico Escultor', 'Taller Norte'];

function categoryOf(post: Post) {
  const fromTag = CATEGORIES.find((item) => post.tags.includes(item.toLowerCase()));
  return fromTag ?? ROLE_CATEGORY[post.role];
}

function openArtwork(post: Post) {
  // Con varias fotos el visor desliza entre ellas
  const fotos = post.originales ?? [];
  const galeria =
    fotos.length > 1
      ? {
          items: JSON.stringify(fotos.map((image) => ({ image, caption: post.caption, obraId: post.remote?.obraId }))),
          index: '0',
        }
      : {};
  router.push({
    pathname: '/ver-obra',
    params: {
      ...galeria,
      image: post.image,
      caption: post.caption,
      authorName: post.name,
      authorRole: post.role,
      authorColor: post.color,
      acceptsCommissions: post.acceptsCommissions ? '1' : '0',
      ...(post.remote
        ? { authorHandle: post.remote.handle, ...(post.remote.obraId ? { obraId: post.remote.obraId } : {}) }
        : {}),
    },
  });
}

// Las artistas que coinciden con la busqueda, arriba de las obras: buscar
// un nombre lleva a su perfil aunque no tenga una publicacion con ese texto
function ArtistasEncontrados({ artistas }: { artistas: PerfilResumido[] }) {
  return (
    <View className="mb-3 gap-2 px-1">
      <Text className="text-meta font-semibold uppercase text-sand-50">Artistas</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {artistas.map((perfil) => (
          <Pressable
            key={perfil.handle}
            accessibilityRole="button"
            accessibilityLabel={perfil.nombre}
            accessibilityHint="Abre su perfil"
            onPress={() => router.push({ pathname: '/artista/[id]', params: { id: perfil.handle } })}
            className="flex-row items-center gap-2 rounded-2xl bg-sand-50 py-2 pl-2 pr-4 active:bg-sand-200"
            style={NOTE_SHADOW}>
            <Avatar
              initial={perfil.nombre.charAt(0).toUpperCase()}
              color={colorDe(perfil.handle)}
              size={36}
              uri={perfil.foto_url}
            />
            <View>
              <Text className="text-cuerpo font-semibold text-ink">{perfil.nombre}</Text>
              <Text className="text-meta text-stone-700">@{perfil.handle}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export default function ExplorarScreen() {
  const { scrollY, onScroll } = useCorkScroll();
  // Alto real del encabezado flotante: cambia al mostrar el filtro de
  // abiertos, y la lista lo deja libre arriba.
  const [headerHeight, setHeaderHeight] = useState(0);
  const posts = usePostsStore((state) => state.posts);
  const [category, setCategory] = useState('Todos');
  const [query, setQuery] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);

  const demoArtworks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return posts.filter((post) => {
      const matchesCategory = category === 'Todos' || categoryOf(post) === category;
      const matchesQuery =
        normalizedQuery === '' ||
        [post.name, post.caption, ...post.tags].some((text) => text.toLowerCase().includes(normalizedQuery));
      return matchesCategory && matchesQuery && (!onlyOpen || post.acceptsCommissions);
    });
  }, [category, onlyOpen, posts, query]);

  // Con una cuenta real: feed curado por categoria, o busqueda por texto
  const isDemo = useProfileStore((state) => state.isDemo);
  const tabBarSpace = useTabBarSpace();
  const debouncedQuery = useDebounced(query);
  const feed = useExplorar(category === 'Todos' ? null : category, debouncedQuery, !isDemo);
  // La busqueda de publicaciones no mira nombres: las artistas se buscan aparte
  const { artistas } = useArtistasBuscados(debouncedQuery, !isDemo, 8);
  // Lo que se oculto desde las opciones de una publicacion tampoco aparece aca
  const hidden = useLibraryStore((state) => state.hidden);
  const remoteArtworks = useMemo(
    () =>
      (feed.data?.pages.flatMap((page) => page.items.map(aPost)) ?? []).filter(
        // "Abiertos a comisiones" hoy es la obra disponible de la publicacion (pendientes, D1)
        (post) => post.image !== '' && !hidden.includes(post.id) && (!onlyOpen || post.acceptsCommissions),
      ),
    [feed.data, hidden, onlyOpen],
  );
  const artworks = isDemo ? demoArtworks : remoteArtworks;
  const vistas = useVistasEnPantalla();

  const emptyState = (() => {
    if (!isDemo && feed.isPending) {
      return (
        <View className="flex-row flex-wrap">
          {[0, 1, 2, 3].map((key) => (
            <View key={key} className="w-1/2 p-1" style={{ aspectRatio: 1 }}>
              <Skeleton height="100%" radius={16} />
            </View>
          ))}
        </View>
      );
    }
    if (!isDemo && feed.isError) return <ErrorState onRetry={() => feed.refetch()} />;
    // Si aparecieron artistas, la busqueda si encontro algo
    if (artistas.length > 0) return null;
    if (!isDemo && query.trim() === '' && category === 'Todos' && !onlyOpen) {
      return <EmptyState icon="images-outline" title="Todavía no hay obras" message="Volvé en un rato." />;
    }
    return (
      <View className="mx-1 mt-2 items-center rounded-2xl bg-sand-50 py-12" style={NOTE_SHADOW}>
        <Text className="text-cuerpo text-stone-700">No encontramos nada con esos filtros.</Text>
      </View>
    );
  })();

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <AnimatedFlashList
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={artworks}
        numColumns={2}
        viewabilityConfig={vistas.viewabilityConfig}
        onViewableItemsChanged={vistas.onViewableItemsChanged}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: tabBarSpace }}
        ListHeaderComponent={
          <>
            <View style={{ height: headerHeight }} />
            {artistas.length > 0 && <ArtistasEncontrados artistas={artistas} />}
          </>
        }
        ListEmptyComponent={emptyState}
        onEndReached={() => {
          if (!isDemo && feed.hasNextPage && !feed.isFetchingNextPage) feed.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        ListFooterComponent={
          feed.isFetchingNextPage ? (
            <View className="items-center py-6">
              <ActivityIndicator color={colors.sand[50]} />
            </View>
          ) : null
        }
        refreshControl={
          isDemo ? undefined : (
            <RefreshControl
              refreshing={feed.isRefetching && !feed.isFetchingNextPage}
              onRefresh={() => feed.refetch()}
              progressViewOffset={headerHeight}
              tintColor={colors.sand[50]}
              colors={[colors.accent.DEFAULT]}
            />
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => openArtwork(item)}
            accessibilityLabel={`Obra de ${item.name}`}
            className="m-1 flex-1 overflow-hidden rounded-2xl">
            <Image source={{ uri: item.image }} className="aspect-square w-full" recyclingKey={item.id} />
            {(item.remote ? item.remote.newTalent : NEW_TALENT.includes(item.name)) && (
              <View className="absolute left-2 top-2 rounded-full bg-sand-50/90 px-2 py-0.5">
                <Text className="text-meta font-semibold text-sage">Nuevo talento</Text>
              </View>
            )}
            {item.acceptsCommissions && (
              <View className="absolute right-2 top-2 h-6 w-6 items-center justify-center rounded-full bg-gold">
                <Ionicons name="cash-outline" size={13} color={colors.ink.DEFAULT} />
              </View>
            )}
            <View className="absolute inset-x-0 bottom-0 bg-ink/45 px-2.5 py-1.5">
              <Text className="text-meta font-semibold text-sand-50" numberOfLines={1}>
                {item.name}
              </Text>
            </View>
          </Pressable>
        )}
      />

      <View
        pointerEvents="box-none"
        className="gap-3 px-5 pb-3 pt-14"
        style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
        onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
        <HeaderBackdrop scrollY={scrollY} />
        <View className="flex-row items-center gap-2 rounded-full bg-sand-50 px-4 py-3">
          <Ionicons name="search" size={18} color={colors.stone[700]} />
          <TextInput
            accessibilityLabel="Buscar artistas u obras"
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar artistas, obras…"
            placeholderTextColor={colors.stone[700]}
            className="flex-1 text-cuerpo text-ink"
          />
          <Pressable
            onPress={() => setOnlyOpen((value) => !value)}
            accessibilityRole="switch"
            accessibilityState={{ checked: onlyOpen }}
            accessibilityLabel="Solo abiertos a comisiones"
            hitSlop={8}
            className={
              onlyOpen
                ? 'h-7 w-7 items-center justify-center rounded-full bg-accent'
                : 'h-7 w-7 items-center justify-center rounded-full'
            }>
            <Ionicons name="options-outline" size={18} color={onlyOpen ? colors.sand[50] : colors.stone[700]} />
          </Pressable>
        </View>

        {onlyOpen && (
          <Pressable
            accessibilityRole="button"
            onPress={() => setOnlyOpen(false)}
            className="flex-row items-center gap-1.5 self-start rounded-full bg-gold/20 px-3 py-1.5">
            <Ionicons name="cash-outline" size={14} color={colors.ink.DEFAULT} />
            <Text className="text-meta font-semibold text-ink">Solo abiertos a comisiones</Text>
            <Ionicons name="close" size={14} color={colors.ink.DEFAULT} />
          </Pressable>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          {CATEGORIES.map((item) => (
            <Pressable
              accessibilityRole="button"
              key={item}
              onPress={() => setCategory(item)}
              className={item === category ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-sand-50 px-4 py-2'}>
              <Text className={item === category ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                {item}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}
