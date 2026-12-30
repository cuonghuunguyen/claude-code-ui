// Assistant bubble slice (docs/spec.md "Assistant: bubble"): the overlay's open state, its target session, the badge and the per-browser prefs.
import { hashId } from "@web/app-shell.ts";
import type { Rect } from "@web/aside.ts";
import type { CreateResult } from "@claude-ui/protocol";
import { t } from "@/lib/runes/i18n.svelte";
import { BUBBLE_EVENT, bubbleBadge, loadBubblePrefs, pickTarget, saveBubblePrefs } from "@web/assistant-bubble.ts";
import type { App, BubbleSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createBubble(app: App): BubbleSlice {
  let prefs = $state.raw(loadBubblePrefs());
  let open = $state.raw(false);
  let focused = $state.raw(false);
  // Counts the new conversations: the overlay moves the focus into the prompt box of the new session.
  let focusSeq = $state.raw(0);
  // `alerts` is created after this slice: read it inside getters and deriveds only.
  const target = $derived(app.conn.assistantCwd ? pickTarget(app.conn.list, prefs.target) : undefined);
  const badge = $derived(bubbleBadge(app.conn.list, app.alerts.waiting, app.tabs.unread));
  const isTab = (id: string) => app.ws.tabs.includes(id) || hashId() === id;

  const syncPrefs = () => (prefs = loadBubblePrefs());
  $effect(() => {
    window.addEventListener(BUBBLE_EVENT, syncPrefs);
    return () => window.removeEventListener(BUBBLE_EVENT, syncPrefs);
  });

  // The Assistant session the user shows as the active tab becomes the target; a look into a scheduled run does not change it.
  watch(
    () => app.ws.activeId,
    () => {
      const id = app.ws.activeId;
      if (id && id !== prefs.target && app.conn.list.some((s) => s.id === id && s.assistant && !s.scheduledTaskId && !s.archived)) saveBubblePrefs({ ...loadBubblePrefs(), target: id });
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

  // After a /clear in the overlay: the session the old one hands over to, until the new session's view arrives (the pane keeps its prompt box meanwhile).
  let heir = $state.raw<{ from: string; to: string } | undefined>();
  /** The target followed `session_cleared` (/clear, /reset, /new): the overlay shows the new session like a tab does. */
  const followClear = (from: string, to: string) => {
    if (from !== target) return;
    const old = app.conn.infos[from] ?? app.conn.list.find((x) => x.id === from);
    if (!app.conn.infos[to] && old) {
      const { cwd, state, model, permissionMode, effort, agent, permissionModes, capabilities } = old;
      app.conn.infos = { ...app.conn.infos, [to]: { id: to, cwd, state, model, permissionMode, effort, ...(agent !== undefined && { agent }), permissionModes, capabilities } };
    }
    if (!app.conn.titles[to]) app.conn.titles = { ...app.conn.titles, [to]: "New session" };
    app.send.flushClearQueue(from, to);
    heir = { from, to };
    saveBubblePrefs({ ...loadBubblePrefs(), target: to });
    void app.conn.refreshList();
    void (open ? app.conn.follows.show(to) : app.conn.follows.background(to));
  };

  const close = () => {
    if (!open) return;
    const id = target;
    open = false;
    focused = false;
    if (id && !isTab(id)) void app.conn.follows.background(id);
  };
  const show = () => {
    if (!app.conn.assistantCwd) return;
    if (target && app.split.visibleIds.includes(target)) {
      if (app.split.visibleIds.length > 1) app.split.focusSplit(target);
      return app.ws.focusShownPrompt(target);
    }
    open = true;
    focused = true;
    if (target) void app.conn.follows.show(target);
  };
  // The target became visible in the main area (Open as tab, a sidebar click): the overlay would show it twice.
  watch(
    () => [open, target && app.split.visibleIds.includes(target)],
    () => {
      if (open && target && app.split.visibleIds.includes(target)) close();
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
      saveBubblePrefs({ ...loadBubblePrefs(), rect: r });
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
    followClear,
    get heir() {
      return heir;
    },
    async newConversation() {
      const cwd = app.conn.assistantCwd;
      if (!cwd) return;
      try {
        // A new Assistant session in the overlay: no prompt yet, the overlay shows it with the focus in its prompt box.
        const { session } = await app.conn.request<CreateResult>({ type: "session.create", cwd });
        app.conn.infos = { ...app.conn.infos, [session.id]: session };
        await app.conn.refreshList();
        saveBubblePrefs({ ...loadBubblePrefs(), target: session.id });
        if (open) void app.conn.follows.show(session.id);
        else show();
        focusSeq += 1;
      } catch (e) {
        app.ui.setToast(e instanceof Error ? e.message : t("assistant.bubble.newFailed"));
      }
    },
    get focusSeq() {
      return focusSeq;
    },
  };
}
