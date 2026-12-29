// Asides slice: /btw popups, Discussion Point popups, quick compact, Back marks, quote
// (App.tsx 611-613, 646-662, 692-727 (effects), 1112-1260, 1760 (focusList), 4813-4837).
import { untrack } from "svelte";
import { capabilitiesOf, type AsideOpenResult, type DiscussionPointResult, type QuickCompactResult } from "@claude-ui/protocol";
import { noteQuote } from "@web/quote-notes.ts";
import type { RequestError } from "@web/client.ts";
import { asideItem, clampRect, raise, setMinimized, type AsideState, type PointDraft, type Rect } from "@web/aside.ts";
import { getDiscussions, outcomeStale, setPointStale } from "@web/discussions.ts";
import { cleanTitle } from "@web/pasted-text.ts";
import { asideTitle } from "@web/popup-window.ts";
import { quickCompactOutcome } from "@web/quick-compact-outcome.ts";
import { quickCompactGate } from "@web/store.ts";
import { back } from "@/lib/runes/back-marks.svelte";
import { discussions } from "@/lib/runes/discussions.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, AsidesSlice } from "./app-types.ts";
import { raf, watch } from "./runes.svelte.ts";

export function createAsides(app: App): AsidesSlice {
  /** Open Aside overlays (docs/spec.md "Aside"), the top one last; `asideFocused`: the one Esc applies to. */
  // A Popup window of an Aside holds that one Aside (its overlay is the window): the follow, the reconnect hold and Keep/Close act on it as in the main window.
  const seed = app.popup?.aside;
  let asides = $state.raw<AsideState[]>(seed ? [{ id: app.popup!.target, ownerId: seed.owner, title: seed.title, from: seed.from, minimized: false, readOnly: true }] : []);
  let asideFocused = $state.raw<string>();
  let switching = $state.raw<AsidesSlice["switching"]>();
  /** GH-622: Open of a Back mark (Focus, a reminder card, a push click): the session shows scrolled to the marked reply, its panel focused. */
  let revealBack = $state.raw<AsidesSlice["revealBack"]>();
  /** Sessions whose quick compact runs in place: the prompt box queues messages until it ends. */
  let compactingIds = $state.raw<ReadonlySet<string>>(new Set());
  let compactConfirm = $state.raw<string>();
  /** One quick compact at a time per source (a second click would make a second session). */
  const quickCompacting = new Set<string>();
  const backMarks = back();
  const discussionsRune = discussions();

  const client = () => app.conn.client!;
  const setAsides = (f: (l: AsideState[]) => AsideState[]) => (asides = f(asides));
  const unfocus = (id: string) => {
    if (asideFocused === id) asideFocused = undefined;
  };
  const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });
  const down = () => new Error(`the daemon is ${app.conn.status}`);

  // The Discussion panel row reads the last known outcome staleness of each Point session (its view is dropped with the popup).
  watch(
    () => [app.conn.views, discussionsRune.current],
    () => {
      for (const list of Object.values(discussionsRune.current)) for (const d of list) for (const p of d.points) setPointStale(p.sessionId, outcomeStale(app.conn.views[p.sessionId]));
    },
  );
  // A push click that opened a new window: ?back=<part id>#<session id> (sw.js).
  $effect(() =>
    untrack(() => {
      const part = new URLSearchParams(location.search).get("back");
      const id = location.hash.slice(1);
      if (!part || !id) return;
      revealBack = { sessionId: id, partId: part };
      history.replaceState(null, "", location.pathname + location.hash);
    }),
  );

  /** The Focus page also lists the Aside overlays (their sessions). */
  const focusList = $derived(asides.length ? [...app.conn.list, ...asides.flatMap((a) => (app.conn.infos[a.id] ? [asideItem(a, app.conn.infos[a.id]!)] : []))] : app.conn.list);

  /** /btw: the daemon forks `ownerId` into an Aside and sends the question there. Wide screens: it shows in its own Popup window, opened here before the first await (GH-1264); else (narrow, blocked) in the overlay, from that question. */
  async function openAside(ownerId: string, question: string) {
    if (app.conn.status !== "connected") throw down();
    const win = app.popups.openPending(asideTitle(question));
    let r: AsideOpenResult;
    try {
      r = await client().request<AsideOpenResult>({ type: "aside.open", sessionId: ownerId, text: question });
    } catch (e) {
      win?.cancel();
      throw e;
    }
    const id = r.session.id;
    app.conn.infos = { ...app.conn.infos, [id]: r.session };
    app.conn.titles = { ...app.conn.titles, [id]: cleanTitle(r.title) };
    if (win) {
      if (win.land(id, { owner: ownerId, from: r.from, title: r.title })) return;
      // The user closed the waiting window: the Aside is not wanted.
      return void client()
        .request({ type: "aside.close", sessionId: id })
        .catch((e) => (app.conn.error = (e as Error).message));
    }
    asides = [...asides, { id, ownerId, title: r.title, from: r.from, minimized: false, readOnly: true }];
    asideFocused = id;
    void app.conn.follows.show(id, { startAt: r.from });
  }
  /** Discussion mode: Discuss on a reply (or a selection of it) opens a draft Point popup; its first question creates the Point (docs/spec.md "Discussion mode"). */
  function startPointDraft(ownerId: string, draft: PointDraft) {
    // One active Discussion per session: another reply asks to end the active one first.
    const active = getDiscussions()[ownerId]?.find((d) => d.state === "active");
    if (active && active.partId !== draft.partId) return void (switching = { ownerId, draft, id: active.id });
    openPointDraft(ownerId, draft);
  }
  function openPointDraft(ownerId: string, draft: PointDraft) {
    const id = `draft:${ownerId}:${Date.now()}`;
    asides = [...asides, { id, ownerId, title: draft.title, from: "", minimized: false, readOnly: true, draft }];
    asideFocused = id;
  }
  /** The first question of a draft: the daemon forks and the draft popup becomes the Point's popup. */
  async function sendPointDraft(draftId: string, text: string) {
    const a = asides.find((x) => x.id === draftId);
    if (!a?.draft) return;
    if (app.conn.status !== "connected") throw down();
    const r = await client()
      .request<DiscussionPointResult>({ type: "discussion.point", sessionId: a.ownerId, partId: a.draft.partId, title: a.draft.title, text, ...(a.draft.anchor && { anchor: a.draft.anchor }), ...(a.draft.reply && { reply: a.draft.reply }) })
      .catch((e: RequestError) => {
        throw e.code === "discussion_active" ? new Error(t("app.discussion.switchTitle")) : e;
      });
    const id = r.session.id;
    app.conn.infos = { ...app.conn.infos, [id]: r.session };
    app.conn.titles = { ...app.conn.titles, [id]: cleanTitle(r.point.title) };
    asides = asides.map((x) => (x.id === draftId ? { ...x, id, from: r.from, draft: undefined, point: { pointId: r.point.id } } : x));
    asideFocused = id;
    void app.conn.follows.show(id, { startAt: r.from });
  }
  /** Open discussion on a Point: its popup shows only the Point's own messages (from its first message on). */
  function openPoint(ownerId: string, point: { id: string; sessionId: string; from?: string; title: string }) {
    const known = asides.find((x) => x.id === point.sessionId);
    if (known) asides = raise(setMinimized(asides, point.sessionId, false), point.sessionId);
    else {
      asides = [...asides, { id: point.sessionId, ownerId, title: point.title, from: point.from ?? "", minimized: false, readOnly: true, point: { pointId: point.id } }];
      void app.conn.follows.show(point.sessionId, { startAt: point.from });
    }
    asideFocused = point.sessionId;
  }
  /** Closing a Point popup only hides it: the Point and its session stay (Cancel, Delete point and deleting the owner remove them). */
  function closePointPopup(id: string) {
    asides = asides.filter((x) => x.id !== id);
    unfocus(id);
    if (!id.startsWith("draft:")) app.conn.follows.drop(id);
  }
  /** The Aside went to a Popup window: its overlay goes, the window holds the Aside now (no `aside.close`). */
  function handOff(id: string) {
    asides = asides.filter((x) => x.id !== id);
    unfocus(id);
    app.conn.follows.drop(id);
  }
  /** A Popup window gave its Aside back (Return): the overlay shows again over its owner. */
  function adoptAside(a: AsideState) {
    if (asides.some((x) => x.id === a.id)) return;
    asides = [...asides, a];
    asideFocused = a.id;
    app.ws.open(a.ownerId);
    void app.conn.follows.show(a.id, { startAt: a.from });
  }
  function closeAside(id: string) {
    asides = asides.filter((x) => x.id !== id);
    unfocus(id);
    app.conn.follows.drop(id);
    app.conn.client?.request({ type: "aside.close", sessionId: id }).catch((e) => {
      // Its Engine is off: the daemon deletes it once the Engine is on again.
      if ((e as RequestError).code !== "engine_off") app.conn.error = (e as Error).message;
    });
  }
  /** Keep as session: the popup becomes a tab; the view and subscription stay, `loadOlder` brings the copied history on scroll up. */
  async function keepAside(id: string): Promise<boolean> {
    try {
      await client().request({ type: "aside.keep", sessionId: id });
    } catch (e) {
      // Not the page's error line: the popup window has none, and the overlay covers it on a phone.
      app.ui.setToast((e as Error).message);
      return false;
    }
    asides = asides.filter((x) => x.id !== id);
    unfocus(id);
    app.ws.open(id);
    void app.conn.refreshList();
    return true;
  }
  /** Brings an Aside overlay forward (Focus "open"): its owner tab shows, the popup is restored and on top. */
  function showAside(id: string) {
    const a = asides.find((x) => x.id === id);
    if (!a) return;
    asides = raise(setMinimized(asides, id, false), id);
    asideFocused = id;
    app.ws.open(a.ownerId);
  }

  /** Quick compact gate of a session: from its live view, else its list state; the Engine decides whether a background task disables it or only asks. */
  const compactGateFor = (id: string, listState?: string) => {
    const caps = capabilitiesOf(app.conn.list.find((x) => x.id === id) ?? app.conn.infos[id] ?? {});
    return quickCompactGate(app.conn.follows.views()[id], listState, !!caps.quickCompactInPlace, !!caps.quickCompactKeepsTasks, caps.quickCompact);
  };
  /** Quick compact entry (menu, slash command): refused while a turn runs; asks first when a background task would keep reporting to the source. */
  async function requestQuickCompact(sourceId: string) {
    const gate = compactGateFor(sourceId, app.conn.list.find((x) => x.id === sourceId)?.state);
    if (gate === "turn") throw new Error(t("app.quickCompact.turnRunning"));
    if (gate === "unsupported") throw new Error(t("engine.unsupported"));
    if (gate === "task") throw new Error(t("app.quickCompact.taskRunning"));
    if (gate === "background") return void (compactConfirm = sourceId);
    return quickCompact(sourceId);
  }
  /** Quick compact: the daemon digests `sourceId` into a new session on the same Engine; it opens like a created one. */
  async function quickCompact(sourceId: string) {
    if (app.conn.status !== "connected") throw down();
    if (quickCompacting.has(sourceId)) return;
    quickCompacting.add(sourceId);
    const inPlace = !!capabilitiesOf(app.conn.list.find((x) => x.id === sourceId) ?? app.conn.infos[sourceId] ?? {}).quickCompactInPlace;
    if (inPlace) compactingIds = new Set(compactingIds).add(sourceId);
    app.ui.setToast(t("app.quickCompact.opening"));
    try {
      const r = await client().request<QuickCompactResult>({ type: "session.quickCompact", sessionId: sourceId }, { timeoutMs: 0 });
      const outcome = quickCompactOutcome(r, sourceId);
      const text = () => outcome.toast.map((x) => t(x.key as never, x.params as never)).join(" ");
      // In place: the same session, its card is already in the timeline; nothing to open.
      if (outcome.layout === "inPlace") return void app.ui.setToast(text());
      app.conn.infos = { ...app.conn.infos, [r.session.id]: r.session };
      await app.conn.refreshList();
      if (outcome.layout === "replace" && app.ws.store.get().tabs.includes(sourceId)) app.ws.follow(sourceId, r.session.id);
      else if (outcome.layout === "beside") {
        // The source still gets a background task's report: its tab goes into a split beside the new session (not shown below the split width: the tab stays in the strip).
        app.ws.openUi(r.session.id);
        if (app.ws.store.dispatch({ type: "openBeside", id: r.session.id, source: sourceId }).applied) app.split.focusSplitContent(r.session.id);
      } else app.ws.open(r.session.id);
      app.ui.setToast(text());
    } catch (e) {
      app.ui.closeToast();
      throw e;
    } finally {
      quickCompacting.delete(sourceId);
      if (inPlace) {
        const n = new Set(compactingIds);
        n.delete(sourceId);
        compactingIds = n;
      }
    }
  }

  /** Open of a mark from Focus or a card: a history entry first, so browser Back returns to where it was (open() replaces the entry). */
  const openBackMark = (sessionId: string, partId: string) => {
    history.pushState(null, "", location.href);
    app.ws.open(sessionId);
    revealBack = { sessionId, partId };
  };
  /** Open of a Discussion from Focus: the session shows and its panel scrolls into view (the reply may still be loading: a few frames of retry). */
  const openDiscussionPanel = (sessionId: string, partId: string) => {
    history.pushState(null, "", location.href);
    app.ws.open(sessionId);
    raf(() => {
      const el = [...document.querySelectorAll<HTMLElement>("[data-discussion-panel]")].find((e) => e.dataset.discussionPanel === partId);
      if (!el) return false;
      el.scrollIntoView({ block: "nearest" });
      el.focus({ preventScroll: true });
    }, 40);
  };

  /** GH-503: a selection inside a docked timeline quotes into that session's prompt box; inside an aside overlay, into the aside's. */
  function quoteSelection(q: string) {
    const node = window.getSelection()?.anchorNode;
    const el = node instanceof Element ? node : node?.parentElement;
    noteQuote(el, q);
    const asideId = el?.closest<HTMLElement>("[data-aside-overlay]")?.dataset.asideId;
    const dockedId = el?.closest<HTMLElement>("[data-docked-session]")?.dataset.dockedSession;
    if (asideId) app.send.dockInsert = { ...app.send.dockInsert, [asideId]: q };
    else if (dockedId) app.docks.dockCtl(dockedId).quote(q);
    else {
      app.send.insert = q;
      app.panels.setPane("session");
    }
  }

  return {
    get asides() {
      return asides;
    },
    set asides(v) {
      asides = v;
    },
    get asideFocused() {
      return asideFocused;
    },
    set asideFocused(v) {
      asideFocused = v;
    },
    get switching() {
      return switching;
    },
    set switching(v) {
      switching = v;
    },
    openAside,
    closeAside,
    keepAside,
    showAside,
    startPointDraft,
    openPointDraft,
    sendPointDraft,
    openPoint,
    closePointPopup,
    adoptAside,
    handOff,
    get compactingIds() {
      return compactingIds;
    },
    get compactConfirm() {
      return compactConfirm;
    },
    set compactConfirm(v) {
      compactConfirm = v;
    },
    isQuickCompacting: (id) => quickCompacting.has(id),
    compactGateFor,
    requestQuickCompact,
    quickCompact,
    get revealBack() {
      return revealBack;
    },
    set revealBack(v) {
      revealBack = v;
    },
    openBackMark,
    openDiscussionPanel,
    get backMarks() {
      return backMarks.current;
    },
    get discussions() {
      return discussionsRune.current;
    },
    get focusList() {
      return focusList;
    },
    quoteSelection,
    setRect: (id: string, r: Rect) => setAsides((l) => l.map((x) => (x.id === id ? { ...x, rect: clampRect(r, viewport()) } : x))),
    minimize: (id: string) => ((asides = setMinimized(asides, id, true)), unfocus(id)),
    restore: (id: string) => ((asides = raise(setMinimized(asides, id, false), id)), (asideFocused = id)),
    focus: (id: string) => ((asideFocused = id), (asides = raise(asides, id))),
    setDraftText: (id: string, text: string) => setAsides((l) => l.map((x) => (x.id === id && x.draft ? { ...x, draft: { ...x.draft, text } } : x))),
    unlock: (id: string) => setAsides((l) => l.map((x) => (x.id === id ? { ...x, readOnly: false } : x))),
    confirmSwitch() {
      const s = switching;
      if (!s) return;
      switching = undefined;
      // The question typed in a draft popup of this session so far goes into the new one.
      const typed = [...asides].reverse().find((a) => a.draft && a.ownerId === s.ownerId)?.draft?.text;
      void client()
        .request({ type: "discussion.end", sessionId: s.ownerId, id: s.id })
        .then(
          () => openPointDraft(s.ownerId, { ...s.draft, ...(typed && { text: typed }) }),
          (e: Error) => app.ui.setToast(e.message),
        );
    },
  };
}
