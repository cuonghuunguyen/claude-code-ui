// Vite plugins shared by both harness configs: the fake daemon redirect and the per-app entry script of scenes.html.
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url)).replaceAll("\\", "/");
export const realClient = here("../../web/src/client.ts");
export const fakeClient = here("../../web/src/fake-client.ts");

/** Redirects every import of packages/web/src/client.ts (React app and Svelte app via `@web`) to the fake daemon. The fake itself still reaches the real module for types and helpers. */
export function fakeDaemon(): Plugin {
  return {
    name: "parity-fake-daemon",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!/client\.ts$/.test(source) || importer?.replaceAll("\\", "/") === fakeClient) return;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (r?.id.replaceAll("\\", "/") === realClient) return fakeClient;
    },
  };
}

/** Fills `__ENTRY__` of scenes.html with the entry file of the app under test. */
export function harnessEntry(entry: string): Plugin {
  // The dependency scan must start at the entry itself: the placeholder in scenes.html does not resolve.
  return { name: "parity-entry", config: () => ({ optimizeDeps: { entries: [`.${entry}`] } }), transformIndexHtml: (html) => html.replaceAll("__ENTRY__", entry) };
}
