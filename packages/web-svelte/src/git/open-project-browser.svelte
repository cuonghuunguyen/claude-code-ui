<script lang="ts">
  // The folder browser. `initial`: start value instead of the only root. `onTyped`: true when it took the typed value (another side's path).
  import { onMount, untrack, type Snippet } from "svelte";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { FsEntry, RecentProject } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import { browse, matchFolders } from "@web/folders.ts";
  import { isImeKey } from "@web/ime.ts";
  import { baseName, sepOf, withSep } from "@web/paths.ts";
  import { timeAgo } from "@web/sessions.ts";
  import { projectName } from "@web/tabs.ts";
  import { Button } from "@/components/ui/button";
  import SideBadge from "@/components/app/sides.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    /** New project / Clone: the form that replaces the "Open" footer. Enter and a double click go into the folder, nothing opens. */
    footer?: Snippet<[string | undefined]>;
    /** A clone runs: the browser keeps its folder and takes no input. */
    locked?: boolean;
    input?: HTMLInputElement | null;
    list: (path?: string) => Promise<FsEntry[]>;
    onPick: (cwd: string) => Promise<unknown>;
    onPickRecent?: (cwd: string) => Promise<unknown>;
    recent?: RecentProject[];
    initial?: string;
    onTyped?: (value: string) => boolean;
    /** Shown above the footer for the typed value. */
    hint?: Snippet<[string]>;
  };
  let { input = $bindable(null), list, onPick, onPickRecent, recent = [], initial, onTyped, hint, footer, locked }: Props = $props();

  /** Recent projects shown while nothing is typed; a typed name shows every match. */
  const RECENT_SHOWN = 5;
  const ago = (ms: number) => ((time) => (time === t("common.time.now") ? t("sidebar.op.justNow") : t("sidebar.op.ago", { time })))(timeAgo(ms));

  type Row = { path: string; recent?: RecentProject; entry?: FsEntry };

  let roots = $state<FsEntry[]>();
  let value = $state(untrack(() => initial ?? ""));
  let entries = $state<FsEntry[]>([]);
  // Undefined: follows the typing: nothing highlighted (Enter opens the listed folder itself), or the best matching folder.
  let picked = $state<number>();
  let error = $state<string>();
  let busy = $state(false);
  const rootPaths = $derived(roots?.map((r) => r.path) ?? []);
  // A path set by the browser (start, Tab, click) shows its end: the caret moves there and the input scrolls to it.
  let toEnd = false;
  $effect(() => {
    const v = value;
    untrack(() => {
      const el = input;
      if (!toEnd || !el) return;
      toEnd = false;
      el.setSelectionRange(v.length, v.length);
      el.scrollLeft = el.scrollWidth;
    });
  });
  const parts = $derived(browse(value, rootPaths));
  const dir = $derived(parts.dir);
  const prefix = $derived(parts.prefix);
  // Recent projects belong to the start level: inside the only root, or the list of roots.
  const atStart = $derived(rootPaths.length === 1 ? dir === rootPaths[0]!.replace(/(.)\/$/, "$1") : !dir);

  onMount(() => {
    list().then(
      (r) => {
        roots = r;
        // One root: start inside it, so no absolute path needs typing.
        if (initial) (toEnd = true), input?.focus();
        else if (r.length === 1) (toEnd = true), (value = withSep(r[0]!.path));
      },
      (e: Error) => (error = e.message),
    );
  });
  $effect(() => {
    const d = dir;
    const r = roots;
    if (!d) return void (entries = r ?? []);
    let stale = false;
    untrack(() => list(d)).then(
      (x) => !stale && (entries = x),
      // A typed path that does not exist lists nothing.
      () => !stale && (entries = []),
    );
    return () => void (stale = true);
  });

  // Only at the start level; the typed text filters them by name. They never take Tab or Enter from the typed folder (below).
  const q = $derived(prefix.toLowerCase());
  const recents = $derived(atStart ? recent.filter((r) => `${projectName(r.cwd)}\n${baseName(r.cwd)}`.toLowerCase().includes(q)).slice(0, prefix ? undefined : RECENT_SHOWN) : []);
  // Idle: a recent project is not listed again as a folder. Typed: the folder row stays, it is what Tab and Enter act on.
  const folders = $derived(matchFolders(entries, prefix).filter((e) => prefix || !recents.some((r) => r.cwd === e.path)));
  // One keyboard list: recent projects first, then folders.
  const rows = $derived<Row[]>([...recents.map((r) => ({ path: r.cwd, recent: r })), ...folders.map((e) => ({ path: e.path, entry: e }))]);
  // Typing a filter highlights the best matching folder, never a recent project.
  const selected = $derived(picked ?? (prefix ? rows.findIndex((r) => r.entry) : -1));
  const edit = (v: string) => {
    if (onTyped?.(v)) return;
    value = v;
    picked = undefined;
    error = undefined;
  };
  const descend = (e: Pick<FsEntry, "path">) => {
    toEnd = true;
    edit(withSep(e.path));
    input?.focus();
  };
  const pick = async (cwd: string, isRecent = false) => {
    busy = true;
    error = undefined;
    try {
      await (isRecent ? (onPickRecent ?? onPick) : onPick)(cwd);
    } catch (e) {
      error = (e as Error).message;
    }
    busy = false;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    const row = rows[selected];
    // Nothing selected: the first folder, never a recent project.
    const tabTo = row ?? rows.find((r) => r.entry);
    const keys: Record<string, (() => unknown) | undefined> = {
      ArrowDown: rows.length ? () => (picked = (selected + 1) % rows.length) : undefined,
      ArrowUp: rows.length ? () => (picked = selected <= 0 ? rows.length - 1 : selected - 1) : undefined,
      Tab: tabTo && !e.shiftKey ? () => descend(tabTo) : undefined,
      Enter: footer ? (row?.entry ? () => descend(row.entry!) : undefined) : row ? () => pick(row.path, !!row.recent) : dir ? () => pick(dir) : undefined,
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };
  const scrollTo = (i: number) => (el: HTMLElement) => void (i === selected && el.scrollIntoView?.({ block: "nearest" }));
</script>

<div class="px-1.5">
  <label class="relative flex items-center">
    <SearchIcon class="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden="true" />
    <input
      bind:this={input}
      role="combobox"
      aria-expanded="true"
      aria-controls="folder-list"
      aria-activedescendant={rows[selected] ? `folder-${selected}` : undefined}
      aria-label={t("sidebar.op.folderAria")}
      autocomplete="off"
      spellcheck={false}
      {value}
      readonly={locked}
      oninput={(e) => edit(e.currentTarget.value)}
      onkeydown={onKeyDown}
      placeholder={t("sidebar.op.folderPlaceholder")}
      class="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base"
      data-testid="folder-input"
    />
  </label>
</div>
<div class={cn("flex flex-1 flex-col overflow-y-auto px-1.5 pt-1.5 pb-2", footer ? "min-h-16" : "min-h-30")} inert={locked || undefined}>
  <ul id="folder-list" role="listbox" aria-label={t("sidebar.op.recentAndFolders")} class="flex flex-col gap-px" data-testid="folder-list">
    {#each rows as row, i (`${row.recent ? "recent" : "folder"}:${row.path}`)}
      {#if i === 0 && row.recent}
        <li role="presentation" id="recent-label" class="mt-1.5 mb-1.5 px-3 text-muted-foreground text-sm">{t("sidebar.op.recentProjects")}</li>
      {/if}
      {#if i === recents.length && row.entry}
        <li role="presentation" id="folder-list-label" class="mt-1.5 mb-1.5 px-3 text-muted-foreground text-sm">{dir ? t("sidebar.op.foldersIn", { name: baseName(dir) }) : t("sidebar.op.allowedRoots")}</li>
      {/if}
      {#if row.recent}
        <li
          id="folder-{i}"
          role="option"
          aria-selected={i === selected}
          {@attach scrollTo(i)}
          onmousedown={(ev) => ev.preventDefault()}
          onmousemove={() => (picked = i)}
          class={cn("flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm max-md:h-11", i === selected && "bg-secondary")}
          title={t("sidebar.op.clickToAdd", { path: row.path })}
          onclick={() => pick(row.path, true)}
          data-testid="recent-row"
        >
          <FolderIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
          <span class="min-w-0 truncate font-medium max-md:flex-1">{projectName(row.path)}</span>
          <SideBadge cwd={row.path} />
          <span class="min-w-0 flex-1 truncate text-muted-foreground max-md:hidden">{row.path}</span>
          <span class="shrink-0 text-muted-foreground text-xs">
            {t("sidebar.op.sessionCount", { count: row.recent.sessionCount })} · {ago(row.recent.lastActivity)}
          </span>
        </li>
      {:else}
        <li
          id="folder-{i}"
          role="option"
          aria-selected={i === selected}
          {@attach scrollTo(i)}
          onmousedown={(ev) => ev.preventDefault()}
          onmousemove={() => (picked = i)}
          class={cn("flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm max-md:h-11", i === selected && "bg-secondary")}
          title={t("sidebar.op.clickToList", { path: row.path })}
          onclick={() => descend(row.entry!)}
          ondblclick={footer ? undefined : () => pick(row.path)}
          data-testid="folder-row"
        >
          <FolderIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
          <span class="truncate font-medium">{dir ? row.entry!.name : row.path}<span class="font-normal text-faint">{sepOf(row.path)}</span></span>
        </li>
      {/if}
    {/each}
  </ul>
  {#if roots && !rows.length}<p class="m-auto py-6 text-muted-foreground text-sm">{t("sidebar.op.noFolder", { prefix })}</p>{/if}
</div>
{@render hint?.(value)}
{#if footer}
  {@render footer(dir)}
{:else}
  <div class="flex items-center gap-2 border-t px-4 py-2">
    <p class={cn("min-w-0 flex-1 text-sm", error ? "max-h-[min(6rem,20dvh)] select-text overflow-y-auto [overflow-wrap:anywhere]" : "truncate")} role={error ? "alert" : undefined}>
      {#if error}<span class="text-destructive">{error}</span>{:else}<span class="text-muted-foreground">{dir}</span>{/if}
    </p>
    <Button size="sm" disabled={!dir || busy} onclick={() => dir && pick(dir)} data-testid="open-folder" class="max-md:h-11">
      {dir ? t("sidebar.op.openNamed", { name: baseName(dir) }) : t("sidebar.op.open")}
    </Button>
  </div>
{/if}
