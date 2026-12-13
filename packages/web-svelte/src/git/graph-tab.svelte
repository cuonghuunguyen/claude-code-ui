<script lang="ts">
  // Git graph as a main-area tab: its own repository list for the owner's folder, so a hidden tab keeps its props (and its loaded list) while another session is current.
  // `repoKey`: the project key of the folder (`repoProjectKey`), undefined until the session list is in; the selected repository is shared with Changes and the dock graph.
  import type { RepoList } from "@web/repo-choice.ts";
  import { repos as reposRune } from "@/lib/runes/repos.svelte";
  import type { Client } from "./git-branch-menu.types";
  import GraphPane from "./git-graph-panel-graph-pane.svelte";

  let { client, cwd, hidden, connected, openFiles, seq, repoKey }: { client: Client; cwd: string; hidden: boolean; connected: boolean; openFiles: string[]; seq: number; repoKey?: string } = $props();

  let fresh = $state(0);
  const found = reposRune(() => client, () => cwd, () => ({ connected, openFiles, seq, fresh }));
  const list = $derived<RepoList | undefined>(found.repos && repoKey ? { list: found.repos, truncated: found.truncated, projectKey: repoKey } : undefined);
</script>

<GraphPane {client} {cwd} {hidden} repos={found.repos === null ? null : found.repos === undefined ? undefined : list} onRefresh={() => (fresh += 1)} />
