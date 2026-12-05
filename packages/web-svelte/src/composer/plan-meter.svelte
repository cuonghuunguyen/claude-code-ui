<script lang="ts">
  import type { PlanUsage } from "@claude-ui/protocol";
  import type { PlanAccounts, PlanProject } from "./plan-meter.types.ts";

  interface Props {
    usage: PlanUsage;
    switcher?: PlanAccounts;
    project?: PlanProject;
  }

  let { usage, switcher, project }: Props = $props();
  void [usage, switcher, project];
</script>

<div data-stub="plan-meter"></div>
