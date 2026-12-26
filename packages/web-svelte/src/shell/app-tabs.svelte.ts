// Tabs slice: grouping, close variants, Undo, Clean up tabs, auto-close, unread marks, tab menu commands, Reopen closed tab
// (App.tsx 378-384, 394, 503-521, 541-542, 571-572, 618-623, 1347-1551, 1753-1805, 2196-2200, 2238, 2252-2269, 3570-3578, 4093-4118).
import { engineOf, LOCAL_SIDE } from "@claude-ui/protocol";
import { draftKeys, NEW_TAB_DRAFT } from "@web/drafts.ts";
import { isDirty } from "@web/files.ts";
import { followed } from "@web/follow.ts";
import { titleLoading } from "@web/optimistic.ts";
import { baseName, relPath } from "@web/paths.ts";
import { PER_CWD, isPaneRef, isStandalone, kindOf, ownerOf, paneTabTitle, partIdOf, pathOf } from "@web/pane-ref.ts";
import { externalHow, isExternalId } from "@web/open-external-menu.ts";
import { count, offer } from "@web/recommendations.ts";
import { displayTitle, loadSidebarView, VIEW_EVENT, worktreeName, type MergeContext } from "@web/sessions.ts";
import { sameSet } from "@web/stable.ts";
import { tabState } from "@web/store.ts";
import { autoCloseDue, autoCloseTargets, cleanupMenu as buildCleanupMenu, cleanupTargets, loadAutoClose, saveAutoClose, type AutoClose, type CleanupContext, type CleanupRule, type TabFacts } from "@web/tab-cleanup.ts";
import { loadTabCompact, loadTabGrouping, saveTabCompact, saveTabGrouping, tabGroup, type TabGrouping } from "@web/tab-grouping.ts";
import type { TabCommand } from "@web/tab-menu.ts";
import { loadUsed, pruneUsed, saveUsed, seedUsed, stampUsed } from "@web/tab-used.ts";
import { NEW_TAB, isAssistantCwd, isHidden, keysFinal as tabKeysFinal, closeTargets, projectName } from "@web/tabs.ts";
import { artifactTitle } from "@web/tools.ts";
import { isUnread, loadSeen, loadShownActivity, pruneShownActivity, saveSeen, saveShownActivity, seenNow, tabUnread, type Seen } from "@web/unread.ts";
import { reopenable, stripOf } from "@web/workspace-layout.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { PaneId } from "@web/layout.ts";
import type { App, TabsSlice } from "./app-types.ts";
import { sticky, stable, watch } from "./runes.svelte.ts";
import { groupedTabs } from "@/chrome/tabs-bar.svelte.ts";

type UndoPart = { entries: { id: string; at: number }[]; wasActive?: string; onUndo?: () => void };

