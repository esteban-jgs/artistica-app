import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { memo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { AppBackground } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Surface } from '@/components/surface';
import { Image } from '@/components/image';
import { MediaCarousel } from '@/components/media-carousel';
import { PostCardSkeleton } from '@/components/skeleton';
import { useTabBarSpace } from '@/components/tab-bar';
import { Pin } from '@/components/pin';
import { type FeedTab, useFeed, useMeGusta } from '@/lib/feed';
import { useAvisos } from '@/lib/avisos';
import { haptics } from '@/lib/haptics';
import { useVistasEnPantalla } from '@/lib/metricas';
import { aHandle, aPost } from '@/lib/publicaciones';
import { navBarVisibility } from '@/lib/nav-visibility';
import { useIndicador } from '@/lib/use-indicador';
import { useCommissionsStore } from '@/stores/commissions-store';
import { useLibraryStore } from '@/stores/library-store';
import { ageInMinutes, type Post, usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, FLOAT_SHADOW, NOTE_SHADOW, roleColors } from '@/theme';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

// Reanimated engancha el scroll de FlashList en el hilo de UI, como en Explorar
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<Post>);

// Space reserved at the top of the scrollable content so it starts right
// below the floating title card/bell and the floating tab pill.
const FLOATING_HEADER_HEIGHT = 168;

// How far you need to scroll before the text pill collapses into the
// small icon pair under "Artística".
const COLLAPSE_DISTANCE = 40;
const MINI_TOGGLE_HEIGHT = 30;

// A small fan of stars that pop up and out when you tap "me gusta" —
// each one on its own delay/angle so the burst reads as organic
// instead of a single sprite exploding outward.
const STAR_BURST_CONFIG = [
  { angle: -90, delay: 0 },
  { angle: -65, delay: 40 },
  { angle: -115, delay: 20 },
  { angle: -75, delay: 80 },
  { angle: -105, delay: 60 },
];
const STAR_BURST_DISTANCE = 26;

function BurstStar({ angle, delay, trigger }: { angle: number; delay: number; trigger: number }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    if (trigger === 0) return;
    progress.value = 0;
    progress.value = withDelay(delay, withTiming(1, { duration: 550, easing: Easing.out(Easing.cubic) }));
  }, [trigger, delay, progress]);

  const style = useAnimatedStyle(() => {
    const radians = (angle * Math.PI) / 180;
    const distance = progress.value * STAR_BURST_DISTANCE;
    return {
      opacity: interpolate(progress.value, [0, 0.15, 0.75, 1], [0, 1, 1, 0]),
      transform: [
        { translateX: Math.cos(radians) * distance },
        { translateY: Math.sin(radians) * distance },
        { scale: interpolate(progress.value, [0, 0.25, 1], [0.3, 1, 0.5]) },
      ],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0 }, style]}>
      <Ionicons name="star" size={11} color={colors.gold} />
    </Animated.View>
  );
}

function LikeBurst({ trigger }: { trigger: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 19, top: 20 }}>
      {STAR_BURST_CONFIG.map((particle, index) => (
        <BurstStar key={index} angle={particle.angle} delay={particle.delay} trigger={trigger} />
      ))}
    </View>
  );
}

function openArtistProfile(post: Post) {
  const own = useProfileStore.getState().profile;
  if (post.remote ? post.remote.handle === own.handle : post.name === own.name) {
    router.navigate('/profile');
    return;
  }
  router.push({
    pathname: '/artista/[id]',
    params: { id: post.remote?.handle ?? post.name, name: post.name, role: post.role, color: post.color },
  });
}

// Boton de una accion de la fila de reacciones: icono y, si hay, el conteo
function ReactionButton({
  icon,
  label,
  count,
  color = colors.ink.DEFAULT,
  onPress,
  children,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  count?: string | number;
  color?: string;
  onPress: () => void;
  children?: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count === undefined ? label : `${label}, ${count}`}
      hitSlop={4}
      className="h-10 min-w-10 flex-row items-center justify-center gap-1.5 rounded-full px-2 active:bg-sand-200">
      {children ?? (icon && <Ionicons name={icon} size={21} color={color} />)}
      {count !== undefined && <Text className="text-cuerpo font-medium text-stone-900">{count}</Text>}
    </Pressable>
  );
}

// Tipo de las pestanas del inicio, compartido con el feed
type Tab = FeedTab;

