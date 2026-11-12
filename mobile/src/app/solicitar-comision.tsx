import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Image } from '@/components/image';
import { confirmarDescarte, useConfirmarSalida } from '@/lib/confirmar-salida';
import { abrirConsulta } from '@/lib/consultas';
import { haptics } from '@/lib/haptics';
import { intentar, mensajeDeError } from '@/lib/intentar';
import { useBottomSheet } from '@/lib/use-bottom-sheet';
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
  const sheet = useBottomSheet(0.65);
  const { sheetHeight, backdropStyle, sheetStyle, close: handleClose } = sheet;

  const [idea, setIdea] = useState('');
  const [consultaId, setConsultaId] = useState<string | null>(null);

  // Lo escrito no se pierde sin preguntar: ni con la X, ni tocando afuera, ni
  // arrastrando la hoja, ni con el atras del sistema
  const sucio = idea.trim() !== '' && consultaId === null;
  const permitirSalida = useConfirmarSalida(sucio, 'Tu consulta todavía no se envió.');
  const intentarCerrar = () => {
    if (sucio) {
      // Si la arrastraron para cerrarla, vuelve a su lugar mientras se pregunta
      sheet.restore();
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

  const dragGesture = sheet.drag(intentarCerrar);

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
    const datos = {
      artista_id: artistId,
      texto: idea.trim(),
      ...(servicioId ? { servicio_id: servicioId } : obraId ? { obra_id: obraId } : {}),
    };
    const resultado = await intentar(() => abrirConsulta(datos));
    setSending(false);
    if (!resultado.ok) {
      // Por ejemplo el limite de 5 consultas por dia de una cuenta nueva (429)
      setError(mensajeDeError(resultado.error, 'No pudimos enviar la consulta. Intentá de nuevo.'));
      haptics.error();
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['consultas'] });
    haptics.success();
    setConsultaId(resultado.valor.id);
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
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <SafeAreaView edges={['bottom']} className="flex-1">
            <GestureDetector gesture={dragGesture}>
              <View className="items-center py-3">
                <View className="h-1 w-10 rounded-full bg-sand-300" />
              </View>
            </GestureDetector>

            <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
              <Text className="text-destacado font-semibold text-ink">
                {artistName ? `Solicitar comisión a ${artistName}` : 'Solicitar comisión'}
              </Text>
              <Pressable onPress={intentarCerrar} accessibilityRole="button" accessibilityLabel="Cerrar">
                <Ionicons name="close" size={22} color={colors.ink.DEFAULT} />
              </Pressable>
            </View>

            {sent ? (
              <View className="flex-1 items-center justify-center gap-3 px-8">
                <Ionicons name="checkmark-circle" size={48} color={colors.accent.DEFAULT} />
                <Text className="text-center text-destacado font-semibold text-ink">
                  Listo, le avisamos a {artistName ?? 'el artista'}
                </Text>
                <Text className="text-center text-cuerpo text-stone-700">
                  Te va a responder con una cotización por el chat de esta consulta. La seguís en Mensajes.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={viewConsulta}
                  className="mt-2 rounded-full bg-accent px-6 py-3">
                  <Text className="text-cuerpo font-semibold text-sand-50">Ver mi consulta</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={handleClose} className="py-2">
                  <Text className="text-cuerpo font-semibold text-stone-800">Seguir explorando</Text>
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
                      <Text className="text-meta font-semibold uppercase text-stone-700">
                        {servicioTitulo ? 'Sobre el servicio' : 'Sobre esta obra'}
                      </Text>
                      <Text className="text-meta text-stone-700" numberOfLines={2}>
                        {servicioTitulo ?? postCaption}
                      </Text>
                    </View>
                  </View>
                ) : remote ? null : postImage && referenceAttached ? (
                  <View className="flex-row items-center gap-3 rounded-2xl bg-sand-100 p-2.5">
                    <Image source={{ uri: postImage }} className="h-14 w-14 rounded-xl" />
                    <View className="flex-1 gap-0.5">
                      <Text className="text-meta font-semibold uppercase text-stone-700">Quiero algo así</Text>
                      {postCaption && (
                        <Text className="text-meta text-stone-700" numberOfLines={2}>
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
                      <Text className="text-meta font-medium text-ink">Adjuntar la publicación que viste</Text>
                    </Pressable>
                  )
                )}

                <View className="gap-2">
                  <Text className="text-meta font-semibold uppercase text-stone-700">Contame tu idea</Text>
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
                    className="rounded-2xl bg-sand-100 px-4 py-3 text-cuerpo text-ink"
                    style={{ minHeight: 100, textAlignVertical: 'top' }}
                  />
                </View>

                {error && (
                  <View className="flex-row items-center gap-2 rounded-xl bg-accent/10 px-3 py-2">
                    <Ionicons name="alert-circle-outline" size={16} color={colors.accent.DEFAULT} />
                    <Text className="flex-1 text-meta text-accent-dark">{error}</Text>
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
                    <Text className="text-cuerpo font-semibold text-sand-50">Enviar consulta</Text>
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
