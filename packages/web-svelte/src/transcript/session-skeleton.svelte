<script lang="ts">
  import type { SessionInfo } from "@claude-ui/protocol";

  interface Props {
    session?: Pick<SessionInfo, "cwd" | "engine">;
    place?: string;
  }

  let { session, place }: Props = $props();
  void [session, place];
</script>

<div data-stub="session-skeleton"></div>
