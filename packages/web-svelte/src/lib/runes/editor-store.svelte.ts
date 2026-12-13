// Replaces useEditorStore, useEditorSync (editor-store-react.ts). editorSync runs in one mounted view (the Files tab).
import type { connect, ConnectionStatus } from "@web/client.ts";
import type { EditorStore } from "@web/editor-store.ts";
import { isDirty } from "@web/files.ts";
import { external } from "../external.svelte.ts";

type Client = ReturnType<typeof connect>;

export const editorStore = (store: () => EditorStore) => {
  const e = $derived(external(store().subscribe, store().get));
  return {
    get current() {
      return e.current;
    },
  };
};

/** The fs.watch list, fs.changed re-reads and the unsaved-edits unload warning. `store` and `client` are fixed for the view. */
export function editorSync(store: EditorStore, client: Client, status: () => ConnectionStatus, watch: () => string[], enabled: () => boolean = () => true) {
  const snap = external(store.subscribe, store.get);
  const paths = $derived(Object.keys(snap.current.tabs));
  const watchKey = $derived([...new Set([...paths, ...watch()])].join("\n"));
  const dirty = $derived(Object.values(snap.current.tabs).some(isDirty));
  let watched = new Set<string>();
  // Like an editor: leaving or reloading the page with unsaved edits asks first.
  $effect(() => {
    if (!enabled() || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });
  $effect(() => {
    if (!enabled()) return;
    if (status() !== "connected") return void watched.clear();
    const key = watchKey;
    const current = paths;
    // Re-read each newly watched path once the watch is armed: a change between the opening read (or while offline) and the watch baseline is not reported.
    const added = current.filter((p) => !watched.has(p));
    watched = new Set(current);
    client
      .request({ type: "fs.watch", paths: key ? key.split("\n") : [] })
      .then(() => added.forEach((p) => void store.refresh(p)))
      .catch(() => {});
  });
  $effect(() =>
    enabled()
      ? client.onFsChanged((m) => {
          if (!store.get().tabs[m.path]) return;
          void store.refresh(m.path);
          store.nudge();
        })
      : undefined,
  );
}
