<script lang="ts">
  import { untrack } from "svelte";
  import { paneHosts } from "./dock-area.ts";
  import PaneSlot from "./dock-area-pane-slot.svelte";

  let { slot, onHosts }: { slot: 0 | 1; onHosts: (hosts: ReturnType<ReturnType<typeof paneHosts>>) => void } = $props();
  const hostsOf = paneHosts();
  const hosts = hostsOf();
  untrack(() => onHosts(hosts));
</script>

<div data-testid="a">{#if slot === 0}<PaneSlot host={hosts.files} />{/if}</div>
<div data-testid="b">{#if slot === 1}<PaneSlot host={hosts.files} />{/if}</div>
