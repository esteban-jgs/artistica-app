import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { haptics } from '@/lib/haptics';
import { darMeGusta, feedExplorar, feedSeguidos, type Pagina, type Publicacion, quitarMeGusta } from '@/lib/publicaciones';

export type FeedTab = 'seguidos' | 'para-ti';

type FeedData = InfiniteData<Pagina<Publicacion>, string | undefined>;

export const feedKey = (tab: FeedTab) => ['feed', tab] as const;

export function useFeed(tab: FeedTab, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: feedKey(tab),
    queryFn: ({ pageParam }) => (tab === 'seguidos' ? feedSeguidos(pageParam) : feedExplorar(pageParam)),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.siguiente_cursor ?? undefined,
    enabled,
  });
}

// Cambia una publicacion en todas las paginas de todos los feeds cargados
function editarEnFeeds(data: FeedData | undefined, id: string, cambio: (p: Publicacion) => Publicacion) {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => (item.id === id ? cambio(item) : item)),
    })),
  };
}

// Suma o resta al contador de comentarios de una publicacion en los feeds
// cargados, para que la tarjeta quede al dia sin volver a pedir el feed
export function ajustarComentarios(queryClient: QueryClient, id: string, delta: number) {
  queryClient.setQueriesData<FeedData>({ queryKey: ['feed'] }, (data) =>
    editarEnFeeds(data, id, (p) => ({ ...p, comentarios_total: Math.max(0, p.comentarios_total + delta) })),
  );
}

// Me gusta optimista: se marca al instante y se deshace si la API falla
export function useMeGusta() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, liked }: { id: string; liked: boolean }) => (liked ? darMeGusta(id) : quitarMeGusta(id)),
    onMutate: async ({ id, liked }) => {
      await queryClient.cancelQueries({ queryKey: ['feed'] });
      const previos = queryClient.getQueriesData<FeedData>({ queryKey: ['feed'] });
      queryClient.setQueriesData<FeedData>({ queryKey: ['feed'] }, (data) =>
        editarEnFeeds(data, id, (p) =>
          p.mi_me_gusta === liked
            ? p
            : { ...p, mi_me_gusta: liked, me_gusta_total: Math.max(0, p.me_gusta_total + (liked ? 1 : -1)) },
        ),
      );
      return { previos };
    },
    onError: (_error, _vars, context) => {
      for (const [key, data] of context?.previos ?? []) queryClient.setQueryData(key, data);
      haptics.error();
    },
  });
}
