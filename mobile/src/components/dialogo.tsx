import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { create } from 'zustand';

import { Pin } from '@/components/pin';
import { haptics } from '@/lib/haptics';
import { colors } from '@/theme';

// Los avisos y confirmaciones de la app, con la misma forma de uso que
// Alert.alert pero con la cara de ArtísTica: una nota de papel que se clava
// en el corcho con su chinche, en vez del cuadro gris del sistema.

export type BotonDialogo = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

export type OpcionesDialogo = {
  // Icono arriba del titulo. Sin esto, los errores llevan uno y el resto no
  icono?: keyof typeof Ionicons.glyphMap;
};

type Dialogo = {
  id: number;
  titulo: string;
  mensaje?: string;
  botones: BotonDialogo[];
  icono?: keyof typeof Ionicons.glyphMap;
  tono: 'normal' | 'peligro' | 'error';
};

type DialogoState = {
  cola: Dialogo[];
  sacar: (id: number) => void;
};

const useDialogoStore = create<DialogoState>((set) => ({
  cola: [],
  sacar: (id) => set((state) => ({ cola: state.cola.filter((d) => d.id !== id) })),
}));

let siguienteId = 1;
// Lo que hace el atras de Android con la nota abierta
let escapar: (() => void) | null = null;
const ES_ERROR = /^(no se pudo|no pudimos|falta|algo sali)/i;
const ES_BORRAR = /^(borrar|quitar|eliminar)/i;

/** Igual que Alert.alert: titulo, mensaje y botones. Si ya hay uno abierto, este espera su turno. */
export function alerta(titulo: string, mensaje?: string, botones?: BotonDialogo[], opciones: OpcionesDialogo = {}) {
  const lista = botones && botones.length > 0 ? botones : [{ text: 'Entendido' }];
  const error = ES_ERROR.test(titulo);
  const dialogo: Dialogo = {
    id: siguienteId++,
    titulo,
    mensaje,
    botones: lista,
    icono: opciones.icono ?? (error ? 'alert-circle-outline' : ES_BORRAR.test(titulo) ? 'trash-outline' : undefined),
    tono: error ? 'error' : lista.some((b) => b.style === 'destructive') ? 'peligro' : 'normal',
  };
  useDialogoStore.setState((state) => ({ cola: [...state.cola, dialogo] }));
}

// Cancelar desde afuera (tocar el fondo o el atras de Android) usa el boton
// de cancelar. Si solo hay botones que no hacen nada, cualquiera cierra; si
// alguno hace algo y no hay cancelar, hay que elegir
function botonDeEscape(botones: BotonDialogo[]) {
  const cancelar = botones.find((b) => b.style === 'cancel');
  if (cancelar) return cancelar;
  return botones.every((b) => !b.onPress) ? botones[0] : null;
}

