// Popups slice (GH-1243, docs/spec.md "Popup window", ADR 0018): the main window opens, finds, focuses and takes back its Popup windows.
// A popup is another page with its own Hub connection; the two talk through localStorage (registry, geometry, gone marker) and a BroadcastChannel (Return, Close).
import { untrack } from "svelte";
import type { DockArea, PaneId } from "@web/layout.ts";
import { defaultArea } from "@web/layout.ts";
import { identityOf, isItem, ownerOf, parseRef, refOf } from "@web/pane-ref.ts";
import {
  GONE_KEY,
  POPUP_CHANNEL,
  POPUP_DRAG_TYPE,
  REGISTRY_KEY,
  claimMainWindow,
  defaultSize,
  hasDocks,
  isMainWindow,
  livePopups,
  loadGeometry,
  parseGone,
  parsePopupDrag,
  pendingAsideUrl,
  popupKind,
  popupUrl,
  windowFeatures,
  windowName,
  type AsideInfo,
  type PopupEntry,
  type PopupFrom,
  type PopupMsg,
  type Registry,
} from "@web/popup-window.ts";
import { isSession } from "@web/split.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, PendingPopup, PopupsSlice } from "./app-types.ts";

const REFRESH_MS = 5000;
/** A just opened popup has not written its registry entry yet: it counts as live for this long. */
const OPENING_MS = 4000;
/** The popup that went away with an Aside: the main window waits this long for a reload to bring it back before it discards the Aside. */
const GONE_GRACE_MS = 5000;

