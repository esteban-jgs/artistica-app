import { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Image } from '@/components/image';
import { Pin } from '@/components/pin';
import { colors, NOTE_SHADOW, roleColors } from '@/theme';

// Piezas del perfil, compartidas por el perfil propio y el de un artista
// (demo y API)

// Cuantas obras se abren en abanico junto a la foto
export const FEATURED_COUNT = 3;

export type ObraPerfil = { id: string; image: string; caption?: string; obraId?: string };

// Nota de papel pineada al corcho, a todo el ancho
export function NotaPerfil({ pinColor, children }: { pinColor: string; children: ReactNode }) {
  return (
    <View className="mt-6" style={[NOTE_SHADOW, { alignSelf: 'stretch' }]}>
      <Pin color={pinColor} />
      <View className="gap-3 rounded-xl bg-sand-50 p-4">{children}</View>
    </View>
  );
}

// Foto redonda con el aro del color del rol
export function FotoConAro({ uri, color }: { uri: string; color: string }) {
  return (
    <View
      className="h-16 w-16 items-center justify-center overflow-hidden rounded-full"
      style={{ borderWidth: 2, borderColor: color }}>
      <Image source={{ uri }} className="h-full w-full" />
    </View>
  );
}

// La foto de perfil pineada a la par de unas obras, no sola arriba de una
// caja de stats: el perfil abre mostrando quien es y que hace en el mismo gesto
export function TiraDestacada<T extends ObraPerfil>({
  pinColor,
  foto,
  obras,
  onOpen,
}: {
  pinColor: string;
  foto: ReactNode;
  obras: T[];
  onOpen: (obra: T) => void;
}) {
  return (
    <View className="flex-row justify-center pt-4" style={{ paddingLeft: obras.length > 0 ? 36 : 0 }}>
      <View style={[NOTE_SHADOW, { width: 104 }]} className="rounded-xl">
        <Pin color={pinColor} />
        <View className="items-center justify-center overflow-hidden rounded-xl bg-sand-50" style={{ width: 104, height: 120 }}>
          {foto}
        </View>
      </View>
      {obras.map((obra, index) => (
        <Pressable
          key={obra.id}
          onPress={() => onOpen(obra)}
          accessibilityRole="imagebutton"
          accessibilityLabel={obra.caption ? `Obra: ${obra.caption}` : 'Ver obra'}
          style={[
            NOTE_SHADOW,
            {
              width: 92,
              height: 92,
              marginLeft: -22,
              marginTop: index % 2 === 0 ? 16 : 26,
              transform: [{ rotate: `${index % 2 === 0 ? -6 : 5}deg` }],
              zIndex: FEATURED_COUNT - index,
            },
          ]}
          className="overflow-hidden rounded-xl bg-sand-50">
          <Image source={{ uri: obra.image }} className="h-full w-full" />
        </Pressable>
      ))}
    </View>
  );
}

// El rol o la disciplina, en la pastilla del color del artista
export function PastillaRol({ texto, color }: { texto: string; color: keyof typeof roleColors }) {
  const tono = roleColors[color];
  return (
    <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: tono.bg }}>
      <Text className="text-meta font-medium" style={{ color: tono.fg }}>
        {texto}
      </Text>
    </View>
  );
}

// Abierto en verde; cerrado o sin servicios en gris
export function PastillaEstado({ abierto, texto }: { abierto: boolean; texto: string }) {
  return (
    <View
      className="rounded-full px-2.5 py-1"
      style={{ backgroundColor: abierto ? 'rgba(63,107,99,0.16)' : 'rgba(139,130,121,0.16)' }}>
      <Text className="text-meta font-semibold uppercase" style={{ color: abierto ? colors.sage : colors.stone[900] }}>
        {texto}
      </Text>
    </View>
  );
}

export function BotonSeguir({
  siguiendo,
  onPress,
  disabled = false,
}: {
  siguiendo: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      className={siguiendo ? 'mt-2 rounded-full bg-sand-200 px-6 py-2' : 'mt-2 rounded-full bg-accent px-6 py-2'}>
      <Text className={siguiendo ? 'text-cuerpo font-semibold text-ink' : 'text-cuerpo font-semibold text-sand-50'}>
        {siguiendo ? 'Siguiendo' : 'Seguir'}
      </Text>
    </Pressable>
  );
}

export function Pestanas<T extends string>({
  opciones,
  activa,
  onCambiar,
}: {
  opciones: { id: T; label: string }[];
  activa: T;
  onCambiar: (id: T) => void;
}) {
  return (
    <View className="mt-6 flex-row gap-6 rounded-xl bg-sand-50 px-4 pt-3" style={NOTE_SHADOW} accessibilityRole="tablist">
      {opciones.map((opcion) => {
        const seleccionada = opcion.id === activa;
        return (
          <Pressable
            key={opcion.id}
            onPress={() => onCambiar(opcion.id)}
            className="pb-3"
            accessibilityRole="tab"
            accessibilityState={{ selected: seleccionada }}>
            <Text
              className={
                seleccionada ? 'border-b-2 border-ink pb-3 text-cuerpo font-semibold text-ink' : 'text-cuerpo text-stone-700'
              }>
              {opcion.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
