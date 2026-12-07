import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "extras/**",
      "coverage/**",
      "apps/movil/android/**",
      "apps/movil/ios/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    // Con noUncheckedIndexedAccess, indexar un arreglo que se sabe lleno pide `!`.
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
  {
    // Tiros dorados: corren en Node.
    files: ["packages/core/test/**/*.ts"],
    languageOptions: { globals: { process: "readonly" } },
  },
  {
    // Scripts de la plantilla y archivos de configuración: corren en Node.
    files: ["scripts/**/*.mjs", "*.config.{js,ts}", "apps/*/vite.config.js", "apps/*/metas.mjs"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        fetch: "readonly",
        Response: "readonly",
        AbortSignal: "readonly",
      },
    },
  },
  {
    // El motor debe ser determinista y correr igual en cliente, servidor y bot.
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        "window",
        "document",
        "navigator",
        "performance",
        "requestAnimationFrame",
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Usa el generador con semilla del motor." },
        { object: "Date", property: "now", message: "El motor no lee el reloj." },
        ...["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "hypot", "exp", "log", "pow", "cbrt"].map(
          (property) => ({
            object: "Math",
            property,
            message:
              "No da el mismo bit en todos los navegadores. Usa dmath.ts (dsin, dcos, dln) o Math.sqrt.",
          }),
        ),
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "NewExpression[callee.name='Date']", message: "El motor no lee el reloj." },
      ],
    },
  },
  {
    // Las pruebas del motor pueden comparar contra Math.sin y compañía.
    files: ["packages/core/src/**/*.test.ts"],
    rules: { "no-restricted-properties": "off" },
  },
);
