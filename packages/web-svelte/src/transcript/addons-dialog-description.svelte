<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Addon description clamped to 2 lines; a toggle shows only when the text overflows. */
  let { text }: { text: string } = $props();

  let el = $state<HTMLParagraphElement | null>(null);
  let open = $state(false);
  let overflow = $state(false);
  $effect(() => {
    void text;
    if (el && !open) overflow = el.scrollHeight > el.clientHeight + 1;
  });
</script>

<div class="flex flex-col items-start gap-0.5">
  <p bind:this={el} class={cn("text-muted-foreground text-xs leading-4", !open && "line-clamp-2")} data-testid="addons-description">
    {text}
  </p>
  {#if overflow || open}
    <button type="button" class="text-foreground text-xs underline-offset-2 hover:underline max-md:min-h-11" aria-expanded={open} onclick={() => (open = !open)} data-testid="addons-description-toggle">
      {t(open ? "addons.showLess" : "addons.showMore")}
    </button>
  {/if}
</div>
