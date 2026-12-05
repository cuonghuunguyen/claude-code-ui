<script lang="ts">
  // Compare with Local (docs/spec.md "Layout", Graph tab): the work tree (tracked and untracked files) against `base` (a commit, or the first parent of one),
  // as a file list; a file opens its diff (base side from git.fileAt, work tree side from fs.read). Read again on Refresh and on every graph reload.
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import type { FsReadResult, GitDiff, GitDiffResult, GitFileChange } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { repoRoot } from "@web/diff-mode.ts";
  import { gitEol } from "@web/git-changes.ts";
  import { joinPath } from "@web/paths.ts";
  import { Button } from "@/components/ui/button";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client } from "./git-branch-menu.types";
  import FileView from "./git-graph-panel-file-view.svelte";
  import KindBadge from "./git-graph-panel-kind-badge.svelte";
  import StatsText from "./git-graph-panel-stats-text.svelte";

  type Props = { client: Client; cwd: string; ex: { exact?: true }; compare: { hash: string; base: string; before: boolean }; reload: number; dark: boolean; narrow: boolean; onBack: () => void };
  let { client, cwd, ex, compare, reload, dark, narrow, onBack }: Props = $props();

  const { hash, base, before } = $derived(compare);
  let loaded = $state.raw<{ diff?: GitDiff; error?: string }>({});
  let again = $state(0);
  let file = $state.raw<GitFileChange>();
  $effect(() => {
    void reload;
    void again;
    const b = base;
    let live = true;
    client.request<GitDiffResult>({ type: "git.diff", cwd, ...ex, base: "commit", ref: b }).then(
      (r) => live && (loaded = r.diff ? { diff: r.diff } : { error: t("files.changes.notRepo") }),
      (e: RequestError) => live && (loaded = { diff: loaded.diff, error: e.message }),
    );
    return () => void (live = false);
  });
  const title = $derived(before ? t("files.graph.compareBeforeTitle", { hash: hash.slice(0, 7), parent: base.slice(0, 7) }) : t("files.graph.compareTitle", { hash: hash.slice(0, 7) }));
  const diff = $derived(loaded.diff);
  const error = $derived(loaded.error);
  const loadFile = async (f: GitFileChange, d: GitDiff) => {
    const read = (path: string) => client.request<FsReadResult>({ type: "git.fileAt", cwd, ...ex, hash: base, path }).then((r) => r.content);
    const [b, raw] = await Promise.all([f.status === "A" ? "" : read(f.oldPath ?? f.path), f.status === "D" ? "" : client.request<FsReadResult>({ type: "fs.read", path: joinPath(repoRoot(cwd, d.prefix), f.path) }).then((r) => r.content)]);
    return { before: b, after: gitEol(b, raw) };
  };
  const ROW = "flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:min-h-7";
</script>

{#if file && diff}
  <FileView {file} load={() => loadFile(file!, diff)} loadKey={`${base}:${again}:${reload}`} back={t("files.graph.commit")} {dark} {narrow} onBack={() => (file = undefined)} />
{:else}
  <div class="flex flex-col gap-2 p-3 text-sm" data-testid="git-compare">
    <div class="flex items-center gap-2">
      <Button size="sm" variant="ghost" class="max-md:h-11" onclick={onBack} data-testid="compare-back">
        <ArrowLeftIcon /> {t("files.graph.commit")}
      </Button>
      <span class="min-w-0 flex-1 truncate font-medium" {title} data-testid="compare-title">
        {title}
      </span>
      <Button size="icon-sm" variant="ghost" class="max-md:size-11" onclick={() => (again += 1)} aria-label={t("files.graph.refresh")} title={t("files.graph.refresh")} data-testid="compare-refresh">
        <RotateCwIcon />
      </Button>
    </div>
    {#if error}
      <p role="alert" class="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]" data-testid="compare-error">
        {error}
      </p>
    {/if}
    {#if !diff && !error}<p class="text-muted-foreground">{t("files.graph.compareLoading")}</p>{/if}
    {#if diff && diff.files.length === 0}<p class="text-muted-foreground">{t("files.graph.compareEmpty")}</p>{/if}
    {#if diff && diff.files.length > 0}
      <ul class="flex flex-col">
        {#each diff.files as f (f.path)}
          <li>
            {#if f.submodule}
              <div class="flex min-h-11 items-center gap-1.5 px-1 md:min-h-7" title={f.path} data-testid="compare-submodule">
                <KindBadge kind={f.status} />
                <ArchiveIcon class="size-4 shrink-0" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate">{t("files.graph.submodule", { path: f.path })}</span>
              </div>
            {:else}
              <button onclick={() => (file = f)} class={ROW} title={f.path} data-testid="compare-file">
                <KindBadge kind={f.status} untracked={f.untracked} />
                <FileIcon path={f.path} class="size-4 shrink-0" />
                <span class="min-w-0 flex-1 truncate">{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</span>
                {#if f.untracked}<span class="shrink-0 text-muted-foreground text-xs">{t("files.graph.untracked")}</span>{/if}
                {#if f.added !== undefined}<StatsText stats={{ added: f.added, removed: f.removed ?? 0 }} />{/if}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if diff?.truncated}<p class="text-muted-foreground text-xs">{t("files.changes.listCut")}</p>{/if}
  </div>
{/if}
