import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle } from 'react-native-reanimated';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { EmptyState as EstadoVacio, ErrorState } from '@/components/empty-state';
import { HeaderBackdrop } from '@/components/floating-header';
import { Avatar } from '@/components/avatar';
import { StatusBadge } from '@/components/status-badge';
import {
  type AppNotification,
  formatColones,
  nextStepOf,
  relativeTime,
  useCommissionsStore,
} from '@/stores/commissions-store';
import { colones } from '@/lib/artistas';
import { contraparte, type Consulta, useBandeja, useNoLeidos } from '@/lib/consultas';
import { type Avisos, useAvisos } from '@/lib/avisos';
import { proximoPaso, usePedidos } from '@/lib/pedidos';
import { colorDe } from '@/lib/publicaciones';
import { haceCuanto } from '@/lib/tiempo';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

type Tab = 'chats' | 'comisiones' | 'notificaciones';

function openNotification(item: AppNotification) {
  useCommissionsStore.getState().markNotificationRead(item.id);
  const target = item.target;
  switch (target.kind) {
    case 'commission':
      router.push({ pathname: '/comision/[id]', params: { id: target.id } });
      return;
    case 'artist':
      router.push({
        pathname: '/artista/[id]',
        params: { id: target.party.name, name: target.party.name, color: target.party.color },
      });
      return;
    case 'profile':
      router.navigate('/profile');
      return;
    case 'comments':
      router.push('/comments');
  }
}

