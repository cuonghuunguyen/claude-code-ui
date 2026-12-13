<script lang="ts" module>
  /** The prompt box of the shown tab (session or new-session tab); hidden tabs' boxes have no layout box. */
  // Split view (GH-356): the prompt box of the active split only, never the other split's (focusing it would make that split active). The split has none (permission panel, subagent view): null.
  export const shownPrompt = () => {
    const find = (root: ParentNode) => root.querySelectorAll<HTMLElement>("textarea[data-prompt]");
    // GH-401: a docked session's prompt box is never the shown tab's.
    const own = (root: ParentNode) => [...find(root)].filter((el) => !el.closest("[data-docked-session]"));
    if (document.querySelector('[data-testid="split"]')) {
      const active = document.querySelector('[data-testid="split"][data-active]');
      return (active && own(active)[0]) || null;
    }
    return own(document).find((el) => el.offsetParent) ?? null;
  };
</script>

<script lang="ts">
  // Shell of the config dialogs (MCP servers, plugins, skills; docs/spec.md "Config dialogs"): the "Open project" modal look
  // (OpenCode dialog tokens), a full-height sheet below sm, Esc or Close returns the focus to the shown prompt box.
  import type { Snippet } from "svelte";
  import XIcon from "@lucide/svelte/icons/x";
  import { trapTab } from "@web/focus-trap.ts";
  import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    title: string;
    open: boolean;
    onClose: () => void;
    /** A write runs, Esc and Close do nothing (the extension's dialog stays open while adding or removing). */
    busy?: boolean;
    footer?: Snippet;
    children?: Snippet;
    testId?: string;
    /** Where the focus goes on close (default: the shown prompt box). */
    finalFocus?: () => HTMLElement | null;
  };
  let { title, open, onClose, busy, footer, children, testId, finalFocus }: Props = $props();
</script>

<Dialog bind:open={() => open, (o) => !o && !busy && onClose()}>
  <DialogContent
    finalFocus={() => (finalFocus ?? shownPrompt)() ?? true}
    onkeydown={trapTab}
    class="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-560px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,560px)] w-[min(100vw-24px,640px)] flex-col rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:top-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:rounded-none"
    data-testid={testId}
    aria-modal="true"
  >
    <div class="flex items-center gap-2 py-2 pr-2 pl-4">
      <DialogTitle class="flex-1 font-medium text-[15px] tracking-[-0.13px]">{title}</DialogTitle>
      <DialogClose
        aria-label={t("session.configDialog.close")}
        disabled={busy}
        class="grid size-7 place-items-center rounded-md text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 max-md:size-11"
      >
        <XIcon class="size-4" />
      </DialogClose>
    </div>
    <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-4">{@render children?.()}</div>
    {#if footer}<div class="flex items-center gap-2 border-t px-4 py-2 text-sm">{@render footer()}</div>{/if}
  </DialogContent>
</Dialog>
