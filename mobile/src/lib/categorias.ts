// Las categorias por las que se filtra Explorar. El backend compara
// `profiles.categorias` y `obras.categorias` texto por texto, asi que el
// artista elige una de esta lista en Editar perfil y se guarda tal cual,
// junto a su oficio libre ("Ilustradora digital")
export const CATEGORIAS = ['Dibujantes', 'Pintores', 'Artesanos', 'Escultores', 'Fotógrafos', 'Músicos'] as const;

export type Categoria = (typeof CATEGORIAS)[number];

export function esCategoria(valor: string): valor is Categoria {
  return (CATEGORIAS as readonly string[]).includes(valor);
}

// De `categorias` de la API a lo que muestra la app, y de vuelta
export function separarCategorias(categorias: string[]) {
  return {
    category: categorias.find(esCategoria) ?? '',
    role: categorias.find((c) => !esCategoria(c)) ?? '',
  };
}

export function unirCategorias(category: string, role: string) {
  return [...new Set([category, role.trim()].filter(Boolean))];
}
