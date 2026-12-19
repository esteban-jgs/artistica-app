import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Altura del teclado en Android, o 0 si esta cerrado.
 *
 * Con la app de borde a borde (Expo 57), Android ya no achica la ventana al
 * abrir el teclado, y KeyboardAvoidingView no alcanza dentro de una hoja con
 * altura fija y animada. En iOS devuelve siempre 0: ahi KeyboardAvoidingView
 * ya resuelve.
 *
 * React Native le resta a la altura del teclado la barra de navegacion, pero
 * de borde a borde la app dibuja debajo de esa barra: hay que sumarla.
 */
export function useAltoTeclado(): number {
  const [alto, setAlto] = useState(0);
  const { bottom } = useSafeAreaInsets();

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const mostrar = Keyboard.addListener('keyboardDidShow', (e) => setAlto(e.endCoordinates.height));
    const ocultar = Keyboard.addListener('keyboardDidHide', () => setAlto(0));
    return () => {
      mostrar.remove();
      ocultar.remove();
    };
  }, []);

  return alto ? alto + bottom : 0;
}
