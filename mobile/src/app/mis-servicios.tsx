import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState, ErrorState } from '@/components/empty-state';
import { Skeleton } from '@/components/skeleton';
import { colones, type Servicio } from '@/lib/artistas';
import { useLimites, useMisServicios, useServicios } from '@/lib/catalogo';
import { useConfirmarSalida } from '@/lib/confirmar-salida';
import { haptics } from '@/lib/haptics';
import { hasForbiddenContact } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

// El mismo minimo que un pedido (MONTO_MINIMO_PEDIDO del backend)
const PRECIO_MINIMO = 2500;
const TIPOS: { id: Servicio['tipo']; label: string; detalle: string }[] = [
  { id: 'encargo', label: 'Encargo', detalle: 'Una pieza hecha a pedido' },
  { id: 'evento', label: 'Evento', detalle: 'Con fecha y lugar' },
];

function Formulario({ onListo }: { onListo: () => void }) {
  const { crear } = useServicios();
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [precio, setPrecio] = useState('');
  const [tipo, setTipo] = useState<Servicio['tipo']>('encargo');
  const [error, setError] = useState<string | null>(null);
  const permitirSalida = useConfirmarSalida(titulo.trim() !== '' || descripcion.trim() !== '' || precio !== '');

  const monto = Number(precio);
  const problema = (() => {
    if (titulo.trim() === '') return 'Ponele un nombre al servicio.';
    if (hasForbiddenContact(`${titulo} ${descripcion}`)) return 'No se permiten teléfonos ni WhatsApp.';
    if (monto < PRECIO_MINIMO) return `El precio base mínimo es ${colones(String(PRECIO_MINIMO))}.`;
    return null;
  })();

  const guardar = () => {
    if (problema) return;
    setError(null);
    crear.mutate(
      {
        titulo: titulo.trim(),
        ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
        precio_base: String(monto),
        tipo,
      },
      {
        onSuccess: () => {
          haptics.success();
          permitirSalida();
          onListo();
        },
        // Por ejemplo, el limite de servicios activos del plan Taller
        onError: (cause) => setError(cause.message),
      },
    );
  };

  const inputClass = 'rounded-xl bg-sand-100 px-4 py-3 text-base text-ink';
  return (
    <View className="gap-3 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
      <Text className="text-sm font-semibold text-ink">Nuevo servicio</Text>
      <TextInput
        accessibilityLabel="Nombre del servicio"
        value={titulo}
        onChangeText={setTitulo}
        placeholder="Retrato digital"
        placeholderTextColor={colors.stone[700]}
        maxLength={120}
        className={inputClass}
      />
      <TextInput
        accessibilityLabel="Descripción del servicio"
        value={descripcion}
        onChangeText={setDescripcion}
        placeholder="Qué incluye, tamaños, plazos habituales (opcional)"
        placeholderTextColor={colors.stone[700]}
        multiline
        maxLength={2000}
        className={`${inputClass} min-h-20`}
        textAlignVertical="top"
      />
      <TextInput
        accessibilityLabel="Precio base en colones"
        value={precio}
        onChangeText={(text) => setPrecio(text.replace(/\D/g, ''))}
        placeholder="Precio base en colones"
        placeholderTextColor={colors.stone[700]}
        keyboardType="number-pad"
        maxLength={9}
        className={inputClass}
      />
      <View className="flex-row gap-2">
        {TIPOS.map((item) => (
          <Pressable
            accessibilityRole="button"
            key={item.id}
            onPress={() => setTipo(item.id)}
            className={
              item.id === tipo
                ? 'flex-1 rounded-xl border-2 border-accent bg-sand-50 p-3'
                : 'flex-1 rounded-xl border-2 border-transparent bg-sand-100 p-3'
            }>
            <Text className="text-sm font-semibold text-ink">{item.label}</Text>
            <Text className="text-xs text-stone-700">{item.detalle}</Text>
          </Pressable>
        ))}
      </View>
      {(error ?? (titulo || precio ? problema : null)) && (
        <Text className="text-xs text-accent-dark">{error ?? problema}</Text>
      )}
      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={onListo}
          className="flex-1 items-center rounded-full bg-sand-200 py-3">
          <Text className="text-sm font-semibold text-ink">Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={guardar}
          disabled={problema !== null || crear.isPending}
          className={
            problema === null
              ? 'flex-1 items-center rounded-full bg-accent py-3'
              : 'flex-1 items-center rounded-full bg-accent/40 py-3'
          }>
          {crear.isPending ? (
            <ActivityIndicator color={colors.sand[50]} />
          ) : (
            <Text className="text-sm font-semibold text-sand-50">Publicar servicio</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

// Los servicios del artista (GET /servicios/mios): crear, activar y borrar
export default function MisServiciosScreen() {
  const servicios = useMisServicios(true);
  const limites = useLimites(true);
  const { actualizar, borrar } = useServicios();
  const [creando, setCreando] = useState(false);

  const fallo = (cause: Error) => {
    haptics.error();
    Alert.alert('No se pudo guardar', cause.message);
  };

  const limite = limites.data?.limite_servicios_activos;

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={24} color={colors.ink.DEFAULT} />
          </Pressable>
          <Text className="text-base font-semibold text-ink">Tus servicios</Text>
          <View style={{ width: 24 }} />
        </View>

        <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerClassName="gap-4 p-5" keyboardShouldPersistTaps="handled">
            <Text className="text-sm text-stone-800">
              Lo que los clientes pueden pedirte. Cada servicio activo aparece en tu perfil con un botón para
              solicitarlo.
            </Text>
            {limites.data && (
              <Text className="text-xs text-stone-700">
                {limite === null
                  ? `${limites.data.servicios_activos} activos. Tu plan no tiene límite.`
                  : `${limites.data.servicios_activos} de ${limite} activos en el plan ${limites.data.plan === 'taller' ? 'Taller' : 'Estudio'}.`}
              </Text>
            )}

            {servicios.isPending ? (
              <Skeleton height={72} radius={12} />
            ) : servicios.isError ? (
              <ErrorState onRetry={() => servicios.refetch()} />
            ) : servicios.data.length === 0 && !creando ? (
              <EmptyState
                icon="brush-outline"
                title="Todavía no tenés servicios"
                message="Publicá el primero para que te puedan solicitar un encargo."
                actionLabel="Crear servicio"
                onAction={() => setCreando(true)}
              />
            ) : (
              servicios.data.map((servicio) => (
                <View
                  key={servicio.id}
                  className="flex-row items-center gap-3 rounded-xl bg-sand-50 p-4"
                  style={NOTE_SHADOW}>
                  <View className="flex-1">
                    <Text
                      className={
                        servicio.activo ? 'text-sm font-semibold text-ink' : 'text-sm font-semibold text-stone-600'
                      }>
                      {servicio.titulo}
                    </Text>
                    <Text className="text-xs text-stone-700">
                      {servicio.tipo === 'encargo' ? 'Encargo' : 'Evento'} · desde {colones(servicio.precio_base)}
                      {servicio.activo ? '' : ' · pausado'}
                    </Text>
                  </View>
                  <Switch
                    value={servicio.activo}
                    onValueChange={(activo) =>
                      actualizar.mutate({ id: servicio.id, cambios: { activo } }, { onError: fallo })
                    }
                    trackColor={{ false: colors.sand[300], true: colors.accent.DEFAULT }}
                    thumbColor={colors.sand[50]}
                    accessibilityLabel={servicio.activo ? `Pausar ${servicio.titulo}` : `Activar ${servicio.titulo}`}
                  />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      Alert.alert('Borrar servicio', `"${servicio.titulo}" deja de aparecer en tu perfil.`, [
                        { text: 'Cancelar', style: 'cancel' },
                        {
                          text: 'Borrar',
                          style: 'destructive',
                          onPress: () => borrar.mutate(servicio.id, { onError: fallo }),
                        },
                      ])
                    }
                    hitSlop={8}
                    accessibilityLabel={`Borrar ${servicio.titulo}`}>
                    <Ionicons name="trash-outline" size={20} color={colors.stone[700]} />
                  </Pressable>
                </View>
              ))
            )}

            {creando ? (
              <Formulario onListo={() => setCreando(false)} />
            ) : (
              servicios.data &&
              servicios.data.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setCreando(true)}
                  className="flex-row items-center justify-center gap-2 rounded-full bg-accent py-3">
                  <Ionicons name="add" size={18} color={colors.sand[50]} />
                  <Text className="text-sm font-semibold text-sand-50">Nuevo servicio</Text>
                </Pressable>
              )
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
