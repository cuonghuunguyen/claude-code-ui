import { useEffect, useRef, useSyncExternalStore } from "react";
import type { connect, ConnectionStatus } from "./client.ts";
import { isDirty } from "./files.ts";
import type { EditorSnapshot, EditorStore } from "./editor-store.ts";

type Client = ReturnType<typeof connect>;

export const useEditorStore = (store: EditorStore): EditorSnapshot => useSyncExternalStore(store.subscribe, store.get);

/** The fs.watch list, fs.changed re-reads and the unsaved-edits unload warning; called by one mounted view (the Files tab). */
export function useEditorSync(store: EditorStore, client: Client, status: ConnectionStatus, watch: string[], enabled = true) {
  const { tabs } = useEditorStore(store);
  const paths = Object.keys(tabs);
  const watchPaths = [...new Set([...paths, ...watch])];
  const watchKey = watchPaths.join("\n");
  const watched = useRef(new Set<string>());
  const dirty = Object.values(tabs).some(isDirty);
  // Like an editor: leaving or reloading the page with unsaved edits asks first.
  useEffect(() => {
    if (!enabled || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, enabled]);
  useEffect(() => {
    if (!enabled) return;
    if (status !== "connected") return void watched.current.clear();
    // Re-read each newly watched path once the watch is armed: a change between the opening read (or while offline) and the watch baseline is not reported.
    const added = paths.filter((p) => !watched.current.has(p));
    watched.current = new Set(paths);
    client
      .request({ type: "fs.watch", paths: watchPaths })
      .then(() => added.forEach((p) => void store.refresh(p)))
      .catch(() => {});
  }, [status, watchKey, enabled]);
  useEffect(
    () =>
      enabled
        ? client.onFsChanged((m) => {
            if (!store.get().tabs[m.path]) return;
            void store.refresh(m.path);
            store.nudge();
          })
        : undefined,
    [client, enabled],
  );
}
