<script lang="ts">
  import type { Snippet } from "svelte";
  import { trapTab } from "@web/focus-trap.ts";
  import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogDescription, AlertDialogPopup, AlertDialogPortal, AlertDialogTitle } from "@/components/ui/alert-dialog";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Asks before an action; `testId`: prefix of the `-dialog`, `-cancel` and `-confirm` test ids. */
  type Props = {
    open: boolean;
    title: string;
    description: string;
    confirm: string;
    destructive?: boolean;
    /** Between the text and the buttons (a name field). */
    children?: Snippet;
    confirmDisabled?: boolean;
    /** Only Cancel stays (nothing to confirm: the action is refused). */
    hideConfirm?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    testId: string;
    /** Where focus goes on close; default: the trigger. */
    finalFocus?: () => HTMLElement | boolean | null;
  };
  let { open, title, description, confirm, destructive, children, confirmDisabled, hideConfirm, onConfirm, onCancel, testId, finalFocus }: Props = $props();
</script>

<AlertDialog bind:open={() => open, (o) => !o && onCancel()}>
  <AlertDialogPortal>
    <AlertDialogBackdrop class="fixed inset-0 z-50 bg-overlay transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
    <AlertDialogPopup
      class="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-floating outline-none"
      onkeydown={trapTab}
      {finalFocus}
      data-testid={`${testId}-dialog`}
      aria-modal="true"
    >
      <div class="flex flex-col gap-1">
        <AlertDialogTitle class="break-words font-medium text-[15px] tracking-[-0.13px] [overflow-wrap:anywhere]">{title}</AlertDialogTitle>
        <AlertDialogDescription class="break-words text-muted-foreground text-sm [overflow-wrap:anywhere]">{description}</AlertDialogDescription>
      </div>
      {@render children?.()}
      <div class="flex justify-end gap-2">
        <AlertDialogClose data-testid={`${testId}-cancel`}>
          {#snippet child({ props })}
            <Button variant="ghost" class="cursor-pointer max-md:h-11" {...props}>{t("sidebar.cancel")}</Button>
          {/snippet}
        </AlertDialogClose>
        {#if !hideConfirm}
          <Button variant={destructive ? "destructive" : "default"} class="cursor-pointer max-md:h-11" onclick={onConfirm} disabled={confirmDisabled} data-testid={`${testId}-confirm`}>
            {confirm}
          </Button>
        {/if}
      </div>
    </AlertDialogPopup>
  </AlertDialogPortal>
</AlertDialog>
