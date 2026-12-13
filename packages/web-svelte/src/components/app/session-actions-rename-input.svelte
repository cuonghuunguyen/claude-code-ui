<script lang="ts">
  import { untrack } from "svelte";
  import { cn } from "@web/lib/utils";
  import { isImeKey } from "@web/ime.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** A blur this soon after the editor opened is the closing menu's focus return, not the user. */
  const RENAME_GRACE_MS = 500;

  /**
   * Inline title editor: Enter or blur saves, Escape cancels (`undefined`). An empty or unchanged title is a cancel.
   * `fromMenu`: opened by a menu item, whose closing returns the focus (a blur right away is that, not the user); a double-click edit ends on any blur.
   */
  let { title, onDone, class: className, fromMenu }: { title: string; onDone: (title: string | undefined) => void; class?: string; fromMenu?: boolean } = $props();
  // The editor starts from the title at mount; later title changes do not overwrite what is typed.
  let value = $state(untrack(() => title));
  // Enter unmounts the input, whose blur would then save a second time.
  let done = false;
  const mountedAt = performance.now();
  const finish = (text: string | undefined) => {
    if (done) return;
    done = true;
    const v = text?.trim();
    onDone(v && v !== title ? v : undefined);
  };
  // Opened by the Rename action, which expects the caret here.
  // `bind:value` writes the value after this runs and would move the caret to the end: select once that is done.
  const focusSelect = (el: HTMLInputElement) => {
    el.focus();
    queueMicrotask(() => el.isConnected && el.select());
  };
</script>

<!-- svelte-ignore a11y_autofocus -->
<input
  use:focusSelect
  onfocus={(e) => e.currentTarget.select()}
  bind:value
  onkeydown={(e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !isImeKey(e)) finish(value);
    if (e.key === "Escape" && !isImeKey(e)) finish(undefined);
  }}
  onblur={(e) => {
    // The menu that opened this editor returns focus to its trigger while it closes (a context menu, GH-358): that is no wish to leave.
    if (fromMenu && performance.now() - mountedAt < RENAME_GRACE_MS && !done) {
      const input = e.currentTarget;
      return void setTimeout(() => input.isConnected && !done && input.focus(), 0);
    }
    finish(value);
  }}
  aria-label={t("sidebar.sessionTitle")}
  maxlength={200}
  class={cn("h-6 min-w-0 flex-1 rounded-sm bg-background px-1 text-foreground text-sm outline-none ring-2 ring-ring max-md:h-9", className)}
  data-testid="rename-input"
/>
