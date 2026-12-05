<script lang="ts">
  import type { Snippet } from "svelte";
  import BookmarkIcon from "@lucide/svelte/icons/bookmark";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import { parseBrief } from "@web/back-marks.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import BriefBody from "./back-panel-brief-body.svelte";

  interface Props {
    answer?: string;
    children?: Snippet;
  }

  /** The timeline row of a brief turn: collapsed, with the answer as its body. The tagged prompt itself never shows. */
  let { answer, children }: Props = $props();
  let open = $state(false);
  const body = $props.id();
  const about = $derived(answer ? parseBrief(answer)?.[0]?.text : undefined);
</script>

<div class="mt-3" data-testid="back-brief-row">
  <button
    type="button"
    aria-expanded={open}
    aria-controls={body}
    onclick={() => (open = !open)}
    class="group flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[2.5px] focus-visible:outline-ring max-md:min-h-11"
  >
    <BookmarkIcon aria-hidden="true" class="size-4 shrink-0 text-faint" />
    <span class="shrink-0 font-medium text-sm">{t("app.back.briefRow")}</span>
    {#if about}
      <span class="min-w-0 flex-1 truncate text-muted-foreground text-sm" title={about}>
        {t("app.back.about")}: {about}
      </span>
    {/if}
    <ChevronDownIcon aria-hidden="true" class="ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none max-md:opacity-100 {open ? 'rotate-180 opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}" />
  </button>
  <div id={body} hidden={!open} class="px-1 pb-1 pt-1">
    {#if open && answer}
      <BriefBody text={answer} />
    {/if}
    {@render children?.()}
  </div>
</div>
