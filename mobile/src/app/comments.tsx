/* eslint-disable react-hooks/immutability -- Reanimated shared values (.value) are mutable refs by design, not React-compiler-managed state; this screen mutates several of them from gesture/timing callbacks. */
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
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

import { Avatar } from '@/components/avatar';
import { confirmarDescarte, useConfirmarSalida } from '@/lib/confirmar-salida';
import { ErrorState } from '@/components/empty-state';
import { Skeleton } from '@/components/skeleton';
import { useAltoTeclado } from '@/lib/teclado';
import { type Comentario, type Respuesta, useComentarios } from '@/lib/comentarios';
import { haptics } from '@/lib/haptics';
import { aHandle, colorDe } from '@/lib/publicaciones';
import { haceCuanto } from '@/lib/tiempo';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

type CommentColor = 'terracota' | 'verde' | 'mostaza' | 'taupe';

type Reply = {
  id: string;
  name: string;
  initial: string;
  color: CommentColor;
  text: string;
  time: string;
  likes?: number;
};

type Comment = {
  id: string;
  name: string;
  initial: string;
  color: CommentColor;
  text: string;
  time: string;
  likes: number;
  replies: Reply[];
};

// Lo que dibuja la pantalla, venga de la demo o de la API
type Item = {
  id: string;
  handle: string;
  name: string;
  initial: string;
  color: CommentColor;
  text: string;
  time: string;
  likes: number;
  liked: boolean;
  // Comentario de primer nivel del que cuelga; vacio en uno de primer nivel
  parentId?: string;
  // Foto del autor (lote 14b); la demo no la trae
  photo?: string | null;
  // A quien se respondia: la API lo manda aparte del texto (E1)
  respondiendoA?: { handle: string; nombre: string } | null;
  replies: Item[];
  repliesTotal: number;
};

function desdeApi(r: Respuesta, parentId?: string): Item {
  return {
    id: r.id,
    handle: r.autor.handle,
    name: r.autor.nombre,
    initial: r.autor.nombre.charAt(0).toUpperCase(),
    color: colorDe(r.autor.handle),
    photo: r.autor.foto_url ?? null,
    text: r.texto,
    time: haceCuanto(r.created_at),
    likes: r.me_gusta_total,
    liked: r.mi_me_gusta ?? false,
    parentId,
    respondiendoA: r.respondiendo_a,
    replies: [],
    repliesTotal: 0,
  };
}

function desdeDemo(c: Comment): Item {
  const replies = c.replies.map<Item>((r) => ({
    id: r.id,
    handle: aHandle(r.name),
    name: r.name,
    initial: r.initial,
    color: r.color,
    text: r.text,
    time: r.time,
    likes: r.likes ?? 0,
    liked: false,
    parentId: c.id,
    replies: [],
    repliesTotal: 0,
  }));
  return {
    id: c.id,
    handle: aHandle(c.name),
    name: c.name,
    initial: c.initial,
    color: c.color,
    text: c.text,
    time: c.time,
    likes: c.likes,
    liked: false,
    replies,
    repliesTotal: replies.length,
  };
}

// "@handle resto": la etiqueta del principio se resalta y abre el perfil.
// Con respondiendo_a (E1) la etiqueta viene de la API; sin eso, se lee del
// texto, como en los comentarios de antes del lote 14 y en la demo
const ETIQUETA = /^@([a-z0-9_]{3,30})(\s|$)/;

function TextoConEtiqueta({ text, respondiendoA }: { text: string; respondiendoA?: { handle: string } | null }) {
  const match = ETIQUETA.exec(text);
  const handle = respondiendoA?.handle ?? match?.[1];
  if (!handle) return <Text className="text-cuerpo text-ink">{text}</Text>;
  // Un comentario viejo puede traer la etiqueta en el texto y en respondiendo_a: se muestra una vez
  const cuerpo = match && match[1] === handle ? text.slice(handle.length + 1).trimStart() : text;
  return (
    <Text className="text-cuerpo text-ink">
      <Text
        className="font-semibold text-accent-dark"
        accessibilityRole="link"
        accessibilityLabel={`Respuesta a @${handle}, ver su perfil`}
        onPress={() => router.push({ pathname: '/artista/[id]', params: { id: handle, name: handle } })}>
        @{handle}
      </Text>
      {cuerpo ? ` ${cuerpo}` : ''}
    </Text>
  );
}

