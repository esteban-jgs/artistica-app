import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutLeft,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HojaInferior, ManijaHoja, TituloHoja } from '@/components/bottom-sheet';
import { Avatar } from '@/components/avatar';
import { alerta } from '@/components/dialogo';
import { confirmarDescarte, useConfirmarSalida } from '@/lib/confirmar-salida';
import { ErrorState } from '@/components/empty-state';
import { Skeleton } from '@/components/skeleton';
import { intentar, mensajeDeError } from '@/lib/intentar';
import { useAltoTeclado } from '@/lib/teclado';
import { type Comentario, type Respuesta, useComentarios } from '@/lib/comentarios';
import { haptics } from '@/lib/haptics';
import { aHandle, colorDe } from '@/lib/publicaciones';
import { haceCuanto } from '@/lib/tiempo';
import { useBottomSheet } from '@/lib/use-bottom-sheet';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

type CommentColor = 'terracota' | 'verde' | 'mostaza' | 'taupe';

// La estrella del me gusta de un comentario: salta un poco al marcarla
function EstrellaComentario({ liked }: { liked: boolean }) {
  const escala = useSharedValue(1);
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      return;
    }
    if (liked) {
      escala.value = withSequence(
        withTiming(1.45, { duration: 110, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 8, stiffness: 260 }),
      );
    } else {
      escala.value = withSequence(withTiming(0.8, { duration: 90 }), withSpring(1, { damping: 12 }));
    }
  }, [escala, liked]);
  const estilo = useAnimatedStyle(() => ({ transform: [{ scale: escala.value }] }));
  return (
    <Animated.View style={estilo}>
      <Ionicons name={liked ? 'star' : 'star-outline'} size={16} color={liked ? colors.gold : colors.stone[700]} />
    </Animated.View>
  );
}

// Al abrir la hoja los comentarios entran de a uno, de arriba hacia abajo.
// Despues, uno nuevo sube solo, sin esperar a nadie
const entradaComentario = (index: number, escalonar: boolean) =>
  FadeInDown.delay(escalonar ? Math.min(index, 8) * 55 : 0)
    .springify()
    .damping(15)
    .stiffness(170);
const salidaComentario = FadeOutLeft.duration(200);
const reacomodo = LinearTransition.springify().damping(18);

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
  const sheet = useBottomSheet(0.75);
  const { sheetHeight, backdropStyle, sheetStyle, close: handleClose } = sheet;
  // En Android la hoja sube sobre el teclado y se achica para seguir entrando
  const altoTeclado = useAltoTeclado();
  const altoVisible = altoTeclado ? Math.min(sheetHeight, windowHeight - altoTeclado - 48) : sheetHeight;

  const [draft, setDraft] = useState('');

  // Lo escrito no se pierde sin preguntar: ni con la X, ni tocando afuera, ni
  // arrastrando la hoja, ni con el atras del sistema
  const sucio = draft.trim() !== '';
  const permitirSalida = useConfirmarSalida(sucio, 'Tu comentario todavía no se publicó.');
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
      'Tu comentario todavía no se publicó.',
    );
  };

  const dragGesture = sheet.drag(intentarCerrar);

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
      const destino = { texto: text, respuestaA: replyingTo?.targetId, padre: replyingTo?.parentId };
      const resultado = await intentar(() => api.enviar.mutateAsync(destino));
      if (!resultado.ok) {
        // Lo escrito no se pierde: el motivo va arriba del campo (por ejemplo, un telefono)
        setError(mensajeDeError(resultado.error, 'No pudimos comentar. Intentá de nuevo.'));
        haptics.error();
        return;
      }
      setDelta((value) => value + 1);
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
    alerta('Borrar comentario', `No se puede deshacer.${extraReplies}`, [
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
                onError: (cause) => alerta('No se pudo borrar', cause.message),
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
    ], { icono: 'trash-outline' });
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
    const resultado = await intentar(() => api.cargarRespuestas(item.id));
    setLoadingReplies(null);
    if (!resultado.ok) {
      alerta('No pudimos cargar las respuestas', mensajeDeError(resultado.error, 'Intentá de nuevo.'));
    }
  };

  // El escalonado es solo para la primera tanda: lo que llega despues entra al toque
  const [escalonar, setEscalonar] = useState(true);
  const hayItems = items.length > 0;
  useEffect(() => {
    if (!hayItems || !escalonar) return undefined;
    const timer = setTimeout(() => setEscalonar(false), 700);
    return () => clearTimeout(timer);
  }, [escalonar, hayItems]);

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
        <EstrellaComentario liked={item.liked} />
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
    return items.map((item, index) => (
      <Animated.View
        key={item.id}
        entering={entradaComentario(index, escalonar)}
        exiting={salidaComentario}
        layout={reacomodo}
        className="gap-3">
        {renderItem(item, 36)}
        {(item.replies.length > 0 || item.repliesTotal > item.replies.length) && (
          <Animated.View layout={reacomodo} className="ml-11 gap-3 border-l border-sand-300 pl-3">
            {item.replies.map((reply, replyIndex) => (
              <Animated.View
                key={reply.id}
                entering={entradaComentario(index + replyIndex + 1, escalonar)}
                exiting={salidaComentario}
                layout={reacomodo}>
                {renderItem(reply, 28)}
              </Animated.View>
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
          </Animated.View>
        )}
      </Animated.View>
    ));
  })();

  return (
    <HojaInferior
      backdropStyle={backdropStyle}
      sheetStyle={sheetStyle}
      onCerrar={intentarCerrar}
      alto={{ height: altoVisible }} paddingBottom={altoTeclado}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <SafeAreaView edges={altoTeclado ? [] : ['bottom']} className="flex-1">
          <ManijaHoja gesture={dragGesture} />

          <TituloHoja titulo={`Comentarios · ${totalCount}`} onCerrar={intentarCerrar} etiquetaCerrar="Cerrar comentarios" />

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
    </HojaInferior>
  );
}
