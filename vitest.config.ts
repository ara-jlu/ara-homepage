import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Worker の入口が読む cloudflare:email は Workers の中にしか無いので、テストでは偽物に差し替える。
  resolve: { alias: { "cloudflare:email": resolve(import.meta.dirname, "test/support/cloudflare-email.ts") } },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    globalSetup: ["./test/global-setup.ts"],
    // ビルドを2回走らせ、ブラウザも起動するので既定のタイムアウトでは足りない。
    hookTimeout: 300_000,
    testTimeout: 60_000,
  },
});
