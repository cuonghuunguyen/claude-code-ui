<script lang="ts">
  // A file tab opened by path (GH-1112): no session behind it. It asks the daemon first (`ensure`: inside the roots, granted, or the confirm), also after a reload,
  // because a grant lasts as long as the daemon. Cancel closes the tab.
  import { untrack } from "svelte";
  import type { EditorStore } from "@web/editor-store.ts";
  import type { Readable } from "@web/open-path.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import FileTab from "./files-panel-file-tab.svelte";
  import type { Client } from "./files-panel.types.ts";

  interface Props {
    store: EditorStore;
    path: string;
    cwd: string;
    client: Client;
    focusKey?: number;
    onSend?: (mention: string) => void;
    onFolder?: (dir: string) => void;
    onLink: (path: string, line?: number) => void;
    onMoveToFiles?: (path: string) => void;
    onFocusTab: () => void;
    ensure: (path: string) => Promise<Readable>;
    onCancel: () => void;
  }

  let { ensure, onCancel, ...rest }: Props = $props();

  let r = $state<Readable>();
  $effect(() => {
    const p = rest.path;
    let live = true;
    r = undefined;
    void untrack(() => ensure(p)).then((x) => {
      if (!live) return;
      if ("cancelled" in x) onCancel();
      else r = x;
    });
    return () => void (live = false);
  });
</script>

{#if !r || "cancelled" in r}
  <p class="m-auto p-4 text-muted-foreground text-sm" role="status" data-testid="file-tab-loading">
    {t("files.loadingFile")}
  </p>
{:else if "error" in r}
  <p class="m-auto p-4 text-destructive text-sm" role="status" data-testid="file-tab-loading">
    {r.error}
  </p>
{:else}
  <FileTab {...rest} standalone readOnly={r.readOnly} />
{/if}