const INITIAL_COMMENTS: Comment[] = [
  {
    id: '1',
    name: 'Caro Diseños',
    initial: 'C',
    color: 'verde',
    text: 'Qué textura tan real, se nota el trabajo detrás.',
    time: 'hace 1 h',
    likes: 12,
    replies: [
      {
        id: '1-1',
        name: 'Vale Grabados',
        initial: 'V',
        color: 'terracota',
        text: '¡Gracias, Caro! Fue un proceso largo pero valió la pena 🙌',
        time: 'hace 50 min',
      },
    ],
  },
  {
    id: '2',
    name: 'Fede Arte',
    initial: 'F',
    color: 'mostaza',
    text: 'Me encantaría ver el proceso completo 👀',
    time: 'hace 45 min',
    likes: 4,
    replies: [],
  },
  {
    id: '3',
    name: 'Ana Bordados',
    initial: 'A',
    color: 'taupe',
    text: 'Guardado para inspirarme después.',
    time: 'hace 20 min',
    likes: 2,
    replies: [],
  },
  {
    id: '4',
    name: 'Nico Escultor',
    initial: 'N',
    color: 'verde',
    text: '¿Qué papel usaste para esta tirada?',
    time: 'hace 18 min',
    likes: 1,
    replies: [
      {
        id: '4-1',
        name: 'Vale Grabados',
        initial: 'V',
        color: 'terracota',
        text: 'Un algodón de 300g, aguanta bien la tinta.',
        time: 'hace 10 min',
      },
    ],
  },
  {
    id: '5',
    name: 'Taller Norte',
    initial: 'T',
    color: 'taupe',
    text: 'Increíble el detalle del follaje, se ve súper vivo.',
    time: 'hace 15 min',
    likes: 7,
    replies: [],
  },
  {
    id: '6',
    name: 'Sofi Cerámica',
    initial: 'S',
    color: 'mostaza',
    text: 'La niebla quedó espectacular, ¿es grabado o litografía?',
    time: 'hace 12 min',
    likes: 3,
    replies: [],
  },
  {
    id: '7',
    name: 'Mateo Ríos',
    initial: 'M',
    color: 'verde',
    text: 'Cada vez mejor tu trabajo, se nota la evolución.',
    time: 'hace 9 min',
    likes: 5,
    replies: [],
  },
  {
    id: '8',
    name: 'Luna Atelier',
    initial: 'L',
    color: 'terracota',
    text: 'Esto necesita estar en una expo ya mismo.',
    time: 'hace 5 min',
    likes: 9,
    replies: [],
  },
];

