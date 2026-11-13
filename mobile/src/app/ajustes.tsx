import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Pressable, Share, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBackground, useCorkScroll } from '@/components/app-background';
import { alerta } from '@/components/dialogo';
import { FloatingHeader, useFloatingHeaderOffset } from '@/components/floating-header';
import { irALaRaiz } from '@/lib/navegar';
import { cerrarSesion } from '@/lib/sesion';
import { useLibraryStore } from '@/stores/library-store';
import { usePreferenciasStore } from '@/stores/preferencias-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, escalasTexto, NOTE_SHADOW, tipografia } from '@/theme';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="px-1 text-meta font-semibold uppercase text-sand-50" style={{ letterSpacing: 1 }}>
        {title}
      </Text>
      <View className="overflow-hidden rounded-xl bg-sand-50" style={NOTE_SHADOW}>
        {children}
      </View>
    </View>
  );
}

function Row({
  icon,
  label,
  detail,
  destructive,
  last,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  detail?: string;
  destructive?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const tint = destructive ? colors.accent.DEFAULT : colors.ink.DEFAULT;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className={
        last
          ? 'flex-row items-center gap-3 px-4 py-3.5 active:bg-sand-200'
          : 'flex-row items-center gap-3 border-b border-sand-200 px-4 py-3.5 active:bg-sand-200'
      }>
      <Ionicons name={icon} size={20} color={tint} />
      <Text className="flex-1 text-destacado" style={{ color: tint }}>
        {label}
      </Text>
      {detail !== undefined && <Text className="text-cuerpo text-stone-700">{detail}</Text>}
      {!destructive && <Ionicons name="chevron-forward" size={18} color={colors.stone[600]} />}
    </Pressable>
  );
}

// Elige el tamano de la letra de toda la app. La muestra de abajo cambia
// al instante, igual que el resto de la pantalla
function TamanoLetra() {
  const escala = usePreferenciasStore((state) => state.escalaTexto);
  const setEscala = usePreferenciasStore((state) => state.setEscalaTexto);
  return (
    <View className="gap-3 px-4 py-3.5">
      <View className="flex-row items-center gap-3">
        <Ionicons name="text-outline" size={20} color={colors.ink.DEFAULT} />
        <Text className="flex-1 text-destacado text-ink">Tamaño de la letra</Text>
      </View>
      <View className="flex-row gap-2" accessibilityRole="radiogroup">
        {escalasTexto.map((opcion) => {
          const activa = opcion.id === escala;
          return (
            <Pressable
              key={opcion.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: activa }}
              accessibilityLabel={`Letra ${opcion.etiqueta.toLowerCase()}`}
              onPress={() => setEscala(opcion.id)}
              className={
                activa
                  ? 'flex-1 items-center justify-end gap-1 rounded-xl bg-ink px-1 py-2'
                  : 'flex-1 items-center justify-end gap-1 rounded-xl bg-sand-200 px-1 py-2 active:bg-sand-300'
              }>
              {/* La A muestra cada tamano fijo, sin la escala actual encima */}
              <Text
                allowFontScaling={false}
                style={{
                  fontSize: tipografia.destacado.fontSize * opcion.factor,
                  fontWeight: '600',
                  color: activa ? colors.sand[50] : colors.ink.DEFAULT,
                }}>
                A
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className={activa ? 'text-meta text-sand-100' : 'text-meta text-stone-700'}>
                {opcion.etiqueta}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text className="text-cuerpo text-stone-700">
        Así se ven los mensajes, los comentarios y las descripciones en toda la app.
      </Text>
    </View>
  );
}

export default function AjustesScreen() {
  const { scrollY, onScroll } = useCorkScroll();
  const headerOffset = useFloatingHeaderOffset();
  const { bottom } = useSafeAreaInsets();
  const profile = useProfileStore((state) => state.profile);
  const savedCount = useLibraryStore((state) => state.saved.length);
  const likedCount = useLibraryStore((state) => state.liked.length);
  const isDemo = useProfileStore((state) => state.isDemo);

  const signOut = () =>
    alerta('Cerrar sesión', `¿Salir de @${profile.handle}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cerrar sesión',
        style: 'destructive',
        onPress: () => {
          cerrarSesion().finally(() => irALaRaiz('/bienvenida'));
        },
      },
    ], { icono: 'log-out-outline' });

  return (
    <View className="flex-1 bg-sand-100">
      <AppBackground scrollY={scrollY} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerOffset + 8, paddingBottom: bottom + 32 }}
        contentContainerClassName="gap-6 px-5">
        <Section title="Tu actividad">
          <Row
            icon="bookmark-outline"
            label="Guardados"
            detail={String(savedCount)}
            onPress={() => router.push({ pathname: '/biblioteca', params: { lista: 'guardados' } })}
          />
          <Row
            icon="star-outline"
            label="Me gusta"
            detail={String(likedCount)}
            last={!(profile.isArtist && !isDemo)}
            onPress={() => router.push({ pathname: '/biblioteca', params: { lista: 'me-gusta' } })}
          />
          {profile.isArtist && !isDemo && (
            <Row icon="stats-chart-outline" label="Métricas" last onPress={() => router.push('/metricas')} />
          )}
        </Section>

        <Section title="Cuenta">
          <Row icon="create-outline" label="Editar perfil" onPress={() => router.push('/editar-perfil')} />
          <Row
            icon="share-outline"
            label="Compartir perfil"
            last
            onPress={() =>
              Share.share({ message: `Mirá el perfil de ${profile.name} (@${profile.handle}) en Artística` })
            }
          />
        </Section>

        <Section title="Accesibilidad">
          <TamanoLetra />
        </Section>

        <Section title="Sesión">
          <Row icon="log-out-outline" label="Cerrar sesión" destructive last onPress={signOut} />
        </Section>

        <Text className="text-center text-meta text-sand-100">
          Artística {Constants.expoConfig?.version ?? ''} · Solo arte hecho por personas
        </Text>
      </Animated.ScrollView>

      <FloatingHeader scrollY={scrollY}>
        {(color) => (
          <>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={24} color={color} />
            </Pressable>
            <Text className="text-destacado font-semibold" style={{ color }}>
              Ajustes
            </Text>
            <View style={{ width: 24 }} />
          </>
        )}
      </FloatingHeader>
    </View>
  );
}
