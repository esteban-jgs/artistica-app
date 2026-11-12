import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { alerta } from '@/components/dialogo';
import { ErrorState } from '@/components/empty-state';
import { Skeleton } from '@/components/skeleton';
import { api } from '@/lib/api';
import { colones } from '@/lib/artistas';
import { haptics } from '@/lib/haptics';
import { intentar, mensajeDeError } from '@/lib/intentar';
import type { Pedido } from '@/lib/pedidos';
import { aPerfilDeLaApp, cambiarPlan, obtenerMiPerfil } from '@/lib/perfiles';
import type { Pagina } from '@/lib/publicaciones';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

// Maestro §3.2: lo que diferencia a los planes y ya funciona en la app. Las
// filas que todavia no existen (calendario, plantillas, boost) no se prometen
const FILAS: { que: string; taller: string; estudio: string }[] = [
  { que: 'Tarifa de servicio por pedido', taller: '8 %', estudio: '5 %' },
  { que: 'Servicios publicados', taller: '2', estudio: 'Sin límite' },
  { que: 'Obras a la venta', taller: '5', estudio: 'Sin límite' },
  { que: 'Métricas', taller: 'Últimos 30 días', estudio: 'Todo el historial, obras que traen consultas, días, horas y provincias' },
];

// Lo que nunca se cobra ni se limita (principio 5 y Maestro §3.3)
const SIEMPRE = 'Publicar, abrir comisiones, recibir pedidos, el pago protegido y la verificación son gratis en los dos planes.';

const SUSCRIPCION = 2500;
// colones() recibe el monto como texto, igual que llega de la API
const crc = (n: number) => colones(String(n));
const PUNTOS_DE_DIFERENCIA = 3;
const COBRADOS = ['saldo_pagado', 'completado'];

