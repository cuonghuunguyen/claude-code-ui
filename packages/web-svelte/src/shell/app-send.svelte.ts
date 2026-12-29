// Send slice: prompts, optimistic bubbles, /clear queue, configure, respond, first send, the new-session draft (App.tsx 398-408, 448, 461-463, 522-524, 688-691, 762-765, 857-858, 1079-1117, 1119-1143, 1879-1967, 2111-2142, 2387-2392, 2436-2450, 2492-2496, 2987-2999, 3407-3424, 3438-3474, 3895).
import { untrack } from "svelte";
import { ALL_CAPABILITIES, ENGINES, SESSION_MODES, capabilitiesOf, engineCapabilities, engineOf, permissionModesFor, type CreateResult, type DefaultModeResult, type Engine, type FirstSendResult, type FsSearchResult, type PermissionMode, type PromptResult, type RespondResult, type SearchHit, type SessionInfo, type SetModelResult, type UploadResult } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import { clearing } from "@web/clear.ts";
import { coldReason } from "@web/cold-cache-reason.ts";
import { NEW_TAB_DRAFT, loadDraft, saveDraft } from "@web/drafts.ts";
import { sessionDiffChoice } from "@web/diff-mode.ts";
import { firstSendMarks } from "@web/first-send.ts";
import { NEW_DRAFT, autoUnavailable, defaultDraftCwd, draftStartMode, type DraftPick, type FirstMessage, type StartOptions } from "@web/new-session.ts";
import { addPending, dropPending, movePending, pendingKey, promptedIds, pruneEchoed, type Pending } from "@web/optimistic.ts";
import { ownerOf } from "@web/pane-ref.ts";
import { withoutPasteIds } from "@web/pasted-text.ts";
import type { PermissionAnswer } from "@web/permission-logic.ts";
import { assistantDraftStart, draftStart, offeredStart, lastUsedOf, overridesOf } from "@web/project-settings.ts";
import { readDataUrl } from "@web/read-images.ts";
import { offer, streak } from "@web/recommendations.ts";
import { shownState, type SessionView } from "@web/store.ts";
import { MODE_KEYS } from "@web/toolbar-options.ts";
import { NEW_TAB, isAssistantCwd } from "@web/tabs.ts";
import { draftToken, rotateDraftToken, uploadOwnerFor, uploadWithRetry, type UploadOwner } from "@web/upload-owner.ts";
import { signalOnly as signalOnlyRune } from "@/lib/runes/signal.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import { startSession, type FirstSendState } from "@web/start-session.ts";
import { ALL } from "@web/workspaces.ts";
import type { App, ConfigureMsg, SendSlice } from "./app-types.ts";
import { raf, watch } from "./runes.svelte.ts";

