import { memo, useState } from 'react';
import { FlatList, type LayoutChangeEvent, Text, View } from 'react-native';

import { Image } from '@/components/image';
import { colors } from '@/theme';

// Imagenes de una publicacion, en orden. Con una sola se ve como una foto
// simple; con varias se desliza y muestra contador y puntos.
export const MediaCarousel = memo(function MediaCarousel({
  medios,
  aspectRatio,
  recyclingKey,
}: {
  medios: string[];
  aspectRatio: number;
  recyclingKey: string;
}) {
  const [width, setWidth] = useState(0);
  const [current, setCurrent] = useState(0);
  const handleLayout = (event: LayoutChangeEvent) => setWidth(Math.floor(event.nativeEvent.layout.width));

  if (medios.length === 1) {
    return <Image source={{ uri: medios[0] }} recyclingKey={recyclingKey} style={{ width: '100%', aspectRatio }} />;
  }

  return (
    <View style={{ width: '100%', aspectRatio }} onLayout={handleLayout}>
      {width > 0 && (
        <FlatList
          data={medios}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(uri, index) => `${index}-${uri}`}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          onMomentumScrollEnd={(event) => setCurrent(Math.round(event.nativeEvent.contentOffset.x / width))}
          windowSize={3}
          renderItem={({ item }) => <Image source={{ uri: item }} style={{ width, height: '100%' }} />}
        />
      )}
      <View pointerEvents="none" className="absolute left-3 top-3 rounded-full bg-ink/70 px-2 py-0.5">
        <Text className="text-meta font-semibold text-sand-50">
          {current + 1}/{medios.length}
        </Text>
      </View>
      <View pointerEvents="none" className="absolute inset-x-0 bottom-3 flex-row justify-center gap-1.5">
        {medios.map((uri, index) => (
          <View
            key={`${index}-${uri}`}
            style={{
              height: 6,
              width: 6,
              borderRadius: 3,
              backgroundColor: index === current ? colors.sand[50] : 'rgba(253,248,243,0.45)',
            }}
          />
        ))}
      </View>
    </View>
  );
});
