import { bindings, defineConfig } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "zfb-example-reverse-proxy",
    entrypoint: "./cloudflare/worker-entry.mjs",
    compatibilityDate: "2026-05-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    previewUrls: true,
    env: { ASSETS: bindings.assets(), PROXY_ORIGIN: bindings.text(mode === "production" ? "https://httpbingo.org" : (process.env.LOCAL_TEST_PROXY_ORIGIN ?? "https://httpbingo.org")) },
    assets: { notFoundHandling: "404-page", runWorkerFirst: ["/proxy/*"] },
    // Cloudflare dashboard owns custom-domain aliases.
  },
}));
