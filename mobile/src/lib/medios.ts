import { api, ApiError } from '@/lib/api';
import type { Publicacion } from '@/lib/publicaciones';

// Lo que acepta la API (D12): JPEG, PNG o WebP de hasta 5 MB
const TAMANO_MAXIMO = 5 * 1024 * 1024;
const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
// Suficiente para verse nitido en cualquier telefono y quedar lejos del limite
const LADO_MAXIMO = 2048;

type SubidaRespuesta = {
  medio_id: string;
  bucket: string;
  ruta: string;
  token: string;
  url_subida: string;
  expira_en: string;
};

type ManipulatorModule = typeof import('expo-image-manipulator');

// Se carga con require por la misma razon que haptics: un cliente de
// desarrollo compilado sin el modulo sube la foto sin achicar en vez de caerse
function manipulator(): ManipulatorModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-image-manipulator') as ManipulatorModule;
  } catch {
    return null;
  }
}

// Achica la foto a LADO_MAXIMO por su lado mayor y la pasa a JPEG
export async function prepararImagen(foto: { uri: string; width: number; height: number }) {
  const modulo = manipulator();
  if (!modulo) return foto.uri;
  try {
    const horizontal = foto.width >= foto.height;
    const lado = horizontal ? foto.width : foto.height;
    let contexto = modulo.ImageManipulator.manipulate(foto.uri);
    if (lado > LADO_MAXIMO) {
      contexto = contexto.resize(horizontal ? { width: LADO_MAXIMO } : { height: LADO_MAXIMO });
    }
    const imagen = await contexto.renderAsync();
    const resultado = await imagen.saveAsync({ compress: 0.82, format: modulo.SaveFormat.JPEG });
    return resultado.uri;
  } catch {
    return foto.uri;
  }
}

// Los tres pasos de D12: pedir la URL firmada, subir directo a Storage y
// confirmar. Devuelve el id del medio, listo para una publicacion
export async function subirImagen(uri: string): Promise<string> {
  const archivo = await (await fetch(uri)).blob();
  const tipo = TIPOS.includes(archivo.type) ? archivo.type : 'image/jpeg';
  if (archivo.size > TAMANO_MAXIMO) {
    throw new ApiError(422, 'La foto pesa más de 5 MB. Probá con otra o recortala.');
  }

  const subida = await api<SubidaRespuesta>('/medios', {
    method: 'POST',
    body: { content_type: tipo, tamano_bytes: archivo.size },
  });

  let respuesta: Response;
  try {
    respuesta = await fetch(subida.url_subida, {
      method: 'PUT',
      headers: { 'Content-Type': tipo },
      body: archivo,
    });
  } catch {
    throw new ApiError(0, 'Se cortó la subida de la foto. Revisá tu conexión e intentá de nuevo.');
  }
  if (!respuesta.ok) throw new ApiError(respuesta.status, 'No pudimos subir la foto. Intentá de nuevo.');

  await api(`/medios/${subida.medio_id}/confirmar`, { method: 'POST' });
  return subida.medio_id;
}

export const crearPublicacion = (datos: { texto: string; medios: string[]; obra_id?: string }) =>
  api<Publicacion>('/publicaciones', { method: 'POST', body: datos });

type FotoLocal = { uri: string; width: number; height: number };

// Sube varias fotos de a pocas a la vez: mas rapido que una por una y sin
// saturar la conexion del telefono. `yaSubidas` (uri local a id de medio)
// evita repetir las que subieron en un intento anterior. Devuelve siempre lo
// que si subio, aunque alguna falle, para que el reintento continue desde ahi
export async function subirVarias(
  fotos: FotoLocal[],
  yaSubidas: Record<string, string>,
  simultaneas = 3,
): Promise<{ ids: string[]; subidas: Record<string, string>; error: unknown }> {
  const subidas = { ...yaSubidas };
  const pendientes = fotos.filter((foto) => !subidas[foto.uri]);
  let siguiente = 0;
  const trabajar = async () => {
    while (siguiente < pendientes.length) {
      const foto = pendientes[siguiente++];
      subidas[foto.uri] = await subirImagen(await prepararImagen(foto));
    }
  };
  const resultados = await Promise.allSettled(
    Array.from({ length: Math.min(simultaneas, pendientes.length) }, trabajar),
  );
  const fallo = resultados.find((resultado) => resultado.status === 'rejected');
  return { ids: fotos.map((foto) => subidas[foto.uri]), subidas, error: fallo?.reason ?? null };
}
