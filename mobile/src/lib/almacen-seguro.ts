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

// iOS rechaza valores de mas de 2048 bytes y la sesion los supera: se guarda en trozos
const TROZO = 1800;
const claveCantidad = (key: string) => `${key}_n`;
const claveTrozo = (key: string, i: number) => `${key}_${i}`;

async function leer(ss: SecureStoreModule, key: string) {
  const cantidad = Number(await ss.getItemAsync(claveCantidad(key)));
  if (!cantidad) return null;
  const trozos = await Promise.all(Array.from({ length: cantidad }, (_, i) => ss.getItemAsync(claveTrozo(key, i))));
  // Un trozo perdido invalida todo: mejor pedir ingresar de nuevo que usar una sesion rota
  return trozos.some((t) => t === null) ? null : trozos.join('');
}

async function borrar(ss: SecureStoreModule, key: string) {
  const cantidad = Number(await ss.getItemAsync(claveCantidad(key))) || 0;
  await Promise.all(Array.from({ length: cantidad }, (_, i) => ss.deleteItemAsync(claveTrozo(key, i))));
  await ss.deleteItemAsync(claveCantidad(key));
}

export const almacenSeguro = {
  async getItem(key: string) {
    const ss = secureStore();
    if (!ss) return AsyncStorage.getItem(key);
    const guardado = await leer(ss, key);
    if (guardado !== null) return guardado;
    // Migracion: una sesion que quedo en AsyncStorage pasa al almacen cifrado
    const anterior = await AsyncStorage.getItem(key);
    if (anterior !== null) {
      await almacenSeguro.setItem(key, anterior);
      await AsyncStorage.removeItem(key);
    }
    return anterior;
  },
  async setItem(key: string, value: string) {
    const ss = secureStore();
    if (!ss) return AsyncStorage.setItem(key, value);
    await borrar(ss, key);
    const trozos = value.match(new RegExp(`[\\s\\S]{1,${TROZO}}`, 'g')) ?? [''];
    await Promise.all(trozos.map((t, i) => ss.setItemAsync(claveTrozo(key, i), t)));
    await ss.setItemAsync(claveCantidad(key), String(trozos.length));
  },
  async removeItem(key: string) {
    const ss = secureStore();
    await AsyncStorage.removeItem(key);
    if (ss) await borrar(ss, key);
  },
};
