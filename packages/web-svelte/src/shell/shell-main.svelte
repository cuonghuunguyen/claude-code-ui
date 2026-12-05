<script lang="ts">
  // The `main` snippet (App.tsx 4497-4537): the session tabs and the pane tab bodies. The split hint and the drop overlay come with S6.
  import { isPaneRef } from "@web/pane-ref.ts";
  import { useApp } from "./app-context.ts";
  import ShellPaneTabBody from "./shell-pane-tab-body.svelte";
  import ShellSessionTabs from "./shell-session-tabs.svelte";

  const app = useApp();
</script>

<ShellSessionTabs />
{#each app.ws.tabs.filter(isPaneRef) as ref (ref)}
  <ShellPaneTabBody {ref} />
{/each}
