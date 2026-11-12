import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { Pressable, RefreshControl, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { BarChart } from '@/components/bar-chart';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { Image } from '@/components/image';
import { Skeleton } from '@/components/skeleton';
import { ApiError } from '@/lib/api';
import { useArtista } from '@/lib/artistas';
import { type Panel, usePanel } from '@/lib/metricas';
import { aPost } from '@/lib/publicaciones';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

const PERIODOS = [7, 30] as const;
const DIAS_SEMANA = ['L', 'K', 'M', 'J', 'V', 'S', 'D'];
const DIAS_SEMANA_LARGO = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

function Tarjeta({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
      <Text className="text-cuerpo font-semibold text-ink">{title}</Text>
      {children}
    </View>
  );
}

// Un numero grande: la forma correcta para un total, no un grafico
function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View className="flex-1 gap-0.5 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
      <Text className="text-meta font-semibold uppercase text-stone-700">{label}</Text>
      <Text className="font-serif text-encabezado italic text-ink">{value}</Text>
      {hint && <Text className="text-meta text-stone-700">{hint}</Text>}
    </View>
  );
}

function diaCorto(iso: string) {
  const [, m, d] = iso.split('-').map(Number);
  return `${d}/${m}`;
}

function conversionTexto(panel: Panel) {
  if (panel.conversion === null) return '–';
  return `${Math.round(Number(panel.conversion))} %`;
}

