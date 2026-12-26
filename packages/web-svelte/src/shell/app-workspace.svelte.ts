// Workspace slice: tabs, the active tab and its derivations, open and close (App.tsx 464-493, 523, 574, 688-691, 750, 1074-1098, 1299-1330, 1357-1392, 1990-1995, 2240-2342, 2387-2392, 3576-3587).
import { pre } from "./app-pre.svelte.ts";
import { untrack } from "svelte";
import type { SessionInfo } from "@claude-ui/protocol";
import { EMPTY_VIEW, hashId, hashTab } from "@web/app-shell.ts";
import { clearing, heirView } from "@web/clear.ts";
import { cancelFlight } from "@web/flight.ts";
import { areaOf, loadLayout, type PaneId } from "@web/layout.ts";
import { phaseOf } from "@web/lifecycle.ts";
import { pendingKey } from "@web/optimistic.ts";
import { isItem, isPaneRef, isStandalone, kindOf, ownerOf, parseRef, pathOf } from "@web/pane-ref.ts";
import { showsSkeleton } from "@web/session-loading.ts";
import { displayTitle } from "@web/sessions.ts";
import { isSession } from "@web/split.ts";
import { partOf } from "@web/store.ts";
import { FOCUS_TAB, NEW_TAB, runFromHash } from "@web/tabs.ts";
import { loadSaved, persistFor } from "@web/workspace-tabs.ts";
import { type WorkspaceEffect, createWorkspaceLayout, loadWorkspace, noPersist, popupWorkspace, stripOf } from "@web/workspace-layout.ts";
import { shownPrompt } from "@/components/app/config-dialog.svelte";
import { justFinished as justFinishedRune, rootLifecycle } from "@/lib/runes/lifecycle.svelte";
import { minWidth } from "@/lib/runes/layout.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, WsSlice } from "./app-types.ts";
import { raf, watch } from "./runes.svelte.ts";

