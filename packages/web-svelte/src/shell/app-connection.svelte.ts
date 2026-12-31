// Connection slice: the socket, the session list, the settings projection, the follows (App.tsx 359-410, 432-436, 448-449, 459, 536-569, 587-610, 625-645, 862-998, 1053-1071, 1146-1161, 1557, 1618-1740, 2091-2101, 2231-2242).
import { ALL_CAPABILITIES, CODEX_OFF, DEFAULT_ENGINE, LOCAL_SIDE, engineCapabilities, engineOf, sideNotRunning, type ListResult, type ModelsResult, type SessionInfo, type SessionListItem, type SettingsResult, type SubscribeResult, type UpdateCheckResult, type FsReadResult, type FsMediaResult, type PlanUsage, type CodexAccountResult, type RecentProject, type Worktree, type Engine, type PermissionMode } from "@claude-ui/protocol";
import { clearDrafts, loadDraft, loadDraftImages, NEW_TAB_DRAFT, saveDraft, saveDraftImages } from "@web/drafts.ts";
import { announceDraft, flushDrafts } from "@web/use-draft.ts";
import { t } from "@/lib/runes/i18n.svelte";
import { clearSaved } from "@web/editor-persist.ts";
import { forgetArtifactSelection } from "@web/artifact-selection.ts";
import { hashId, without } from "@web/app-shell.ts";
import { connect, type ConnectionStatus, type RequestError } from "@web/client.ts";
import { applyListReply } from "@web/list-delta.ts";
import { createModelCatalogue, type ModelSource } from "@web/model-catalogue.ts";
import { NEW_SESSION_MODES } from "@web/new-session.ts";
import { nextReloadFailed } from "@web/plugins.ts";
import { cleanTitle } from "@web/pasted-text.ts";
import { accountScopeOf } from "@web/project-settings.ts";
import { pushSubscription, sendSubscription } from "@web/push.ts";
import { sideLookup } from "@web/side-info.ts";
import { openAssistantTarget } from "@web/assistant-open.ts";
import { FOCUS_TAB, NEW_TAB, projectName, isHidden, lacksCodex, setAssistantCwd, staleTabs } from "@web/tabs.ts";
import { ownerOf } from "@web/pane-ref.ts";
import { agentLinks, sameLinks, type AgentLinks } from "@web/workers.ts";
import { projectCwd, projectOf } from "@web/sessions.ts";
import { createSessionFollow, type Effect } from "@web/session-follow.ts";
import { applySettingsChanged, fromSettingsGet, publishSettings, type SettingsView } from "@web/settings-projection.ts";
import type { UpdateInfo } from "@web/update.ts";
import { nextUpdate, undismissUpdate } from "@/chrome/update.ts";
import { labels } from "@/lib/runes/labels.svelte";
import { flushSync, untrack } from "svelte";
import type { Hydrated } from "@web/view-cache.ts";
import type { App, Client, ConnSlice, ToastInput } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";
import type { ModelInfo } from "@claude-ui/protocol";
import type { ModelFooterProps } from "@/composer/toolbar.types.ts";
import type { SessionView } from "@web/store.ts";

