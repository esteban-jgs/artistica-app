import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HojaInferior, ManijaHoja } from '@/components/bottom-sheet';
import { alerta } from '@/components/dialogo';
import { useBottomSheet } from '@/lib/use-bottom-sheet';
import { useLibraryStore } from '@/stores/library-store';
import { usePostsStore } from '@/stores/posts-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

export default function OpcionesPublicacionScreen() {
  const { postId, authorName } = useLocalSearchParams<{ postId: string; authorName?: string }>();
  const hidePost = usePostsStore((state) => state.hidePost);
  const isDemo = useProfileStore((state) => state.isDemo);
  const sheet = useBottomSheet(0.35);
  const { sheetHeight, backdropStyle, sheetStyle, close: handleClose } = sheet;

  const dragGesture = sheet.drag(handleClose);

  const handleHide = () => {
    // En la demo se saca de la lista de ejemplo; con cuenta real se recuerda
    // en el telefono y los feeds dejan de mostrarla
    if (isDemo) hidePost(postId);
    else useLibraryStore.getState().hide(postId);
    handleClose();
  };

  // Con una cuenta real abre la pantalla de reporte (POST /reportes); la demo solo agradece
  const handleReport = () => {
    if (!isDemo) {
      router.replace({ pathname: '/reportar', params: { tipo: 'publicacion', id: postId } });
      return;
    }
    const message = authorName
      ? `Vamos a revisar la publicación de ${authorName}.`
      : 'Vamos a revisar esta publicación.';
    alerta('Gracias', message, [{ text: 'Listo', onPress: handleClose }]);
  };

  return (
    <HojaInferior
      backdropStyle={backdropStyle}
      sheetStyle={sheetStyle}
      onCerrar={handleClose}
      alto={{ maxHeight: sheetHeight }}>
      <SafeAreaView edges={['bottom']}>
        <ManijaHoja gesture={dragGesture} />

        <View className="border-t border-sand-300 py-2">
          <Pressable
            accessibilityRole="button"
            onPress={handleHide}
            className="flex-row items-center gap-4 px-5 py-3.5">
            <View className="h-9 w-9 items-center justify-center rounded-full bg-sand-100">
              <Ionicons name="eye-off-outline" size={18} color={colors.ink[700]} />
            </View>
            <Text className="text-cuerpo font-medium text-ink">Ocultar esta publicación</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={handleReport}
            className="flex-row items-center gap-4 px-5 py-3.5">
            <View className="h-9 w-9 items-center justify-center rounded-full bg-sand-100">
              <Ionicons name="flag-outline" size={18} color={colors.ink[700]} />
            </View>
            <Text className="text-cuerpo font-medium text-ink">Reportar publicación</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={handleClose}
            className="flex-row items-center gap-4 px-5 py-3.5">
            <View className="h-9 w-9 items-center justify-center rounded-full bg-sand-100">
              <Ionicons name="close-outline" size={18} color={colors.ink[700]} />
            </View>
            <Text className="text-cuerpo font-medium text-ink">Cancelar</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </HojaInferior>
  );
}
