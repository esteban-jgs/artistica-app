import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { alerta } from '@/components/dialogo';
import { haptics } from '@/lib/haptics';
import { intentar, mensajeDeError } from '@/lib/intentar';
import { prepararImagen, subirImagen } from '@/lib/medios';
import { aPerfilDeLaApp, ponerFoto, quitarFoto } from '@/lib/perfiles';
import { useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

/**
 * Foto de perfil: se elige, se recorta cuadrada, se achica en el teléfono y se
 * sube como cualquier medio; recién ahí se asigna con PUT /perfiles/yo/foto
 * (lote 14b). Se guarda al elegirla, sin esperar el botón Guardar.
 */
export function FotoPerfil() {
  const profile = useProfileStore((state) => state.profile);
  const setProfile = useProfileStore((state) => state.setProfile);
  const updateProfile = useProfileStore((state) => state.updateProfile);
  const isDemo = useProfileStore((state) => state.isDemo);
  const [ocupado, setOcupado] = useState<'subiendo' | 'quitando' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const elegir = async () => {
    if (ocupado) return;
    setError(null);
    const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permiso.granted) {
      setError('Sin permiso para ver tus fotos. Podés darlo en los ajustes del teléfono.');
      return;
    }
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    });
    const foto = r.canceled ? null : r.assets[0];
    if (!foto) return;
    if (isDemo) {
      updateProfile({ photo: foto.uri });
      haptics.success();
      return;
    }
    setOcupado('subiendo');
    const resultado = await intentar(async () => {
      const uri = await prepararImagen({ uri: foto.uri, width: foto.width, height: foto.height });
      return ponerFoto(await subirImagen(uri));
    });
    setOcupado(null);
    if (resultado.ok) {
      setProfile(aPerfilDeLaApp(resultado.valor, profile));
      haptics.success();
    } else {
      haptics.error();
      setError(mensajeDeError(resultado.error, 'No pudimos cambiar la foto. Intentá de nuevo.'));
    }
  };

  const quitar = () => {
    if (ocupado) return;
    alerta('Quitar la foto', 'Tu perfil va a mostrar tu inicial en lugar de la foto.', [
      { text: 'Volver', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          setError(null);
          if (isDemo) {
            updateProfile({ photo: null });
            return;
          }
          setOcupado('quitando');
          const resultado = await intentar(quitarFoto);
          setOcupado(null);
          if (resultado.ok) setProfile(aPerfilDeLaApp(resultado.valor, profile));
          else setError(mensajeDeError(resultado.error, 'No pudimos quitar la foto. Intentá de nuevo.'));
        },
      },
    ]);
  };

  return (
    <View className="items-center gap-3">
      <View>
        <Avatar initial={profile.initial} color={profile.color} size={88} uri={profile.photo} />
        {ocupado && (
          <View className="absolute inset-0 items-center justify-center rounded-full bg-ink/40">
            <ActivityIndicator color={colors.sand[50]} />
          </View>
        )}
      </View>
      <View className="flex-row gap-4">
        <Pressable accessibilityRole="button" onPress={elegir} disabled={ocupado !== null} hitSlop={6}>
          <Text className="text-cuerpo font-semibold text-accent-dark">
            {ocupado === 'subiendo' ? 'Subiendo…' : profile.photo ? 'Cambiar foto' : 'Elegir foto'}
          </Text>
        </Pressable>
        {profile.photo && (
          <Pressable accessibilityRole="button" onPress={quitar} disabled={ocupado !== null} hitSlop={6}>
            <Text className="text-cuerpo font-semibold text-stone-800">{ocupado === 'quitando' ? 'Quitando…' : 'Quitar'}</Text>
          </Pressable>
        )}
      </View>
      {error ? (
        <Text className="text-center text-cuerpo text-accent-dark">{error}</Text>
      ) : (
        <Text className="text-center text-meta text-stone-700">La foto se guarda apenas la elegís.</Text>
      )}
    </View>
  );
}