export default function ComentariosScreen() {
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.round(windowHeight * 0.75);
  // En Android la hoja sube sobre el teclado y se achica para seguir entrando
  const altoTeclado = useAltoTeclado();
  const altoVisible = altoTeclado ? Math.min(sheetHeight, windowHeight - altoTeclado - 48) : sheetHeight;

  const backdropOpacity = useSharedValue(0);
  const sheetTranslateY = useSharedValue(sheetHeight);

  useEffect(() => {
    backdropOpacity.value = withTiming(1, { duration: 220 });
    sheetTranslateY.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shared values are stable refs, not reactive deps
  }, []);

  const [draft, setDraft] = useState('');

  const handleClose = () => {
    backdropOpacity.value = withTiming(0, { duration: 160 });
    sheetTranslateY.value = withTiming(sheetHeight, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(router.back)();
    });
  };

  // Lo escrito no se pierde sin preguntar: ni con la X, ni tocando afuera, ni
  // arrastrando la hoja, ni con el atras del sistema
  const sucio = draft.trim() !== '';
  const permitirSalida = useConfirmarSalida(sucio, 'Tu comentario todavía no se publicó.');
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
      'Tu comentario todavía no se publicó.',
    );
  };

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetTranslateY.value }],
  }));

  // Dragging the handle down even a little (small distance or a quick
  // flick) dismisses the sheet entirely instead of requiring a full
  // drag to the bottom of the screen.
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

  const params = useLocalSearchParams<{ postId?: string; authorHandle?: string; total?: string; remote?: string }>();
  const postId = params.postId ?? '';
  const remote = params.remote === '1' && postId !== '';
  const profile = useProfileStore((state) => state.profile);
  const me = profile.handle;
  // El artista de la publicacion modera lo que se dice en ella (puede_borrar del backend)
  const isPostOwner = params.authorHandle === me;

  const api = useComentarios(postId, remote);
  const [demo, setDemo] = useState<Item[]>(() => INITIAL_COMMENTS.map(desdeDemo));
  // Lo que cambio el total de la API desde que se abrio la hoja
  const [delta, setDelta] = useState(0);
  // targetId es el comentario exacto que se responde; parentId, el de primer nivel del que cuelga
  const [replyingTo, setReplyingTo] = useState<{ targetId: string; parentId: string; handle: string; name: string } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [loadingReplies, setLoadingReplies] = useState<string | null>(null);
  const inputRef = useRef<TextInput>(null);
  const listaRef = useRef<ScrollView>(null);

  const items = useMemo<Item[]>(() => {
    if (!remote) return demo;
    const pages = api.lista.data?.pages ?? [];
    return pages.flatMap((page) =>
      page.items.map((c: Comentario) => {
        const replies = (api.extra[c.id] ?? c.respuestas).map((r) => desdeApi(r, c.id));
        return { ...desdeApi(c), replies, repliesTotal: c.respuestas_total };
      }),
    );
  }, [api.extra, api.lista.data, demo, remote]);

  const totalCount = remote
    ? Math.max(0, Number(params.total ?? 0) + delta)
    : demo.reduce((sum, comment) => sum + 1 + comment.replies.length, 0);

  const canDelete = (item: Item) => item.handle === me || isPostOwner;

  // Como en Instagram: todo cuelga del primer nivel y se etiqueta a quien se responde
  const startReply = (item: Item) => {
    setReplyingTo({ targetId: item.id, parentId: item.parentId ?? item.id, handle: item.handle, name: item.name });
    // La etiqueta ya no va en el texto: la arma la API con respondiendo_a (E1).
    // En la demo, sin API, se guarda igual al lado del texto
    setError(null);
    inputRef.current?.focus();
  };

  const sendDemo = (text: string) => {
    const mine: Item = {
      id: `local-${Date.now()}`,
      handle: me,
      name: profile.name,
      initial: profile.initial,
      color: profile.color,
      text,
      time: 'ahora',
      likes: 0,
      liked: false,
      respondiendoA: replyingTo ? { handle: replyingTo.handle, nombre: replyingTo.name } : null,
      replies: [],
      repliesTotal: 0,
    };
    setDemo((prev) =>
      replyingTo
        ? prev.map((c) =>
            c.id === replyingTo.parentId
              ? {
                  ...c,
                  replies: [...c.replies, { ...mine, parentId: c.id }],
                  repliesTotal: c.repliesTotal + 1,
                }
              : c,
          )
        : [...prev, mine],
    );
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || api.enviar.isPending) return;
    setError(null);
    if (remote) {
      try {
        await api.enviar.mutateAsync({ texto: text, respuestaA: replyingTo?.targetId, padre: replyingTo?.parentId });
        setDelta((value) => value + 1);
      } catch (cause) {
        // Lo escrito no se pierde: el motivo va arriba del campo (por ejemplo, un telefono)
        setError(cause instanceof Error ? cause.message : 'No pudimos comentar. Intentá de nuevo.');
        haptics.error();
        return;
      }
    } else {
      sendDemo(text);
    }
    haptics.tap();
    // Un comentario nuevo va al final: se baja para que quien comenta lo vea.
    // Una respuesta ya queda a la vista, debajo del comentario original.
    if (!replyingTo) setTimeout(() => listaRef.current?.scrollToEnd({ animated: true }), 100);
    setDraft('');
    setReplyingTo(null);
  };

  const remove = (item: Item) => {
    const cuantos = 1 + (item.parentId ? 0 : item.repliesTotal);
    const extraReplies = cuantos > 1 ? ` También se borran sus ${cuantos - 1} respuestas.` : '';
    Alert.alert('Borrar comentario', `No se puede deshacer.${extraReplies}`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => {
          if (remote) {
            api.borrar.mutate(
              { id: item.id, cuantos, padre: item.parentId },
              {
                onSuccess: () => setDelta((value) => value - cuantos),
                onError: (cause) => Alert.alert('No se pudo borrar', cause.message),
              },
            );
            return;
          }
          setDemo((prev) =>
            item.parentId
              ? prev.map((c) =>
                  c.id === item.parentId
                    ? { ...c, replies: c.replies.filter((r) => r.id !== item.id), repliesTotal: c.repliesTotal - 1 }
                    : c,
                )
              : prev.filter((c) => c.id !== item.id),
          );
        },
      },
    ]);
  };

  const toggleLike = (item: Item) => {
    // Un segundo toque sobre el mismo comentario espera a que llegue el primero
    if (remote && api.meGusta.isPending && api.meGusta.variables?.id === item.id) return;
    haptics.tap();
    if (remote) {
      api.meGusta.mutate({ id: item.id, liked: !item.liked });
      return;
    }
    const flip = (i: Item): Item =>
      i.id === item.id ? { ...i, liked: !i.liked, likes: Math.max(0, i.likes + (i.liked ? -1 : 1)) } : i;
    setDemo((prev) => prev.map((c) => ({ ...flip(c), replies: c.replies.map(flip) })));
  };

  const showMoreReplies = async (item: Item) => {
    setLoadingReplies(item.id);
    try {
      await api.cargarRespuestas(item.id);
    } catch (cause) {
      Alert.alert('No pudimos cargar las respuestas', cause instanceof Error ? cause.message : 'Intentá de nuevo.');
    } finally {
      setLoadingReplies(null);
    }
  };

  const renderItem = (item: Item, size: number) => (
    <View className="flex-row gap-3">
      <Avatar initial={item.initial} color={item.color} size={size} uri={item.photo} />
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text className="text-destacado font-semibold text-ink">{item.name}</Text>
          <Text className="text-meta text-stone-600">{item.time}</Text>
        </View>
        <TextoConEtiqueta text={item.text} respondiendoA={item.respondiendoA} />
        <View className="flex-row gap-4">
          <Pressable onPress={() => startReply(item)} hitSlop={6} accessibilityRole="button">
            <Text className="text-cuerpo font-semibold text-stone-600">Responder</Text>
          </Pressable>
          {remote && item.handle !== me && (
            <Pressable
              onPress={() => router.push({ pathname: '/reportar', params: { tipo: 'comentario', id: item.id } })}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Reportar comentario de ${item.name}`}>
              <Text className="text-cuerpo font-semibold text-stone-600">Reportar</Text>
            </Pressable>
          )}
          {canDelete(item) && (
            <Pressable
              onPress={() => remove(item)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Borrar comentario de ${item.name}`}>
              <Text className="text-cuerpo font-semibold text-stone-600">Borrar</Text>
            </Pressable>
          )}
        </View>
      </View>
      <Pressable
        onPress={() => toggleLike(item)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Me gusta, ${item.likes}`}
        className="items-center gap-0.5 pt-1">
        <Ionicons
          name={item.liked ? 'star' : 'star-outline'}
          size={16}
          color={item.liked ? colors.gold : colors.stone[700]}
        />
        <Text className="text-meta text-stone-600">{item.likes}</Text>
      </Pressable>
    </View>
  );

  const listBody = (() => {
    if (remote && api.lista.isPending) {
      return [0, 1, 2].map((key) => (
        <View key={key} className="flex-row gap-3">
          <Skeleton width={36} height={36} radius={18} />
          <View className="flex-1 gap-2">
            <Skeleton width="40%" height={12} />
            <Skeleton width="85%" height={16} />
          </View>
        </View>
      ));
    }
    if (remote && api.lista.isError) return <ErrorState onRetry={() => api.lista.refetch()} />;
    if (items.length === 0) {
      return (
        <View className="items-center gap-1 py-10">
          <Text className="font-serif text-titulo italic text-ink">Todavía no hay comentarios</Text>
          <Text className="text-cuerpo text-stone-700">Contale al artista qué te pareció.</Text>
        </View>
      );
    }
    return items.map((item) => (
      <View key={item.id} className="gap-3">
        {renderItem(item, 36)}
        {(item.replies.length > 0 || item.repliesTotal > item.replies.length) && (
          <View className="ml-11 gap-3 border-l border-sand-300 pl-3">
            {item.replies.map((reply) => (
              <View key={reply.id}>{renderItem(reply, 28)}</View>
            ))}
            {remote && item.repliesTotal > item.replies.length && (
              <Pressable
                accessibilityRole="button"
                onPress={() => showMoreReplies(item)}
                disabled={loadingReplies === item.id}
                hitSlop={6}>
                <Text className="text-cuerpo font-semibold text-stone-700">
                  {loadingReplies === item.id
                    ? 'Cargando…'
                    : `Ver ${item.repliesTotal - item.replies.length} respuestas más`}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    ));
  })();

  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: altoTeclado }}>
      <Animated.View
        pointerEvents="box-none"
        style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, backdropStyle]}>
        <Pressable className="flex-1 bg-ink/40" onPress={intentarCerrar} />
      </Animated.View>

      <Animated.View className="rounded-t-3xl bg-sand-50" style={[{ height: altoVisible }, sheetStyle]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView edges={altoTeclado ? [] : ['bottom']} className="flex-1">
            <GestureDetector gesture={dragGesture}>
              <View className="items-center py-3">
                <View className="h-1 w-10 rounded-full bg-sand-300" />
              </View>
            </GestureDetector>

            <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
              <Text className="text-destacado font-semibold text-ink">Comentarios · {totalCount}</Text>
              <Pressable onPress={intentarCerrar} accessibilityRole="button" accessibilityLabel="Cerrar comentarios">
                <Ionicons name="close" size={22} color={colors.ink.DEFAULT} />
              </Pressable>
            </View>

            <ScrollView
              ref={listaRef}
              className="flex-1"
              contentContainerClassName="gap-5 px-5 py-4"
              keyboardShouldPersistTaps="handled">
              {listBody}
              {remote && api.lista.hasNextPage && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => api.lista.fetchNextPage()}
                  disabled={api.lista.isFetchingNextPage}
                  className="items-center py-2">
                  {api.lista.isFetchingNextPage ? (
                    <ActivityIndicator color={colors.stone[700]} />
                  ) : (
                    <Text className="text-cuerpo font-semibold text-stone-700">Cargar más comentarios</Text>
                  )}
                </Pressable>
              )}
            </ScrollView>

            {replyingTo && (
              <View className="flex-row items-center justify-between bg-sand-200 px-5 py-2">
                <Text className="text-meta text-stone-700">
                  Respondiendo a <Text className="font-semibold text-ink">{replyingTo.name}</Text>
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setReplyingTo(null);
                    setDraft((prev) => prev.replace(ETIQUETA, ''));
                  }}
                  hitSlop={8}
                  accessibilityLabel="Cancelar respuesta">
                  <Ionicons name="close" size={16} color={colors.stone[700]} />
                </Pressable>
              </View>
            )}

            {error && (
              <View className="flex-row items-center gap-2 bg-accent/10 px-5 py-2">
                <Ionicons name="alert-circle-outline" size={16} color={colors.accent.DEFAULT} />
                <Text className="flex-1 text-meta text-accent-dark">{error}</Text>
              </View>
            )}

            <View className="flex-row items-center gap-3 border-t border-sand-300 px-5 py-3">
              <Avatar initial={profile.initial} color={profile.color} size={32} uri={profile.photo} />
              <TextInput
                accessibilityLabel="Comentario"
                ref={inputRef}
                value={draft}
                onChangeText={(text) => {
                  setDraft(text);
                  setError(null);
                }}
                placeholder={replyingTo ? `Responder a ${replyingTo.name}…` : 'Agregá un comentario…'}
                placeholderTextColor={colors.stone[700]}
                maxLength={1000}
                className="flex-1 rounded-full bg-sand-100 px-4 py-2.5 text-cuerpo text-ink"
              />
              <Pressable
                onPress={handleSend}
                disabled={!draft.trim() || api.enviar.isPending}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Enviar comentario">
                {api.enviar.isPending ? (
                  <ActivityIndicator size="small" color={colors.accent.DEFAULT} />
                ) : (
                  <Ionicons name="send" size={20} color={draft.trim() ? colors.accent.DEFAULT : '#c9beb2'} />
                )}
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Animated.View>
    </View>
  );
}