export function createConn(app: App): ConnSlice {
  let client = $state.raw<Client>();
  let status = $state.raw<ConnectionStatus>("reconnecting");
  let error = $state.raw<string>();
  let views = $state.raw<Record<string, SessionView>>({});
  let olderLoading = $state.raw<Record<string, boolean>>({});
  let synced = $state.raw(false);
  /** Sessions whose reconnect catch-up is on its way (the "Syncing" indicator, GH-1192). */
  let syncing = $state.raw<Record<string, boolean>>({});
  let infos = $state.raw<Record<string, SessionInfo>>({});
  let titles = $state.raw<Record<string, string>>({});
  let failedTabs = $state.raw<ReadonlySet<string>>(new Set());
  /** Those the daemon refused because their Engine is off. */
  let offTabs = $state.raw<ReadonlySet<string>>(new Set());
  let list = $state.raw<SessionListItem[]>([]);
  let listLoaded = $state.raw(false);
  let listCached = $state.raw(false);
  let projects = $state.raw<string[]>([]);
  let assistantCwd = $state.raw<string>();
  let recentProjects = $state.raw<RecentProject[]>([]);
  let sides = $state.raw<ListResult["sides"]>();
  let docker = $state.raw<ListResult["docker"]>();
  let ssh = $state.raw<ListResult["ssh"]>();
  let cwdSides = $state.raw<Record<string, string>>({});
  let origins = $state.raw<Record<string, string>>({});
  let worktrees = $state.raw<Record<string, Worktree[]>>({});
  let newModes = $state.raw<PermissionMode[]>(NEW_SESSION_MODES);
  let engines = $state.raw<NonNullable<ListResult["engines"]>>([]);
  let sideEngines = $state.raw<NonNullable<ListResult["sideEngines"]>>({});
  let settingsView = $state.raw<SettingsView>();
  let settingsChanged = $state.raw(0);
  let configChanged = $state.raw<Record<string, number>>({});
  let reloadFailed = $state.raw<Set<string>>(new Set());
  let reposSeq = $state.raw(0);
  /** The last word of each machine (Side id) on the login of its Codex (Settings › Engines). */
  let codexAccounts = $state.raw<Record<string, CodexAccountResult>>({});
  /** Per machine: the last push said "signed out". */
  const codexOut: Record<string, boolean | undefined> = {};
  let plan = $state.raw<PlanUsage | null>(null);
  let accountUsage = $state.raw<Record<string, PlanUsage | null>>({});
  let engineUsage = $state.raw<Record<string, PlanUsage | null>>({});
  let update = $state.raw<UpdateInfo>();
  let updateShown = $state.raw(0);
  let stale = $state.raw<string>();
  let staleDismissed: string | undefined;
  let catTick = $state.raw(0);
  // Tabs restored from storage, checked against the first session list: a stale one would show "Untitled".
  let restored: string[] | undefined;
  /** The `version` and the session rows of the last applied list: the next request sends the version and gets only the changed rows (GH-767). Not cleared on a reconnect: the daemon holds versions. */
  let listVersion: string | undefined;
  let listRows: ListResult["sessions"] | undefined;
  let listFull: ListResult | undefined;
  /** One list request in flight, at most one more queued behind it: concurrent triggers share it, so replies cannot arrive out of order. */
  let listFlight: Promise<void> | undefined;
  let listQueued: Promise<void> | undefined;
  const linksCache = new Map<string, AgentLinks>();

  const lbl = labels();
  const sideOf = $derived(sideLookup(sides, cwdSides, lbl.current.sides));
  const listShown = $derived(listLoaded || listCached);
  const sideState = {
    of: (cwd: string) => sides?.find((x) => x.id === sideOf.sideOf(cwd)),
    act: (side: string, setup?: "needed" | "updateRemote") => void client?.request(setup === "updateRemote" ? { type: "side.updateRemote", side } : { type: "side.start", side, ...(setup && { setup }) }).catch(() => {}),
  };
  // Model lists per Engine (ADR 0012): see model-catalogue.ts. A list of a folder on a side is per side (that side's OpenCode has its own providers).
  const catalogue = createModelCatalogue({ fetch: (engine, cwd) => client!.request<ModelsResult>({ type: "models.list", engine, ...(cwd && { cwd }) }).then((r) => r.models) });
  $effect(() => catalogue.subscribe(() => (catTick += 1)));

  const enginesOf = (cwd?: string) => (cwd && sideEngines[cwdSides[cwd] ?? ""]) || engines;
  /** The machines (Side ids) that offer Codex. */
  const withCodex = (hub: typeof engines, bySide: typeof sideEngines) => [["", hub] as const, ...Object.entries(bySide)].filter(([, list]) => list.some((e) => e.engine === "codex")).map(([side]) => side);
  /** The session's Engine is turned off on its machine: the daemon said so, or the machine offers it no more. */
  function engineOff(id: string): boolean {
    if (offTabs.has(id)) return true;
    const s = app.ws.sessionOf(id);
    if (!s || engineOf(s) !== "codex") return false;
    const side = sideOf.sideOf(s.cwd);
    return lacksCodex(side === LOCAL_SIDE ? engines : sideEngines[side]);
  }
  const sourceOf = (engine: Engine, cwd?: string): ModelSource => ({ engine, capabilities: engineCapabilities({ engine, capabilities: enginesOf(cwd).find((e) => e.engine === engine)?.capabilities ?? ALL_CAPABILITIES }), side: cwd ? cwdSides[cwd] : undefined, cwd });
  const modelsOf = (engine: Engine, cwd?: string): ModelInfo[] => (void catTick, catalogue.list(sourceOf(engine, cwd)));
  const modelFooterOf = (engine: Engine, cwd?: string): ModelFooterProps | undefined => {
    const src = sourceOf(engine, cwd);
    const error = (void catTick, catalogue.error(src));
    if (!src.capabilities.providers && error === undefined) return undefined;
    return { error, onRetry: () => catalogue.retry(src), onConnect: src.capabilities.providers ? () => app.cmds.openSettingsGroup("engines") : undefined };
  };

  /** The session this page shows by its URL: the hash session, or in a Popup window the owner of its target (an Aside popup is held as an Aside instead). */
  const shownHashId = () => (app.popup ? (app.popup.aside ? undefined : ownerOf(app.popup.target)) : hashId());
  // Which sessions this page follows and how (hold, background, resync, paging); `views` mirrors its views. The shell performs the effects of its events.
  const follows = createSessionFollow({
    client: () => client,
    listed: (id) => list.find((s) => s.id === id),
    isLocal: (id) => (sideOf.sideOf(list.find((x) => x.id === id)?.cwd ?? infos[id]?.cwd ?? "") ?? LOCAL_SIDE) === LOCAL_SIDE,
    shownAs: (id) => (shownHashId() === id ? "hash" : app.asides.asides.some((a) => a.id === id) ? "aside" : app.bubble?.shownId === id ? "bubble" : app.ws.store.get().tabs.includes(id) ? "tab" : undefined),
    kept: (id) => app.ws.kept.includes(id),
    hashId: () => shownHashId(),
    unread: (id) => app.tabs.unread.has(id),
    pageVisible: () => document.visibilityState === "visible",
    onScreen: (id) => app.split.visibleIds.includes(id),
    // View cache (S10): a follow of a session without a view reads its cached view first; absent without a cache.
    get readCached() {
      return app.cache.readCached;
    },
    refreshList: () => refreshList(),
    replied: (id, r) => followReplied(id, r),
    dropped: (id) => followDropped(id),
    gone: (id) => {
      const shown = app.ws.store.get().active === id;
      const cwd = app.ws.sessionOf(id)?.cwd;
      const moved = rescueDraft(id, cwd, shown);
      forget(id);
      if (!moved || !shown) return;
      app.send.newSession(cwd);
      error = t("app.main.sessionGone");
    },
    failed: (ids, message, code) => followFailed(ids, message, code),
    error: (message) => (error = message),
  });
  const offFollows = follows.onChange(() => {
    views = follows.views();
    olderLoading = follows.olderLoadingMap();
    synced = follows.synced();
    syncing = follows.syncingMap();
  });
  $effect(() => offFollows);

  // Unpaired: the drafts of this browser go with its token (drafts.ts).
  watch(
    () => status,
    () => {
      if (status !== "unauthorized") return;
      listVersion = listRows = undefined;
      // The cache goes with the token (a wrong or revoked token must not leave a session's text on this device).
      app.cache.destroy();
      clearDrafts();
      app.panels.editors.forget();
      clearSaved();
    },
  );

  function refreshList(): Promise<void> {
    if (!listFlight) return (listFlight = loadList().finally(() => (listFlight = undefined)));
    return (listQueued ??= listFlight.then(() => ((listQueued = undefined), refreshList())));
  }

  /** Sets everything a list reply (or the cached list, `gen` undefined) shows. A real reply (`gen`) also closes the tabs of a removed project and decides the guide. */
  function applyList(reply: ListResult, sessions: ListResult["sessions"], gen?: number) {
    const { projects: listedProjects, recentProjects: listedRecent = [], permissionModes, engines: listedEngines, sideEngines: listedSideEngines, sides: listedSides, docker: listedDocker, ssh: listedSsh, cwdSides: listedCwdSides = {}, origins: listedOrigins = {}, worktrees: listedWorktrees = {} } = reply;
    // Codex was turned off or on: a session that is hidden now keeps its tab and its title, one that failed to open meanwhile is asked again.
    const next = listedEngines ?? engines;
    const nextSides = listedSideEngines ?? {};
    const codexGone = (s: { engine?: Engine; cwd: string }) => {
      const side = listedCwdSides[s.cwd] ?? cwdSides[s.cwd] ?? LOCAL_SIDE;
      return engineOf(s) === "codex" && lacksCodex(side === LOCAL_SIDE ? next : nextSides[side]);
    };
    if (gen !== undefined) {
      app.cache.newer();
      // A project removed here or by another client: its session tabs close (they would show a session no longer listed).
      // The page-load hash session is kept on the first list: its own subscribe forgets it when unknown, and addProject may add its project.
      const listed = new Set(sessions.map((s) => s.id));
      const first = restored !== undefined;
      app.ws.closeTabs(new Set(list.filter((s) => !listed.has(s.id) && !listedProjects.includes(projectCwd(s.cwd)) && !(first && s.id === shownHashId()) && !codexGone(s)).map((s) => s.id)));
    }
    const kept = list.filter(codexGone);
    if (kept.length) titles = { ...titles, ...Object.fromEntries(kept.map((s) => [s.id, s.title])) };
    const had = withCodex(engines, sideEngines);
    const newlyOn = withCodex(next, nextSides).filter((x) => !had.includes(x));
    const codexIsBack = newlyOn.length > 0;
    const back = codexIsBack ? [...offTabs] : [];
    // The reason is gone.
    if (codexIsBack && error?.includes(CODEX_OFF)) error = undefined;
    if (gen !== undefined && listedSides?.some((s) => s.state === "ready" && error?.includes(sideNotRunning(s.label)))) error = undefined;
    list = sessions.map((s) => ({ ...s, title: cleanTitle(s.title) }));
    projects = listedProjects;
    assistantCwd = reply.assistant?.cwd;
    setAssistantCwd(assistantCwd);
    if (gen !== undefined) app.guide.decide(listedProjects.length);
    recentProjects = listedRecent;
    sides = listedSides;
    docker = listedDocker;
    ssh = listedSsh;
    cwdSides = listedCwdSides;
    origins = listedOrigins;
    worktrees = listedWorktrees;
    if (gen !== undefined) listLoaded = true;
    else listCached = true;
    if (permissionModes) newModes = permissionModes;
    engines = next;
    if (back.length) follows.resubscribe(back);
    sideEngines = nextSides;
    // What a Side said about its models while its Codex was off.
    for (const side of newlyOn) if (side) retryCodexModels(side);
  }

  /** `whole`: ask without `since` (a delta that could not be applied). */
  async function loadList(whole = false): Promise<void> {
    const gen = follows.connection();
    try {
      const since = whole ? undefined : listVersion;
      const reply = await client!.request<ListResult>({ type: "session.list", since: since ?? "" });
      const rows = reply.delta && since !== listVersion ? undefined : applyListReply(listRows, reply);
      if (!rows) {
        listVersion = listRows = undefined;
        return loadList(true);
      }
      listRows = rows;
      listVersion = reply.version;
      const sessions = rows;
      applyList(reply, sessions, gen);
      {
        const { delta: _d, ids: _i, ...plain } = reply;
        listFull = { ...plain, sessions };
        app.cache.markList();
      }
      if (restored) {
        // The page-load hash session is left out: its project may be removed (not listed); its own subscribe forgets it when unknown.
        for (const id of new Set(staleTabs(restored.filter((id) => id !== shownHashId()), new Set(sessions.map((s) => s.id))).map(ownerOf))) if (!isHidden(id, engines)) forget(id);
        restored = undefined;
      }
      // A side that became ready asks its failed follows again; live sessions are followed so their unread markers update (background: no hold on the CLI).
      follows.listReplied(gen, sessions, (reply.sides ?? []).filter((x) => x.state === "ready").map((x) => x.id));
    } catch (e) {
      if ((e as Error).message !== "disconnected") error = (e as Error).message;
    }
  }

  /** A subscribe reply: what the shell keeps of it besides the view. */
  function followReplied(id: string, r: SubscribeResult) {
    app.cache.newer();
    infos = { ...infos, [id]: r.session };
    if (failedTabs.has(id)) failedTabs = new Set([...failedTabs].filter((x) => x !== id));
    if (offTabs.has(id)) offTabs = new Set([...offTabs].filter((x) => x !== id));
    app.ws.store.dispatch({ type: "heirReplied", id });
    if (r.title) titles = { ...titles, [id]: cleanTitle(r.title) };
  }
  /** One toast and one state update for a burst of failed subscribes (a stopped side fails every one of its sessions at once). */
  function followFailed(ids: string[], message: string, code?: string) {
    // The session says it in its own place.
    if (code === "engine_off") offTabs = new Set([...offTabs, ...ids]);
    else error = message;
    if (!ids.every((x) => failedTabs.has(x))) failedTabs = new Set([...failedTabs, ...ids]);
  }
  /** The session has no view any more. */
  function followDropped(id: string) {
    infos = without(infos, id);
    if (failedTabs.has(id)) failedTabs = new Set([...failedTabs].filter((x) => x !== id));
    if (offTabs.has(id)) offTabs = new Set([...offTabs].filter((x) => x !== id));
  }

  /** Toasts about drafts: one after the other, each names its project. */
  let draftToasts = $state.raw<ToastInput[]>([]);
  $effect(() => {
    const [next, ...rest] = draftToasts;
    if (!next || app.ui.toast) return;
    draftToasts = rest;
    app.ui.setToast(next);
  });
  /**
   * The unsent message of a session the daemon no longer has (a restart drops one without a turn): moved to the new-session box when that holds
   * nothing, else kept under its key. Never joined with another text. True: moved.
   */
  function rescueDraft(id: string, cwd: string | undefined, shown: boolean): boolean {
    flushDrafts();
    // A box saves its images in an effect.
    flushSync();
    const text = loadDraft(id);
    const images = loadDraftImages(id);
    if (!text && !images.length) return false;
    // A command of the bash mode is only in the box; a first message on its way can come back to it. A Popup window has no such box.
    const used = !cwd || app.popup || loadDraft(NEW_TAB_DRAFT) || loadDraftImages(NEW_TAB_DRAFT).length || app.send.newPrompt?.value.trim() || app.send.optimistic[NEW_TAB]?.length;
    const project = cwd ? projectName(projectOf(cwd, worktrees)) : t("app.main.unknownProject");
    if (used) {
      const message = t("app.main.draftKept", { project });
      draftToasts = [...draftToasts, text ? { message, action: { label: t("app.prompt.copy"), onClick: () => app.ui.copyText(text, "message") } } : message];
      return false;
    }
    app.send.draftCwd = cwd;
    saveDraft(NEW_TAB_DRAFT, text);
    saveDraftImages(NEW_TAB_DRAFT, images);
    saveDraft(id, "");
    saveDraftImages(id, []);
    announceDraft(NEW_TAB_DRAFT);
    const message = t("app.main.draftMoved", { project });
    draftToasts = [...draftToasts, shown ? message : { message, action: { label: t("app.back.open"), onClick: () => app.send.newSession(cwd) } }];
    return true;
  }

  /** `deleted`: removed on purpose (this or another tab), so no "no longer exists" error. */
  function forget(sessionId: string, deleted = false) {
    // Gone from the daemon: nothing of it stays in the view cache.
    app.cache.remove(sessionId);
    // An Aside deleted elsewhere (another tab closed it): its popup goes.
    if (app.asides.asides.some((x) => x.id === sessionId)) {
      app.asides.asides = app.asides.asides.filter((x) => x.id !== sessionId);
      // Its Popup window is that popup. A window the browser does not let close says that it is gone; so does one whose Aside a restart dropped, which can hold an unsent message.
      if (deleted && app.popup?.aside) window.close();
    }
    follows.drop(sessionId, { unsubscribe: false });
    app.send.optimistic = without(app.send.optimistic, sessionId);
    list = list.filter((s) => s.id !== sessionId);
    forgetArtifactSelection(sessionId);
    delete app.send.clearQueue[sessionId];
    // Its pane tabs go with it (its file tabs go back to Files through the effect on `tabs`); the shown session's neighbour becomes active when it was deleted.
    const before = app.ws.store.get().active;
    app.ws.unkeep((id) => id === sessionId);
    app.ws.store.dispatch({ type: "forget", id: sessionId, deleted });
    app.workspaces.edit((m) => m.forgetOwners(new Set([sessionId])));
    if (deleted && app.ws.store.get().active && app.ws.store.get().active !== before) app.ws.afterOpen(before);
  }

  /** Performs what the follow module's event rules decided for a batch. */
  function perform(effects: Effect[]) {
    for (const f of effects) {
      if (f.type === "clearMoved") (app.ws.follow(f.from, f.to), app.bubble.followClear(f.from, f.to));
      else if (f.type === "notify" || f.type === "offerPush" || f.type === "offerContextBreakdown") app.alerts.effect(f);
      else void refreshList();
    }
  }

  const globalKey = () => accountScopeOf({ overrides: undefined, cwdSides, worktrees, account: settingsView?.claudeAccount ?? "", accounts: settingsView?.claudeAccounts ?? [] }, undefined).key;

  /** Asks for the model list of the Codex of a machine again. One nobody asked for starts no Codex. */
  function retryCodexModels(side = LOCAL_SIDE) {
    const cwd = Object.keys(cwdSides).find((c) => cwdSides[c] === side);
    if (side !== LOCAL_SIDE && !cwd) return;
    const src = sourceOf("codex", side === LOCAL_SIDE ? undefined : cwd);
    if (catalogue.error(src) || catalogue.list(src).length) catalogue.retry(src);
  }

  /** The connection and everything hanging off it; returns the teardown. */
  function connectApp(): () => void {
    const c = connect({
      // One task applies every event received since the last one: one render for the batch, the side rules per event in arrival order.
      onEvents: (es) => perform(follows.apply(es)),
      onSessionsChanged: (m) => {
        reposSeq += 1;
        if (m.deleted) forget(m.deleted, true);
        if (m.resubscribe) follows.resubscribe(m.resubscribe);
        void refreshList();
      },
      onPlanUsage: (u) => (app.cmds.noteStatus(globalKey(), u), (plan = u)),
      onAccountUsage: (key, u) => (app.cmds.noteStatus(key, u), (accountUsage = { ...accountUsage, [key]: u })),
      onEngineUsage: (engine, u, side = LOCAL_SIDE) => (engineUsage = { ...engineUsage, [`${side}|${engine}`]: u }),
      onProvidersChanged: catalogue.providersChanged,
      onCodexAccount: (r, side = LOCAL_SIDE) => {
        codexAccounts = { ...codexAccounts, [side]: r };
        const state = r.account?.state;
        if (!state || state === "stopped") return;
        // Codex can list other models with another login. The first push can be the first change, too.
        const out = state === "signedOut";
        if (out !== codexOut[side]) retryCodexModels(side);
        codexOut[side] = out;
      },
      onSettingsChanged: (m) => {
        const codex = settingsView?.codexSetup;
        publishSettings(m.settings, "changed");
        settingsView = applySettingsChanged(settingsView, m);
        settingsChanged += 1;
        reposSeq += 1;
        // Another Codex binary, or turned on: its model list, or the error of it, is of the old one. A list nobody asked for starts no Codex.
        if (settingsView.codexSetup !== codex) retryCodexModels();
      },
      onUpdate: (m) => (update = nextUpdate(update, m)),
      onStale: (note) => {
        if (staleDismissed !== note) stale = note;
      },
      // Not on the page's first connection: the offer comes from a reconnect or the next time the page shows.
      onSlept: () => app.alerts.noteSlept(),
      onScheduleChanged: () => app.scheduled.bump(),
      onConfigChanged: (m) => {
        if (m.kind === "addons") return void (app.addons.addonsRev += 1);
        // The Claude login or account changed: the daemon dropped its model list.
        if (m.kind === "models") return void c.request<ModelsResult>({ type: "models.list" }).then((r) => catalogue.setDaemonList(r.models), () => {});
        configChanged = { ...configChanged, [m.cwd]: (configChanged[m.cwd] ?? 0) + 1 };
        reloadFailed = nextReloadFailed(reloadFailed, m.reloadFailed);
      },
      // The Assistant's ui_open (GH-726): the main window opens the place; a Popup window leaves it to the main one.
      onAssistantOpen: (m) => {
        if (app.popup) return;
        openAssistantTarget(m.target, {
          openSettingsGroup: (g) => app.cmds.openSettingsGroup(g),
          openSettings: () => (app.cmds.settingsOpen = true),
          openSession: (id) => (app.ws.open(id), app.ws.bumpScroll(id)),
          openFocus: () => app.ws.open(FOCUS_TAB),
          openProjectSettings: (cwd) => (app.actions.projectSettings = { open: true, cwd }),
        });
      },
      onOpen: (hello) => {
        app.scheduled.bump();
        // Clean up tabs (GH-378): every session tab is "loading" until this connection's first list reply. Per-connection resets and the cache-independent
        // requests run now, before the daemon's burst after the hello is handled.
        const gen = follows.opened(hello);
        // The daemon sends its update state right after the connect; a restarted one has none.
        update = undefined;
        stale = undefined;
        catalogue.reconnected();
        // Models first: the subscribe replays come before later replies, and the toolbar needs the model names and effort levels.
        c.request<ModelsResult>({ type: "models.list" }).then(
          (r) => catalogue.setDaemonList(r.models),
          (e: Error) => void (e.message !== "disconnected" && (error = `models: ${e.message}`)),
        );
        c.request<SettingsResult>({ type: "settings.get" }).then((r) => (publishSettings(r.settings, "get"), (settingsView = fromSettingsGet(r)))).catch(() => {});
        // View cache (GH-771): it checks the daemon of the cache and calls `resume` once the check is done. Without a hello (older daemon) nothing is known: keep.
        if (hello && app.cache.onHello(hello, gen, resume)) return;
        resume();
        function resume() {
          // The resync of a reconnect: the list and the shown sessions first; the background views and the repos follow once they settled (GH-760).
          void follows.resync();
          void pushSubscription().then((sub) => {
            app.alerts.pushOn = !!sub;
            if (sub) sendSubscription(c, sub).catch(() => {});
          });
        }
      },
      onStatus: (s) => (status = s),
    });
    client = c;
    // Picks up sessions started in the terminal CLI meanwhile.
    const onFocus = () => void refreshList();
    window.addEventListener("focus", onFocus);
    // Notification click (sw.js): open the session at the bottom.
    const onWorkerMessage = (e: MessageEvent) => {
      // A Popup window never takes a notification click: the main window does.
      if (app.popup || e.data?.type !== "open" || typeof e.data.sessionId !== "string") return;
      const id: string = e.data.sessionId;
      app.ws.open(id);
      if (typeof e.data.backPart === "string") return void (app.asides.revealBack = { sessionId: id, partId: e.data.backPart });
      app.ws.bumpScroll(id);
    };
    navigator.serviceWorker?.addEventListener("message", onWorkerMessage);
    return () => {
      window.removeEventListener("focus", onFocus);
      navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
      c.close();
    };
  }

  return {
    get client() {
      return client;
    },
    get status() {
      return status;
    },
    get connected() {
      return status === "connected";
    },
    get error() {
      return error;
    },
    set error(v) {
      error = v;
    },
    follows,
    get views() {
      return views;
    },
    get olderLoading() {
      return olderLoading;
    },
    get syncing() {
      return syncing;
    },
    get synced() {
      return synced;
    },
    get infos() {
      return infos;
    },
    set infos(v) {
      infos = v;
    },
    get titles() {
      return titles;
    },
    set titles(v) {
      titles = v;
    },
    get failedTabs() {
      return failedTabs;
    },
    set failedTabs(v) {
      failedTabs = v;
    },
    get list() {
      return list;
    },
    set list(v) {
      list = v;
    },
    get listLoaded() {
      return listLoaded;
    },
    get listCached() {
      return listCached;
    },
    get listShown() {
      return listShown;
    },
    get projects() {
      return projects;
    },
    set projects(v) {
      projects = v;
    },
    get assistantCwd() {
      return assistantCwd;
    },
    get recentProjects() {
      return recentProjects;
    },
    get sides() {
      return sides;
    },
    get docker() {
      return docker;
    },
    get ssh() {
      return ssh;
    },
    get cwdSides() {
      return cwdSides;
    },
    get origins() {
      return origins;
    },
    get worktrees() {
      return worktrees;
    },
    get engines() {
      return engines;
    },
    get sideEngines() {
      return sideEngines;
    },
    get newModes() {
      return newModes;
    },
    get settingsView() {
      return settingsView;
    },
    set settingsView(v) {
      settingsView = v;
    },
    get lastEngine() {
      return settingsView?.lastEngine ?? DEFAULT_ENGINE;
    },
    get sessionsMode() {
      return settingsView?.sessionsMode;
    },
    get workerNotices() {
      return settingsView?.workerNotices ?? true;
    },
    get ignoreSubmodules() {
      return settingsView?.ignoreSubmodules ?? false;
    },
    get computerAwake() {
      return settingsView?.computerAwake;
    },
    get chromeOn() {
      return settingsView?.chromeOn;
    },
    get visualizeOn() {
      return settingsView?.visualizeOn ?? false;
    },
    get claudeAccount() {
      return settingsView?.claudeAccount ?? "";
    },
    get claudeAccounts() {
      return settingsView?.claudeAccounts ?? [];
    },
    get claudeEnvToken() {
      return settingsView?.claudeEnvToken ?? false;
    },
    get appEditors() {
      return settingsView?.appEditors;
    },
    get settingsChanged() {
      return settingsChanged;
    },
    get configChanged() {
      return configChanged;
    },
    get reloadFailed() {
      return reloadFailed;
    },
    set reloadFailed(v) {
      reloadFailed = v;
    },
    get reposSeq() {
      return reposSeq;
    },
    set reposSeq(v) {
      reposSeq = v;
    },
    get plan() {
      return plan;
    },
    get codexAccounts() {
      return codexAccounts;
    },
    get accountUsage() {
      return accountUsage;
    },
    get engineUsage() {
      return engineUsage;
    },
    get update() {
      return update;
    },
    set update(v) {
      update = v;
    },
    get updateShown() {
      return updateShown;
    },
    get stale() {
      return stale;
    },
    set stale(v) {
      stale = v;
    },
    dismissStale() {
      staleDismissed = stale;
      stale = undefined;
    },
    get sideOf() {
      return sideOf;
    },
    sideState,
    /** `{side}` of a session cwd for a path-routed request; nothing when the cwd's side is unknown (the path picks it). */
    sideArg: (cwd) => (Object.hasOwn(cwdSides, cwd) ? { side: cwdSides[cwd]! } : {}),
    catalogue,
    sourceOf,
    modelsOf,
    modelFooterOf,
    /** The model picker's footer of an Engine with providers: a link to its settings, and the load error with Retry. */
    modelFooterProps(engine, cwd) {
      const f = modelFooterOf(engine, cwd);
      return { modelsError: f?.error, onModelsRetry: f?.onRetry, onModelsConnect: f?.onConnect };
    },
    enginesOf,
    engineOff,
    get models() {
      return modelsOf(DEFAULT_ENGINE);
    },
    request: ((m, o) => client!.request(m, o)) as ConnSlice["request"],
    refreshList,
    applyList,
    setListCursor(rows, version, full) {
      listRows = rows;
      listVersion = version;
      listFull = full;
    },
    get listFull() {
      return listFull;
    },
    forget,
    perform,
    globalKey,
    async checkUpdate() {
      const r = await client!.request<UpdateCheckResult>({ type: "update.check" });
      const latest = r.latest;
      if (latest) {
        undismissUpdate();
        update = update?.version === latest ? update : { version: latest, current: r.current };
        updateShown += 1;
      }
      return r;
    },
    // The session's side reads the file: an uploads path is no project cwd, so the path alone picks a side only when one side runs.
    visualizeRead: (path, cwd) => (client?.request<FsReadResult>({ type: "fs.read", path, ...(Object.hasOwn(cwdSides, cwd) ? { side: cwdSides[cwd]! } : {}) }) ?? Promise.reject(new Error("not connected"))).then((r) => r.content),
    // `sessionId`: the daemon also serves a file of that session's uploads folder or Claude scratchpad (outside the roots).
    fileImage: (path, cwd, sessionId) => client!.request<FsMediaResult>({ type: "fs.media", path, ...(sessionId && { sessionId }), ...(Object.hasOwn(cwdSides, cwd) ? { side: cwdSides[cwd]! } : {}) }).then((m) => m.url),
    /** Orchestration links per session, the previous object while equal: panes do not re-render on every event. */
    linksOf(id) {
      const l = sameLinks(linksCache.get(id), agentLinks(list, views, id));
      linksCache.set(id, l);
      return l;
    },
    /** The page reads the view cache first (at most 300 ms), then connects; the cached state is committed before any socket event. Without a cache: at once. */
    start() {
      // The tabs of every workspace: those of deleted sessions go at the first list.
      restored = untrack(() => [...app.ws.tabs, ...app.workspaces.saved().flatMap((s) => s.tabs)]);
      if (!app.cache.enabled) return connectApp();
      let off = false;
      let stop: (() => void) | undefined;
      const go = (h?: Hydrated) => {
        if (off) return;
        stop = connectApp();
        // Committed in this same task, right after connect() (the client exists for what the cached render mounts): no socket event can run before it, so the cached view
        // is in the DOM before "connected"; a plain state write would let a fast socket open batch "connected" into the first cached render.
        if (h) flushSync(() => app.cache.applyHydrated(h));
      };
      app.cache.hydrate().then(go, () => go());
      return () => {
        off = true;
        stop?.();
      };
    },
  };
}