/** Lo que el artista cobró en pedidos de los últimos 30 días, de sus pedidos ya pagados. */
async function cobradoUltimos30Dias() {
  const desde = Date.now() - 30 * 86_400_000;
  let total = 0;
  let cursor: string | null = null;
  // Hasta 5 páginas: alcanza para un mes de un artista muy activo
  for (let i = 0; i < 5; i++) {
    const pagina: Pagina<Pedido> = await api<Pagina<Pedido>>(`/pedidos${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    for (const p of pagina.items) {
      if (p.soy === 'artista' && COBRADOS.includes(p.estado) && new Date(p.created_at).getTime() >= desde) {
        total += Number(p.monto_total);
      }
    }
    cursor = pagina.siguiente_cursor;
    if (!cursor) break;
  }
  return total;
}

export default function PlanScreen() {
  const isDemo = useProfileStore((state) => state.isDemo);
  const profile = useProfileStore((state) => state.profile);
  const setProfile = useProfileStore((state) => state.setProfile);
  const queryClient = useQueryClient();
  const [cambiando, setCambiando] = useState(false);

  const perfil = useQuery({ queryKey: ['perfiles', 'yo'], queryFn: obtenerMiPerfil, enabled: !isDemo });
  const cobrado = useQuery({ queryKey: ['plan', 'cobrado-30-dias'], queryFn: cobradoUltimos30Dias, enabled: !isDemo });
  const plan = perfil.data?.plan === 'estudio' ? 'estudio' : 'taller';
  const destino = plan === 'estudio' ? 'taller' : 'estudio';

  const confirmar = () => {
    const mensaje =
      destino === 'estudio'
        ? `Tu tarifa pasa a 5 % en los pedidos que cotices desde ahora. Los pedidos ya cotizados mantienen su tarifa. En la demostración no se cobra la suscripción de ${crc(SUSCRIPCION)} al mes.`
        : 'Tu tarifa vuelve a 8 % en los pedidos que cotices desde ahora. Si tenés más servicios u obras a la venta de los que permite Taller, siguen visibles, pero no vas a poder sumar nuevos.';
    alerta(destino === 'estudio' ? 'Pasar a Estudio' : 'Volver a Taller', mensaje, [
      { text: 'Volver', style: 'cancel' },
      { text: destino === 'estudio' ? 'Pasar a Estudio' : 'Volver a Taller', onPress: cambiar },
    ]);
  };

  const cambiar = async () => {
    setCambiando(true);
    const resultado = await intentar(() => cambiarPlan(destino));
    setCambiando(false);
    if (!resultado.ok) {
      haptics.error();
      alerta('No se pudo cambiar el plan', mensajeDeError(resultado.error, 'Intentá de nuevo.'));
      return;
    }
    const nuevo = resultado.valor;
    queryClient.setQueryData(['perfiles', 'yo'], nuevo);
    setProfile(aPerfilDeLaApp(nuevo, profile));
    // Las métricas y los límites dependen del plan
    queryClient.invalidateQueries({ queryKey: ['metricas'] });
    queryClient.invalidateQueries({ queryKey: ['catalogo', 'limites'] });
    haptics.success();
  };

  const total = cobrado.data ?? 0;
  const ahorroTarifa = Math.round((total * PUNTOS_DE_DIFERENCIA) / 100);
  const ahorroNeto = ahorroTarifa - SUSCRIPCION;

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={24} color={colors.ink.DEFAULT} />
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">Tu plan</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerClassName="gap-4 p-5">
          {isDemo ? (
            <Text className="text-cuerpo text-stone-800">Con la cuenta de demostración se ve la comparación; el cambio de plan necesita una cuenta real.</Text>
          ) : perfil.isPending ? (
            <Skeleton height={60} radius={12} />
          ) : perfil.isError ? (
            <ErrorState onRetry={() => perfil.refetch()} error={perfil.error} />
          ) : (
            <View className="gap-1 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
              <Text className="text-meta font-semibold uppercase tracking-wide text-stone-700">Plan actual</Text>
              <Text className="font-serif text-encabezado text-ink">{plan === 'estudio' ? 'Estudio' : 'Taller'}</Text>
              <Text className="text-cuerpo text-stone-800">
                {plan === 'estudio' ? `Tarifa del 5 % · ${crc(SUSCRIPCION)} al mes` : 'Gratis · tarifa del 8 %'}
              </Text>
            </View>
          )}

          {!isDemo && plan === 'taller' && cobrado.data !== undefined && (
            <View className="gap-1 rounded-xl bg-sage/10 p-4">
              <Text className="text-cuerpo font-semibold text-ink">Con tus números</Text>
              <Text className="text-cuerpo text-ink">
                {total === 0
                  ? `Todavía no cobraste pedidos este mes. Estudio se paga solo a partir de unos ${crc(85000)} al mes en pedidos.`
                  : ahorroNeto > 0
                    ? `En los últimos 30 días cobraste ${crc(total)}. Con Estudio habrías pagado ${crc(ahorroTarifa)} menos de tarifa: ${crc(ahorroNeto)} de ahorro, ya descontada la suscripción.`
                    : `En los últimos 30 días cobraste ${crc(total)}. Con Estudio ahorrarías ${crc(ahorroTarifa)} de tarifa, menos que la suscripción: te conviene a partir de unos ${crc(85000)} al mes.`}
              </Text>
            </View>
          )}

          <View className="gap-3 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
            <View className="flex-row">
              <Text className="flex-1 text-meta font-semibold uppercase tracking-wide text-stone-700"> </Text>
              <Text className="w-24 text-center text-meta font-semibold uppercase tracking-wide text-stone-700">Taller</Text>
              <Text className="w-28 text-center text-meta font-semibold uppercase tracking-wide text-accent-dark">Estudio</Text>
            </View>
            {FILAS.map((f) => (
              <View key={f.que} className="flex-row items-start border-t border-sand-300 pt-3">
                <Text className="flex-1 pr-2 text-cuerpo text-ink">{f.que}</Text>
                <Text className="w-24 text-center text-cuerpo text-stone-800">{f.taller}</Text>
                <Text className="w-28 text-center text-cuerpo font-semibold text-ink">{f.estudio}</Text>
              </View>
            ))}
            <View className="flex-row items-start border-t border-sand-300 pt-3">
              <Text className="flex-1 pr-2 text-cuerpo text-ink">Precio</Text>
              <Text className="w-24 text-center text-cuerpo text-stone-800">Gratis</Text>
              <Text className="w-28 text-center text-cuerpo font-semibold text-ink">{crc(SUSCRIPCION)} al mes</Text>
            </View>
          </View>

          <View className="flex-row gap-3 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
            <Ionicons name="shield-checkmark" size={20} color={colors.sage} />
            <Text className="flex-1 text-meta text-ink">{SIEMPRE}</Text>
          </View>

          {!isDemo && perfil.data && (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={confirmar}
                disabled={cambiando}
                className={`items-center rounded-full py-3.5 ${destino === 'estudio' ? 'bg-accent' : 'bg-sand-200'} ${cambiando ? 'opacity-50' : ''}`}>
                {cambiando ? (
                  <ActivityIndicator color={destino === 'estudio' ? colors.sand[50] : colors.ink.DEFAULT} />
                ) : (
                  <Text className={`text-destacado font-semibold ${destino === 'estudio' ? 'text-sand-50' : 'text-ink'}`}>
                    {destino === 'estudio' ? 'Pasar a Estudio' : 'Volver a Taller'}
                  </Text>
                )}
              </Pressable>
              <Text className="text-center text-meta text-stone-700">
                En la demostración el cambio es inmediato y no se cobra. Con la pasarela real, Estudio se cobrará cada mes.
              </Text>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
