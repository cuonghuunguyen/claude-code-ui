<script lang="ts">
  // The session tabs of the `main` snippet (App.tsx 4493-4515): every visited tab stays mounted (hidden), so it keeps its scroll position and draft prompt.
  // The session area's contexts are set here. A hidden tab is `display: none` and its effects keep running (React `Activity` hidden also cleaned up
  // the effects): a pane effect that listens on window or document must check that its pane is on screen (`active`).
  import type { OpenViewer } from "@web/viewer.ts";
  import { worktreeName } from "@web/sessions.ts";
  import { NEW_TAB } from "@web/tabs.ts";
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { afterFrame } from "@/lib/runes/after-frame.svelte";
  import { useApp } from "./app-context.ts";
  import SessionTab from "./session-tab.svelte";

  const app = useApp();
  ViewerContext.set(((t, opener) => app.panels.openViewer(t, opener)) as OpenViewer);
  PlanTabContext.set(() => app.panels.showPlan());
  FileLinkContext.set((p, l) => app.panels.openFileLink(p, l));
  QuoteContext.set((q) => (app.send.insert = q));
  // Tabs not on screen mount from a frame after the first view arrived (the cached load draws the shown tab in a task of its own, the others
  // after it); from then on every tab stays mounted as before, so a tab that leaves the screen later keeps its scroll position and draft.
  const offScreen = afterFrame(() => app.ws.strip.some((id) => !!app.ws.viewOf(id)));
  // The strip, and the hidden tabs of left workspaces (a docked one is its dock's).
  const mounted = $derived([...app.ws.strip, ...app.ws.kept.filter((id) => !app.ws.tabs.includes(id) && !(app.ws.lg && app.ws.docked[id]))]);
</script>

{#each mounted as id (app.ws.tabKeys[id] ?? id)}
  {@const s = id === NEW_TAB ? undefined : app.ws.sessionOf(id)}
  <!-- Just created: shown before its subscribe reply, so the card is never blank. -->
  {@const v = app.ws.viewOf(id)}
  {@const onScreen = app.split.onScreen(id)}
  {#if (v || (onScreen && app.ws.loadingTab(id))) && !(v && !s) && (onScreen || offScreen.current)}
    <div data-session-id={id} style:display={onScreen ? undefined : "none"} {...app.split.inSplit(id) ? app.split.splitProps(id) : { class: "flex min-h-0 min-w-0 flex-1 flex-col" }}>
      {#if v && s}
        <!-- Only the active tab (in a split: the active split) is "active": a hidden tab's mounted pane must not stop its turn on Esc. -->
        <SessionTab {id} {s} {v} pend={app.send.optimistic[id]} o={{ active: id === app.ws.activeId }} />
      {:else}
        <SessionSkeleton session={s} place={s && worktreeName(s.cwd, app.conn.worktrees)} />
      {/if}
    </div>
  {/if}
{/each}