// El mismo estado vacio que el resto de la app
function EmptyState({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return <EstadoVacio icon={icon} title={text} />;
}

const ESTADO_CONSULTA: Record<Consulta['estado'], string> = {
  abierta: 'Consulta',
  cotizada: 'Cotizada',
  convertida: 'Encargo',
  descartada: 'Descartada',
};

// La bandeja de la API (GET /consultas), ordenada por el ultimo mensaje
function ChatsApi({ matches }: { matches: (...texts: string[]) => boolean }) {
  const bandeja = useBandeja(true);
  const consultas = (bandeja.data?.pages.flatMap((page) => page.items) ?? []).filter((c) =>
    matches(contraparte(c).nombre, c.ultimo_mensaje?.texto ?? ''),
  );

  if (bandeja.isPending) {
    return (
      <View className="items-center py-12">
        <ActivityIndicator color={colors.sand[50]} />
      </View>
    );
  }
  if (bandeja.isError) {
    return <ErrorState onRetry={() => bandeja.refetch()} />;
  }
  if (consultas.length === 0) {
    return (
      <EmptyState icon="chatbubbles-outline" text="Tus conversaciones aparecen acá cuando consultás a un artista." />
    );
  }
  return (
    <View className="rounded-2xl bg-sand-50 px-4" style={NOTE_SHADOW}>
      {consultas.map((consulta, index) => {
        const otro = contraparte(consulta);
        const last = consulta.ultimo_mensaje;
        const unread = consulta.no_leidos > 0;
        return (
          <Pressable
            accessibilityRole="button"
            key={consulta.id}
            onPress={() => router.push({ pathname: '/chat/[id]', params: { id: consulta.id } })}
            className={
              index < consultas.length - 1
                ? 'flex-row items-center gap-3 border-b border-sand-300 py-3'
                : 'flex-row items-center gap-3 py-3'
            }>
            <Avatar initial={otro.nombre.charAt(0).toUpperCase()} color={colorDe(otro.handle)} uri={otro.foto_url} />
            <View className="flex-1 gap-1">
              <View className="flex-row items-center gap-2">
                <Text className="font-semibold text-ink">{otro.nombre}</Text>
                <Text className="text-meta font-semibold uppercase text-stone-700">
                  {ESTADO_CONSULTA[consulta.estado]}
                </Text>
              </View>
              <Text className={unread ? 'text-cuerpo font-semibold text-ink' : 'text-cuerpo text-stone-700'} numberOfLines={1}>
                {last ? `${last.es_mio ? 'Vos: ' : ''}${last.texto}` : ''}
              </Text>
            </View>
            <View className="items-end gap-1.5">
              <Text className="text-meta text-stone-600">{haceCuanto(consulta.ultimo_mensaje_at)}</Text>
              {unread && (
                <View className="min-w-5 items-center rounded-full bg-accent px-1.5">
                  <Text className="text-meta font-semibold text-sand-50">{consulta.no_leidos}</Text>
                </View>
              )}
            </View>
          </Pressable>
        );
      })}
      {bandeja.hasNextPage && (
        <Pressable accessibilityRole="button" onPress={() => bandeja.fetchNextPage()} className="items-center py-3">
          <Text className="text-cuerpo font-semibold text-stone-700">
            {bandeja.isFetchingNextPage ? 'Cargando…' : 'Ver más conversaciones'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// Los pedidos de la API (GET /pedidos), del mas nuevo al mas viejo
function ComisionesApi({ matches }: { matches: (...texts: string[]) => boolean }) {
  const pedidos = usePedidos(true);
  const lista = (pedidos.data?.pages.flatMap((page) => page.items) ?? []).filter((p) =>
    matches(p.soy === 'cliente' ? p.artista.nombre : p.cliente.nombre, p.descripcion),
  );

  if (pedidos.isPending) {
    return (
      <View className="items-center py-12">
        <ActivityIndicator color={colors.sand[50]} />
      </View>
    );
  }
  if (pedidos.isError) {
    return <ErrorState onRetry={() => pedidos.refetch()} />;
  }
  if (lista.length === 0) {
    return <EmptyState icon="document-text-outline" text="Tus encargos aparecen acá cuando un artista te cotiza." />;
  }
  return (
    <View className="gap-3">
      {lista.map((pedido) => {
        const otro = pedido.soy === 'cliente' ? pedido.artista : pedido.cliente;
        const paso = proximoPaso(pedido);
        return (
          <Pressable
            accessibilityRole="button"
            key={pedido.id}
            onPress={() => router.push({ pathname: '/comision/[id]', params: { id: pedido.id } })}
            className="gap-2 rounded-2xl bg-sand-50 p-4 active:bg-sand-200"
            style={NOTE_SHADOW}>
            <View className="flex-row items-center gap-3">
              <Avatar initial={otro.nombre.charAt(0).toUpperCase()} color={colorDe(otro.handle)} uri={otro.foto_url} />
              <View className="flex-1">
                <Text className="text-meta text-stone-700">
                  {pedido.soy === 'cliente' ? `Pedido a ${otro.nombre}` : `Encargo de ${otro.nombre}`}
                </Text>
                <Text className="font-semibold text-ink" numberOfLines={1}>
                  {pedido.descripcion}
                </Text>
              </View>
            </View>
            <View className="flex-row items-center justify-between">
              <Text
                className={paso.mio ? 'flex-1 text-meta font-semibold text-accent-dark' : 'flex-1 text-meta text-stone-700'}
                numberOfLines={1}>
                {paso.texto}
              </Text>
              <Text className="text-meta font-semibold text-ink">{colones(pedido.monto_total)}</Text>
            </View>
          </Pressable>
        );
      })}
      {pedidos.hasNextPage && (
        <Pressable accessibilityRole="button" onPress={() => pedidos.fetchNextPage()} className="items-center py-3">
          <Text className="text-cuerpo font-semibold text-sand-50">
            {pedidos.isFetchingNextPage ? 'Cargando…' : 'Ver más encargos'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function NotisApi({ estado }: { estado: Avisos }) {
  const avisos = estado.lista;
  if (estado.error) return <ErrorState onRetry={estado.reintentar} />;
  if (estado.cargando) {
    return (
      <View className="items-center py-12">
        <ActivityIndicator color={colors.sand[50]} />
      </View>
    );
  }
  if (avisos.length === 0) {
    return (
      <EmptyState icon="notifications-outline" text="Estás al día: no hay mensajes sin leer ni encargos esperándote." />
    );
  }
  return (
    <View className="rounded-2xl bg-sand-50 px-4" style={NOTE_SHADOW}>
      {avisos.map((aviso, index) => (
        <Pressable
          accessibilityRole="button"
          key={aviso.id}
          onPress={aviso.ir}
          className={
            index < avisos.length - 1
              ? 'flex-row items-center gap-3 border-b border-sand-300 py-3'
              : 'flex-row items-center gap-3 py-3'
          }>
          <Avatar initial={aviso.quien.charAt(0).toUpperCase()} color={colorDe(aviso.handle)} />
          <View className="flex-1">
            <Text className="text-cuerpo text-ink">
              <Text className="font-semibold">{aviso.quien}</Text>
              {aviso.id.startsWith('chat-') ? ` ${aviso.texto}` : `: ${aviso.texto}`}
            </Text>
            <Text className="text-meta text-stone-600">{haceCuanto(aviso.cuando)}</Text>
          </View>
          <Ionicons name={aviso.icono} size={18} color={colors.accent.DEFAULT} />
        </Pressable>
      ))}
    </View>
  );
}

export default function MensajesScreen() {
  const { scrollY, onScroll } = useCorkScroll();
  // Alto real del encabezado flotante: cambia al abrir la busqueda.
  const [headerHeight, setHeaderHeight] = useState(0);
  // El titulo pasa a crema cuando aparece el fondo oscuro.
  const titleStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      Math.min(Math.max(scrollY.value / 24, 0), 1),
      [0, 1],
      [colors.ink.DEFAULT, colors.sand[50]],
    ),
  }));
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const tab: Tab = tabParam === 'chats' || tabParam === 'notificaciones' ? tabParam : 'comisiones';
  const setTab = (next: Tab) => router.setParams({ tab: next });
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');

  const conversations = useCommissionsStore((state) => state.conversations);
  const commissions = useCommissionsStore((state) => state.commissions);
  const notifications = useCommissionsStore((state) => state.notifications);

  const normalizedQuery = query.trim().toLowerCase();
  const matches = (...texts: string[]) =>
    normalizedQuery === '' || texts.some((text) => text.toLowerCase().includes(normalizedQuery));

  const chatList = [...conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((chat) => matches(chat.counterpart.name, chat.messages.at(-1)?.text ?? ''));
  const commissionList = [...commissions]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((item) => matches(item.counterpart.name, item.title));
  const notificationList = notifications.filter((item) => matches(item.who.name, item.text));

  // Con una cuenta real, los chats salen de la API; comisiones y notis siguen con la demo
  const isDemo = useProfileStore((state) => state.isDemo);
  const noLeidos = useNoLeidos(!isDemo);
  const unreadChats = isDemo ? conversations.filter((chat) => chat.unread > 0).length : (noLeidos.data?.consultas ?? 0);
  const pedidosApi = usePedidos(!isDemo);
  const pendingCommissions = isDemo
    ? commissions.filter((item) => nextStepOf(item).mine).length
    : (pedidosApi.data?.pages.flatMap((page) => page.items) ?? []).filter((p) => proximoPaso(p).mio).length;
  const avisos = useAvisos(!isDemo);
  const queryClient = useQueryClient();
  const [refrescando, setRefrescando] = useState(false);
  const refrescar = async () => {
    setRefrescando(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['consultas'] }),
      queryClient.invalidateQueries({ queryKey: ['pedidos'] }),
    ]);
    setRefrescando(false);
  };
  const unreadNotifications = isDemo ? notifications.filter((item) => !item.read).length : avisos.lista.length;

  const toggleSearch = () => {
    setSearching((value) => !value);
    setQuery('');
  };

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'chats', label: 'Chats', count: unreadChats },
    { id: 'comisiones', label: 'Comisiones', count: pendingCommissions },
    { id: 'notificaciones', label: 'Notis', count: unreadNotifications },
  ];

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingTop: headerHeight }}
        contentContainerClassName="px-5 pb-32"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          isDemo ? undefined : (
            <RefreshControl
              refreshing={refrescando}
              onRefresh={refrescar}
              progressViewOffset={headerHeight}
              tintColor={colors.sand[50]}
              colors={[colors.accent.DEFAULT]}
            />
          )
        }>
        {tab === 'chats' && !isDemo && <ChatsApi matches={matches} />}

        {tab === 'chats' &&
          isDemo &&
          (chatList.length === 0 ? (
            <EmptyState
              icon="chatbubbles-outline"
              text={
                normalizedQuery
                  ? 'No hay chats con esa búsqueda.'
                  : 'Tus conversaciones aparecen acá cuando consultás a un artista.'
              }
            />
          ) : (
            <View className="rounded-2xl bg-sand-50 px-4" style={NOTE_SHADOW}>
              {chatList.map((chat, index) => {
                const commission = commissions.find((item) => item.id === chat.commissionId);
                const last = chat.messages.at(-1);
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={chat.id}
                    onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
                    className={
                      index < chatList.length - 1
                        ? 'flex-row items-center gap-3 border-b border-sand-300 py-3'
                        : 'flex-row items-center gap-3 py-3'
                    }>
                    <Avatar initial={chat.counterpart.initial} color={chat.counterpart.color} />
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <Text className="font-semibold text-ink">{chat.counterpart.name}</Text>
                        {commission ? (
                          <StatusBadge status={commission.status} />
                        ) : (
                          <Text className="text-meta font-semibold uppercase text-stone-700">Entre artistas</Text>
                        )}
                      </View>
                      <Text
                        className={chat.unread > 0 ? 'text-cuerpo font-semibold text-ink' : 'text-cuerpo text-stone-700'}
                        numberOfLines={1}>
                        {last ? `${last.from === 'me' ? 'Vos: ' : ''}${last.text}` : ''}
                      </Text>
                    </View>
                    <View className="items-end gap-1.5">
                      <Text className="text-meta text-stone-600">{relativeTime(chat.updatedAt)}</Text>
                      {chat.unread > 0 && <View className="h-2.5 w-2.5 rounded-full bg-accent" />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}

        {tab === 'comisiones' && !isDemo && <ComisionesApi matches={matches} />}

        {tab === 'comisiones' &&
          isDemo &&
          (commissionList.length === 0 ? (
            <EmptyState
              icon="document-text-outline"
              text={
                normalizedQuery
                  ? 'No hay comisiones con esa búsqueda.'
                  : 'Cuando pidas o recibas un encargo, lo seguís desde acá.'
              }
            />
          ) : (
            commissionList.map((item) => {
              const step = nextStepOf(item);
              return (
                <Pressable
                  accessibilityRole="button"
                  key={item.id}
                  onPress={() => router.push({ pathname: '/comision/[id]', params: { id: item.id } })}
                  className="mb-3 gap-2 rounded-2xl bg-sand-50 p-4"
                  style={NOTE_SHADOW}>
                  <View className="flex-row items-center gap-3">
                    <Avatar initial={item.counterpart.initial} color={item.counterpart.color} size={36} />
                    <View className="flex-1">
                      <Text className="text-meta text-stone-700">
                        {item.myRole === 'cliente'
                          ? `Pedido a ${item.counterpart.name}`
                          : `Encargo de ${item.counterpart.name}`}
                      </Text>
                      <Text className="font-semibold text-ink" numberOfLines={1}>
                        {item.title}
                      </Text>
                    </View>
                    <StatusBadge status={item.status} />
                  </View>
                  <View className="flex-row items-center justify-between">
                    <Text
                      className={step.mine ? 'text-meta font-semibold text-accent-dark' : 'text-meta text-stone-700'}
                      numberOfLines={1}>
                      {step.text}
                    </Text>
                    {item.quote && (
                      <Text className="text-meta font-semibold text-ink">{formatColones(item.quote.price)}</Text>
                    )}
                  </View>
                </Pressable>
              );
            })
          ))}

        {tab === 'notificaciones' && !isDemo && <NotisApi estado={avisos} />}

        {tab === 'notificaciones' &&
          isDemo &&
          (notificationList.length === 0 ? (
            <EmptyState icon="notifications-outline" text="No tenés notificaciones." />
          ) : (
            <View className="rounded-2xl bg-sand-50 px-4" style={NOTE_SHADOW}>
              {notificationList.map((item, index) => (
                <Pressable
                  accessibilityRole="button"
                  key={item.id}
                  onPress={() => openNotification(item)}
                  className={
                    index < notificationList.length - 1
                      ? 'flex-row items-center gap-3 border-b border-sand-300 py-3'
                      : 'flex-row items-center gap-3 py-3'
                  }>
                  <View className="relative">
                    <Avatar initial={item.who.initial} color={item.who.color} />
                    <View
                      className="absolute -bottom-1 -right-1 h-5 w-5 items-center justify-center rounded-full bg-accent"
                      style={{ borderWidth: 2, borderColor: colors.sand[50] }}>
                      <Ionicons name={item.icon} size={10} color={colors.sand[50]} />
                    </View>
                  </View>
                  <View className="flex-1">
                    <Text className={item.read ? 'text-cuerpo text-stone-800' : 'text-cuerpo text-ink'}>
                      <Text className="font-semibold">{item.who.name}</Text> {item.text}
                    </Text>
                  </View>
                  <View className="items-end gap-1.5">
                    <Text className="text-meta text-stone-600">{relativeTime(item.at)}</Text>
                    {!item.read && <View className="h-2.5 w-2.5 rounded-full bg-accent" />}
                  </View>
                </Pressable>
              ))}
            </View>
          ))}
      </Animated.ScrollView>

      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
        onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
        <HeaderBackdrop scrollY={scrollY} />
        <View className="flex-row items-center justify-between px-5 pb-3 pt-14">
          <Animated.Text className="font-serif text-encabezado italic" style={titleStyle}>
            Mensajes
          </Animated.Text>
          <Pressable
            onPress={toggleSearch}
            accessibilityRole="button"
            accessibilityLabel={searching ? 'Cerrar búsqueda' : 'Buscar'}
            className="h-10 w-10 items-center justify-center rounded-full bg-sand-50">
            <Ionicons name={searching ? 'close' : 'search'} size={18} color={colors.ink.DEFAULT} />
          </Pressable>
        </View>

        {searching && (
          <View className="mx-5 mb-3 flex-row items-center gap-2 rounded-full bg-sand-50 px-4 py-2.5">
            <Ionicons name="search" size={16} color={colors.stone[700]} />
            <TextInput
              accessibilityLabel="Buscar en mensajes"
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder="Buscar por nombre o encargo"
              placeholderTextColor={colors.stone[700]}
              className="flex-1 text-cuerpo text-ink"
            />
          </View>
        )}

        <View className="mx-5 mb-4 flex-row rounded-full bg-ink p-1">
          {tabs.map((item) => (
            <Pressable
              accessibilityRole="button"
              key={item.id}
              onPress={() => setTab(item.id)}
              className={
                tab === item.id
                  ? 'flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-sand-50 py-2'
                  : 'flex-1 flex-row items-center justify-center gap-1.5 py-2'
              }>
              <Text className={tab === item.id ? 'text-cuerpo font-semibold text-ink' : 'text-cuerpo text-sand-200'}>
                {item.label}
              </Text>
              {item.count > 0 && (
                <View className="h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1">
                  <Text className="text-meta font-bold text-sand-50">{item.count}</Text>
                </View>
              )}
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}
