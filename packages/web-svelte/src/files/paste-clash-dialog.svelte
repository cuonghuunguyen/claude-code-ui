<script lang="ts">
  // "<name> already exists" while pasting (GH-555): Replace, Skip or Keep both, for this item or, with "Apply to all", for the rest.
  // Escape and a click outside answer Skip; focus starts on Keep both (the choice that loses nothing).
  import { trapTab } from "@web/focus-trap.ts";
  import type { Clash } from "@web/transfer.ts";
  import { AlertDialog, AlertDialogBackdrop, AlertDialogPopup, AlertDialogPortal, AlertDialogTitle } from "@/components/ui/alert-dialog";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { ClashAsk } from "./paste-clash-dialog.types.ts";

  let { ask }: { ask?: ClashAsk } = $props();
  let all = $state(false);
  let keep = $state<HTMLButtonElement | null>(null);
  // A new ask starts unchecked.
  $effect.pre(() => {
    void ask;
    all = false;
  });
  const answer = (c: Clash) => ask?.answer(c, all && ask.remaining > 0);
  const btn = "cursor-pointer max-md:h-11";
</script>

<AlertDialog bind:open={() => !!ask, (o) => !o && answer("skip")}>
  <AlertDialogPortal>
    <AlertDialogBackdrop class="fixed inset-0 z-50 bg-overlay transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
    <AlertDialogPopup
      class="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-floating outline-none"
      onkeydown={trapTab}
      initialFocus={() => keep ?? true}
      data-testid="paste-clash-dialog"
      aria-modal="true"
    >
      <AlertDialogTitle class="break-words font-medium text-[15px] tracking-[-0.13px] [overflow-wrap:anywhere]">{ask ? t("files.paste.clashText", { name: ask.name, folder: ask.folder }) : ""}</AlertDialogTitle>
      {#if ask && ask.remaining > 0}
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" bind:checked={all} data-testid="paste-clash-all" />
          {t("files.paste.applyAll", { count: ask.remaining })}
        </label>
      {/if}
      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" class={btn} onclick={() => answer("skip")} data-testid="paste-clash-skip">{t("files.paste.skip")}</Button>
        <Button variant="destructive" class={btn} onclick={() => answer("replace")} data-testid="paste-clash-replace">{t("files.paste.replace")}</Button>
        <Button bind:ref={keep} class={btn} onclick={() => answer("keep")} data-testid="paste-clash-keep">{t("files.paste.keepBoth")}</Button>
      </div>
    </AlertDialogPopup>
  </AlertDialogPortal>
</AlertDialog>
