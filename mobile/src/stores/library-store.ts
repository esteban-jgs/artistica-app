import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Post } from '@/stores/posts-store';

type LibraryState = {
  // Copia de cada publicacion, la mas reciente primero: asi la coleccion se
  // dibuja aunque la publicacion ya no este en ningun feed cargado
  saved: Post[];
  liked: Post[];
  toggleSaved: (post: Post) => boolean;
  // Registra el me gusta para la lista "Me gusta". En publicaciones de la API
  // el estado de verdad lo tiene el servidor (mi_me_gusta)
  setLiked: (post: Post, liked: boolean) => void;
  // Publicaciones que quien mira eligio no ver mas. La API no tiene donde
  // guardarlo, asi que vive en el telefono, como los guardados
  hidden: string[];
  hide: (id: string) => void;
  clear: () => void;
};

function without(list: Post[], id: string) {
  return list.filter((item) => item.id !== id);
}

// Los guardados todavia no tienen backend: viven en el telefono. La API no
// lista "mis me gusta", asi que esa lista tambien es local
export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      saved: [],
      liked: [],
      toggleSaved: (post) => {
        const isSaved = get().saved.some((item) => item.id === post.id);
        set({ saved: isSaved ? without(get().saved, post.id) : [post, ...get().saved] });
        return !isSaved;
      },
      setLiked: (post, liked) =>
        set({ liked: liked ? [post, ...without(get().liked, post.id)] : without(get().liked, post.id) }),
      hidden: [],
      hide: (id) => set({ hidden: get().hidden.includes(id) ? get().hidden : [id, ...get().hidden].slice(0, 500) }),
      clear: () => set({ saved: [], liked: [], hidden: [] }),
    }),
    {
      name: 'artistica-biblioteca',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ saved, liked, hidden }) => ({ saved, liked, hidden }),
      // La version 0 guardaba solo ids, que no alcanzan para dibujar
      migrate: () => ({ saved: [], liked: [], hidden: [] }),
    },
  ),
);
