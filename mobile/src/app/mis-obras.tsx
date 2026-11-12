import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState, ErrorState } from '@/components/empty-state';
import { Image } from '@/components/image';
import { Skeleton } from '@/components/skeleton';
import { colones, type Obra } from '@/lib/artistas';
import { useLimites, useMisObras, useObras } from '@/lib/catalogo';
import { CATEGORIAS } from '@/lib/categorias';
import { useConfirmarSalida } from '@/lib/confirmar-salida';
import { haptics } from '@/lib/haptics';
import { hasForbiddenContact, useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

// El mismo minimo que un pedido (MONTO_MINIMO_PEDIDO del backend)
const PRECIO_MINIMO = 2500;
const ESTADOS: { id: 'exhibicion' | 'disponible'; label: string; detalle: string }[] = [
  { id: 'disponible', label: 'A la venta', detalle: 'Con precio fijo: se compra con "La quiero"' },
  { id: 'exhibicion', label: 'En exhibición', detalle: 'Se muestra en tu galería, no se vende' },
];
const ESTADO_LABEL: Record<Obra['estado'], string> = {
  disponible: 'A la venta',
  exhibicion: 'En exhibición',
  vendida: 'Vendida',
};

type Foto = { uri: string; width: number; height: number };

function Formulario({ onListo }: { onListo: () => void }) {
  const categoriaPropia = useProfileStore((state) => state.profile.category);
  const { crear } = useObras();
  const [foto, setFoto] = useState<Foto | null>(null);
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [categoria, setCategoria] = useState(categoriaPropia);
  const [estado, setEstado] = useState<'exhibicion' | 'disponible'>('disponible');
  const [precio, setPrecio] = useState('');
  const [error, setError] = useState<string | null>(null);
  const permitirSalida = useConfirmarSalida(foto !== null || titulo.trim() !== '' || descripcion.trim() !== '' || precio !== '');

  const monto = Number(precio);
  const problema = (() => {
    if (!foto) return 'Elegí una foto de la obra.';
    if (titulo.trim() === '') return 'Ponele un título.';
    if (hasForbiddenContact(`${titulo} ${descripcion}`)) return 'No se permiten teléfonos ni WhatsApp.';
    if (estado === 'disponible' && monto < PRECIO_MINIMO)
      return `El precio mínimo es ${colones(String(PRECIO_MINIMO))}.`;
    return null;
  })();

  const elegir = async () => {
    const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permiso.granted) return;
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (!r.canceled) setFoto({ uri: r.assets[0].uri, width: r.assets[0].width, height: r.assets[0].height });
  };

  const guardar = () => {
    if (problema || !foto) return;
    setError(null);
    crear.mutate(
      {
        foto,
        datos: {
          titulo: titulo.trim(),
          ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
          categorias: categoria ? [categoria] : [],
          estado,
          ...(estado === 'disponible' ? { precio: String(monto) } : {}),
        },
      },
      {
        onSuccess: () => {
          haptics.success();
          permitirSalida();
          onListo();
        },
        // Por ejemplo, el limite de obras a la venta del plan Taller
        onError: (cause) => setError(cause.message),
      },
    );
  };

  const inputClass = 'rounded-xl bg-sand-100 px-4 py-3 text-destacado text-ink';
  return (
    <View className="gap-3 rounded-xl bg-sand-50 p-4" style={NOTE_SHADOW}>
      <Text className="text-cuerpo font-semibold text-ink">Nueva obra</Text>
      <Pressable
        accessibilityRole="button"
        onPress={elegir}
        disabled={crear.isPending}
        className="overflow-hidden rounded-xl bg-sand-100">
        {foto ? (
          <Image source={{ uri: foto.uri }} className="aspect-square w-full" />
        ) : (
          <View className="items-center gap-2 py-10">
            <Ionicons name="image-outline" size={26} color={colors.stone[700]} />
            <Text className="text-cuerpo text-stone-700">Elegir foto</Text>
          </View>
        )}
      </Pressable>
      <TextInput
        accessibilityLabel="Título de la obra"
        value={titulo}
        onChangeText={setTitulo}
        placeholder="Título"
        placeholderTextColor={colors.stone[700]}
        maxLength={120}
        className={inputClass}
      />
      <TextInput
        accessibilityLabel="Descripción de la obra"
        value={descripcion}
        onChangeText={setDescripcion}
        placeholder="Técnica, tamaño, materiales (opcional)"
        placeholderTextColor={colors.stone[700]}
        multiline
        maxLength={2000}
        className={`${inputClass} min-h-16`}
        textAlignVertical="top"
      />
      <View className="flex-row flex-wrap gap-2">
        {CATEGORIAS.map((item) => (
          <Pressable
            accessibilityRole="button"
            key={item}
            onPress={() => setCategoria(item)}
            className={
              item === categoria ? 'rounded-full bg-accent px-3 py-1.5' : 'rounded-full bg-sand-100 px-3 py-1.5'
            }>
            <Text className={item === categoria ? 'text-meta font-semibold text-sand-50' : 'text-meta text-ink'}>
              {item}
            </Text>
          </Pressable>
        ))}
      </View>
      <View className="flex-row gap-2">
        {ESTADOS.map((item) => (
          <Pressable
            accessibilityRole="button"
            key={item.id}
            onPress={() => setEstado(item.id)}
            className={
              item.id === estado
                ? 'flex-1 rounded-xl border-2 border-accent bg-sand-50 p-3'
                : 'flex-1 rounded-xl border-2 border-transparent bg-sand-100 p-3'
            }>
            <Text className="text-cuerpo font-semibold text-ink">{item.label}</Text>
            <Text className="text-meta text-stone-700">{item.detalle}</Text>
          </Pressable>
        ))}
      </View>
      {estado === 'disponible' && (
        <TextInput
          accessibilityLabel="Precio en colones"
          value={precio}
          onChangeText={(text) => setPrecio(text.replace(/\D/g, ''))}
          placeholder="Precio en colones"
          placeholderTextColor={colors.stone[700]}
          keyboardType="number-pad"
          maxLength={9}
          className={inputClass}
        />
      )}
      {(error ?? (titulo || precio ? problema : null)) && (
        <Text className="text-meta text-accent-dark">{error ?? problema}</Text>
      )}
      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={onListo}
          disabled={crear.isPending}
          className="flex-1 items-center rounded-full bg-sand-200 py-3">
          <Text className="text-cuerpo font-semibold text-ink">Cancelar</Text>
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
            <Text className="text-cuerpo font-semibold text-sand-50">Publicar obra</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

// La galeria del artista: obras en exhibicion o a la venta (GET /artistas/{handle}/obras)
export default function MisObrasScreen() {
  const handle = useProfileStore((state) => state.profile.handle);
  const obras = useMisObras(handle, true);
  const limites = useLimites(true);
  const { actualizar, borrar } = useObras();
  const [creando, setCreando] = useState(false);

  const fallo = (cause: Error) => {
    haptics.error();
    Alert.alert('No se pudo guardar', cause.message);
  };

  const cambiarEstado = (obra: Obra) => {
    if (obra.estado === 'vendida') return;
    // Pasar a la venta exige precio: si no tiene, se queda en exhibicion
    if (obra.estado === 'exhibicion' && !obra.precio) {
      Alert.alert('Falta el precio', 'Para ponerla a la venta, creala de nuevo con su precio.');
      return;
    }
    const estado = obra.estado === 'disponible' ? 'exhibicion' : 'disponible';
    actualizar.mutate({ id: obra.id, cambios: { estado } }, { onError: fallo });
  };

  const limite = limites.data?.limite_obras_disponibles;

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={24} color={colors.ink.DEFAULT} />
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">Tus obras</Text>
          <View style={{ width: 24 }} />
        </View>

        <KeyboardAvoidingView className="flex-1" behavior="padding">
          <ScrollView contentContainerClassName="gap-4 p-5" keyboardShouldPersistTaps="handled">
            <Text className="text-cuerpo text-stone-800">
              Tu galería. Las obras a la venta tienen precio fijo y se compran con &quot;La quiero&quot;: el pago queda
              reservado y se cobra cuando la enviás.
            </Text>
            {limites.data && (
              <Text className="text-meta text-stone-700">
                {limite === null
                  ? `${limites.data.obras_disponibles} a la venta. Tu plan no tiene límite.`
                  : `${limites.data.obras_disponibles} de ${limite} a la venta en el plan ${limites.data.plan === 'taller' ? 'Taller' : 'Estudio'}.`}
              </Text>
            )}

            {obras.isPending ? (
              <Skeleton height={88} radius={12} />
            ) : obras.isError ? (
              <ErrorState onRetry={() => obras.refetch()} />
            ) : obras.data.length === 0 && !creando ? (
              <EmptyState
                icon="color-palette-outline"
                title="Tu galería está vacía"
                message="Subí una obra para mostrarla o ponerla a la venta."
                actionLabel="Agregar obra"
                onAction={() => setCreando(true)}
              />
            ) : (
              obras.data.map((obra) => {
                const foto = obra.medios[0];
                return (
                  <View
                    key={obra.id}
                    className="flex-row items-center gap-3 rounded-xl bg-sand-50 p-3"
                    style={NOTE_SHADOW}>
                    {foto ? (
                      <Image source={{ uri: foto.miniatura_url ?? foto.url }} className="h-16 w-16 rounded-lg" />
                    ) : (
                      <View className="h-16 w-16 rounded-lg bg-sand-200" />
                    )}
                    <View className="flex-1">
                      <Text className="text-cuerpo font-semibold text-ink">{obra.titulo}</Text>
                      <Text className="text-meta text-stone-700">
                        {ESTADO_LABEL[obra.estado]}
                        {obra.estado === 'disponible' && obra.precio ? ` · ${colones(obra.precio)}` : ''}
                      </Text>
                    </View>
                    {obra.estado !== 'vendida' && (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => cambiarEstado(obra)}
                        hitSlop={6}
                        className="rounded-full bg-sand-200 px-3 py-1.5"
                        accessibilityLabel={
                          obra.estado === 'disponible'
                            ? `Pasar ${obra.titulo} a exhibición`
                            : `Poner ${obra.titulo} a la venta`
                        }>
                        <Text className="text-meta font-semibold text-ink">
                          {obra.estado === 'disponible' ? 'Exhibir' : 'Vender'}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        Alert.alert('Borrar obra', `"${obra.titulo}" deja de aparecer en tu galería.`, [
                          { text: 'Cancelar', style: 'cancel' },
                          {
                            text: 'Borrar',
                            style: 'destructive',
                            onPress: () => borrar.mutate(obra.id, { onError: fallo }),
                          },
                        ])
                      }
                      hitSlop={8}
                      accessibilityLabel={`Borrar ${obra.titulo}`}>
                      <Ionicons name="trash-outline" size={20} color={colors.stone[700]} />
                    </Pressable>
                  </View>
                );
              })
            )}

            {creando ? (
              <Formulario onListo={() => setCreando(false)} />
            ) : (
              obras.data &&
              obras.data.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setCreando(true)}
                  className="flex-row items-center justify-center gap-2 rounded-full bg-accent py-3">
                  <Ionicons name="add" size={18} color={colors.sand[50]} />
                  <Text className="text-cuerpo font-semibold text-sand-50">Agregar obra</Text>
                </Pressable>
              )
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
