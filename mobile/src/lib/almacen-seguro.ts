import AsyncStorage from '@react-native-async-storage/async-storage';

// Donde Supabase guarda la sesion. El token da acceso completo a la cuenta,
// asi que va al almacen cifrado del sistema (Keystore en Android, Keychain en
// iOS) y no a AsyncStorage, que es un archivo sin cifrar y viaja en los respaldos.

type SecureStoreModule = typeof import('expo-secure-store');

// Con require: un cliente de desarrollo compilado sin el modulo sigue andando
// con AsyncStorage en vez de cerrarse
function secureStore(): SecureStoreModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store') as SecureStoreModule;
  } catch {
    return null;
  }
}

// iOS rechaza valores de mas de 2048 bytes y la sesion los supera: se guarda en trozos.
// La clave indice dice cuantos trozos hay y de que version son ("3:k8f2").
// Primero se escriben los trozos nuevos y recien despues el indice, asi una
// lectura a mitad de camino o la app cerrada mientras escribe siempre ven
// la sesion anterior completa, nunca una mezcla ni un hueco.
const TROZO = 1800;
const claveIndice = (key: string) => `${key}_n`;
const claveTrozo = (key: string, version: string, i: number) => (version ? `${key}_${version}_${i}` : `${key}_${i}`);

type Indice = { cantidad: number; version: string };

async function leerIndice(ss: SecureStoreModule, key: string): Promise<Indice | null> {
  const valor = await ss.getItemAsync(claveIndice(key));
  if (!valor) return null;
  // Las sesiones guardadas antes de las versiones solo tienen la cantidad
  const [cantidad, version = ''] = valor.split(':');
  const n = Number(cantidad);
  return n > 0 ? { cantidad: n, version } : null;
}

async function leer(ss: SecureStoreModule, key: string) {
  const indice = await leerIndice(ss, key);
  if (!indice) return null;
  const trozos = await Promise.all(
    Array.from({ length: indice.cantidad }, (_, i) => ss.getItemAsync(claveTrozo(key, indice.version, i))),
  );
  // Un trozo perdido invalida todo: mejor pedir ingresar de nuevo que usar una sesion rota
  return trozos.some((t) => t === null) ? null : trozos.join('');
}

async function borrarTrozos(ss: SecureStoreModule, key: string, indice: Indice | null) {
  if (!indice) return;
  await Promise.all(
    Array.from({ length: indice.cantidad }, (_, i) =>
      ss.deleteItemAsync(claveTrozo(key, indice.version, i)).catch(() => {}),
    ),
  );
}

// Las operaciones sobre el almacen corren de a una: si Supabase guarda la
// sesion refrescada mientras otra parte la lee, la lectura espera
let cola: Promise<unknown> = Promise.resolve();
function enOrden<T>(tarea: () => Promise<T>): Promise<T> {
  const resultado = cola.then(tarea, tarea);
  cola = resultado.catch(() => {});
  return resultado;
}

const nuevaVersion = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const almacenSeguro = {
  getItem(key: string) {
    return enOrden(async () => {
      const ss = secureStore();
      if (!ss) return AsyncStorage.getItem(key);
      const guardado = await leer(ss, key);
      if (guardado !== null) return guardado;
      // Migracion: una sesion que quedo en AsyncStorage pasa al almacen cifrado
      const anterior = await AsyncStorage.getItem(key);
      if (anterior !== null) {
        await escribir(ss, key, anterior);
        await AsyncStorage.removeItem(key);
      }
      return anterior;
    });
  },
  setItem(key: string, value: string) {
    return enOrden(async () => {
      const ss = secureStore();
      if (!ss) return AsyncStorage.setItem(key, value);
      await escribir(ss, key, value);
    });
  },
  removeItem(key: string) {
    return enOrden(async () => {
      const ss = secureStore();
      await AsyncStorage.removeItem(key);
      if (!ss) return;
      const indice = await leerIndice(ss, key);
      await ss.deleteItemAsync(claveIndice(key));
      await borrarTrozos(ss, key, indice);
    });
  },
};

async function escribir(ss: SecureStoreModule, key: string, value: string) {
  const anterior = await leerIndice(ss, key);
  const version = nuevaVersion();
  const trozos = value.match(new RegExp(`[\\s\\S]{1,${TROZO}}`, 'g')) ?? [''];
  await Promise.all(trozos.map((t, i) => ss.setItemAsync(claveTrozo(key, version, i), t)));
  // El cambio de indice es el momento en que la sesion nueva pasa a valer
  await ss.setItemAsync(claveIndice(key), `${trozos.length}:${version}`);
  await borrarTrozos(ss, key, anterior);
}
