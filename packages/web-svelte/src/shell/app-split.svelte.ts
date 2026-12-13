// Split view slice: the session area's size, whether a split fits and shows, its drawn ratio, the per-split props, the drop of a dragged tab
// (App.tsx 707-714 (visibleIds), 1286-1310, 2285-2345 (splitDrop, areaRef, drawnRatio, splitShown, partner ensure, onScreen, splitProps), 3522-3528).
import { isPaneRef, kindOf } from "@web/pane-ref.ts";
import { CARD } from "@web/app-layout.ts";
import { SPLIT_MIN_H, SPLIT_MIN_W, isSession, ratioFor, splitContent, splitShowable, dropRefusal, type Split, type SplitDir } from "@web/split.ts";
import { stripOf } from "@web/workspace-layout.ts";
import { mainDrop } from "@web/pane-drop.ts";
import { splitDrop } from "@/lib/runes/split-drop.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import { raf, watch } from "./runes.svelte.ts";
import type { App, SplitSlice } from "./app-types.ts";

export function createSplit(app: App): SplitSlice {
  // The session area's size: two splits need room for both minimum sizes, else the active one shows alone (the split returns with the space).
  let area = $state.raw<{ w: number; h: number }>();
  let areaEl = $state<HTMLElement | null>(null);
  const split = () => app.ws.split;
  const fitsOf = (sp: Split) => !area || !area.w || (sp.dir === "row" ? area.w >= 2 * SPLIT_MIN_W + 8 : area.h >= 2 * SPLIT_MIN_H + 8);
  const splitFits = $derived(!split() || fitsOf(split()!));
  const inActive = () => !!split() && split()!.ids.includes(app.ws.activeId!);
  /** Wide with a split, but no room for both: the active split shows alone, with a hint. */
  const splitCramped = $derived(app.ws.lg && inActive() && !splitFits);
  /** Wide, roomy enough, a split exists and a session or a pane in it shows (the New session tab, Focus page and Git graph suspend it). */
  const splitOn = $derived(app.ws.lg && inActive() && splitFits);
  // The saved ratio can leave a split under its minimum when the area is small: only the drawn ratio is clamped, the user's ratio returns with the space.
  const drawnRatio = $derived.by(() => {
    const sp = split();
    if (!sp || !area || !area.w || !splitFits) return sp?.ratio ?? 0.5;
    const row = sp.dir === "row";
    const total = (row ? area.w : area.h) - 8;
    return ratioFor(sp.ratio * total, total, row ? SPLIT_MIN_W : SPLIT_MIN_H);
  });
  /** Both splits render (a loading session shows its skeleton in its split, GH-774). */
  const splitShown = $derived(splitOn && splitShowable(split()!.ids, { listed: (id) => !!app.ws.sessionOf(id), ready: (id) => !!app.ws.viewOf(id) || app.ws.loadingTab(id) }));
  const visibleIds = $derived<string[]>([...(splitOn ? split()!.ids : [app.ws.activeId]), ...app.docks.dockedVisible].filter((id): id is string => !!id));
  const inSplit = (id: string) => splitShown && split()!.ids.includes(id);
  /** On screen: in the shown split, else the active tab. */
  const onScreen = (id: string) => (splitShown ? split()!.ids.includes(id) : id === app.ws.activeId);

  // A tab dragged onto the session area (GH-356): an edge splits there, the middle of a split shows the tab in it.
  const drop = splitDrop({
    enabled: () => app.ws.lg && splitContent(app.ws.store.get().active),
    dragged: () => (app.docks.drag ? { pane: app.docks.drag } : app.docks.stripDrag && "docked" in app.docks.stripDrag ? app.docks.stripDrag : undefined),
    refuse: (d, tg) => ("tab" in d ? dropRefusal(app.ws.store.get().split, splitOn, stripOf(app.ws.store.get()), app.ws.store.get().active, d.tab, tg.zone, tg.over) : app.docks.mainRefusal(d, tg.zone, tg.over)),
    onDrop: (d, tg) => {
      if (!("tab" in d)) return app.docks.runMain(mainDrop(d, tg.zone, app.docks.dropCtx, tg.over));
      const id = d.tab;
      if (!stripOf(app.ws.store.get()).includes(id)) return;
      if (tg.zone !== "center") return splitTab(id, tg.zone === "left" || tg.zone === "right" ? "row" : "col", tg.zone === "left" || tg.zone === "top");
      if (app.ws.store.get().split && splitOn && tg.over >= 0) return showInSplit(id, tg.over);
      app.ws.open(id);
      focusSplitContent(id);
    },
  });
  // The drop target and the size observer of the session area (React `areaRef`).
  $effect(() => {
    const n = areaEl;
    if (!n) return;
    const off = drop.attach(n);
    if (typeof ResizeObserver === "undefined") return off;
    const ro = new ResizeObserver((es) => {
      const r = es[0]?.contentRect;
      if (r) {
        const w = Math.round(r.width);
        const h = Math.round(r.height);
        if (!area || area.w !== w || area.h !== h) area = { w, h };
      }
    });
    ro.observe(n);
    return () => (off?.(), ro.disconnect());
  });

  // GH-774: a split partner with no view (restored by a reload, idle, not followed) is asked for, so its skeleton does not stay.
  watch(
    () => [app.conn.status, app.conn.listLoaded, splitOn, split()?.ids.join("\n"), app.ws.activeId],
    () => {
      if (app.conn.status !== "connected" || !app.conn.listLoaded || !splitOn) return;
      for (const id of split()!.ids) {
        if (id === app.ws.activeId || !isSession(id) || app.conn.follows.views()[id] || app.conn.failedTabs.has(id) || !app.ws.sessionOf(id)) continue;
        app.conn.follows.ensure(id, { hold: true });
      }
    },
  );

  const splitProps = (id: string) => {
    const sp = split()!;
    const first = sp.ids[0] === id;
    const title = isPaneRef(id) ? app.tabs.tabLabel(id) : app.conn.list.find((l) => l.id === id)?.title || app.conn.titles[id] || t("app.palette.untitled");
    return {
      class: `${CARD} ${id === app.ws.activeId ? "outline outline-1 -outline-offset-1 outline-ring" : ""}`,
      style: `order: ${first ? 0 : 2}; flex: ${first ? drawnRatio : 1 - drawnRatio} 1 0%`,
      id: `split-${id}`,
      role: "group" as const,
      "aria-label": t(id === app.ws.activeId ? "app.main.splitLabelActive" : "app.main.splitLabel", { title, n: sp.ids.indexOf(id) + 1 }),
      "data-testid": "split" as const,
      "data-active": id === app.ws.activeId ? ("" as const) : undefined,
      onpointerdowncapture: () => focusSplit(id),
      onfocuscapture: () => focusSplit(id),
    };
  };

  /** Makes the split showing `id` the active one. */
  function focusSplit(id: string) {
    const before = app.ws.store.get().active;
    app.ws.store.dispatch({ type: "focusSplit", id });
    if (app.ws.store.get().active !== before) app.conn.error = undefined;
  }
  /** Split right / Split down: `t` goes to a new split in the direction, focus moves there. */
  function splitTab(tab: string, dir: SplitDir, before = false) {
    if (!app.ws.store.dispatch({ type: "split", id: tab, dir, before }).applied) return;
    app.ws.openUi(undefined);
    focusSplitContent(tab);
  }
  /** A tab dropped on the middle of a split: it shows there (a tab shown in the other split swaps with it). */
  function showInSplit(tab: string, i: number) {
    app.conn.error = undefined;
    if (!app.ws.store.dispatch({ type: "placeInSplit", id: tab, at: i }).applied) return void (app.ui.drawer = false);
    focusSplitContent(tab);
  }
  /** Join splits: one session shows again, the active one. */
  function joinSplits() {
    app.ws.store.dispatch({ type: "joinSplits" });
  }
  /** After a split action: a pane tab's body, else the session's prompt box. */
  function focusSplitContent(tab: string) {
    const kind = isPaneRef(tab) ? kindOf(tab) : undefined;
    if (kind === "terminal") app.term.focusTerminal(tab);
    else if (kind === "file") app.paneTab.fileFocus = { ref: tab, seq: (app.paneTab.fileFocus?.seq ?? 0) + 1 };
    else if (kind) raf(() => void document.querySelector<HTMLElement>(`[data-pane-tab-body="${CSS.escape(tab)}"]`)?.focus());
    else app.ws.focusShownPrompt(tab);
  }

  return {
    get areaEl() {
      return areaEl;
    },
    set areaEl(v) {
      areaEl = v;
    },
    fits: fitsOf,
    get splitFits() {
      return splitFits;
    },
    get splitCramped() {
      return splitCramped;
    },
    get splitOn() {
      return splitOn;
    },
    get splitShown() {
      return splitShown;
    },
    get drawnRatio() {
      return drawnRatio;
    },
    get visibleIds() {
      return visibleIds;
    },
    onScreen,
    inSplit,
    splitProps,
    drop,
    focusSplit,
    splitTab,
    showInSplit,
    joinSplits,
    focusSplitContent,
  };
}
