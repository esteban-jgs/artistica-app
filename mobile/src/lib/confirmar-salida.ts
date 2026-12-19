import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { alerta } from '@/components/dialogo';

// Pregunta antes de descartar lo escrito: atrás del sistema, el gesto o
// router.back(). Devuelve `permitirSalida`, que se llama justo antes de salir
// a proposito (por ejemplo despues de guardar), para no preguntar ahi
export function useConfirmarSalida(sucio: boolean, mensaje = 'Lo que escribiste se va a perder.') {
  const navigation = useNavigation();
  const permitida = useRef(false);

  useEffect(() => {
    if (!sucio) return undefined;
    return navigation.addListener('beforeRemove', (evento) => {
      if (permitida.current) return;
      evento.preventDefault();
      alerta('¿Descartar los cambios?', mensaje, [
        { text: 'Seguir editando', style: 'cancel' },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => {
            permitida.current = true;
            navigation.dispatch(evento.data.action);
          },
        },
      ], { icono: 'document-text-outline' });
    });
  }, [mensaje, navigation, sucio]);

  return useCallback(() => {
    permitida.current = true;
  }, []);
}

// Lo mismo para cerrar una hoja propia (con su animacion): pregunta y, si se
// confirma, ejecuta `cerrar`
export function confirmarDescarte(sucio: boolean, cerrar: () => void, mensaje = 'Lo que escribiste se va a perder.') {
  if (!sucio) {
    cerrar();
    return;
  }
  alerta('¿Descartar los cambios?', mensaje, [
    { text: 'Seguir editando', style: 'cancel' },
    { text: 'Descartar', style: 'destructive', onPress: cerrar },
  ], { icono: 'document-text-outline' });
}
