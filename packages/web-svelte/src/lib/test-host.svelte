<script lang="ts">
  // Host of a component rendered by a ported test (test-root.svelte.ts): the app-wide providers (tooltips), then `setup` (sets context keys,
  // React's `<Ctx value={v}><X /></Ctx>`), then `child`.
  import { TooltipProvider } from "@/components/ui/tooltip";
  import type { Element } from "./test-root.svelte.ts";

  let { setup, child }: { setup?: () => void; child: Element } = $props();
  // svelte-ignore state_referenced_locally
  setup?.();
  const Child = $derived(child.component);
</script>

<TooltipProvider>
  <Child {...child.props} />
</TooltipProvider>
