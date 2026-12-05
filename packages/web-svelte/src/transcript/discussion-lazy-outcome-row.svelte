<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import { RING } from "@web/ring.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";

  /** The timeline row of an outcome turn (Point popup): collapsed, the answer as its body. The tagged prompt itself never shows. */
  let { answer }: { answer?: string } = $props();
  let open = $state(false);
  const body = $props.id();
</script>

<div class="mt-3" data-testid="outcome-row">
  <button type="button" aria-expanded={open} aria-controls={body} onclick={() => (open = !open)} class="flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left hover:bg-muted {RING}">
    <CheckIcon aria-hidden="true" class="size-4 shrink-0 text-faint" />
    <span class="shrink-0 font-medium text-sm">{t("session.point.outcomeRow")}</span>
    <ChevronDownIcon aria-hidden="true" class="ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none {open ? 'rotate-180' : ''}" />
  </button>
  <div id={body} hidden={!open} class="px-1 pb-1 pt-1">
    {#if open && answer}
      <MessageResponse class="text-sm leading-[1.6]" children={answer} />
    {/if}
  </div>
</div>
