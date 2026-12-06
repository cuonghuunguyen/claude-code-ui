import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const ICON = fileURLToPath(new URL("./src/lib/lucide-icon.svelte", import.meta.url));

/** Every `@lucide/svelte` icon renders through src/lib/lucide-icon.svelte (same props and markup, fewer nodes and effects) instead of the package's Icon.svelte. */
export const lucideIcon = (): Plugin => ({
  name: "claude-ui:lucide-icon",
  enforce: "pre",
  resolveId(source, importer) {
    if (source === "../Icon.svelte" && importer && /[\\/]@lucide[\\/]svelte[\\/]dist[\\/]icons[\\/]/.test(importer)) return ICON;
  },
});