export function createSend(app: App): SendSlice {
  let optimistic = $state.raw<Record<string, Pending[]>>({});
  let draftCwd = $state.raw<string>();
  /** The project of a first send that is pending or failed: the box takes it again in a Workspace that has it. */
  let sendCwd: string | undefined;
  let pick = $state.raw<DraftPick>(NEW_DRAFT);
  let defaultMode = $state.raw<PermissionMode>("default");
  let insert = $state.raw<string>();
  let dockInsert = $state.raw<Record<string, string>>({});
  let rewindTo = $state.raw<string>();
  let revealHit = $state.raw<{ sessionId: string; hit: SearchHit; query: string }>();
  let revealRun = $state.raw<{ sessionId: string; callId: string }>();
  let newPrompt = $state.raw<HTMLTextAreaElement | null>(null);
  /** A session whose first prompt failed: the retry from the new-session tab sends to it instead of creating another. */
  let unprompted: FirstSendState = {};
  /** Counts the first sends whose reply was lost before a session id came. */
  let lost = $state(0);
  /** GH-281: the new-session tab's uploads belong to this token until session.create claims them; the next draft gets a new one. */
  let draftUpload = draftToken();
  /** Prompts sent while a session's /clear runs: they go to the session the tab follows to (or back to this one when the /clear ends without), keyed by the session they were typed in. */
  const clearQueue: Record<string, { key: string; text: string; images: string[] }[]> = {};
  const signalOnly = signalOnlyRune();
  /** Cold-cache prompts in flight by session: `toast` = the Quick compact progress toast is shown for it. */
  const coldPending = new Map<string, { toast: boolean }>();
  // A cold prompt whose link dropped before the client knew whether the daemon took it: a resend of the same text to the same session reuses its `once` key,
  // so the daemon (sendOnce) answers with the first send's outcome instead of sending it twice.
  const lostCold = new Map<string, { once: string; text: string; images: string[] }>();
  // Not crypto.randomUUID (missing on plain http, `--lan`); not pendingKey alone (a per-page counter: two tabs or a reload would collide on the daemon's per-session key).
  const onceKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${pendingKey()}`;
  const sameImages = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  /** The lost cold prompt of session `id` that this send repeats. */
  const resentOf = (id: string, text: string, images: string[]) => {
    const lost = lostCold.get(id);
    return lost && lost.text === text && sameImages(lost.images, images) ? lost : undefined;
  };
  const reasonText = (r: string) => {
    const k = coldReason(r);
    return k ? t(k.key as never, k.params as never) : r;
  };

  const status = () => app.conn.status;
  const client = () => app.conn.client!;
  const setError = (m: string | undefined) => (app.conn.error = m);

  const prompted = $derived(promptedIds(optimistic, app.conn.views));
  const draftShown = $derived(app.ws.activeId === NEW_TAB && app.ws.tabs.includes(NEW_TAB));
  // The project the config dialogs act on: the shown session's cwd, or the new-session tab's project chip.
  // A worktree row's New session starts in that worktree (inside the roots), not only in an added project.
  const startable = $derived([...app.conn.projects, ...(app.conn.assistantCwd ? [app.conn.assistantCwd] : []), ...Object.values(app.conn.worktrees).flatMap((l) => l.filter((w) => !w.outsideRoots).map((w) => w.path))]);
  // GH-1218: a picked folder the list does not hold yet (just added) stays the draft's project, so its own model list loads, not the first project's.
  // A folder that was listed and is gone (removed here or elsewhere) falls back to the first project.
  let listedCwd: string | undefined;
  const draftProject = $derived(draftCwd && (startable.includes(draftCwd) || listedCwd !== draftCwd) ? draftCwd : (app.workspaces.projects[0] ?? app.conn.projects[0]));
  watch(
    () => [draftCwd, startable],
    () => void (draftCwd && startable.includes(draftCwd) && (listedCwd = draftCwd)),
  );
  // Project settings (GH-894): the draft's project may set Engine, model and effort of a new session.
  const draftOverrides = $derived(overridesOf(app.conn.settingsView?.projectOverrides, app.conn.cwdSides, draftProject, app.conn.worktrees));
  // Under the overrides, the Project's last choice (daemon Settings projects.lastUsed), then the global last Engine.
  // The Assistant draft picks its Engine like New session but starts on the Assistant folder's own last choice, else Claude: never the global last Engine or a Project's overrides.
  const lastOfDraft = $derived(lastUsedOf(app.conn.settingsView?.projectLastUsed, app.conn.cwdSides, draftProject, app.conn.worktrees));
  const wanted = $derived(isAssistantCwd(draftProject) ? assistantDraftStart(pick, lastOfDraft) : draftStart(draftOverrides, app.conn.lastEngine, pick, lastOfDraft));
  // The engines the draft's folder offers: its daemon's `engines` rows. The Assistant cannot run on Codex (GH-1365). Empty until the first list.
  const offeredEngines = $derived(app.conn.enginesOf(draftProject).map((e) => e.engine).filter((e) => ENGINES.includes(e) && (!isAssistantCwd(draftProject) || e !== "codex")));
  // A stored choice of an engine that is not offered (Codex switched off) starts on an offered one; the setting stays.
  const start = $derived(offeredStart(wanted, offeredEngines));
  const draftEngine = $derived(start.engine);
  const engineEntry = $derived(app.conn.enginesOf(draftProject).find((e) => e.engine === draftEngine));
  // An Engine whose modes include auto (it depends on the model): the start modes follow the model and the daemon config; another: the modes it lists.
  const modesFor = (engine: Engine, model: string, cwd = draftProject) => {
    const row = app.conn.enginesOf(cwd).find((e) => e.engine === engine);
    const modes = row && engineCapabilities(row).permissionModes;
    if (row && !modes!.includes("auto")) return row.permissionModes;
    return permissionModesFor({ modes, allowBypass: app.conn.newModes.includes("bypassPermissions"), supportsAuto: app.conn.modelsOf(engine, cwd).some((m) => m.value === model && m.supportsAutoMode) });
  };
  const draftModes = $derived(modesFor(draftEngine, start.model));
  // The model list of an Engine is fetched the first time a session or the draft of it shows (Claude's came with the connection).
  const shownEngine = $derived<Engine | undefined>(draftShown ? draftEngine : app.ws.shown ? engineOf(app.ws.shown) : undefined);
  const shownCaps = $derived((draftShown ? engineEntry?.capabilities : app.ws.shown ? capabilitiesOf(app.ws.shown) : undefined) ?? ALL_CAPABILITIES);
  const shownCwd = $derived(draftShown ? draftProject : app.ws.shown?.cwd);
  // The settings default applies only where the draft's model offers it (auto needs support); else Ask.
  const draft = $derived<StartOptions>({ ...pick, engine: draftEngine, model: start.model, effort: start.effort, mode: (start === wanted ? pick.mode : undefined) ?? draftStartMode(draftModes, defaultMode) });
  const project = $derived(draftShown ? draftProject : app.ws.shown?.cwd);
  const projectSession = $derived(draftShown ? undefined : app.ws.shown?.id);
  const shownList = $derived(shownEngine ? app.conn.modelsOf(shownEngine, shownCwd) : undefined);

  // GH-133: prompts sent but not yet echoed by the daemon, by tab key (NEW_TAB while the first prompt creates the session).
  watch(
    () => app.conn.views,
    () => void (optimistic = pruneEchoed(optimistic, app.conn.views)),
  );
  // A prompt with the cold-cache check turned into a compact (Always): the progress toast shows once the session is compacting.
  watch(
    () => app.conn.views,
    () => {
      for (const [id, p] of coldPending) {
        if (p.toast || !app.conn.views[id]?.compacting) continue;
        p.toast = true;
        app.ui.setToast(t("app.quickCompact.opening"));
      }
    },
  );
  // A closed or replaced new-session tab starts with the defaults next time.
  watch(
    () => app.ws.tabs.includes(NEW_TAB) || app.ws.kept.includes(NEW_TAB),
    () => {
      if (!app.ws.tabs.includes(NEW_TAB) && !app.ws.kept.includes(NEW_TAB)) (pick = NEW_DRAFT), (sendCwd = undefined);
    },
  );
  // A /clear that ended without moving the tab (it failed, or was a no-op): the queued prompts go to the session they were typed in.
  $effect(() => {
    const views = app.conn.views;
    const pend = optimistic;
    untrack(() => {
      for (const id of Object.keys(clearQueue)) {
        const v = views[id];
        if (v && shownState(v) === "idle" && !clearing(v, pend[id])) flushClearQueue(id, id);
      }
    });
  });
  // A first send the daemon took but whose reply was lost (timeout, dropped socket): the session is listed and followed already, and
  // after the reconnect its view holds the message. Then it opens like a successful first send, without sending anything again.
  watch(
    () => [app.conn.views, app.ws.activeId],
    () => {
      const u = unprompted;
      // Only while the user is on the new-session tab: it does not pull them away from what they moved to (it opens when they come back).
      const view = u.sent && u.current && app.ws.activeId === NEW_TAB ? app.conn.views[u.current.id] : undefined;
      // Only the lost message: the session may hold others.
      if (!u.current || !u.first || !view || ![...view.parts.values()].some((p) => (p.type === "user_text" && "text" in u.first! && looks(p.text) === looks(u.first.text)) || (p.type === "bash" && "command" in u.first! && looks(p.command) === looks(u.first.command)))) return;
      openLost(u.current, u.first);
    },
  );
  // The reply of the one request was lost, so no session id either: the daemon is asked by the message's key, once per connection.
  // An older daemon answers with an error and nothing happens.
  watch(
    () => [lost, app.conn.status, app.ws.activeId],
    () => {
      const u = unprompted;
      if (!u.sent || u.current || app.conn.status !== "connected" || app.ws.activeId !== NEW_TAB) return;
      let stale = false;
      client()
        .request<FirstSendResult>({ type: "session.firstSend", cwd: u.cwd!, once: u.once! })
        .then(
          ({ session }) => {
            // `sent` reset: a retry started.
            if (stale || unprompted !== u || !u.sent || u.current) return;
            if (!session) return void (u.sent = undefined);
            // Opening closes the new-session box, which never saves a command: an edited one stays, the session is in the list.
            const typed = newPrompt?.value.trim();
            if (u.first && "command" in u.first && typed && typed !== u.first.command.trim()) return;
            app.conn.follows.sent(session.id);
            app.conn.infos = { ...app.conn.infos, [session.id]: session };
            void app.conn.refreshList();
            // No create reply claimed the token.
            draftUpload = rotateDraftToken();
            openLost(session, u.first);
          },
          () => {},
        );
      return () => void (stale = true);
    },
  );
  /** Opens the session of a first send whose reply was lost. A text edited since then stays in the draft. */
  function openLost(session: SessionInfo, first?: FirstMessage) {
    unprompted = {};
    finishFirstSend(session);
    // The new-session box unmounts and saves its text on the way, in the form it was sent: dropped after that, only when it is the sent message.
    requestAnimationFrame(() => {
      if (first && looks(loadDraft(NEW_TAB_DRAFT)) === looks("command" in first ? first.command : first.text)) saveDraft(NEW_TAB_DRAFT, "");
    });
  }
  const looks = (text: string) => withoutPasteIds(text).trim();
  watch(
    () => [shownEngine, shownCwd, app.conn.status, shownList],
    () => {
      if (shownEngine && app.conn.status === "connected") app.conn.catalogue.load(app.conn.sourceOf(shownEngine, shownCwd));
    },
  );
  // Each time the new-session tab shows, a list it already has is asked again: without an open session nothing tells that OpenCode's config changed (the daemon answers from its cache for a minute).
  watch(
    () => [draftShown, shownEngine, shownCwd],
    () => {
      if (!draftShown || !shownEngine || !shownCaps.providers || app.conn.status !== "connected") return;
      const src = app.conn.sourceOf(shownEngine, shownCwd);
      if (app.conn.catalogue.list(src).length) app.conn.catalogue.retry(src);
    },
  );
  // The new-session tab's mode comes from the Claude settings of its project, read again each time the tab is shown.
  watch(
    () => [draftShown, draftProject, app.conn.status, draftOverrides.mode],
    () => {
      if (!draftShown || !draftProject || app.conn.status !== "connected") return;
      let stale = false;
      client()
        .request<DefaultModeResult>({ type: "session.defaultMode", cwd: draftProject })
        .then(
          (r) => !stale && (defaultMode = r.mode ?? "default"),
          () => {},
        );
      return () => void (stale = true);
    },
  );

  /** Sends the prompts queued during a /clear: the bubble moves from the old session to `to`. */
  function flushClearQueue(from: string, to: string) {
    const queued = clearQueue[from];
    if (!queued) return;
    delete clearQueue[from];
    for (const q of queued) {
      optimistic = dropPending(optimistic, from, q.key);
      sendPrompt(to, q.text, q.images).catch((e: Error) => setError(t("app.main.promptNotSent", { message: e.message })));
    }
  }

  /** A prompt of the user to session `id`: the bubble shows at once (GH-133); the daemon's user_text replaces it. */
  function sendPrompt(id: string, text: string, images: string[], cold?: "check" | "compact" | "send"): Promise<unknown> {
    // Offline, a request would wait for the reconnect with no feedback; the prompt box keeps the text instead.
    if (status() !== "connected") return Promise.reject(new Error(`the daemon is ${status()}`));
    const key = pendingKey();
    app.conn.follows.sent(id);
    optimistic = { ...optimistic, [id]: addPending(optimistic[id], app.conn.follows.views()[id], { key, text, images }) };
    // The digest takes a while (a request has no timeout): the Quick compact progress toast shows from the pick, or, for a check that turns into a compact (Always), from the moment the session shows `compacting`.
    const wait = cold === "check" || cold === "compact" ? { toast: cold === "compact" } : undefined;
    if (wait) coldPending.set(id, wait);
    const lost = wait ? resentOf(id, text, images) : undefined;
    const once = wait ? (lost?.once ?? onceKey()) : undefined;
    // One resend per drop: the same text again while this one waits is a new message (a drop of the resend records it again).
    if (lost) lostCold.delete(id);
    if (wait?.toast) app.ui.setToast(t("app.quickCompact.opening"));
    let written = false;
    const settle = () => {
      if (wait && coldPending.get(id) === wait) coldPending.delete(id);
    };
    return client()
      .request<PromptResult | undefined>({ type: "session.prompt", sessionId: id, text, images, ...(cold && { cold }), ...(once && { once }) }, { onSent: () => (written = true) })
      .then(
        (r) => {
          // The Engine ran the text as its own command (OpenCode /undo): nothing echoes it, the bubble goes.
          // The daemon held the prompt back (cold cache, Ask): not sent, the prompt box shows the choice.
          if (r?.local || r?.cold) optimistic = dropPending(optimistic, id, key);
          // A Quick compact in place ran first, or was refused: the prompt went out either way.
          const c = r?.compacted;
          // A resend deduped by the daemon (same `once` key as the lost first send): its echo belongs to the first send and is already in the view, so this bubble would stay pending forever.
          if (lost) optimistic = dropPending(optimistic, id, key);
          lostCold.delete(id);
          if (c) app.ui.setToast("skipped" in c ? t("app.coldCache.skipped", { reason: reasonText(c.skipped) }) : t("app.coldCache.compacted", { tokens: c.tokens }));
          else if (wait?.toast) app.ui.closeToast();
          settle();
          return r;
        },
        (e) => {
          // The link dropped while the daemon digests: it still sends the prompt after the compact. The bubble stays (its echo replaces it) and the text is not given back, a resend would send it twice.
          const compacting = !!wait?.toast;
          settle();
          // Only when the daemon got the prompt and is compacting for it: it sends after the compact. Else (an offer not shown yet, a request never written) the prompt is not sent: the text goes back.
          const dropped = written && !(e as { code?: string }).code && (e as Error).message === "disconnected";
          if (wait && once && dropped && !compacting) lostCold.set(id, { once, text, images });
          else lostCold.delete(id);
          if (compacting && dropped) {
            app.ui.setToast(t("app.coldCache.lost"));
            return undefined;
          }
          optimistic = dropPending(optimistic, id, key);
          if (compacting) app.ui.closeToast();
          throw e;
        },
      );
  }

  /** Queued messages (GH-77): the daemon holds them; like sendPrompt, nothing waits for a reconnect. */
  function queueRequest<T = unknown>(msg: Request): Promise<T> {
    if (status() !== "connected") return Promise.reject(new Error(`the daemon is ${status()}`));
    return client().request<T>(msg);
  }

  /** The prompt handler of a session pane (App.tsx 2438-2450). */
  function promptOf(s: SessionInfo, v: SessionView, pend: Pending[] | undefined) {
    const deliver = (text: string, images: string[], cold?: "compact" | "send"): Promise<unknown> => {
      // A quick compact in place runs: the message waits in the daemon's queue and is sent when it ends.
      if (app.asides.compactingIds.has(s.id) || v.compacting) {
        // The daemon may hold this very message (the link dropped before the view showed the compact): a queued copy would send it twice, the once key does not.
        if (resentOf(s.id, text, images)) return sendPrompt(s.id, text, images, cold ?? "check");
        // Another message is taken: a later send of the lost text is a new one.
        return queueRequest({ type: "session.enqueue", sessionId: s.id, text, images }).then((r) => (lostCold.delete(s.id), r));
      }
      // While the /clear runs the message waits: its bubble shows now, it is sent once the tab follows (or the /clear ends without).
      if (!v.externalTurn && clearing(v, pend)) {
        if (status() !== "connected") return Promise.reject(new Error(`the daemon is ${status()}`));
        const key = pendingKey();
        optimistic = { ...optimistic, [s.id]: addPending(optimistic[s.id], app.conn.follows.views()[s.id], { key, text, images }) };
        (clearQueue[s.id] ??= []).push({ key, text, images });
        return Promise.resolve();
      }
      // The prompt box asks the daemon to check the cache (it answers with `cold` when Quick compact is worth offering).
      return sendPrompt(s.id, text, images, cold ?? "check");
    };
    // GH-1477: only a message the daemon took counts (not one held back for the cold cache, or run as a command).
    return (text: string, images: string[], cold?: "compact" | "send"): Promise<unknown> =>
      deliver(text, images, cold).then((r) => {
        const p = r as PromptResult | undefined;
        if (!p?.cold && !p?.local) app.alerts.prompted(s, text, images);
        return r;
      });
  }

  /** session.setModel, session.setPermissionMode, session.setEffort, session.setAgent: the reply carries the new SessionInfo. */
  async function configure(msg: ConfigureMsg): Promise<boolean> {
    setError(undefined);
    try {
      const before = app.conn.follows.views()[msg.sessionId]?.permissionMode ?? app.conn.infos[msg.sessionId]?.permissionMode;
      const { session } = await client().request<SetModelResult>(msg);
      app.conn.infos = { ...app.conn.infos, [session.id]: session };
      // The daemon drops auto to ask when the new model has no auto support.
      if (msg.type === "session.setModel" && before === "auto" && session.permissionMode !== "auto") app.ui.setToast(autoUnavailable(app.conn.modelsOf(engineOf(session), session.cwd), session.model));
      return true;
    } catch (e) {
      // The control shows the old value again: the reason must be seen, also on a phone and in a popup window (their error line is hidden).
      app.ui.setToast((e as Error).message);
      return false;
    }
  }

  // The daemon's settlement event updates every tab; `settled: false` means another tab answered first.
  async function respond(requestId: string, answer: PermissionAnswer) {
    setError(undefined);
    // Read before the reply: the settlement removes the request from the list.
    const w = app.alerts.waiting.find((x) => x.part.requestId === requestId);
    try {
      const r = await client().request<RespondResult>({ type: "permission.respond", requestId, ...answer });
      if (r?.settled && w?.part.type === "permission_request") app.alerts.approved(w.sessionId, w.part.tool, answer.decision);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function answer(requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>) {
    setError(undefined);
    try {
      await client().request<RespondResult>({ type: "question.respond", requestId, answers, ...(choices && { choices }) });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** The session tab of a first send the daemon took: the pending bubble, the panels' state and the tab itself move to the session. */
  function finishFirstSend(session: SessionInfo, from = app.workspaces.stored) {
    optimistic = movePending(optimistic, session.id);
    // GH-430: the panels keep their state across the first prompt: the Changes diff mode and each area's selected pane carry over to the session.
    const choice = sessionDiffChoice.get(NEW_TAB);
    if (choice) (sessionDiffChoice.set(session.id, choice), sessionDiffChoice.delete(NEW_TAB));
    const hist = app.panels.paneHist;
    if (hist[NEW_TAB]) {
      const { [NEW_TAB]: h, ...rest } = hist;
      app.panels.paneHist = { ...rest, [session.id]: h };
    }
    // The box of a left workspace starts empty next time.
    app.ws.unkeep((id) => id === NEW_TAB);
    sendCwd = undefined;
    // The user switched meanwhile: the session opens in the workspace the message was sent from, and the user stays. That workspace deleted: All.
    const to = app.workspaces.list.some((w) => w.id === from) ? from : ALL;
    if (to !== app.workspaces.stored) {
      app.workspaces.edit((m) => m.placeSession(to, session.id));
      return void app.conn.follows.background(session.id);
    }
    app.ws.openUi(session.id);
    app.ws.store.dispatch({ type: "created", id: session.id });
  }

  /**
   * Creates the session in a known project with the chosen start options and sends its first prompt or runs its first bash
   * mode command. Rejects when the session was not created.
   */
  async function createSession(cwd: string, opts: StartOptions, first: FirstMessage) {
    setError(undefined);
    if (status() !== "connected") throw new Error(`the daemon is ${status()}`);
    const key = pendingKey();
    const from = app.workspaces.stored;
    // The box keeps this project through a switch: the error of a failed send stays with its text.
    draftCwd = sendCwd = cwd;
    const perfMarks = firstSendMarks();
    // A retry is a new send: only its own failure may say the daemon took the message (the auto-open below waits for that).
    unprompted.sent = undefined;
    // GH-133: the bubble shows in this commit; the new-session card hides (it stays mounted, hidden, for its prompt box on a failure).
    // A command has no user bubble: its bash card shows once the session tab does.
    if (!("command" in first)) optimistic = { ...optimistic, [NEW_TAB]: addPending(undefined, undefined, { key, text: first.text, images: first.images }) };
    let listed = false;
    let done = false;
    try {
      // The new-session tab (and its draft) stays until the first prompt is taken.
      const session = await startSession(
        client().request,
        unprompted,
        cwd,
        { ...opts, draft: draftUpload },
        first,
        (s) => {
          app.conn.follows.sent(s.id);
          app.conn.infos = { ...app.conn.infos, [s.id]: s };
          optimistic = optimistic[NEW_TAB] ? { ...optimistic, [NEW_TAB]: optimistic[NEW_TAB].map((p) => ({ ...p, sessionId: s.id })) } : optimistic;
          // Listed (and so subscribed) before the prompt goes out: its echo can be in the view before the tab switches.
          if (!listed) (listed = true), void app.conn.refreshList();
        },
        () => void (draftUpload = rotateDraftToken()),
        perfMarks,
      );
      if (unprompted.local) optimistic = dropPending(optimistic, NEW_TAB, key);
      finishFirstSend(session, from);
      done = true;
      if (!("command" in first)) app.alerts.prompted(session, first.text, first.images);
    } catch (e) {
      optimistic = dropPending(optimistic, NEW_TAB, key);
      if (unprompted.sent && !unprompted.current) lost++;
      // The new-session card shows again after this render; its prompt box got the text back.
      requestAnimationFrame(() => newPrompt?.focus());
      // Silence from the daemon: check the socket now (a dead one is redialed) and say what happened.
      let error = e;
      if (e instanceof Error && e.message === "timed out") {
        app.conn.client?.probe();
        error = new Error(t("app.firstSend.noAnswer"));
      }
      // The box is not on screen after a switch: say it now.
      if (from !== app.workspaces.stored) app.ui.setToast(t("app.main.promptNotSent", { message: (error as Error).message }));
      throw error;
    } finally {
      void app.conn.refreshList();
      // The marks are reported once per first send, with the ones reached; the tab mark waits for the frame that shows the session tab.
      const report = () => {
        if (app.conn.settingsView?.perfMonitor) app.conn.client?.request({ type: "perf.client", marks: perfMarks.marks() }).catch(() => {});
      };
      if (done) requestAnimationFrame(() => (perfMarks.mark("firstSend.tab"), report()));
      else report();
    }
  }

  /** The new-session tab, starting in `cwd`: by default the active session's project, else the newest project. */
  /** `added`: the folder was just added and did not join the open workspace (the toast says why): no switch. */
  function newSession(cwd?: string, added = false) {
    if (cwd && !added) app.workspaces.reachCwd(cwd);
    const id = app.ws.activeId;
    const of = id && id !== NEW_TAB ? app.ws.sessionOf(ownerOf(id))?.cwd : undefined;
    if (cwd) sendCwd = undefined;
    draftCwd = defaultDraftCwd({ cwd, activeCwd: of && app.workspaces.has(of) ? of : undefined, startable, assistantCwd: app.conn.assistantCwd, current: draftCwd });
    // A maximized bottom panel would hide the draft.
    app.panels.bottomMax = false;
    app.ws.open(NEW_TAB);
    // autoFocus works only on the first mount; the tab may be open already, hidden. After the render shows it.
    raf(() => void newPrompt?.focus());
  }

  // A model without auto support takes the draft out of auto mode, like the daemon does for a session.
  function changeDraft(d: StartOptions) {
    // The draft shows a fallback engine (offeredStart): nothing picked for the other one carries over.
    const fell = start !== wanted;
    const picked = fell ? undefined : pick.mode;
    if (d.engine !== draft.engine) {
      // Another Engine has its own models, modes and effort levels.
      const offered = modesFor(d.engine!, "default");
      pick = { engine: d.engine, mode: picked && offered.includes(picked) ? picked : undefined };
      return;
    }
    const list = app.conn.modelsOf(draftEngine, draftProject);
    const lost = d.mode === "auto" && !list.some((m) => m.value === d.model && m.supportsAutoMode);
    if (lost) app.ui.setToast(autoUnavailable(list, d.model));
    // A field the user did not change stays as picked (absent: the Project's value or Default), so a change of mode does not pin the Project's values (GH-894).
    // A picked model or effort belongs to the Engine it was picked for: it pins that Engine, so a project switch cannot send it to another one.
    // A pick on a fallback pins the engine too, else the draft stays a fallback and drops the pick.
    const pins = fell || d.model !== draft.model || d.effort !== draft.effort;
    const kept = { engine: pins ? draft.engine : pick.engine, model: d.model !== draft.model ? d.model : fell ? undefined : pick.model, effort: d.effort !== draft.effort ? d.effort : fell ? undefined : pick.effort };
    // The mode of the draft before this pick: `draft` is derived and shows the new pick once `pick` is set.
    const modeBefore = draft.mode;
    pick = lost ? { ...d, ...kept, mode: "default" } : { ...d, ...kept, mode: d.mode === modeBefore ? picked : d.mode };
    // GH-722: the same other mode picked three times in a row in a new session suggests it as the Default permission mode.
    const mode = lost ? undefined : d.mode;
    if (mode && mode !== modeBefore && (SESSION_MODES as readonly string[]).includes(mode))
      offer("defaultMode", { mode, def: app.conn.sessionsMode ?? defaultMode, streak: streak(mode, "defaultMode"), label: t(MODE_KEYS[mode as PermissionMode].label) }, () => void client().request({ type: "settings.set", patch: { sessions: { defaultMode: mode as (typeof SESSION_MODES)[number] } } }).catch((e) => setError((e as Error).message)));
  }

  const upload = (owner: () => UploadOwner, uploadCwd?: string, rotate: () => void = () => {}) => async (file: File) => {
    const data = (await readDataUrl(file)).replace(/^data:[^,]*,/, "");
    // The session's side keeps the file: its Claude reads it there.
    return uploadWithRetry(async (o) => (await client().request<UploadResult>({ type: "fs.upload", name: file.name, data, ...o, ...(uploadCwd && { cwd: uploadCwd }) })).path, owner, rotate);
  };
  // Offline, a request would wait for the reconnect with no feedback; a reply that never comes times out.
  const search = (cwd: string) => (query: string) => (status() === "connected" ? client().request<FsSearchResult>({ type: "fs.search", cwd, query }, { timeoutMs: 10_000 }).then((r) => r.paths) : Promise.reject(new Error(`the daemon is ${status()}`)));

  return {
    get optimistic() {
      return optimistic;
    },
    set optimistic(v) {
      optimistic = v;
    },
    get prompted() {
      return prompted;
    },
    clearQueue,
    sendPrompt,
    queueRequest,
    promptOf,
    flushClearQueue,
    configure,
    respond,
    answer,
    createSession,
    newSession,
    get newPrompt() {
      return newPrompt;
    },
    set newPrompt(v) {
      newPrompt = v;
    },
    get draftCwd() {
      return draftCwd;
    },
    get sendCwd() {
      return sendCwd;
    },
    set draftCwd(v) {
      // Another project chosen in the box.
      if (v !== undefined && v !== sendCwd) sendCwd = undefined;
      draftCwd = v;
    },
    get pick() {
      return pick;
    },
    set pick(v) {
      pick = v;
    },
    get defaultMode() {
      return defaultMode;
    },
    set defaultMode(v) {
      defaultMode = v;
    },
    get draftShown() {
      return draftShown;
    },
    get startable() {
      return startable;
    },
    get offeredEngines() {
      return offeredEngines;
    },
    get draftProject() {
      return draftProject;
    },
    get draftEngine() {
      return draftEngine;
    },
    get engineEntry() {
      return engineEntry;
    },
    get draftModes() {
      return draftModes;
    },
    get draft() {
      return draft;
    },
    changeDraft,
    modesFor,
    get shownEngine() {
      return shownEngine;
    },
    get shownCaps() {
      return shownCaps;
    },
    get shownCwd() {
      return shownCwd;
    },
    get project() {
      return project;
    },
    get projectSession() {
      return projectSession;
    },
    get insert() {
      return insert;
    },
    set insert(v) {
      insert = v;
    },
    get dockInsert() {
      return dockInsert;
    },
    set dockInsert(v) {
      dockInsert = v;
    },
    get rewindTo() {
      return rewindTo;
    },
    set rewindTo(v) {
      rewindTo = v;
    },
    get revealHit() {
      return revealHit;
    },
    set revealHit(v) {
      revealHit = v;
    },
    get revealRun() {
      return revealRun;
    },
    set revealRun(v) {
      revealRun = v;
    },
    upload,
    get uploadDraft() {
      return upload(() => uploadOwnerFor(unprompted.current, draftProject as string, draftUpload), draftProject, () => void (draftUpload = rotateDraftToken()));
    },
    search,
    get signalOnly() {
      return signalOnly.current;
    },
  };
}
