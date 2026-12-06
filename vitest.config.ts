import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    // `.tsx` as well as `.ts`: a component's rendered markup is worth asserting
    // directly (srcset, alt text, ARIA) and that needs JSX in the test file.
    include: ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.tsx"],
    environment: "node",
  },
});
