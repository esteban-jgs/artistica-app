// Contraste WCAG de los pares de colores de texto de la app.
// Uso, desde mobile/: node e2e/auditoria/contraste.js
const { colors: c } = require('../../src/theme/colors.js');

const lum = (h) => {
  const v = [1, 3, 5]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// Texto normal necesita 4.5:1 (WCAG AA); iconos y fondos de botón, 3:1
const pares = [
  ['texto secundario (stone-700) sobre papel', c.stone[700], c.sand[50], 4.5],
  ['texto secundario (stone-700) sobre sand-100', c.stone[700], c.sand[100], 4.5],
  ['horas y fechas (stone-600) sobre papel', c.stone[600], c.sand[50], 4.5],
  ['texto fuerte (stone-800) sobre papel', c.stone[800], c.sand[50], 4.5],
  ['texto terracota chico (accent-dark) sobre papel', c.accent.dark, c.sand[50], 4.5],
  ['tinta sobre papel', c.ink.DEFAULT, c.sand[50], 4.5],
  ['crema sobre el vidrio de tinta', c.sand[50], c.ink.DEFAULT, 4.5],
  ['tinta sobre dorado (La quiero)', c.ink.DEFAULT, c.gold, 4.5],
  ['texto crema sobre botón terracota', c.sand[50], c.accent.DEFAULT, 4.5],
  ['icono terracota sobre papel', c.accent.DEFAULT, c.sand[50], 3],
];

let fallas = 0;
for (const [nombre, a, b, meta] of pares) {
  const v = ratio(a, b);
  if (v < meta) fallas += 1;
  console.log(`${v >= meta ? 'OK   ' : 'FALLA'} ${v.toFixed(2)}:1 (meta ${meta})  ${nombre}`);
}
process.exitCode = fallas > 0 ? 1 : 0;
