import { create } from 'zustand';

// El mismo maximo que la API (MEDIOS_POR_PUBLICACION_MAXIMO en el backend)
export const MEDIOS_POR_PUBLICACION_MAXIMO = 10;

export type PostColor = 'terracota' | 'verde' | 'mostaza' | 'taupe';

export type Post = {
  id: string;
  name: string;
  role: string;
  initial: string;
  color: PostColor;
  // Foto del autor (lote 14b); la demo no la trae
  photo?: string | null;
  time: string;
  place: string;
  // Portada: la primera de `medios`
  image: string;
  // Todas las imagenes en orden (miniaturas) y sus originales para el visor.
  // Sin ellas la publicacion tiene solo `image`
  medios?: string[];
  originales?: string[];
  caption: string;
  tags: string[];
  likes: string;
  comments: number;
  shares: number;
  acceptsCommissions: boolean;
  // Solo en publicaciones que vienen de la API (lib/publicaciones.ts)
  remote?: { handle: string; artistId: string; liked: boolean; newTalent: boolean; obraId: string | null };
};

const INITIAL_POSTS: Post[] = [
  {
    id: '1',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 15 min',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier/800/900',
    caption:
      'Fragmentos de luz para días que necesitan un poco más de color. Esta serie salió de una tarde lluviosa en la que no tenía ganas de pintar nada en particular, solo de mezclar acuarelas hasta encontrar un tono que me gustara. Terminé haciendo seis bocetos y este fue el único que sobrevivió la noche.',
    tags: ['ilustracion', 'acuarela', 'arteCR'],
    likes: '1.3k',
    comments: 24,
    shares: 8,
    acceptsCommissions: true,
  },
  {
    id: '2',
    name: 'Mateo Ríos',
    role: 'Pintor',
    initial: 'M',
    color: 'verde',
    time: 'hace 2 h',
    place: 'Heredia',
    image: 'https://picsum.photos/seed/mateo-rios/800/900',
    caption:
      'Explorando texturas nuevas esta semana. Dejé el pincel plano de lado y volví a las espátulas, que llevaban meses guardadas. Hay algo en raspar la pintura en vez de extenderla que me obliga a pensar la composición de otra forma, menos prolija y más honesta.',
    tags: ['oleo', 'texturas'],
    likes: '842',
    comments: 12,
    shares: 3,
    acceptsCommissions: false,
  },
  {
    id: '3',
    name: 'Sofi Cerámica',
    role: 'Ceramista',
    initial: 'S',
    color: 'mostaza',
    time: 'hace 5 h',
    place: 'Cartago',
    image: 'https://picsum.photos/seed/sofi-ceramica/800/900',
    caption:
      'Nueva tanda saliendo del horno, todavía tibia. Esta vez probé un esmalte distinto, más mate, y el resultado me sorprendió para bien. Son catorce piezas en total, cada una con su propia mancha de ceniza que nunca sale igual dos veces.',
    tags: ['ceramica', 'hechoamano'],
    likes: '2.1k',
    comments: 47,
    shares: 15,
    acceptsCommissions: true,
  },
  {
    id: '4',
    name: 'Taller Norte',
    role: 'Artesanos',
    initial: 'T',
    color: 'taupe',
    time: 'hace 8 h',
    place: 'Alajuela',
    image: 'https://picsum.photos/seed/taller-norte/800/900',
    caption:
      'Trabajando el cuero para el pedido de esta semana. El tinte natural necesita por lo menos tres capas para agarrar bien el color, así que esto viene siendo un proceso lento que no se puede apurar. Vale la pena cuando ves el brillo final.',
    tags: ['cuero', 'talabarteria'],
    likes: '390',
    comments: 6,
    shares: 2,
    acceptsCommissions: false,
  },
  {
    id: '5',
    name: 'Vale Grabados',
    role: 'Grabadora',
    initial: 'V',
    color: 'terracota',
    time: 'hace 12 h',
    place: 'Grecia',
    image: 'https://picsum.photos/seed/vale-grabados/800/900',
    caption:
      'Primera tirada de la serie nueva, tinta todavía fresca. Son veinte ejemplares numerados, grabados a mano en linóleo, y cada uno lleva una pequeña variación porque el rodillo nunca reparte la tinta exactamente igual. Me gusta que ninguno sea idéntico al otro.',
    tags: ['grabado', 'serigrafia'],
    likes: '1.7k',
    comments: 31,
    shares: 9,
    acceptsCommissions: true,
  },
  {
    id: '6',
    name: 'Nico Escultor',
    role: 'Escultor',
    initial: 'N',
    color: 'verde',
    time: 'ayer',
    place: 'Puntarenas',
    image: 'https://picsum.photos/seed/nico-escultor/800/900',
    caption:
      'Piedra bruta convirtiéndose en algo con forma, de a poco. Llevo tres semanas con este bloque de mármol y todavía me falta pulir la base. Hay días en que el cincel no coopera y otros en que todo fluye solo, hoy fue de los buenos.',
    tags: ['escultura', 'piedra'],
    likes: '654',
    comments: 18,
    shares: 4,
    acceptsCommissions: false,
  },
  {
    id: '7',
    name: 'Cami Lentes',
    role: 'Fotógrafa',
    initial: 'C',
    color: 'mostaza',
    time: 'ayer',
    place: 'Escazú',
    image: 'https://picsum.photos/seed/cami-lentes/800/900',
    caption:
      'Rollo revelado de la sesión del fin de semana, todavía con olor a químico. Volví a usar película de 35mm después de mucho tiempo solo con digital y se siente distinto, más lento, más pensado. De treinta y seis tomas me quedo con estas cuatro.',
    tags: ['fotografia', 'analoga'],
    likes: '975',
    comments: 21,
    shares: 6,
    acceptsCommissions: true,
  },
  {
    id: '8',
    name: 'Diego Tinta',
    role: 'Tatuador',
    initial: 'D',
    color: 'taupe',
    time: 'hace 2 d',
    place: 'Liberia',
    image: 'https://picsum.photos/seed/diego-tinta/800/900',
    caption:
      'Diseño flash disponible para quien se anime primero. Lo dibujé pensando en líneas simples que envejezcan bien con los años, nada de detalles que se van a perder con el tiempo. Si te late, escribime y coordinamos la cita.',
    tags: ['tatuaje', 'lineart'],
    likes: '1.1k',
    comments: 38,
    shares: 11,
    acceptsCommissions: false,
  },
  {
    id: '9',
    name: 'Pau Murales',
    role: 'Muralista',
    initial: 'P',
    color: 'terracota',
    time: 'hace 2 d',
    place: 'Turrialba',
    image: 'https://picsum.photos/seed/pau-murales/800/900',
    caption:
      'Último día de andamio, la pared ya respira otro color. Fueron casi dos semanas de trabajo, entre el calor del mediodía y la gente que paraba a preguntar qué estaba pintando. Ver el mural terminado desde la otra cuadra fue la mejor parte de todo el proceso.',
    tags: ['mural', 'streetart', 'arteCR'],
    likes: '2.4k',
    comments: 52,
    shares: 19,
    acceptsCommissions: true,
  },
  {
    id: '10',
    name: 'Rita Telar',
    role: 'Tejedora',
    initial: 'R',
    color: 'verde',
    time: 'hace 3 d',
    place: 'Zarcero',
    image: 'https://picsum.photos/seed/rita-telar/800/900',
    caption:
      'Hilos teñidos con plantas del patio, cada tanda sale distinta. Esta vez usé cáscara de cebolla y hojas de aguacate, y el resultado fue un marrón cálido que no esperaba. Ya está montado en el telar, en unos días les muestro cómo va quedando la pieza.',
    tags: ['textil', 'telar'],
    likes: '703',
    comments: 14,
    shares: 5,
    acceptsCommissions: false,
  },
  {
    id: '11',
    name: 'Fabián Sarchí',
    role: 'Luthier',
    initial: 'F',
    color: 'mostaza',
    time: 'hace 1 sem',
    place: 'Sarchí',
    image: 'https://picsum.photos/seed/fabian-sarchi/800/900',
    caption:
      'Afinando la última guitarra de la tanda antes de entregarla. Esta la hice con cedro y laurel, una combinación que me enseñó mi papá y que todavía prefiero sobre cualquier madera importada. Suena cálida, como esperaba.',
    tags: ['luthier', 'madera', 'hechoamano'],
    likes: '1.5k',
    comments: 29,
    shares: 13,
    acceptsCommissions: true,
  },
  {
    id: '12',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 3 sem',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-2/800/900',
    caption: 'Retrato por encargo, versión final con la paleta que pidió la clienta.',
    tags: ['ilustracion', 'retratos'],
    likes: '980',
    comments: 19,
    shares: 5,
    acceptsCommissions: true,
  },
  {
    id: '13',
    name: 'Mateo Ríos',
    role: 'Pintor',
    initial: 'M',
    color: 'verde',
    time: 'hace 1 sem',
    place: 'Heredia',
    image: 'https://picsum.photos/seed/mateo-rios-2/800/900',
    caption: 'Paisaje del Irazú visto desde el taller, todavía con el óleo fresco.',
    tags: ['oleo', 'paisaje'],
    likes: '611',
    comments: 9,
    shares: 2,
    acceptsCommissions: false,
  },
  {
    id: '14',
    name: 'Sofi Cerámica',
    role: 'Ceramista',
    initial: 'S',
    color: 'mostaza',
    time: 'hace 4 d',
    place: 'Cartago',
    image: 'https://picsum.photos/seed/sofi-ceramica-2/800/900',
    caption: 'Set de tazas esmaltadas a mano, cada una con su propio moteado.',
    tags: ['ceramica', 'hechoamano'],
    likes: '1.4k',
    comments: 33,
    shares: 10,
    acceptsCommissions: true,
  },
  {
    id: '15',
    name: 'Taller Norte',
    role: 'Artesanos',
    initial: 'T',
    color: 'taupe',
    time: 'hace 5 d',
    place: 'Alajuela',
    image: 'https://picsum.photos/seed/taller-norte-2/800/900',
    caption: 'Cinturón de cuero curtido natural, cosido a mano.',
    tags: ['cuero', 'talabarteria'],
    likes: '275',
    comments: 4,
    shares: 1,
    acceptsCommissions: false,
  },
  {
    id: '16',
    name: 'Vale Grabados',
    role: 'Grabadora',
    initial: 'V',
    color: 'terracota',
    time: 'hace 1 sem',
    place: 'Grecia',
    image: 'https://picsum.photos/seed/vale-grabados-2/800/900',
    caption: 'Nuevo motivo botánico, grabado en linóleo a dos tintas.',
    tags: ['grabado', 'serigrafia'],
    likes: '1.2k',
    comments: 22,
    shares: 7,
    acceptsCommissions: true,
  },
  {
    id: '17',
    name: 'Nico Escultor',
    role: 'Escultor',
    initial: 'N',
    color: 'verde',
    time: 'hace 2 sem',
    place: 'Puntarenas',
    image: 'https://picsum.photos/seed/nico-escultor-2/800/900',
    caption: 'Pieza pequeña en madera de guanacaste, terminada esta semana.',
    tags: ['escultura', 'madera'],
    likes: '412',
    comments: 11,
    shares: 3,
    acceptsCommissions: false,
  },
  {
    id: '18',
    name: 'Cami Lentes',
    role: 'Fotógrafa',
    initial: 'C',
    color: 'mostaza',
    time: 'hace 3 d',
    place: 'Escazú',
    image: 'https://picsum.photos/seed/cami-lentes-2/800/900',
    caption: 'Retrato en blanco y negro de la sesión de este fin de semana.',
    tags: ['fotografia', 'retratos'],
    likes: '822',
    comments: 17,
    shares: 4,
    acceptsCommissions: true,
  },
  {
    id: '19',
    name: 'Diego Tinta',
    role: 'Tatuador',
    initial: 'D',
    color: 'taupe',
    time: 'hace 4 d',
    place: 'Liberia',
    image: 'https://picsum.photos/seed/diego-tinta-2/800/900',
    caption: 'Diseño flash a color, disponible para la próxima cita libre.',
    tags: ['tatuaje', 'color'],
    likes: '940',
    comments: 26,
    shares: 8,
    acceptsCommissions: false,
  },
  {
    id: '20',
    name: 'Pau Murales',
    role: 'Muralista',
    initial: 'P',
    color: 'terracota',
    time: 'hace 1 sem',
    place: 'Turrialba',
    image: 'https://picsum.photos/seed/pau-murales-2/800/900',
    caption: 'Boceto del próximo mural, a la espera de luz verde del municipio.',
    tags: ['mural', 'boceto'],
    likes: '1.1k',
    comments: 20,
    shares: 6,
    acceptsCommissions: true,
  },
  {
    id: '21',
    name: 'Rita Telar',
    role: 'Tejedora',
    initial: 'R',
    color: 'verde',
    time: 'hace 2 sem',
    place: 'Zarcero',
    image: 'https://picsum.photos/seed/rita-telar-2/800/900',
    caption: 'Tapiz chiquito con lana teñida con achiote, recién bajado del telar.',
    tags: ['textil', 'telar'],
    likes: '398',
    comments: 7,
    shares: 2,
    acceptsCommissions: false,
  },
  {
    id: '22',
    name: 'Fabián Sarchí',
    role: 'Luthier',
    initial: 'F',
    color: 'mostaza',
    time: 'hace 2 sem',
    place: 'Sarchí',
    image: 'https://picsum.photos/seed/fabian-sarchi-2/800/900',
    caption: 'Mandolina en proceso, encordada por primera vez para probar el tono.',
    tags: ['luthier', 'madera'],
    likes: '867',
    comments: 15,
    shares: 5,
    acceptsCommissions: true,
  },
  // Historial extra de Luna Atelier para que su cuenta se sienta
  // veterana (mas obras, mas alcance) en vez de recien llegada.
  {
    id: '23',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 1 mes',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-3/800/900',
    caption: 'Portada para un cuento infantil, mi primer encargo editorial grande.',
    tags: ['ilustracion', 'editorial'],
    likes: '2.2k',
    comments: 41,
    shares: 16,
    acceptsCommissions: true,
  },
  {
    id: '24',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 2 meses',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-4/800/900',
    caption: 'Serie de personajes para un juego de mesa costarricense.',
    tags: ['ilustracion', 'personajes'],
    likes: '1.6k',
    comments: 27,
    shares: 9,
    acceptsCommissions: false,
  },
  {
    id: '25',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 3 meses',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-5/800/900',
    caption: 'Acuarela suelta de un domingo sin encargos pendientes.',
    tags: ['acuarela', 'arteCR'],
    likes: '890',
    comments: 14,
    shares: 4,
    acceptsCommissions: true,
  },
  {
    id: '26',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 4 meses',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-6/800/900',
    caption: 'Mural pequeño en el café donde trabajo los jueves.',
    tags: ['mural', 'ilustracion'],
    likes: '1.1k',
    comments: 22,
    shares: 7,
    acceptsCommissions: false,
  },
  {
    id: '27',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 5 meses',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-7/800/900',
    caption: 'Set de stickers que saqué a la venta y se agotó en dos días.',
    tags: ['ilustracion', 'stickers'],
    likes: '3.1k',
    comments: 58,
    shares: 24,
    acceptsCommissions: true,
  },
  {
    id: '28',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 7 meses',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-8/800/900',
    caption: 'Retrato de pareja, regalo de aniversario para un cliente recurrente.',
    tags: ['ilustracion', 'retratos'],
    likes: '1.4k',
    comments: 19,
    shares: 6,
    acceptsCommissions: true,
  },
  {
    id: '29',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 9 meses',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-9/800/900',
    caption: 'Boceto de la serie "Mundos suaves" que después se volvió mi estilo fijo.',
    tags: ['ilustracion', 'boceto'],
    likes: '760',
    comments: 11,
    shares: 3,
    acceptsCommissions: false,
  },
  {
    id: '30',
    name: 'Luna Atelier',
    role: 'Ilustradora',
    initial: 'L',
    color: 'terracota',
    time: 'hace 1 año',
    place: 'San José',
    image: 'https://picsum.photos/seed/luna-atelier-10/800/900',
    caption: 'La primera ilustración que publiqué acá, todavía le tengo cariño.',
    tags: ['ilustracion', 'arteCR'],
    likes: '540',
    comments: 8,
    shares: 2,
    acceptsCommissions: true,
  },
];

