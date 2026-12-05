<script lang="ts">
  // The session tabs of the `main` snippet (App.tsx 4493-4515): every visited tab stays mounted (hidden), so it keeps its scroll position and draft prompt.
  // The session area's contexts are set here; React `Activity` hidden is `display: none` (effects keep running).
  import type { OpenViewer } from "@web/viewer.ts";
  import { worktreeName } from "@web/sessions.ts";
  import { NEW_TAB } from "@web/tabs.ts";
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { useApp } from "./app-context.ts";
  import SessionTab from "./session-tab.svelte";

  const app = useApp();
  ViewerContext.set(((t, opener) => app.panels.openViewer(t, opener)) as OpenViewer);
  PlanTabContext.set(() => app.panels.showPlan());
  FileLinkContext.set((p, l) => app.panels.openFileLink(p, l));
  QuoteContext.set((q) => (app.send.insert = q));
</script>

{#each app.ws.strip as id (app.ws.tabKeys[id] ?? id)}
  {@const s = id === NEW_TAB ? undefined : app.ws.sessionOf(id)}
  <!-- Just created: shown before its subscribe reply, so the card is never blank. -->
  {@const v = app.ws.viewOf(id)}
  {@const onScreen = app.split.onScreen(id)}
  {#if (v || (onScreen && app.ws.loadingTab(id))) && !(v && !s)}
    <div data-session-id={id} style:display={onScreen ? undefined : "none"} {...app.split.inSplit(id) ? app.split.splitProps(id) : { class: "flex min-h-0 min-w-0 flex-1 flex-col" }}>
      {#if v && s}
        <!-- Outside a split every pane is "active": a tab switch re-renders no pane (GH-51). -->
        <SessionTab {id} {s} {v} pend={app.send.optimistic[id]} o={{ active: app.split.splitShown ? id === app.ws.activeId : true }} />
      {:else}
        <SessionSkeleton session={s} place={s && worktreeName(s.cwd, app.conn.worktrees)} />
      {/if}
    </div>
  {/if}
{/each}
