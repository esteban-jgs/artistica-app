import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { intentar } from '@/lib/intentar';
import { irALaRaiz } from '@/lib/navegar';
import { cerrarSesion } from '@/lib/sesion';
import { colors } from '@/theme';

/**
 * Moderación suspendió la cuenta (lote 17b): la API responde 403 en todo salvo
 * en GET /perfiles/yo. En vez de llenar la app de errores, se explica qué pasa.
 */
export default function CuentaSuspendidaScreen() {
  const [saliendo, setSaliendo] = useState(false);

  const salir = async () => {
    setSaliendo(true);
    // Aunque el cierre falle en el servidor, se vuelve a la bienvenida
    await intentar(cerrarSesion);
    irALaRaiz('/bienvenida');
  };

  return (
    <SafeAreaView className="flex-1 items-center justify-center gap-4 bg-sand-100 px-8">
      <Ionicons name="pause-circle-outline" size={56} color={colors.stone[800]} />
      <Text className="text-center font-serif text-encabezado text-ink" accessibilityRole="header">
        Tu cuenta está suspendida
      </Text>
      <Text className="text-center text-cuerpo text-stone-800">
        El equipo de moderación de ArtísTica suspendió esta cuenta. Mientras tanto no podés publicar, comentar, conversar ni
        contratar, y tu contenido no se muestra. Nada se borró: si la cuenta se reactiva, todo vuelve a estar como estaba.
      </Text>
      <Text className="text-center text-cuerpo text-stone-800">
        Si creés que es un error, escribile al equipo de ArtísTica desde el correo con el que te registraste.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={salir}
        disabled={saliendo}
        className={`mt-2 rounded-full bg-accent px-8 py-3 ${saliendo ? 'opacity-50' : ''}`}>
        {saliendo ? <ActivityIndicator color={colors.sand[50]} /> : <Text className="text-cuerpo font-semibold text-sand-50">Cerrar sesión</Text>}
      </Pressable>
    </SafeAreaView>
  );
}
