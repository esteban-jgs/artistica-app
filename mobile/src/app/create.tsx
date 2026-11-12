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
import { usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const CATEGORIES = ['Dibujantes', 'Músicos', 'Pintores', 'Artesanos', 'Escultores'];
// El mismo maximo que la API (schemas/publicaciones.py)
const CAPTION_MAX = 2000;

type Foto = { uri: string; width: number; height: number };
type Paso = 'preparando' | 'subiendo' | 'publicando';

const PASOS: Record<Paso, string> = {
  preparando: 'Preparando la foto…',
  subiendo: 'Subiendo la foto…',
  publicando: 'Publicando…',
};

export default function CrearScreen() {
  const addPost = usePostsStore((state) => state.addPost);
  const profile = useProfileStore((state) => state.profile);
  const isDemo = useProfileStore((state) => state.isDemo);
  const queryClient = useQueryClient();
  const [foto, setFoto] = useState<Foto | null>(null);
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState('Dibujantes');
  const [openToCommissions, setOpenToCommissions] = useState(true);
  const [paso, setPaso] = useState<Paso | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Si la publicacion falla despues de subir, el reintento no vuelve a subir la foto
  const [medioId, setMedioId] = useState<string | null>(null);

  // La API exige texto: se pide aca en vez de dejar que responda 422
  const canPublish = foto !== null && caption.trim() !== '' && paso === null;
  // Una foto elegida o un texto escrito no se pierden sin preguntar
  const permitirSalida = useConfirmarSalida(foto !== null || caption.trim() !== '');

  const publishDemo = (image: string) => {
    addPost({
      name: profile.name,
      initial: profile.initial,
      color: profile.color,
      role: profile.role,
      place: profile.place,
      time: 'ahora',
      image,
      caption: caption.trim(),
      tags: [category.toLowerCase()],
      acceptsCommissions: openToCommissions,
    });
  };

  const publish = async () => {
    if (!canPublish || !foto) return;
    if (isDemo) {
      publishDemo(foto.uri);
      haptics.success();
      permitirSalida();
      router.back();
      return;
    }
    setError(null);
    try {
      let id = medioId;
      if (!id) {
        setPaso('preparando');
        const uri = await prepararImagen(foto);
        setPaso('subiendo');
        id = await subirImagen(uri);
        setMedioId(id);
      }
      setPaso('publicando');
      await crearPublicacion({ texto: caption.trim(), medios: [id] });
      await queryClient.invalidateQueries({ queryKey: ['feed'] });
      // La galeria del perfil propio tambien la muestra
      queryClient.invalidateQueries({ queryKey: ['artista', profile.handle, 'publicaciones'] });
      haptics.success();
      permitirSalida();
      router.back();
    } catch (cause) {
      haptics.error();
      setError(cause instanceof Error ? cause.message : 'No pudimos publicar. Intentá de nuevo.');
      setPaso(null);
    }
  };

  const choose = (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled) return;
    const asset = result.assets[0];
    setFoto({ uri: asset.uri, width: asset.width, height: asset.height });
    // Una foto nueva invalida la que ya se habia subido
    setMedioId(null);
    setError(null);
  };

  const pickFromLibrary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    choose(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 }));
  };

  const pickFromCamera = async () => {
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
          {foto ? (
            <Pressable
              accessibilityRole="button"
              onPress={pickFromLibrary}
              disabled={paso !== null}
              accessibilityLabel="Cambiar la foto"
              className="overflow-hidden rounded-2xl">
              <Image source={{ uri: foto.uri }} className="aspect-square w-full" />
              {paso !== null && (
                <View className="absolute inset-0 items-center justify-center gap-3 bg-ink/55">
                  <ActivityIndicator color={colors.sand[50]} />
                  <Text className="text-cuerpo font-semibold text-sand-50">{PASOS[paso]}</Text>
                </View>
              )}
            </Pressable>
          ) : (
            <View className="items-center gap-3 rounded-2xl border border-dashed border-stone-500 bg-sand-50 px-6 py-10">
              <Ionicons name="image-outline" size={28} color={colors.stone[700]} />
              <Text className="text-destacado font-semibold text-ink">Muestra tu creatividad</Text>
              <Text className="text-cuerpo text-stone-700">Subí una foto de tu obra</Text>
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
            {foto && caption.trim() === '' && (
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
