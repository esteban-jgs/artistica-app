import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { Image } from '@/components/image';
import { useConfirmarSalida } from '@/lib/confirmar-salida';
import { haptics } from '@/lib/haptics';
import { crearPublicacion, prepararImagen, subirImagen } from '@/lib/medios';
import { MEDIOS_POR_PUBLICACION_MAXIMO, usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const CATEGORIES = ['Dibujantes', 'Músicos', 'Pintores', 'Artesanos', 'Escultores'];
// El mismo maximo que la API (schemas/publicaciones.py)
const CAPTION_MAX = 2000;

type Foto = { uri: string; width: number; height: number };
type Paso = 'preparando' | 'subiendo' | 'publicando';

const PASOS: Record<Paso, string> = {
  preparando: 'Preparando las fotos…',
  subiendo: 'Subiendo las fotos…',
  publicando: 'Publicando…',
};

export default function CrearScreen() {
  const addPost = usePostsStore((state) => state.addPost);
  const profile = useProfileStore((state) => state.profile);
  const isDemo = useProfileStore((state) => state.isDemo);
  const queryClient = useQueryClient();
  // La primera es la portada
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState('Dibujantes');
  const [openToCommissions, setOpenToCommissions] = useState(true);
  const [paso, setPaso] = useState<Paso | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Si la publicacion falla despues de subir, el reintento no vuelve a subir las fotos que ya subieron
  const [subidas, setSubidas] = useState<Record<string, string>>({});

  // La API exige texto: se pide aca en vez de dejar que responda 422
  const canPublish = fotos.length > 0 && caption.trim() !== '' && paso === null;
  // Una foto elegida o un texto escrito no se pierden sin preguntar
  const permitirSalida = useConfirmarSalida(fotos.length > 0 || caption.trim() !== '');

  const publishDemo = (uris: string[]) => {
    addPost({
      name: profile.name,
      initial: profile.initial,
      color: profile.color,
      role: profile.role,
      place: profile.place,
      time: 'ahora',
      image: uris[0],
      medios: uris,
      originales: uris,
      caption: caption.trim(),
      tags: [category.toLowerCase()],
      acceptsCommissions: openToCommissions,
    });
  };

  const publish = async () => {
    if (!canPublish) return;
    if (isDemo) {
      publishDemo(fotos.map((foto) => foto.uri));
      haptics.success();
      permitirSalida();
      router.back();
      return;
    }
    setError(null);
    try {
      const ids: string[] = [];
      let hechas = { ...subidas };
      for (const foto of fotos) {
        let id = hechas[foto.uri];
        if (!id) {
          setPaso('preparando');
          const uri = await prepararImagen(foto);
          setPaso('subiendo');
          id = await subirImagen(uri);
          hechas = { ...hechas, [foto.uri]: id };
          setSubidas(hechas);
        }
        ids.push(id);
      }
      setPaso('publicando');
      await crearPublicacion({ texto: caption.trim(), medios: ids });
      await queryClient.invalidateQueries({ queryKey: ['feed'] });
      haptics.success();
      permitirSalida();
      router.back();
    } catch (cause) {
      haptics.error();
      setError(cause instanceof Error ? cause.message : 'No pudimos publicar. Intentá de nuevo.');
      setPaso(null);
    }
  };

  const restantes = MEDIOS_POR_PUBLICACION_MAXIMO - fotos.length;

  const choose = (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled) return;
    const nuevas = result.assets
      .slice(0, restantes)
      .map((asset) => ({ uri: asset.uri, width: asset.width, height: asset.height }));
    setFotos((actuales) => [...actuales, ...nuevas.filter((n) => !actuales.some((f) => f.uri === n.uri))]);
    setError(null);
  };

  const quitar = (uri: string) => setFotos((actuales) => actuales.filter((foto) => foto.uri !== uri));

  // La portada es la primera: elegirla es pasarla al frente
  const hacerPortada = (uri: string) =>
    setFotos((actuales) => [...actuales.filter((f) => f.uri === uri), ...actuales.filter((f) => f.uri !== uri)]);

  const pickFromLibrary = async () => {
    if (restantes <= 0) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    choose(
      await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        allowsMultipleSelection: true,
        selectionLimit: restantes,
      }),
    );
  };

  const pickFromCamera = async () => {
    if (restantes <= 0) return;
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return;
    choose(await ImagePicker.launchCameraAsync({ quality: 0.9 }));
  };

  const header = (
    <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
      <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={paso !== null}>
        <Text className="text-destacado text-stone-800">Cancelar</Text>
      </Pressable>
      <Text className="text-destacado font-semibold text-ink">Nueva obra</Text>
      {profile.isArtist ? (
        <Pressable
          accessibilityRole="button"
          onPress={publish}
          disabled={!canPublish}
          className={canPublish ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-accent/40 px-4 py-2'}>
          <Text className="text-cuerpo font-semibold text-sand-50">Publicar</Text>
        </Pressable>
      ) : (
        <View style={{ width: 70 }} />
      )}
    </View>
  );

  // Solo los artistas publican (POST /publicaciones responde 403 al resto)
  if (!profile.isArtist) {
    return (
      <View className="flex-1 bg-sand-100">
        <SafeAreaView className="flex-1">
          {header}
          <View className="p-5">
            <EmptyState
              icon="color-palette-outline"
              title="Publicar es para artistas"
              message="Activá tu perfil de artista para mostrar tu obra y recibir encargos con el pago protegido. No tiene costo."
              actionLabel="Ir a mi perfil"
              onAction={() => router.replace('/profile')}
            />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        {header}

        <ScrollView
          contentContainerClassName="gap-5 p-5"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {fotos.length > 0 ? (
            <View className="gap-3">
              <View className="overflow-hidden rounded-2xl">
                <Image source={{ uri: fotos[0].uri }} className="aspect-square w-full" />
                {paso !== null && (
                  <View className="absolute inset-0 items-center justify-center gap-3 bg-ink/55">
                    <ActivityIndicator color={colors.sand[50]} />
                    <Text className="text-cuerpo font-semibold text-sand-50">{PASOS[paso]}</Text>
                  </View>
                )}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
                keyboardShouldPersistTaps="handled">
                {fotos.map((item, index) => (
                  <View key={item.uri} className="overflow-hidden rounded-xl">
                    <Pressable
                      accessibilityRole="button"
                      disabled={paso !== null || index === 0}
                      onPress={() => hacerPortada(item.uri)}
                      accessibilityLabel={index === 0 ? 'Portada' : `Usar la foto ${index + 1} como portada`}>
                      <Image source={{ uri: item.uri }} style={{ width: 76, height: 76 }} />
                      {index === 0 && (
                        <View className="absolute inset-x-0 bottom-0 bg-ink/70 py-0.5">
                          <Text className="text-center text-meta font-semibold text-sand-50">Portada</Text>
                        </View>
                      )}
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={paso !== null}
                      onPress={() => quitar(item.uri)}
                      hitSlop={6}
                      accessibilityLabel={`Quitar la foto ${index + 1}`}
                      className="absolute right-1 top-1 h-5 w-5 items-center justify-center rounded-full bg-ink/70">
                      <Ionicons name="close" size={13} color={colors.sand[50]} />
                    </Pressable>
                  </View>
                ))}
                {restantes > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    disabled={paso !== null}
                    onPress={pickFromLibrary}
                    accessibilityLabel="Agregar más fotos"
                    className="items-center justify-center rounded-xl border border-dashed border-stone-500 bg-sand-50"
                    style={{ width: 76, height: 76 }}>
                    <Ionicons name="add" size={24} color={colors.stone[700]} />
                  </Pressable>
                )}
              </ScrollView>
              <Text className="text-meta text-stone-700">
                {fotos.length} de {MEDIOS_POR_PUBLICACION_MAXIMO} fotos. Tocá una para usarla de portada.
              </Text>
            </View>
          ) : (
            <View className="items-center gap-3 rounded-2xl border border-dashed border-stone-500 bg-sand-50 px-6 py-10">
              <Ionicons name="image-outline" size={28} color={colors.stone[700]} />
              <Text className="text-destacado font-semibold text-ink">Muestra tu creatividad</Text>
              <Text className="text-cuerpo text-stone-700">
                Subí hasta {MEDIOS_POR_PUBLICACION_MAXIMO} fotos de tu obra
              </Text>
              <View className="flex-row gap-2">
                <Pressable
                  accessibilityRole="button"
                  onPress={pickFromLibrary}
                  className="rounded-full bg-sand-200 px-4 py-2">
                  <Text className="text-cuerpo font-medium text-ink">Galería</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={pickFromCamera}
                  className="rounded-full bg-sand-200 px-4 py-2">
                  <Text className="text-cuerpo font-medium text-ink">Cámara</Text>
                </Pressable>
              </View>
            </View>
          )}

          <View className="gap-1">
            <TextInput
              accessibilityLabel="Texto de la publicación"
              value={caption}
              onChangeText={setCaption}
              placeholder="Contá algo de esta obra"
              placeholderTextColor={colors.stone[700]}
              maxLength={CAPTION_MAX}
              editable={paso === null}
              multiline
              className="border-b border-sand-300 pb-3 text-destacado text-ink"
            />
            {fotos.length > 0 && caption.trim() === '' && (
              <Text className="text-meta text-stone-700">Escribí una línea para poder publicar.</Text>
            )}
          </View>

          {error && (
            <View className="flex-row items-center gap-2 rounded-xl bg-accent/10 px-4 py-3">
              <Ionicons name="alert-circle-outline" size={18} color={colors.accent.DEFAULT} />
              <Text className="flex-1 text-cuerpo text-accent-dark">{error}</Text>
            </View>
          )}

          {/* La API todavia no guarda categoria ni "abierto a comisiones" en la
              publicacion (docs/flujos.md, F03): solo se muestran en la demo */}
          {isDemo && (
            <>
              <View className="gap-2">
                <Text className="text-meta font-semibold uppercase text-stone-700">Categoría</Text>
                <View className="flex-row flex-wrap gap-2">
                  {CATEGORIES.map((item) => (
                    <Pressable
                      accessibilityRole="button"
                      key={item}
                      onPress={() => setCategory(item)}
                      className={
                        item === category ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-sand-50 px-4 py-2'
                      }>
                      <Text className={item === category ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                        {item}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View className="flex-row items-center gap-3 rounded-2xl bg-sand-50 px-4 py-3">
                <Ionicons name="lock-closed-outline" size={18} color={colors.accent.DEFAULT} />
                <View className="flex-1">
                  <Text className="text-cuerpo font-semibold text-ink">Abierto a comisiones</Text>
                  <Text className="text-meta text-stone-700">Muestra el badge en esta obra</Text>
                </View>
                <Switch
                  value={openToCommissions}
                  onValueChange={setOpenToCommissions}
                  trackColor={{ false: colors.sand[300], true: colors.accent.DEFAULT }}
                  thumbColor={colors.sand[50]}
                />
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