export function createPopups(app: App): PopupsSlice {
  const pageId = Math.random().toString(36).slice(2);
  /** GH-1265: a session Popup window has docks, so it reads the registry (panes popped out of it) too. */
  const docksPage = hasDocks(app.popup);
  const mainPage = !app.popup;
  let live = $state.raw<Registry>(app.popup && !docksPage ? {} : livePopups(Date.now()));
  const opening = new Map<string, number>();
  /** The windows this page opened: focused through their handle (a window still loading reads as about:blank by name). */
  const handles = new Map<string, Window>();

  const refresh = () => void (live = livePopups(Date.now()));
  const cwdOf = (o: string) => app.ws.cwdOfOwner(o);
  const identity = (target: string) => identityOf(target, cwdOf);
  /** The popup of `target` is open (also while it starts). A popup page itself never sees its own window as another one. */
  const isPopped = (target: string) => {
    if (app.popup && !docksPage) return false;
    const id = identity(target);
    if (id === app.popup?.identity) return false;
    const at = opening.get(id);
    return id in live || (at !== undefined && Date.now() - at < OPENING_MS);
  };
  /** The dock pane `p` of the current session is shown in a popup. */
  const poppedPane = (p: PaneId) => {
    const owner = app.panels.paneOwnerOf(p);
    return (mainPage || docksPage) && !!owner && isPopped(refOf({ kind: p, owner }));
  };
  const supported = () => (mainPage || docksPage) && app.ui.wide(768);

  function focus(target: string) {
    const id = identity(target);
    const h = handles.get(id);
    if (h && !h.closed) return void h.focus();
    const w = window.open("", windowName(id));
    if (!w) return;
    // `window.open("", name)` finds only windows of this page's browsing context group: from another main tab it opens an empty about:blank. Never a second copy: close it.
    if (w.location.href === "about:blank") return void w.close();
    w.focus();
  }

  /** Where `target` shows now, which is where Return puts it back. */
  function fromOf(target: string): PopupFrom {
    const ref = parseRef(target);
    if (!ref) {
      const d = app.ws.docked[target];
      return d ?? "main";
    }
    if (isItem(target) || app.ws.tabs.includes(target)) return "main";
    const home = app.panels.homeOf(ref.kind as PaneId);
    return home === "side" || home === "bottom" ? home : "main";
  }

  /** A just opened window counts as live until its page writes its own registry entry. */
  const track = (id: string, w: Window, e: Omit<PopupEntry, "at">) => {
    opening.set(id, Date.now());
    handles.set(id, w);
    live = { ...live, [id]: { ...e, at: Date.now() } satisfies PopupEntry };
  };

  /** GH-1264: an Aside's Popup window opened before the Aside exists (inside the user's submit: `window.open` needs that activation). Undefined: no window (narrow, a popup page, blocked); the caller shows the overlay. */
  function openPending(title: string): PendingPopup | undefined {
    if (!supported()) return undefined;
    const w = window.open(pendingAsideUrl(title), windowName(`pending:${Math.random().toString(36).slice(2)}`), windowFeatures(loadGeometry().aside, window.screen));
    if (!w) return undefined;
    return {
      get closed() {
        return w.closed;
      },
      land(target, aside) {
        if (w.closed) return false;
        const id = identity(target);
        w.name = windowName(id);
        w.location.replace(popupUrl(target, "aside", { identity: id, aside }));
        track(id, w, { target, from: "aside", owner: aside.owner });
        return true;
      },
      cancel: () => w.close(),
    };
  }

  /** Opens `target` in its popup window, or focuses the one that shows it. Runs inside the user's click, key or drag: `window.open` needs that activation. */
  function open(target: string, from?: PopupFrom, o: { at?: { x: number; y: number }; aside?: AsideInfo } = {}): boolean {
    if (!supported()) return false;
    const id = identity(target);
    if (isPopped(target)) return (focus(target), true);
    const f = from ?? fromOf(target);
    const kind = popupKind(target, f);
    const features = windowFeatures(loadGeometry()[kind], window.screen, o.at, defaultSize(kind));
    const w = window.open(popupUrl(target, f, { identity: id, aside: o.aside }), windowName(id), features);
    if (!w) return (app.ui.setToast(t("app.popup.blocked")), false);
    track(id, w, { target, from: f, owner: o.aside?.owner ?? ownerOf(target) });
    // Move: the main tab closes (no Undo toast: the window is the new place), a docked session leaves its dock; a dock pane shows the placeholder.
    if (isSession(target) && app.ws.docked[target]) app.docks.undockSession(target);
    if (app.ws.store.get().tabs.includes(target)) app.ws.close(target);
    return true;
  }

  /** The pane kind `p` of the current session in its popup (a Popup window home, a dock's button). */
  function openKind(p: PaneId, from?: PopupFrom, at?: { x: number; y: number }): boolean {
    const owner = app.panels.paneOwnerOf(p);
    if (!owner) return (app.ui.setToast(t("app.main.openSessionToShow", { pane: p })), false);
    return open(refOf({ kind: p as never, owner }), from ?? (defaultArea(p) as DockArea), { at });
  }

  /** The popup closes itself and its pane is shown in the dock again (the placeholder's "Return here"). */
  function closeWindow(target: string) {
    const id = identity(target);
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(POPUP_CHANNEL);
      ch.postMessage({ type: "close", identity: id } satisfies PopupMsg);
      ch.close();
    }
    const { [id]: _gone, ...rest } = live;
    live = rest;
    opening.delete(id);
  }

  /** A popup asks to come back: this main window puts `target` where it came from. */
  function takeBack(m: Extract<PopupMsg, { type: "return" }>) {
    const { target, from } = m;
    // The popup is going away: its entry no longer holds the target back from opening here.
    const gone = identity(target);
    opening.delete(gone);
    live = Object.fromEntries(Object.entries(live).filter(([k]) => k !== gone));
    const ref = parseRef(target);
    if (from === "aside" && m.aside) {
      app.asides.adoptAside({ id: target, ownerId: m.aside.owner, title: m.aside.title, from: m.aside.from, minimized: false, readOnly: true });
      return;
    }
    if (!ref) {
      if (from === "side" || from === "bottom") return void (app.ws.tabs.includes(target) ? app.docks.dockSession(target, from) : (app.ws.open(target), app.docks.dockSession(target, from)));
      return void app.ws.open(target);
    }
    if (isItem(target) || from === "main") return void app.paneTab.openPaneTab(target);
    const kind = ref.kind as PaneId;
    if (app.panels.homeOf(kind) === "popup") app.docks.move(kind, from === "bottom" ? "bottom" : "side");
    app.panels.reveal(kind);
  }

  // ---- the registry follows the popups' heartbeats; the popups' messages reach the one main window.
  $effect(() => {
    if (!mainPage && !docksPage) return;
    const timer = setInterval(refresh, REFRESH_MS);
    const onStorage = (e: StorageEvent) => {
      if (e.key === REGISTRY_KEY || e.key === null) refresh();
      if (mainPage && e.key === GONE_KEY) {
        const g = parseGone(e.newValue);
        if (g && isMainWindow(pageId)) {
          // A popup that closed with an Aside not kept: gone for good unless its page comes back (a reload rewrites the entry within seconds).
          setTimeout(() => {
            refresh();
            if (!(g.identity in live)) app.conn.client?.request({ type: "aside.close", sessionId: g.target }).catch(() => {});
          }, GONE_GRACE_MS);
        }
      }
    };
    window.addEventListener("storage", onStorage);
    if (!mainPage)
      return () => {
        clearInterval(timer);
        window.removeEventListener("storage", onStorage);
      };
    const claim = () => document.visibilityState === "visible" && claimMainWindow(pageId);
    claim();
    window.addEventListener("focus", claim);
    document.addEventListener("visibilitychange", claim);
    // A popup's header dropped anywhere on this window gives its target back (drag back; the popup closes itself on a "move" drop).
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(POPUP_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    };
    const onDrop = (e: DragEvent) => {
      const d = parsePopupDrag(e.dataTransfer?.getData(POPUP_DRAG_TYPE));
      if (!d) return;
      e.preventDefault();
      takeBack({ type: "return", target: d.target, from: d.from, id: "", aside: d.aside });
    };
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", onDrop);
    const ch = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(POPUP_CHANNEL);
    if (ch)
      ch.onmessage = (e: MessageEvent<PopupMsg>) => {
        const m = e.data;
        if (m?.type !== "return" || !isMainWindow(pageId)) return;
        untrack(() => takeBack(m));
        ch.postMessage({ type: "returned", id: m.id } satisfies PopupMsg);
      };
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", onDrop);
      window.removeEventListener("focus", claim);
      document.removeEventListener("visibilitychange", claim);
      ch?.close();
    };
  });

  return {
    get live() {
      return live;
    },
    get supported() {
      return supported();
    },
    isPopped,
    poppedPane,
    focus,
    open,
    openPending,
    openKind,
    closeWindow,
    fromOf,
    takeBack,
    refresh,
  };
}
