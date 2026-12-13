<script lang="ts">
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import MessagesSquareIcon from "@lucide/svelte/icons/messages-square";
  import { parseAnnounce } from "@web/discussion-announce.ts";
  import { discussionTag } from "@web/discussions.ts";
  import { RING } from "@web/ring.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The timeline row of an announce turn (or its update): collapsed "Discussion: N points", the Points as excerpt and outcome pairs. */
  let { text }: { text: string } = $props();
  let open = $state(false);
  const body = $props.id();
  const tag = $derived(discussionTag(text));
  const rows = $derived(parseAnnounce(text));
  const label = $derived(tag?.update !== undefined ? t("app.discussion.rowUpdate") : t("app.discussion.banner", { count: tag?.points ?? rows.length }));
</script>

<div class="mt-3" data-testid="discussion-row">
  <button type="button" aria-expanded={open} aria-controls={body} onclick={() => (open = !open)} class="flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left hover:bg-muted {RING}">
    <MessagesSquareIcon aria-hidden="true" class="size-4 shrink-0 text-faint" />
    <span class="shrink-0 font-medium text-sm">{label}</span>
    <ChevronDownIcon aria-hidden="true" class="ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none {open ? 'rotate-180' : ''}" />
  </button>
  <div id={body} hidden={!open} class="px-1 pb-1 pt-1">
    {#if open}
      <dl class="grid gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-x-3">
        {#each rows as r, i (i)}
          <div class="contents">
            <dt class="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{r.on ? `“${r.on}”` : t("app.discussion.wholeReply")}</dt>
            <dd class="min-w-0 text-sm leading-[1.6] [overflow-wrap:anywhere]">{r.outcome}</dd>
          </div>
        {/each}
      </dl>
    {/if}
  </div>
</div>
