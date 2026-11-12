import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { colors } from '@/theme';

export type Barra = { label: string; value: number; detail?: string };

// Barras de una sola serie, sin libreria: finas, con el extremo redondeado
// apoyado en la base y 2 px de separacion. Una sola serie no lleva leyenda:
// el titulo de la tarjeta la nombra. Tocar una barra muestra su valor
export function BarChart({
  data,
  color = colors.accent.DEFAULT,
  height = 120,
  unit,
  labelEvery = 1,
}: {
  data: Barra[];
  color?: string;
  height?: number;
  // "vistas", "consultas": para el valor y el lector de pantalla
  unit: string;
  // Cada cuantas barras se escribe la etiqueta del eje, para que no se pisen
  labelEvery?: number;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const shown = selected !== null ? data[selected] : null;

  return (
    <View className="gap-2">
      <View className="h-5 flex-row items-center justify-between">
        <Text className="text-meta text-stone-700">
          {shown ? `${shown.detail ?? shown.label}: ` : 'Máximo: '}
          <Text className="font-semibold text-ink">
            {shown ? shown.value : max} {unit}
          </Text>
        </Text>
        <Text className="text-meta text-stone-700">Total {total}</Text>
      </View>

      <View
        className="flex-row items-end border-b border-sand-300"
        style={{ height }}
        accessible
        accessibilityLabel={`${total} ${unit} en total, máximo ${max} en un día`}>
        {data.map((d, index) => {
          const barHeight = d.value === 0 ? 0 : Math.max(3, (d.value / max) * (height - 4));
          const isSelected = selected === index;
          return (
            <Pressable
              key={`${d.label}-${index}`}
              onPress={() => setSelected(isSelected ? null : index)}
              accessibilityRole="button"
              accessibilityLabel={`${d.detail ?? d.label}: ${d.value} ${unit}`}
              // El area tocable es toda la columna, mas grande que la barra
              className="h-full flex-1 justify-end"
              style={{ paddingHorizontal: 1 }}>
              <View
                style={{
                  height: barHeight,
                  backgroundColor: color,
                  opacity: selected === null || isSelected ? 1 : 0.35,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                }}
              />
            </Pressable>
          );
        })}
      </View>

      <View className="flex-row">
        {data.map((d, index) => (
          <Text key={`${d.label}-${index}-eje`} className="flex-1 text-center text-meta text-stone-700" numberOfLines={1}>
            {index % labelEvery === 0 ? d.label : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}
