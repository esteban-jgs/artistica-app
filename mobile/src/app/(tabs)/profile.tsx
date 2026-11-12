import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, Share, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { ErrorInline } from '@/components/empty-state';
import { Image } from '@/components/image';
import { PolaroidGrid } from '@/components/polaroid-grid';
import { colones } from '@/lib/artistas';
import { useIniciarOnboarding, useMisServicios, useOnboarding } from '@/lib/catalogo';
import { haptics } from '@/lib/haptics';
import { aPerfilDeLaApp, hacerseArtista } from '@/lib/perfiles';
import { cargarMiPerfil } from '@/lib/sesion';
import { usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW, roleColors } from '@/theme';

const FEATURED_COUNT = 3;
const PORTFOLIO_COUNT = 12;

// Nota pineada al corcho, igual que las publicaciones del feed (ver Pin
// en home.tsx): se duplica a proposito en vez de compartir un componente,
// como ya esta hecho en el resto de pantallas de perfil y las hojas.
function Pin({ color }: { color: string }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: -9,
        left: '50%',
        marginLeft: -9,
        zIndex: 10,
        elevation: 10,
        height: 18,
        width: 18,
        borderRadius: 9,
        backgroundColor: color,
        shadowColor: '#000',
        shadowOpacity: 0.3,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 2 },
      }}>
      <View
        style={{
          position: 'absolute',
          top: 3,
          left: 4,
          height: 5,
          width: 5,
          borderRadius: 2.5,
          backgroundColor: 'rgba(255,255,255,0.45)',
        }}
      />
    </View>
  );
}

const ESTADO_COBROS = {
  no_iniciado: {
    titulo: 'Cobros sin habilitar',
    texto: 'Para recibir pagos protegidos tenés que verificar tu cuenta con la pasarela. Una vez.',
  },
  pendiente: {
    titulo: 'Verificación en curso',
    texto: 'La pasarela está revisando tus datos. Si la dejaste a medias, podés seguirla.',
  },
  rechazado: {
    titulo: 'Verificación rechazada',
    texto: 'La pasarela no aprobó tu cuenta. Revisá los datos e intentá de nuevo.',
  },
  completado: { titulo: 'Cobros habilitados', texto: 'Ya podés recibir anticipos y saldos con el pago protegido.' },
} as const;

