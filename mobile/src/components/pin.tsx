import { View } from 'react-native';

// La chinche que sostiene cada nota contra el corcho: publicaciones del
// feed y tarjetas de perfil. El contenedor que la usa tiene que declarar
// el mismo ancho que la tarjeta: el "50%" se calcula contra ese ancho, y
// si el padre lo deja ambiguo (un "items-center" sin ancho propio) la
// chinche termina flotando fuera de la tarjeta.
export function Pin({ color }: { color: string }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: -9,
        left: '50%',
        marginLeft: -9,
        zIndex: 10,
        elevation: 10,
        height: 18,
        width: 18,
        borderRadius: 9,
        backgroundColor: color,
        shadowColor: '#000',
        shadowOpacity: 0.3,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 2 },
      }}>
      <View
        style={{
          position: 'absolute',
          top: 3,
          left: 4,
          height: 5,
          width: 5,
          borderRadius: 2.5,
          backgroundColor: 'rgba(255,255,255,0.45)',
        }}
      />
    </View>
  );
}
