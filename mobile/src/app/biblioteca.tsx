import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { EmptyState } from '@/components/empty-state';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { Surface } from '@/components/surface';
import { Image } from '@/components/image';
import { haptics } from '@/lib/haptics';
import { useIndicador } from '@/lib/use-indicador';
import { useLibraryStore } from '@/stores/library-store';
import type { Post } from '@/stores/posts-store';
import { FLOAT_SHADOW } from '@/theme';

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<Post>);

type List = 'guardados' | 'me-gusta';

const LISTS: Record<List, { label: string; icon: keyof typeof Ionicons.glyphMap; empty: string; hint: string }> = {
  guardados: {
    label: 'Guardados',
    icon: 'bookmark-outline',
    empty: 'Nada guardado todavía',
    hint: 'Tocá el marcador de una publicación para tenerla a mano cuando quieras encargar algo parecido.',
  },
  'me-gusta': {
    label: 'Me gusta',
    icon: 'star-outline',
    empty: 'Todavía no marcaste nada',
    hint: 'Las obras a las que les des me gusta se juntan acá.',
  },
};

function openArtwork(post: Post) {
  router.push({
    pathname: '/ver-obra',
    params: {
      image: post.image,
      caption: post.caption,
      authorName: post.name,
      authorRole: post.role,
      authorColor: post.color,
      acceptsCommissions: post.acceptsCommissions ? '1' : '0',
    },
  });
}

export default function BibliotecaScreen() {
  const params = useLocalSearchParams<{ lista?: List }>();
  const [list, setList] = useState<List>(params.lista === 'me-gusta' ? 'me-gusta' : 'guardados');
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const { bottom } = useSafeAreaInsets();
  const saved = useLibraryStore((state) => state.saved);
  const liked = useLibraryStore((state) => state.liked);
  const items = list === 'guardados' ? saved : liked;
  const indicador = useIndicador(2, list === 'guardados' ? 0 : 1);

  const changeList = (next: List) => {
    if (next === list) return;
    haptics.select();
    setList(next);
  };

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <AnimatedFlashList
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={items}
        numColumns={3}
        keyExtractor={(post) => post.id}
        contentContainerStyle={{ paddingTop: headerOffset + 64, paddingBottom: bottom + 24, paddingHorizontal: 14 }}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View className="px-1.5 pt-2">
            <EmptyState
              icon={LISTS[list].icon}
              title={LISTS[list].empty}
              message={LISTS[list].hint}
              actionLabel="Ir a Explorar"
              onAction={() => router.navigate('/explore')}
            />
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => openArtwork(item)}
            accessibilityLabel={`Obra de ${item.name}`}
            className="m-1.5 flex-1 overflow-hidden rounded-xl"
            style={FLOAT_SHADOW}>
            <Image source={{ uri: item.image }} className="aspect-square w-full" recyclingKey={item.id} />
          </Pressable>
        )}
      />

      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 px-5"
        style={{ top: headerOffset + 8, ...FLOAT_SHADOW }}>
        <Surface radius={999} style={{ flexDirection: 'row', padding: 4 }}>
          <View onLayout={indicador.onLayout} pointerEvents="none" style={StyleSheet.absoluteFill} />
          <Animated.View pointerEvents="none" className="rounded-full bg-accent" style={indicador.estilo} />
          {(Object.keys(LISTS) as List[]).map((item) => (
            <Pressable
              key={item}
              onPress={() => changeList(item)}
              accessibilityRole="tab"
              accessibilityState={{ selected: list === item }}
              className="flex-1 py-2">
              <Text
                className={
                  list === item
                    ? 'text-center text-cuerpo font-semibold text-sand-50'
                    : 'text-center text-cuerpo font-medium text-sand-200'
                }>
                {LISTS[item].label}
              </Text>
            </Pressable>
          ))}
        </Surface>
      </View>

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={24} color={color} />
            </Pressable>
            <Text className="text-destacado font-semibold" style={{ color }}>
              Tu colección
            </Text>
            <View style={{ width: 24 }} />
          </>
        )}
      </FloatingHeader>
    </View>
  );
}
