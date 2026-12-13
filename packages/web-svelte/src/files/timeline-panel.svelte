<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // Timeline (docs/spec.md "Editor"): the Local history entries and the commits of the active file, below the file tree.
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import GitCommitHorizontalIcon from "@lucide/svelte/icons/git-commit-horizontal";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import ListFilterIcon from "@lucide/svelte/icons/list-filter";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import type { FsReadResult, GitCommit, GitLogResult, HistoryEntry, HistoryListResult } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { repoOfPath } from "@web/file-tree-model.ts";
  import type { Key } from "@web/i18n.ts";
  import { cn } from "@web/lib/utils";
  import { relPath, repoDir } from "@web/paths.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import { POPUP } from "@web/session-action.ts";
  import { timeAgo } from "@web/sessions.ts";
  import type { MenuEntry } from "@web/sidebar-menus.ts";
  import { previousOf, timelineRows, visibleRows, type TimelineFilter, type TimelineRow } from "@web/timeline.ts";
  import type { ViewerTarget } from "@web/viewer.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
  import MenuEntries from "@/chrome/sidebar-menus-menu-entries.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client } from "./files-panel.types.ts";
  import ViewerDialog from "./viewer-dialog.svelte";

  type Compare = Extract<ViewerTarget, { kind: "compare" }>;
  type History = Extract<TimelineRow, { source: "history" }>;
  type Data = { path: string; entries: HistoryEntry[]; commits: GitCommit[]; error?: string };

  const OPEN_KEY = "claude-ui.timeline.open";
  const FILTER_KEY = "claude-ui.timeline.filter";
  const noop = () => {};

  function loadOpen(): boolean {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  }
  function loadFilter(): TimelineFilter {
    try {
      const f = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null") as Partial<TimelineFilter> | null;
      return { history: f?.history !== false, git: f?.git !== false };
    } catch {
      return { history: true, git: true };
    }
  }
  const save = (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  };

  /**
   * `path`: the active file. `stamp`: changes when the file or the repository may have changed (save, disk change, refs): the list reloads.
   * `dirty`: the tab has unsaved edits (Restore is refused); `mtime`: its disk version, the base of a restore.
   */
  interface Props {
    client: Client;
    cwd: string;
    path: string | undefined;
    repos?: RepoList;
    stamp: string;
    dirty: boolean;
    mtime: number | undefined;
  }
  let { client, cwd, path, repos, stamp, dirty, mtime }: Props = $props();

  let open = $state(loadOpen());
  let filter = $state<TimelineFilter>(loadFilter());
  let data = $state.raw<Data>();
  let tick = $state(0);
  let notice = $state<string>();
  let compare = $state.raw<Compare>();
  let dialog = $state.raw<{ kind: "rename" | "delete"; row: History } | { kind: "create" }>();
  let name = $state("");

  const titleOf = (r: TimelineRow) => (r.source === "git" ? r.commit.subject : (r.entry.label ?? t(`files.timeline.reason.${r.entry.reason}` as Key)));
  const timeText = (r: TimelineRow) => new Date(r.time).toLocaleString();
  const sideLabel = (r: TimelineRow) => `${titleOf(r)} · ${timeText(r)}`;

  // The file's own repository (git.log asks the top and a path relative to it); none: no git rows.
  const repo = $derived(path && repos?.list ? repoOfPath(path, repos.list, cwd) : undefined);
  const top = $derived(repo ? repoDir(cwd, repo.rel) : undefined);
  const rel = $derived(path && top ? relPath(path, top).replaceAll("\\", "/") : undefined);

  $effect(() => {
    const p = path;
    void stamp;
    void tick;
    if (!open || !p) return;
    const c = client;
    const tp = top;
    const rl = rel;
    let live = true;
    const git = tp && rl ? c.request<GitLogResult>({ type: "git.log", cwd: tp, exact: true, path: rl }).then((r) => r.log?.commits ?? [], () => [] as GitCommit[]) : Promise.resolve([] as GitCommit[]);
    const history = c.request<HistoryListResult>({ type: "history.list", path: p }).then(
      (r): { entries: HistoryEntry[]; error?: string } => ({ entries: r.entries }),
      (e: Error) => ({ entries: [], error: e.message }),
    );
    void Promise.all([history, git]).then(([h, commits]) => live && (data = { path: p, entries: h.entries, commits, error: h.error }));
    return () => void (live = false);
  });
  // A new file starts with a clean slate.
  $effect(() => {
    void path;
    notice = undefined;
  });

  const all = $derived(data && data.path === path ? timelineRows(data.entries, data.commits) : []);
  const rows = $derived(visibleRows(all, filter));

  const toggle = () => {
    save(OPEN_KEY, open ? "0" : "1");
    open = !open;
  };
  const setFilterBy = (f: TimelineFilter) => (save(FILTER_KEY, JSON.stringify(f)), (filter = f));
  const fail = (e: unknown) => (notice = (e as Error).message);

  const read = (r: TimelineRow): Promise<string> =>
    r.source === "history"
      ? client.request<{ content: string }>({ type: "history.read", path: path!, id: r.entry.id }).then((x) => x.content)
      : // A commit before a rename holds the file under another name: it reads as empty (shortcut: --follow names are not resolved).
        client.request<{ content: string }>({ type: "git.fileAt", cwd: top!, exact: true, hash: r.commit.hash, path: rel! }).then(
          (x) => x.content,
          (e: RequestError) => (e.code === "not_found" ? "" : Promise.reject(e)),
        );
  const current = () => client.request<FsReadResult>({ type: "fs.read", path: path! }).then((x) => x.content);
  const show = (old: { label: string; content: Promise<string> }, next: { label: string; content: Promise<string> }) =>
    Promise.all([old.content, next.content]).then(([a, b]) => ((notice = undefined), (compare = { kind: "compare", path: path!, old: { label: old.label, content: a }, new: { label: next.label, content: b } })), fail);
  const compareCurrent = (r: TimelineRow) => show({ label: sideLabel(r), content: read(r) }, { label: t("files.timeline.current"), content: current() });
  const comparePrevious = (r: TimelineRow) => {
    const p = previousOf(all, r);
    return p && show({ label: sideLabel(p), content: read(p) }, { label: sideLabel(r), content: read(r) });
  };
  const restore = (r: History) => {
    if (dirty) return (notice = t("files.timeline.restoreDirty"));
    client.request({ type: "history.restore", path: path!, id: r.entry.id, baseMtime: mtime }).then(() => ((notice = undefined), tick++), fail);
  };
  const submit = () => {
    const d = dialog;
    const label = name.trim();
    if (!d || d.kind === "delete" || !label) return;
    dialog = undefined;
    const req = d.kind === "create" ? client.request({ type: "history.create", path: path!, label }) : client.request({ type: "history.rename", path: path!, id: d.row.entry.id, label });
    req.then(() => tick++, fail);
  };
  const remove = (r: History) => {
    dialog = undefined;
    client.request({ type: "history.delete", path: path!, id: r.entry.id }).then(() => tick++, fail);
  };

  const menuFor = (r: TimelineRow): MenuEntry[] => [
    { kind: "item", id: "timeline-compare-current", label: t("files.timeline.compareCurrent"), onSelect: () => void compareCurrent(r) },
    { kind: "item", id: "timeline-compare-previous", label: t("files.timeline.comparePrevious"), disabled: !previousOf(all, r), onSelect: () => void comparePrevious(r) },
    ...(r.source === "history"
      ? ([
          { kind: "sep" },
          { kind: "item", id: "timeline-restore", label: t("files.timeline.restore"), onSelect: () => restore(r) },
          { kind: "item", id: "timeline-rename", label: t("files.timeline.rename"), onSelect: () => ((name = r.entry.label ?? ""), (dialog = { kind: "rename", row: r })) },
          { kind: "item", id: "timeline-delete", label: t("files.timeline.delete"), destructive: true, onSelect: () => (dialog = { kind: "delete", row: r }) },
        ] satisfies MenuEntry[])
      : []),
  ];
  const filterEntries = $derived<MenuEntry[]>([
    { kind: "check", id: "timeline-filter-history", label: t("files.timeline.history"), checked: filter.history, onChange: (on: boolean) => setFilterBy({ ...filter, history: on }) },
    { kind: "check", id: "timeline-filter-git", label: t("files.timeline.git"), checked: filter.git, onChange: (on: boolean) => setFilterBy({ ...filter, git: on }) },
  ]);

  const BTN = "grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 pointer-coarse:size-11 [&_svg]:size-4";
  const dialogOpen = $derived(dialog !== undefined && dialog.kind !== "delete");
