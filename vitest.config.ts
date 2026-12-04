import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["agents/test/**/*.test.ts", "scripts/**/*.test.ts", "web/src/lib/**/*.test.ts"] },
});
