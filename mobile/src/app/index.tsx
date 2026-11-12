import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { LoginGallery } from '@/components/login-gallery';
import { cargarMiPerfil, DESTINO } from '@/lib/sesion';
import { useAuthStore } from '@/stores/auth-store';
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

export default function AuthScreen() {
  const insets = useSafeAreaInsets();
  const authLoading = useAuthStore((state) => state.isLoading);
  const session = useAuthStore((state) => state.session);
  const checked = useRef(false);
  // Se enciende solo si la sesion guardada no pudo validarse (sin servidor)
  const [sinValidar, setSinValidar] = useState(false);
  // Mientras se lee la sesion guardada y se carga el perfil no se muestra la
  // bienvenida: con sesion, la persona debe ir directo al feed sin verla
  const validando = authLoading || (session !== null && !sinValidar);

  // Con una sesion guardada al abrir la app se salta la bienvenida. Solo se
  // mira una vez: las sesiones que nacen en ingresar o registro navegan solas
  useEffect(() => {
    if (authLoading || checked.current) return;
    checked.current = true;
    if (!useAuthStore.getState().session) return;
    // Sin servidor se queda en la bienvenida y se puede ingresar de nuevo
    cargarMiPerfil()
      .then((result) => router.replace(DESTINO[result]))
      .catch(() => setSinValidar(true));
  }, [authLoading]);

  // Entra a la cuenta de demostración, con datos de ejemplo y sin red. Antes
  // colgaba de botones de Google y Apple que nunca se conectaron, y quien los
  // tocaba terminaba en la demo sin saberlo
  const entrarALaDemo = () => {
    useProfileStore.getState().signIn();
    useCommissionsStore.getState().loadDemo();
    router.replace('/home');
  };
  const hour = useMemo(() => new Date().getHours(), []);
  const greeting = useMemo(() => getGreeting(hour), [hour]);
  const timeTint = useMemo(() => getTimeTint(hour), [hour]);

  if (validando) {
    return (
      <View style={{ flex: 1, backgroundColor: '#18130d', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.sand[50]} />
      </View>
    );
  }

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

        <View style={{ marginTop: 28, gap: 10 }}>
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
        </View>
      </SafeAreaView>
    </View>
  );
}
