<script lang="ts">
  // Test-only: the terminal panels of two project folders side by side.
  import type { connect } from "@web/client.ts";
  import TerminalPanel from "./terminal-panel.svelte";

  let { client }: { client: ReturnType<typeof connect> } = $props();
</script>

<section id="a"><TerminalPanel {client} status="connected" cwd="/p/a" onEmpty={() => {}} /></section>
<section id="b"><TerminalPanel {client} status="connected" cwd="/p/b" onEmpty={() => {}} /></section>
