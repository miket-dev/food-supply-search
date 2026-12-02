import path from "node:path";
import { loadRootEnv } from "./root-env";
import { defineConfig } from "vitest/config";

loadRootEnv();

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // "server-only" throws outside a React Server Components bundle.
      "server-only": path.resolve(__dirname, "tests/server-only-stub.ts"),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    // DB tests share one database; run files one after another.
    fileParallelism: false,
    // The first DB test file applies migrations (prisma migrate deploy), which can take over 10 s.
    hookTimeout: 60_000,
  },
});