const PostCard = memo(function PostCard({ post }: { post: Post }) {
  // De la API el me gusta lo dice el servidor; en la demo, la biblioteca local
  const likedLocally = useLibraryStore((state) => state.liked.some((item) => item.id === post.id));
  const liked = post.remote ? post.remote.liked : likedLocally;
  const saved = useLibraryStore((state) => state.saved.some((item) => item.id === post.id));
  const meGusta = useMeGusta();
  const [burstTrigger, setBurstTrigger] = useState(0);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const starScale = useSharedValue(1);

  const handleLikePress = () => {
    // Mientras viaja el anterior, otro toque podria llegar desordenado al servidor
    if (post.remote && meGusta.isPending) return;
    const nowLiked = !liked;
    if (post.remote) meGusta.mutate({ id: post.id, liked: nowLiked });
    useLibraryStore.getState().setLiked(post, nowLiked);
    haptics.tap();
    if (nowLiked) {
      setBurstTrigger((count) => count + 1);
      starScale.value = withSequence(
        withTiming(1.35, { duration: 120, easing: Easing.out(Easing.quad) }),
        withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }),
      );
    }
  };

  const handleSavePress = () => {
    useLibraryStore.getState().toggleSaved(post);
    haptics.tap();
  };

  const starStyle = useAnimatedStyle(() => ({
    transform: [{ scale: starScale.value }],
  }));

  return (
    <View style={NOTE_SHADOW} className="rounded-xl">
      <Pin color={roleColors[post.color].fg} />
      <View className="gap-3 rounded-xl bg-sand-50 p-4">
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => openArtistProfile(post)}
            accessibilityRole="button"
            accessibilityLabel={`Ver perfil de ${post.name}`}
            className="flex-1 flex-row items-center gap-3">
            <Avatar initial={post.initial} color={post.color} uri={post.photo} />
            <View className="flex-1">
              <View className="flex-row items-center gap-2">
                <Text className="font-semibold text-ink">{post.name}</Text>
                {post.role !== '' && (
                  <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: roleColors[post.color].bg }}>
                    <Text className="text-meta font-medium" style={{ color: roleColors[post.color].fg }}>
                      {post.role}
                    </Text>
                  </View>
                )}
              </View>
              <Text className="text-meta text-stone-700">{[post.time, post.place].filter(Boolean).join(' · ')}</Text>
            </View>
          </Pressable>
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/opciones-publicacion',
                params: { postId: post.id, authorName: post.name },
              })
            }
            accessibilityRole="button"
            accessibilityLabel="Opciones de la publicación"
            hitSlop={8}>
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.stone[700]} />
          </Pressable>
        </View>

        {post.image !== '' && (
          <View className="overflow-hidden rounded-2xl">
            <MediaCarousel medios={post.medios?.length ? post.medios : [post.image]} aspectRatio={4 / 5} recyclingKey={post.id} />
            {post.acceptsCommissions && (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/solicitar-comision',
                    params: {
                      artistName: post.name,
                      postImage: post.image,
                      postCaption: post.caption,
                      artistId: post.remote?.artistId ?? '',
                      obraId: post.remote?.obraId ?? '',
                    },
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={`Solicitar comision a ${post.name}`}
                className="absolute right-3 top-3 h-8 w-8 items-center justify-center rounded-full bg-gold"
                style={FLOAT_SHADOW}>
                <Ionicons name="cash-outline" size={16} color={colors.ink.DEFAULT} />
              </Pressable>
            )}
          </View>
        )}

        {/* Las reacciones van en el papel, no flotando sobre la foto: la obra
            se ve entera y nada se apila con la barra de navegacion */}
        <View className="-mx-2 -my-1 flex-row items-center">
          <View className="relative">
            <ReactionButton label="Me gusta" count={post.likes} onPress={handleLikePress}>
              <Animated.View style={starStyle}>
                <Ionicons
                  name={liked ? 'star' : 'star-outline'}
                  size={22}
                  color={liked ? colors.gold : colors.ink.DEFAULT}
                />
              </Animated.View>
            </ReactionButton>
            {/* Las cinco estrellas animadas se montan con el primer me gusta, no en cada tarjeta */}
            {burstTrigger > 0 && <LikeBurst trigger={burstTrigger} />}
          </View>
          <ReactionButton
            icon="chatbubble-outline"
            label="Comentarios"
            count={post.comments}
            onPress={() =>
              router.push({
                pathname: '/comments',
                params: {
                  postId: post.id,
                  // El artista de la publicacion puede borrar cualquier comentario en ella
                  authorHandle: post.remote?.handle ?? aHandle(post.name),
                  total: String(post.comments),
                  remote: post.remote ? '1' : '',
                },
              })
            }
          />
          {/* La API no cuenta compartidos ni tiene etiquetas: con cuenta real no se inventan */}
          <ReactionButton
            icon="paper-plane-outline"
            label="Compartir"
            count={post.remote ? undefined : post.shares}
            onPress={() => router.push({ pathname: '/share', params: { authorName: post.name } })}
          />
          <View className="flex-1" />
          {!post.remote && (
            <ReactionButton
              icon="pricetag-outline"
              label="Etiquetar"
              onPress={() => router.push({ pathname: '/share', params: { authorName: post.name, mode: 'tag' } })}
            />
          )}
          <ReactionButton
            icon={saved ? 'bookmark' : 'bookmark-outline'}
            label={saved ? 'Quitar de guardados' : 'Guardar'}
            color={saved ? colors.accent.DEFAULT : colors.ink.DEFAULT}
            onPress={handleSavePress}
          />
        </View>

        <Text
          className="font-serif text-destacado italic text-ink"
          numberOfLines={captionExpanded ? undefined : 2}
          ellipsizeMode="tail">
          <Text style={{ color: roleColors[post.color].fg }}>— </Text>
          {post.caption}
        </Text>

        <Pressable accessibilityRole="button" onPress={() => setCaptionExpanded((value) => !value)} hitSlop={4}>
          <Text className="text-meta font-semibold text-stone-700">{captionExpanded ? 'Ver menos' : 'Ver más'}</Text>
        </Pressable>

        {post.tags.length > 0 && (
          <Text className="text-meta font-medium" style={{ color: roleColors[post.color].fg }}>
            {post.tags.map((tag) => `#${tag}`).join('  ')}
          </Text>
        )}
      </View>
    </View>
  );
});

