<script lang="ts">
  import type { ContextUsage } from "@claude-ui/protocol";
  import type { Totals } from "@web/status-totals.ts";

  interface Props {
    usage: ContextUsage;
    stats?: Totals;
  }

  let { usage, stats }: Props = $props();
  void [usage, stats];
</script>

<div data-stub="context-meter"></div>
