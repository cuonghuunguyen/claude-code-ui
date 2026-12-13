<script lang="ts">
  // Test-only: the Files tab and the file dialog on one editor store, as App wires them.
  import type { connect } from "@web/client.ts";
  import type { createEditorStore } from "@web/editor-store.ts";
  import FileDialog from "./file-dialog.svelte";
  import FilesPanel from "./files-panel.svelte";

  let {
    client,
    store,
    onSend,
    onOpenInFiles,
    onOpenTab,
    startOpen,
  }: {
    client: ReturnType<typeof connect>;
    store: ReturnType<typeof createEditorStore>;
    onSend?: (m: string) => void;
    onOpenInFiles?: () => void;
    onOpenTab?: (path: string) => void;
    startOpen?: boolean;
  } = $props();
  let open = $state(!!startOpen);
  let opener = $state<HTMLElement | null>(null);
</script>

<div data-testid="side">
  <FilesPanel
    {client}
    status="connected"
    cwd="/p"
    onSend={onSend ?? (() => {})}
    showTree={false}
    onToggleTree={() => {}}
    editors={store}
    suspended={open}
    onPopOut={() => {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      open = true;
    }}
  />
</div>
<FileDialog
  {open}
  {opener}
  {client}
  status="connected"
  cwd="/p"
  {store}
  onClose={() => (open = false)}
  onSend={(m) => {
    open = false;
    onSend?.(m);
  }}
  onOpenInFiles={() => {
    open = false;
    onOpenInFiles?.();
  }}
  onOpenTab={onOpenTab &&
    ((path) => {
      open = false;
      onOpenTab(path);
    })}
/>