export function createWs(app: App): WsSlice {
  const lgRune = minWidth(() => 1024);
  // Tabs, pins, split, Docked sessions, closed stack and the active tab with their rules live in the workspace layout store; the shell dispatches intents and performs the effects.
  // `lay` mirrors the store state for rendering (subscribed at init: no first-frame lag), `store.get()` is always the latest (event handlers, timers).
  const store = createWorkspaceLayout(
    {
      splitFits: (s) => app.split.fits(s),
      groupOf: (id) => app.tabs.groupOfTab(id),
      exists: (id) => existsTab(id),
      live: (o) => {
        const state = app.conn.list.find((x) => x.id === o)?.state;
        return !!state && state !== "closed" && state !== "error";
      },
      grouped: () => app.tabs.keysFinal,
      newKey: pendingKey,
      perform: (e) => performLayout(e),
    },
    app.popup ? popupWorkspace(app.popup.aside ? undefined : app.popup.target, lgRune.current) : loadWorkspace(location.hash, lgRune.current, loadSaved(app.workspaces.stored)),
    app.popup ? noPersist : persistFor(() => app.workspaces.stored),
  );
  let lay = $state.raw(store.get());
  const off = store.onChange(() => (lay = store.get()));
  $effect(() => off);
  // A change of the width re-runs the invariants (a narrow window widened over a docked active tab), before paint.
  pre(() => {
    const on = lgRune.current;
    untrack(() => void store.dispatch({ type: "wide", on }));
  });
  // A Popup window docks nothing: the docked map is the main window's.
  $effect(() => (app.popup ? undefined : store.watchDocked()));

  let scrollKeys = $state.raw<Record<string, number>>({});
  let refocus: string | undefined;
  // Session and New session tabs of the workspaces left in this page: their panes stay mounted (hidden), so typed text (a bash command too), a
  // half-filled answer and the text of a send that fails later survive a switch. Closing the tab ends it.
  let kept = $state.raw<string[]>([]);
  const keep = (ids: string[]) => void (kept = [...new Set([...kept, ...ids.filter((id) => !isPaneRef(id))])]);
  const unkeep = (gone: (id: string) => boolean) => void (kept.some(gone) && (kept = kept.filter((id) => !gone(id))));

  const tabs = $derived(lay.tabs);
  const pinned = $derived(lay.pinned);
  const pinnedSet = $derived(new Set(pinned));
  const activeId = $derived(lay.active);
  const strip = $derived(stripOf(lay));
  const openTabIds = $derived(new Set(tabs));
  // GH-395 R8: a pane tab (`plan:<session>`) makes its owner the current session: docks, per-session pane history and the sidebar follow it.
  const paneRef = $derived(parseRef(activeId));
  const currentId = $derived(paneRef ? paneRef.owner : activeId);
  const phase = $derived(phaseOf(currentId ? app.conn.views[currentId] : undefined));
  const justFinished = justFinishedRune(() => currentId, () => phase);
  rootLifecycle(() => phase);

  const sessionOf = (id: string): SessionInfo | undefined => app.conn.infos[id] ?? app.conn.list.find((s) => s.id === id);
  const active = $derived(currentId && currentId !== NEW_TAB ? sessionOf(currentId) : undefined);
  // GH-133: a just-created session shows (with its pending prompt) before its subscribe reply.
  // A tab that followed a /clear shows the new session at once too: an empty timeline carrying the old one's settings.
  const heirViews = $derived(Object.fromEntries(Object.entries(lay.heirOf).map(([to, from]) => [to, heirView(app.conn.views[from])])));
  const viewOf = (id: string) => app.conn.views[id] ?? heirViews[id] ?? (app.send.optimistic[id]?.length ? EMPTY_VIEW : undefined);
  const view = $derived(currentId ? viewOf(currentId) : undefined);
  const shown = $derived(active && view ? active : undefined);
  /** GH-774: a session tab whose view is on its way shows the skeleton in its place. */
  const loadingTab = (id: string) => isSession(id) && showsSkeleton({ view: !!viewOf(id), listed: !!sessionOf(id), failed: app.conn.failedTabs.has(id), listLoaded: app.conn.listLoaded });
  const loadingMain = $derived(!paneRef && !!currentId && loadingTab(currentId));
  /** The shown session, or the one loading in the main area (its list item is known): the panels and the phone pane tabs hang off it. */
  const hosted = $derived(shown ?? (loadingMain ? active : undefined));
  /** Something fills the main area: a session (or its skeleton), or a pane tab (even while its owner loads). */
  const mainShown = $derived(!!shown || !!paneRef || loadingMain);

  const cwdOfOwner = (o: string) => sessionOf(o)?.cwd;
  const ownerTitle = (o: string) => displayTitle(app.conn.list.find((s) => s.id === o)?.title || app.conn.titles[o] || "Untitled");
  /** A closed or Undo-restored tab can come back: its session is listed, and a pane tab's kind still has the main area as its home. */
  const existsTab = (id: string) => id === NEW_TAB || isStandalone(id) || (app.conn.list.some((s) => s.id === ownerOf(id)) && (!kindOf(id) || isItem(id) || !!app.popup || areaOf(loadLayout(), kindOf(id) as PaneId) === "main"));

  /** Performs an effect of the workspace layout (the store commits its state first, so this reads the new one through `store.get()`). */
  function performLayout(e: WorkspaceEffect) {
    const follows = app.conn.follows;
    if (e.type === "show") void follows.show(e.id, e.explicit ? { addProject: !follows.views()[e.id] || !app.conn.list.some((x) => x.id === e.id) } : undefined);
    else if (e.type === "ensure") follows.ensure(e.id);
    else if (e.type === "background") void follows.background(e.id);
    else if (e.type === "drop") follows.drop(e.id);
    else if (e.type === "url") app.popup ? undefined : e.push ? history.pushState(null, "", e.hash!) : history.replaceState(null, "", e.hash ?? location.pathname + location.search);
    else if (e.type === "tabOpened") requestAnimationFrame(() => app.alerts.tabOpened());
    else if (e.type === "revealDock") (e.area === "side" && (app.panels.bottomMax = false), app.panels.openArea(e.area));
    else app.conn.error = t("app.main.sessionGone");
  }

  /** The UI part of an open: the error line clears and the phone drawer closes (the Focus page starts without a selected request). */
  function openUi(id: string | undefined) {
    app.conn.error = undefined;
    app.ui.drawer = false;
    if (id === FOCUS_TAB && store.get().active !== FOCUS_TAB) app.alerts.focusSel = undefined;
  }
  /** After a layout step that may have opened another tab (a close, an Undo, a dock): the same UI part as an open. */
  function afterOpen(before: string | undefined) {
    if (store.get().active !== before) {
      app.conn.error = undefined;
      app.ui.drawer = false;
    }
  }
  /** Opens or focuses a tab; `undefined` shows no tab. Only a session tab goes into the URL hash. The layout rules (docks, split, hash, subscribe) are the workspace layout's. */
  function open(id: string | undefined, keepHash = false) {
    // The session shows in a Popup window already: that window comes forward, never a second copy (GH-1243).
    if (isSession(id) && app.popups.isPopped(id)) return void app.popups.focus(id);
    openUi(id);
    // A session outside the open workspace opens in one that has it.
    if (id && app.workspaces.reach(id)) return;
    store.dispatch({ type: "open", id, fromUrl: keepHash });
  }

  /** The tab of session `from` shows session `to` instead, in its place; the active one opens it, its prompt box keeps the focus. */
  function follow(from: string, to: string) {
    if (store.get().tabs.includes(from)) {
      const old = app.conn.infos[from] ?? app.conn.list.find((x) => x.id === from);
      if (!app.conn.infos[to] && old) {
        const { cwd, state, model, permissionMode, effort, agent, permissionModes, capabilities } = old;
        app.conn.infos = { ...app.conn.infos, [to]: { id: to, cwd, state, model, permissionMode, effort, ...(agent !== undefined && { agent }), permissionModes, capabilities } };
      }
      // The daemon titles an unprompted heir "New session" (the tab shows that, not "Untitled", until the list or the reply).
      if (!app.conn.titles[to]) app.conn.titles = { ...app.conn.titles, [to]: "New session" };
    }
    app.send.flushClearQueue(from, to);
    const isShown = hashId() === from;
    if (isShown && document.activeElement && document.activeElement === shownPrompt()) refocus = to;
    // The layout moves the tab key, pin, place, dock and split slot to `to`; the shown tab opens it.
    if (isShown) openUi(to);
    // Its key goes to `to`: a hidden pane kept under the old id would take the same key.
    if (store.get().tabs.includes(from)) unkeep((x) => x === from);
    store.dispatch({ type: "heir", from, to });
    app.workspaces.edit((m) => m.renameTab(from, to));
  }

  /** Opens the subagent view of `id` in the active session tab, or its session view; a history entry each, so browser Back returns. */
  async function openRun(sessionId: string, id?: string) {
    // A run that is only known from the agent map (its turn is not loaded): load back to its turn first, so its children are there.
    const v = app.conn.follows.views()[sessionId];
    if (id && v && !v.parts.has(id) && partOf(v, id)) await app.conn.follows.loadOlder(sessionId, { until: id });
    store.dispatch({ type: "showRun", session: sessionId, run: id });
  }

  function closeTabs(gone: Set<string>) {
    if (!gone.size) return;
    if (gone.has(ownerOf(hashTab() ?? ""))) openUi(undefined);
    unkeep((id) => gone.has(ownerOf(id)));
    store.dispatch({ type: "dropOwners", owners: [...gone] });
    app.workspaces.edit((m) => m.forgetOwners(gone));
  }

  /** Closes the tab; the session stays in the sidebar. A live session is followed in the background only (its CLI closes after the idle time), any other is unsubscribed. */
  // The layout reads its own latest state: a close can run from a timer of an earlier render (a swipe's slide-out), after another close.
  function close(id: string): boolean | void {
    app.docks.forgetCtl(id);
    if (kindOf(id) === "file") {
      if (!app.tabs.askDirtyFiles([id]).length) return false;
      if (app.panels.editors.get().tabs[pathOf(id)!]?.item) app.panels.editors.discard([pathOf(id)!]);
    }
    const before = store.get().active;
    unkeep((x) => x === id);
    store.dispatch({ type: "close", id });
    afterOpen(before);
  }

  function focusShownPrompt(id = activeId) {
    if (id !== NEW_TAB) app.panels.showSession();
    else app.panels.bottomMax = false;
    // After the render: only the shown tab's prompt box has a layout box; in a split only the active split's (never the other one's).
    // A session that just opened (Reopen closed tab, Go to tab N after a reload) has its prompt box once its view loaded: wait for it, up to 1 s.
    raf(() => {
      const el = id === NEW_TAB ? app.send.newPrompt : shownPrompt();
      if (el) return void el.focus();
      return false;
    }, 60);
  }

  // A tab switch or route change mid-flight: the ghost must not fly over another view. Not the first prompt's own hand-off (its session already holds the pending prompt).
  watch(
    () => activeId,
    () => {
      if (!app.send.optimistic[activeId ?? ""]?.length) cancelFlight();
    },
  );
  // A subagent view opened by URL or Back/Forward whose run is only known from aux: load back to its turn once.
  watch(
    () => [lay.run, activeId, app.conn.views, app.conn.olderLoading],
    () => {
      if (!lay.run || !activeId || app.conn.olderLoading[activeId]) return;
      app.conn.follows.revealRun(activeId, lay.run);
    },
  );
  // Browser Back / Forward between session and subagent views.
  $effect(() => {
    const onPop = () => {
      const tab = hashTab();
      const hash = location.hash;
      const run = runFromHash(hash);
      if (tab) {
        openUi(tab);
        // A link to a session: it opens at the bottom, also when its tab is open and scrolled up (like a notification click).
        bumpScroll(tab);
        // The switch replaced the hash: a subagent view comes back with it.
        if (app.workspaces.reach(tab)) history.replaceState(null, "", hash);
      }
      store.dispatch({ type: "url", tab, run });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  });
  // A tab that followed a /clear typed in the prompt box: the box gets the focus once the session shows (after its subscribe).
  watch(
    () => shown?.id,
    () => {
      if (!shown || refocus !== shown.id) return;
      refocus = undefined;
      raf(() => void shownPrompt()?.focus());
    },
  );

  function bumpScroll(id: string) {
    scrollKeys = { ...scrollKeys, [id]: (scrollKeys[id] ?? 0) + 1 };
  }

  return {
    store,
    get lay() {
      return lay;
    },
    get lg() {
      return lgRune.current;
    },
    get tabs() {
      return tabs;
    },
    get pinned() {
      return pinned;
    },
    get pinnedSet() {
      return pinnedSet;
    },
    get activeId() {
      return activeId;
    },
    get run() {
      return lay.run;
    },
    get split() {
      return lay.split;
    },
    get docked() {
      return lay.docked;
    },
    get dockSel() {
      return lay.dockSel;
    },
    get dockRun() {
      return lay.dockRun;
    },
    get tabKeys() {
      return lay.tabKeys;
    },
    get heirOf() {
      return lay.heirOf;
    },
    get closedTabs() {
      return lay.closed;
    },
    get strip() {
      return strip;
    },
    get openTabIds() {
      return openTabIds;
    },
    get paneRef() {
      return paneRef;
    },
    get currentId() {
      return currentId;
    },
    get phase() {
      return phase;
    },
    get justFinished() {
      return justFinished.current;
    },
    get active() {
      return active;
    },
    get view() {
      return view;
    },
    get shown() {
      return shown;
    },
    get hosted() {
      return hosted;
    },
    get loadingMain() {
      return loadingMain;
    },
    get mainShown() {
      return mainShown;
    },
    get heirViews() {
      return heirViews;
    },
    get scrollKeys() {
      return scrollKeys;
    },
    set scrollKeys(v) {
      scrollKeys = v;
    },
    bumpScroll,
    get refocus() {
      return refocus;
    },
    set refocus(v) {
      refocus = v;
    },
    open,
    openUi,
    afterOpen,
    close,
    closeTabs,
    get kept() {
      return kept;
    },
    keep,
    unkeep,
    follow,
    openRun,
    sessionOf,
    cwdOfOwner,
    ownerTitle,
    isCoordinator: (id) => !!app.conn.list.find((s) => s.id === id)?.coordinator,
    viewOf,
    loadingTab,
    existsTab,
    focusShownPrompt,
  };
}
