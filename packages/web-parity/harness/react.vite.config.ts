// React side of the parity harness: the web app's own Vite config, the harness folder as root, the fake daemon.
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import web from "../../web/vite.config.ts";
import { fakeDaemon, harnessEntry } from "./fake-daemon-plugin.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url)).replaceAll("\\", "/");

export default mergeConfig(web, {
  root: here("./"),
  cacheDir: here("../node_modules/.vite-react"),
  publicDir: here("../../web/public"),
  plugins: [fakeDaemon(), harnessEntry("/react-main.tsx")],
  server: { fs: { allow: [here("../../..")] } },
  logLevel: "warn",
});
