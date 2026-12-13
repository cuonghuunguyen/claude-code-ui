<script lang="ts">
  // Test host of addons-dialog.svelte.test.ts: owns the open flag, so the dialog closes on onClose.
  import type { Request } from "@web/client.ts";
  import type { AddonLogEntry } from "@web/addons.ts";
  import AddonsDialog from "./addons-dialog.svelte";

  let { request, log, onClearLog }: { request: <T>(msg: Request) => Promise<T>; log?: Map<string, AddonLogEntry[]>; onClearLog?: (name: string) => void } = $props();
  let open = $state(true);
</script>

<AddonsDialog {open} {log} {onClearLog} {request} onClose={() => (open = false)} />
