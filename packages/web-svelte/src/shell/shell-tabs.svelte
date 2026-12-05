<script lang="ts">
  // The `tabs` snippet: the tabs bar in the titlebar (App.tsx 4119-4188). Close variants, cleanup and the tab menu commands come with the tabs slice, split and drops with the docks.
  import { kindOf } from "@web/pane-ref.ts";
  import TabsBar from "@/chrome/tabs-bar.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
</script>

<TabsBar
  tabs={app.ws.strip}
  activeId={app.ws.activeId}
  info={(id) => app.tabs.tabInfo(id)}
  renaming={app.actions.renaming?.in === "tab" ? app.actions.renaming.id : undefined}
  renamingFromMenu={app.actions.renaming?.menu}
  onAction={app.actions.sessionAction("tab")}
  onRenamed={(id, title) => app.actions.renamed(id, title)}
  onSelect={(id, click) => (click && kindOf(id) === "terminal" ? app.term.loudTerminal(id, { spawn: false }) : app.ws.open(id))}
  onClose={(id) => void app.ws.close(id)}
  onSwipeClose={(id) => app.tabs.closeFromList(id)}
  grouping={app.tabs.grouping}
  compact={app.tabs.compact && app.tabs.grouping !== "none"}
  onMove={(from, to) => void app.ws.store.dispatch({ type: "move", from, to })}
  onMoveGroup={(cwd, by) => void app.ws.store.dispatch({ type: "moveGroup", key: cwd, by })}
  onMoveGroupTo={(from, to) => void app.ws.store.dispatch({ type: "moveGroupTo", from, to })}
  canReopen={!!app.tabs.reopen}
  pinned={app.ws.pinnedSet}
  onNew={() => app.send.newSession()}
  home={app.ui.sidebar}
  onHome={() => (app.ui.sidebar = !app.ui.sidebar)}
  focus={{ count: app.alerts.waitingN }}
/>
