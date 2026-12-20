import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

// ZFB builds the site first. Only the staged public files enter Vite's
// client environment; private Worker modules enter its server graph.
export default defineConfig({
  // Let the Worker forward OPTIONS; Vite's CORS middleware would answer it.
  server: { cors: false },
  publicDir: ".cloudflare/zfb-public",
  plugins: [cloudflare({ inspectorPort: process.env.CI ? false : undefined })],
});