// Panel de metricas del artista (GET /metricas/panel). Mide respuesta real:
// vistas, personas y consultas, nunca seguidores ni likes
export default function MetricasScreen() {
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const { bottom } = useSafeAreaInsets();
  const handle = useProfileStore((state) => state.profile.handle);
  const [dias, setDias] = useState<(typeof PERIODOS)[number]>(7);
  const panel = usePanel(dias);
  // Para dibujar las publicaciones mas vistas con su imagen
  const { publicaciones } = useArtista(handle, true);
  const porId = useMemo(
    () => new Map((publicaciones.data?.pages.flatMap((p) => p.items) ?? []).map((p) => [p.id, aPost(p)])),
    [publicaciones.data],
  );
  const datos = panel.data;

  const contenido = (() => {
    if (panel.isPending) {
      return (
        <View className="gap-4">
          <View className="flex-row gap-3">
            <Skeleton height={86} radius={12} width="48%" />
            <Skeleton height={86} radius={12} width="48%" />
          </View>
          <Skeleton height={180} radius={12} />
        </View>
      );
    }
    if (panel.isError) {
      if (panel.error instanceof ApiError && panel.error.status === 403) {
        return (
          <EmptyState
            icon="stats-chart-outline"
            title="Las métricas son para artistas"
            message="Activá tu perfil de artista desde tu perfil."
          />
        );
      }
      return <ErrorState onRetry={() => panel.refetch()} error={panel.error} />;
    }
    if (!datos) return null;

    const porDia = datos.por_dia.map((d) => ({ label: diaCorto(d.dia), detail: diaCorto(d.dia), value: d.vistas }));
    const consultasDia = datos.por_dia.map((d) => ({
      label: diaCorto(d.dia),
      detail: diaCorto(d.dia),
      value: d.consultas,
    }));
    const cadaCuanto = datos.por_dia.length > 10 ? 5 : 1;

    return (
      <View className="gap-4">
        {/* El periodo pedido se recorto al maximo que permite el plan */}
        {datos.limitado_por_plan && (
          <Text className="text-meta text-sand-50">
            Tu plan muestra desde el {diaCorto(datos.desde)}: el período se ajustó a lo que incluye.
          </Text>
        )}
        <View className="flex-row gap-3">
          <Kpi label="Vistas" value={String(datos.vistas)} hint="De tus publicaciones" />
          <Kpi label="Personas" value={String(datos.personas)} hint="Que vieron tu obra" />
        </View>
        <View className="flex-row gap-3">
          <Kpi label="Consultas" value={String(datos.consultas)} hint="Que te escribieron" />
          <Kpi
            label="Conversión"
            value={conversionTexto(datos)}
            hint={`${datos.consultas_convertidas} terminaron en encargo`}
          />
        </View>

        <Tarjeta title="Vistas por día">
          <BarChart data={porDia} unit="vistas" labelEvery={cadaCuanto} />
        </Tarjeta>

        <Tarjeta title="Consultas por día">
          <BarChart data={consultasDia} unit="consultas" labelEvery={cadaCuanto} />
        </Tarjeta>

        {datos.publicaciones_mas_vistas && datos.publicaciones_mas_vistas.length > 0 && (
          <Tarjeta title="Lo que más se vio">
            {datos.publicaciones_mas_vistas.map((p) => {
              const post = porId.get(p.publicacion_id);
              return (
                <View key={p.publicacion_id} className="flex-row items-center gap-3">
                  {post?.image ? (
                    <Image source={{ uri: post.image }} className="h-12 w-12 rounded-lg" />
                  ) : (
                    <View className="h-12 w-12 rounded-lg bg-sand-200" />
                  )}
                  <Text className="flex-1 text-cuerpo text-stone-800" numberOfLines={2}>
                    {post?.caption ?? 'Publicación'}
                  </Text>
                  <Text className="text-cuerpo font-semibold text-ink">{p.vistas}</Text>
                </View>
              );
            })}
          </Tarjeta>
        )}

        {datos.obras_con_consultas && datos.obras_con_consultas.length > 0 && (
          <Tarjeta title="Obras que más consultas trajeron">
            {datos.obras_con_consultas.map((o) => (
              <View key={o.obra_id} className="flex-row justify-between">
                <Text className="flex-1 text-cuerpo text-stone-800">{o.titulo}</Text>
                <Text className="text-cuerpo font-semibold text-ink">{o.consultas}</Text>
              </View>
            ))}
          </Tarjeta>
        )}

        {datos.consultas_por_dia_semana && (
          <Tarjeta title="Qué días te consultan">
            <BarChart
              data={datos.consultas_por_dia_semana.map((value, i) => ({
                label: DIAS_SEMANA[i],
                detail: DIAS_SEMANA_LARGO[i],
                value,
              }))}
              unit="consultas"
              height={90}
            />
          </Tarjeta>
        )}

        {datos.consultas_por_hora && (
          <Tarjeta title="A qué hora te consultan">
            <BarChart
              data={datos.consultas_por_hora.map((value, h) => ({ label: `${h}`, detail: `${h}:00`, value }))}
              unit="consultas"
              height={90}
              labelEvery={6}
            />
          </Tarjeta>
        )}

        {datos.provincias && datos.provincias.length > 0 && (
          <Tarjeta title="Desde dónde te consultan">
            {datos.provincias.map((p) => (
              <View key={p.provincia ?? 'sin-provincia'} className="flex-row justify-between">
                <Text className="text-cuerpo text-stone-800">{p.provincia ?? 'Sin provincia'}</Text>
                <Text className="text-cuerpo font-semibold text-ink">{p.consultas}</Text>
              </View>
            ))}
          </Tarjeta>
        )}

        {datos.plan === 'taller' && datos.consultas_por_hora === null && (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Abre la comparación de planes"
            onPress={() => router.push('/plan')}
            className="flex-row items-center gap-3 rounded-xl bg-sand-50 p-4 active:bg-sand-200"
            style={NOTE_SHADOW}>
            <Ionicons name="lock-closed-outline" size={18} color={colors.stone[800]} />
            <Text className="flex-1 text-cuerpo text-stone-800">
              Con el plan Estudio ves todo tu historial, tus publicaciones más vistas, qué obras te traen consultas y
              qué días, a qué hora y desde dónde te consultan. <Text className="font-semibold text-accent-dark">Ver planes</Text>
            </Text>
          </Pressable>
        )}
      </View>
    );
  })();

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerOffset + 8, paddingBottom: bottom + 32 }}
        contentContainerClassName="gap-4 px-5"
        refreshControl={
          <RefreshControl
            refreshing={panel.isRefetching}
            onRefresh={() => panel.refetch()}
            progressViewOffset={headerOffset}
            colors={[colors.accent.DEFAULT]}
          />
        }>
        <View className="flex-row gap-2">
          {PERIODOS.map((p) => (
            <Pressable
              key={p}
              onPress={() => setDias(p)}
              accessibilityRole="tab"
              accessibilityState={{ selected: dias === p }}
              className={dias === p ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-sand-50 px-4 py-2'}>
              <Text className={dias === p ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                Últimos {p} días
              </Text>
            </Pressable>
          ))}
        </View>
        {contenido}
      </Animated.ScrollView>

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={24} color={color} />
            </Pressable>
            <Text className="text-destacado font-semibold" style={{ color }}>
              Tus métricas
            </Text>
            <View style={{ width: 24 }} />
          </>
        )}
      </FloatingHeader>
    </View>
  );
}
