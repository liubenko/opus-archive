import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "opus-archive",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-11-20",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      // Files that exist are served without the Worker; everything else falls through to it.
      // Don't exclude "/_next/static/*" here: an excluded path never reaches the Worker, so a file
      // that is missing (a page opened seconds after a deploy) gets a 404 that browsers keep for a year.
      runWorkerFirst: ["/_vinext/*", "/vinext-client-entry-manifest.json"],
    },
    env: {
      ASSETS: bindings.assets(),
      AI: bindings.ai(),
    },
  }),
});
