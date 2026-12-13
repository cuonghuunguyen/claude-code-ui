<script lang="ts" module>
  export { forgetArtifactSelection, resetArtifactSelection, selectArtifact } from "@web/artifact-selection.ts";
</script>

<script lang="ts">
  // The Artifacts pane (GH-176, docs/spec.md "Pane layout"): the artifacts a session published, newest first, with the selected one previewed. In a dock or as a main-area tab.
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import { untrack } from "svelte";
  import { picked, selectArtifact, subscribe } from "@web/artifact-selection.ts";
  import { sessionArtifacts, type ArtifactRow } from "@web/artifacts.ts";
  import { cn } from "@web/lib/utils";
  import { count } from "@web/recommendations.ts";
  import { timeAgo } from "@web/sessions.ts";
  import { isClaudeUrl } from "@web/tools.ts";
  import { Button } from "@/components/ui/button";
  import { ArtifactConnectedContext, ArtifactPreviewContext } from "@/lib/context";
  import { external } from "@/lib/external.svelte";
  import { containerWidth } from "@/lib/runes/container-width.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import ArtifactFrame from "./artifact-preview-artifact-frame.svelte";
  import type { ArtifactsPaneProps } from "./artifacts-pane.types.ts";

  let { view, owner, label, load, connected, onOpenTab, requestOlder, failed, hidden }: ArtifactsPaneProps = $props();

  const WIDE = 720;

  // The frames under the pane read these at their init: `load` is bound to `owner` by the caller, `connected` changes (a Ref).
  ArtifactConnectedContext.set({
    get current() {
      return connected;
    },
  });
  ArtifactPreviewContext.set((id: string) => load(id));

  // GH-518: showing the pane counts; the artifacts recommendation never shows once it was seen.
  $effect(() => void (!hidden && count("artifactsPane")));
  const rows = $derived(view ? sessionArtifacts(view) : []);
  const want = $derived(!!view?.older && !view.auxArtifacts);
  $effect(() => {
    if (want) untrack(requestOlder);
  });
  let box = $state<HTMLElement | null>(null);
  const width = containerWidth(() => box);
  const pick = external(subscribe, () => picked.get(owner));
  const current = $derived(pick.current);
  const wide = $derived(width.current === undefined || width.current >= WIDE);
  const at = $derived(Math.max(0, rows.findIndex((r) => r.partId === current?.partId)));
  const sel = $derived(rows[at]);

  const choose = (r: ArtifactRow) => selectArtifact(owner, r.partId, true);
  const key = (e: KeyboardEvent) => {
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + d))]!;
    selectArtifact(owner, next.partId);
    requestAnimationFrame(() => box?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus());
  };
</script>

{#snippet empty(text: string, testId?: string)}
  <p class="m-auto text-muted-foreground text-sm" data-testid={testId}>
    {text}
  </p>
{/snippet}

{#snippet list()}
  <div role="listbox" aria-label={label} data-testid="artifacts-list" onkeydown={key} class={cn("flex min-h-0 flex-col overflow-auto", wide ? "w-48 shrink-0 border-r" : "flex-1")}>
    {#each rows as r (r.partId)}
      <button type="button" role="option" aria-selected={r.partId === sel?.partId} tabindex={r.partId === sel?.partId ? 0 : -1} data-testid="artifact-row" onclick={() => choose(r)} class={cn("flex min-h-11 flex-col gap-0.5 border-b px-3 py-2 text-left text-sm md:min-h-0", r.partId === sel?.partId && wide ? "bg-muted" : "hover:bg-muted/50")}>
        <span class="flex items-baseline gap-2">
          <span data-testid="artifact-row-title" title={r.title} class="min-w-0 flex-1 truncate font-medium">
            {r.title}
          </span>
          {#if r.at !== undefined}<span class="shrink-0 text-muted-foreground text-xs">{timeAgo(r.at)}</span>{/if}
        </span>
        {#if r.fileName && r.fileName !== r.title}<span title={r.fileName} class="truncate text-muted-foreground text-xs">{r.fileName}</span>{/if}
      </button>
    {/each}
  </div>
{/snippet}

{#snippet open(row: ArtifactRow)}
  <!-- The "Open in tab" button of a previewable row. -->
  {#if row.previewable}
    <Button type="button" variant="outline" size="sm" class="max-md:h-11" onclick={() => onOpenTab(row.partId)}>
      {t("files.openInTab")}
    </Button>
  {/if}
{/snippet}

{#snippet preview(row: ArtifactRow)}
  <div data-testid="artifacts-preview" class="flex min-h-0 min-w-0 flex-1 flex-col gap-1 p-2">
    {#if !wide}
      <Button type="button" variant="outline" size="sm" class="max-md:h-11 w-fit" onclick={() => selectArtifact(owner, row.partId)}>
        <ChevronLeft aria-hidden="true" class="size-4" />
        {t("files.artifacts.all")}
      </Button>
    {/if}
    {#if row.previewable}
      {#if !hidden}
        {#key row.partId}
          {#snippet actions()}{@render open(row)}{/snippet}
          <ArtifactFrame partId={row.partId} title={row.title} fill {actions} />
        {/key}
      {/if}
    {:else}
      <div class="space-y-2 text-sm">
        <p class="text-muted-foreground">{t("files.artifacts.noPreview")}</p>
        {#if row.url && isClaudeUrl(row.url)}
          <a href={row.url} target="_blank" rel="noopener noreferrer" title={t("files.artifacts.opensInNewTab", { url: row.url })} class="inline-flex min-h-11 items-center break-all underline md:min-h-0">
            {row.url}
          </a>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

{#if !view}
  {#if failed}{@render empty(t("files.artifacts.failed"), "artifacts-failed")}{:else}{@render empty(t("files.artifacts.loading"))}{/if}
{:else if !rows.length}
  {@render empty(t("files.artifacts.empty"), "artifacts-empty")}
{:else if sel}
  <section bind:this={box} data-testid="artifacts-pane" aria-label={label} class="flex min-h-0 flex-1 outline-none">
    {#if wide}
      {@render list()}
      {@render preview(sel)}
    {:else if current?.detail}
      {@render preview(sel)}
    {:else}
      {@render list()}
    {/if}
  </section>
{/if}
