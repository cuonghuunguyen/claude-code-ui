// Assistant bubble slice (docs/spec.md "Assistant: bubble"): the overlay's open state, its target session, the badge and the per-browser prefs.
import { hashId } from "@web/app-shell.ts";
import { clampRect, type Rect } from "@web/aside.ts";
import { BUBBLE_EVENT, BUBBLE_KEY, bubbleBadge, loadBubblePrefs, pickTarget, saveBubblePrefs } from "@web/assistant-bubble.ts";
import type { App, BubbleSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createBubble(app: App): BubbleSlice {
  let prefs = $state.raw(loadBubblePrefs());
  let open = $state.raw(false);
  let focused = $state.raw(false);
  // `alerts` is created after this slice: read it inside getters and deriveds only.
  const target = $derived(app.conn.assistantCwd ? pickTarget(app.conn.list, prefs.target) : undefined);
  const badge = $derived(bubbleBadge(app.conn.list, app.alerts.waiting, app.tabs.unread));
  const onScreen = (id: string) => app.split.visibleIds.includes(id);
  const isTab = (id: string) => app.ws.tabs.includes(id) || hashId() === id;

  const syncPrefs = () => (prefs = loadBubblePrefs());
  $effect(() => {
    const onStorage = (e: StorageEvent) => e.key === BUBBLE_KEY && syncPrefs();
    window.addEventListener(BUBBLE_EVENT, syncPrefs);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(BUBBLE_EVENT, syncPrefs);
      window.removeEventListener("storage", onStorage);
    };
  });

  // The Assistant session the user shows as the active tab becomes the target.
  watch(
    () => app.ws.activeId,
    () => {
      const id = app.ws.activeId;
      if (id && id !== prefs.target && app.conn.list.some((s) => s.id === id && s.assistant && !s.archived)) saveBubblePrefs({ ...loadBubblePrefs(), target: id });
    },
  );
  // After a reload the badge needs the target's view: follow it in the background once.
  let started = false;
  watch(
    () => [target, app.conn.status],
    () => {
      if (started || !target || app.conn.status !== "connected" || isTab(target)) return;
      started = true;
      void app.conn.follows.background(target);
    },
  );

  const close = () => {
    if (!open) return;
    const id = target;
    open = false;
    focused = false;
    if (id && !isTab(id)) void app.conn.follows.background(id);
  };
  const show = () => {
    if (!app.conn.assistantCwd) return;
    if (target && onScreen(target)) {
      if (app.split.visibleIds.length > 1) app.split.focusSplit(target);
      return app.ws.focusShownPrompt(target);
    }
    open = true;
    focused = true;
    if (target) void app.conn.follows.show(target);
  };
  // The target became visible in the main area (Open as tab, a sidebar click): the overlay would show it twice.
  watch(
    () => [open, target && onScreen(target)],
    () => {
      if (open && target && onScreen(target)) close();
    },
  );

  return {
    get target() {
      return target;
    },
    get open() {
      return open;
    },
    get shownId() {
      return open ? target : undefined;
    },
    get focused() {
      return focused;
    },
    set focused(v) {
      focused = v;
    },
    get hidden() {
      return !!prefs.hidden;
    },
    get badge() {
      return badge;
    },
    get rect() {
      return prefs.rect;
    },
    set rect(r: Rect | undefined) {
      saveBubblePrefs({ ...loadBubblePrefs(), rect: r && clampRect(r, { w: window.innerWidth, h: window.innerHeight }) });
    },
    toggle: () => (open ? close() : show()),
    show,
    close,
    openAsTab() {
      const id = target;
      if (!id) return;
      close();
      app.ws.open(id);
    },
    newConversation() {
      close();
      app.send.newSession(app.conn.assistantCwd);
    },
  };
}
