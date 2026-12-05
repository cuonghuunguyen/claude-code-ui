// Replaces useOpenViewer (viewer-react.ts). The contexts of that file are not runes.
import type { OpenViewer, ViewerState } from "@web/viewer.ts";

/** A callback of stable identity that opens the viewer for the latest shown session. `opener`: the clicked element; without it the focused element. */
export function openViewer(shown: () => { id: string; cwd: string } | undefined, set: (v: ViewerState) => void): OpenViewer {
  return (target, opener) => {
    const s = shown();
    if (s) set({ target, sessionId: s.id, cwd: s.cwd, opener: opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null) });
  };
}
