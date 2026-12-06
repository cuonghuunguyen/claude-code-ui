<script lang="ts">
  // Test-only host of the `groupedTabs` rune (it needs a component to live in): holds the stored tab list and reports it through `onSeen`.
  import { groupedTabs } from "./tabs-bar.svelte.ts";

  let { cwds, ready, onSeen }: { cwds: Record<string, string>; ready?: boolean; onSeen: (tabs: string[]) => void } = $props();
  let tabs = $state<string[]>(["a1", "b1", "a2"]);
  groupedTabs(
    () => tabs,
    (t) => (tabs = t),
    (id) => cwds[id],
    () => ready ?? true,
  );
  $effect(() => onSeen([...tabs]));
</script>
