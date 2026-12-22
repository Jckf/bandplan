// Lint rules for the site's scripts. Run with `npm run lint`.
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", ".venv/"] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],   // `x == null` is used to mean null or undefined
      "no-var": "error",
      "prefer-const": "error",
      "no-shadow": "error",
    },
  },
  { files: ["assets/js/**/*.js", "tests/tests.js"], languageOptions: { globals: globals.browser } },
  { files: ["sw.js"], languageOptions: { sourceType: "script", globals: globals.serviceworker } },
  { files: ["assets/js/theme.js"], languageOptions: { sourceType: "script" } },   // loaded in <head>, not as a module
  { files: ["tests/run.mjs", "*.config.js"], languageOptions: { globals: globals.node } },
];
