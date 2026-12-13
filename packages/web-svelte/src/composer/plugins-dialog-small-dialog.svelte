<script lang="ts">
  import type { Snippet } from "svelte";
  import { trapTab } from "@web/focus-trap.ts";
  import { Button } from "@/components/ui/button";
  import { Dialog, DialogBackdrop, DialogClose, DialogDescription, DialogPopup, DialogPortal, DialogTitle } from "@/components/ui/dialog";

  /** The extension's small confirm dialog over the plugins dialog (nested modal): title, message, actions, close button. */
  type Props = { title: string; message: string; close: string; closePrimary?: boolean; onClose: () => void; children?: Snippet; testId: string };
  let { title, message, close, closePrimary, onClose, children, testId }: Props = $props();
</script>

<Dialog bind:open={() => true, (o) => !o && onClose()}>
  <DialogPortal>
    <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
    <DialogPopup
      onkeydown={trapTab}
      aria-modal="true"
      role="alertdialog"
      class="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 flex w-[min(100vw-24px,400px)] flex-col gap-2 rounded-2xl border bg-card p-4 text-foreground shadow-floating outline-none"
      data-testid={testId}
    >
      <DialogTitle class="font-medium text-[15px]">{title}</DialogTitle>
      <DialogDescription class="text-muted-foreground text-sm [overflow-wrap:anywhere]">{message}</DialogDescription>
      <div class="mt-2 flex flex-wrap justify-end gap-2">
        {@render children?.()}
        <DialogClose>
          {#snippet child({ props })}
            <Button variant={closePrimary ? "default" : "secondary"} class="max-md:h-11" {...props}>{close}</Button>
          {/snippet}
        </DialogClose>
      </div>
    </DialogPopup>
  </DialogPortal>
</Dialog>