// Con una cuenta real de artista: el estado de cobros y sus servicios, en vez
// de la ficha de prueba
function CobrosYServicios({ pinColor }: { pinColor: string }) {
  const onboarding = useOnboarding(true);
  const iniciar = useIniciarOnboarding();
  const servicios = useMisServicios(true);
  const estado = onboarding.data ? ESTADO_COBROS[onboarding.data.estado] : null;
  const activos = (servicios.data ?? []).filter((s) => s.activo);

  return (
    <>
      <View className="mt-6" style={[NOTE_SHADOW, { alignSelf: 'stretch' }]}>
        <Pin color={pinColor} />
        <View className="gap-3 rounded-xl bg-sand-50 p-4">
          {onboarding.isError ? (
            <ErrorInline texto="No pudimos consultar el estado de tus cobros." onRetry={() => onboarding.refetch()} />
          ) : onboarding.isPending || !estado ? (
            <ActivityIndicator color={colors.accent.DEFAULT} />
          ) : (
            <>
              <View className="flex-row items-center gap-2">
                <Ionicons
                  name={onboarding.data?.puede_cobrar ? 'shield-checkmark' : 'shield-outline'}
                  size={18}
                  color={onboarding.data?.puede_cobrar ? colors.sage : colors.accent.DEFAULT}
                />
                <Text className="text-cuerpo font-semibold text-ink">{estado.titulo}</Text>
              </View>
              <Text className="text-cuerpo text-stone-800">{estado.texto}</Text>
              {!onboarding.data?.puede_cobrar && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    iniciar.mutate(undefined, {
                      onSuccess: (r) => (r.puede_cobrar ? haptics.success() : undefined),
                      onError: (cause) => Alert.alert('No se pudo abrir la verificación', cause.message),
                    })
                  }
                  disabled={iniciar.isPending}
                  className="items-center rounded-full bg-accent py-3">
                  {iniciar.isPending ? (
                    <ActivityIndicator color={colors.sand[50]} />
                  ) : (
                    <Text className="text-cuerpo font-semibold text-sand-50">
                      {onboarding.data?.estado === 'no_iniciado' ? 'Habilitar cobros' : 'Seguir la verificación'}
                    </Text>
                  )}
                </Pressable>
              )}
            </>
          )}
        </View>
      </View>

      <View className="mt-6" style={[NOTE_SHADOW, { alignSelf: 'stretch' }]}>
        <Pin color={pinColor} />
        <View className="gap-3 rounded-xl bg-sand-50 p-4">
          <View className="flex-row items-center justify-between">
            <Text className="text-cuerpo font-semibold text-ink">Tus servicios</Text>
            <View
              className="rounded-full px-2.5 py-1"
              style={{ backgroundColor: activos.length > 0 ? 'rgba(63,107,99,0.16)' : 'rgba(139,130,121,0.16)' }}>
              <Text
                className="text-meta font-semibold uppercase"
                style={{ color: activos.length > 0 ? colors.sage : colors.stone[900] }}>
                {activos.length > 0 ? 'Abierto' : 'Sin servicios'}
              </Text>
            </View>
          </View>
          {activos.slice(0, 3).map((s) => (
            <Text key={s.id} className="text-cuerpo text-stone-800">
              {s.titulo} · desde {colones(s.precio_base)}
            </Text>
          ))}
          {servicios.isError && (
            <ErrorInline texto="No pudimos cargar tus servicios." onRetry={() => servicios.refetch()} />
          )}
          {activos.length === 0 && !servicios.isPending && !servicios.isError && (
            <Text className="text-cuerpo text-stone-800">Publicá un servicio para que te puedan solicitar encargos.</Text>
          )}
          <View className="flex-row gap-2">
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/mis-servicios')}
              className="flex-1 items-center rounded-full bg-sand-200 py-3">
              <Text className="text-cuerpo font-semibold text-ink">Servicios</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/mis-obras')}
              className="flex-1 items-center rounded-full bg-sand-200 py-3">
              <Text className="text-cuerpo font-semibold text-ink">Obras a la venta</Text>
            </Pressable>
          </View>
          <Text className="text-meta italic text-stone-600">Así te ven los clientes en tu perfil.</Text>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/metricas')}
        className="mt-6 flex-row items-center gap-3 rounded-xl bg-sand-50 p-4 active:bg-sand-200"
        style={NOTE_SHADOW}>
        <Ionicons name="stats-chart-outline" size={20} color={colors.accent.DEFAULT} />
        <View className="flex-1">
          <Text className="text-cuerpo font-semibold text-ink">Tus métricas</Text>
          <Text className="text-meta text-stone-700">Vistas, personas y consultas de tu obra</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.stone[600]} />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/plan')}
        className="mt-3 flex-row items-center gap-3 rounded-xl bg-sand-50 p-4 active:bg-sand-200"
        style={NOTE_SHADOW}>
        <Ionicons name="ribbon-outline" size={20} color={colors.accent.DEFAULT} />
        <View className="flex-1">
          <Text className="text-cuerpo font-semibold text-ink">Tu plan</Text>
          <Text className="text-meta text-stone-700">Taller o Estudio: tarifa, límites y métricas</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.stone[600]} />
      </Pressable>
    </>
  );
}

