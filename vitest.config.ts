import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests run in plain Node, without the Workers runtime.
export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });
