import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { Avatar } from '@/components/avatar';
import { alerta } from '@/components/dialogo';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { Image } from '@/components/image';
import { ErrorState } from '@/components/empty-state';
import { ResenaPedido } from '@/components/resena-pedido';
import { Skeleton } from '@/components/skeleton';
import { StatusBadge } from '@/components/status-badge';
import { colones } from '@/lib/artistas';
import { haptics } from '@/lib/haptics';
import {
  descargarFinal,
  type EstadoPedido,
  type Pedido,
  proximoPaso,
  useAccionesPedido,
  usePedido,
} from '@/lib/pedidos';
import { colorDe } from '@/lib/publicaciones';
import { useProfileStore } from '@/stores/profile-store';
import {
  artistNetOf,
  balanceOf,
  type Commission,
  type CommissionStatus,
  depositOf,
  formatColones,
  nextStepOf,
  relativeTime,
  SERVICE_FEE_PERCENT,
  useCommissionsStore,
} from '@/stores/commissions-store';
import { colors, NOTE_SHADOW } from '@/theme';

const STEPS: { status: CommissionStatus; label: string; detail: (commission: Commission) => string }[] = [
  { status: 'consulta', label: 'Consulta', detail: () => 'La idea, las referencias y el chat' },
  { status: 'cotizado', label: 'Cotización', detail: () => 'Precio y fecha de entrega' },
  {
    status: 'en_proceso',
    label: 'Anticipo pagado',
    detail: (c) =>
      c.quote ? `${formatColones(depositOf(c.quote))} al aceptar. El trabajo arranca` : 'El trabajo arranca',
  },
  {
    status: 'vista_previa',
    label: 'Vista previa',
    detail: (c) =>
      c.quote ? `Con marca de agua. Se autoriza el saldo de ${formatColones(balanceOf(c.quote))}` : 'Con marca de agua',
  },
  {
    status: 'completado',
    label: 'Aprobado y entregado',
    detail: () => 'Se cobra el saldo y se libera el archivo final',
  },
];

const STEP_ORDER: CommissionStatus[] = STEPS.map((step) => step.status);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3 rounded-2xl bg-sand-50 p-4">
      <Text className="text-meta font-semibold uppercase text-stone-700">{title}</Text>
      {children}
    </View>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-cuerpo text-stone-800">{label}</Text>
      <Text className={strong ? 'text-cuerpo font-bold text-ink' : 'text-cuerpo text-ink'}>{value}</Text>
    </View>
  );
}