export default function PerfilScreen() {
  const [tab, setTab] = useState<'portafolio' | 'sobre-mi'>('portafolio');
  const profile = useProfileStore((state) => state.profile);
  const becomeArtist = useProfileStore((state) => state.becomeArtist);
  const setProfile = useProfileStore((state) => state.setProfile);
  const isDemo = useProfileStore((state) => state.isDemo);
  const queryClient = useQueryClient();
  const [refrescando, setRefrescando] = useState(false);
  const refrescar = async () => {
    setRefrescando(true);
    await Promise.all([
      cargarMiPerfil().catch(() => undefined),
      queryClient.invalidateQueries({ queryKey: ['perfil', 'onboarding'] }),
      queryClient.invalidateQueries({ queryKey: ['servicios', 'mios'] }),
    ]);
    setRefrescando(false);
  };
  const allPosts = usePostsStore((state) => state.posts);
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const ownColor = roleColors[profile.color];

  // Solo la cuenta con historial rellena la galeria con obras anteriores
  // a la app; una cuenta nueva muestra unicamente lo que publico.
  const ownPosts = allPosts.filter((post) => post.name === profile.name);
  const paddingNeeded = profile.stats ? Math.max(0, PORTFOLIO_COUNT - ownPosts.length) : 0;
  const portfolio = [
    ...ownPosts.map((post) => ({ id: post.id, image: post.image, caption: post.caption })),
    ...Array.from({ length: paddingNeeded }, (_, i) => ({
      id: `filler-${i}`,
      image: `https://picsum.photos/seed/${profile.handle}-portfolio-${i}/500/500`,
      caption: undefined as string | undefined,
    })),
  ];
  const featured = portfolio.slice(0, FEATURED_COUNT);
  const rest = portfolio.slice(FEATURED_COUNT);

  const openObra = (item: { image: string; caption?: string }) =>
    router.push({
      pathname: '/ver-obra',
      params: { image: item.image, caption: item.caption, authorName: profile.name },
    });

  const shareProfile = () =>
    Share.share({ message: `Mirá el perfil de ${profile.name} (@${profile.handle}) en Artística` });

  const activateArtist = async () => {
    if (!isDemo) {
      try {
        setProfile(aPerfilDeLaApp(await hacerseArtista(), profile));
      } catch (cause) {
        Alert.alert('No se pudo activar', cause instanceof Error ? cause.message : 'Intentá de nuevo.');
        return;
      }
    }
    becomeArtist();
    router.push('/editar-perfil');
  };

  const meta = profile.stats
    ? `${profile.place} · Responde en ${profile.stats.responseDays}d · ${profile.stats.delivered} entregadas · ${profile.stats.followers} seguidores`
    : `${profile.place} · Nuevo en Artística`;

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerOffset }}
        contentContainerClassName="px-5 pb-32"
        refreshControl={
          isDemo ? undefined : (
            <RefreshControl
              refreshing={refrescando}
              onRefresh={refrescar}
              progressViewOffset={headerOffset}
              colors={[colors.accent.DEFAULT]}
            />
          )
        }>
        {/* Foto de perfil pineada a la par de tus propias obras, no sola
            arriba de una caja de stats. */}
        <View className="flex-row justify-center pt-4" style={{ paddingLeft: featured.length > 0 ? 36 : 0 }}>
          <View style={[NOTE_SHADOW, { width: 104 }]} className="rounded-xl">
            <Pin color={ownColor.fg} />
            <View
              className="items-center justify-center overflow-hidden rounded-xl bg-sand-50"
              style={{ width: 104, height: 120 }}>
              {profile.photo ? (
                <View
                  className="h-16 w-16 items-center justify-center overflow-hidden rounded-full"
                  style={{ borderWidth: 2, borderColor: ownColor.base }}>
                  <Image source={{ uri: profile.photo }} className="h-full w-full" />
                </View>
              ) : (
                <Avatar initial={profile.initial} color={profile.color} size={64} />
              )}
            </View>
          </View>

          {featured.map((item, index) => (
            <Pressable
              key={item.id}
              onPress={() => openObra(item)}
              accessibilityRole="imagebutton"
              accessibilityLabel={item.caption ? `Obra: ${item.caption}` : 'Ver obra'}
              style={[
                NOTE_SHADOW,
                {
                  width: 92,
                  height: 92,
                  marginLeft: -22,
                  marginTop: index % 2 === 0 ? 16 : 26,
                  transform: [{ rotate: `${index % 2 === 0 ? -6 : 5}deg` }],
                  zIndex: FEATURED_COUNT - index,
                },
              ]}
              className="overflow-hidden rounded-xl bg-sand-50">
              <Image source={{ uri: item.image }} className="h-full w-full" />
            </Pressable>
          ))}
        </View>

        <View className="mt-6 items-center gap-1.5 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
          <View className="flex-row items-center gap-1.5">
            <Text className="font-serif text-encabezado italic text-ink">{profile.name}</Text>
            {profile.verified && <Ionicons name="checkmark-circle" size={16} color={colors.accent.DEFAULT} />}
          </View>
          {profile.isArtist && profile.role !== '' && (
            <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: ownColor.bg }}>
              <Text className="text-meta font-medium" style={{ color: ownColor.fg }}>
                {profile.role}
              </Text>
            </View>
          )}
          {profile.bio !== '' && <Text className="mt-1 text-center text-cuerpo text-stone-800">{profile.bio}</Text>}
          <Text className="mt-1 text-center text-meta text-stone-700">{meta}</Text>
          <View className="mt-2 flex-row gap-2">
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/editar-perfil')}
              className="rounded-full bg-accent px-6 py-2">
              <Text className="text-cuerpo font-semibold text-sand-50">Editar perfil</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={shareProfile} className="rounded-full bg-sand-200 px-6 py-2">
              <Text className="text-cuerpo font-semibold text-ink">Compartir perfil</Text>
            </Pressable>
          </View>
        </View>

        {profile.isArtist && !isDemo ? (
          <CobrosYServicios pinColor={ownColor.fg} />
        ) : profile.isArtist ? (
          <View className="mt-6" style={[NOTE_SHADOW, { alignSelf: 'stretch' }]}>
            <Pin color={ownColor.fg} />
            <View className="gap-3 rounded-xl bg-sand-50 p-4">
              <View className="flex-row items-center justify-between">
                <Text className="text-cuerpo font-semibold text-ink">Ficha de comisión</Text>
                <View
                  className="rounded-full px-2.5 py-1"
                  style={{
                    backgroundColor: profile.commissionsOpen ? 'rgba(63,107,99,0.16)' : 'rgba(139,130,121,0.16)',
                  }}>
                  <Text
                    className="text-meta font-semibold uppercase"
                    style={{ color: profile.commissionsOpen ? colors.sage : colors.stone[900] }}>
                    {profile.commissionsOpen ? 'Abierto' : 'Cerrado'}
                  </Text>
                </View>
              </View>
              <Text className="text-cuerpo text-stone-800">
                Desde ₡{profile.priceLow}k hasta ₡{profile.priceHigh}k, según la pieza.
              </Text>
              <Text className="text-meta text-stone-700">
                {profile.commissionsOpen
                  ? `Tomando pedidos hasta ${profile.openUntil}.`
                  : 'Por ahora no estás tomando pedidos nuevos. Abrí tu ficha desde Editar perfil.'}
              </Text>
              <Text className="text-meta italic text-stone-600">Así la ven los clientes en tu perfil.</Text>
            </View>
          </View>
        ) : (
          <View className="mt-6" style={[NOTE_SHADOW, { alignSelf: 'stretch' }]}>
            <Pin color={ownColor.fg} />
            <View className="gap-3 rounded-xl bg-sand-50 p-4">
              <Text className="text-cuerpo font-semibold text-ink">¿Hacés arte?</Text>
              <Text className="text-cuerpo text-stone-800">
                Activá tu perfil de artista para publicar tus obras y recibir encargos con el pago protegido. No tiene
                costo.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={activateArtist}
                className="items-center rounded-full bg-accent py-3">
                <Text className="text-cuerpo font-semibold text-sand-50">Activar perfil de artista</Text>
              </Pressable>
            </View>
          </View>
        )}

        {profile.isArtist && (
          <View className="mt-6 flex-row gap-6 rounded-xl bg-sand-50 px-4 pt-3" style={NOTE_SHADOW}>
            <Pressable accessibilityRole="button" onPress={() => setTab('portafolio')} className="pb-3">
              <Text
                className={
                  tab === 'portafolio'
                    ? 'border-b-2 border-ink pb-3 text-cuerpo font-semibold text-ink'
                    : 'text-cuerpo text-stone-700'
                }>
                Portafolio
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setTab('sobre-mi')} className="pb-3">
              <Text
                className={
                  tab === 'sobre-mi'
                    ? 'border-b-2 border-ink pb-3 text-cuerpo font-semibold text-ink'
                    : 'text-cuerpo text-stone-700'
                }>
                Sobre mí
              </Text>
            </Pressable>
          </View>
        )}

        {profile.isArtist && tab === 'portafolio' ? (
          portfolio.length === 0 ? (
            <View className="mt-4 items-center gap-3 rounded-xl bg-sand-50 px-4 py-8" style={NOTE_SHADOW}>
              <Ionicons name="images-outline" size={28} color={colors.stone[700]} />
              <Text className="text-center text-cuerpo text-stone-700">
                Tu portafolio está vacío. Publicá tu primera obra para que te encuentren.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/create')}
                className="rounded-full bg-accent px-5 py-2">
                <Text className="text-cuerpo font-semibold text-sand-50">Publicar una obra</Text>
              </Pressable>
            </View>
          ) : (
            <PolaroidGrid items={rest} tapeColor={ownColor.base} onOpen={openObra} />
          )
        ) : (
          profile.about !== '' && (
            <View className="mt-4 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
              <Text className="text-cuerpo text-stone-800">{profile.about}</Text>
            </View>
          )
        )}
      </Animated.ScrollView>

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Text className="text-destacado font-semibold" style={{ color }}>
              @{profile.handle}
            </Text>
            <View className="flex-row items-center gap-5">
              <Pressable
                onPress={() => router.push('/biblioteca')}
                accessibilityRole="button"
                accessibilityLabel="Guardados"
                hitSlop={8}>
                <Ionicons name="bookmark-outline" size={22} color={color} />
              </Pressable>
              <Pressable
                onPress={() => router.push('/ajustes')}
                accessibilityRole="button"
                accessibilityLabel="Ajustes"
                hitSlop={8}>
                <Ionicons name="settings-outline" size={22} color={color} />
              </Pressable>
            </View>
          </>
        )}
      </FloatingHeader>
    </View>
  );
}
