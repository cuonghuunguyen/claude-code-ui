// Svelte side of the parity harness: the Svelte app's own Vite config, the harness folder as root, the fake daemon.
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import svelte from "../../web-svelte/vite.config.ts";
import { fakeDaemon, harnessEntry } from "./fake-daemon-plugin.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url)).replaceAll("\\", "/");

export default mergeConfig(svelte, {
  root: here("./"),
  cacheDir: here("../node_modules/.vite-svelte"),
  publicDir: here("../../web/public"),
  plugins: [fakeDaemon(), harnessEntry("/svelte-main.ts")],
  server: { fs: { allow: [here("../../..")] } },
  logLevel: "warn",
});
