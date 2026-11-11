import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Image } from '@/components/image';
import { ErrorState } from '@/components/empty-state';
import { StatusBadge } from '@/components/status-badge';
import { contraparte, type Mensaje as MensajeApi, useChat } from '@/lib/consultas';
import { proximoPaso, usePedidoDeConsulta } from '@/lib/pedidos';
import { colorDe } from '@/lib/publicaciones';
import { clockTime, type Message, nextStepOf, useCommissionsStore } from '@/stores/commissions-store';
import { mentionsOffPlatformPayment, useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const OFF_PLATFORM_WARNING = 'Si pagás fuera de Artística, no tenés protección ni reseña.';

function Bubble({ message }: { message: Message }) {
  if (message.from === 'system') {
    return (
      <View className="my-1 items-center px-6">
        <View className="flex-row items-center gap-1.5 rounded-full bg-sand-200 px-3 py-1.5">
          <Ionicons name="shield-checkmark-outline" size={12} color={colors.stone[900]} />
          <Text className="text-center text-xs text-stone-900">{message.text}</Text>
        </View>
      </View>
    );
  }

  const mine = message.from === 'me';
  return (
    <View className={mine ? 'items-end' : 'items-start'}>
      <View
        className={
          mine
            ? 'max-w-[80%] gap-2 rounded-2xl rounded-br-md bg-accent p-3'
            : 'max-w-[80%] gap-2 rounded-2xl rounded-bl-md bg-sand-50 p-3'
        }>
        {message.image && (
          <Pressable
            onPress={() => router.push({ pathname: '/ver-obra', params: { image: message.image } })}
            accessibilityRole="imagebutton"
            accessibilityLabel="Ver imagen"
            className="overflow-hidden rounded-xl">
            <Image source={{ uri: message.image }} style={{ width: 220, height: 160 }} />
          </Pressable>
        )}
        <Text className={mine ? 'text-sm text-sand-50' : 'text-sm text-ink'}>{message.text}</Text>
        <Text className={mine ? 'self-end text-[10px] text-sand-100' : 'self-end text-[10px] text-stone-600'}>
          {clockTime(message.at)}
        </Text>
      </View>
    </View>
  );
}

// La version con los datos de prueba de la demo
function ChatDemo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversation = useCommissionsStore((state) => state.conversations.find((item) => item.id === id));
  const commission = useCommissionsStore((state) =>
    state.commissions.find((item) => item.id === conversation?.commissionId),
  );
  const sendMessage = useCommissionsStore((state) => state.sendMessage);
  const markConversationRead = useCommissionsStore((state) => state.markConversationRead);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  const messageCount = conversation?.messages.length ?? 0;
  useEffect(() => {
    // Lo que llega con el chat abierto tambien queda leido
    markConversationRead(id);
  }, [id, messageCount, markConversationRead]);

  if (!conversation) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-sand-100">
        <Text className="text-sm text-stone-700">Esta conversación ya no existe.</Text>
      </SafeAreaView>
    );
  }

  const showWarning = mentionsOffPlatformPayment(draft);
  const step = commission ? nextStepOf(commission) : null;

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    sendMessage(conversation.id, text);
    setDraft('');
  };

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView edges={['top', 'bottom']} className="flex-1">
        <View className="flex-row items-center gap-3 border-b border-sand-300 px-4 py-2.5">
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={24} color={colors.ink.DEFAULT} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: '/artista/[id]',
                params: {
                  id: conversation.counterpart.name,
                  name: conversation.counterpart.name,
                  color: conversation.counterpart.color,
                },
              })
            }
            className="flex-1 flex-row items-center gap-3">
            <Avatar initial={conversation.counterpart.initial} color={conversation.counterpart.color} size={38} />
            <View className="flex-1">
              <Text className="font-semibold text-ink">{conversation.counterpart.name}</Text>
              <Text className="text-xs text-stone-700" numberOfLines={1}>
                {commission ? commission.title : 'Mensaje directo entre artistas'}
              </Text>
            </View>
          </Pressable>
        </View>

        {commission && step && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/comision/[id]', params: { id: commission.id } })}
            className="mx-4 mt-3 flex-row items-center gap-3 rounded-2xl bg-sand-50 px-4 py-3">
            <StatusBadge status={commission.status} />
            <Text
              className={step.mine ? 'flex-1 text-xs font-semibold text-accent-dark' : 'flex-1 text-xs text-stone-700'}
              numberOfLines={1}>
              {step.text}
            </Text>
            <Text className="text-xs font-semibold text-ink">Ver encargo</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.ink.DEFAULT} />
          </Pressable>
        )}

        <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scrollRef}
            className="flex-1"
            contentContainerClassName="gap-2 px-4 py-4"
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            keyboardShouldPersistTaps="handled">
            {conversation.messages.map((message) => (
              <Bubble key={message.id} message={message} />
            ))}
          </ScrollView>

          {showWarning && (
            <View className="mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-gold/20 px-3 py-2">
              <Ionicons name="alert-circle-outline" size={16} color={colors.ink[700]} />
              <Text className="flex-1 text-xs text-ink">{OFF_PLATFORM_WARNING}</Text>
            </View>
          )}

          <View className="flex-row items-end gap-2 border-t border-sand-300 px-4 py-2.5">
            <TextInput
              accessibilityLabel="Mensaje"
              value={draft}
              onChangeText={setDraft}
              placeholder="Escribí un mensaje"
              placeholderTextColor={colors.stone[700]}
              multiline
              className="max-h-28 flex-1 rounded-2xl bg-sand-50 px-4 py-2.5 text-sm text-ink"
            />
            <Pressable
              accessibilityRole="button"
              onPress={send}
              disabled={!draft.trim()}
              accessibilityLabel="Enviar"
              className={
                draft.trim()
                  ? 'h-10 w-10 items-center justify-center rounded-full bg-accent'
                  : 'h-10 w-10 items-center justify-center rounded-full bg-accent/40'
              }>
              <Ionicons name="send" size={16} color={colors.sand[50]} />
            </Pressable>
          </View>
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

