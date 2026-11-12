import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Image } from '@/components/image';
import { colones, useObra, useSimilares } from '@/lib/artistas';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

export default function VerObraScreen() {
  const {
    image: imageParam,
    caption: captionParam,
    authorName: authorNameParam,
    authorRole,
    authorColor,
    acceptsCommissions,
    obraId: obraIdParam,
    authorHandle: authorHandleParam,
    items,
    index,
  } =
    useLocalSearchParams<{
      image: string;
      caption?: string;
      authorName?: string;
      authorRole?: string;
      authorColor?: string;
      acceptsCommissions?: string;
      // Con una cuenta real: la obra (para las similares) y el handle del artista
      obraId?: string;
      authorHandle?: string;
      // JSON con [{ image, caption, obraId }] para deslizar entre las fotos de un portafolio
      items?: string;
      index?: string;
    }>();
  const { width } = useWindowDimensions();
  const galeria = useMemo<{ image: string; caption?: string; obraId?: string }[] | null>(() => {
    try {
      const lista = items ? JSON.parse(items) : null;
      if (Array.isArray(lista) && lista.length > 1) return lista;
    } catch {}
    return null;
  }, [items]);
  const inicio = galeria ? Math.min(Math.max(Number(index) || 0, 0), galeria.length - 1) : 0;
  const [actual, setActual] = useState(inicio);
  // Con galeria, el texto y la obra salen de la foto que se ve
  const foto = galeria?.[actual];
  const obraId = foto?.obraId ?? obraIdParam;
  const ownName = useProfileStore((state) => state.profile.name);
  const ownHandle = useProfileStore((state) => state.profile.handle);
  const isDemo = useProfileStore((state) => state.isDemo);
  const similares = useSimilares(obraId, !isDemo);
  // Con la obra a la venta se ofrece comprarla al precio fijo
  const obra = useObra(obraId, !isDemo);
  const aLaVenta = obra.data?.estado === 'disponible' && obra.data.precio ? obra.data : null;
  // Con la obra cargada, la imagen, el titulo y el autor salen del servidor:
  // un enlace armado no puede mostrar una obra atribuida a otra persona
  const servidor = obra.data;
  const image = foto?.image ?? servidor?.medios[0]?.url ?? imageParam;
  const caption = servidor?.titulo ?? foto?.caption ?? captionParam;
  const authorHandle = servidor?.artista_handle ?? authorHandleParam;
  const authorName = servidor ? `@${servidor.artista_handle}` : authorNameParam;
  // Solo se ofrece ir al artista cuando la obra es de otra persona
  const showArtist = authorHandle
    ? authorHandle !== ownHandle
    : Boolean(authorName) && authorName !== ownName && authorRole !== undefined;

  const openArtist = () =>
    (authorHandle || authorName) &&
    router.replace({
      pathname: '/artista/[id]',
      params: { id: authorHandle ?? authorName ?? '', name: authorName, role: authorRole, color: authorColor },
    });

  const requestCommission = () =>
    router.replace({
      pathname: '/solicitar-comision',
      params: { artistName: authorName, postImage: image, postCaption: caption },
    });

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View className="flex-row items-center justify-between px-5 py-3">
          <Text className="text-cuerpo font-medium text-sand-50">{authorName ?? ''}</Text>
          <View className="flex-row items-center gap-5">
            {obraId && !isDemo && authorHandle !== ownHandle && (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/reportar', params: { tipo: 'obra', id: obraId } })}
                hitSlop={8}
                accessibilityLabel="Reportar esta obra">
                <Ionicons name="flag-outline" size={21} color="#fdf8f3" />
              </Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Cerrar">
              <Ionicons name="close" size={26} color="#fdf8f3" />
            </Pressable>
          </View>
        </View>

        <View className="flex-1 items-center justify-center">
          {galeria ? (
            <FlatList
              data={galeria}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={inicio}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              keyExtractor={(item, i) => `${i}-${item.image}`}
              onMomentumScrollEnd={(event) => setActual(Math.round(event.nativeEvent.contentOffset.x / width))}
              windowSize={3}
              renderItem={({ item }) => (
                <Image
                  source={{ uri: item.image }}
                  contentFit="contain"
                  style={{ width, height: '100%', backgroundColor: 'transparent' }}
                />
              )}
            />
          ) : (
            <Image
              source={{ uri: image }}
              className="h-full w-full"
              contentFit="contain"
              style={{ backgroundColor: 'transparent' }}
            />
          )}
        </View>

        {galeria && (
          <Text className="pt-2 text-center text-meta text-sand-100">
            {actual + 1} / {galeria.length}
          </Text>
        )}

        {similares.data && similares.data.length > 0 && (
          <View className="gap-2 pt-3">
            <Text className="px-5 text-meta font-semibold uppercase text-sand-200">Obras con un estilo parecido</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-5">
              {similares.data.map((obra) => {
                const foto = obra.medios[0];
                if (!foto) return null;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={obra.id}
                    onPress={() =>
                      router.push({
                        pathname: '/ver-obra',
                        params: {
                          image: foto.url,
                          caption: obra.titulo,
                          authorName: `@${obra.artista_handle}`,
                          authorHandle: obra.artista_handle,
                          obraId: obra.id,
                          acceptsCommissions: obra.estado === 'disponible' ? '1' : '0',
                        },
                      })
                    }
                    accessibilityLabel={`${obra.titulo}, de @${obra.artista_handle}`}
                    className="overflow-hidden rounded-xl">
                    <Image source={{ uri: foto.miniatura_url ?? foto.url }} style={{ width: 84, height: 84 }} />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {(caption || showArtist) && (
          <View className="gap-3 px-5 pb-6 pt-3">
            {caption && <Text className="text-cuerpo text-sand-100">{caption}</Text>}
            {showArtist && (
              <View className="flex-row gap-2">
                <Pressable
                  accessibilityRole="button"
                  onPress={openArtist}
                  className="flex-1 items-center rounded-full bg-sand-50/15 py-3">
                  <Text className="text-cuerpo font-semibold text-sand-50">Ver perfil de {authorName}</Text>
                </Pressable>
                {aLaVenta ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      router.replace({
                        pathname: '/pagar',
                        params: {
                          obraId: aLaVenta.id,
                          precio: aLaVenta.precio ?? '',
                          titulo: aLaVenta.titulo,
                          artista: authorName,
                        },
                      })
                    }
                    className="flex-row items-center gap-1.5 rounded-full bg-gold px-4 py-3">
                    <Ionicons name="bag-handle-outline" size={15} color={colors.ink.DEFAULT} />
                    <Text className="text-cuerpo font-semibold text-ink">La quiero · {colones(aLaVenta.precio)}</Text>
                  </Pressable>
                ) : (
                  acceptsCommissions === '1' && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={requestCommission}
                      className="flex-row items-center gap-1.5 rounded-full bg-gold px-4 py-3">
                      <Ionicons name="cash-outline" size={15} color={colors.ink.DEFAULT} />
                      <Text className="text-cuerpo font-semibold text-ink">Solicitar</Text>
                    </Pressable>
                  )
                )}
              </View>
            )}
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}
