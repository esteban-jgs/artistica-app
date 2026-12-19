import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, Share, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { alerta } from '@/components/dialogo';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { ErrorInline } from '@/components/empty-state';
import { FEATURED_COUNT, FotoConAro, NotaPerfil, PastillaEstado, PastillaRol, Pestanas, TiraDestacada } from '@/components/perfil';
import { PolaroidGrid } from '@/components/polaroid-grid';
import { colones, usePublicacionesDe } from '@/lib/artistas';
import { useIniciarOnboarding, useMisServicios, useOnboarding } from '@/lib/catalogo';
import { haptics } from '@/lib/haptics';
import { aPerfilDeLaApp, hacerseArtista } from '@/lib/perfiles';
import { aPost } from '@/lib/publicaciones';
import { cargarMiPerfil } from '@/lib/sesion';
import { usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW, roleColors } from '@/theme';

const PORTFOLIO_COUNT = 12;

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
      <NotaPerfil pinColor={pinColor}>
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
                    onError: (cause) => alerta('No se pudo abrir la verificación', cause.message),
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
      </NotaPerfil>

      <NotaPerfil pinColor={pinColor}>
        <View className="flex-row items-center justify-between">
          <Text className="text-cuerpo font-semibold text-ink">Tus servicios</Text>
          <PastillaEstado abierto={activos.length > 0} texto={activos.length > 0 ? 'Abierto' : 'Sin servicios'} />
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
      </NotaPerfil>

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
      queryClient.invalidateQueries({ queryKey: ['artista', profile.handle, 'publicaciones'] }),
    ]);
    setRefrescando(false);
  };
  const allPosts = usePostsStore((state) => state.posts);
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const ownColor = roleColors[profile.color];

  // Con una cuenta real, lo publicado sale de la API (antes salia de los
  // datos de la demo y la galeria quedaba vacia). En la demo, solo la cuenta
  // con historial rellena la galeria con obras anteriores a la app
  const publicaciones = usePublicacionesDe(profile.handle, !isDemo && profile.isArtist);
  const remotePosts = useMemo(
    () => (publicaciones.data?.pages.flatMap((page) => page.items.map(aPost)) ?? []).filter((p) => p.image !== ''),
    [publicaciones.data],
  );
  const ownPosts = isDemo ? allPosts.filter((post) => post.name === profile.name) : remotePosts;
  const paddingNeeded = isDemo && profile.stats ? Math.max(0, PORTFOLIO_COUNT - ownPosts.length) : 0;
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

  // Las publicaciones abren con sus comentarios: se leen y, como son propias, se pueden borrar
  const openObra = (item: { id: string; image: string; caption?: string }) => {
    const post = ownPosts.find((p) => p.id === item.id);
    router.push({
      pathname: '/ver-obra',
      params: {
        image: item.image,
        caption: item.caption,
        authorName: profile.name,
        authorHandle: profile.handle,
        ...(post
          ? {
              postId: post.id,
              comentarios: String(post.comments),
              remote: post.remote ? '1' : '',
              ...(post.remote?.obraId ? { obraId: post.remote.obraId } : {}),
            }
          : {}),
      },
    });
  };

  const shareProfile = () =>
    Share.share({ message: `Mirá el perfil de ${profile.name} (@${profile.handle}) en Artística` });

  // Se pide confirmacion antes: el servidor lo activa en el acto y la app no
  // tiene como volver atras, asi que un toque sin querer no puede bastar
  const activateArtist = () =>
    alerta(
      '¿Activar tu perfil de artista?',
      'Vas a poder publicar obras, abrir comisiones y recibir encargos. Seguís pudiendo contratar a otros artistas. Una vez activado no se puede desactivar desde la app.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Activar', onPress: () => void activarDeVerdad() },
      ],
      { icono: 'color-palette-outline' },
    );

  const activarDeVerdad = async () => {
    if (!isDemo) {
      try {
        setProfile(aPerfilDeLaApp(await hacerseArtista(), profile));
      } catch (cause) {
        alerta('No se pudo activar', cause instanceof Error ? cause.message : 'Intentá de nuevo.');
        return;
      }
    }
    becomeArtist();
    router.push('/editar-perfil');
  };

  const meta = profile.stats
    ? `${profile.place} · Responde en ${profile.stats.responseDays}d · ${profile.stats.delivered} entregadas · ${profile.stats.followers} seguidores`
    : // Con cuenta real no hay de donde sacar esas cifras: no se dice "nuevo" a quien no lo es
      isDemo
      ? `${profile.place} · Nuevo en Artística`
      : profile.place;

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
        <TiraDestacada
          pinColor={ownColor.fg}
          foto={
            profile.photo ? (
              <FotoConAro uri={profile.photo} color={ownColor.base} />
            ) : (
              <Avatar initial={profile.initial} color={profile.color} size={64} />
            )
          }
          obras={featured}
          onOpen={openObra}
        />

        <View className="mt-6 items-center gap-1.5 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
          <View className="flex-row items-center gap-1.5">
            <Text className="font-serif text-encabezado italic text-ink">{profile.name}</Text>
            {profile.verified && <Ionicons name="checkmark-circle" size={16} color={colors.accent.DEFAULT} />}
          </View>
          {profile.isArtist && profile.role !== '' && <PastillaRol texto={profile.role} color={profile.color} />}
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
          <NotaPerfil pinColor={ownColor.fg}>
            <View className="flex-row items-center justify-between">
              <Text className="text-cuerpo font-semibold text-ink">Ficha de comisión</Text>
              <PastillaEstado abierto={profile.commissionsOpen} texto={profile.commissionsOpen ? 'Abierto' : 'Cerrado'} />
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
          </NotaPerfil>
        ) : (
          <NotaPerfil pinColor={ownColor.fg}>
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
          </NotaPerfil>
        )}

        {/* "Sobre mí" solo existe en la demo: la API no lo guarda */}
        {profile.isArtist && isDemo && (
          <Pestanas
            opciones={[
              { id: 'portafolio', label: 'Portafolio' },
              { id: 'sobre-mi', label: 'Sobre mí' },
            ]}
            activa={tab}
            onCambiar={setTab}
          />
        )}

        {profile.isArtist && tab === 'portafolio' ? (
          !isDemo && publicaciones.isPending ? (
            <View className="items-center py-10">
              <ActivityIndicator color={colors.sand[50]} />
            </View>
          ) : portfolio.length === 0 ? (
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
            <>
              <PolaroidGrid items={rest} tapeColor={ownColor.base} onOpen={openObra} />
              {publicaciones.hasNextPage && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => publicaciones.fetchNextPage()}
                  disabled={publicaciones.isFetchingNextPage}
                  className="mt-2 items-center self-center rounded-full bg-sand-50 px-5 py-2.5"
                  style={NOTE_SHADOW}>
                  {publicaciones.isFetchingNextPage ? (
                    <ActivityIndicator color={colors.stone[700]} />
                  ) : (
                    <Text className="text-cuerpo font-semibold text-ink">Ver más obras</Text>
                  )}
                </Pressable>
              )}
            </>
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
