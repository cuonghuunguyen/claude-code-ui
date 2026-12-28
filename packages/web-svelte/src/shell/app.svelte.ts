// The shell state: `createApp()` builds the slices in the order of the React effects (docs: development-docs/GH-1153/shell-design.md 1.2, R2/R3).
// A slice reads its siblings only inside functions, `$derived` and `$effect` (all lazy), so the order only decides the order of the effects.
import { beginSlices, endSlices } from "./app-pre.svelte.ts";
import { setPopupScope } from "@web/popup-scope.ts";
import { hasDocks, type PopupTarget } from "@web/popup-window.ts";
import type { App } from "./app-types.ts";
import { createActions } from "./app-actions.svelte.ts";
import { createConn } from "./app-connection.svelte.ts";
import { createDocks } from "./app-docks.svelte.ts";
import { createPaneTab } from "./app-pane-tab.svelte.ts";
import { createPopups } from "./app-popups.svelte.ts";
import { createPanels } from "./app-panels.svelte.ts";
import { createTerm } from "./app-terminal.svelte.ts";
import { createSend } from "./app-send.svelte.ts";
import { createSplit } from "./app-split.svelte.ts";
import { createTabs } from "./app-tabs.svelte.ts";
import { createUi } from "./app-ui.svelte.ts";
import { createWs } from "./app-workspace.svelte.ts";
import { createWorkspaces } from "./app-workspaces.svelte.ts";
import { createBubble } from "./app-bubble.svelte.ts";
import { createAlerts } from "./app-alerts.svelte.ts";
import { createScheduled } from "./app-scheduled.svelte.ts";
import { createAsides } from "./app-asides.svelte.ts";
import { createCmds } from "./app-commands.svelte.ts";
import { createAddons } from "./app-addons.svelte.ts";
import { createCache } from "./app-cache.svelte.ts";
import { createGuide } from "./app-guide.svelte.ts";

/** Call in the `<script>` of a component (the slices own `$effect`s). */
export function createApp(opts: { popup?: PopupTarget } = {}): App {
  const app = {} as App;
  app.popup = opts.popup;
  setPopupScope(hasDocks(opts.popup));
  beginSlices();
  app.ui = createUi(app);
  app.conn = createConn(app);
  app.workspaces = createWorkspaces(app);
  app.ws = createWs(app);
  app.send = createSend(app);
  app.tabs = createTabs(app);
  app.actions = createActions(app);
  app.panels = createPanels(app);
  app.paneTab = createPaneTab(app);
  app.term = createTerm(app);
  app.docks = createDocks(app);
  app.popups = createPopups(app);
  app.split = createSplit(app);
  app.asides = createAsides(app);
  app.bubble = createBubble(app);
  app.alerts = createAlerts(app);
  app.scheduled = createScheduled(app);
  app.cmds = createCmds(app);
  app.addons = createAddons(app);
  app.guide = createGuide(app);
  app.cache = createCache(app);
  endSlices();
  return app;
}
