import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { haptics } from '@/lib/haptics';
import { colones, useObra } from '@/lib/artistas';
import { laQuiero, METODOS_DEMO, type Pedido, type ResultadoPago, useAccionesPedido, usePedido } from '@/lib/pedidos';
import { useProfileStore } from '@/stores/profile-store';
import { balanceOf, depositOf, formatColones, useCommissionsStore } from '@/stores/commissions-store';
import { colors } from '@/theme';

const METHODS = [
  { id: 'tarjeta', label: 'Tarjeta terminada en 4242', icon: 'card-outline' as const },
  { id: 'sinpe', label: 'SINPE Móvil', icon: 'phone-portrait-outline' as const },
];

// Lo que tarda la pasarela en confirmar en la demo
const PROCESSING_MS = 1500;

// La version con los datos de prueba de la demo
function PagarDemo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const commission = useCommissionsStore((state) => state.commissions.find((item) => item.id === id));
  const payDeposit = useCommissionsStore((state) => state.payDeposit);
  const [method, setMethod] = useState(METHODS[0].id);
  const [phase, setPhase] = useState<'review' | 'processing' | 'done'>('review');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  if (!commission?.quote) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-sand-100">
        <Text className="text-cuerpo text-stone-700">No hay nada para pagar.</Text>
      </SafeAreaView>
    );
  }

  const quote = commission.quote;
  const deposit = depositOf(quote);

  const pay = () => {
    setPhase('processing');
    timer.current = setTimeout(() => {
      payDeposit(commission.id, method === 'sinpe' ? 'SINPE Móvil' : 'tarjeta');
      haptics.success();
      setPhase('done');
    }, PROCESSING_MS);
  };

  if (phase === 'done') {
    return (
      <SafeAreaView className="flex-1 items-center justify-center gap-3 bg-sand-100 px-8">
        <Ionicons name="checkmark-circle" size={56} color={colors.sage} />
        <Text className="text-center text-titulo font-semibold text-ink">Anticipo pagado</Text>
        <Text className="text-center text-cuerpo text-stone-700">
          {commission.counterpart.name} ya puede empezar. Te avisamos cuando entregue la vista previa.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          className="mt-3 rounded-full bg-accent px-8 py-3">
          <Text className="text-cuerpo font-semibold text-sand-50">Volver al encargo</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={phase === 'processing'}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">Pagar anticipo</Text>
          <View style={{ width: 60 }} />
        </View>

        <ScrollView contentContainerClassName="gap-4 p-5" showsVerticalScrollIndicator={false}>
          <View className="gap-1">
            <Text className="text-meta text-stone-700">Pedido a {commission.counterpart.name}</Text>
            <Text className="text-destacado font-semibold text-ink">{commission.title}</Text>
          </View>

          <View className="gap-2 rounded-2xl bg-sand-50 p-4">
            <View className="flex-row justify-between">
              <Text className="text-cuerpo text-stone-800">Precio acordado</Text>
              <Text className="text-cuerpo text-ink">{formatColones(quote.price)}</Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-cuerpo font-semibold text-ink">Anticipo hoy ({quote.depositPercent}%)</Text>
              <Text className="text-cuerpo font-bold text-ink">{formatColones(deposit)}</Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-cuerpo text-stone-800">Saldo al aprobar la vista previa</Text>
              <Text className="text-cuerpo text-ink">{formatColones(balanceOf(quote))}</Text>
            </View>
          </View>

          <View className="gap-2">
            <Text className="text-meta font-semibold uppercase text-stone-700">Método de pago</Text>
            {METHODS.map((item) => {
              const selected = item.id === method;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setMethod(item.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  className={
                    selected
                      ? 'flex-row items-center gap-3 rounded-2xl border-2 border-accent bg-sand-50 p-4'
                      : 'flex-row items-center gap-3 rounded-2xl border-2 border-transparent bg-sand-50 p-4'
                  }>
                  <Ionicons name={item.icon} size={20} color={colors.ink.DEFAULT} />
                  <Text className="flex-1 text-cuerpo text-ink">{item.label}</Text>
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={selected ? colors.accent.DEFAULT : colors.stone[600]}
                  />
                </Pressable>
              );
            })}
          </View>

          <View className="gap-2 rounded-2xl bg-sage/10 p-4">
            <View className="flex-row items-center gap-2">
              <Ionicons name="shield-checkmark" size={18} color={colors.sage} />
              <Text className="text-cuerpo font-semibold text-ink">Pago protegido por Artística</Text>
            </View>
            <Text className="text-meta text-ink">• El anticipo le paga a {commission.counterpart.name} por empezar.</Text>
            <Text className="text-meta text-ink">• El saldo solo se cobra cuando aprobás la vista previa.</Text>
            <Text className="text-meta text-ink">• Si no entrega lo acordado, podés abrir una disputa.</Text>
          </View>
        </ScrollView>

        <View className="border-t border-sand-300 px-5 pb-2 pt-3">
          <Pressable
            accessibilityRole="button"
            onPress={pay}
            disabled={phase === 'processing'}
            className="flex-row items-center justify-center gap-2 rounded-full bg-accent py-3.5">
            {phase === 'processing' && <ActivityIndicator color={colors.sand[50]} />}
            <Text className="text-destacado font-semibold text-sand-50">
              {phase === 'processing' ? 'Procesando…' : `Pagar ${formatColones(deposit)}`}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

// Paga el anticipo o autoriza el saldo con la pasarela simulada de la demo
function PagarApi({ id, cobro }: { id: string; cobro: 'anticipo' | 'saldo' }) {
  const pedido = usePedido(id);
  const { pago } = useAccionesPedido(id);
  const [metodo, setMetodo] = useState<string>(METODOS_DEMO[0].id);
  const [resultado, setResultado] = useState<ResultadoPago | null>(null);
  const [error, setError] = useState<string | null>(null);
  const datos: Pedido | undefined = pedido.data;
  // El cobro puede no existir hasta pagarlo: se calcula del total y el porcentaje
  const monto = (() => {
    const existente = datos?.cobros.find((c) => c.tipo === cobro)?.monto;
    if (existente) return existente;
    if (!datos) return null;
    const total = Number(datos.monto_total);
    const anticipo = Math.round((total * Number(datos.anticipo_porcentaje ?? 0)) / 100);
    return String(cobro === 'anticipo' ? anticipo : total - anticipo);
  })();

  const pay = async () => {
    setError(null);
    setResultado(null);
    try {
      const r = await pago.mutateAsync({ cobro, metodo });
      setResultado(r);
      if (r.resultado === 'completado') haptics.success();
      else haptics.error();
    } catch (cause) {
      haptics.error();
      setError(cause instanceof Error ? cause.message : 'No pudimos procesar el pago.');
    }
  };

  if (resultado?.resultado === 'completado') {
    return (
      <SafeAreaView className="flex-1 items-center justify-center gap-3 bg-sand-100 px-8">
        <Ionicons name="checkmark-circle" size={56} color={colors.sage} />
        <Text className="text-center text-titulo font-semibold text-ink">
          {cobro === 'anticipo' ? 'Anticipo pagado' : 'Saldo autorizado'}
        </Text>
        <Text className="text-center text-cuerpo text-stone-700">
          {cobro === 'anticipo'
            ? `${datos?.artista.nombre ?? 'El artista'} ya puede empezar. Te avisamos cuando entregue la vista previa.`
            : 'El saldo queda retenido y se cobra recién cuando apruebes el trabajo.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          className="mt-3 rounded-full bg-accent px-8 py-3">
          <Text className="text-cuerpo font-semibold text-sand-50">Volver al encargo</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={pago.isPending}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">
            {cobro === 'anticipo' ? 'Pagar anticipo' : 'Autorizar saldo'}
          </Text>
          <View style={{ width: 60 }} />
        </View>

        <ScrollView contentContainerClassName="gap-5 p-5">
          <View className="items-center gap-1 rounded-2xl bg-sand-50 p-5">
            <Text className="text-meta font-semibold uppercase text-stone-700">
              {cobro === 'anticipo' ? 'Anticipo' : 'Saldo'}
            </Text>
            <Text className="font-serif text-display italic text-ink">{monto ? colones(monto) : '…'}</Text>
            {datos && <Text className="text-center text-meta text-stone-700">{datos.descripcion}</Text>}
          </View>

          <View className="gap-2">
            <Text className="text-meta font-semibold uppercase text-stone-700">Tarjeta de la demo</Text>
            {METODOS_DEMO.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => setMetodo(item.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: metodo === item.id }}
                className={
                  metodo === item.id
                    ? 'flex-row items-center gap-3 rounded-2xl border-2 border-accent bg-sand-50 p-4'
                    : 'flex-row items-center gap-3 rounded-2xl border-2 border-transparent bg-sand-50 p-4'
                }>
                <Ionicons
                  name="card-outline"
                  size={20}
                  color={metodo === item.id ? colors.accent.DEFAULT : colors.stone[700]}
                />
                <View className="flex-1">
                  <Text className="text-cuerpo font-semibold text-ink">{item.label}</Text>
                  <Text className="text-meta text-stone-700">{item.detalle}</Text>
                </View>
              </Pressable>
            ))}
            <Text className="text-meta text-stone-700">
              La pasarela es simulada: ninguna tarjeta real se cobra. Con la verificación del banco se abre su página;
              tocá Aprobar y la app vuelve sola.
            </Text>
          </View>

          {(resultado?.resultado === 'rechazado' || error) && (
            <View className="flex-row items-center gap-2 rounded-xl bg-accent/10 px-4 py-3">
              <Ionicons name="close-circle-outline" size={18} color={colors.accent.DEFAULT} />
              <Text className="flex-1 text-cuerpo text-accent-dark">{resultado?.mensaje ?? error}</Text>
            </View>
          )}
          {resultado?.resultado === 'requiere_accion' && (
            <View className="flex-row items-center gap-2 rounded-xl bg-gold/20 px-4 py-3">
              <Ionicons name="time-outline" size={18} color={colors.ink[700]} />
              <Text className="flex-1 text-cuerpo text-ink">
                El banco todavía no confirmó la verificación. Si la completaste, tocá Pagar otra vez para revisarla.
              </Text>
            </View>
          )}
        </ScrollView>

        <View className="border-t border-sand-300 p-5">
          <Pressable
            accessibilityRole="button"
            onPress={pay}
            disabled={pago.isPending || !datos}
            className={
              pago.isPending
                ? 'items-center rounded-full bg-accent/60 py-3.5'
                : 'items-center rounded-full bg-accent py-3.5'
            }>
            {pago.isPending ? (
              <ActivityIndicator color={colors.sand[50]} />
            ) : (
              <Text className="text-destacado font-semibold text-sand-50">
                {cobro === 'anticipo' ? 'Pagar' : 'Autorizar'} {monto ? colones(monto) : ''}
              </Text>
            )}
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

// "La quiero": reserva una obra disponible autorizando su precio. Se cobra
// cuando el artista la despacha; si la pasarela rechaza, no queda pedido
function PagarObra({
  obraId,
  precio,
  titulo,
  artista,
}: {
  obraId: string;
  precio: string;
  titulo?: string;
  artista?: string;
}) {
  // El precio, el titulo y si sigue a la venta salen del servidor, nunca de
  // los parametros: un enlace armado no puede mostrar un precio distinto al que se cobra
  const obra = useObra(obraId, true);
  const datos = obra.data;
  const precioReal = datos?.precio ?? null;
  const aLaVenta = datos?.estado === 'disponible' && precioReal !== null;
  const queryClient = useQueryClient();
  const [metodo, setMetodo] = useState<string>(METODOS_DEMO[0].id);
  const [resultado, setResultado] = useState<ResultadoPago | null>(null);
  const compra = useMutation({ mutationFn: () => laQuiero(obraId, metodo) });

  const comprar = () => {
    setResultado(null);
    compra.mutate(undefined, {
      onSuccess: (r) => {
        setResultado(r);
        queryClient.invalidateQueries({ queryKey: ['pedidos'] });
        queryClient.invalidateQueries({ queryKey: ['artista'] });
        if (r.resultado === 'completado' && r.pedido) {
          haptics.success();
          router.replace({ pathname: '/comision/[id]', params: { id: r.pedido.id } });
        } else if (r.resultado === 'requiere_accion' && r.pedido) {
          // El 3DS quedo sin confirmar: el pedido existe y se verifica desde ahi
          router.replace({ pathname: '/comision/[id]', params: { id: r.pedido.id } });
        } else {
          haptics.error();
        }
      },
      onError: () => haptics.error(),
    });
  };

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={compra.isPending}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">La quiero</Text>
          <View style={{ width: 60 }} />
        </View>

        <ScrollView contentContainerClassName="gap-5 p-5">
          <View className="items-center gap-1 rounded-2xl bg-sand-50 p-5">
            <Text className="text-meta font-semibold uppercase text-stone-700">{datos?.titulo ?? titulo ?? 'Obra'}</Text>
            <Text className="font-serif text-display italic text-ink">{precioReal ? colones(precioReal) : '…'}</Text>
            {(datos?.artista_handle || artista) && (
              <Text className="text-meta text-stone-700">De {datos ? `@${datos.artista_handle}` : artista}</Text>
            )}
            {datos && !aLaVenta && (
              <Text className="mt-1 text-center text-cuerpo font-semibold text-accent-dark">
                {datos.estado === 'vendida' ? 'Esta obra ya se vendió.' : 'Esta obra no está a la venta.'}
              </Text>
            )}
            {obra.isError && <Text className="mt-1 text-center text-cuerpo text-accent-dark">No pudimos cargar la obra.</Text>}
          </View>
          <Text className="text-cuerpo text-stone-800">
            El monto queda reservado en tu tarjeta y se cobra recién cuando el artista envía la obra. Si no la envía, la
            reserva se libera.
          </Text>

          <View className="gap-2">
            <Text className="text-meta font-semibold uppercase text-stone-700">Tarjeta de la demo</Text>
            {METODOS_DEMO.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => setMetodo(item.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: metodo === item.id }}
                className={
                  metodo === item.id
                    ? 'flex-row items-center gap-3 rounded-2xl border-2 border-accent bg-sand-50 p-4'
                    : 'flex-row items-center gap-3 rounded-2xl border-2 border-transparent bg-sand-50 p-4'
                }>
                <Ionicons
                  name="card-outline"
                  size={20}
                  color={metodo === item.id ? colors.accent.DEFAULT : colors.stone[700]}
                />
                <View className="flex-1">
                  <Text className="text-cuerpo font-semibold text-ink">{item.label}</Text>
                  <Text className="text-meta text-stone-700">{item.detalle}</Text>
                </View>
              </Pressable>
            ))}
          </View>

          {(resultado?.resultado === 'rechazado' || compra.error) && (
            <View className="flex-row items-center gap-2 rounded-xl bg-accent/10 px-4 py-3">
              <Ionicons name="close-circle-outline" size={18} color={colors.accent.DEFAULT} />
              <Text className="flex-1 text-cuerpo text-accent-dark">
                {resultado?.mensaje ?? compra.error?.message ?? 'No se pudo completar la compra.'}
              </Text>
            </View>
          )}
        </ScrollView>

        <View className="border-t border-sand-300 p-5">
          <Pressable
            accessibilityRole="button"
            onPress={comprar}
            disabled={compra.isPending || !aLaVenta}
            className={
              compra.isPending
                ? 'items-center rounded-full bg-accent/60 py-3.5'
                : 'items-center rounded-full bg-accent py-3.5'
            }>
            {compra.isPending ? (
              <ActivityIndicator color={colors.sand[50]} />
            ) : (
              <Text className="text-destacado font-semibold text-sand-50">
                {precioReal ? `Reservar por ${colones(precioReal)}` : 'Cargando la obra…'}
              </Text>
            )}
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

export default function PagarScreen() {
  const { id, cobro, obraId, precio, titulo, artista } = useLocalSearchParams<{
    id: string;
    cobro?: string;
    // "La quiero" de una obra disponible
    obraId?: string;
    precio?: string;
    titulo?: string;
    artista?: string;
  }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  if (isDemo) return <PagarDemo />;
  if (obraId) return <PagarObra obraId={obraId} precio={precio ?? ''} titulo={titulo} artista={artista} />;
  return <PagarApi id={id} cobro={cobro === 'saldo' ? 'saldo' : 'anticipo'} />;
}
