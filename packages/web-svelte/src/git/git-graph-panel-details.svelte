<script lang="ts">
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import type { GitCommit, GitCommitDetail, GitFileChange } from "@claude-ui/protocol";
  import { DATETIME } from "@web/git-graph-panel-model.ts";
  import { dateFormat } from "@web/i18n.ts";
  import { Button } from "@/components/ui/button";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client, OnRun } from "./git-branch-menu.types";
  import BranchMenu from "./git-branch-menu.svelte";
  import KindBadge from "./git-graph-panel-kind-badge.svelte";
  import RefChips from "./git-graph-panel-ref-chips.svelte";
  import StatsText from "./git-graph-panel-stats-text.svelte";

  type Props = {
    detail: GitCommitDetail;
    refs: string[];
    loaded: GitCommit[];
    onSelect: (h: string) => void;
    onFile: (f: GitFileChange) => void;
    showRepo?: (f: GitFileChange) => string | undefined;
    onShowRepo?: (rel: string) => void;
    /** The refs box has the commit's context menu (BranchMenu): its props. */
    client: Client;
    cwd: string;
    exact?: boolean;
    repoName?: string;
    busy: boolean;
    onRun: OnRun;
    onCompare?: (hash: string, base: string, before: boolean) => void;
  };
  let { detail: d, refs, loaded, onSelect, onFile, showRepo, onShowRepo, client, cwd, exact, repoName, busy, onRun, onCompare }: Props = $props();
  const body = $derived(d.message.split("\n").slice(1).join("\n").trim());
  const FILE = "flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:min-h-7";
</script>

<div class="flex flex-col gap-2 p-3 text-sm">
  <p class="font-medium">{d.subject}</p>
  {#if body}<p class="whitespace-pre-wrap text-muted-foreground">{body}</p>{/if}
  <p>
    {d.author} <span class="text-muted-foreground">{"<"}{d.email}{">"}</span>
  </p>
  <p class="text-muted-foreground text-xs">{dateFormat(DATETIME).format(new Date(d.time * 1000))}</p>
  <p class="select-all break-all font-mono text-xs">{d.hash}</p>
  {#if d.parents.length > 0}
    <p class="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
      {t("files.graph.parents")}{#each d.parents as p (p)}
        <button disabled={!loaded.some((c) => c.hash === p)} onclick={() => onSelect(p)} class="rounded px-1 font-mono underline-offset-2 hover:underline disabled:no-underline max-md:min-h-11" data-testid="commit-parent">
          {p.slice(0, 7)}
        </button>
      {/each}
    </p>
  {/if}
  {#if refs.length > 0}
    <BranchMenu {client} {cwd} {exact} {repoName} {busy} {onRun} hash={() => d.hash} tagsOf={() => refs} {onCompare}>
      {#snippet children({ props })}
        <div class="flex flex-wrap gap-1" {...props} data-hash={d.hash}>
          <RefChips {refs} />
        </div>
      {/snippet}
    </BranchMenu>
  {/if}
  <p class="font-medium">
    {t("files.graph.filesChanged", { count: d.files.length })}
  </p>
  <ul class="flex flex-col">
    {#each d.files as f (f.path)}
      {@const target = f.submodule ? showRepo?.(f) : undefined}
      {#if f.submodule}
        <li>
          <div class="flex min-h-11 flex-wrap items-center gap-1.5 px-1 md:min-h-7" title={f.path} data-testid="commit-submodule">
            <KindBadge kind={f.status} />
            <ArchiveIcon class="size-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">{t("files.graph.submodule", { path: f.path })}{#if f.submodule.to}{" → "}<span class="font-mono">{f.submodule.to.slice(0, 7)}</span>{/if}</span>
            {#if onShowRepo && target !== undefined}
              <Button size="sm" variant="outline" class="max-md:h-11" onclick={() => onShowRepo(target)} data-testid="show-repo-graph">
                {t("files.graph.showGraphOf", { target })}
              </Button>
            {/if}
          </div>
        </li>
      {:else}
        <li>
          <button onclick={() => onFile(f)} class={FILE} title={f.path} data-testid="commit-file">
            <KindBadge kind={f.status} />
            <FileIcon path={f.path} class="size-4 shrink-0" />
            <span class="min-w-0 flex-1 truncate">{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</span>
            {#if f.added !== undefined}<StatsText stats={{ added: f.added, removed: f.removed ?? 0 }} />{/if}
          </button>
        </li>
      {/if}
    {/each}
  </ul>
  {#if d.truncated}<p class="text-muted-foreground text-xs">{t("files.changes.listCut")}</p>{/if}
</div>
