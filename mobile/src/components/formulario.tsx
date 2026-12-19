import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { colors } from '@/theme';

// Piezas de formulario que se repetian entre pantallas

// Contraseña con el ojo para mostrarla u ocultarla. El estado de "ver" es
// del campo: nadie mas lo necesita
export function CampoClave({ value, onChangeText }: { value: string; onChangeText: (texto: string) => void }) {
  const [visible, setVisible] = useState(false);
  return (
    <View className="flex-row items-center rounded-xl bg-sand-50 pr-3">
      <TextInput
        accessibilityLabel="Contraseña"
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!visible}
        autoCapitalize="none"
        className="flex-1 px-4 py-3 text-destacado text-ink"
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => setVisible((actual) => !actual)}
        hitSlop={8}
        accessibilityLabel={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.stone[700]} />
      </Pressable>
    </View>
  );
}

// Cancelar y la accion principal, al pie de un formulario. Mientras se
// guarda no se puede cancelar ni tocar dos veces
export function AccionesFormulario({
  etiqueta,
  onCancelar,
  onGuardar,
  listo,
  ocupado,
}: {
  etiqueta: string;
  onCancelar: () => void;
  onGuardar: () => void;
  listo: boolean;
  ocupado: boolean;
}) {
  return (
    <View className="flex-row gap-2">
      <Pressable
        accessibilityRole="button"
        onPress={onCancelar}
        disabled={ocupado}
        className="flex-1 items-center rounded-full bg-sand-200 py-3">
        <Text className="text-cuerpo font-semibold text-ink">Cancelar</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={onGuardar}
        disabled={!listo || ocupado}
        className={listo ? 'flex-1 items-center rounded-full bg-accent py-3' : 'flex-1 items-center rounded-full bg-accent/40 py-3'}>
        {ocupado ? (
          <ActivityIndicator color={colors.sand[50]} />
        ) : (
          <Text className="text-cuerpo font-semibold text-sand-50">{etiqueta}</Text>
        )}
      </Pressable>
    </View>
  );
}
