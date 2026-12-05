<script lang="ts">
  import type { TabInfo, TabStatus } from "@web/tab-status.ts";
  import { SideLabel } from "@/lib/context";
  import SideBadge from "@/components/app/sides.svelte";
  import TabIcon from "./tabs-bar-tab-icon.svelte";

  /**
   * The icon slot of a session tab (strip and chip popover). In a merged project that spans several Sides (`groupSides`) the Side badge
   * replaces the project avatar; a running or needs-input tab keeps its status icon before the badge, an unread one its dot on the badge.
   */
  let { s, t }: { s: TabStatus; t: TabInfo } = $props();
  const badge = SideLabel.get();
  const plain = $derived(!t.groupSides || !!t.kind || !t.cwd || s === "new" || !badge(t.cwd));
</script>

{#if plain}
  <TabIcon {s} cwd={t.cwd} kind={t.kind} path={t.path} />
{:else}
  {#if s === "running" || s === "needs_input"}<TabIcon {s} cwd={t.cwd} />{/if}
  <span class="relative inline-flex shrink-0">
    <SideBadge cwd={t.cwd!} short />
    {#if s === "unread"}<span data-dot="unread" class="-top-0.5 -right-0.5 absolute size-1.5 rounded-full bg-info ring-2 ring-background"></span>{/if}
  </span>
{/if}
