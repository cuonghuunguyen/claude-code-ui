<script lang="ts">
  // A session docked in the side or bottom panel (App.tsx 2895-2918 `dockedBodies`): mounted for as long as the area is, each with its own timeline, prompt box and request panels.
  // The contexts act for the docked session, not the shown one (`dockCtl`, stable per id). Hidden = CSS (React `Activity` hidden: effects keep running).
  import { areaOf, type DockArea } from "@web/layout.ts";
  import { without } from "@web/app-shell.ts";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { useApp } from "./app-context.ts";
  import SessionTab from "./session-tab.svelte";

  let { id, area }: { id: string; area: DockArea } = $props();
  const app = useApp();
  // The keyed each gives a component per id: `id` never changes.
  // svelte-ignore state_referenced_locally
  const ctl = app.docks.dockCtl(id);
  ViewerContext.set(ctl.viewer);
  // Plan "Open in tab" only when Plan's tab lives in the main area: a dock Plan pane shows the main session's plan (read once at mount: a context is set once).
  PlanTabContext.set(areaOf(app.panels.layout, "plan") === "main" ? ctl.plan : undefined);
  FileLinkContext.set(ctl.link);
  QuoteContext.set(ctl.quote);
  const s = $derived(app.ws.sessionOf(id));
  const v = $derived(app.ws.viewOf(id));
  const sel = $derived(app.docks.dockSelOf(area) === id);
</script>

{#if s && v}
  <div class={sel ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"} data-docked-session={id}>
    <SessionTab
      {id}
      {s}
      {v}
      pend={app.send.optimistic[id]}
      o={{ active: true, docked: true, insert: app.send.dockInsert[id], onInserted: () => (app.send.dockInsert = without(app.send.dockInsert, id)), rewindTo: undefined, run: app.ws.dockRun[id] }}
    />
  </div>
{/if}
