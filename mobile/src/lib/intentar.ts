// Corre una tarea asincrona y devuelve el resultado o el error, sin que el
// componente necesite try/catch. React Compiler se salta entero cualquier
// componente con try/finally o con condicionales dentro de un try, asi que
// las pantallas usan esto en vez de envolver el await
export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: unknown };

export async function intentar<T>(tarea: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, valor: await tarea() };
  } catch (error) {
    return { ok: false, error };
  }
}

// El mensaje para mostrar: el de la API si lo hay, o uno generico
export function mensajeDeError(error: unknown, porDefecto: string) {
  return error instanceof Error ? error.message : porDefecto;
}
