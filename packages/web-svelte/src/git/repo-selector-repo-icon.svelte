<script lang="ts">
  import type { GitRepo } from "@claude-ui/protocol";

  interface Props {
    kind: GitRepo["kind"];
    class?: string;
  }

  let { kind, class: className }: Props = $props();
  void [kind, className];
</script>

<div data-stub="repo-selector-repo-icon"></div>
