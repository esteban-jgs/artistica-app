// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

// Tamanos de letra solo desde src/theme/tokens.js: ni la escala por defecto
// de Tailwind ni valores arbitrarios ni numeros sueltos en un style
const TAMANO_SUELTO = String.raw`/\btext-(xs|sm|base|lg|[2-9]?xl|\[\d+(\.\d+)?px\])(?![\w-])/`;
const MENSAJE = 'Usá los roles de tipografia de src/theme/tokens.js (text-meta, text-cuerpo, ...).';

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: `Literal[value=${TAMANO_SUELTO}]`, message: MENSAJE },
        { selector: `TemplateElement[value.raw=${TAMANO_SUELTO}]`, message: MENSAJE },
        { selector: "Property[key.name=/^(fontSize|lineHeight)$/][value.type='Literal']", message: MENSAJE },
      ],
      // React Compiler se salta entero el componente que no sabe compilar
      // (try/finally, condicionales dentro de un try...) y lo deja sin
      // optimizar sin avisar. Aca se avisa: usar intentar() de lib/intentar
      "react-hooks/todo": "error",
      "react-hooks/unsupported-syntax": "error",
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
]);
