import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { useBottomSheet } from '@/lib/use-bottom-sheet';
import { colors } from '@/theme';

const QUICK_CONTACTS: {
  id: string;
  name: string;
  initial: string;
  color: 'terracota' | 'verde' | 'mostaza' | 'taupe';
}[] = [
  { id: '1', name: 'Caro', initial: 'C', color: 'verde' },
  { id: '2', name: 'Fede', initial: 'F', color: 'mostaza' },
  { id: '3', name: 'Ana', initial: 'A', color: 'taupe' },
  { id: '4', name: 'Naty', initial: 'N', color: 'terracota' },
];

const SHARE_ACTIONS: { id: string; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'tag', label: 'Etiquetar a un amigo', icon: 'pricetag-outline' },
  { id: 'external', label: 'Compartir afuera de Artística', icon: 'arrow-redo-outline' },
];

export default function CompartirScreen() {
  const { authorName, mode } = useLocalSearchParams<{ authorName?: string; mode?: 'tag' }>();
  const isTagging = mode === 'tag';
  const [sentTo, setSentTo] = useState<string[]>([]);
  const sheet = useBottomSheet(0.6);
  const { sheetHeight, backdropStyle, sheetStyle, close: handleClose } = sheet;

  const handleContact = (id: string) => setSentTo((current) => (current.includes(id) ? current : [...current, id]));

  const handleAction = async (id: string) => {
    if (id === 'tag') {
      router.setParams({ mode: 'tag' });
      return;
    }
    if (id === 'external') {
      await Share.share({
        message: authorName ? `Mirá esta obra de ${authorName} en Artística` : 'Mirá esta obra en Artística',
      });
    }
    handleClose();
  };

  const dragGesture = sheet.drag(handleClose);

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

          <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
            <Text className="text-destacado font-semibold text-ink">
              {isTagging ? 'Etiquetar a un amigo' : authorName ? `Compartir obra de ${authorName}` : 'Compartir'}
            </Text>
            <Pressable onPress={handleClose} accessibilityRole="button" accessibilityLabel="Cerrar">
              <Ionicons name="close" size={22} color={colors.ink.DEFAULT} />
            </Pressable>
          </View>

          <View className="gap-3 py-4">
            <Text className="px-5 text-meta font-semibold uppercase text-stone-700">
              {isTagging ? 'Etiquetar a' : 'Enviar a'}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-4 px-5">
              {QUICK_CONTACTS.map((contact) => {
                const sent = sentTo.includes(contact.id);
                return (
                  <Pressable
                    key={contact.id}
                    onPress={() => handleContact(contact.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${isTagging ? 'Etiquetar' : 'Enviar'} a ${contact.name}`}
                    className="items-center gap-1.5">
                    <View>
                      <Avatar initial={contact.initial} color={contact.color} size={52} />
                      {sent && (
                        <View className="absolute -bottom-0.5 -right-0.5 h-5 w-5 items-center justify-center rounded-full bg-accent">
                          <Ionicons name="checkmark" size={12} color={colors.sand[50]} />
                        </View>
                      )}
                    </View>
                    <Text className="text-meta text-ink">
                      {sent ? (isTagging ? 'Etiquetado' : 'Enviado') : contact.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {!isTagging && (
            <View className="border-t border-sand-300 py-2">
              {SHARE_ACTIONS.map((action) => (
                <Pressable
                  accessibilityRole="button"
                  key={action.id}
                  onPress={() => handleAction(action.id)}
                  className="flex-row items-center gap-4 px-5 py-3.5">
                  <View className="h-9 w-9 items-center justify-center rounded-full bg-sand-100">
                    <Ionicons name={action.icon} size={18} color={colors.ink[700]} />
                  </View>
                  <Text className="text-cuerpo font-medium text-ink">{action.label}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}
