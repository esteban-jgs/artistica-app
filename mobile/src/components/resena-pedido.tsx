import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { Estrellas } from '@/components/estrellas';
import { ApiError } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { ESTADOS_RESENABLES, type Resena, TEXTO_MAXIMO, useDejarResena, useResenasPedido } from '@/lib/resenas';
import { useProfileStore } from '@/stores/profile-store';
import { colors, NOTE_SHADOW } from '@/theme';

const PALABRAS = ['', 'Mal', 'Regular', 'Bien', 'Muy bien', 'Excelente'];

function ResenaHecha({ titulo, resena, reportable }: { titulo: string; resena: Resena; reportable?: boolean }) {
  return (
    <View className="gap-1.5">
      <Text className="text-meta font-semibold uppercase tracking-wide text-stone-700">{titulo}</Text>
      <Estrellas value={resena.calificacion} size={18} />
      {resena.texto ? <Text className="text-cuerpo text-ink">{resena.texto}</Text> : null}
      {reportable && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reportar la reseña de ${resena.autor.nombre}`}
          onPress={() => router.push({ pathname: '/reportar', params: { tipo: 'resena', id: resena.id } })}
          hitSlop={8}
          className="self-start">
          <Text className="text-meta font-semibold text-stone-700">Reportar</Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * Reseña al terminar un pedido: cada parte deja una, de 1 a 5 estrellas y con
 * un texto opcional, cuando el pedido está pagado o completado.
 */
export function ResenaPedido({
  pedidoId,
  estado,
  soy,
  otroNombre,
}: {
  pedidoId: string;
  estado: string;
  soy: 'cliente' | 'artista' | null;
  otroNombre: string;
}) {
  const yo = useProfileStore((state) => state.profile.handle);
  const habilitada = soy !== null && ESTADOS_RESENABLES.includes(estado);
  const resenas = useResenasPedido(pedidoId, habilitada);
  const dejar = useDejarResena(pedidoId);
  const [estrellas, setEstrellas] = useState(0);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!habilitada) return null;

  const contenedor = 'gap-3 rounded-xl bg-sand-50 p-4';

  if (resenas.isPending) {
    return (
      <View className={contenedor} style={NOTE_SHADOW}>
        <ActivityIndicator color={colors.accent.DEFAULT} />
      </View>
    );
  }
  if (resenas.isError) {
    return (
      <View className={contenedor} style={NOTE_SHADOW}>
        <Text className="text-cuerpo text-stone-800">No pudimos cargar las reseñas del pedido.</Text>
        <Pressable accessibilityRole="button" onPress={() => resenas.refetch()} className="self-start">
          <Text className="text-cuerpo font-semibold text-accent-dark">Reintentar</Text>
        </Pressable>
      </View>
    );
  }

  const mia = resenas.data.find((r) => r.autor.handle === yo);
  const suya = resenas.data.find((r) => r.autor.handle !== yo);

  const enviar = () => {
    if (estrellas === 0 || dejar.isPending) {
      if (estrellas === 0) setError('Elegí de 1 a 5 estrellas.');
      return;
    }
    setError(null);
    dejar.mutate(
      { calificacion: estrellas, ...(texto.trim() ? { texto: texto.trim() } : {}) },
      {
        onSuccess: () => haptics.success(),
        onError: (causa) => {
          // Ya habia una: para la persona es lo mismo, se muestra la que quedo
          if (causa instanceof ApiError && causa.status === 409) {
            resenas.refetch();
            return;
          }
          haptics.error();
          // Lo escrito no se pierde: por ejemplo, un telefono en el texto da 422
          setError(causa.message);
        },
      },
    );
  };

  return (
    <View className={contenedor} style={NOTE_SHADOW}>
      {mia ? (
        <ResenaHecha titulo="Tu reseña" resena={mia} />
      ) : (
        <>
          <Text className="text-cuerpo font-semibold text-ink">¿Cómo te fue con {otroNombre}?</Text>
          <Estrellas
            value={estrellas}
            onChange={(n) => {
              setEstrellas(n);
              setError(null);
            }}
            disabled={dejar.isPending}
          />
          <Text className="text-center text-meta text-stone-700" accessibilityLiveRegion="polite">
            {estrellas ? PALABRAS[estrellas] : 'Tocá una estrella'}
          </Text>
          <TextInput
            accessibilityLabel="Texto de la reseña"
            value={texto}
            onChangeText={(t) => {
              setTexto(t);
              setError(null);
            }}
            placeholder="Contá cómo fue el trato y el resultado (opcional)"
            placeholderTextColor={colors.stone[700]}
            multiline
            maxLength={TEXTO_MAXIMO}
            editable={!dejar.isPending}
            className="min-h-20 rounded-xl bg-sand-100 px-3 py-2 text-cuerpo text-ink"
            textAlignVertical="top"
          />
          {error && <Text className="text-cuerpo text-accent-dark">{error}</Text>}
          <Pressable
            accessibilityRole="button"
            onPress={enviar}
            disabled={dejar.isPending}
            className={`items-center rounded-full py-3 ${dejar.isPending ? 'bg-accent/50' : 'bg-accent'}`}>
            {dejar.isPending ? (
              <ActivityIndicator color={colors.sand[50]} />
            ) : (
              <Text className="text-cuerpo font-semibold text-sand-50">Publicar reseña</Text>
            )}
          </Pressable>
          <Text className="text-meta text-stone-700">La reseña es pública y no se puede editar.</Text>
        </>
      )}
      {suya && <ResenaHecha titulo={`Reseña de ${suya.autor.nombre}`} resena={suya} reportable />}
    </View>
  );
}
