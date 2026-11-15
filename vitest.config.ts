import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests never hit the network (see .kiro/steering/testing.md). The default
    // environment is node; component tests opt into jsdom with a per-file
    // `// @vitest-environment jsdom` docblock.
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "src/**/*.property.test.ts"],
    watch: false,
    // Task 1 is scaffolding only and adds no tests; later tasks add the suites.
    // Keep the runner green on an empty suite rather than erroring.
    passWithNoTests: true,
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
});
