// Design system de la app: la unica fuente de colores, tipografia y sombras.
//
// CommonJS a proposito: tailwind.config.js lo carga directo al compilar y
// Node no lee .ts sin herramientas extra. Las clases (`bg-accent`,
// `text-cuerpo`, ...) salen de aca, y el codigo que necesita el valor en JS
// (un `color` de Ionicons, un `style` con fontSize) lo importa de
// `@/theme` en vez de escribir el numero a mano.
//
// Regla: ningun tamano de letra fuera de `tipografia`. El lint rechaza las
// clases de Tailwind por defecto (text-sm, text-xl, text-[11px]) y los
// fontSize con numero literal.

const colors = {
  ink: {
    DEFAULT: '#201d1a',
    700: '#3d362f',
    600: '#4a423a',
  },
  accent: {
    // D6: el terracota de los botones baja de #c2653b a #aa5a36 para que el
    // texto crema encima pase WCAG AA (4.71:1 en lugar de 3.81:1)
    DEFAULT: '#aa5a36',
    dark: '#a1512d',
    darker: '#ae5731',
  },
  sand: {
    50: '#fdf8f3',
    100: '#f7f5f1',
    200: '#efece7',
    300: '#e2ddd5',
  },
  stone: {
    400: '#a49a90',
    500: '#9b9187',
    // 600 y 700 son el gris secundario de texto: 4.75:1 sobre sand-50 (WCAG AA)
    600: '#766e66',
    700: '#766e66',
    // Gris de texto fuerte: 6:1 sobre sand-50
    800: '#655e57',
    900: '#5c534b',
  },
  gold: '#d99a3f',
  sage: '#3f6b63',
};

// Los cuatro colores de rol del artista: avatares, insignias, cinta washi.
// `base` es el color solido; `bg` y `fg`, la pastilla tenida de la insignia
const roleColors = {
  terracota: { base: colors.accent.DEFAULT, bg: 'rgba(194,101,59,0.14)', fg: colors.accent.dark },
  verde: { base: colors.sage, bg: 'rgba(63,107,99,0.16)', fg: colors.sage },
  mostaza: { base: colors.gold, bg: 'rgba(217,154,63,0.2)', fg: '#93641f' },
  taupe: { base: colors.stone[700], bg: 'rgba(139,130,121,0.16)', fg: colors.stone[900] },
};

// Escala de texto en pixeles reales. Cada rol trae su interlineado, asi que
// no hace falta `leading-*`. En clases: `text-meta`, `text-cuerpo`, etc.
const tipografia = {
  // Fechas, contadores, insignias en mayuscula, ejes de graficas
  meta: { fontSize: 11, lineHeight: 15 },
  // Texto corrido: mensajes, comentarios, descripciones, botones secundarios
  cuerpo: { fontSize: 13, lineHeight: 18 },
  // Titulos de tarjeta, campos de formulario, boton principal, pie de foto
  destacado: { fontSize: 15, lineHeight: 20 },
  // Titulo de un estado de pantalla: "Anticipo pagado", "Gracias por avisar"
  titulo: { fontSize: 18, lineHeight: 24 },
  // Nombre de perfil y titulo de pantalla en serif
  encabezado: { fontSize: 24, lineHeight: 28 },
  // Montos y titulos de ingreso y registro
  display: { fontSize: 32, lineHeight: 36 },
  // Solo el logo de la bienvenida
  marca: { fontSize: 44, lineHeight: 48 },
};

// Tamano de la letra que la persona elige en Ajustes, encima del que ya
// pide el sistema. No pasa de 1.5: mas grande, las pastillas y la barra de
// navegacion ya no entran en un telefono
const escalasTexto = [
  { id: 'normal', etiqueta: 'Normal', factor: 1 },
  { id: 'grande', etiqueta: 'Grande', factor: 1.15 },
  { id: 'mas-grande', etiqueta: 'Más grande', factor: 1.3 },
  { id: 'maxima', etiqueta: 'Máxima', factor: 1.5 },
];

// Los roles llegan a las clases como variables CSS (--texto-cuerpo,
// --interlineado-cuerpo...), asi el tamano cambia sin recompilar. El logo
// no escala: es marca, no texto de lectura
/**
 * @param {number} factor
 * @returns {Record<`--${string}`, number>}
 */
function variablesTexto(factor) {
  /** @type {Record<`--${string}`, number>} */
  const variables = {};
  for (const [rol, { fontSize, lineHeight }] of Object.entries(tipografia)) {
    const f = rol === 'marca' ? 1 : factor;
    variables[`--texto-${rol}`] = Math.round(fontSize * f);
    variables[`--interlineado-${rol}`] = Math.round(lineHeight * f);
  }
  return variables;
}

// Elevacion de lo que flota sobre la pagina: tarjetas de encabezado,
// pastillas, la barra de navegacion. Mismo tinte calido, distinta fuerza
const FLOAT_SHADOW = {
  shadowColor: colors.ink[700],
  shadowOpacity: 0.12,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
  elevation: 5,
};

const PILL_SHADOW = {
  shadowColor: colors.ink[700],
  shadowOpacity: 0.16,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
  elevation: 6,
};

// Papel sobre corcho: una sombra corta y firme que marca el borde, mas
// una larga y suave que lo despega del tablero. Con boxShadow, porque la
// elevation de Android da una sombra gris pareja que se ve plastica.
// Dibuja el contorno de la caja que la lleva: esa caja tiene que medir
// lo mismo que el papel, o la sombra delata el espacio de mas.
const NOTE_SHADOW = {
  boxShadow: '0px 1px 2px rgba(48,28,12,0.40), 0px 8px 16px rgba(48,28,12,0.28)',
};

module.exports = {
  colors,
  roleColors,
  tipografia,
  escalasTexto,
  variablesTexto,
  FLOAT_SHADOW,
  PILL_SHADOW,
  NOTE_SHADOW,
};
