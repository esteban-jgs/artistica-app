import { router } from 'expo-router';

// Una entrada de portafolio: una publicacion con una o varias imagenes.
// `image` es la portada y `medios` la lista completa, si tiene mas de una.
export type EntradaGaleria = {
  id?: string;
  image: string;
  caption?: string;
  obraId?: string;
  // La publicacion y su conteo de comentarios, para abrirlos desde el visor
  postId?: string;
  comentarios?: number;
  medios?: string[];
};

// Abre el visor con todas las imagenes del portafolio en orden, para
// deslizar entre fotos de una misma publicacion y entre publicaciones. Cada
// foto lleva el texto y la obra de su publicacion. Arranca en la portada de
// `actual`.
export function abrirGaleria(
  entradas: EntradaGaleria[],
  actual: EntradaGaleria,
  extra: Record<string, string | undefined>,
) {
  const fotos: Omit<EntradaGaleria, 'id' | 'medios'>[] = [];
  let inicio = 0;
  let encontrada = false;
  for (const entrada of entradas) {
    if (entrada.id !== undefined && entrada.id === actual.id) {
      inicio = fotos.length;
      encontrada = true;
    }
    for (const image of entrada.medios?.length ? entrada.medios : [entrada.image]) {
      fotos.push({
        image,
        caption: entrada.caption,
        obraId: entrada.obraId,
        postId: entrada.postId,
        comentarios: entrada.comentarios,
      });
    }
  }
  // Una obra que no esta en el portafolio se abre sola
  if (!encontrada) {
    fotos.length = 0;
    fotos.push({
      image: actual.image,
      caption: actual.caption,
      obraId: actual.obraId,
      postId: actual.postId,
      comentarios: actual.comentarios,
    });
    inicio = 0;
  }
  router.push({
    pathname: '/ver-obra',
    params: { image: fotos[inicio].image, items: JSON.stringify(fotos), index: String(inicio), ...extra },
  });
}
