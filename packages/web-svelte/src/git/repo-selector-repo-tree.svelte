<script lang="ts">
  // The tree of every repository of the project (own > submodules > nested), with filter, roving tabindex, arrow keys and type-ahead.
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { repoTree, type GitRepo, type GitReposResult } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import { repoMove, repoRows, repoTypeAhead, truncationNotes, type RepoRow } from "@web/repo-selector-model.ts";
  import { untrack } from "svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import RepoIcon from "./repo-selector-repo-icon.svelte";

  /** Above this many entries the tree has a filter. */
  const FILTER_ABOVE = 10;
  const TYPE_AHEAD_MS = 500;
  const rowClass = "flex h-7 w-full cursor-pointer items-center gap-1.5 pr-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-md:h-11 pointer-coarse:h-11";

  interface Props {
    list: GitRepo[];
    truncated?: GitReposResult["truncated"];
    selected?: GitRepo;
    onSelect: (rel: string) => void;
    limit: number;
    close: () => void;
  }
  let { list, truncated, selected, onSelect, limit, close }: Props = $props();

  let collapsed = $state.raw<ReadonlySet<string>>(new Set());
  let query = $state("");
  let focus = $state<string | undefined>(untrack(() => selected?.path));
  const tree = $derived(repoTree(list));
  const rows = $derived(repoRows(tree, collapsed, query));
  const filtered = $derived(list.length > FILTER_ABOVE);
  let treeEl = $state<HTMLDivElement>();
  let filterEl = $state<HTMLInputElement>();
  const buffer = { text: "", at: 0 };
  // Roving tabindex: the focused row, else the selected one, else the first.
  const index = $derived(Math.max(0, rows.findIndex((r) => r.repo.path === (focus ?? selected?.path))));
  const rowEl = (path: string) => [...(treeEl?.querySelectorAll<HTMLElement>("[role=treeitem]") ?? [])].find((e) => e.dataset.path === path);
  const goTo = (path: string) => {
    focus = path;
    rowEl(path)?.focus();
  };
  $effect(() => {
    // Opened: the filter when shown, else the selected row.
    untrack(() => (filterEl ?? rowEl(rows[index]?.repo.path ?? ""))?.focus());
  });
  const choose = (r: RepoRow) => {
    if (r.repo.outsideRoots) return;
    onSelect(r.repo.rel);
    close();
  };
  const toggle = (path: string, open: boolean) => {
    // The rows and index of before the change (the derived values follow the new set at once).
    const before = rows;
    const at0 = index;
    collapsed = open ? new Set([...collapsed].filter((p) => p !== path)) : new Set(collapsed).add(path);
    // Collapsing hides the focused row below it: the collapsed row keeps the focus.
    if (!open) {
      const at = before.findIndex((r) => r.repo.path === path);
      let end = at + 1;
      while (at >= 0 && end < before.length && before[end]!.depth > before[at]!.depth) end++;
      if (at0 > at && at0 < end) goTo(path);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const row = rows[index];
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") e.stopPropagation();
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (row) choose(row);
      return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      const m = repoMove(rows, index, e.key);
      if (m.expand) toggle(m.expand, true);
      else if (m.collapse) toggle(m.collapse, false);
      else if (m.index !== undefined && rows[m.index]) goTo(rows[m.index]!.repo.path);
      return;
    }
    if (e.key.length === 1) {
      const now = Date.now();
      buffer.text = now - buffer.at > TYPE_AHEAD_MS ? e.key : buffer.text + e.key;
      buffer.at = now;
      const j = repoTypeAhead(rows, index, buffer.text);
      if (j >= 0) goTo(rows[j]!.repo.path);
    }
  };
  const notes = $derived(truncationNotes(truncated, list, limit));
</script>

<div class="flex min-h-0 flex-col" data-testid="repo-selector-content">
  {#if filtered}
    <label class="relative flex items-center px-2 pt-2 pb-1">
      <SearchIcon class="pointer-events-none absolute left-4 size-4 text-faint" aria-hidden="true" />
      <input
        bind:this={filterEl}
        type="search"
        bind:value={query}
        onkeydown={(e) => {
          if (e.key === "ArrowDown" && rows[0]) {
            e.preventDefault();
            goTo(rows[Math.min(index, rows.length - 1)]!.repo.path);
          }
          // ←/→ move the caret here; the Changes list's ←/→ cycle must not see them. Esc must reach the popover.
          else if (e.key === "ArrowLeft" || e.key === "ArrowRight") e.stopPropagation();
        }}
        placeholder={t("sidebar.repo.filter")}
        aria-label={t("sidebar.repo.filter")}
        class="h-8 w-full rounded-md bg-secondary/60 pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
        data-testid="repo-filter"
      />
    </label>
  {/if}
  <div bind:this={treeEl} role="tree" tabindex="-1" aria-label={t("sidebar.repo.repositories")} class="min-h-0 overflow-auto py-1" onkeydown={onKeyDown} data-testid="repo-tree">
    {#if rows.length === 0}
      <p class="px-3 py-2 text-muted-foreground text-sm">{t("sidebar.repo.noMatch")}</p>
    {/if}
    {#each rows as r, i (r.repo.path)}
      {@const disabled = !!r.repo.outsideRoots}
      {@const isSelected = r.repo.path === selected?.path}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        role="treeitem"
        data-path={r.repo.path}
        data-rel={r.repo.rel}
        aria-level={r.depth + 1}
        aria-posinset={r.posinset}
        aria-setsize={r.setsize}
        aria-selected={isSelected}
        aria-disabled={disabled || undefined}
        aria-expanded={r.hasChildren ? r.expanded : undefined}
        tabindex={i === index ? 0 : -1}
        class={cn(rowClass, isSelected && "bg-secondary", disabled && "cursor-not-allowed text-muted-foreground")}
        style:padding-left="{r.depth * 12 + 8}px"
        onclick={() => {
          focus = r.repo.path;
          choose(r);
        }}
        onfocus={() => (focus = r.repo.path)}
        data-testid="repo-tree-item"
      >
        {#if r.hasChildren}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <span
            class="grid size-4 shrink-0 place-items-center text-faint"
            data-testid="repo-chevron"
            onclick={(e) => {
              e.stopPropagation();
              toggle(r.repo.path, !r.expanded);
            }}
            aria-hidden="true"
          >
            {#if r.expanded}<ChevronDownIcon class="size-4" />{:else}<ChevronRightIcon class="size-4" />{/if}
          </span>
        {:else}
          <span class="size-4 shrink-0" aria-hidden="true"></span>
        {/if}
        <RepoIcon kind={r.repo.kind} />
        <span class="min-w-0 flex-1">
          <span class="block truncate">{r.label}</span>
          {#if disabled}<span class="block text-muted-foreground text-xs">{t("sidebar.repo.outside")}</span>{/if}
        </span>
        {#if r.repo.branch}<span class="max-w-24 shrink truncate font-mono text-muted-foreground text-xs">{r.repo.branch}</span>{/if}
        {#if isSelected}<CheckIcon class="size-4 shrink-0" aria-hidden="true" />{/if}
      </div>
    {/each}
  </div>
  {#if notes.length > 0}
    <div class="border-t px-3 py-2 text-muted-foreground text-xs" data-testid="repo-truncated">
      {#each notes as n (n)}
        <p>{n}</p>
      {/each}
    </div>
  {/if}
</div>
