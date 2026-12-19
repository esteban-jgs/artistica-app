import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { LoginGallery } from '@/components/login-gallery';
import { irALaRaiz } from '@/lib/navegar';
import { useCommissionsStore } from '@/stores/commissions-store';
import { useProfileStore } from '@/stores/profile-store';
import { colors, tipografia } from '@/theme';

function getGreeting(hour: number) {
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function getTimeTint(hour: number) {
  if (hour < 12) return 'rgba(240,196,132,0.26)'; // mañana dorada
  if (hour < 19) return 'rgba(198,104,72,0.34)'; // tarde terracota
  return 'rgba(66,74,132,0.34)'; // noche azulada
}

// Bienvenida para quien no tiene sesion. Con sesion guardada la app ni pasa
// por aca: el arranque (index) entra directo al feed
export default function BienvenidaScreen() {
  const insets = useSafeAreaInsets();

  // Entra a la cuenta de demostración, con datos de ejemplo y sin red. Antes
  // colgaba de botones de Google y Apple que nunca se conectaron, y quien los
  // tocaba terminaba en la demo sin saberlo
  const entrarALaDemo = () => {
    useProfileStore.getState().signIn();
    useCommissionsStore.getState().loadDemo();
    irALaRaiz('/home');
  };
  const hour = useMemo(() => new Date().getHours(), []);
  const greeting = useMemo(() => getGreeting(hour), [hour]);
  const timeTint = useMemo(() => getTimeTint(hour), [hour]);

  return (
    <View style={{ flex: 1, backgroundColor: '#18130d' }}>
      <LoginGallery />
      <LinearGradient
        colors={['rgba(24,18,13,0.6)', 'rgba(18,13,9,0.96)']}
        style={{ position: 'absolute', width: '100%', height: '100%' }}
      />
      <View
        pointerEvents="none"
        style={{ position: 'absolute', width: '100%', height: '100%', backgroundColor: timeTint }}
      />

      <SafeAreaView
        edges={['bottom']}
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          paddingTop: 16,
          paddingHorizontal: 22,
          paddingBottom: 24 + insets.bottom,
        }}>
        <View style={{ gap: 10 }}>
          <Text
            className="text-meta"
            style={{
              fontWeight: '600',
              letterSpacing: 2,
              textTransform: 'uppercase',
              color: 'rgba(255,255,255,0.65)',
            }}>
            {greeting}
          </Text>
          <Text
            style={{
              fontFamily: 'InstrumentSerif_400Regular_Italic',
              fontStyle: 'italic',
              ...tipografia.marca,
              color: colors.sand[50],
            }}>
            Artística
          </Text>
          <Text className="text-titulo" style={{ fontWeight: '700', color: colors.sand[50] }}>
            Acá tu talento se ve, se valora y se paga.
          </Text>
          <Text className="text-cuerpo" style={{ color: 'rgba(255,255,255,0.7)' }}>
            Publicá tu obra, construí comunidad con otros artistas y gestioná tus comisiones de
            forma segura.
          </Text>
        </View>

        <Animated.View entering={FadeInDown.springify().damping(16)} style={{ marginTop: 28, gap: 10 }}>
          <ActionButton
            variant="primary"
            icon={<Ionicons name="mail-outline" size={19} color="#ffffff" />}
            label="Crear mi cuenta"
            onPress={() => router.push('/registro')}
          />
          <ActionButton
            variant="surface"
            icon={<Ionicons name="eye-outline" size={17} color="#ffffff" />}
            label="Probar la demo sin cuenta"
            onPress={entrarALaDemo}
          />
          <ActionButton
            variant="ghost"
            icon={<Ionicons name="arrow-forward-outline" size={14} color="rgba(255,255,255,0.82)" />}
            label="Ya tengo cuenta"
            onPress={() => router.push('/ingresar')}
            style={{ alignSelf: 'center' }}
          />
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}
