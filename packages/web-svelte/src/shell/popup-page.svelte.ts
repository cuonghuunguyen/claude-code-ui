// The Popup window's page logic (GH-1243, docs/spec.md "Popup window"): the registry heartbeat, the remembered geometry, Return and Close.
import { POPUP_CHANNEL, markGone, popupKind, registerPopup, saveGeometry, unregisterPopup, type PopupMsg } from "@web/popup-window.ts";
import { ownerOf } from "@web/pane-ref.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App } from "./app-types.ts";

const HEARTBEAT_MS = 5000;
const RETURN_WAIT_MS = 1000;

export function createPopupPage(app: App) {
  const p = app.popup!;
  const pageId = Math.random().toString(36).slice(2);
  /** Kept as a session: the popup shows it as a session from now on. */
  let kept = $state(false);
  /** The main window took the target back: the window closes without discarding an Aside. */
  let returned = false;
  // The Aside of this window while it is one (Keep as session removes it from the slice).
  const aside = $derived(kept ? undefined : app.asides.asides[0]);
  const target = $derived(p.target);
  const owner = $derived(p.aside ? p.aside.owner : ownerOf(p.target));
  const kind = $derived(popupKind(p.target, aside ? "aside" : p.from));
  const from = $derived(aside ? "aside" : kept ? "main" : p.from);
  /** A pane ref target (not a session or an Aside). */
  const isPane = $derived(!p.aside && p.target !== ownerOf(p.target));

  const entry = () => ({ target, from, owner });
  const beat = () => registerPopup(p.identity, entry(), Date.now());
  const saveBox = () => {
    if (window.innerWidth > 0 && window.innerHeight > 0) saveGeometry(kind, { x: window.screenX, y: window.screenY, w: window.innerWidth, h: window.innerHeight });
  };

  /** Mounted by the popup shell: starts the heartbeat, the geometry saving and the page-gone handling; returns the teardown. */
  function start(): () => void {
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(saveBox, 500);
    };
    const onHide = () => {
      saveBox();
      unregisterPopup(p.identity, Date.now());
      // An Aside window that went away without Keep: the main window discards the Aside unless this page came back (a reload).
      if (aside && !returned) markGone({ identity: p.identity, target, at: Date.now() });
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("pagehide", onHide);
    // The main window's "Return here" on the dock placeholder closes this window.
    const ch = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(POPUP_CHANNEL);
    if (ch)
      ch.onmessage = (e: MessageEvent<PopupMsg>) => {
        if (e.data?.type === "close" && e.data.identity === p.identity) window.close();
      };
    return () => {
      ch?.close();
      clearInterval(timer);
      clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pagehide", onHide);
    };
  }

  /** ↙: a main window takes the target back and replies; none replies in 1 s: a new tab opens it (an Aside cannot, so the window stays). */
  function giveBack() {
    const ch = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(POPUP_CHANNEL);
    let done = false;
    const fallback = () => {
      if (done) return;
      done = true;
      ch?.close();
      if (aside) return void (app.ui.setToast(t("app.popup.noMain")));
      window.open(`/#${encodeURIComponent(target)}`, "_blank");
      window.close();
    };
    if (!ch) return fallback();
    ch.onmessage = (e: MessageEvent<PopupMsg>) => {
      if (e.data?.type !== "returned" || e.data.id !== pageId || done) return;
      done = true;
      returned = true;
      ch.close();
      window.close();
    };
    const msg: PopupMsg = { type: "return", target, from, id: pageId, ...(aside && p.aside && { aside: { ...p.aside, title: aside.title } }) };
    ch.postMessage(msg);
    setTimeout(fallback, RETURN_WAIT_MS);
  }

  /** X: the pane or session window closes; an Aside that was not kept is discarded first. */
  function close() {
    if (aside) app.asides.closeAside(aside.id);
    // The close request leaves in the same tick: the window closes after it is sent.
    setTimeout(() => window.close(), aside ? 50 : 0);
  }

  /** Dropped on a main window (drag back): the window closes and its Aside is not discarded. */
  function dropped() {
    returned = true;
    window.close();
  }

  async function keep() {
    if (!aside) return;
    if (!(await app.asides.keepAside(aside.id))) return;
    kept = true;
    history.replaceState(null, "", `${location.pathname}?t=${encodeURIComponent(target)}&from=main`);
  }

  return {
    pageId,
    start,
    giveBack,
    dropped,
    close,
    keep,
    get aside() {
      return aside;
    },
    get kept() {
      return kept;
    },
    get isPane() {
      return isPane;
    },
    get owner() {
      return owner;
    },
    get from() {
      return from;
    },
    get kind() {
      return kind;
    },
  };
}
export type PopupPage = ReturnType<typeof createPopupPage>;