</script>

<section class="flex shrink-0 flex-col border-t font-sans text-xs" aria-label={t("files.timeline.title")} data-testid="timeline">
  <div class="flex items-center gap-1 px-2 py-1">
    <Button size="xs" variant="ghost" onclick={toggle} class="max-md:h-11 pointer-coarse:h-11" aria-expanded={open} aria-controls="timeline-list" data-testid="toggle-timeline">
      {#if open}<ChevronDownIcon />{:else}<ChevronRightIcon />{/if}
      {t("files.timeline.title")}
    </Button>
    {#if open}
      <Menu>
        <MenuTrigger aria-label={t("files.timeline.filter")} title={t("files.timeline.filter")} class={cn(BTN, "ml-auto")} data-testid="timeline-filter">
          <ListFilterIcon aria-hidden="true" />
        </MenuTrigger>
        <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")}>
          <MenuEntries kind="menu" entries={filterEntries} />
        </MenuContent>
      </Menu>
      <button type="button" class={BTN} disabled={!path} onclick={() => ((name = ""), (dialog = { kind: "create" }))} aria-label={t("files.timeline.create")} title={t("files.timeline.create")} data-testid="timeline-create">
        <PlusIcon aria-hidden="true" />
      </button>
    {/if}
  </div>
  {#if open}
    <div id="timeline-list" class="max-h-64 min-h-0 overflow-auto pb-1">
      {#if notice}
        <p role="status" class="px-2 pb-1 text-destructive" data-testid="timeline-notice">{notice}</p>
      {/if}
      {#if data?.error}<p class="px-2 pb-1 text-destructive">{data.error}</p>{/if}
      {#if !path}
        <p class="px-2 py-1 text-muted-foreground">{t("files.timeline.noFile")}</p>
      {:else if !data || data.path !== path}
        <p class="px-2 py-1 text-muted-foreground">{t("files.timeline.loading")}</p>
      {:else if rows.length === 0}
        <p class="px-2 py-1 text-muted-foreground" data-testid="timeline-empty">{t("files.timeline.empty")}</p>
      {:else}
        <ul class="flex flex-col">
          {#each rows as r (r.key)}
            <li class="flex items-center gap-1 pr-1 pl-2" data-testid="timeline-row" data-source={r.source} data-reason={r.source === "history" ? r.entry.reason : undefined}>
              <button
                type="button"
                onclick={() => void compareCurrent(r)}
                title={`${titleOf(r)} · ${timeText(r)}`}
                class="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
              >
                {#if r.source === "history"}
                  <HistoryIcon class="size-4 shrink-0 text-faint" aria-label={t("files.timeline.history")} />
                {:else}
                  <GitCommitHorizontalIcon class="size-4 shrink-0 text-faint" aria-label={t("files.timeline.git")} />
                {/if}
                <span class="min-w-0 flex-1 truncate" data-testid="timeline-title">{titleOf(r)}</span>
                <span class="shrink-0 text-faint">{timeAgo(r.time)}</span>
              </button>
              <Menu>
                <MenuTrigger aria-label={t("files.timeline.actionsFor", { title: titleOf(r) })} title={t("files.timeline.actionsFor", { title: titleOf(r) })} class={BTN} data-testid="timeline-row-menu">
                  <EllipsisIcon aria-hidden="true" />
                </MenuTrigger>
                <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")}>
                  <MenuEntries kind="menu" entries={menuFor(r)} />
                </MenuContent>
              </Menu>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
  <ConfirmDialog
    open={dialogOpen}
    title={dialog?.kind === "create" ? t("files.timeline.createTitle") : t("files.timeline.renameTitle")}
    description={dialog?.kind === "create" ? t("files.timeline.createDesc") : t("files.timeline.renameDesc")}
    confirm={dialog?.kind === "create" ? t("files.timeline.createConfirm") : t("files.timeline.rename")}
    confirmDisabled={!name.trim()}
    onConfirm={submit}
    onCancel={() => (dialog = undefined)}
    testId="timeline-name"
  >
    <input
      {@attach focusOnMount}
      bind:value={name}
      maxlength={100}
      onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), submit())}
      aria-label={t("files.timeline.nameLabel")}
      class="h-9 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      data-testid="timeline-name-input"
    />
  </ConfirmDialog>
  <ConfirmDialog
    open={dialog?.kind === "delete"}
    title={t("files.timeline.deleteTitle")}
    description={t("files.timeline.deleteDesc")}
    confirm={t("files.timeline.delete")}
    destructive
    onConfirm={() => dialog?.kind === "delete" && remove(dialog.row)}
    onCancel={() => (dialog = undefined)}
    testId="timeline-delete"
  />
  <ViewerDialog target={compare} {client} {cwd} onClose={() => (compare = undefined)} onOpenInEditor={noop} />
</section>
