<script lang="ts">
  import type { GitRepo, GitReposResult } from "@claude-ui/protocol";

  interface Props {
    list: GitRepo[];
    truncated?: GitReposResult["truncated"];
    selected?: GitRepo;
    onSelect: (rel: string) => void;
    submoduleLimit?: number;
    class?: string;
  }

  let { list, truncated, selected, onSelect, submoduleLimit, class: className }: Props = $props();
  void [list, truncated, selected, onSelect, submoduleLimit, className];
</script>

<div data-stub="repo-selector"></div>
