<script lang="ts">
  import type { SessionInfo } from "@claude-ui/protocol";

  interface Props {
    cwd?: string;
    place?: string;
    engine?: SessionInfo["engine"];
  }

  let { cwd, place, engine }: Props = $props();
  void [cwd, place, engine];
</script>

<div data-stub="session-skeleton-skeleton-header"></div>
