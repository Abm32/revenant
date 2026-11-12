import next from "@next/eslint-plugin-next";

// Flat config (ESLint 10 / Next 16). `next lint` was removed in Next 16, so
// linting runs through the ESLint CLI directly (`npm run lint`). We load
// @next/eslint-plugin-next's core-web-vitals rules without the
// typescript-eslint type-aware layer, which does not yet support the
// TypeScript 7 compiler API bundled by eslint-config-next
// (https://github.com/typescript-eslint/typescript-eslint/issues/10940).
export default [
  {
    ignores: [".next/**", "node_modules/**", ".morgue/**", "crypt/**"],
  },
  next.configs["core-web-vitals"],
];
