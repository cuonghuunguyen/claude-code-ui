<script lang="ts">
  // One file as a main-area tab (GH-399): the editor of `path` on the shared store, the tab is an item (kept out of Files). On a reload the store has no tab yet: it reads the file.
  // `focusKey`: a new value focuses the editor with a fine pointer, else calls `onFocusTab` (the strip tab: no keyboard on a touch screen).
  import FolderInputIcon from "@lucide/svelte/icons/folder-input";
  import type { EditorView } from "codemirror";
  import { untrack } from "svelte";
  import type { EditorStore } from "@web/editor-store.ts";
  import { cn } from "@web/lib/utils";
  import { Button } from "@/components/ui/button";
  import { editorStore } from "@/lib/runes/editor-store.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import FileEditor from "./files-panel-file-editor.svelte";
  import type { Client } from "./files-panel.types.ts";

  interface Props {
    store: EditorStore;
    path: string;
    cwd: string;
    client: Client;
    focusKey?: number;
    /** The session actions (Add to chat, reveal a folder, Move to Files) exist only in a session's file tab. */
    onSend?: (mention: string) => void;
    onFolder?: (dir: string) => void;
    onLink: (path: string, line?: number) => void;
    onMoveToFiles?: (path: string) => void;
    onFocusTab: () => void;
    /** A tab opened by path (GH-1112): no session behind it. `readOnly`: the file is outside the allowed folders. */
    standalone?: boolean;
    readOnly?: boolean;
  }

  let { store, path, cwd, client, focusKey, onSend, onFolder, onLink, onMoveToFiles, onFocusTab, readOnly }: Props = $props();

  const snap = editorStore(() => store);
  const error = $derived(snap.current.error);
  const loaded = $derived(!!snap.current.tabs[path]);
  const viewRef: { current: EditorView | undefined } = { current: undefined };

  $effect(() => {
    const p = path;
    const ro = !!readOnly;
    untrack(() => {
      const tab = store.get().tabs[p];
      // Reopen closed tab after Move to Files: the store tab is a Files tab again and must leave Files.
      if (tab && ro && !tab.readOnly) store.discard([p]); // restored before the grant was known: read it again, read-only
      if (!store.get().tabs[p]) void store.open(p, { cwd, item: true, ...(ro ? { readOnly: ro } : {}) });
      else if (!tab?.item) store.toItem(p);
    });
  });
  $effect(() => {
    const key = focusKey;
    if (!key || !loaded) return;
    untrack(() => {
      if (!window.matchMedia?.("(pointer: fine)").matches) return onFocusTab();
      let frames = 60;
      // Until it sticks and no modal dialog is left: a closing one keeps the page behind it inert and its focus trap pulls the focus back (GH-504).
      const focus = () => {
        const v = viewRef.current;
        v?.focus();
        if ((document.activeElement !== v?.contentDOM || document.querySelector("[aria-modal=true]")) && frames-- > 0) requestAnimationFrame(focus);
      };
      requestAnimationFrame(focus);
    });
  });
</script>

{#snippet toFiles()}
  <Button size="icon-sm" variant="ghost" onclick={() => onMoveToFiles?.(path)} title={t("files.panel.moveToFiles")} aria-label={t("files.panel.moveToFiles")} class="max-md:size-11 pointer-coarse:size-11" data-testid="file-tab-to-files">
    <FolderInputIcon />
  </Button>
{/snippet}

{#if !loaded}
  <p class={cn("m-auto p-4 text-sm", error ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="file-tab-loading">
    {error ?? t("files.loadingFile")}
  </p>
{:else}
  <FileEditor {store} {path} {cwd} {client} {viewRef} {onSend} {onFolder} {onLink} place={onMoveToFiles ? toFiles : undefined} />
{/if}
