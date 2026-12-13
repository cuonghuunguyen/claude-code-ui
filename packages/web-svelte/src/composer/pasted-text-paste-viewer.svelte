<script lang="ts">
  import EyeIcon from "@lucide/svelte/icons/eye";
  import XIcon from "@lucide/svelte/icons/x";
  import { trapTab } from "@web/focus-trap.ts";
  import { Dialog, DialogBackdrop, DialogClose, DialogPopup, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
  import { t } from "@/lib/runes/i18n.svelte";
  import { BTN, lines, PRE } from "./pasted-text-shared.ts";

  let { id, body }: { id: number; body: string } = $props();
  const title = $derived(`${t("session.pasted.title", { id })}${lines(body)}`);
</script>

<Dialog>
  <DialogTrigger aria-label={t("session.pasted.view", { id })} class={BTN}>
    <EyeIcon />
  </DialogTrigger>
  <DialogPortal>
    <DialogBackdrop class="fixed inset-0 z-50 bg-black/60" />
    <DialogPopup
      onkeydown={(e: KeyboardEvent & { currentTarget: HTMLElement }) => trapTab(e)}
      aria-label={title}
      aria-modal="true"
      data-testid="paste-viewer"
      class="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 flex w-[min(90vw,48rem)] flex-col gap-2 rounded-xl border bg-background p-3 outline-none"
    >
      <div class="flex items-center justify-between gap-2">
        <DialogTitle class="font-medium text-sm">{title}</DialogTitle>
        <DialogClose aria-label={t("session.pasted.close")} class={BTN}>
          <XIcon />
        </DialogClose>
      </div>
      <pre class="{PRE} max-h-[80vh]">{body}</pre>
    </DialogPopup>
  </DialogPortal>
</Dialog>
