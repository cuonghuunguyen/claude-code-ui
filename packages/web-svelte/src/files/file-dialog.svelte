<script lang="ts">
  // File dialog: the Files tab (tree, tabs, editor) in a large modal over the same editor store (docs/spec.md "Session view UX › File dialog").
  // Opened by Pop out and from the timeline (Read cards, file references). Esc or Close closes it; focus is trapped and returns to the opener.
  import type { GitRepo } from "@claude-ui/protocol";
  import type { ConnectionStatus } from "@web/client.ts";
  import type { EditorStore } from "@web/editor-store.ts";
  import { trapTab } from "@web/focus-trap.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import { shownPrompt } from "@/components/app/config-dialog.svelte";
  import { Dialog, DialogBackdrop, DialogPopup, DialogPortal } from "@/components/ui/dialog";
  import { t } from "@/lib/runes/i18n.svelte";
  import FilesPanel from "./files-panel.svelte";
  import type { Client } from "./files-panel.types.ts";
  import DialogClose from "./viewer-dialog-dialog-close.svelte";

  interface Props {
    open: boolean;
    /** The element focused when the dialog opened; focus returns to it on close, else to the prompt box. */
    opener?: HTMLElement | null;
    client: Client;
    status: ConnectionStatus;
    cwd: string;
    side?: string;
    sideLabel?: string;
    store: EditorStore;
    gitStamp?: string;
    onClose: () => void;
    /** An @mention for the prompt: the caller closes the dialog so the insertion is visible; the drafts stay in the store. */
    onSend: (mention: string) => void;
    onCopy?: (text: string, what: string) => void;
    onShowChanges?: (path: string) => void;
    repos?: RepoList;
    onShowGraph?: () => void;
    onOpenCommit?: (repo: GitRepo, hash: string) => void;
    /** Open in editor: close the dialog and show the Files tab. */
    onOpenInFiles?: () => void;
    /** Open in tab (GH-399): the caller closes the dialog and opens the file as a main-area tab. */
    onOpenTab?: (path: string) => void;
    /** A path that is a file tab already: the caller closes the dialog and focuses that tab. */
    onItem?: (path: string) => void;
  }

  let { open, opener, client, status, cwd, side, sideLabel, store, gitStamp, onClose, onSend, onCopy, onShowChanges, repos, onShowGraph, onOpenCommit, onOpenInFiles, onOpenTab, onItem }: Props = $props();

  /** The Files tab swaps its Pop out button for a status line while the dialog is open, so that opener is gone on close: its replacement gets the focus. */
  const replacement = (o: HTMLElement | null | undefined) => (o?.dataset.testid === "files-popout" ? document.querySelector<HTMLElement>("[data-testid=files-popout]") : null);
  /** Opened by the Files tab's Pop out button on a device with a mouse (not touch). */
  const popOutByMouseOrKeys = (o: HTMLElement | null | undefined) => o?.dataset.testid === "files-popout" && !!window.matchMedia?.("(pointer: fine)").matches;

  // App clears the opener with the dialog, and the close asks finalFocus after that.
  let lastOpener: HTMLElement | null | undefined;
  // Open in tab: the caller focused the new tab's editor, so the close must not pull the focus back to the opener (GH-504).
  let keepFocus = false;
  $effect.pre(() => {
    if (open) {
      lastOpener = opener;
      keepFocus = false;
    }
  });
  let showTree = $state(true);
  // Esc that CodeMirror's search panel already handled (it closes the panel) must not close the dialog.
  let escHandled = false;
</script>

<Dialog bind:open={() => open, (o) => !o && onClose()}>
  <DialogPortal>
    <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
    <DialogPopup
      initialFocus={() => (popOutByMouseOrKeys(opener) ? (store.view.current?.contentDOM ?? true) : true)}
      finalFocus={() => (keepFocus ? false : lastOpener?.isConnected ? lastOpener : (replacement(lastOpener) ?? shownPrompt() ?? true))}
      onkeydown={(e: KeyboardEvent) => {
        if (e.key === "Escape") escHandled = e.defaultPrevented;
        trapTab(e as never);
      }}
      onEscapeKeydown={(e: KeyboardEvent) => escHandled && e.preventDefault()}
      aria-modal="true"
      aria-label={t("files.title")}
      data-testid="file-dialog"
      class="fixed inset-0 z-50 m-auto flex h-[min(100dvh-32px,90dvh)] w-[min(100vw-32px,1200px)] flex-col overflow-hidden rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:h-dvh max-sm:w-full max-sm:rounded-none"
    >
      <!-- Unmounted with `open`, not after the close transition: the Files tab's editor takes the parked state over in the same commit. -->
      {#if open}
        <FilesPanel
          surface="dialog"
          editors={store}
          {client}
          {status}
          {cwd}
          {side}
          {sideLabel}
          {onSend}
          {onCopy}
          {onShowChanges}
          {repos}
          {onShowGraph}
          {onOpenCommit}
          {onOpenInFiles}
          onOpenTab={onOpenTab && ((p: string) => ((keepFocus = true), onOpenTab(p)))}
          {onItem}
          {showTree}
          onToggleTree={() => (showTree = !showTree)}
          {gitStamp}
        >
          {#snippet headerEnd()}<DialogClose />{/snippet}
        </FilesPanel>
      {/if}
    </DialogPopup>
  </DialogPortal>
</Dialog>