function hora(fecha: string) {
  return clockTime(new Date(fecha).getTime());
}

function BurbujaApi({ mensaje }: { mensaje: MensajeApi }) {
  const mine = mensaje.es_mio;
  return (
    <View className={mine ? 'items-end gap-1' : 'items-start gap-1'}>
      <View
        className={
          mine
            ? 'max-w-[80%] gap-2 rounded-2xl rounded-br-md bg-accent p-3'
            : 'max-w-[80%] gap-2 rounded-2xl rounded-bl-md bg-sand-50 p-3'
        }>
        <Text className={mine ? 'text-sm text-sand-50' : 'text-sm text-ink'}>{mensaje.texto}</Text>
        <Text className={mine ? 'self-end text-[10px] text-sand-100' : 'self-end text-[10px] text-stone-600'}>
          {hora(mensaje.created_at)}
        </Text>
      </View>
      {/* El aviso suave del Maestro: no bloquea, lo ven los dos lados (D21) */}
      {mensaje.aviso && (
        <View className="max-w-[85%] flex-row items-center gap-1.5 rounded-full bg-gold/20 px-3 py-1">
          <Ionicons name="alert-circle-outline" size={12} color={colors.ink[700]} />
          <Text className="text-[11px] text-ink">{mensaje.aviso}</Text>
        </View>
      )}
    </View>
  );
}