function Timeline({ commission }: { commission: Commission }) {
  // Cada estado es un hito alcanzado: el paso en curso es el siguiente
  const rejected = commission.status === 'rechazado';
  const reachedIndex = rejected ? 0 : STEP_ORDER.indexOf(commission.status);
  return (
    <View>
      {STEPS.map((step, index) => {
        const reached = commission.history.find((item) => item.status === step.status);
        const done = index <= reachedIndex;
        const current = !rejected && index === reachedIndex + 1;
        const rejectedStep = rejected && index === 1;
        const isLast = index === STEPS.length - 1;
        let dotClass = 'h-6 w-6 items-center justify-center rounded-full bg-sand-300';
        if (done) dotClass = 'h-6 w-6 items-center justify-center rounded-full bg-sage';
        else if (current) dotClass = 'h-6 w-6 items-center justify-center rounded-full bg-accent';
        else if (rejectedStep) dotClass = 'h-6 w-6 items-center justify-center rounded-full bg-stone-500';
        return (
          <View key={step.status} className="flex-row gap-3">
            <View className="items-center">
              <View className={dotClass}>
                {done || rejectedStep ? (
                  <Ionicons name={done ? 'checkmark' : 'close'} size={14} color={colors.sand[50]} />
                ) : (
                  <Text
                    className={current ? 'text-meta font-bold text-sand-50' : 'text-meta font-bold text-stone-700'}>
                    {index + 1}
                  </Text>
                )}
              </View>
              {!isLast && (
                <View className={index < reachedIndex ? 'w-0.5 flex-1 bg-sage' : 'w-0.5 flex-1 bg-sand-300'} />
              )}
            </View>
            <View className="flex-1 gap-0.5 pb-4">
              <View className="flex-row items-center justify-between">
                <Text
                  className={
                    done || current || rejectedStep ? 'text-cuerpo font-semibold text-ink' : 'text-cuerpo text-stone-700'
                  }>
                  {rejectedStep ? 'Cotización rechazada' : step.label}
                </Text>
                {reached && <Text className="text-meta text-stone-600">{relativeTime(reached.at)}</Text>}
              </View>
              <Text className="text-meta text-stone-700">{step.detail(commission)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Watermarked({ uri, watermark }: { uri: string; watermark: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/ver-obra', params: { image: uri } })}
      className="overflow-hidden rounded-xl">
      <Image source={{ uri }} className="w-full" style={{ aspectRatio: 4 / 3 }} />
      {watermark && (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center bg-ink/10">
          <Text
            className="font-serif text-encabezado italic text-sand-50"
            style={{ opacity: 0.75, transform: [{ rotate: '-24deg' }] }}>
            Artística · vista previa
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function Stars({ value, onChange }: { value: number; onChange?: (stars: number) => void }) {
  return (
    <View className="flex-row justify-center gap-2">
      {[1, 2, 3, 4, 5].map((star) => (
        <Pressable
          key={star}
          onPress={() => onChange?.(star)}
          disabled={!onChange}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={star === 1 ? '1 estrella' : `${star} estrellas`}
          accessibilityState={{ selected: star <= value, disabled: !onChange }}>
          <Ionicons name={star <= value ? 'star' : 'star-outline'} size={30} color={colors.gold} />
        </Pressable>
      ))}
    </View>
  );
}

// La version con los datos de prueba de la demo
function ComisionDemo() {
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const { id } = useLocalSearchParams<{ id: string }>();
  const commission = useCommissionsStore((state) => state.commissions.find((item) => item.id === id));
  const rejectQuote = useCommissionsStore((state) => state.rejectQuote);
  const deliverPreview = useCommissionsStore((state) => state.deliverPreview);
  const approvePreview = useCommissionsStore((state) => state.approvePreview);
  const rate = useCommissionsStore((state) => state.rate);

  if (!commission) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-sand-100">
        <Text className="text-cuerpo text-stone-700">Este encargo ya no existe.</Text>
      </SafeAreaView>
    );
  }

  const { quote, counterpart } = commission;
  const isClient = commission.myRole === 'cliente';
  const step = nextStepOf(commission);
  const openChat = () => router.push({ pathname: '/chat/[id]', params: { id: commission.conversationId } });

  const confirmReject = () =>
    alerta('Rechazar cotización', 'No se te cobra nada y el chat queda abierto por si querés retomarlo.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Rechazar', style: 'destructive', onPress: () => rejectQuote(commission.id) },
    ], { icono: 'close-circle-outline' });

  const confirmApprove = () =>
    quote &&
    alerta(
      'Aprobar vista previa',
      `Se cobra el saldo de ${formatColones(balanceOf(quote))} que ya está autorizado y ${counterpart.name} te libera el archivo final.`,
      [
        { text: 'Todavía no', style: 'cancel' },
        { text: 'Aprobar', onPress: () => approvePreview(commission.id) },
      ],
      { icono: 'checkmark-done-outline' },
    );

  const pickPreview = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (!result.canceled) deliverPreview(commission.id, result.assets[0].uri);
  };

  let action: ReactNode = null;
  if (isClient && commission.status === 'cotizado' && quote) {
    action = (
      <View className="gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/pagar', params: { id: commission.id } })}
          className="items-center rounded-full bg-accent py-3.5">
          <Text className="text-destacado font-semibold text-sand-50">
            Aceptar y pagar anticipo · {formatColones(depositOf(quote))}
          </Text>
        </Pressable>
        <View className="flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            onPress={openChat}
            className="flex-1 items-center rounded-full bg-sand-50 py-3">
            <Text className="text-cuerpo font-semibold text-ink">Contraofertar</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={confirmReject}
            className="flex-1 items-center rounded-full bg-sand-50 py-3">
            <Text className="text-cuerpo font-semibold text-stone-800">Rechazar</Text>
          </Pressable>
        </View>
      </View>
    );
  } else if (isClient && commission.status === 'vista_previa' && quote) {
    action = (
      <View className="gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={confirmApprove}
          className="items-center rounded-full bg-accent py-3.5">
          <Text className="text-destacado font-semibold text-sand-50">
            Aprobar y pagar saldo · {formatColones(balanceOf(quote))}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={openChat} className="items-center rounded-full bg-sand-50 py-3">
          <Text className="text-cuerpo font-semibold text-ink">
            Pedir cambios
          </Text>
        </Pressable>
      </View>
    );
  } else if (!isClient && commission.status === 'consulta') {
    action = (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/cotizar', params: { id: commission.id } })}
        className="items-center rounded-full bg-accent py-3.5">
        <Text className="text-destacado font-semibold text-sand-50">Enviar cotización</Text>
      </Pressable>
    );
  } else if (!isClient && commission.status === 'en_proceso') {
    action = (
      <Pressable
        accessibilityRole="button"
        onPress={pickPreview}
        className="items-center rounded-full bg-accent py-3.5">
        <Text className="text-destacado font-semibold text-sand-50">Entregar vista previa</Text>
      </Pressable>
    );
  }

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <SafeAreaView edges={['bottom']} className="flex-1">
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingTop: headerOffset }}
          contentContainerClassName="gap-4 px-5 pb-6"
          showsVerticalScrollIndicator={false}>
          <View style={NOTE_SHADOW} className="gap-3 rounded-2xl bg-sand-50 p-4">
            <View className="flex-row items-center gap-3">
              <Avatar initial={counterpart.initial} color={counterpart.color} />
              <View className="flex-1">
                <Text className="text-meta text-stone-700">
                  {isClient ? `Pedido a ${counterpart.name}` : `Encargo de ${counterpart.name}`}
                </Text>
                <Text className="text-destacado font-semibold text-ink">{commission.title}</Text>
              </View>
              <StatusBadge status={commission.status} />
            </View>
            <View className={step.mine ? 'rounded-xl bg-accent/10 px-3 py-2' : 'rounded-xl bg-sand-100 px-3 py-2'}>
              <Text className={step.mine ? 'text-cuerpo font-semibold text-accent-dark' : 'text-cuerpo text-stone-800'}>
                {step.text}
              </Text>
            </View>
          </View>

          <Section title="Seguimiento">
            <Timeline commission={commission} />
          </Section>

          {commission.previewImage && (
            <Section title={commission.status === 'completado' ? 'Entrega final' : 'Vista previa'}>
              <Watermarked uri={commission.previewImage} watermark={commission.status !== 'completado'} />
              <Text className="text-meta text-stone-700">
                {commission.status === 'completado'
                  ? 'Archivo final liberado, sin marca de agua.'
                  : 'La marca de agua se quita cuando se aprueba y se cobra el saldo.'}
              </Text>
            </Section>
          )}

          {quote && (
            <Section title="Cotización">
              <Text className="text-cuerpo text-ink">{quote.description}</Text>
              <View className="gap-2 border-t border-sand-300 pt-3">
                <Row label="Entrega" value={quote.deliveryDate} />
                <Row label="Precio total" value={formatColones(quote.price)} strong />
                <Row label={`Anticipo (${quote.depositPercent}%)`} value={formatColones(depositOf(quote))} />
                <Row label="Saldo al aprobar" value={formatColones(balanceOf(quote))} />
                {!isClient && (
                  <Row
                    label={`Recibís (tarifa de ${SERVICE_FEE_PERCENT}%)`}
                    value={formatColones(artistNetOf(quote))}
                    strong
                  />
                )}
              </View>
            </Section>
          )}

          <Section title="La idea">
            <Text className="text-cuerpo text-ink">{commission.idea}</Text>
            {commission.referenceImage && (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/ver-obra', params: { image: commission.referenceImage } })}
                className="flex-row items-center gap-3 rounded-xl bg-sand-100 p-2">
                <Image source={{ uri: commission.referenceImage }} className="h-12 w-12 rounded-lg" />
                <Text className="text-meta font-medium text-stone-800">Referencia adjunta</Text>
              </Pressable>
            )}
          </Section>

          {commission.status === 'completado' && isClient && (
            <Section title={commission.rating ? 'Tu reseña' : 'Calificá el encargo'}>
              <Stars
                value={commission.rating ?? 0}
                onChange={commission.rating ? undefined : (stars) => rate(commission.id, stars)}
              />
              {!commission.rating && (
                <Text className="text-center text-meta text-stone-700">
                  Tu reseña ayuda a que otras personas confíen en {counterpart.name}.
                </Text>
              )}
            </Section>
          )}

          <View className="flex-row gap-3 rounded-2xl border-l-4 border-sage bg-sand-50 p-4" style={NOTE_SHADOW}>
            <Ionicons name="shield-checkmark" size={20} color={colors.sage} />
            <Text className="flex-1 text-meta text-ink">
              {isClient
                ? 'Pago protegido: el anticipo arranca el trabajo y el saldo solo se cobra cuando aprobás la vista previa. Si algo sale mal, podés abrir una disputa.'
                : 'Pago protegido: cobrás el anticipo al aceptar y el saldo queda autorizado desde la vista previa. Todo lo acordado en el chat sirve como evidencia.'}
            </Text>
          </View>
        </Animated.ScrollView>

        {action && <View className="border-t border-sand-300 bg-sand-100 px-5 pb-2 pt-3">{action}</View>}
      </SafeAreaView>

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={24} color={color} />
            </Pressable>
            <Text className="text-destacado font-semibold" style={{ color }}>
              {isClient ? 'Tu pedido' : 'Encargo recibido'}
            </Text>
            <Pressable accessibilityRole="button" onPress={openChat} hitSlop={8} accessibilityLabel="Abrir chat">
              <Ionicons name="chatbubble-ellipses-outline" size={22} color={color} />
            </Pressable>
          </>
        )}
      </FloatingHeader>
    </View>
  );
}

const ESTADO_PEDIDO: Record<EstadoPedido, { label: string; fondo: string; texto: string }> = {
  cotizado: { label: 'Cotizado', fondo: 'rgba(194,101,59,0.14)', texto: colors.accent.dark },
  anticipo_pagado: { label: 'Anticipo pagado', fondo: 'rgba(63,107,99,0.16)', texto: colors.sage },
  en_proceso: { label: 'En proceso', fondo: 'rgba(63,107,99,0.16)', texto: colors.sage },
  vista_previa_entregada: { label: 'Vista previa', fondo: 'rgba(217,154,63,0.2)', texto: '#93641f' },
  saldo_pagado: { label: 'Entregado', fondo: 'rgba(63,107,99,0.16)', texto: colors.sage },
  completado: { label: 'Completado', fondo: 'rgba(139,130,121,0.16)', texto: colors.stone[900] },
  rechazado: { label: 'Rechazado', fondo: 'rgba(139,130,121,0.16)', texto: colors.stone[900] },
  cancelado: { label: 'Cancelado', fondo: 'rgba(139,130,121,0.16)', texto: colors.stone[900] },
  en_disputa: { label: 'En disputa', fondo: 'rgba(194,101,59,0.14)', texto: colors.accent.dark },
};

// Los hitos del encargo (Documento Maestro 2.3), en el orden del backend
const HITOS: { estado: EstadoPedido; label: string }[] = [
  { estado: 'cotizado', label: 'Cotización' },
  { estado: 'anticipo_pagado', label: 'Anticipo pagado' },
  { estado: 'en_proceso', label: 'En proceso' },
  { estado: 'vista_previa_entregada', label: 'Vista previa y saldo autorizado' },
  { estado: 'saldo_pagado', label: 'Entregado' },
  { estado: 'completado', label: 'Completado' },
];

const COBRO_ESTADO: Record<string, string> = {
  pendiente: 'Pendiente',
  autorizado: 'Retenido',
  capturado: 'Cobrado',
  cancelado: 'Liberado',
  vencido: 'Vencido',
  reembolsado: 'Reembolsado',
};

// Los hitos de una obra disponible y de un evento, que no pasan por vista previa
const HITOS_POR_TIPO: Record<Pedido['tipo'], { estado: EstadoPedido; label: string }[]> = {
  encargo: HITOS,
  obra_disponible: [
    { estado: 'cotizado', label: 'Verificación del pago' },
    { estado: 'en_proceso', label: 'Pago reservado' },
    { estado: 'saldo_pagado', label: 'Enviada y cobrada' },
    { estado: 'completado', label: 'Completada' },
  ],
  evento: [
    { estado: 'cotizado', label: 'Cotización' },
    { estado: 'anticipo_pagado', label: 'Fecha reservada' },
    { estado: 'saldo_pagado', label: 'Saldo pagado' },
    { estado: 'completado', label: 'Completado' },
  ],
};

// Estados en los que cada tipo de pedido todavia se puede cancelar (tabla del lote 2)
const CANCELABLES: Record<Pedido['tipo'], EstadoPedido[]> = {
  encargo: ['anticipo_pagado', 'en_proceso', 'vista_previa_entregada'],
  evento: ['anticipo_pagado', 'saldo_pagado'],
  obra_disponible: ['en_proceso'],
};

function fechaCorta(fecha: string | null) {
  if (!fecha) return '';
  return new Date(fecha).toLocaleDateString('es-CR', { day: 'numeric', month: 'long' });
}

function Boton({
  label,
  onPress,
  tono = 'primario',
  cargando,
}: {
  label: string;
  onPress: () => void;
  tono?: 'primario' | 'secundario' | 'peligro';
  cargando?: boolean;
}) {
  const clase = {
    primario: 'items-center rounded-full bg-accent py-3',
    secundario: 'items-center rounded-full bg-sand-200 py-3',
    peligro: 'items-center rounded-full border border-accent py-3',
  }[tono];
  const texto = { primario: 'text-sand-50', secundario: 'text-ink', peligro: 'text-accent-dark' }[tono];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={cargando}
      className={cargando ? `${clase} opacity-60` : clase}>
      {cargando ? (
        <ActivityIndicator color={tono === 'primario' ? colors.sand[50] : colors.accent.DEFAULT} />
      ) : (
        <Text className={`text-cuerpo font-semibold ${texto}`}>{label}</Text>
      )}
    </Pressable>
  );
}

