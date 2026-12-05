<script lang="ts">
  // Test host of quick-compact-card.svelte.test.ts: provides the source context.
  import { QuickCompactSourceContext, type QuickCompactSource } from "@/lib/context";
  import QuickCompactCard from "./quick-compact-card.svelte";

  let { text, inPlace, source }: { text: string; inPlace?: boolean; source?: QuickCompactSource } = $props();
  // svelte-ignore state_referenced_locally
  if (source) QuickCompactSourceContext.set(source);
</script>

<QuickCompactCard {text} {inPlace} />
