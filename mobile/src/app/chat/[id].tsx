import { Ionicons } from '@expo/vector-icons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  FadeInLeft,
  FadeInRight,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { alerta } from '@/components/dialogo';
import { ErrorState } from '@/components/empty-state';
import { Image } from '@/components/image';
import { StatusBadge } from '@/components/status-badge';
import { contraparte, type Mensaje, useChat } from '@/lib/consultas';
import { haptics } from '@/lib/haptics';
import { proximoPaso, usePedidoDeConsulta } from '@/lib/pedidos';
import { colorDe } from '@/lib/publicaciones';
import { clockTime, type Message, nextStepOf, useCommissionsStore } from '@/stores/commissions-store';
import { mentionsOffPlatformPayment, useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const OFF_PLATFORM_WARNING = 'Si pagás fuera de Artística, no tenés protección ni reseña.';

// Lo que dibuja la lista, venga de la demo o de la API
type Burbuja = {
  id: string;
  tipo: 'mio' | 'otro' | 'sistema';
  texto: string;
  hora?: string;
  imagen?: string;
  // El aviso suave del Maestro: no bloquea, lo ven los dos lados (D21)
  aviso?: string | null;
  // Llego con el chat abierto: entra animado. El historial aparece quieto
  nuevo?: boolean;
};

const desdeDemo = (message: Message): Burbuja => ({
  id: message.id,
  tipo: message.from === 'me' ? 'mio' : message.from === 'them' ? 'otro' : 'sistema',
  texto: message.text,
  hora: message.from === 'system' ? undefined : clockTime(message.at),
  imagen: message.image,
});

const desdeApi = (mensaje: Mensaje): Burbuja => ({
  id: mensaje.id,
  tipo: mensaje.es_mio ? 'mio' : 'otro',
  texto: mensaje.texto,
  hora: clockTime(new Date(mensaje.created_at).getTime()),
  aviso: mensaje.aviso,
});

const PAGO_PROTEGIDO: Burbuja = {
  id: 'pago-protegido',
  tipo: 'sistema',
  texto: 'El pago va protegido por ArtísTica. Acordá todo por acá.',
};

function NotaSistema({ texto }: { texto: string }) {
  return (
    <View className="my-1 items-center px-6">
      <View className="flex-row items-center gap-1.5 rounded-full bg-sand-200 px-3 py-1.5">
        <Ionicons name="shield-checkmark-outline" size={12} color={colors.stone[900]} />
        <Text className="text-center text-meta text-stone-900">{texto}</Text>
      </View>
    </View>
  );
}

function BurbujaMensaje({ burbuja }: { burbuja: Burbuja }) {
  if (burbuja.tipo === 'sistema') return <NotaSistema texto={burbuja.texto} />;
  const mine = burbuja.tipo === 'mio';
  return (
    <Animated.View
      entering={
        burbuja.nuevo
          ? (mine ? FadeInRight : FadeInLeft).springify().damping(18).stiffness(180)
          : undefined
      }
      className={mine ? 'items-end gap-1' : 'items-start gap-1'}>
      <View
        className={
          mine
            ? 'max-w-[80%] gap-2 rounded-2xl rounded-br-md bg-accent p-3'
            : 'max-w-[80%] gap-2 rounded-2xl rounded-bl-md bg-sand-50 p-3'
        }>
        {burbuja.imagen && (
          <Pressable
            onPress={() => router.push({ pathname: '/ver-obra', params: { image: burbuja.imagen } })}
            accessibilityRole="imagebutton"
            accessibilityLabel="Ver imagen"
            className="overflow-hidden rounded-xl">
            <Image source={{ uri: burbuja.imagen }} style={{ width: 220, height: 160 }} />
          </Pressable>
        )}
        <Text className={mine ? 'text-cuerpo text-sand-50' : 'text-cuerpo text-ink'}>{burbuja.texto}</Text>
        <Text className={mine ? 'self-end text-meta text-sand-100' : 'self-end text-meta text-stone-600'}>
          {burbuja.hora}
        </Text>
      </View>
      {burbuja.aviso && (
        <View className="max-w-[85%] flex-row items-center gap-1.5 rounded-full bg-gold/20 px-3 py-1">
          <Ionicons name="alert-circle-outline" size={12} color={colors.ink[700]} />
          <Text className="text-meta text-ink">{burbuja.aviso}</Text>
        </View>
      )}
    </Animated.View>
  );
}

// Boton de actualizar el chat: gira mientras busca mensajes nuevos
function BotonActualizar({ actualizando, onPress }: { actualizando: boolean; onPress: () => void }) {
  const giro = useSharedValue(0);
  useEffect(() => {
    if (actualizando) {
      giro.value = 0;
      giro.value = withRepeat(withTiming(360, { duration: 700, easing: Easing.linear }), -1);
    } else {
      // Termina la vuelta en curso en vez de cortarla de golpe
      giro.value = withTiming(Math.ceil(giro.value / 360) * 360, { duration: 250 });
    }
  }, [actualizando, giro]);
  const estilo = useAnimatedStyle(() => ({ transform: [{ rotate: `${giro.value}deg` }] }));
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      disabled={actualizando}
      hitSlop={8}
      accessibilityLabel="Actualizar mensajes"
      className="h-9 w-9 items-center justify-center rounded-full active:bg-sand-200">
      <Animated.View style={estilo}>
        <Ionicons name="refresh" size={20} color={colors.stone[800]} />
      </Animated.View>
    </Pressable>
  );
}

