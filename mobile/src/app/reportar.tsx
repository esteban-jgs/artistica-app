import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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

import { ApiError } from '@/lib/api';
import { useConfirmarSalida } from '@/lib/confirmar-salida';
import { haptics } from '@/lib/haptics';
import { Avatar } from '@/components/avatar';
import { type PerfilResumido, useArtistasBuscados } from '@/lib/artistas';
import { intentar, mensajeDeError } from '@/lib/intentar';
import { colorDe } from '@/lib/publicaciones';
import {
  DETALLE_MAXIMO,
  idDelPerfil,
  MOTIVOS,
  type MotivoReporte,
  type ObjetivoReporte,
  reportar,
} from '@/lib/reportes';
import { useDebounced } from '@/lib/use-debounced';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const QUE: Record<ObjetivoReporte, string> = {
  publicacion: 'esta publicación',
  comentario: 'este comentario',
  obra: 'esta obra',
  servicio: 'este servicio',
  perfil: 'este perfil',
  medio: 'esta imagen',
  resena: 'esta reseña',
};

// Reportar contenido (POST /reportes). Lo revisa una persona de moderacion:
// un reporte nunca oculta nada por si solo
export default function ReportarScreen() {
  const params = useLocalSearchParams<{ tipo: ObjetivoReporte; id: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  const [motivo, setMotivo] = useState<MotivoReporte | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const [detalle, setDetalle] = useState('');
  // Plagio: el artista al que le copiaron, si es de ArtísTica
  const [original, setOriginal] = useState<PerfilResumido | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  useConfirmarSalida((motivo !== null || detalle.trim() !== '' || original !== null) && !listo, 'El reporte todavía no se envió.');
  const [error, setError] = useState<string | null>(null);
  const que = QUE[params.tipo] ?? 'este contenido';

  const enviar = async () => {
    if (!motivo || enviando) return;
    // "Otro" necesita una explicacion para que moderacion sepa que mirar
    if (motivo === 'otro' && detalle.trim() === '') {
      setError('Contanos brevemente qué pasa.');
      return;
    }
    if (isDemo) {
      setListo(true);
      return;
    }
    setEnviando(true);
    setError(null);
    const texto = detalle.trim();
    const reporte = {
      objetivo_tipo: params.tipo,
      objetivo_id: params.id,
      motivo,
      ...(texto ? { detalle: texto } : {}),
    };
    // El id del original se pide recien al enviar: la busqueda solo trae el usuario
    const resultado = await intentar(async () => {
      const originalId = motivo === 'plagio' && original ? await idDelPerfil(original.handle) : undefined;
      return reportar({ ...reporte, ...(originalId ? { original_perfil_id: originalId } : {}) });
    });
    setEnviando(false);
    // Si ya lo habias reportado, para la persona es lo mismo: queda registrado
    const yaReportado = !resultado.ok && resultado.error instanceof ApiError && resultado.error.status === 409;
    if (resultado.ok || yaReportado) {
      if (resultado.ok) haptics.success();
      setListo(true);
    } else {
      haptics.error();
      setError(mensajeDeError(resultado.error, 'No pudimos enviar el reporte. Intentá de nuevo.'));
    }
  };

  if (listo) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center gap-3 bg-sand-100 px-8">
        <Ionicons name="shield-checkmark" size={52} color={colors.sage} />
        <Text className="text-center text-titulo font-semibold text-ink">Gracias por avisar</Text>
        <Text className="text-center text-cuerpo text-stone-700">
          Una persona del equipo de moderación va a revisar {que}. Nada se oculta solo por un reporte.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          className="mt-3 rounded-full bg-accent px-8 py-3">
          <Text className="text-cuerpo font-semibold text-sand-50">Listo</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={enviando}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">Reportar</Text>
          <Pressable
            accessibilityRole="button"
            onPress={enviar}
            disabled={!motivo || enviando}
            className={
              motivo && !enviando ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-accent/40 px-4 py-2'
            }>
            {enviando ? (
              <ActivityIndicator size="small" color={colors.sand[50]} />
            ) : (
              <Text className="text-cuerpo font-semibold text-sand-50">Enviar</Text>
            )}
          </Pressable>
        </View>

        <KeyboardAvoidingView className="flex-1" behavior="padding">
          <ScrollView ref={scrollRef} contentContainerClassName="gap-3 p-5" keyboardShouldPersistTaps="handled">
            <Text className="text-cuerpo text-stone-800">¿Qué pasa con {que}?</Text>
            {MOTIVOS.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => {
                  setMotivo(item.id);
                  setError(null);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: motivo === item.id }}
                className={
                  motivo === item.id
                    ? 'flex-row items-center gap-3 rounded-2xl border-2 border-accent bg-sand-50 p-4'
                    : 'flex-row items-center gap-3 rounded-2xl border-2 border-transparent bg-sand-50 p-4'
                }>
                <Ionicons
                  name={motivo === item.id ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={motivo === item.id ? colors.accent.DEFAULT : colors.stone[700]}
                />
                <View className="flex-1">
                  <Text className="text-cuerpo font-semibold text-ink">{item.label}</Text>
                  <Text className="text-meta text-stone-700">{item.detalle}</Text>
                </View>
              </Pressable>
            ))}

            {motivo === 'plagio' && (
              <ElegirOriginal
                original={original}
                onElegir={setOriginal}
                isDemo={isDemo}
                // Los resultados salen debajo del campo: se baja para que no queden tras el teclado
                onResultados={() => scrollRef.current?.scrollToEnd({ animated: true })}
              />
            )}

            {motivo && (
              <TextInput
                accessibilityLabel="Detalle del reporte"
                value={detalle}
                onChangeText={(text) => {
                  setDetalle(text);
                  setError(null);
                }}
                placeholder={
                  motivo === 'otro'
                    ? 'Contanos qué pasa'
                    : motivo === 'plagio' && !original
                      ? 'Si el original no está en ArtísTica, contanos dónde lo viste (opcional)'
                      : 'Algo más que debamos saber (opcional)'
                }
                placeholderTextColor={colors.stone[700]}
                multiline
                maxLength={DETALLE_MAXIMO}
                className="min-h-20 rounded-xl bg-sand-50 px-4 py-3 text-cuerpo text-ink"
                textAlignVertical="top"
              />
            )}
            {error && <Text className="text-cuerpo text-accent-dark">{error}</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

// Buscar al artista original entre los de ArtísTica. Es opcional: el original
// puede estar afuera, y entonces se cuenta en el detalle
function ElegirOriginal({
  original,
  onElegir,
  isDemo,
  onResultados,
}: {
  original: PerfilResumido | null;
  onElegir: (perfil: PerfilResumido | null) => void;
  isDemo: boolean;
  onResultados: () => void;
}) {
  const [termino, setTermino] = useState('');
  const busqueda = useDebounced(termino.trim());
  const { activa, artistas, cargando: isFetching, error: isError } = useArtistasBuscados(busqueda, !isDemo);
  const cuantos = artistas.length;
  useEffect(() => {
    if (cuantos > 0) onResultados();
  }, [cuantos, onResultados]);

  if (original) {
    return (
      <View className="gap-2">
        <Text className="text-cuerpo text-stone-800">¿A quién le copiaron?</Text>
        <View className="flex-row items-center gap-3 rounded-2xl bg-sand-50 p-3">
          <Avatar initial={original.nombre.charAt(0).toUpperCase()} color={colorDe(original.handle)} size={36} uri={original.foto_url} />
          <View className="flex-1">
            <Text className="text-cuerpo font-semibold text-ink">{original.nombre}</Text>
            <Text className="text-meta text-stone-700">@{original.handle}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Quitar a ${original.nombre} como artista original`}
            onPress={() => onElegir(null)}
            hitSlop={8}>
            <Text className="text-cuerpo font-semibold text-accent-dark">Quitar</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View className="gap-2">
      <Text className="text-cuerpo text-stone-800">¿A quién le copiaron? (opcional)</Text>
      <TextInput
        accessibilityLabel="Buscar al artista original"
        value={termino}
        onChangeText={setTermino}
        placeholder={isDemo ? 'En la demo no se busca' : 'Buscá su nombre o @usuario'}
        placeholderTextColor={colors.stone[700]}
        editable={!isDemo}
        autoCapitalize="none"
        autoCorrect={false}
        className="rounded-xl bg-sand-50 px-4 py-3 text-cuerpo text-ink"
      />
      {activa && isFetching && artistas.length === 0 && <ActivityIndicator color={colors.accent.DEFAULT} />}
      {activa && isError && (
        <Text className="text-meta text-accent-dark">No pudimos buscar ahora. Podés contarlo en el detalle.</Text>
      )}
      {activa && !isFetching && !isError && artistas.length === 0 && (
        <Text className="text-meta text-stone-700">Ningún artista con ese nombre. Si es de afuera, contalo en el detalle.</Text>
      )}
      {artistas.map((perfil) => (
        <Pressable
          key={perfil.handle}
          accessibilityRole="button"
          accessibilityLabel={`Elegir a ${perfil.nombre}, @${perfil.handle}, como artista original`}
          onPress={() => {
            onElegir(perfil);
            setTermino('');
          }}
          className="flex-row items-center gap-3 rounded-2xl bg-sand-50 p-3 active:opacity-70">
          <Avatar initial={perfil.nombre.charAt(0).toUpperCase()} color={colorDe(perfil.handle)} size={36} uri={perfil.foto_url} />
          <View className="flex-1">
            <Text className="text-cuerpo font-semibold text-ink">{perfil.nombre}</Text>
            <Text className="text-meta text-stone-700">@{perfil.handle}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}
