import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { assetsInlineLimit } from "./assets-inline.ts";
import { precompress } from "./precompress.ts";
import { reactCompiler } from "./react-compiler.ts";
import { appVersion, preloadInter, thirdPartyLicenses } from "./vite-plugins.ts";

// Dev: `npm run dev` proxies /ws to the daemon on PORT (default 4280).
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [react(), reactCompiler(), tailwindcss(), preloadInter(), thirdPartyLicenses(), precompress()],
  build: { assetsInlineLimit },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { host: "127.0.0.1", proxy: { "/media": { target: `http://127.0.0.1:${process.env.PORT ?? 4280}` }, "/app-icon": { target: `http://127.0.0.1:${process.env.PORT ?? 4280}` }, "/ws": { target: `ws://127.0.0.1:${process.env.PORT ?? 4280}`, ws: true } } },
});
