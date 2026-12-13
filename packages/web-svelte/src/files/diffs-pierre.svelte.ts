// Replaces usePierre (diffs.tsx): the library once it has loaded (undefined before); the first reader starts the load.
import type * as Pierre from "@pierre/diffs";
import { loadedPierre, loadPierre, onPierreLoaded } from "@web/pierre-load.ts";
import { external } from "@/lib/external.svelte";

export { loadPierre };

export function pierre(): { readonly current: typeof Pierre | undefined } {
  return external(
    (cb) => {
      const off = onPierreLoaded(cb);
      if (!loadedPierre()) void loadPierre().catch(() => undefined);
      return off;
    },
    loadedPierre,
  );
}
