/* eslint-disable react-hooks/immutability -- Reanimated shared values (.value) are mutable refs by design, not React-compiler-managed state; this screen mutates several of them from gesture/timing callbacks. */
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Image } from '@/components/image';
import { confirmarDescarte, useConfirmarSalida } from '@/lib/confirmar-salida';
import { abrirConsulta } from '@/lib/consultas';
import { haptics } from '@/lib/haptics';
import { type Party, useCommissionsStore } from '@/stores/commissions-store';
import { usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

export default function SolicitarComisionScreen() {
  const { artistName, postImage, postCaption, artistId, servicioId, servicioTitulo, obraId } = useLocalSearchParams<{
    artistName?: string;
    postImage?: string;
    postCaption?: string;
    // Con una cuenta real: a quien se consulta y sobre que (F11)
    artistId?: string;
    servicioId?: string;
    servicioTitulo?: string;
    obraId?: string;
  }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  const remote = !isDemo && Boolean(artistId);
  const queryClient = useQueryClient();
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.round(windowHeight * 0.65);

  const backdropOpacity = useSharedValue(0);
  const sheetTranslateY = useSharedValue(sheetHeight);

  useEffect(() => {
    backdropOpacity.value = withTiming(1, { duration: 220 });
    sheetTranslateY.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shared values are stable refs, not reactive deps
  }, []);

  const [idea, setIdea] = useState('');
  const [consultaId, setConsultaId] = useState<string | null>(null);

  const handleClose = () => {
    backdropOpacity.value = withTiming(0, { duration: 160 });
    sheetTranslateY.value = withTiming(sheetHeight, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(router.back)();
    });
  };

  // Lo escrito no se pierde sin preguntar: ni con la X, ni tocando afuera, ni
  // arrastrando la hoja, ni con el atras del sistema
  const sucio = idea.trim() !== '' && consultaId === null;
  const permitirSalida = useConfirmarSalida(sucio, 'Tu consulta todavía no se envió.');
  const intentarCerrar = () => {
    if (sucio) {
      // Si la arrastraron para cerrarla, vuelve a su lugar mientras se pregunta
      sheetTranslateY.value = withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) });
      backdropOpacity.value = withTiming(1, { duration: 200 });
    }
    confirmarDescarte(
      sucio,
      () => {
        permitirSalida();
        handleClose();
      },
      'Tu consulta todavía no se envió.',
    );
  };

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetTranslateY.value }],
  }));

  const dragGesture = Gesture.Pan()
    .onUpdate((event) => {
      const nextY = Math.max(0, event.translationY);
      sheetTranslateY.value = nextY;
      backdropOpacity.value = interpolate(nextY, [0, sheetHeight], [1, 0], 'clamp');
    })
    .onEnd((event) => {
      const shouldDismiss = event.translationY > 36 || event.velocityY > 700;
      if (shouldDismiss) {
        runOnJS(intentarCerrar)();
      } else {
        sheetTranslateY.value = withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) });
        backdropOpacity.value = withTiming(1, { duration: 200 });
      }
    });

  const [referenceAttached, setReferenceAttached] = useState(Boolean(postImage));
  const createConsulta = useCommissionsStore((state) => state.createConsulta);
  const artistPost = usePostsStore((state) => state.posts.find((post) => post.name === artistName));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sent = consultaId !== null;

  // POST /consultas. El presupuesto no se pide a proposito (ver abajo)
  const sendRemote = async () => {
    if (!artistId) return;
    setSending(true);
    setError(null);
    try {
      const consulta = await abrirConsulta({
        artista_id: artistId,
        texto: idea.trim(),
        ...(servicioId ? { servicio_id: servicioId } : obraId ? { obra_id: obraId } : {}),
      });
      queryClient.invalidateQueries({ queryKey: ['consultas'] });
      haptics.success();
      setConsultaId(consulta.id);
    } catch (cause) {
      // Por ejemplo el limite de 5 consultas por dia de una cuenta nueva (429)
      setError(cause instanceof Error ? cause.message : 'No pudimos enviar la consulta. Intentá de nuevo.');
      haptics.error();
    } finally {
      setSending(false);
    }
  };

  const handleSend = () => {
    if (!idea.trim() || sending) return;
    if (remote) {
      sendRemote();
      return;
    }
    // Crea el pedido en estado "consulta" con la idea y el post de
    // referencia, si quedo adjunto. El presupuesto lo propone el artista
    // en la cotizacion, no el cliente aca: evita anclar el precio a la baja.
    const name = artistName ?? 'Artista';
    const artist: Party = {
      name,
      initial: artistPost?.initial ?? name.charAt(0).toUpperCase(),
      color: artistPost?.color ?? 'terracota',
    };
    setConsultaId(
      createConsulta({
        artist,
        idea: idea.trim(),
        referenceImage: referenceAttached ? postImage : undefined,
      }),
    );
  };

  const viewConsulta = () => {
    if (!consultaId) return;
    if (remote) router.replace({ pathname: '/chat/[id]', params: { id: consultaId } });
    else router.replace({ pathname: '/comision/[id]', params: { id: consultaId } });
  };

  return (
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Animated.View
        pointerEvents="box-none"
        style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, backdropStyle]}>
        <Pressable className="flex-1 bg-ink/40" onPress={intentarCerrar} />
      </Animated.View>

      <Animated.View className="rounded-t-3xl bg-sand-50" style={[{ height: sheetHeight }, sheetStyle]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView edges={['bottom']} className="flex-1">
            <GestureDetector gesture={dragGesture}>
              <View className="items-center py-3">
                <View className="h-1 w-10 rounded-full bg-sand-300" />
              </View>
            </GestureDetector>

            <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
              <Text className="text-base font-semibold text-ink">
                {artistName ? `Solicitar comisión a ${artistName}` : 'Solicitar comisión'}
              </Text>
              <Pressable onPress={intentarCerrar} accessibilityRole="button" accessibilityLabel="Cerrar">
                <Ionicons name="close" size={22} color={colors.ink.DEFAULT} />
              </Pressable>
            </View>

            {sent ? (
              <View className="flex-1 items-center justify-center gap-3 px-8">
                <Ionicons name="checkmark-circle" size={48} color={colors.accent.DEFAULT} />
                <Text className="text-center text-base font-semibold text-ink">
                  Listo, le avisamos a {artistName ?? 'el artista'}
                </Text>
                <Text className="text-center text-sm text-stone-700">
                  Te va a responder con una cotización por el chat de esta consulta. La seguís en Mensajes.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={viewConsulta}
                  className="mt-2 rounded-full bg-accent px-6 py-3">
                  <Text className="text-sm font-semibold text-sand-50">Ver mi consulta</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={handleClose} className="py-2">
                  <Text className="text-sm font-semibold text-stone-800">Seguir explorando</Text>
                </Pressable>
              </View>
            ) : (
              <View className="flex-1 gap-5 px-5 py-4">
                {remote && (servicioTitulo || (obraId && postImage)) ? (
                  // La consulta referencia un servicio o una obra: no hay adjuntos en el MVP
                  <View className="flex-row items-center gap-3 rounded-2xl bg-sand-100 p-2.5">
                    {postImage && !servicioTitulo ? (
                      <Image source={{ uri: postImage }} className="h-14 w-14 rounded-xl" />
                    ) : (
                      <View className="h-14 w-14 items-center justify-center rounded-xl bg-sand-200">
                        <Ionicons name="brush-outline" size={22} color={colors.accent.DEFAULT} />
                      </View>
                    )}
                    <View className="flex-1 gap-0.5">
                      <Text className="text-xs font-semibold uppercase text-stone-700">
                        {servicioTitulo ? 'Sobre el servicio' : 'Sobre esta obra'}
                      </Text>
                      <Text className="text-xs text-stone-700" numberOfLines={2}>
                        {servicioTitulo ?? postCaption}
                      </Text>
                    </View>
                  </View>
                ) : remote ? null : postImage && referenceAttached ? (
                  <View className="flex-row items-center gap-3 rounded-2xl bg-sand-100 p-2.5">
                    <Image source={{ uri: postImage }} className="h-14 w-14 rounded-xl" />
                    <View className="flex-1 gap-0.5">
                      <Text className="text-xs font-semibold uppercase text-stone-700">Quiero algo así</Text>
                      {postCaption && (
                        <Text className="text-xs text-stone-700" numberOfLines={2}>
                          {postCaption}
                        </Text>
                      )}
                    </View>
                    <Pressable
                      onPress={() => setReferenceAttached(false)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Quitar la publicación de referencia">
                      <Ionicons name="close-circle" size={20} color={colors.stone[700]} />
                    </Pressable>
                  </View>
                ) : (
                  postImage && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setReferenceAttached(true)}
                      className="flex-row items-center gap-2 self-start rounded-full bg-sand-100 px-3 py-2">
                      <Ionicons name="image-outline" size={16} color={colors.accent.DEFAULT} />
                      <Text className="text-xs font-medium text-ink">Adjuntar la publicación que viste</Text>
                    </Pressable>
                  )
                )}

                <View className="gap-2">
                  <Text className="text-xs font-semibold uppercase text-stone-700">Contame tu idea</Text>
                  <TextInput
                    accessibilityLabel="Tu idea"
                    value={idea}
                    onChangeText={(text) => {
                      setIdea(text);
                      setError(null);
                    }}
                    maxLength={2000}
                    placeholder="Describí lo que tenés en mente, referencias, tamaño…"
                    placeholderTextColor={colors.stone[700]}
                    multiline
                    numberOfLines={4}
                    className="rounded-2xl bg-sand-100 px-4 py-3 text-sm text-ink"
                    style={{ minHeight: 100, textAlignVertical: 'top' }}
                  />
                </View>

                {error && (
                  <View className="flex-row items-center gap-2 rounded-xl bg-accent/10 px-3 py-2">
                    <Ionicons name="alert-circle-outline" size={16} color={colors.accent.DEFAULT} />
                    <Text className="flex-1 text-xs text-accent-dark">{error}</Text>
                  </View>
                )}

                <Pressable
                  accessibilityRole="button"
                  onPress={handleSend}
                  disabled={!idea.trim() || sending}
                  className={
                    idea.trim() && !sending
                      ? 'items-center rounded-full bg-accent py-3'
                      : 'items-center rounded-full bg-accent/40 py-3'
                  }>
                  {sending ? (
                    <ActivityIndicator color={colors.sand[50]} />
                  ) : (
                    <Text className="text-sm font-semibold text-sand-50">Enviar consulta</Text>
                  )}
                </Pressable>
              </View>
            )}
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Animated.View>
    </View>
  );
}