// Un pedido con los datos de la API. Cada parte ve solo sus acciones
function ComisionApi({ id }: { id: string }) {
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const pedido = usePedido(id);
  const acciones = useAccionesPedido(id);
  const [motivo, setMotivo] = useState('');
  const [guia, setGuia] = useState('');
  const [disputando, setDisputando] = useState(false);
  const datos: Pedido | undefined = pedido.data;

  const fallo = (titulo: string) => (cause: Error) => {
    haptics.error();
    alerta(titulo, cause.message);
  };

  const elegirFoto = async () => {
    const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permiso.granted) return null;
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled) return null;
    return { uri: r.assets[0].uri, width: r.assets[0].width, height: r.assets[0].height };
  };

  const subirVistaPrevia = async () => {
    const foto = await elegirFoto();
    if (foto)
      acciones.vistaPrevia.mutate(
        { foto },
        { onSuccess: () => haptics.success(), onError: fallo('No se pudo subir la vista previa') },
      );
  };

  const subirFinal = async () => {
    const foto = await elegirFoto();
    if (foto)
      acciones.final.mutate(foto, {
        onSuccess: () => haptics.success(),
        onError: fallo('No se pudo subir el archivo final'),
      });
  };

  const confirmar = (titulo: string, mensaje: string, accion: () => void, destructivo = false) =>
    alerta(
      titulo,
      mensaje,
      [
        { text: 'Volver', style: 'cancel' },
        { text: titulo, style: destructivo ? 'destructive' : 'default', onPress: accion },
      ],
      { icono: destructivo ? 'close-circle-outline' : 'checkmark-done-outline' },
    );

  const header = (
    <FloatingHeader scrollY={scrollY}>
      {(color) => (
        <>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={24} color={color} />
          </Pressable>
          <Text className="text-destacado font-semibold" style={{ color }}>
            Encargo
          </Text>
          <View style={{ width: 24 }} />
        </>
      )}
    </FloatingHeader>
  );

  if (!datos) {
    return (
      <View className="flex-1 bg-sand-100">
        <AppBackground scrollY={scrollY} />
        <View className="gap-4 px-5" style={{ paddingTop: headerOffset + 16 }}>
          {pedido.isError ? (
            <ErrorState onRetry={() => pedido.refetch()} error={pedido.error} />
          ) : (
            <View className="gap-3 rounded-xl bg-sand-50 p-5" style={NOTE_SHADOW}>
              <Skeleton width="60%" height={18} />
              <Skeleton width="90%" height={14} />
              <Skeleton width="40%" height={14} />
            </View>
          )}
        </View>
        {header}
      </View>
    );
  }

  const cliente = datos.soy === 'cliente';
  const otro = cliente ? datos.artista : datos.cliente;
  // Un estado que la app no conoce se muestra legible, sin romper la pantalla
  const estado = ESTADO_PEDIDO[datos.estado] ?? {
    label: String(datos.estado).replace(/_/g, ' '),
    fondo: 'rgba(139,130,121,0.16)',
    texto: colors.stone[900],
  };
  const paso = proximoPaso(datos);
  const hitos = HITOS_POR_TIPO[datos.tipo];
  const indiceActual = hitos.findIndex((h) => h.estado === datos.estado);
  const esEncargo = datos.tipo === 'encargo';
  const esObra = datos.tipo === 'obra_disponible';
  const esEvento = datos.tipo === 'evento';
  const cobroTotal = datos.cobros.find((c) => c.tipo === 'total');
  const hayVistaPrevia = datos.vistas_previas.length > 0;
  const total = Number(datos.monto_total);
  const anticipo = Math.round((total * Number(datos.anticipo_porcentaje ?? 0)) / 100);
  // Cualquiera de las dos partes puede abrir una disputa (lo permite el backend)
  const puedeDisputar =
    !datos.disputa &&
    (datos.estado === 'vista_previa_entregada' ||
      (datos.estado === 'saldo_pagado' && (!datos.disputable_hasta || new Date(datos.disputable_hasta) > new Date())));

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerOffset + 8 }}
        contentContainerClassName="gap-5 px-5 pb-12"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={pedido.isRefetching}
            onRefresh={() => pedido.refetch()}
            progressViewOffset={headerOffset}
            colors={[colors.accent.DEFAULT]}
          />
        }>
        <View className="gap-3 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
          <View className="flex-row items-center gap-3">
            <Pressable
              accessibilityRole="button"
              onPress={() => otro.es_artista && router.push({ pathname: '/artista/[id]', params: { id: otro.handle } })}
              className="flex-1 flex-row items-center gap-3">
              <Avatar initial={otro.nombre.charAt(0).toUpperCase()} color={colorDe(otro.handle)} uri={otro.foto_url} />
              <View className="flex-1">
                <Text className="text-meta text-stone-700">{cliente ? 'Encargo a' : 'Encargo de'}</Text>
                <Text className="font-semibold text-ink">{otro.nombre}</Text>
              </View>
            </Pressable>
            <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: estado.fondo }}>
              <Text className="text-meta font-semibold uppercase" style={{ color: estado.texto }}>
                {estado.label}
              </Text>
            </View>
          </View>
          <Text className="text-cuerpo text-stone-800">{datos.descripcion}</Text>
          <View className="gap-1 border-t border-sand-200 pt-3">
            <View className="flex-row justify-between">
              <Text className="text-cuerpo text-stone-700">Total</Text>
              <Text className="text-cuerpo font-semibold text-ink">{colones(datos.monto_total)}</Text>
            </View>
            {esObra ? (
              <Text className="text-meta text-stone-700">
                El total queda reservado y se cobra cuando el artista envía la obra.
              </Text>
            ) : (
              <>
                <View className="flex-row justify-between">
                  <Text className="text-cuerpo text-stone-700">
                    Anticipo ({Math.round(Number(datos.anticipo_porcentaje ?? 0))}%)
                  </Text>
                  <Text className="text-cuerpo text-ink">{colones(String(anticipo))}</Text>
                </View>
                <View className="flex-row justify-between">
                  <Text className="text-cuerpo text-stone-700">
                    {esEvento ? 'Saldo antes del evento' : 'Saldo al aprobar'}
                  </Text>
                  <Text className="text-cuerpo text-ink">{colones(String(total - anticipo))}</Text>
                </View>
              </>
            )}
            {datos.fecha_evento && (
              <View className="flex-row justify-between">
                <Text className="text-cuerpo text-stone-700">Fecha del evento</Text>
                <Text className="text-cuerpo text-ink">{fechaCorta(datos.fecha_evento)}</Text>
              </View>
            )}
            {datos.lugar_evento && (
              <View className="flex-row justify-between">
                <Text className="text-cuerpo text-stone-700">Lugar</Text>
                <Text className="text-cuerpo text-ink">{datos.lugar_evento}</Text>
              </View>
            )}
            {datos.guia_envio && (
              <View className="flex-row justify-between">
                <Text className="text-cuerpo text-stone-700">Guía de envío</Text>
                <Text className="text-cuerpo font-semibold text-ink">{datos.guia_envio}</Text>
              </View>
            )}
            {datos.fecha_entrega_estimada && (
              <View className="flex-row justify-between">
                <Text className="text-cuerpo text-stone-700">Entrega estimada</Text>
                <Text className="text-cuerpo text-ink">{fechaCorta(datos.fecha_entrega_estimada)}</Text>
              </View>
            )}
            {!cliente && (
              <Text className="mt-1 text-meta text-stone-700">
                La tarifa de servicio ({Math.round(Number(datos.tarifa_porcentaje))}%) se descuenta de lo que recibís.
              </Text>
            )}
          </View>
        </View>

        {/* Papel solido sobre el corcho: un tinte translucido ahi no se lee. Lo
            que le toca a quien mira lleva el borde terracota */}
        <View
          style={NOTE_SHADOW}
          className={
            paso.mio
              ? 'flex-row items-center gap-2 rounded-xl border-l-4 border-accent bg-sand-50 px-4 py-3'
              : 'flex-row items-center gap-2 rounded-xl bg-sand-50 px-4 py-3'
          }>
          <Ionicons
            name={paso.mio ? 'arrow-forward-circle' : 'time-outline'}
            size={18}
            color={paso.mio ? colors.accent.DEFAULT : colors.stone[700]}
          />
          <Text
            className={paso.mio ? 'flex-1 text-cuerpo font-semibold text-accent-dark' : 'flex-1 text-cuerpo text-stone-800'}>
            {paso.texto}
          </Text>
        </View>

        {indiceActual >= 0 && (
          <View className="gap-2 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
            {hitos.map((hito, index) => (
              <View key={hito.estado} className="flex-row items-center gap-3">
                <Ionicons
                  name={
                    index < indiceActual
                      ? 'checkmark-circle'
                      : index === indiceActual
                        ? 'radio-button-on'
                        : 'ellipse-outline'
                  }
                  size={18}
                  color={index <= indiceActual ? colors.sage : colors.stone[500]}
                />
                <Text className={index === indiceActual ? 'text-cuerpo font-semibold text-ink' : 'text-cuerpo text-stone-700'}>
                  {hito.label}
                </Text>
              </View>
            ))}
          </View>
        )}

        {hayVistaPrevia && (
          <View className="gap-2">
            <Text className="px-1 text-meta font-semibold uppercase text-sand-50">Vista previa</Text>
            {datos.vistas_previas.map((vista) => (
              <Pressable
                accessibilityRole="button"
                key={vista.id}
                onPress={() =>
                  router.push({
                    pathname: '/ver-obra',
                    params: { image: vista.imagen.url, caption: vista.nota ?? undefined },
                  })
                }
                className="overflow-hidden rounded-xl"
                style={NOTE_SHADOW}>
                <Watermarked uri={vista.imagen.miniatura_url ?? vista.imagen.url} watermark />
                {vista.nota && <Text className="bg-sand-50 p-3 text-cuerpo text-stone-800">{vista.nota}</Text>}
              </Pressable>
            ))}
          </View>
        )}

        {datos.cobros.length > 0 && (
          <View className="gap-2 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
            <Text className="text-cuerpo font-semibold text-ink">Pagos</Text>
            {datos.cobros.map((c) => (
              <View key={c.id} className="flex-row justify-between">
                <Text className="text-cuerpo capitalize text-stone-700">{c.tipo}</Text>
                <Text className="text-cuerpo text-ink">
                  {colones(c.monto)} · {COBRO_ESTADO[c.estado] ?? c.estado}
                </Text>
              </View>
            ))}
            <Text className="text-meta text-stone-700">El dinero queda protegido hasta que el trabajo se aprueba.</Text>
          </View>
        )}

        {datos.disputa && (
          <View className="gap-1 rounded-xl border-l-4 border-accent bg-sand-50 p-4" style={NOTE_SHADOW}>
            <Text className="text-cuerpo font-semibold text-accent-dark">
              Disputa abierta por {datos.disputa.abierta_por.nombre}
            </Text>
            <Text className="text-cuerpo text-stone-800">{datos.disputa.motivo}</Text>
            {datos.disputa.resolucion && (
              <Text className="text-cuerpo text-stone-800">Resolución: {datos.disputa.resolucion}</Text>
            )}
          </View>
        )}

        <View className="gap-3">
          {cliente && datos.estado === 'cotizado' && !esObra && (
            <>
              <Boton
                label={`Pagar anticipo de ${colones(String(anticipo))}`}
                onPress={() => router.push({ pathname: '/pagar', params: { id, cobro: 'anticipo' } })}
              />
              <Boton
                label="Rechazar cotización"
                tono="secundario"
                cargando={acciones.rechazar.isPending}
                onPress={() =>
                  confirmar(
                    'Rechazar',
                    'No se te cobra nada. El chat queda abierto por si querés retomarlo.',
                    () => acciones.rechazar.mutate(undefined, { onError: fallo('No se pudo rechazar') }),
                    true,
                  )
                }
              />
            </>
          )}
          {!cliente && datos.estado === 'cotizado' && !esObra && (
            <Boton
              label="Corregir cotización"
              tono="secundario"
              onPress={() => router.push({ pathname: '/cotizar', params: { pedidoId: id } })}
            />
          )}
          {!cliente && datos.estado === 'anticipo_pagado' && esEncargo && (
            <Boton
              label="Empezar a trabajar"
              cargando={acciones.iniciar.isPending}
              onPress={() =>
                acciones.iniciar.mutate(undefined, {
                  onSuccess: () => haptics.success(),
                  onError: fallo('No se pudo iniciar'),
                })
              }
            />
          )}
          {!cliente && datos.estado === 'en_proceso' && esEncargo && !hayVistaPrevia && (
            <Boton label="Subir vista previa" cargando={acciones.vistaPrevia.isPending} onPress={subirVistaPrevia} />
          )}
          {cliente && datos.estado === 'en_proceso' && esEncargo && hayVistaPrevia && (
            <Boton
              label={`Autorizar saldo de ${colones(String(total - anticipo))}`}
              onPress={() => router.push({ pathname: '/pagar', params: { id, cobro: 'saldo' } })}
            />
          )}
          {cliente && datos.estado === 'vista_previa_entregada' && (
            <Boton
              label="Aprobar y pagar el saldo"
              cargando={acciones.aprobar.isPending}
              onPress={() =>
                confirmar('Aprobar', 'Se cobra el saldo retenido y el artista sube el archivo final.', () =>
                  acciones.aprobar.mutate(undefined, {
                    onSuccess: () => haptics.success(),
                    onError: fallo('No se pudo aprobar'),
                  }),
                )
              }
            />
          )}
          {!cliente && datos.estado === 'saldo_pagado' && esEncargo && datos.finales.length === 0 && (
            <Boton label="Subir archivo final" cargando={acciones.final.isPending} onPress={subirFinal} />
          )}

          {/* Evento: el saldo se paga antes de la fecha */}
          {cliente && esEvento && datos.estado === 'anticipo_pagado' && (
            <Boton
              label={`Pagar el saldo de ${colones(String(total - anticipo))}`}
              onPress={() => router.push({ pathname: '/pagar', params: { id, cobro: 'saldo' } })}
            />
          )}

          {/* Obra disponible: un 3DS sin confirmar se verifica; el artista la envia con su guia */}
          {cliente && esObra && datos.estado === 'cotizado' && cobroTotal && (
            <Boton
              label="Verificar el pago"
              cargando={acciones.verificar.isPending}
              onPress={() =>
                acciones.verificar.mutate(cobroTotal.id, {
                  onSuccess: (r) =>
                    r.resultado === 'completado'
                      ? haptics.success()
                      : alerta(
                          'Todavía sin confirmar',
                          r.mensaje ?? 'El banco no confirmó el pago. Si no lo completaste, la reserva se libera sola.',
                        ),
                  onError: fallo('No se pudo verificar'),
                })
              }
            />
          )}
          {!cliente && esObra && datos.estado === 'en_proceso' && (
            <View className="gap-2 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
              <Text className="text-cuerpo font-semibold text-ink">Enviar la obra</Text>
              <Text className="text-meta text-stone-700">
                Cargá el número de guía del envío: al guardarlo se cobra lo reservado.
              </Text>
              <TextInput
                accessibilityLabel="Número de guía del envío"
                value={guia}
                onChangeText={setGuia}
                placeholder="Número de guía"
                placeholderTextColor={colors.stone[700]}
                maxLength={100}
                autoCapitalize="characters"
                className="rounded-xl bg-sand-100 px-3 py-3 text-cuerpo text-ink"
              />
              <Boton
                label="Marcar como enviada"
                cargando={acciones.despachar.isPending}
                onPress={() => {
                  if (!guia.trim()) return;
                  confirmar(
                    'Marcar como enviada',
                    `Guía ${guia.trim()}. Al confirmar se cobra lo reservado y no se puede deshacer.`,
                    () =>
                      acciones.despachar.mutate(guia.trim(), {
                        onSuccess: () => haptics.success(),
                        onError: fallo('No se pudo registrar el envío'),
                      }),
                  );
                }}
              />
            </View>
          )}
          {datos.finales.map((final, index) => (
            <Boton
              key={final.id}
              label={datos.finales.length > 1 ? `Descargar archivo final ${index + 1}` : 'Descargar archivo final'}
              tono={cliente ? 'primario' : 'secundario'}
              onPress={() => descargarFinal(id, final.id).catch(fallo('No se pudo descargar'))}
            />
          ))}

          <ResenaPedido pedidoId={id} estado={datos.estado} soy={datos.soy} otroNombre={otro.nombre} />

          {puedeDisputar && !disputando && (
            <Boton
              label={cliente ? 'Tengo un problema con el trabajo' : 'Tengo un problema con este encargo'}
              tono="peligro"
              onPress={() => setDisputando(true)}
            />
          )}
          {disputando && (
            <View className="gap-2 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
              <Text className="text-cuerpo font-semibold text-ink">Contanos qué pasó</Text>
              <TextInput
                accessibilityLabel="Qué pasó con el pedido"
                value={motivo}
                onChangeText={setMotivo}
                placeholder="Moderación revisa el chat, las entregas y los pagos"
                placeholderTextColor={colors.stone[700]}
                multiline
                maxLength={2000}
                className="min-h-20 rounded-xl bg-sand-100 px-3 py-2 text-cuerpo text-ink"
                textAlignVertical="top"
              />
              <Boton
                label="Abrir disputa"
                tono="peligro"
                cargando={acciones.disputa.isPending}
                onPress={() => {
                  if (!motivo.trim()) return;
                  acciones.disputa.mutate(motivo.trim(), {
                    onSuccess: () => setDisputando(false),
                    onError: fallo('No se pudo abrir la disputa'),
                  });
                }}
              />
            </View>
          )}

          {CANCELABLES[datos.tipo].includes(datos.estado) && (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                confirmar(
                  'Cancelar pedido',
                  'Se aplica la política de cancelación: según quién cancela y en qué momento, el anticipo puede no devolverse.',
                  () => acciones.cancelar.mutate(undefined, { onError: fallo('No se pudo cancelar') }),
                  true,
                )
              }
              className="items-center py-2">
              <Text className="text-cuerpo font-semibold text-stone-700">Cancelar pedido</Text>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/chat/[id]', params: { id: datos.consulta_id } })}
            className="flex-row items-center justify-center gap-2 py-2">
            <Ionicons name="chatbubbles-outline" size={16} color={colors.sand[50]} />
            <Text className="text-cuerpo font-semibold text-sand-50">Ir al chat</Text>
          </Pressable>
        </View>
      </Animated.ScrollView>
      {header}
    </View>
  );
}

export default function ComisionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  return isDemo ? <ComisionDemo /> : <ComisionApi id={id} />;
}