const renderBurbuja = ({ item }: { item: Burbuja }) => <BurbujaMensaje burbuja={item} />;
const claveBurbuja = (burbuja: Burbuja) => burbuja.id;
const tipoBurbuja = (burbuja: Burbuja) => burbuja.tipo;
const Separador = () => <View className="h-2" />;

// Solo dibuja los mensajes que se ven. Arranca desde abajo y, si quien lee
// esta cerca del final, baja sola con cada mensaje nuevo
function ListaMensajes({ burbujas, listaRef }: { burbujas: Burbuja[]; listaRef: RefObject<FlashListRef<Burbuja> | null> }) {
  return (
    <View className="flex-1">
      <FlashList
        ref={listaRef}
        data={burbujas}
        renderItem={renderBurbuja}
        keyExtractor={claveBurbuja}
        getItemType={tipoBurbuja}
        ItemSeparatorComponent={Separador}
        maintainVisibleContentPosition={{ startRenderingFromBottom: true, autoscrollToBottomThreshold: 0.2 }}
        contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

function Cabecera({
  nombre,
  subtitulo,
  avatar,
  onPerfil,
  accion,
}: {
  nombre: string;
  subtitulo: string;
  avatar: ReactNode;
  onPerfil: () => void;
  accion?: ReactNode;
}) {
  return (
    <View className="flex-row items-center gap-3 border-b border-sand-300 px-4 py-2.5">
      <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
        <Ionicons name="chevron-back" size={24} color={colors.ink.DEFAULT} />
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onPerfil} className="flex-1 flex-row items-center gap-3">
        {avatar}
        <View className="flex-1">
          <Text className="font-semibold text-ink">{nombre}</Text>
          <Text className="text-meta text-stone-700" numberOfLines={1}>
            {subtitulo}
          </Text>
        </View>
      </Pressable>
      {accion}
    </View>
  );
}

// El encargo que salio de la conversacion, con lo que toca hacer
function AvisoEncargo({ icono, texto, mio, onPress }: { icono: ReactNode; texto: string; mio: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="mx-4 mt-3 flex-row items-center gap-3 rounded-2xl bg-sand-50 px-4 py-3">
      {icono}
      <Text
        className={mio ? 'flex-1 text-meta font-semibold text-accent-dark' : 'flex-1 text-meta text-stone-700'}
        numberOfLines={1}>
        {texto}
      </Text>
      <Text className="text-meta font-semibold text-ink">Ver encargo</Text>
      <Ionicons name="chevron-forward" size={14} color={colors.ink.DEFAULT} />
    </Pressable>
  );
}

function Aviso({ texto, error }: { texto: string; error?: boolean }) {
  return (
    <View
      className={
        error
          ? 'mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-accent/10 px-3 py-2'
          : 'mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-gold/20 px-3 py-2'
      }>
      <Ionicons name="alert-circle-outline" size={16} color={error ? colors.accent.DEFAULT : colors.ink[700]} />
      <Text className={error ? 'flex-1 text-meta text-accent-dark' : 'flex-1 text-meta text-ink'}>{texto}</Text>
    </View>
  );
}

// Campo para escribir y boton de enviar, con el aviso de pago por fuera
function Redactor({
  draft,
  onChange,
  onSend,
  enviando = false,
  error,
  maxLength,
}: {
  draft: string;
  onChange: (texto: string) => void;
  onSend: () => void;
  enviando?: boolean;
  error?: string | null;
  maxLength?: number;
}) {
  const hayTexto = draft.trim() !== '';
  return (
    <>
      {mentionsOffPlatformPayment(draft) && <Aviso texto={OFF_PLATFORM_WARNING} />}
      {error && <Aviso texto={error} error />}
      <View className="flex-row items-end gap-2 border-t border-sand-300 px-4 py-2.5">
        <TextInput
          accessibilityLabel="Mensaje"
          value={draft}
          onChangeText={onChange}
          placeholder="Escribí un mensaje"
          placeholderTextColor={colors.stone[700]}
          maxLength={maxLength}
          multiline
          className="max-h-28 flex-1 rounded-2xl bg-sand-50 px-4 py-2.5 text-cuerpo text-ink"
        />
        <Pressable
          accessibilityRole="button"
          onPress={onSend}
          disabled={!hayTexto || enviando}
          accessibilityLabel="Enviar"
          className={
            hayTexto
              ? 'h-10 w-10 items-center justify-center rounded-full bg-accent'
              : 'h-10 w-10 items-center justify-center rounded-full bg-accent/40'
          }>
          {enviando ? (
            <ActivityIndicator size="small" color={colors.sand[50]} />
          ) : (
            <Ionicons name="send" size={16} color={colors.sand[50]} />
          )}
        </Pressable>
      </View>
    </>
  );
}

// La version con los datos de prueba de la demo
function ChatDemo({ id }: { id: string }) {
  const conversation = useCommissionsStore((state) => state.conversations.find((item) => item.id === id));
  const commission = useCommissionsStore((state) =>
    state.commissions.find((item) => item.id === conversation?.commissionId),
  );
  const sendMessage = useCommissionsStore((state) => state.sendMessage);
  const markConversationRead = useCommissionsStore((state) => state.markConversationRead);
  const [draft, setDraft] = useState('');
  const listaRef = useRef<FlashListRef<Burbuja>>(null);
  // Lo que ya estaba al abrir no se anima; lo que se manda despues si
  const [iniciales] = useState(() => new Set(conversation?.messages.map((m) => m.id) ?? []));
  const burbujas = useMemo(
    () => conversation?.messages.map((m) => ({ ...desdeDemo(m), nuevo: !iniciales.has(m.id) })) ?? [],
    [conversation?.messages, iniciales],
  );

  const messageCount = conversation?.messages.length ?? 0;
  useEffect(() => {
    // Lo que llega con el chat abierto tambien queda leido
    markConversationRead(id);
  }, [id, messageCount, markConversationRead]);

  if (!conversation) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-sand-100">
        <Text className="text-cuerpo text-stone-700">Esta conversación ya no existe.</Text>
      </SafeAreaView>
    );
  }

  const step = commission ? nextStepOf(commission) : null;
  const { counterpart } = conversation;

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    sendMessage(conversation.id, text);
    setDraft('');
    // Lo propio siempre se ve, aunque se estuviera leyendo mas arriba
    requestAnimationFrame(() => listaRef.current?.scrollToEnd({ animated: true }));
  };

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView edges={['top', 'bottom']} className="flex-1">
        <Cabecera
          nombre={counterpart.name}
          subtitulo={commission ? commission.title : 'Mensaje directo entre artistas'}
          avatar={<Avatar initial={counterpart.initial} color={counterpart.color} size={38} />}
          onPerfil={() =>
            router.push({
              pathname: '/artista/[id]',
              params: { id: counterpart.name, name: counterpart.name, color: counterpart.color },
            })
          }
        />
        {commission && step && (
          <AvisoEncargo
            icono={<StatusBadge status={commission.status} />}
            texto={step.text}
            mio={step.mine}
            onPress={() => router.push({ pathname: '/comision/[id]', params: { id: commission.id } })}
          />
        )}
        <KeyboardAvoidingView className="flex-1" behavior="padding">
          <ListaMensajes burbujas={burbujas} listaRef={listaRef} />
          <Redactor draft={draft} onChange={setDraft} onSend={send} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const ESTADO_CONSULTA = {
  abierta: 'Consulta abierta',
  cotizada: 'Cotizada: revisá el encargo',
  convertida: 'Encargo en curso',
  descartada: 'Consulta descartada',
} as const;

