<script lang="ts">
  // Test-only: several Files views on one editor store.
  //  kind "sync": the one editor sync of the store plus two panels of two folders (App's wiring: the panels run no sync of their own).
  //  kind "two": two panels, each shown or hidden (GH-396).
  import type { connect } from "@web/client.ts";
  import type { createEditorStore } from "@web/editor-store.ts";
  import { editorSync } from "@/lib/runes/editor-sync.svelte";
  import FilesPanel from "./files-panel.svelte";

  let {
    kind,
    client,
    store,
    p = true,
    q = true,
    openP,
    openQ,
  }: {
    kind: "sync" | "two";
    client: ReturnType<typeof connect>;
    store: ReturnType<typeof createEditorStore>;
    p?: boolean;
    q?: boolean;
    openP?: string;
    openQ?: string;
  } = $props();
  // svelte-ignore state_referenced_locally
  if (kind === "sync") editorSync(store, client, () => "connected", () => []);
</script>

{#if kind === "sync"}
  <FilesPanel {client} status="connected" cwd="/p" onSend={() => {}} showTree onToggleTree={() => {}} editors={store} sync={false} openPath="/p/a.ts" />
  <FilesPanel {client} status="connected" cwd="/q" onSend={() => {}} showTree onToggleTree={() => {}} editors={store} sync={false} openPath="/q/b.ts" />
{:else}
  <div data-cwd="/p">
    <FilesPanel {client} status="connected" cwd="/p" onSend={() => {}} showTree={false} onToggleTree={() => {}} editors={store} sync={false} visible={p} suspended={!p} openPath={openP} />
  </div>
  <div data-cwd="/q">
    <FilesPanel {client} status="connected" cwd="/q" onSend={() => {}} showTree={false} onToggleTree={() => {}} editors={store} sync={false} visible={q} suspended={!q} openPath={openQ} />
  </div>
{/if}
