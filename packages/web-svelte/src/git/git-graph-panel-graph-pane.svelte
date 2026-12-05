<script lang="ts">
  // Graph pane (docs/spec.md "Layout", Graph tab): the selected repository of the project (repository selector shared with Changes); one GraphPanel per repository path.
  // `repos`: undefined while the repository list or the project key is not known yet (nothing is read, "Loading graph…"); null when the daemon has no list (an older one: the cwd is read as is).
  import type { RepoList } from "@web/repo-choice.ts";
  import { repoLabel, selectorVisible } from "@web/repo-choice.ts";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { selectedRepo } from "@/lib/runes/repo-choice.svelte";
  import type { Client } from "./git-branch-menu.types";
  import GraphPanel from "./git-graph-panel.svelte";
  import RepoSelector from "./repo-selector.svelte";

  let { client, cwd, hidden = false, repos, onRefresh }: { client: Client; cwd: string; hidden?: boolean; repos?: RepoList | null; onRefresh?: () => void } = $props();

  const sel = selectedRepo(() => repos ?? undefined, () => cwd);
  const list = $derived(repos?.list ?? undefined);
  const shown = $derived(!!list && selectorVisible(list));
  const at = $derived(sel.target?.path ?? cwd);
</script>

{#if repos === undefined}
  <p class={cn("m-auto text-muted-foreground text-sm", hidden && "hidden")}>{t("files.graph.loadingGraph")}</p>
{:else}
  {#key at}
    <GraphPanel {client} cwd={at} exact={!!sel.target} {hidden} {onRefresh} repoName={shown && sel.repo ? repoLabel(sel.repo) : undefined} {toolbar} repos={list} onShowRepo={list ? sel.choose : undefined} />
  {/key}
{/if}

{#snippet toolbar()}
  {#if shown && list}
    <RepoSelector {list} truncated={repos?.truncated} selected={sel.repo} onSelect={sel.choose} class="h-8" />
  {/if}
{/snippet}
