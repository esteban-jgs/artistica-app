import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { MOTIVOS, type MotivoReporte, type ObjetivoReporte, reportar } from '@/lib/reportes';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const QUE: Record<ObjetivoReporte, string> = {
  publicacion: 'esta publicación',
  comentario: 'este comentario',
  obra: 'esta obra',
  servicio: 'este servicio',
  perfil: 'este perfil',
  medio: 'esta imagen',
};

// Reportar contenido (POST /reportes). Lo revisa una persona de moderacion:
// un reporte nunca oculta nada por si solo
export default function ReportarScreen() {
  const params = useLocalSearchParams<{ tipo: ObjetivoReporte; id: string }>();
  const isDemo = useProfileStore((state) => state.isDemo);
  const [motivo, setMotivo] = useState<MotivoReporte | null>(null);
  const [detalle, setDetalle] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  useConfirmarSalida((motivo !== null || detalle.trim() !== '') && !listo, 'El reporte todavía no se envió.');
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
    try {
      await reportar({
        objetivo_tipo: params.tipo,
        objetivo_id: params.id,
        motivo,
        ...(detalle.trim() ? { detalle: detalle.trim() } : {}),
      });
      haptics.success();
      setListo(true);
    } catch (cause) {
      // Si ya lo habias reportado, para la persona es lo mismo: queda registrado
      if (cause instanceof ApiError && cause.status === 409) {
        setListo(true);
      } else {
        haptics.error();
        setError(cause instanceof Error ? cause.message : 'No pudimos enviar el reporte. Intentá de nuevo.');
      }
    } finally {
      setEnviando(false);
    }
  };

  if (listo) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center gap-3 bg-sand-100 px-8">
        <Ionicons name="shield-checkmark" size={52} color={colors.sage} />
        <Text className="text-center text-xl font-semibold text-ink">Gracias por avisar</Text>
        <Text className="text-center text-sm text-stone-700">
          Una persona del equipo de moderación va a revisar {que}. Nada se oculta solo por un reporte.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          className="mt-3 rounded-full bg-accent px-8 py-3">
          <Text className="text-sm font-semibold text-sand-50">Listo</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={enviando}>
            <Text className="text-base text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-base font-semibold text-ink">Reportar</Text>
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
              <Text className="text-sm font-semibold text-sand-50">Enviar</Text>
            )}
          </Pressable>
        </View>

        <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerClassName="gap-3 p-5" keyboardShouldPersistTaps="handled">
            <Text className="text-sm text-stone-800">¿Qué pasa con {que}?</Text>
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
                  <Text className="text-sm font-semibold text-ink">{item.label}</Text>
                  <Text className="text-xs text-stone-700">{item.detalle}</Text>
                </View>
              </Pressable>
            ))}

            {motivo && (
              <TextInput
                accessibilityLabel="Detalle del reporte"
                value={detalle}
                onChangeText={(text) => {
                  setDetalle(text);
                  setError(null);
                }}
                placeholder={motivo === 'otro' ? 'Contanos qué pasa' : 'Algo más que debamos saber (opcional)'}
                placeholderTextColor={colors.stone[700]}
                multiline
                maxLength={500}
                className="min-h-20 rounded-xl bg-sand-50 px-4 py-3 text-sm text-ink"
                textAlignVertical="top"
              />
            )}
            {error && <Text className="text-sm text-accent-dark">{error}</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
