import { vars } from 'nativewind';
import { type ReactNode, useMemo } from 'react';
import { View } from 'react-native';

import { factorDeEscala, usePreferenciasStore } from '@/stores/preferencias-store';
import { variablesTexto } from '@/theme';

// Aplica el tamano de letra elegido en Ajustes a todo lo que cuelga de aca:
// las clases text-meta, text-cuerpo... leen estas variables
export function EscalaTexto({ children }: { children: ReactNode }) {
  const escala = usePreferenciasStore((state) => state.escalaTexto);
  const estilo = useMemo(() => vars(variablesTexto(factorDeEscala(escala))), [escala]);
  return (
    <View className="flex-1" style={estilo}>
      {children}
    </View>
  );
}
