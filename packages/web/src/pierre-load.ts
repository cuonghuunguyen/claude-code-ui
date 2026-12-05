import type * as Pierre from "@pierre/diffs";

/**
 * @pierre/diffs (its renderer, parser and Shiki grammars, ~530 KB) is a separate chunk: the app loads it with the first diff
 * that is drawn (tool card, Changes tab, viewer compare), not with the entry. The themes of code-palette.ts register as the
 * library loads, so they are in place before any diff renders.
 */
let loaded: typeof Pierre | undefined;
let pending: Promise<typeof Pierre> | undefined;
const listeners = new Set<() => void>();

export function loadPierre(): Promise<typeof Pierre> {
  return (pending ??= Promise.all([import("@pierre/diffs"), import("./code-palette.ts")]).then(
    ([pierre, palette]) => {
      palette.registerDiffThemes(pierre.registerCustomTheme);
      loaded = pierre;
      for (const l of listeners) l();
      return pierre;
    },
    (e) => {
      pending = undefined;
      throw e;
    },
  ));
}

/** The library once it has loaded (undefined before). */
export const loadedPierre = (): typeof Pierre | undefined => loaded;

/** Calls `fn` when the library has loaded; returns the unsubscribe. */
export function onPierreLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

