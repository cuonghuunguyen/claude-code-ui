// Alerts slice: Focus (waiting requests), in-app notification cards, tab title and favicon, push, keep awake, recommendations
// (App.tsx 448-455, 579-583, 604-606, 1696-1704, 1741-1830, 2668-2745; render 4857-4859).
import { capabilitiesOf } from "@claude-ui/protocol";
import { announcement, faviconHref, setAppleTitle, setAppleTouchIcon, setFavicon } from "@web/attention.ts";
import { type Effect } from "@web/session-follow.ts";
import { nextWaiting, waitingCount, waitingRequests, waitingStatus } from "@web/focus.ts";
import { anySessionRunning } from "@web/keep-awake.ts";
import { cardText, describeCard, IN_APP_EVENT, loadInApp, type Card } from "@web/notify.ts";
import { disablePush, enablePush, pushSupported } from "@web/push.ts";
import { draggedTab } from "@web/tab-status.ts";
import { tabGroup } from "@web/tab-grouping.ts";
import { onDaemonMachine } from "@web/open-external-menu.ts";
import { isPaneRef, ownerOf } from "@web/pane-ref.ts";
import { count, offer, offerAfterTurn, promptBusy, setRecommendationHost } from "@web/recommendations.ts";
import { reopenMenu, sessionRow } from "@web/rec-highlight.ts";
import { displayTitle, projectOf, repoOf, worktreeName } from "@web/sessions.ts";
import { FOCUS_TAB, NEW_TAB, projectName } from "@web/tabs.ts";
import { keyText } from "@web/shortcuts.ts";
import { isSession } from "@web/split.ts";
import { tabTitle } from "@web/unread.ts";
import { notifications } from "@/chrome/notifications.svelte.ts";
import type { CardItem } from "@/chrome/notifications.types.ts";
import { now } from "@/chrome/focus-page.svelte.ts";
import { appIcon, appName } from "@/lib/runes/app-icon.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import { keepAwake } from "@/lib/runes/keep-awake.svelte";
import { keymap } from "@/lib/runes/keymap.svelte";
import type { AlertsSlice, App, ToastState } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createAlerts(app: App): AlertsSlice {
  const specOf = keymap();
  const icon = appIcon();
  const name = appName();
  /** The request the Focus page has selected; the oldest waiting one while unset. */
  let focusSel = $state.raw<string>();
  /** When this browser first saw a request that came without the daemon's `at`. */
  const firstSeen = new Map<string, number>();
  let inApp = $state(loadInApp());
  let pushOn = $state(false);
  let pushBusy = $state(false);
  let pushError = $state.raw<string>();
  let cardFocus = $state(0);
  let rec = $state.raw<ToastState>();
  let recKey = 0;
  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  /** The daemon's machine slept during a run (a daemon_slept message); suggests Keep computer awake. */
  let slept = false;
  let hinted = false;
  let cardNote = $state.raw<{ card: Card; hint: boolean; at?: number }>();
  const cardsNowRune = now(60_000);

  const client = () => app.conn.client!;
  const sv = () => app.conn.settingsView;

  // The in-app switch of Settings tells this page by event.
  $effect(() => {
    const sync = (e: globalThis.Event) => (inApp = (e as CustomEvent<boolean>).detail ?? loadInApp());
    window.addEventListener(IN_APP_EVENT, sync);
    return () => window.removeEventListener(IN_APP_EVENT, sync);
  });
  $effect(() => () => clearTimeout(pushTimer));

  // Keep screen awake (GH-361): "running" = a listed, unarchived session that works or waits for the user.
  const anyRunning = $derived(anySessionRunning(app.conn.list, app.conn.views));
  const awake = keepAwake(() => anyRunning);
  const computerAwake = () => app.conn.computerAwake;
  const setComputer = (on: boolean) => client().request({ type: "settings.set", patch: { power: { keepAwake: on } } }).catch((e) => void (app.conn.error = (e as Error).message));
  const toggleScreen = () => (awake.toggle(), computerAwake()?.supported && void setComputer(!awake.setting.on));

  // Listed sessions this page covers with in-app cards: only while in-app notifications are on and the page is focused and visible.
  const coveredKey = $derived(
    inApp && app.ui.focused && !app.popup
      ? app.conn.list
          .filter((s) => !s.archived)
          .map((s) => s.id)
          .sort()
          .slice(0, 2000)
          .join(",")
      : undefined,
  );
  // The daemon suppresses pushes for the session a focused, visible tab shows; resent after every reconnect.
  watch(
    () => [app.conn.status, app.ui.focused, app.ws.activeId, coveredKey],
    () => {
      if (app.conn.status !== "connected") return;
      const id = app.ws.activeId;
      // A Popup window shows its owner session (a session or the owner of its pane).
      const shownId = app.popup && id ? ownerOf(id) : id;
      const sessionId = app.ui.focused && isSession(shownId) ? shownId : undefined;
      // One event, one channel: what this page shows as in-app cards needs no push (the Focus page covers every session too).
      const covered = coveredKey === undefined ? undefined : coveredKey.split(",").filter(Boolean);
      client().request({ type: "push.focus", ...(sessionId && { sessionId }), ...(covered && { covered }) }).catch(() => {});
    },
  );

  // Focus (GH-159): every unanswered request; the sidebar row, the Focus tab, the browser tab and the status text all show the same number of sessions.
  const waiting = $derived.by(() => {
    const w = waitingRequests(app.asides.focusList, app.conn.views, firstSeen, Date.now());
    for (const x of w) if (!firstSeen.has(x.part.id)) firstSeen.set(x.part.id, x.since);
    const ids = new Set(w.map((x) => x.part.id));
    for (const id of firstSeen.keys()) if (!ids.has(id)) firstSeen.delete(id);
    return w;
  });
  const waitingN = $derived(waitingCount(waiting));
  let ever = false;
  const everWaiting = $derived.by(() => {
    if (waitingN > 0) ever = true;
    return ever;
  });
  /** A permission request or question of the shown session needs the session view or side panel: restore. */
  const needKey = $derived(
    waiting
      .filter((x) => app.split.visibleIds.includes(x.sessionId))
      .map((x) => x.part.id)
      .join(),
  );
  watch(
    () => needKey,
    () => void (needKey && (app.panels.bottomMax = false)),
  );
  watch(
    () => [waitingN, icon.current, name.current],
    () => {
      // A Popup window names itself (its header title).
      if (!app.popup) document.title = tabTitle(waitingN, name.current);
      setAppleTitle(name.current);
      setFavicon(faviconHref(waitingN, icon.current));
    },
  );
  watch(
    () => icon.current,
    () => setAppleTouchIcon(icon.current),
  );

  // In-app notification cards: live events of sessions this page does not show (docs/spec.md "In-app notifications").
  const notify = notifications(
    () => ({ enabled: inApp, focused: app.ui.focused, focusPage: app.ws.activeId === FOCUS_TAB, shown: (id) => app.split.visibleIds.includes(id), list: app.conn.list, views: app.conn.views, workers: app.conn.workerNotices }),
    (card: Card) => {
      // Said once per page load: how to reach the cards without the mouse. The text itself is made at render, with the session's title as the card shows it.
      const hint = !hinted && !!specOf("notifications.focus");
      hinted = true;
      cardNote = { card, hint };
    },
  );
  const noteText = $derived.by(() => {
    const n = cardNote;
    if (!n) return undefined;
    // The card as it is now: one that moved on to its session's next request says that request, not the settled one.
    const card = notify.cards.find((c) => c.sessionId === n.card.sessionId && (c.kind === n.card.kind || (!!c.requestId && !!n.card.requestId))) ?? n.card;
    const s = app.conn.list.find((x) => x.id === card.sessionId);
    // Deleted, or hidden with its Engine: nothing is said of it any more.
    if (!s) return undefined;
    const d = describeCard(card, app.conn.views[card.sessionId], s.cwd);
    const keys = specOf("notifications.focus");
    return cardText({ kind: d.kind, title: s.title ? displayTitle(s.title) : t("app.palette.untitled"), body: d.summary }) + (n.hint && keys ? ` ${t("app.main.notificationsHint", { key: keyText(keys) })}` : "");
  });
  // The note holds for the count it was said with; another count takes over with the plain count text.
  watch(
    () => [waitingN, cardNote],
    () => {
      const n = cardNote;
      cardNote = n && n.at === undefined ? { ...n, at: waitingN } : n && n.at !== waitingN ? undefined : n;
    },
  );
  const cardItems = $derived<CardItem[]>(
    notify.cards.map((card) => {
      const s = app.conn.list.find((x) => x.id === card.sessionId);
      const cwd = s?.cwd ?? "";
      return { card, d: describeCard(card, app.conn.views[card.sessionId], cwd), title: s?.title ? displayTitle(s.title) : t("app.palette.untitled"), place: cwd ? (worktreeName(cwd, app.conn.worktrees) ?? projectName(cwd)) : "", cwd: cwd || undefined };
    }),
  );

  // Settings › Notifications owns the switch; its error shows under the row (not in the sidebar).
  async function togglePush() {
    pushError = undefined;
    pushBusy = true;
    try {
      if (pushOn) await disablePush();
      else await enablePush(client());
      pushOn = !pushOn;
    } catch (e) {
      const m = (e as Error).message;
      pushError = /blocked/.test(m) ? t("app.main.pushBlocked") : m;
    } finally {
      pushBusy = false;
    }
  }

  // ---- recommendations (GH-518): their own toast slot; the triggers read the slices at call time.
  const desktopOn = () => onDaemonMachine() && !!sv()?.desktop && !sv()!.desktopForcedOff;
  const accounts = () => (app.conn.claudeEnvToken ? 1 : 0) + 1 + app.conn.claudeAccounts.length;

  /** Quick compact rule (GH-1015): `running` also covers a running turn (the menu item is disabled then). */
  function quickCompactFacts(id: string) {
    const item = app.conn.list.find((x) => x.id === id);
    const info = item ?? app.conn.infos[id];
    const row = sessionRow(id);
    return { supported: !!info && !!item?.transcript && capabilitiesOf(info).contextUsage && capabilitiesOf(info).quickCompact !== false, running: app.asides.isQuickCompacting(id) || ["turn", "task"].includes(app.asides.compactGateFor(id, item?.state) ?? ""), row: !!row };
  }
  /** The quick-compact recommendation's button: the session's menu opens with Quick compact ringed. It does not run it. */
  function showQuickCompact(sessionId: string) {
    reopenMenu(sessionRow(sessionId), '[data-testid="action-quick-compact"]');
  }
  const contextMeter = (sessionId: string) => document.querySelector<HTMLElement>(`[data-testid="session-area"] [data-session-id="${CSS.escape(sessionId)}"] [data-testid="context-meter"]`);
  /** The recommendation's button: the context meter of the session's area opens. */
  function openContextMeter(sessionId: string) {
    const meter = contextMeter(sessionId);
    meter?.click();
    return !!meter;
  }
  function offerPush() {
    const needed = app.conn.follows.takeHiddenNeed();
    return needed && offer("push", { needed, pushOn, supported: pushSupported(), secure: window.isSecureContext, permission: "Notification" in window ? Notification.permission : "denied", local: true, desktopOn: desktopOn() }, () => void togglePush());
  }
  function offerKeepAwake() {
    offer("keepAwake", { slept, supported: !!computerAwake()?.supported, on: !!computerAwake()?.on }, () => void setComputer(true));
  }
  /** Performs the notify / offerPush / offerContextBreakdown effects of the follow module's event rules. */
  function effect(f: Effect) {
    if (f.type === "notify") notify.observe(f.event, f.live);
    else if (f.type === "offerPush") (clearTimeout(pushTimer), (pushTimer = setTimeout(() => document.visibilityState === "visible" && offerPush(), f.afterMs)));
    else if (f.type === "offerContextBreakdown") offerAfterTurn({ visible: f.visible, percent: f.percent, ...quickCompactFacts(f.sessionId) }, () => showQuickCompact(f.sessionId), () => openContextMeter(f.sessionId));
  }
  $effect(() => {
    // A Popup window renders no recommendation toast: without a host no rule is marked as shown there.
    if (app.popup) return;
    setRecommendationHost({
      blocked: () => !!app.guide.guideRun || !!app.docks.drag || draggedTab() !== undefined || promptBusy(),
      show: (message, b) => (rec = { key: ++recKey, message, ...(b && { action: { label: b.label, onClick: b.run } }) }),
    });
    return () => setRecommendationHost(undefined);
  });
  // GH-1477: the triggers of the newer rules live in a lazy chunk.
  const tips = (f: (m: typeof import("./feature-tips.ts")) => void) => void (app.popup || import("./feature-tips.ts").then(f, () => {}));
  let lastTab: string | undefined;
  watch(
    () => app.ws.activeId,
    () => {
      const from = lastTab;
      const to = (lastTab = app.ws.activeId);
      if (from && to && isPaneRef(from) !== isPaneRef(to)) tips((m) => m.switched(app, from, to));
    },
  );
  const tabOpened = () => {
    const tabs = app.ws.store.get().tabs.filter((x) => x !== NEW_TAB);
    const el = document.querySelector<HTMLElement>('[data-testid="tab-strip"]');
    const projects = new Set(
      tabs.flatMap((x) => {
        const c = app.ws.sessionOf(ownerOf(x))?.cwd;
        return c ? [tabGroup(c, "project", app.conn.worktrees, app.tabs.tabMerge).key] : [];
      }),
    ).size;
    offer("compactTabs", { compact: app.tabs.compact, overflow: !!el && el.scrollWidth > el.clientWidth, projects }, () => ((app.tabs.compact = true), app.tabs.grouping === "none" && (app.tabs.grouping = "project")))
      || offer("cleanupTabs", { count: tabs.length }, () => ((app.cmds.paletteOpener = document.activeElement), (app.cmds.palette = { start: "tab.cleanup" })))
      || offer("workspaces", { projects: new Set(app.conn.projects.map((p) => repoOf(projectOf(p, app.conn.worktrees), app.conn.worktrees))).size, workspaces: app.workspaces.list.length, ready: app.workspaces.supported && app.workspaces.ready }, () => void (app.workspaces.editing = {}));
  };
  $effect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") return void app.conn.follows.pageHidden();
      offerPush() || offerKeepAwake();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  });

  return {
    get focusSel() {
      return focusSel;
    },
    set focusSel(v) {
      focusSel = v;
    },
    get waiting() {
      return waiting;
    },
    get waitingN() {
      return waitingN;
    },
    get everWaiting() {
      return everWaiting;
    },
    get inApp() {
      return inApp;
    },
    get cards() {
      return notify.cards;
    },
    get cardItems() {
      return cardItems;
    },
    get cardsNow() {
      return cardsNowRune.current;
    },
    get cardFocus() {
      return cardFocus;
    },
    set cardFocus(v) {
      cardFocus = v;
    },
    dismissCard: (sessionId) => notify.dismiss(sessionId),
    get statusText() {
      return noteText !== undefined ? noteText + (waitingN ? ` ${waitingStatus(waitingN)}.` : "") : announcement(waitingN, everWaiting);
    },
    get pushOn() {
      return pushOn;
    },
    set pushOn(v) {
      pushOn = v;
    },
    get pushBusy() {
      return pushBusy;
    },
    get pushError() {
      return pushError;
    },
    togglePush,
    awake,
    toggleScreen,
    setComputer,
    get rec() {
      return rec;
    },
    set rec(v) {
      rec = v;
    },
    effect,
    tabOpened,
    prompted: (s, text, images) => tips((m) => m.prompted(app, s, text, images)),
    approved: (sessionId, tool, decision) => tips((m) => m.approved(app, sessionId, tool, decision)),
    offerKeepAwake,
    offerPush,
    noteSlept() {
      slept = true;
      if (app.conn.follows.connection() > 1) offerKeepAwake();
    },
    contextMeter,
    openContextMeter,
    quickCompactFacts,
    showQuickCompact,
    nextWaitingId: () => (waiting.length ? nextWaiting(waiting, app.ws.activeId === FOCUS_TAB ? (focusSel ?? waiting[0]?.part.id) : undefined)?.part.id : undefined),
    openFocus(requestId) {
      app.ws.open(FOCUS_TAB);
      focusSel = requestId;
    },
  };
}