const renderPost = ({ item }: { item: Post }) => <PostCard post={item} />;
const postKey = (post: Post) => post.id;

function PostSeparator() {
  return <View className="h-8" />;
}

export default function InicioScreen() {
  const allPosts = usePostsStore((state) => state.posts);
  const followed = usePostsStore((state) => state.followed);
  const ownName = useProfileStore((state) => state.profile.name);
  const hasUnreadDemo = useCommissionsStore((state) => state.notifications.some((item) => !item.read));
  const isDemoAccount = useProfileStore((state) => state.isDemo);
  const isArtist = useProfileStore((state) => state.profile.isArtist);
  // Con una cuenta real, el punto de la campana sale de los mismos avisos que la pestana Notis
  const avisos = useAvisos(!isDemoAccount);
  const hasUnread = isDemoAccount ? hasUnreadDemo : avisos.pendientes > 0;
  const [tab, setTabState] = useState<Tab>('seguidos');
  const setTab = (next: Tab) => {
    if (next !== tab) haptics.select();
    setTabState(next);
  };

  // Seguidos es siempre cronologico y solo trae a quien seguis. Para ti
  // respeta el orden curado de la store. Lo propio no aparece en ninguno
  const demoPosts = useMemo(() => {
    const ajenos = allPosts.filter((post) => post.name !== ownName);
    if (tab === 'para-ti') return ajenos;
    return ajenos
      .filter((post) => followed.includes(post.name))
      .sort((a, b) => ageInMinutes(a.time) - ageInMinutes(b.time));
  }, [allPosts, followed, ownName, tab]);

  // Con una cuenta real el feed viene de la API, paginado por cursor
  const isDemo = useProfileStore((state) => state.isDemo);
  const feed = useFeed(tab, !isDemo);
  // Lo propio no va en el feed: se ve en el perfil, y el inicio es para descubrir a otros
  const ownHandle = useProfileStore((state) => state.profile.handle);
  const hidden = useLibraryStore((state) => state.hidden);
  const remotePosts = useMemo(
    () =>
      feed.data?.pages.flatMap((page) =>
        page.items
          .filter((item) => item.artista.handle !== ownHandle && !hidden.includes(item.id))
          .map(aPost),
      ) ?? [],
    [feed.data, hidden, ownHandle],
  );
  const posts = isDemo ? demoPosts : remotePosts;
  // Cada publicacion que se ve cuenta para las metricas del artista (lote 10)
  const vistas = useVistasEnPantalla();
  const loadMore = () => {
    if (!isDemo && feed.hasNextPage && !feed.isFetchingNextPage) feed.fetchNextPage();
  };
  // Si una pagina entera era propia y quedo vacia, se pide la siguiente sola
  const faltanAjenos = !isDemo && remotePosts.length < 3 && feed.hasNextPage && !feed.isFetching;
  useEffect(() => {
    if (faltanAjenos) feed.fetchNextPage();
  }, [faltanAjenos, feed]);

  const emptyState = (() => {
    if (!isDemo && feed.isPending) {
      return (
        <View className="gap-8">
          <PostCardSkeleton />
          <PostCardSkeleton />
        </View>
      );
    }
    if (!isDemo && feed.isError) return <ErrorState onRetry={() => feed.refetch()} />;
    if (tab === 'seguidos') {
      return (
        <EmptyState
          icon="people-outline"
          title="Todavía no seguís a nadie"
          message="Encontrá artistas en Para ti o en Explorar y sus obras van a aparecer acá, en orden."
          actionLabel="Ver Para ti"
          onAction={() => setTab('para-ti')}
        />
      );
    }
    return <EmptyState icon="images-outline" title="Todavía no hay publicaciones" message="Volvé en un rato." />;
  })();
  const tabBarSpace = useTabBarSpace();
  const indicador = useIndicador(2, tab === 'seguidos' ? 0 : 1);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const scrollY = useSharedValue(0);
  const wasCollapsed = useSharedValue(false);
  const lastScrollY = useSharedValue(0);
  const navTarget = useSharedValue(1);

  const scrollHandler = useAnimatedScrollHandler((event) => {
    const y = event.contentOffset.y;
    scrollY.value = y;

    const shouldCollapse = y > COLLAPSE_DISTANCE;
    if (shouldCollapse !== wasCollapsed.value) {
      wasCollapsed.value = shouldCollapse;
      runOnJS(setIsCollapsed)(shouldCollapse);
    }

    // Hide the floating navbar while scrolling down, bring it back
    // scrolling up (or once you're back near the top). The top header
    // itself no longer hides: it only collapses the pill below, so
    // there's a single animation driving it instead of this direction
    // based one fighting with the collapse.
    // La animacion arranca solo cuando cambia el destino: relanzarla en
    // cada evento de scroll la reiniciaba sin parar
    const delta = y - lastScrollY.value;
    const target = y <= 10 || delta < -6 ? 1 : delta > 6 ? 0 : navTarget.value;
    if (target !== navTarget.value) {
      navTarget.value = target;
      navBarVisibility.value = withTiming(target, { duration: 200 });
    }
    lastScrollY.value = y;
  });

  const pillStyle = useAnimatedStyle(() => {
    const progress = Math.min(Math.max(scrollY.value / COLLAPSE_DISTANCE, 0), 1);
    return {
      opacity: 1 - progress,
      transform: [{ translateY: progress * -8 }, { scale: 1 - progress * 0.08 }],
    };
  });

  const miniToggleStyle = useAnimatedStyle(() => {
    const progress = Math.min(Math.max(scrollY.value / COLLAPSE_DISTANCE, 0), 1);
    return {
      opacity: progress,
      height: progress * MINI_TOGGLE_HEIGHT,
      marginTop: progress * 6,
      transform: [{ translateY: (1 - progress) * -6 }],
    };
  });

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <AnimatedFlashList
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        data={posts}
        keyExtractor={postKey}
        renderItem={renderPost}
        viewabilityConfig={vistas.viewabilityConfig}
        onViewableItemsChanged={vistas.onViewableItemsChanged}
        ItemSeparatorComponent={PostSeparator}
        contentContainerStyle={{
          paddingTop: FLOATING_HEADER_HEIGHT,
          paddingBottom: tabBarSpace,
          paddingHorizontal: 20,
        }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/create')}
            className="mb-8 flex-row items-center gap-3 rounded-3xl bg-sand-50 p-4 active:bg-sand-200"
            style={NOTE_SHADOW}>
            <View className="h-12 w-12 items-center justify-center rounded-full bg-accent/10">
              <Ionicons name="add" size={24} color={colors.accent.DEFAULT} />
            </View>
            <View className="flex-1 gap-0.5">
              <Text className="text-cuerpo font-medium text-stone-700">¿Qué querés compartir hoy?</Text>
              {/* El atajo de la barra, a la vista de quien publica */}
              {isArtist && <Text className="text-meta text-stone-600">o mantené Inicio y deslizá hacia arriba</Text>}
            </View>
          </Pressable>
        }
        ListEmptyComponent={emptyState}
        onEndReached={loadMore}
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
              progressViewOffset={FLOATING_HEADER_HEIGHT}
              tintColor={colors.sand[50]}
              colors={[colors.accent.DEFAULT]}
            />
          )
        }
      />

      <View pointerEvents="box-none" className="absolute inset-x-0 top-0 pt-14">
        <View className="flex-row items-center justify-between px-5 pb-3">
          <View style={FLOAT_SHADOW}>
            <Surface radius={16} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <View className="flex-row items-center gap-2">
                <Image
                  source={require('@/assets/images/logo-mark.png')}
                  style={{ width: 22, height: 22, backgroundColor: 'transparent' }}
                  contentFit="contain"
                  transition={0}
                />
                <Text className="font-serif text-encabezado italic text-sand-50">Artística</Text>
              </View>

              <Animated.View
                pointerEvents={isCollapsed ? 'auto' : 'none'}
                style={[{ flexDirection: 'row', gap: 8, overflow: 'hidden' }, miniToggleStyle]}>
                <Pressable
                  onPress={() => setTab('seguidos')}
                  accessibilityRole="tab"
                  accessibilityLabel="Seguidos"
                  accessibilityState={{ selected: tab === 'seguidos' }}
                  className={
                    tab === 'seguidos'
                      ? 'h-7 w-7 items-center justify-center rounded-full bg-accent/15'
                      : 'h-7 w-7 items-center justify-center rounded-full bg-sand-50/15'
                  }>
                  <Ionicons
                    name="people"
                    size={15}
                    color={tab === 'seguidos' ? colors.accent.DEFAULT : colors.sand[200]}
                  />
                </Pressable>
                <Pressable
                  onPress={() => setTab('para-ti')}
                  accessibilityRole="tab"
                  accessibilityLabel="Para ti"
                  accessibilityState={{ selected: tab === 'para-ti' }}
                  className={
                    tab === 'para-ti'
                      ? 'h-7 w-7 items-center justify-center rounded-full bg-accent/15'
                      : 'h-7 w-7 items-center justify-center rounded-full bg-sand-50/15'
                  }>
                  <Ionicons
                    name="sparkles"
                    size={15}
                    color={tab === 'para-ti' ? colors.accent.DEFAULT : colors.sand[200]}
                  />
                </Pressable>
              </Animated.View>
            </Surface>
          </View>

          <View style={FLOAT_SHADOW}>
            <Pressable
              onPress={() => router.push({ pathname: '/messages', params: { tab: 'notificaciones' } })}
              accessibilityRole="button"
              accessibilityLabel="Notificaciones">
              <Surface
                radius={22}
                style={{ height: 44, width: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="notifications-outline" size={20} color={colors.sand[50]} />
              </Surface>
              {hasUnread && (
                <View
                  pointerEvents="none"
                  className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full bg-accent"
                  style={{ borderWidth: 1.5, borderColor: colors.ink.DEFAULT }}
                />
              )}
            </Pressable>
          </View>
        </View>

        <Animated.View pointerEvents={isCollapsed ? 'none' : 'auto'} className="mx-5" style={[FLOAT_SHADOW, pillStyle]}>
          <Surface radius={999} style={{ flexDirection: 'row', padding: 4 }}>
            <View onLayout={indicador.onLayout} pointerEvents="none" style={StyleSheet.absoluteFill} />
            <Animated.View pointerEvents="none" className="rounded-full bg-accent" style={indicador.estilo} />
            {(['seguidos', 'para-ti'] as const).map((item) => (
              <Pressable
                key={item}
                onPress={() => setTab(item)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === item }}
                className="flex-1 py-2">
                <Text
                  className={
                    tab === item
                      ? 'text-center text-cuerpo font-semibold text-sand-50'
                      : 'text-center text-cuerpo font-medium text-sand-200'
                  }>
                  {item === 'seguidos' ? 'Seguidos' : 'Para ti'}
                </Text>
              </Pressable>
            ))}
          </Surface>
        </Animated.View>
      </View>
    </View>
  );
}
