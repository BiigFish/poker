import { defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "poker",
    compatibilityDate: "2026-04-07",
    entrypoint: "src/worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    exports: {
      // One Durable Object per table: it owns the deck, the chips and the clock.
      PokerTable: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
