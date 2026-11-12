import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useBottomSheet } from '@/lib/use-bottom-sheet';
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
    hidePost(postId);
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
    Alert.alert('Gracias', message, [{ text: 'Listo', onPress: handleClose }]);
  };

  return (
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Animated.View
        pointerEvents="box-none"
        style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, backdropStyle]}>
        <Pressable className="flex-1 bg-ink/40" onPress={handleClose} />
      </Animated.View>

      <Animated.View className="rounded-t-3xl bg-sand-50" style={[{ maxHeight: sheetHeight }, sheetStyle]}>
        <SafeAreaView edges={['bottom']}>
          <GestureDetector gesture={dragGesture}>
            <View className="items-center py-3">
              <View className="h-1 w-10 rounded-full bg-sand-300" />
            </View>
          </GestureDetector>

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
      </Animated.View>
    </View>
  );
}
