import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests never hit the network (see .kiro/steering/testing.md).
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.property.test.ts"],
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
