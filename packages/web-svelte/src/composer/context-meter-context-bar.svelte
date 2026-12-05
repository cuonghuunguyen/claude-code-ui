<script lang="ts">
  import type { ContextUsage } from "@claude-ui/protocol";

  interface Props {
    usage: ContextUsage;
  }

  let { usage }: Props = $props();
  void [usage];
</script>

<div data-stub="context-meter-context-bar"></div>
