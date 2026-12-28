<script lang="ts">
  // The `mainExtra` snippet (App.tsx 4540-4659, 4672-4807): siblings of the session area. S7: the Aside overlays; S1: the new-session tab and the starting card; S8: the Focus page; S4: the editor sync and the pane hosts; S5: the terminal panels.
  import ShellAsides from "./shell-asides.svelte";
  import ShellFocus from "./shell-focus.svelte";
  import ShellScheduled from "./shell-scheduled.svelte";
  import EditorSyncHost from "./editor-sync-host.svelte";
  import ShellNewSession from "./shell-new-session.svelte";
  import ShellPaneHosts from "./shell-pane-hosts.svelte";
  import ShellTerminals from "./shell-terminals.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
</script>

<ShellAsides />
<ShellNewSession />
<ShellFocus />
<ShellScheduled />
{#if app.panels.panelTarget && app.conn.client}
  {#key app.conn.client}
    <EditorSyncHost client={app.conn.client} />
  {/key}
{/if}
<ShellPaneHosts />
<ShellTerminals />
