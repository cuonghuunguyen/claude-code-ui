import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { assetsInlineLimit } from "../web/assets-inline.ts";
import { precompress } from "../web/precompress.ts";
import { appVersion, preloadInter, thirdPartyLicenses } from "../web/vite-plugins.ts";
import { lucideIcon } from "./lucide-icon-plugin.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const port = process.env.PORT ?? 4280;

// Same build contract as packages/web: pure logic comes from packages/web/src through `@web`; public assets are shared.
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [lucideIcon(), svelte(), tailwindcss(), preloadInter(), thirdPartyLicenses(), precompress()],
  publicDir: here("../web/public"),
  build: { assetsInlineLimit },
  resolve: { alias: { "@web": here("../web/src"), "@": here("./src") } },
  server: { host: "127.0.0.1", fs: { allow: [here("../..")] }, proxy: { "/media": { target: `http://127.0.0.1:${port}` }, "/mcp/callback": { target: `http://127.0.0.1:${port}` }, "/app-icon": { target: `http://127.0.0.1:${port}` }, "/ws": { target: `ws://127.0.0.1:${port}`, ws: true } } },
});
