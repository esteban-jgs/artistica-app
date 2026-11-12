import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { EmptyState, ErrorInline, ErrorState } from '@/components/empty-state';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { Image } from '@/components/image';
import { BotonSeguir, FEATURED_COUNT, FotoConAro, NotaPerfil, PastillaEstado, PastillaRol, Pestanas, TiraDestacada } from '@/components/perfil';
import { PolaroidGrid } from '@/components/polaroid-grid';
import { Skeleton } from '@/components/skeleton';
import { ListaResenas, ResumenResenas } from '@/components/resenas-perfil';
import { colones, type Obra, type Servicio, useArtista, useSeguir } from '@/lib/artistas';
import { separarCategorias } from '@/lib/categorias';
import { haptics } from '@/lib/haptics';
import { aPost, colorDe } from '@/lib/publicaciones';
import { usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW, roleColors } from '@/theme';

const PORTFOLIO_COUNT = 12;
const OPEN_UNTIL_MONTHS = ['enero', 'marzo', 'mayo', 'julio', 'setiembre', 'noviembre'];

// Deriva numeros creibles y estables a partir del nombre, para que cada
// artista mock se vea distinto sin necesitar backend todavia. Cuando
// exista, esto se reemplaza por los datos reales del artista.
function hashSeed(input: string) {
  let hash = 0;
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function mockCommissionStats(seed: string) {
  const hash = hashSeed(seed);
  const responseDays = (hash % 3) + 1;
  const delivered = 18 + (hash % 70);
  const followers = 400 + (hash % 42) * 57;
  const priceLow = 20 + (hash % 8) * 5;
  const priceHigh = priceLow + 40 + (hash % 6) * 15;
  const openUntil = OPEN_UNTIL_MONTHS[hash % OPEN_UNTIL_MONTHS.length];
  const isOpen = hash % 5 !== 0;
  return {
    responseDays,
    delivered,
    followers: followers >= 1000 ? `${(followers / 1000).toFixed(1)}k` : String(followers),
    priceLow,
    priceHigh,
    openUntil,
    isOpen,
  };
}

// La version con los datos de prueba de la demo
function ArtistaDemo() {
  const { id, name, role, color } = useLocalSearchParams<{
    id: string;
    name?: string;
    role?: string;
    color?: string;
  }>();
  const [tab, setTab] = useState<'portafolio' | 'sobre-mi'>('portafolio');
  const allPosts = usePostsStore((state) => state.posts);
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();

  const colorKey = color && color in roleColors ? (color as keyof typeof roleColors) : 'terracota';
  const roleColor = roleColors[colorKey];
  const displayName = name ?? id;
  const isFollowing = usePostsStore((state) => state.followed.includes(displayName));
  const toggleFollow = usePostsStore((state) => state.toggleFollow);
  const stats = useMemo(() => mockCommissionStats(id), [id]);

  const artistPosts = allPosts.filter((post) => post.name === displayName);
  const paddingNeeded = Math.max(0, PORTFOLIO_COUNT - artistPosts.length);
  const seed = encodeURIComponent(id);
  const avatarPhoto = `https://picsum.photos/seed/${seed}-avatar/300/300`;
  const portfolio = [
    ...artistPosts.map((post) => ({ id: post.id, image: post.image, caption: post.caption })),
    ...Array.from({ length: paddingNeeded }, (_, i) => ({
      id: `filler-${i}`,
      image: `https://picsum.photos/seed/${seed}-fill-${i}/500/500`,
      caption: undefined as string | undefined,
    })),
  ];
  const featured = portfolio.slice(0, FEATURED_COUNT);
  const rest = portfolio.slice(FEATURED_COUNT);

  const openObra = (item: { image: string; caption?: string }) =>
    router.push({
      pathname: '/ver-obra',
      params: { image: item.image, caption: item.caption, authorName: displayName },
    });

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerOffset }}
        contentContainerClassName="px-5 pb-8">
        <TiraDestacada
          pinColor={roleColor.fg}
          foto={<FotoConAro uri={avatarPhoto} color={roleColor.base} />}
          obras={featured}
          onOpen={openObra}
        />

        <View className="mt-6 items-center gap-1.5 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
          <Text className="font-serif text-encabezado italic text-ink">{displayName}</Text>
          {role && <PastillaRol texto={role} color={colorKey} />}
          <Text className="mt-1 text-meta text-stone-700">
            Responde en {stats.responseDays}d · {stats.delivered} entregadas · {stats.followers} seguidores
          </Text>
          <BotonSeguir
            siguiendo={isFollowing}
            onPress={() => {
              haptics.tap();
              toggleFollow(displayName);
            }}
          />
        </View>

        <NotaPerfil pinColor={roleColor.fg}>
          <View className="flex-row items-center justify-between">
            <Text className="text-cuerpo font-semibold text-ink">Ficha de comisión</Text>
            <PastillaEstado abierto={stats.isOpen} texto={stats.isOpen ? 'Abierto' : 'Cerrado'} />
          </View>
          <Text className="text-cuerpo text-stone-800">
            Desde ₡{stats.priceLow}k hasta ₡{stats.priceHigh}k, según la pieza.
          </Text>
          <Text className="text-meta text-stone-700">
            {stats.isOpen ? `Tomando pedidos hasta ${stats.openUntil}.` : 'Por ahora no está tomando pedidos nuevos.'}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/solicitar-comision', params: { artistName: displayName } })}
            disabled={!stats.isOpen}
            className={
              stats.isOpen
                ? 'items-center rounded-full bg-accent py-3'
                : 'items-center rounded-full bg-accent/40 py-3'
            }>
            <Text className="text-cuerpo font-semibold text-sand-50">Solicitar comisión</Text>
          </Pressable>
        </NotaPerfil>

        <Pestanas
          opciones={[
            { id: 'portafolio', label: 'Portafolio' },
            { id: 'sobre-mi', label: 'Sobre mí' },
          ]}
          activa={tab}
          onCambiar={setTab}
        />

        {tab === 'portafolio' ? (
          <PolaroidGrid items={rest} tapeColor={roleColor.base} onOpen={openObra} />
        ) : (
          <View className="mt-4 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
            <Text className="text-cuerpo text-stone-800">
              {role ?? 'Artista'} independiente. Trabaja por comisión y responde directo por acá.
            </Text>
          </View>
        )}
      </Animated.ScrollView>

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={24} color={color} />
            </Pressable>
            <Text className="text-destacado font-semibold" style={{ color }}>
              {displayName}
            </Text>
            <View style={{ width: 24 }} />
          </>
        )}
      </FloatingHeader>
    </View>
  );
}

