import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "e2e/layout/results/**", "e2e/layout/report/**", "e2e/layout/win-sheet/**", "e2e/tutorial/results/**", "e2e/tutorial/report/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts"],
    languageOptions: { globals: globals.browser },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      eqeqeq: ["error", "smart"],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  {
    // Config files and the asset generators in tools/ run under Node, not in a
    // browser, and are not part of the client bundle.
    files: ["*.config.ts", "*.config.js", "tools/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    // The frame-rate scripts (perf/) run under Node and drive a test browser; parts run in the page.
    files: ["perf/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // The layout check (e2e/layout) runs under Node, and its measuring
    // functions run in the page.
    files: ["e2e/**/*.ts"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      eqeqeq: ["error", "smart"],
    },
  },
);
