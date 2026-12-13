<script lang="ts">
  // Unregisters a command frame when it goes (React `handle(undefined)` on unmount; AddonFrame only reports itself once, at mount).
  import { useApp } from "./app-context.ts";

  const { frameKey }: { frameKey: string } = $props();
  const app = useApp();
  $effect(() => {
    const key = frameKey;
    return () => app.addons.registerCommandFrame(key, undefined);
  });
</script>