const TIPO_SERVICIO: Record<Servicio['tipo'], string> = { encargo: 'Encargo', evento: 'Evento' };
const ESTADO_OBRA: Record<Obra['estado'], string> = {
  disponible: 'Disponible',
  exhibicion: 'En exhibición',
  vendida: 'Vendida',
};

// El perfil de un artista con los datos de la API. `id` es su handle
function ArtistaApi({ handle }: { handle: string }) {
  const [tab, setTab] = useState<'portafolio' | 'obras' | 'resenas' | 'sobre-mi'>('portafolio');
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const ownHandle = useProfileStore((state) => state.profile.handle);
  const { perfil, social, publicaciones, obras, servicios } = useArtista(handle, true);
  const seguir = useSeguir(handle);
  const queryClient = useQueryClient();
  const [refrescando, setRefrescando] = useState(false);
  const refrescar = async () => {
    setRefrescando(true);
    await queryClient.invalidateQueries({ queryKey: ['artista', handle] });
    setRefrescando(false);
  };

  // El perfil propio se ve en la pestana Perfil, con sus opciones de edicion
  useEffect(() => {
    if (handle === ownHandle) router.replace('/profile');
  }, [handle, ownHandle]);

  const color = colorDe(handle);
  const roleColor = roleColors[color];
  const datos = perfil.data;
  const { role, category } = separarCategorias(datos?.categorias ?? []);
  const posts = useMemo(
    () => (publicaciones.data?.pages.flatMap((page) => page.items.map(aPost)) ?? []).filter((p) => p.image !== ''),
    [publicaciones.data],
  );
  const portfolio = posts.map((post) => ({
    id: post.id,
    image: post.image,
    caption: post.caption,
    obraId: post.remote?.obraId ?? undefined,
    comentarios: post.comments,
  }));
  const featured = portfolio.slice(0, FEATURED_COUNT);
  const listaObras = obras.data?.pages.flatMap((page) => page.items) ?? [];
  const activos = (servicios.data?.pages.flatMap((page) => page.items) ?? []).filter((s) => s.activo);
  const loSigo = social.data?.lo_sigo ?? false;

  // Las publicaciones abren con sus comentarios; las obras del catalogo no tienen
  const openObra = (item: { id?: string; image: string; caption?: string; obraId?: string }) => {
    const publicacion = item.id ? portfolio.find((p) => p.id === item.id) : undefined;
    router.push({
      pathname: '/ver-obra',
      params: {
        image: item.image,
        caption: item.caption,
        authorName: datos?.nombre,
        authorHandle: handle,
        ...(item.obraId ? { obraId: item.obraId } : {}),
        ...(publicacion ? { postId: publicacion.id, comentarios: String(publicacion.comentarios), remote: '1' } : {}),
      },
    });
  };

  // Abre la consulta (F11): sobre un servicio, o en general si no se elige ninguno
  const solicitar = (servicio?: Servicio) =>
    router.push({
      pathname: '/solicitar-comision',
      params: {
        artistName: datos?.nombre ?? handle,
        artistId: datos?.id ?? '',
        ...(servicio ? { servicioId: servicio.id, servicioTitulo: servicio.titulo } : {}),
      },
    });

  const header = (
    <FloatingHeader scrollY={scrollY}>
      {(headerColor) => (
        <>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={24} color={headerColor} />
          </Pressable>
          <Text className="text-destacado font-semibold" style={{ color: headerColor }}>
            @{handle}
          </Text>
          {datos ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/reportar', params: { tipo: 'perfil', id: datos.id } })}
              hitSlop={8}
              accessibilityLabel={`Reportar el perfil de @${handle}`}>
              <Ionicons name="flag-outline" size={20} color={headerColor} />
            </Pressable>
          ) : (
            <View style={{ width: 24 }} />
          )}
        </>
      )}
    </FloatingHeader>
  );

  if (perfil.isPending || perfil.isError) {
    return (
      <View className="flex-1 bg-sand-100">
        <AppBackground scrollY={scrollY} />
        <View className="gap-4 px-5" style={{ paddingTop: headerOffset + 16 }}>
          {perfil.isError ? (
            perfil.error instanceof Error && 'status' in perfil.error && perfil.error.status === 404 ? (
              <EmptyState
                icon="person-outline"
                title="No encontramos este perfil"
                message={`@${handle} no existe o cambió de nombre.`}
              />
            ) : (
              <ErrorState onRetry={() => perfil.refetch()} />
            )
          ) : (
            <View className="items-center gap-3 rounded-xl bg-sand-50 p-6" style={NOTE_SHADOW}>
              <Skeleton width={64} height={64} radius={32} />
              <Skeleton width="50%" height={18} />
              <Skeleton width="70%" height={12} />
            </View>
          )}
        </View>
        {header}
      </View>
    );
  }

  const meta = [datos?.provincia, social.data ? `${social.data.seguidores} seguidores` : null].filter(Boolean);

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerOffset }}
        contentContainerClassName="px-5 pb-8"
        refreshControl={
          <RefreshControl
            refreshing={refrescando}
            onRefresh={refrescar}
            progressViewOffset={headerOffset}
            colors={[colors.accent.DEFAULT]}
          />
        }>
        <TiraDestacada
          pinColor={roleColor.fg}
          foto={
            <Avatar initial={(datos?.nombre ?? handle).charAt(0).toUpperCase()} color={color} size={64} uri={datos?.foto_url} />
          }
          obras={featured}
          onOpen={openObra}
        />

        <View className="mt-6 items-center gap-1.5 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
          <View className="flex-row items-center gap-1.5">
            <Text className="font-serif text-encabezado italic text-ink">{datos?.nombre}</Text>
            {datos?.verificado && <Ionicons name="checkmark-circle" size={16} color={colors.accent.DEFAULT} />}
          </View>
          {(role !== '' || category !== '') && <PastillaRol texto={role || category} color={color} />}
          <ResumenResenas handle={handle} onPress={() => setTab('resenas')} />
          {datos?.bio ? <Text className="mt-1 text-center text-cuerpo text-stone-800">{datos.bio}</Text> : null}
          <View className="mt-1 flex-row flex-wrap justify-center gap-x-3">
            {meta.length > 0 && <Text className="text-meta text-stone-700">{meta.join(' · ')}</Text>}
            {social.data && (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/seguidores', params: { handle, lista: 'seguidores' } })}
                  hitSlop={6}>
                  <Text className="text-meta font-semibold text-stone-800">Ver seguidores</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/seguidores', params: { handle, lista: 'siguiendo' } })}
                  hitSlop={6}>
                  <Text className="text-meta font-semibold text-stone-800">Sigue a {social.data.siguiendo}</Text>
                </Pressable>
              </>
            )}
          </View>
          {datos?.es_artista && (
            <BotonSeguir
              siguiendo={loSigo}
              onPress={() => {
                haptics.tap();
                seguir.mutate(!loSigo);
              }}
              disabled={!social.data || seguir.isPending}
            />
          )}
        </View>

        {datos?.es_artista && (
          <NotaPerfil pinColor={roleColor.fg}>
            <View className="flex-row items-center justify-between">
              <Text className="text-cuerpo font-semibold text-ink">Servicios</Text>
              <PastillaEstado abierto={activos.length > 0} texto={activos.length > 0 ? 'Abierto' : 'Sin servicios'} />
            </View>
            {servicios.isPending ? (
              <Skeleton height={44} radius={12} />
            ) : servicios.isError ? (
              <ErrorInline texto="No pudimos cargar sus servicios." onRetry={() => servicios.refetch()} />
            ) : (
              activos.map((servicio) => (
                <View key={servicio.id} className="flex-row items-center gap-3 rounded-xl bg-sand-100 p-3">
                  <View className="flex-1">
                    <Text className="text-cuerpo font-semibold text-ink">{servicio.titulo}</Text>
                    <Text className="text-meta text-stone-700">
                      {TIPO_SERVICIO[servicio.tipo]} · desde {colones(servicio.precio_base)}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => solicitar(servicio)}
                    className="rounded-full bg-accent px-4 py-2">
                    <Text className="text-meta font-semibold text-sand-50">Solicitar</Text>
                  </Pressable>
                </View>
              ))
            )}
            {!servicios.isPending && !servicios.isError && activos.length === 0 && (
              <Text className="text-meta text-stone-700">Todavía no publicó servicios. Igual podés escribirle.</Text>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => solicitar()}
              className="items-center rounded-full bg-sand-200 py-3">
              <Text className="text-cuerpo font-semibold text-ink">Consultar algo distinto</Text>
            </Pressable>
          </NotaPerfil>
        )}

        <Pestanas
          opciones={[
            { id: 'portafolio', label: 'Portafolio' },
            { id: 'obras', label: 'Obras' },
            { id: 'resenas', label: 'Reseñas' },
            { id: 'sobre-mi', label: 'Sobre mí' },
          ]}
          activa={tab}
          onCambiar={setTab}
        />

        {tab === 'portafolio' &&
          (publicaciones.isPending ? (
            <View className="mt-4">
              <Skeleton height={180} radius={12} />
            </View>
          ) : publicaciones.isError ? (
            <View className="mt-4">
              <ErrorState onRetry={() => publicaciones.refetch()} />
            </View>
          ) : portfolio.length === 0 ? (
            <View className="mt-4">
              <EmptyState icon="images-outline" title="Todavía no publicó obras" />
            </View>
          ) : (
            <PolaroidGrid items={portfolio} tapeColor={roleColor.base} onOpen={openObra} />
          ))}

        {tab === 'obras' &&
          (obras.isPending ? (
            <View className="mt-4">
              <Skeleton height={120} radius={12} />
            </View>
          ) : obras.isError ? (
            <View className="mt-4">
              <ErrorState onRetry={() => obras.refetch()} />
            </View>
          ) : listaObras.length === 0 ? (
            <View className="mt-4">
              <EmptyState icon="color-palette-outline" title="Sin obras en su galería" />
            </View>
          ) : (
            <View className="mt-4 gap-3">
              {listaObras.map((obra) => {
                const imagen = obra.medios[0];
                const uri = imagen ? (imagen.miniatura_url ?? imagen.url) : null;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={obra.id}
                    onPress={() => uri && openObra({ image: uri, caption: obra.titulo, obraId: obra.id })}
                    className="flex-row gap-3 rounded-xl bg-sand-50 p-3"
                    style={NOTE_SHADOW}>
                    {uri ? (
                      <Image source={{ uri }} className="h-20 w-20 rounded-lg" />
                    ) : (
                      <View className="h-20 w-20 items-center justify-center rounded-lg bg-sand-200">
                        <Ionicons name="image-outline" size={22} color={colors.stone[700]} />
                      </View>
                    )}
                    <View className="flex-1 justify-center gap-1">
                      <Text className="text-cuerpo font-semibold text-ink">{obra.titulo}</Text>
                      <Text className="text-meta text-stone-700">
                        {ESTADO_OBRA[obra.estado]}
                        {obra.estado === 'disponible' && obra.precio ? ` · ${colones(obra.precio)}` : ''}
                      </Text>
                      {obra.estado === 'disponible' && obra.precio && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            router.push({
                              pathname: '/pagar',
                              params: {
                                obraId: obra.id,
                                precio: obra.precio ?? '',
                                titulo: obra.titulo,
                                artista: datos?.nombre ?? handle,
                              },
                            })
                          }
                          className="mt-1 self-start rounded-full bg-gold px-3 py-1.5">
                          <Text className="text-meta font-semibold text-ink">La quiero</Text>
                        </Pressable>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}

        {tab === 'resenas' && <ListaResenas handle={handle} />}

        {tab === 'sobre-mi' && (
          <View className="mt-4 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
            <Text className="text-cuerpo text-stone-800">
              {datos?.bio || `${role || category || 'Artista'} en ArtísTica. Trabaja por comisión y responde por acá.`}
            </Text>
          </View>
        )}
      </Animated.ScrollView>
      {header}
    </View>
  );
}

export default function PerfilArtistaScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  return isDemo ? <ArtistaDemo /> : <ArtistaApi handle={id} />;
}
