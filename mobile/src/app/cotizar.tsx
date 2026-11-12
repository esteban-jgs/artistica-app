import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useConfirmarSalida } from '@/lib/confirmar-salida';
import { haptics } from '@/lib/haptics';
import { api } from '@/lib/api';
import type { Servicio } from '@/lib/artistas';
import type { Consulta } from '@/lib/consultas';
import { intentar, mensajeDeError } from '@/lib/intentar';
import { cotizar, type DatosCotizacion, type Pedido, useAccionesPedido } from '@/lib/pedidos';
import {
  artistNetOf,
  balanceOf,
  deliveryDateIn,
  DEPOSIT_OPTIONS,
  depositOf,
  formatColones,
  MIN_PRICE,
  type Quote,
  SERVICE_FEE_PERCENT,
  useCommissionsStore,
} from '@/stores/commissions-store';
import { hasForbiddenContact, useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const MAX_REVISIONS = 5;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-meta font-semibold uppercase text-stone-700">{label}</Text>
      {children}
    </View>
  );
}

// La version con los datos de prueba de la demo
function CotizarDemo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const commission = useCommissionsStore((state) => state.commissions.find((item) => item.id === id));
  const sendQuote = useCommissionsStore((state) => state.sendQuote);
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [revisions, setRevisions] = useState(2);
  const [deliveryDate, setDeliveryDate] = useState(deliveryDateIn(14));
  const [depositPercent, setDepositPercent] = useState(50);

  if (!commission) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-sand-100">
        <Text className="text-cuerpo text-stone-700">Este encargo ya no existe.</Text>
      </SafeAreaView>
    );
  }

  const amount = Number(price.replace(/\D/g, ''));
  const quote: Quote = { description: description.trim(), price: amount, revisions, deliveryDate, depositPercent };
  const error = (() => {
    if (description.trim() === '') return 'Describí qué incluye la pieza.';
    if (hasForbiddenContact(description))
      return 'No se permiten teléfonos ni WhatsApp: el contacto va por la plataforma.';
    if (amount < MIN_PRICE) return `El precio mínimo de un pedido es ${formatColones(MIN_PRICE)}.`;
    if (deliveryDate.trim() === '') return 'Indicá la fecha de entrega.';
    return null;
  })();

  const submit = () => {
    if (error) return;
    sendQuote(commission.id, quote);
    router.back();
  };

  const inputClass = 'rounded-xl bg-sand-50 px-4 py-3 text-destacado text-ink';

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">Cotización</Text>
          <Pressable
            accessibilityRole="button"
            onPress={submit}
            disabled={error !== null}
            className={error === null ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-accent/40 px-4 py-2'}>
            <Text className="text-cuerpo font-semibold text-sand-50">Enviar</Text>
          </Pressable>
        </View>

        <KeyboardAvoidingView className="flex-1" behavior="padding">
          <ScrollView
            contentContainerClassName="gap-5 p-5"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View className="gap-1 rounded-2xl bg-sand-50 p-4">
              <Text className="text-meta text-stone-700">Consulta de {commission.counterpart.name}</Text>
              <Text className="text-cuerpo text-ink">{commission.idea}</Text>
            </View>

            <Field label="Qué incluye">
              <TextInput
                accessibilityLabel="Qué incluye la pieza"
                value={description}
                onChangeText={setDescription}
                placeholder="Técnica, tamaño, formato de entrega…"
                placeholderTextColor={colors.stone[700]}
                multiline
                maxLength={500}
                className={`${inputClass} min-h-24`}
                textAlignVertical="top"
              />
            </Field>

            <Field label="Precio total">
              <View className="flex-row items-center rounded-xl bg-sand-50 px-4">
                <Text className="text-destacado text-stone-700">₡</Text>
                <TextInput
                  accessibilityLabel="Precio total en colones"
                  value={price}
                  onChangeText={(text) => setPrice(text.replace(/\D/g, ''))}
                  placeholder="35000"
                  placeholderTextColor={colors.stone[700]}
                  keyboardType="number-pad"
                  maxLength={8}
                  className="flex-1 py-3 pl-1 text-destacado text-ink"
                />
              </View>
            </Field>

            <View className="flex-row gap-3">
              <View className="flex-1">
                <Field label="Revisiones">
                  <View className="flex-row items-center justify-between rounded-xl bg-sand-50 px-2 py-1.5">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setRevisions((value) => Math.max(0, value - 1))}
                      hitSlop={6}
                      accessibilityLabel="Menos revisiones"
                      className="h-9 w-9 items-center justify-center rounded-full bg-sand-200">
                      <Ionicons name="remove" size={18} color={colors.ink.DEFAULT} />
                    </Pressable>
                    <Text className="text-destacado font-semibold text-ink">{revisions}</Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setRevisions((value) => Math.min(MAX_REVISIONS, value + 1))}
                      hitSlop={6}
                      accessibilityLabel="Más revisiones"
                      className="h-9 w-9 items-center justify-center rounded-full bg-sand-200">
                      <Ionicons name="add" size={18} color={colors.ink.DEFAULT} />
                    </Pressable>
                  </View>
                </Field>
              </View>
              <View className="flex-1">
                <Field label="Entrega">
                  <TextInput
                    accessibilityLabel="Fecha de entrega"
                    value={deliveryDate}
                    onChangeText={setDeliveryDate}
                    maxLength={30}
                    className={inputClass}
                  />
                </Field>
              </View>
            </View>

            <Field label="Anticipo">
              <View className="flex-row gap-2">
                {DEPOSIT_OPTIONS.map((option) => (
                  <Pressable
                    accessibilityRole="button"
                    key={option}
                    onPress={() => setDepositPercent(option)}
                    className={
                      option === depositPercent
                        ? 'flex-1 items-center rounded-full bg-accent py-2'
                        : 'flex-1 items-center rounded-full bg-sand-50 py-2'
                    }>
                    <Text
                      className={option === depositPercent ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                      {option}%
                    </Text>
                  </Pressable>
                ))}
              </View>
            </Field>

            {amount >= MIN_PRICE && (
              <View className="gap-2 rounded-2xl bg-sand-50 p-4">
                <View className="flex-row justify-between">
                  <Text className="text-cuerpo text-stone-800">Anticipo al aceptar</Text>
                  <Text className="text-cuerpo text-ink">{formatColones(depositOf(quote))}</Text>
                </View>
                <View className="flex-row justify-between">
                  <Text className="text-cuerpo text-stone-800">Saldo al aprobar</Text>
                  <Text className="text-cuerpo text-ink">{formatColones(balanceOf(quote))}</Text>
                </View>
                <View className="flex-row justify-between border-t border-sand-300 pt-2">
                  <Text className="text-cuerpo font-semibold text-ink">Recibís (tarifa de {SERVICE_FEE_PERCENT}%)</Text>
                  <Text className="text-cuerpo font-bold text-ink">{formatColones(artistNetOf(quote))}</Text>
                </View>
              </View>
            )}

            {error && (description !== '' || price !== '') && <Text className="text-cuerpo text-accent-dark">{error}</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

// Dias hasta la entrega estimada; se manda como fecha a las 18:00 de Costa Rica
const PLAZOS = [7, 14, 21, 30];

// "24/12/2026" y "19:30" a la fecha con hora de Costa Rica que espera la API, o null
function fechaEvento(dia: string, hora: string) {
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dia.trim());
  const h = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
  if (!d || !h) return null;
  const [dd, mm, aaaa, hh, mi] = [d[1], d[2], d[3], h[1], h[2]].map(Number);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || hh > 23 || mi > 59) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = `${aaaa}-${pad(mm)}-${pad(dd)}T${pad(hh)}:${pad(mi)}:00-06:00`;
  const fecha = new Date(iso);
  // Descarta fechas que no existen, como el 31 de febrero: el dia tiene que coincidir
  const mediodia = new Date(`${aaaa}-${pad(mm)}-${pad(dd)}T12:00:00-06:00`);
  if (Number.isNaN(fecha.getTime()) || Number.isNaN(mediodia.getTime()) || mediodia.getUTCDate() !== dd) return null;
  return { iso, fecha };
}

