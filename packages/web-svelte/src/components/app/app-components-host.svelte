<script lang="ts">
  // Test host of app-components.svelte.test.ts (snippets cannot be written in a .ts test).
  import ConfigDialog from "./config-dialog.svelte";
  import Switch from "./switch.svelte";

  let { open, busy = false, onClose, on, onToggle }: { open: boolean; busy?: boolean; onClose: () => void; on: boolean; onToggle: (on: boolean) => void } = $props();
</script>

<ConfigDialog title="Plugins" {open} {onClose} {busy} testId="host-dialog">
  <p data-testid="body">Body</p>
  {#snippet footer()}<span data-testid="foot">Foot</span>{/snippet}
</ConfigDialog>
<Switch {on} label="Enable" held={false} {onToggle} />