function Nota({ dialogo }: { dialogo: Dialogo }) {
  const sacar = useDialogoStore((state) => state.sacar);
  const fondo = useSharedValue(0);
  const caida = useSharedValue(0);
  // Cada nota cae apenas torcida, como si la hubieran clavado a mano
  const inclinacion = dialogo.id % 2 === 0 ? 1.4 : -1.4;

  useEffect(() => {
    fondo.set(withTiming(1, { duration: 180 }));
    caida.set(withSpring(1, { damping: 13, stiffness: 170, mass: 0.8 }));
    if (dialogo.tono !== 'normal') haptics.select();
  }, [caida, dialogo.tono, fondo]);

  const cerrar = (boton: BotonDialogo | null) => {
    if (!boton) {
      // Sin salida permitida: la nota se sacude para decir "elegí una opcion"
      caida.set(
        withSequence(
          withTiming(1.03, { duration: 70 }),
          withTiming(0.98, { duration: 70 }),
          withTiming(1, { duration: 90 }),
        ),
      );
      return;
    }
    haptics.tap();
    fondo.set(withTiming(0, { duration: 160 }));
    caida.set(
      withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) }, (terminado) => {
        if (terminado) runOnJS(sacar)(dialogo.id);
      }),
    );
    // La accion corre al cerrar la nota, para que una nota nueva no se pise con esta
    if (boton.onPress) setTimeout(boton.onPress, 170);
  };

  // El atras de Android llega al Modal (onRequestClose), no a BackHandler
  useEffect(() => {
    escapar = () => cerrar(botonDeEscape(dialogo.botones));
    return () => {
      escapar = null;
    };
  });

  const fondoEstilo = useAnimatedStyle(() => ({ opacity: fondo.value }));
  const notaEstilo = useAnimatedStyle(() => ({
    opacity: Math.min(caida.value * 1.6, 1),
    transform: [
      { translateY: (1 - caida.value) * -40 },
      { scale: 0.9 + caida.value * 0.1 },
      { rotate: `${inclinacion * caida.value}deg` },
    ],
  }));

  // Con dos botones van lado a lado; con mas, uno debajo del otro
  const enFila = dialogo.botones.length === 2;
  // El cancelar va primero (a la izquierda o arriba), como en el resto de la app
  const ordenados = [...dialogo.botones].sort(
    (a, b) => Number(b.style === 'cancel') - Number(a.style === 'cancel'),
  );
  const colorIcono = dialogo.tono === 'normal' ? colors.sage : colors.accent.DEFAULT;

  return (
    <View style={StyleSheet.absoluteFill} className="items-center justify-center px-8">
      <Animated.View style={[StyleSheet.absoluteFill, fondoEstilo]}>
        <Pressable
          className="flex-1 bg-ink/50"
          onPress={() => cerrar(botonDeEscape(dialogo.botones))}
          accessibilityLabel="Cerrar aviso"
        />
      </Animated.View>

      <Animated.View
        accessibilityViewIsModal
        accessibilityRole="alert"
        style={[
          notaEstilo,
          { width: '100%', maxWidth: 360, boxShadow: '0px 2px 3px rgba(48,28,12,0.35), 0px 18px 32px rgba(48,28,12,0.35)' },
        ]}
        className="rounded-2xl bg-sand-50">
        <Pin color={dialogo.tono === 'normal' ? colors.sage : colors.accent.DEFAULT} />
        <View className="items-center gap-2 px-6 pb-5 pt-7">
          {dialogo.icono && (
            <View
              className="mb-1 h-12 w-12 items-center justify-center rounded-full"
              style={{ backgroundColor: dialogo.tono === 'normal' ? 'rgba(63,107,99,0.12)' : 'rgba(170,90,54,0.12)' }}>
              <Ionicons name={dialogo.icono} size={24} color={colorIcono} />
            </View>
          )}
          <Text className="text-center font-serif text-titulo italic text-ink" accessibilityRole="header">
            {dialogo.titulo}
          </Text>
          {dialogo.mensaje ? <Text className="text-center text-cuerpo text-stone-800">{dialogo.mensaje}</Text> : null}
        </View>

        {/* Borde cortado como papel de libreta entre el texto y los botones */}
        <View className="mx-5 border-t border-dashed border-sand-300" />

        <View className={enFila ? 'flex-row gap-2 p-4' : 'gap-2 p-4'}>
          {ordenados.map((boton) => {
            const cancelar = boton.style === 'cancel';
            const peligro = boton.style === 'destructive';
            // Con un solo boton, es la accion principal aunque no diga nada
            const principal = !cancelar && (peligro || dialogo.botones.length === 1 || boton === ordenados.at(-1));
            return (
              <Pressable
                key={boton.text}
                accessibilityRole="button"
                onPress={() => cerrar(boton)}
                className={enFila ? 'flex-1' : undefined}>
                {({ pressed }) => (
                  <View
                    className={
                      principal
                        ? 'items-center rounded-full px-4 py-3'
                        : 'items-center rounded-full bg-sand-200 px-4 py-3'
                    }
                    style={[
                      principal && { backgroundColor: peligro ? colors.accent.dark : colors.ink.DEFAULT },
                      { transform: [{ scale: pressed ? 0.96 : 1 }], opacity: pressed ? 0.9 : 1 },
                    ]}>
                    <Text
                      className={principal ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo font-semibold text-ink'}
                      numberOfLines={1}>
                      {boton.text}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </Animated.View>
    </View>
  );
}

/** Se monta una vez en el layout raiz. Usa un Modal para quedar arriba de cualquier pantalla, modales incluidos. */
export function DialogoHost() {
  const actual = useDialogoStore((state) => state.cola[0]);
  if (!actual) return null;
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => escapar?.()}>
      <Nota key={actual.id} dialogo={actual} />
    </Modal>
  );
}
