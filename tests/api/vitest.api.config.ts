import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Kept out of `pnpm test`: these files end in `.api.ts`, which the default pattern ignores.
export default defineConfig({
  root,
  test: {
    include: ["tests/api/**/*.api.ts"],
    globalSetup: ["tests/api/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // One server, one database: files run one after another.
    fileParallelism: false,
  },
});