// El chat de una consulta con los datos de la API. `id` es el de la consulta
function ChatApi({ id }: { id: string }) {
  const { consulta, mensajes, cargando, error, reintentar, enviar, descartar } = useChat(id);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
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
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : 'No se pudo enviar. Intentá de nuevo.');
    }
  };

  const confirmarDescarte = () =>
    Alert.alert('Descartar consulta', 'La conversación queda cerrada. Si cambian de idea, pueden abrir otra.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: () =>
          descartar.mutate(undefined, {
            onError: (cause) => Alert.alert('No se pudo descartar', cause.message),
          }),
      },
    ]);

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView edges={['top', 'bottom']} className="flex-1">
        <View className="flex-row items-center gap-3 border-b border-sand-300 px-4 py-2.5">
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={24} color={colors.ink.DEFAULT} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => otro?.es_artista && router.push({ pathname: '/artista/[id]', params: { id: otro.handle } })}
            className="flex-1 flex-row items-center gap-3">
            <Avatar
              initial={(otro?.nombre ?? '?').charAt(0).toUpperCase()}
              color={otro ? colorDe(otro.handle) : 'taupe'}
              size={38}
            />
            <View className="flex-1">
              <Text className="font-semibold text-ink">{otro?.nombre ?? ' '}</Text>
              <Text className="text-xs text-stone-700" numberOfLines={1}>
                {datos ? ESTADO_CONSULTA[datos.estado] : ' '}
              </Text>
            </View>
          </Pressable>
          {datos?.estado === 'abierta' && (
            <Pressable
              accessibilityRole="button"
              onPress={confirmarDescarte}
              hitSlop={8}
              accessibilityLabel="Descartar consulta">
              <Ionicons name="close-circle-outline" size={22} color={colors.stone[800]} />
            </Pressable>
          )}
        </View>

        {pedido.data && paso && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/comision/[id]', params: { id: pedido.data!.id } })}
            className="mx-4 mt-3 flex-row items-center gap-3 rounded-2xl bg-sand-50 px-4 py-3">
            <Ionicons name="document-text-outline" size={16} color={colors.accent.DEFAULT} />
            <Text
              className={paso.mio ? 'flex-1 text-xs font-semibold text-accent-dark' : 'flex-1 text-xs text-stone-700'}
              numberOfLines={1}>
              {paso.texto}
            </Text>
            <Text className="text-xs font-semibold text-ink">Ver encargo</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.ink.DEFAULT} />
          </Pressable>
        )}
        {datos?.estado === 'abierta' && datos.soy === 'artista' && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/cotizar', params: { consultaId: id } })}
            className="mx-4 mt-3 flex-row items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3">
            <Ionicons name="pricetag-outline" size={16} color={colors.sand[50]} />
            <Text className="text-sm font-semibold text-sand-50">Enviar cotización</Text>
          </Pressable>
        )}

        <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {cargando ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color={colors.accent.DEFAULT} />
            </View>
          ) : error ? (
            <View className="flex-1 justify-center px-5">
              <ErrorState onRetry={reintentar} error={error} />
            </View>
          ) : (
            <ScrollView
              ref={scrollRef}
              className="flex-1"
              contentContainerClassName="gap-2 px-4 py-4"
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
              keyboardShouldPersistTaps="handled">
              <View className="my-1 items-center px-6">
                <View className="flex-row items-center gap-1.5 rounded-full bg-sand-200 px-3 py-1.5">
                  <Ionicons name="shield-checkmark-outline" size={12} color={colors.stone[900]} />
                  <Text className="text-center text-xs text-stone-900">
                    El pago va protegido por ArtísTica. Acordá todo por acá.
                  </Text>
                </View>
              </View>
              {mensajes.map((mensaje) => (
                <BurbujaApi key={mensaje.id} mensaje={mensaje} />
              ))}
            </ScrollView>
          )}

          {mentionsOffPlatformPayment(draft) && (
            <View className="mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-gold/20 px-3 py-2">
              <Ionicons name="alert-circle-outline" size={16} color={colors.ink[700]} />
              <Text className="flex-1 text-xs text-ink">{OFF_PLATFORM_WARNING}</Text>
            </View>
          )}
          {sendError && (
            <View className="mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-accent/10 px-3 py-2">
              <Ionicons name="alert-circle-outline" size={16} color={colors.accent.DEFAULT} />
              <Text className="flex-1 text-xs text-accent-dark">{sendError}</Text>
            </View>
          )}

          {cerrada ? (
            <View className="items-center border-t border-sand-300 px-4 py-4">
              <Text className="text-sm text-stone-700">Esta consulta está descartada.</Text>
            </View>
          ) : (
            <View className="flex-row items-end gap-2 border-t border-sand-300 px-4 py-2.5">
              <TextInput
                accessibilityLabel="Mensaje"
                value={draft}
                onChangeText={(text) => {
                  setDraft(text);
                  setSendError(null);
                }}
                placeholder="Escribí un mensaje"
                placeholderTextColor={colors.stone[700]}
                maxLength={2000}
                multiline
                className="max-h-28 flex-1 rounded-2xl bg-sand-50 px-4 py-2.5 text-sm text-ink"
              />
              <Pressable
                accessibilityRole="button"
                onPress={send}
                disabled={!draft.trim() || enviar.isPending}
                accessibilityLabel="Enviar"
                className={
                  draft.trim()
                    ? 'h-10 w-10 items-center justify-center rounded-full bg-accent'
                    : 'h-10 w-10 items-center justify-center rounded-full bg-accent/40'
                }>
                {enviar.isPending ? (
                  <ActivityIndicator size="small" color={colors.sand[50]} />
                ) : (
                  <Ionicons name="send" size={16} color={colors.sand[50]} />
                )}
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  return isDemo ? <ChatDemo /> : <ChatApi id={id} />;
}
