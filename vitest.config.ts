import { defineConfig } from "vitest/config";

// Unit tests cover pure modules only (no Workers runtime), so skip the Cloudflare Vite plugin.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node" }
});