// El chat de una consulta con los datos de la API. `id` es el de la consulta
function ChatApi({ id }: { id: string }) {
  const { consulta, mensajes, cargando, error, reintentar, enviar, descartar, actualizar, actualizando } = useChat(id);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const listaRef = useRef<FlashListRef<Burbuja>>(null);
  // Lo que ya estaba al abrir el chat no se anima; lo que llega despues si.
  // Unos segundos de margen por si el reloj del telefono va adelantado
  const [abiertoEn] = useState(() => Date.now() - 3000);
  const burbujas = useMemo(
    () => [
      PAGO_PROTEGIDO,
      ...mensajes.map((m) => ({ ...desdeApi(m), nuevo: new Date(m.created_at).getTime() > abiertoEn })),
    ],
    [mensajes, abiertoEn],
  );
  const datos = consulta.data;
  const otro = datos ? contraparte(datos) : null;
  const cerrada = datos?.estado === 'descartada';
  // El encargo que nacio de esta consulta, si ya hay cotizacion
  const pedido = usePedidoDeConsulta(id, Boolean(datos && datos.estado !== 'abierta'));
  const paso = pedido.data ? proximoPaso(pedido.data) : null;

  const send = async () => {
    const text = draft.trim();
    if (!text || enviar.isPending) return;
    setSendError(null);
    try {
      await enviar.mutateAsync(text);
      setDraft('');
      requestAnimationFrame(() => listaRef.current?.scrollToEnd({ animated: true }));
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : 'No se pudo enviar. Intentá de nuevo.');
    }
  };

  const confirmarDescarte = () =>
    alerta('Descartar consulta', 'La conversación queda cerrada. Si cambian de idea, pueden abrir otra.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: () =>
          descartar.mutate(undefined, {
            onError: (cause) => alerta('No se pudo descartar', cause.message),
          }),
      },
    ]);

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView edges={['top', 'bottom']} className="flex-1">
        <Cabecera
          nombre={otro?.nombre ?? ' '}
          subtitulo={datos ? ESTADO_CONSULTA[datos.estado] : ' '}
          avatar={
            <Avatar
              initial={(otro?.nombre ?? '?').charAt(0).toUpperCase()}
              color={otro ? colorDe(otro.handle) : 'taupe'}
              size={38}
              uri={otro?.foto_url}
            />
          }
          onPerfil={() => otro?.es_artista && router.push({ pathname: '/artista/[id]', params: { id: otro.handle } })}
          accion={
            <View className="flex-row items-center gap-1">
              <BotonActualizar actualizando={actualizando} onPress={actualizar} />
              {datos?.estado === 'abierta' && (
                <Pressable
                  accessibilityRole="button"
                  onPress={confirmarDescarte}
                  hitSlop={8}
                  accessibilityLabel="Descartar consulta"
                  className="h-9 w-9 items-center justify-center rounded-full active:bg-sand-200">
                  <Ionicons name="close-circle-outline" size={22} color={colors.stone[800]} />
                </Pressable>
              )}
            </View>
          }
        />
        {pedido.data && paso && (
          <AvisoEncargo
            icono={<Ionicons name="document-text-outline" size={16} color={colors.accent.DEFAULT} />}
            texto={paso.texto}
            mio={paso.mio}
            onPress={() => router.push({ pathname: '/comision/[id]', params: { id: pedido.data!.id } })}
          />
        )}
        {datos?.estado === 'abierta' && datos.soy === 'artista' && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/cotizar', params: { consultaId: id } })}
            className="mx-4 mt-3 flex-row items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3">
            <Ionicons name="pricetag-outline" size={16} color={colors.sand[50]} />
            <Text className="text-cuerpo font-semibold text-sand-50">Enviar cotización</Text>
          </Pressable>
        )}

        <KeyboardAvoidingView className="flex-1" behavior="padding">
          {cargando ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color={colors.accent.DEFAULT} />
            </View>
          ) : error ? (
            <View className="flex-1 justify-center px-5">
              <ErrorState onRetry={reintentar} error={error} />
            </View>
          ) : (
            <ListaMensajes burbujas={burbujas} listaRef={listaRef} />
          )}

          {cerrada ? (
            <View className="items-center border-t border-sand-300 px-4 py-4">
              <Text className="text-cuerpo text-stone-700">Esta consulta está descartada.</Text>
            </View>
          ) : (
            <Redactor
              draft={draft}
              onChange={(text) => {
                setDraft(text);
                setSendError(null);
              }}
              onSend={send}
              enviando={enviar.isPending}
              error={sendError}
              maxLength={2000}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  return isDemo ? <ChatDemo id={id} /> : <ChatApi id={id} />;
}