function fechaEntrega(dias: number) {
  const fecha = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);
  const dia = fecha.toISOString().slice(0, 10);
  return `${dia}T18:00:00-06:00`;
}

// Cotizar una consulta (POST /consultas/{id}/cotizacion) o corregir la
// cotizacion de un pedido todavia sin pagar (PUT /pedidos/{id}/cotizacion)
function CotizarApi({ consultaId, pedidoId }: { consultaId?: string; pedidoId?: string }) {
  const queryClient = useQueryClient();
  const acciones = useAccionesPedido(pedidoId ?? '');
  const previo = pedidoId ? queryClient.getQueryData<Pedido>(['pedidos', pedidoId]) : undefined;
  const [description, setDescription] = useState(previo?.descripcion ?? '');
  const [price, setPrice] = useState(previo ? String(Math.round(Number(previo.monto_total))) : '');
  const [depositPercent, setDepositPercent] = useState(
    previo?.anticipo_porcentaje ? Math.round(Number(previo.anticipo_porcentaje)) : 50,
  );
  const [plazo, setPlazo] = useState(14);
  // El tipo: el del pedido al corregir, o el del servicio de la consulta, o encargo
  const consulta = consultaId ? queryClient.getQueryData<Consulta>(['consultas', consultaId]) : undefined;
  const servicio = useQuery({
    queryKey: ['servicios', consulta?.servicio_id],
    queryFn: () => api<Servicio>(`/servicios/${consulta?.servicio_id}`),
    enabled: Boolean(consulta?.servicio_id),
  });
  const [tipoElegido, setTipoElegido] = useState<'encargo' | 'evento' | null>(null);
  const tipo = tipoElegido ?? (previo?.tipo === 'evento' || servicio.data?.tipo === 'evento' ? 'evento' : 'encargo');
  const previaFecha = previo?.fecha_evento ? new Date(previo.fecha_evento) : null;
  const [dia, setDia] = useState(
    previaFecha
      ? previaFecha.toLocaleDateString('es-CR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          timeZone: 'America/Costa_Rica',
        })
      : '',
  );
  const [hora, setHora] = useState(
    previaFecha
      ? previaFecha.toLocaleTimeString('es-CR', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'America/Costa_Rica',
        })
      : '',
  );
  const [lugar, setLugar] = useState(previo?.lugar_evento ?? '');
  const evento = tipo === 'evento' ? fechaEvento(dia, hora) : null;
  // La hora se toma al abrir: el render tiene que ser puro (la API vuelve a validar al enviar)
  const [ahora] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const permitirSalida = useConfirmarSalida(
    description !== (previo?.descripcion ?? '') || price !== (previo ? String(Math.round(Number(previo.monto_total))) : ''),
  );

  const amount = Number(price.replace(/\D/g, ''));
  const error = (() => {
    if (description.trim() === '') return 'Describí qué incluye la pieza.';
    if (hasForbiddenContact(description))
      return 'No se permiten teléfonos ni WhatsApp: el contacto va por la plataforma.';
    if (amount < MIN_PRICE) return `El precio mínimo de un pedido es ${formatColones(MIN_PRICE)}.`;
    if (tipo === 'evento') {
      if (!evento) return 'Indicá la fecha (dd/mm/aaaa) y la hora (hh:mm) del evento.';
      if (evento.fecha.getTime() <= ahora) return 'La fecha del evento tiene que ser futura.';
      if (hasForbiddenContact(lugar)) return 'No se permiten teléfonos ni WhatsApp en el lugar.';
    }
    return null;
  })();

  const submit = async () => {
    if (error || sending) return;
    const datos: DatosCotizacion = {
      descripcion: description.trim(),
      monto_total: String(amount),
      anticipo_porcentaje: String(depositPercent),
      ...(tipo === 'evento' && evento
        ? { fecha_evento: evento.iso, ...(lugar.trim() ? { lugar_evento: lugar.trim() } : {}) }
        : { fecha_entrega_estimada: fechaEntrega(plazo) }),
    };
    setSending(true);
    setServerError(null);
    // Contraoferta sobre un pedido, o primera cotizacion desde la consulta
    const enviar = pedidoId ? () => acciones.contraoferta.mutateAsync(datos) : () => cotizar(consultaId ?? '', datos, tipo);
    const resultado = await intentar(enviar);
    if (!resultado.ok) {
      haptics.error();
      setServerError(mensajeDeError(resultado.error, 'No pudimos enviar la cotización.'));
      setSending(false);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['pedidos'] });
    queryClient.invalidateQueries({ queryKey: ['consultas'] });
    haptics.success();
    permitirSalida();
    router.replace({ pathname: '/comision/[id]', params: { id: resultado.valor.id } });
  };

  const anticipo = Math.round((amount * depositPercent) / 100);
  const inputClass = 'rounded-xl bg-sand-50 px-4 py-3 text-destacado text-ink';

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={sending}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">{pedidoId ? 'Corregir cotización' : 'Cotización'}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={submit}
            disabled={error !== null || sending}
            className={
              error === null && !sending ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-accent/40 px-4 py-2'
            }>
            {sending ? (
              <ActivityIndicator size="small" color={colors.sand[50]} />
            ) : (
              <Text className="text-cuerpo font-semibold text-sand-50">Enviar</Text>
            )}
          </Pressable>
        </View>

        <KeyboardAvoidingView className="flex-1" behavior="padding">
          <ScrollView contentContainerClassName="gap-5 p-5" keyboardShouldPersistTaps="handled">
            {!pedidoId && (
              <View className="flex-row gap-2">
                {(['encargo', 'evento'] as const).map((item) => (
                  <Pressable
                    key={item}
                    onPress={() => setTipoElegido(item)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: tipo === item }}
                    className={
                      tipo === item
                        ? 'flex-1 rounded-xl border-2 border-accent bg-sand-50 p-3'
                        : 'flex-1 rounded-xl border-2 border-transparent bg-sand-50 p-3'
                    }>
                    <Text className="text-cuerpo font-semibold text-ink">{item === 'encargo' ? 'Encargo' : 'Evento'}</Text>
                    <Text className="text-meta text-stone-700">
                      {item === 'encargo'
                        ? 'Una pieza con vista previa y archivo final'
                        : 'Con fecha y lugar; el saldo se paga antes'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            <Field label="Qué incluye">
              <TextInput
                accessibilityLabel="Qué incluye"
                value={description}
                onChangeText={setDescription}
                placeholder="Tamaño, técnica, cuántas personas o mascotas, formato de entrega…"
                placeholderTextColor={colors.stone[700]}
                multiline
                maxLength={2000}
                className={`${inputClass} min-h-24`}
                textAlignVertical="top"
              />
            </Field>

            <Field label="Precio total (₡)">
              <TextInput
                accessibilityLabel="Precio total en colones"
                value={price}
                onChangeText={(text) => setPrice(text.replace(/\D/g, ''))}
                keyboardType="number-pad"
                placeholder="45000"
                placeholderTextColor={colors.stone[700]}
                maxLength={9}
                className={inputClass}
              />
            </Field>

            <Field label="Anticipo">
              <View className="flex-row gap-2">
                {DEPOSIT_OPTIONS.map((option) => (
                  <Pressable
                    accessibilityRole="button"
                    key={option}
                    onPress={() => setDepositPercent(option)}
                    className={
                      option === depositPercent
                        ? 'flex-1 items-center rounded-full bg-accent py-2'
                        : 'flex-1 items-center rounded-full bg-sand-50 py-2'
                    }>
                    <Text
                      className={option === depositPercent ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                      {option}%
                    </Text>
                  </Pressable>
                ))}
              </View>
              {amount > 0 && (
                <Text className="text-meta text-stone-700">
                  {tipo === 'evento'
                    ? `El cliente paga ${formatColones(anticipo)} para reservar la fecha y ${formatColones(amount - anticipo)} antes del evento.`
                    : `El cliente paga ${formatColones(anticipo)} para empezar y ${formatColones(amount - anticipo)} al aprobar la vista previa.`}
                </Text>
              )}
            </Field>

            {tipo === 'evento' ? (
              <Field label="Fecha y lugar del evento">
                <View className="flex-row gap-2">
                  <TextInput
                    accessibilityLabel="Fecha del evento"
                    value={dia}
                    onChangeText={setDia}
                    placeholder="dd/mm/aaaa"
                    placeholderTextColor={colors.stone[700]}
                    keyboardType="numbers-and-punctuation"
                    maxLength={10}
                    className={`${inputClass} flex-1`}
                  />
                  <TextInput
                    accessibilityLabel="Hora del evento"
                    value={hora}
                    onChangeText={setHora}
                    placeholder="hh:mm"
                    placeholderTextColor={colors.stone[700]}
                    keyboardType="numbers-and-punctuation"
                    maxLength={5}
                    className={`${inputClass} w-24`}
                  />
                </View>
                <TextInput
                  accessibilityLabel="Lugar del evento"
                  value={lugar}
                  onChangeText={setLugar}
                  placeholder="Lugar (opcional)"
                  placeholderTextColor={colors.stone[700]}
                  maxLength={200}
                  className={inputClass}
                />
              </Field>
            ) : (
              <Field label="Entrega estimada">
                <View className="flex-row gap-2">
                  {PLAZOS.map((dias) => (
                    <Pressable
                      accessibilityRole="button"
                      key={dias}
                      onPress={() => setPlazo(dias)}
                      className={
                        dias === plazo
                          ? 'flex-1 items-center rounded-full bg-accent py-2'
                          : 'flex-1 items-center rounded-full bg-sand-50 py-2'
                      }>
                      <Text className={dias === plazo ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                        {dias} días
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </Field>
            )}

            {(error ?? serverError) && <Text className="text-cuerpo text-accent-dark">{error ?? serverError}</Text>}
            <Text className="text-meta text-stone-700">
              La tarifa de servicio de tu plan se descuenta de lo que recibís; el cliente ve el precio total.
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export default function CotizarScreen() {
  const { consultaId, pedidoId } = useLocalSearchParams<{ id?: string; consultaId?: string; pedidoId?: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  return isDemo ? <CotizarDemo /> : <CotizarApi consultaId={consultaId} pedidoId={pedidoId} />;
}
