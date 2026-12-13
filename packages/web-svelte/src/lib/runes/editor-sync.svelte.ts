// Replaces EditorSync (editor-sync-react.ts): call once from the root component; the one editor sync of the shared store for every Files view.
import type { connect, ConnectionStatus } from "@web/client.ts";
import type { EditorStore } from "@web/editor-store.ts";
import { editorSync as sync } from "./editor-store.svelte.ts";

export function editorSync(store: EditorStore, client: ReturnType<typeof connect>, status: () => ConnectionStatus, watch: () => string[]) {
  sync(store, client, status, watch, () => true);
  $effect(() => void (status() === "connected" && store.restore()));
}
