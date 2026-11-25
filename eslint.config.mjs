import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      ".agents/**",
      ".github/skills/**",
      ".claude/**",
      ".pnpm-store/**",
    ],
  },
  { ...js.configs.recommended, files: ["**/*.mjs"] },
  ...tseslint.configs.recommended,
];
