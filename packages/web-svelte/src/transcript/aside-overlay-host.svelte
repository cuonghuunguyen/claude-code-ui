<script lang="ts">
  // Test host: AsideOverlay with the rect and minimized state held here (the app holds them in its aside list).
  import type { Rect } from "@web/aside.ts";
  import AsideOverlay from "./aside-overlay.svelte";

  let { calls, out }: { calls: string[]; out: { rect: Rect } } = $props();
  let rect = $state<Rect>({ x: 100, y: 100, w: 400, h: 300 });
  let min = $state(false);
  $effect(() => void (out.rect = rect));
</script>

<AsideOverlay id="a1" index={0} title="why?" readOnly minimized={min} {rect} onRect={(r) => (rect = r)} onMinimize={() => (min = true)} onRestore={() => (min = false)} onClose={() => calls.push("close")} onKeep={() => calls.push("keep")} onFocus={() => calls.push("focus")}>
  <p>body</p>
</AsideOverlay>
