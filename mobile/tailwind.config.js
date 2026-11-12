const { colors, tipografia } = require('./src/theme/tokens');

// Tamanos de letra: solo los roles de tokens.js. Reemplaza la escala por
// defecto de Tailwind (text-sm, text-xl...), que en NativeWind va en rem
// de 14 px y daba tamanos como 12.25 o 17.5
const fontSize = Object.fromEntries(
  Object.entries(tipografia).map(([rol, { fontSize: tam, lineHeight }]) => [
    rol,
    [`${tam}px`, { lineHeight: `${lineHeight}px` }],
  ]),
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
  plugins: [],
};