// Artistas que la cuenta mock ya sigue al abrir la app, para que la
// pestana Seguidos no arranque vacia.
const INITIAL_FOLLOWED = ['Sofi Cerámica', 'Vale Grabados', 'Cami Lentes', 'Pau Murales', 'Fabián Sarchí'];

const MINUTES_PER_UNIT: Record<string, number> = {
  min: 1,
  h: 60,
  d: 60 * 24,
  sem: 60 * 24 * 7,
  mes: 60 * 24 * 30,
  meses: 60 * 24 * 30,
  año: 60 * 24 * 365,
  años: 60 * 24 * 365,
};

// Antiguedad aproximada de un texto relativo ("hace 2 h", "ayer"), para
// poder ordenar el feed de Seguidos cronologicamente sobre los mocks.
export function ageInMinutes(time: string) {
  if (time === 'ahora') return 0;
  if (time === 'ayer') return 60 * 24;
  const match = /^hace (\d+) (\S+)$/.exec(time);
  if (!match) return Number.MAX_SAFE_INTEGER;
  return Number(match[1]) * (MINUTES_PER_UNIT[match[2]] ?? Number.MAX_SAFE_INTEGER);
}

type PostsState = {
  posts: Post[];
  followed: string[];
  addPost: (post: Omit<Post, 'id' | 'likes' | 'comments' | 'shares'>) => void;
  hidePost: (id: string) => void;
  toggleFollow: (name: string) => void;
};

// Mock de sesion, sin persistencia: el feed se resetea a INITIAL_POSTS al
// recargar la app. Cuando exista el backend, addPost, hidePost y
// toggleFollow se reemplazan por la mutacion real y esta store se puede borrar.
export const usePostsStore = create<PostsState>((set) => ({
  posts: INITIAL_POSTS,
  followed: INITIAL_FOLLOWED,
  addPost: (post) =>
    set((state) => ({
      posts: [
        { ...post, id: `local-${Date.now()}`, likes: '0', comments: 0, shares: 0 },
        ...state.posts,
      ],
    })),
  hidePost: (id) => set((state) => ({ posts: state.posts.filter((post) => post.id !== id) })),
  toggleFollow: (name) =>
    set((state) => ({
      followed: state.followed.includes(name)
        ? state.followed.filter((item) => item !== name)
        : [...state.followed, name],
    })),
}));