export function createTabs(app: App): TabsSlice {
  let grouping = $state.raw<TabGrouping>(loadTabGrouping());
  let compact = $state.raw(loadTabCompact());
  // Clean up tabs (GH-378): when each tab was last shown (per browser) and the auto-close setting.
  let autoClose = $state.raw<AutoClose>(loadAutoClose());
  let used = $state.raw(loadUsed());
  let seen = $state.raw<Record<string, Seen>>(loadSeen());
  let shownActivity = $state.raw(loadShownActivity());
  // The sidebar's merge setting (GH-1051): the tab strip groups by merged project (same repository across Sides) while it is on.
  let mergeOn = $state.raw(loadSidebarView().merge);
  let revealSeq = $state.raw(0);
  let closingGroup = $state.raw<{ ids: string[]; name: string }>();
  const lastClosing = sticky(() => closingGroup);
  /** The Undo toast of the last cleanup close: a following close while it shows joins it (one toast, Undo restores every set). */
  let undoToast: { key: number; parts: UndoPart[] } | undefined;
  /** The toast that offers Undo of the last tab close. */
  let undoKey: number | undefined;

  $effect(() => {
    const sync = () => (mergeOn = loadSidebarView().merge);
    window.addEventListener(VIEW_EVENT, sync);
    return () => window.removeEventListener(VIEW_EVENT, sync);
  });

  const tabMerge = $derived<MergeContext | undefined>(mergeOn ? { origins: app.conn.origins, sideOf: (cwd) => app.conn.sideState.of(cwd)?.id ?? LOCAL_SIDE, sideOrder: app.conn.sides?.map((x) => x.id) ?? [], worktrees: app.conn.worktrees } : undefined);

  const groupOfTab = (id: string) => (id === NEW_TAB ? "" : tabGroup(app.ws.sessionOf(ownerOf(id))?.cwd, grouping, app.conn.worktrees, tabMerge).key);
  const hidden = (id: string) => isHidden(id, app.conn.enginesOf());
  // The stored list stays grouped by the Tab grouping setting (also once the session cwds arrive), so close, next/previous tab and moves all use the order the strip draws.
  // Regrouped only once every tab's key is final: on partial keys the unknown tabs gather in one group and the damaged order is stored (GH-196).
  const keysFinal = $derived(tabKeysFinal(app.ws.tabs, app.conn.listShown, (id) => !!app.ws.sessionOf(id) || hidden(id), app.conn.failedTabs));
  groupedTabs(
    () => app.ws.tabs,
    (tabs) => void app.ws.store.dispatch({ type: "reorder", tabs }),
    groupOfTab,
    () => keysFinal,
    () => app.ws.pinnedSet,
  );

  // GH-378: a view of another daemon run than the seen mark, and a tab of a session not loaded in this run (no view), also count output after the lastActivity this browser last showed.
  // Content-stable: the sidebar rows and tabs re-render when a mark changes, not when an event leaves the marks as they were.
  const unread = stable(() => new Set(app.conn.list.filter((s) => (app.conn.views[s.id] || (!followed(s) && app.ws.tabs.includes(s.id)) || s.id === app.bubble?.target) && tabUnread(app.conn.views[s.id], seen[s.id], s.lastActivity, shownActivity[s.id]) === true).map((s) => s.id)), sameSet);

  const changeGrouping = (g: TabGrouping) => {
    grouping = g;
    saveTabGrouping(g);
  };
  const changeCompact = (on: boolean) => {
    compact = on;
    saveTabCompact(on);
  };
  const changeAutoClose = (v: AutoClose) => {
    autoClose = v;
    saveAutoClose(v);
  };

  // Every session on screen (both splits) counts as seen.
  // The Assistant bubble's overlay shows its session too (docs/spec.md "Assistant: bubble").
  const onScreenIds = () => [...app.split.visibleIds, app.bubble?.shownId];
  const seenKey = $derived(onScreenIds().map((id) => `${id}:${id ? app.conn.views[id]?.lastSeq : ""}`).join());
  watch(
    () => [app.ui.focused, seenKey],
    () => {
      if (!app.ui.focused) return;
      let next = seen;
      for (const id of onScreenIds()) {
        const v = id ? app.conn.views[id] : undefined;
        if (id && v && isUnread(v, next[id])) next = { ...next, [id]: seenNow(v) };
      }
      if (next === seen) return;
      seen = next;
      saveSeen(next);
    },
  );
  // Clean up tabs (GH-378): the list's lastActivity each session on screen had, for its unread state once the daemon no longer holds it.
  const lastActivityOf = (id: string | undefined) => (id && app.conn.views[id] ? app.conn.list.find((s) => s.id === id)?.lastActivity : undefined);
  const shownKey = $derived(onScreenIds().map((id) => `${id}:${lastActivityOf(id)}`).join());
  watch(
    () => [app.ui.focused, shownKey],
    () => {
      if (!app.ui.focused) return;
      let next = shownActivity;
      for (const id of onScreenIds()) {
        const at = lastActivityOf(id);
        if (id && at !== undefined && (next[id] ?? -Infinity) < at) next = { ...next, [id]: at };
      }
      if (next === shownActivity) return;
      shownActivity = next;
      saveShownActivity(next);
    },
  );

  // Clean up tabs (GH-378): stamp the tab that was shown and the one that is shown now; a tab without a stamp starts now; closed tabs keep theirs for Undo and Reopen.
  let prevActive = app.ws.activeId;
  watch(
    () => app.ws.activeId,
    () => {
      const active = app.ws.activeId;
      used = stampUsed(used, [prevActive, active], Date.now());
      prevActive = active;
    },
  );
  watch(
    () => [app.ws.tabs, app.ws.closedTabs],
    () => {
      // Tabs of the other workspaces keep their stamps too.
      const all = [{ tabs: app.ws.tabs, closed: app.ws.closedTabs }, ...app.workspaces.saved()];
      const keep = new Set([...all.flatMap((s) => [...s.tabs, ...s.closed.map((c) => c.id)]), ...(app.bubble?.target ? [app.bubble.target] : [])]);
      used = pruneUsed(seedUsed(used, app.ws.tabs, Date.now()), keep);
      shownActivity = pruneShownActivity(shownActivity, keep);
    },
  );
  watch(
    () => used,
    () => saveUsed(used),
  );
  $effect(() => {
    const onVis = () => document.visibilityState === "visible" && (used = stampUsed(used, [app.ws.store.get().active], Date.now()));
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  });

  // ---- names

  const ownerTitle = (o: string) => app.ws.ownerTitle(o);
  /** A pane tab's title: Files and Git graph name the owner's folder ("demo", "demo · feature"), Plan the owner's title. */
  const paneTitle = (ref: string) => {
    const k = kindOf(ref)!;
    if (k === "file") return baseName(pathOf(ref)!);
    if (k === "artifact") {
      const part = app.conn.views[ownerOf(ref)]?.parts.get(partIdOf(ref)!);
      return (part?.type === "tool_call" && artifactTitle(part)) || app.paneTab.artTitles?.[ref] || t("app.paneKind.artifact");
    }
    const c = PER_CWD.includes(k) ? app.ws.cwdOfOwner(ownerOf(ref)) : undefined;
    return paneTabTitle(k, c ? (worktreeName(c, app.conn.worktrees) ?? projectName(c)) : ownerTitle(ownerOf(ref)));
  };
  /** What a tab is called in toasts. */
  const tabLabel = (id: string) => (isPaneRef(id) ? paneTitle(id) : ownerTitle(id));

  /** What the tabs bar draws for tab `id`. */
  function tabInfo(id: string) {
    const s = app.ws.sessionOf(ownerOf(id));
    if (id === NEW_TAB) return { title: isAssistantCwd(app.send.draftProject) ? t("assistant.name") : t("app.main.newSession"), unread: false, titleLoading: !!app.send.optimistic[NEW_TAB]?.length };
    const g = tabGroup(s?.cwd, grouping, app.conn.worktrees, tabMerge);
    const groupInfo = keysFinal ? { group: g.key, groupLabel: g.label || undefined, groupSub: g.sub, groupColor: g.color || undefined, groupSides: g.multiSide } : { group: "" };
    const pk = kindOf(id);
    const editorTabs = app.panels.editors.get().tabs;
    // A pane tab: the owner's project and group, no session state of its own.
    if (pk === "file" && isStandalone(id)) {
      const tab = editorTabs[pathOf(id)!];
      return { title: paneTitle(id) + (tab && isDirty(tab) ? " ●" : ""), kind: pk, path: pathOf(id), standalone: true, group: "", unread: false, transcript: false };
    }
    if (pk === "file") {
      const tab = editorTabs[pathOf(id)!];
      return { title: paneTitle(id) + (tab && isDirty(tab) ? " ●" : ""), kind: pk, path: pathOf(id), cwd: s?.cwd, ...groupInfo, worktree: s?.cwd ? worktreeName(s.cwd, app.conn.worktrees) : undefined, unread: false, transcript: false };
    }
    if (pk) return { title: paneTitle(id), kind: pk, cwd: s?.cwd, ...groupInfo, worktree: s?.cwd ? worktreeName(s.cwd, app.conn.worktrees) : undefined, unread: false, transcript: false };
    const item = app.conn.list.find((l) => l.id === id);
    const raw = item?.title || app.conn.titles[id] || "Untitled";
    return { title: displayTitle(raw), titleLoading: titleLoading(raw, app.send.prompted.has(id)), cwd: s?.cwd, ...groupInfo, engine: engineOf(s ?? {}), worktree: s?.cwd ? worktreeName(s.cwd, app.conn.worktrees) : undefined, state: tabState(app.conn.views[id]) ?? s?.state, unread: unread.current.has(id), archived: item?.archived, transcript: item?.transcript, compactGate: app.asides.compactGateFor(id, item?.state) };
  }

  // ---- close

  /** File tabs (GH-399) with unsaved edits ask once for all of `ids`; Cancel keeps those tabs. Returns the ids that may close. */
  const dirtyFiles = (ids: string[]) =>
    ids.filter((id) => {
      const tab = kindOf(id) === "file" ? app.panels.editors.get().tabs[pathOf(id)!] : undefined;
      return !!tab && isDirty(tab);
    });
  const dirtyFileCount = (ids: string[]) => dirtyFiles(ids).length;
  function askDirtyFiles(ids: string[]): string[] {
    const dirty = dirtyFiles(ids);
    if (!dirty.length) return ids;
    const text = dirty.length === 1 ? t("app.main.discardOne", { name: baseName(pathOf(dirty[0]!)!) }) : t("app.main.discardMany", { count: dirty.length });
    return confirm(text) ? ids : ids.filter((id) => !dirty.includes(id));
  }

  /** A close from the phone switcher (swipe or Delete on a row): the toast offers Undo for that exact tab; the New session tab has nothing to reopen. */
  function closeFromList(id: string) {
    const title = tabLabel(id);
    const wasActive = app.ws.store.get().active === id;
    if (app.ws.close(id) === false) return;
    if (id === NEW_TAB) return;
    app.ui.setToast({
      message: t("app.main.closed", { title }),
      action: {
        label: t("app.main.undo"),
        onClick: () => {
          if (!app.ws.existsTab(id)) return;
          // Back in place; it becomes the shown tab only if it was the one shown when swiped away. A tab that was not shown is held again like any open tab.
          if (wasActive) app.ws.openUi(id);
          app.ws.store.dispatch({ type: "restore", id, show: wasActive });
        },
      },
    });
    undoKey = app.ui.toastKey;
  }

  /** Closes the tabs of a group in one step; each lands on the closed stack in strip order, so Reopen closed tab brings the last one back first. Returns what closed, with the old indexes. */
  function closeGroup(ids: string[], asked = false) {
    if (!asked) ids = askDirtyFiles(ids);
    const editors = app.panels.editors;
    editors.discard(ids.flatMap((id) => (kindOf(id) === "file" && editors.get().tabs[pathOf(id)!]?.item ? [pathOf(id)!] : [])));
    const before = app.ws.store.get().active;
    app.ws.unkeep((x) => ids.includes(x));
    const { closed } = app.ws.store.dispatch({ type: "closeMany", ids });
    app.ws.afterOpen(before);
    return closed!;
  }

  /** Close group (chip menu, middle click, Delete on the chip, the command): a group of 2 or more tabs asks first, a single tab closes at once. */
  function requestCloseGroup(key: string, ids: string[]) {
    const own = ids.filter((id) => id !== NEW_TAB && app.ws.strip.includes(id) && !app.ws.pinnedSet.has(id));
    if (own.length < 2) return void closeGroup(own);
    const g = tabGroup(app.ws.sessionOf(own[0]!)?.cwd, grouping, app.conn.worktrees, tabMerge);
    closingGroup = { ids: own, name: `${g.label || projectName(key)}${g.sub ? ` (${g.sub})` : ""}` };
  }

  /** Close others / to the right / all / other groups (GH-359): no question (the sessions keep running), one toast with Undo for all of them. */
  function closeSeveral(ids: string[], message?: (n: number, title: string | undefined) => string, onUndo?: () => void) {
    ids = askDirtyFiles(ids).filter((id) => app.ws.store.get().tabs.includes(id));
    if (!ids.length) return;
    const wasActive = app.ws.store.get().active;
    const one = ids.length === 1 ? ids[0] : undefined;
    const title = one && (one === NEW_TAB ? t("app.main.newSession") : tabLabel(one));
    const entries = closeGroup(ids, true);
    // A toast still showing with its Undo (an earlier cleanup close) is not replaced: one toast, Undo restores both sets.
    const prev = undoToast;
    const joined = prev && app.ui.toast?.key === prev.key && app.ui.toast.action ? prev.parts : [];
    const parts = [...joined, { entries, wasActive, onUndo }];
    const total = parts.reduce((n, p) => n + p.entries.length, 0);
    app.ui.setToast({
      message: joined.length ? t("app.main.closedTabs", { count: total }) : message ? message(entries.length, title) : one ? t("app.main.closed", { title: title ?? "" }) : t("app.main.closedTabs", { count: entries.length }),
      action: {
        label: t("app.main.undo"),
        onClick: () => {
          // A cleanup during the toast's exit must not join a set that is back already.
          if (undoToast?.parts === parts) undoToast = undefined;
          // A layout change (Plan back in the main area) first, so the restored pane tabs find their home.
          for (const p of parts) p.onUndo?.();
          const before = app.ws.store.get().active;
          // Latest set first, each on the list the previous step produced; the tab that was shown comes back shown, the others are held again like any open tab.
          const { restored } = app.ws.store.dispatch({ type: "undoClose", parts: parts.map((p) => ({ entries: p.entries, wasActive: p.wasActive })) });
          // Undo counts as use: the restored tabs must not be auto-closed again at once.
          used = stampUsed(used, restored!, Date.now());
          app.ws.afterOpen(before);
        },
      },
    });
    undoToast = { key: (undoKey = app.ui.toastKey), parts };
  }

  // ---- Clean up tabs

  /** Clean up tabs (GH-378): what the rules know about each open tab, read at call time, so a click acts on the current state. */
  function tabFacts(): TabFacts[] {
    const drafts = draftKeys();
    const follows = app.conn.follows;
    // Another window of this browser may have shown a tab since: the newer stamp counts.
    const stored = loadUsed();
    const usedAt = (id: string) => Math.max(used[id] ?? 0, stored[id] ?? 0) || undefined;
    const shown = loadShownActivity();
    const shownAt = (id: string) => ((shownActivity[id] ?? shown[id]) === undefined ? undefined : Math.max(shownActivity[id] ?? 0, shown[id] ?? 0));
    const editors = app.panels.editors;
    // GH-401: the strip only; a docked session is no target of Clean up tabs or the auto-close.
    return stripOf(app.ws.store.get()).map((id): TabFacts => {
      if (id === NEW_TAB) return { id, unread: false, draft: drafts.has(NEW_TAB_DRAFT), listed: true, archived: false, worker: false, transcript: false, busy: false, lastUsed: usedAt(id) };
      // A pane tab: no state of its own, so "idle" and "finished" never close it; an archived or deleted owner and the unused rules do.
      if (isPaneRef(id)) {
        const owner = app.conn.list.find((s) => s.id === ownerOf(id));
        // A file tab with unsaved edits is a draft: no rule closes it (GH-399).
        const fileTab = kindOf(id) === "file" ? editors.get().tabs[pathOf(id)!] : undefined;
        return { id, unread: false, draft: !!fileTab && isDirty(fileTab), listed: !!owner || isStandalone(id) || hidden(ownerOf(id)), archived: !!owner?.archived, worker: false, transcript: false, busy: false, loading: !follows.listFresh(), lastUsed: usedAt(id) };
      }
      const item = app.conn.list.find((s) => s.id === id);
      const v = follows.views()[id];
      // A view not replayed yet reads idle: the list state (running, needs input) still protects the tab.
      const busyList = item?.state === "running" || item?.state === "needs_input";
      // Not loaded in this daemon run: no queue, continue, request or attention seq exists; unread comes from the list's lastActivity.
      // A restored session that is idle and not live is not followed either: no view, same facts as a closed one.
      const closed = !v && !!item && !followed(item);
      // A failed subscribe: no view, or one that may be of an earlier daemon run.
      const failed = app.conn.failedTabs.has(id);
      // Disconnected or resubscribing: the view may be of an earlier daemon run, the new one is on its way.
      const stale = !!v && (app.conn.status !== "connected" || follows.resyncing(id));
      const read = item && (v || closed) ? tabUnread(v, seen[id], item.lastActivity, shownAt(id)) : undefined;
      return { id, state: busyList ? item.state : (tabState(v) ?? item?.state), loading: !follows.listFresh() || (!!item && !failed && (stale || (!v && !closed))), unknown: failed || (!!item && (!!v || closed) && read === undefined), unread: unread.current.has(id) || read === true, draft: drafts.has(id), listed: !!item || hidden(id), archived: !!item?.archived, worker: !!item?.coordinatorId, transcript: !!item?.transcript, busy: !!v?.queue?.items.length || v?.continueAt !== undefined, lastUsed: usedAt(id) };
    });
  }
  const cleanupCtx = (): CleanupContext => {
    const lay = app.ws.store.get();
    return { activeId: lay.active, shown: app.split.splitOn && lay.split ? new Set(lay.split.ids) : undefined, pinned: new Set(lay.pinned), listLoaded: app.conn.listLoaded, now: Date.now() };
  };
  /** Runs one cleanup rule over the strip, or over `scope` (Clean up group); safety is re-checked now, not taken from the menu's counts. */
  function cleanUp(rule: CleanupRule, scope?: string[]) {
    const ids = cleanupTargets(rule, tabFacts(), cleanupCtx(), scope && new Set(scope));
    if (!ids.length) return app.ui.setToast(t("app.main.noTabsToClose"));
    closeSeveral(ids);
    offer("autoClose", { autoClose, n: count("cleanups") }, () => changeAutoClose("1d"));
  }
  const cleanupInfo = (scope?: string[]) => buildCleanupMenu(tabFacts(), cleanupCtx(), scope && new Set(scope));

  // Auto-close idle tabs (GH-378): only while the page shows, connected, with the list and group keys final; the 60 s tick is cheap, autoCloseDue lets one run through per 15 minutes.
  let autoRan: number | undefined;
  const autoRun = () => {
    if (autoClose === "off" || document.visibilityState !== "visible" || !autoCloseDue(Date.now(), autoRan)) return;
    const facts = tabFacts();
    // React ran this after a render that held the replies of the tabs' subscribes too. Here the list reply comes first: while a tab still loads, this pass does not use up the 15 minutes; the next view that arrives runs it again.
    if (!facts.some((f) => f.loading)) autoRan = Date.now();
    const ids = autoCloseTargets(facts, cleanupCtx(), autoClose);
    if (ids.length) closeSeveral(ids, (n, title) => (n === 1 ? t("app.main.autoClosedOne", { title: title ?? "" }) : t("app.main.autoClosedMany", { count: n })));
  };
  watch(
    () => [autoClose, app.conn.status, app.conn.listLoaded, keysFinal, Object.keys(app.conn.views).length],
    () => {
      if (autoClose === "off" || app.conn.status !== "connected" || !app.conn.listLoaded || !keysFinal) return;
      autoRun();
      const timer = setInterval(autoRun, 60_000);
      document.addEventListener("visibilitychange", autoRun);
      return () => (clearInterval(timer), document.removeEventListener("visibilitychange", autoRun));
    },
  );

  // ---- tab menu

  /** Pin or unpin a session tab: it moves to the end of its group's pinned block, or right after the block. */
  function togglePin(id: string) {
    app.ws.store.dispatch({ type: "pin", id, on: !app.ws.store.get().pinned.includes(id) });
  }

  /** Reveal in sidebar: shows the tab's session, shows the sidebar (the drawer below md), then the sidebar runs Select active session with focus. */
  function revealTab(id: string) {
    if (id !== app.ws.store.get().active) app.ws.open(id);
    if (app.ui.wide(768)) app.ui.sidebar = true;
    else app.ui.drawer = true;
    revealSeq++;
  }

  /** Tab menu commands (GH-359) of tab `id`. */
  function tabCommand(id: string, c: TabCommand) {
    const kind = c === "closeOthers" ? "others" : c === "closeRight" ? "right" : c === "closeAll" ? "all" : undefined;
    if (kind) {
      const lay = app.ws.store.get();
      const targets = closeTargets(stripOf(lay), app.ws.pinnedSet, id, kind);
      const activeGone = !!lay.active && targets.includes(lay.active);
      closeSeveral(targets);
      // Close others keeps the clicked tab: it takes over (VS Code), not a pinned neighbour.
      if (kind === "others" && activeGone) app.ws.open(id);
    } else if (c === "pin" || c === "unpin") togglePin(id);
    else if (c === "reopen") reopenClosed();
    else if (c === "copyId") app.ui.copyText(id, "session ID");
    else if (c === "copyCwd") app.ui.copyText(app.ws.sessionOf(id)?.cwd, "cwd path");
    else if (c === "reveal") revealTab(id);
    else if (c === "splitRight" || c === "splitDown") app.split.splitTab(id, c === "splitRight" ? "row" : "col");
    else if (c === "moveSide" || c === "moveBottom") isPaneRef(id) ? app.docks.move(kindOf(id) as PaneId, c === "moveSide" ? "side" : "bottom") : app.docks.dockSession(id, c === "moveSide" ? "side" : "bottom");
    else if (c === "popup") app.popups.open(id);
    else if (c === "moveToFiles") app.paneTab.moveToFiles(id);
    else if (c === "moveToArtifacts") app.paneTab.moveToArtifacts(id);
    else if (c === "revealInFiles") app.paneTab.revealInFiles(id);
    else if (c === "copyPath") (count("copyPath"), app.ui.copyText(pathOf(id), "path"));
    else if (c === "copyRel") app.ui.copyText(pathOf(id) && relPath(pathOf(id)!, app.ws.cwdOfOwner(ownerOf(id)) ?? ""), "relative path");
    else if (isExternalId(c)) app.panels.openExternal?.run(pathOf(id) ?? "", externalHow(c), app.ws.cwdOfOwner(ownerOf(id)) ?? "");
    else if (c === "goToSession") (app.ws.open(ownerOf(id)), app.ws.focusShownPrompt(ownerOf(id)));
  }

  /** Reopen closed tab (palette, tab menu): the newest closed session that still exists, back in its place. */
  function reopenClosed() {
    const before = app.ws.store.get().active;
    const { reopened: id } = app.ws.store.dispatch({ type: "reopen" });
    if (!id) return;
    app.ws.afterOpen(before);
    if (isPaneRef(id)) app.paneTab.focusTabOf(id);
    else app.ws.focusShownPrompt(id);
  }
  const reopen = $derived(reopenable(app.ws.lay, app.ws.existsTab));

  return {
    get grouping() {
      return grouping;
    },
    set grouping(v) {
      changeGrouping(v);
    },
    get compact() {
      return compact;
    },
    set compact(v) {
      changeCompact(v);
    },
    get autoClose() {
      return autoClose;
    },
    set autoClose(v) {
      changeAutoClose(v);
    },
    get mergeOn() {
      return mergeOn;
    },
    get tabMerge() {
      return tabMerge;
    },
    get keysFinal() {
      return keysFinal;
    },
    get seen() {
      return seen;
    },
    get unread() {
      return unread.current;
    },
    get used() {
      return used;
    },
    get revealSeq() {
      return revealSeq;
    },
    set revealSeq(v) {
      revealSeq = v;
    },
    groupOfTab,
    tabInfo,
    paneTitle,
    tabLabel,
    closeFromList,
    /** Takes the tab Undo off the screen (a switch of workspace); other messages stay. */
    closeUndo() {
      if (app.ui.toast && app.ui.toast.key === undoKey) app.ui.closeToast();
    },
    closeGroup,
    closeSeveral,
    requestCloseGroup,
    get closingGroup() {
      return closingGroup;
    },
    set closingGroup(v) {
      closingGroup = v;
    },
    get lastClosingGroup() {
      return lastClosing.current ?? { ids: [], name: "" };
    },
    dirtyFileCount,
    askDirtyFiles,
    tabFacts,
    cleanUp,
    cleanupInfo,
    tabCommand,
    togglePin,
    revealTab,
    reopenClosed,
    get reopen() {
      return reopen;
    },
  };
}
