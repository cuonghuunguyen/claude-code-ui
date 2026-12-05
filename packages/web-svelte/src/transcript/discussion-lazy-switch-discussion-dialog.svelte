<script lang="ts">
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    onConfirm: () => void;
    onCancel: () => void;
  }

  /** Starting a Discussion on another reply while one is active (docs/spec.md "Discussion mode"): End it first, or give up. */
  let { onConfirm, onCancel }: Props = $props();
  let ref = $state<HTMLDivElement>();
  $effect(() => void ref?.focus());
  const title = $props.id();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-4" onpointerdown={(e) => e.target === e.currentTarget && onCancel()}>
  <div
    bind:this={ref}
    role="alertdialog"
    aria-modal="true"
    aria-labelledby={title}
    tabindex={-1}
    data-testid="switch-discussion"
    class="flex w-[min(420px,100%)] flex-col gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg outline-none"
    onkeydown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
  >
    <p id={title} class="font-medium text-sm">
      {t("app.discussion.switchTitle")}
    </p>
    <div class="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" class={BTN} onclick={onCancel}>
        {t("app.discussion.cancelEdit")}
      </Button>
      <Button class={BTN} onclick={onConfirm}>
        {t("app.discussion.switchConfirm")}
      </Button>
    </div>
  </div>
</div>
