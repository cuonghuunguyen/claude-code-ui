<script lang="ts">
  import { DISCUSSION_OUTCOME_MAX } from "@claude-ui/protocol";
  import { RING } from "@web/ring.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    label: string;
    initial: string;
    onSave: (text: string) => void;
    onCancel: () => void;
  }

  /** Edit field of an outcome: Save and Cancel; Esc cancels. */
  let { label, initial, onSave, onCancel }: Props = $props();
  // svelte-ignore state_referenced_locally
  let text = $state(initial);
  let ref = $state<HTMLTextAreaElement>();
  $effect(() => void ref?.focus());
</script>

<div class="flex flex-col gap-2">
  <textarea
    bind:this={ref}
    aria-label={label}
    bind:value={text}
    maxlength={DISCUSSION_OUTCOME_MAX}
    rows={3}
    class="w-full resize-y rounded-md border-[0.5px] border-border bg-background p-2 text-base text-foreground outline-none {RING}"
    onkeydown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
  ></textarea>
  <div class="flex flex-wrap gap-2">
    <Button size="sm" class={BTN} disabled={!text.trim()} onclick={() => onSave(text)}>
      {t("app.discussion.save")}
    </Button>
    <Button size="sm" variant="ghost" class={BTN} onclick={onCancel}>
      {t("app.discussion.cancelEdit")}
    </Button>
  </div>
</div>
