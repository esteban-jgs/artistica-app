const plugin = require('tailwindcss/plugin');
const { colors, tipografia, variablesTexto } = require('./src/theme/tokens');

// Tamanos de letra: solo los roles de tokens.js. Reemplaza la escala por
// defecto de Tailwind (text-sm, text-xl...), que en NativeWind va en rem
// de 14 px y daba tamanos como 12.25 o 17.5. Cada clase lee una variable,
// para que el tamano elegido en Ajustes se aplique sin recompilar
const fontSize = Object.fromEntries(
  Object.keys(tipografia).map((rol) => [
    rol,
    [`var(--texto-${rol})`, { lineHeight: `var(--interlineado-${rol})` }],
  ]),
);

// Valores por defecto de esas variables: la escala normal
const raiz = Object.fromEntries(
  Object.entries(variablesTexto(1)).map(([nombre, px]) => [nombre, `${px}px`]),
);

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    fontSize,
    extend: {
      colors,
      fontFamily: {
        serif: ['InstrumentSerif_400Regular', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [plugin(({ addBase }) => addBase({ ':root': raiz }))],
};
