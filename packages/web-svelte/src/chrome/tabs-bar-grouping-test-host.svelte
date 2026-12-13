<script lang="ts">
  // Test-only host of tabs-bar-grouping.svelte.test.ts: the tab list kept grouped by `groupedTabs` (it needs a component to live in), a button that cycles the grouping mode, and the TabsBar.
  import type { ComponentProps } from "svelte";
  import type { TabInfo } from "./tabs-bar.ts";
  import TabsBar from "./tabs-bar.svelte";
  import { groupedTabs } from "./tabs-bar.svelte.ts";

  type Mode = "project" | "worktree" | "none";
  let { winfo, handlers }: { winfo: Record<string, TabInfo>; handlers: Pick<ComponentProps<typeof TabsBar>, "onSelect" | "onClose" | "onMove" | "onMoveGroup" | "onMoveGroupTo" | "onNew" | "onAction" | "onRenamed"> } = $props();
  let mode = $state<Mode>("project");
  let tabs = $state(["w1", "a", "w2"]);
  const keyOf = (m: Mode) => (id: string) => (m === "none" ? "" : m === "project" ? (id === "a" ? "/home/u/web" : "/r/acme") : winfo[id]!.group);
  groupedTabs(
    () => tabs,
    (t) => (tabs = t),
    (id) => keyOf(mode)(id),
  );
</script>

<button data-testid="flip" aria-label="Cycle grouping" onclick={() => (mode = mode === "project" ? "worktree" : mode === "worktree" ? "none" : "project")}></button>
<TabsBar
  {...handlers}
  {tabs}
  activeId="w2"
  grouping={mode}
  info={(id: string) => ({ ...winfo[id]!, group: keyOf(mode)(id), groupSub: undefined, groupLabel: id === "a" ? "web" : "acme" })}
/>
