// Commands slice: the command list, palette, shortcuts, prefix key, quick open, find in files, config dialogs, plan meter (App.tsx App(): 368-395, 528, 640, 720-727, 1591-1599, 2037-2042, 2955-2990, 3379-3392, 3428-3430, 3482-3520, 3585-3776, 3805-3860).
import { touchPrimaryNow } from "@/chrome/tabs-bar.ts";
import { LOCAL_SIDE, capabilitiesOf, continuedOf, engineOf, quickCompactOf, type FsGrepResult, type Engine, type FsReplaceResult, type McpListResult, type PermissionMode, type PlanUsage, type SessionForkResult, type SessionShareResult, type SlashCommand } from "@claude-ui/protocol";
import { appCommands, shortcutFor } from "@web/app-commands.ts";
import { askCommitBox } from "@web/commit-ask.ts";
import { choose, dialogArg, dialogOf, sessionCwd, withDialogCommands, type CommandRow, type DialogName } from "@web/commands.ts";
import { slashRows } from "@/composer/slash-rows.ts";
import { foldedTag } from "@web/discussions.ts";
import { fileMention } from "@web/files.ts";
import { selectionQuery } from "@web/find-in-files.ts";
import { isImeKey } from "@web/ime.ts";
import { flipSide, saveLayout } from "@web/layout.ts";
import { LEADER_MS, leaderStep } from "@web/leader.ts";
import { markKeyUsed, resetAllKeyTips } from "@web/key-tips.ts";
import { ALL } from "@web/workspaces.ts";
import { paletteOrder, statusIcon, statusLabel } from "@web/mcp.ts";
import { promptPreview } from "@web/assistant-requests.ts";
import { noticeMarker, peerText } from "@web/notice-marker.ts";
import { askPanel } from "@web/panel-ask.ts";
import { inDir } from "@web/paths.ts";
import { isPaneRef } from "@web/pane-ref.ts";
import type { PaletteItem } from "@web/palette-types.ts";
import { GLOBAL_ROW } from "@web/plan-meter-logic.ts";
import { accountScopeOf, overridesOf, overridesRequest } from "@web/project-settings.ts";
import { offer } from "@web/recommendations.ts";
import { foregroundShells } from "@web/status-totals.ts";
import { displayTitle, resumeSearchText, projectOf } from "@web/sessions.ts";
import { OPEN_SETTINGS_EVENT, saveGroup as saveSettingsGroup } from "@web/settings-group.ts";
import { matchesKey } from "@web/shortcuts.ts";
import { loadSignalOnly, saveSignalOnly } from "@web/signal.ts";
import { isSession, nextSplit } from "@web/split.ts";
import { promptDraft, shownState, timeline } from "@web/store.ts";
import { saveDraft, saveDraftImages } from "@web/drafts.ts";
import { FOCUS_TAB, isAppPage, NEW_TAB, SCHEDULED_TAB, closeTargets, projectName } from "@web/tabs.ts";
import { modesOf } from "@web/toolbar-logic.ts";
import { toggleThinking } from "@web/thinking.ts";
import { toggleTimestamps } from "@web/timestamps.ts";
import { downloadText } from "@web/download.ts";
import { exportFileName, transcriptMarkdown } from "@web/transcript-export.ts";
import { canSplit } from "@web/workspace-layout.ts";
import { checkError } from "@web/update.ts";
import type { FindQuery, FindReplace } from "@/files/find-in-files.types.ts";
import type { PlanAccounts, PlanProject } from "@/composer/plan-meter.types.ts";
import { changesFocus } from "@/lib/runes/changes-focus.svelte";
import { editorStore } from "@/lib/runes/editor-store.svelte";
import { locale, t } from "@/lib/runes/i18n.svelte";
import { thinkingShown } from "@/lib/runes/thinking.svelte";
import { timestampsShown } from "@/lib/runes/timestamps.svelte";
import { keymap } from "@/lib/runes/keymap.svelte";
import type { App, CmdsSlice, Owner } from "./app-types.ts";

export function createCmds(app: App): CmdsSlice {
  let palette = $state.raw<{ start?: string }>();
  let paletteOpener: Element | null = null;
  let prefixOn = $state.raw(false);
  let quickOpen = $state.raw(false);
  let quickOpenQuery = $state.raw("");
  let quickOpenOwner = $state.raw<Owner>();
  let quickOpener: Element | null = null;
  let findOpen = $state.raw(false);
  let findQuery = $state.raw<string>();
  let findReplace = $state.raw(false);
  let findOpener: Element | null = null;
  let shortcutsOpen = $state.raw(false);
  let shortcutsEdit = $state.raw<string>();
  let mcp = $state.raw<CmdsSlice["mcp"]>();
  let skillsDialog = $state.raw<CmdsSlice["skillsDialog"]>();
  let shellsDialog = $state.raw<CmdsSlice["shellsDialog"]>();
  let statusDialog = $state.raw<CmdsSlice["statusDialog"]>();
  let plugins = $state.raw<CmdsSlice["plugins"]>();
  let settingsOpen = $state.raw(false);
  let settingsEngine = $state.raw<Engine>();
  let memoryDialog = $state.raw<CmdsSlice["memoryDialog"]>();
  let usageSeq = $state.raw(0);
  let addonsOpen = $state.raw(false);
  let resumeSearch = $state.raw<{ text: string; seq: number }>();
  /** Last plan status per account key: a turn to `rejected` is offered once. */
  const planStatus: Record<string, string | undefined> = {};
  /** Shell ids whose move to the background is pending (a second press would only get unknown_shell). */
  const movingShells = new Set<string>();

  const specOf = keymap();
  const loc = locale();
  const ed = editorStore(() => app.panels.editors);
  const changesNow = changesFocus();

  const status = () => app.conn.status;
  const client = () => app.conn.client!;
  const setError = (m: string | undefined) => (app.conn.error = m);
  const setToast = (m: Parameters<App["ui"]["setToast"]>[0]) => app.ui.setToast(m);
  const openInPanel = (p: string, line?: number) => app.panels.openInPanel(p, line);

  const canQuickOpen = $derived(!!app.ws.shown && status() !== "unauthorized");

  // ---- account scope of the shown session / draft project (GH-900): the plan meter, the account switcher.
  const acctView = $derived({ overrides: app.conn.settingsView?.projectOverrides, cwdSides: app.conn.cwdSides, worktrees: app.conn.worktrees, account: app.conn.claudeAccount, accounts: app.conn.claudeAccounts });
  const acct = $derived(accountScopeOf(acctView, app.send.shownCwd));
  /** The shown engine runs on the Claude account; else its limits are those of its own login. */
  const claudeLogin = $derived(app.send.shownCaps.account);
  const projectScope = $derived(!!acct.project && Object.keys(app.conn.accountUsage).length > 0);
  const acctShownKey = $derived(projectScope ? acct.key : app.conn.globalKey());
  const accountName = (key: string) => (key === "" ? t("app.plan.accountDefaultShort") : key === "cli" ? t("app.plan.accountCli") : (app.conn.claudeAccounts.find((a) => a.id === key)?.name ?? key));
  const setProjectAccount = (cwd: string, account: string | undefined) =>
    void client()
      .request(overridesRequest(app.conn.settingsView?.projectOverrides, LOCAL_SIDE, cwd, { account }, app.conn.settingsView?.projectPatch))
      .catch((e: Error) => setError(e.message));
  const setGlobalAccount = (id: string) => void client().request({ type: "settings.set", patch: { claude: { account: id } } }).catch((e: Error) => setError(e.message));
  const planProject = $derived<PlanProject | undefined>(
    projectScope && claudeLogin
      ? { name: projectName(acct.project!), account: accountName(acct.key), globalName: accountName(app.conn.globalKey()), onGlobal: () => setProjectAccount(acct.project!, undefined), onSettings: () => (app.actions.projectSettings = { open: true, cwd: acct.project! }) }
      : undefined,
  );
  /** Each machine has its own login. */
  const ownUsage = $derived(app.conn.engineUsage[`${app.conn.sideOf.sideOf(app.send.shownCwd ?? "")}|${app.send.shownEngine}`]);
  const meterUsage = $derived<PlanUsage | null>(!claudeLogin ? (ownUsage ?? null) : projectScope ? (app.conn.accountUsage[acct.key] ?? null) : app.conn.plan);
  // The Project's account as the radio list checks it: Default without an env token is the CLI login.
  const projectAccount = $derived(overridesOf(app.conn.settingsView?.projectOverrides, app.conn.cwdSides, app.send.shownCwd, app.conn.worktrees).account);
  const switcherActive = $derived(projectAccount === "" && !app.conn.claudeEnvToken ? "cli" : projectAccount);
  const meterSwitcher = $derived<PlanAccounts | undefined>(
    !claudeLogin
      ? undefined
      : {
          accounts: app.conn.claudeAccounts,
          active: planProject ? switcherActive! : app.conn.claudeAccount,
          envToken: app.conn.claudeEnvToken,
          onSwitch: (id) => (planProject ? setProjectAccount(acct.project!, id) : setGlobalAccount(id)),
          onManage: () => openSettingsGroup("engines"),
        },
  );
  const accountChoices = $derived([
    ...(planProject ? [{ id: GLOBAL_ROW, title: t("app.plan.accountGlobal", { name: planProject.globalName }) }] : []),
    ...(app.conn.claudeEnvToken ? [{ id: "", title: t("app.plan.accountDefault") }] : []),
    { id: "cli", title: t("app.plan.accountCli") },
    ...app.conn.claudeAccounts.map((a) => ({ id: a.id, title: a.name })),
  ]);

  /** GH-722: the usage of an account turns to a hit limit (the previous status is read from the same stream); offered while a Session of that account shows. */
  function noteStatus(key: string, u: PlanUsage | null) {
    if (u?.status === "rejected" && planStatus[key] !== "rejected" && key === acctShownKey)
      offer("switchAccount", { accounts: (app.conn.claudeEnvToken ? 1 : 0) + 1 + app.conn.claudeAccounts.length }, () => {
        // The plan meter's popover holds the switcher; without it (no meter, or the one of another engine) Settings opens on the Claude account group.
        const meter = document.querySelector<HTMLElement>('[data-testid="plan-meter"]');
        if (meter && claudeLogin) meter.click();
        else openSettingsGroup("engines");
      });
    planStatus[key] = u?.status;
  }

  /** Settings opened at one group (the Create worktree modal's "Open Settings > Jira"). */
  function openSettingsGroup(id: string, engine?: Engine) {
    settingsEngine = engine;
    saveSettingsGroup(id);
    settingsOpen = true;
  }
  // The commit box asks for Settings > Git when Generate has no OpenCode model.
  $effect(() => {
    const open: EventListener = (e) => openSettingsGroup(String((e as unknown as { detail?: string }).detail));
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  });

  // ---- find in files, quick open (their shortcut runs in the keydown, so focus is still on the editor or field whose selection becomes the query).
  const connectedOr = <T>(run: () => Promise<T>) => (status() === "connected" ? run() : Promise.reject(new Error(`the daemon is ${status()}`)));
  const grep = (cwd: string) => (q: FindQuery) => connectedOr(() => client().request<FsGrepResult>({ type: "fs.grep", cwd, ...q }, { timeoutMs: 15_000 }));
  const replaceFiles = (cwd: string) => (r: FindReplace) => connectedOr(() => client().request<FsReplaceResult>({ type: "fs.replace", cwd, ...r }, { timeoutMs: 30_000 }));
  const undoReplace = (cwd: string) => (id: string, unsaved: string[]) => connectedOr(() => client().request<FsReplaceResult>({ type: "fs.replaceUndo", cwd, id, unsaved }, { timeoutMs: 30_000 }));
  function showFind(withReplace = false) {
    if (!findOpen) {
      findOpener = document.activeElement;
      findQuery = selectionQuery();
      findReplace = withReplace;
    }
    findOpen = true;
  }
  function hideFind(restoreFocus: boolean) {
    findOpen = false;
    if (restoreFocus && findOpener instanceof HTMLElement) findOpener.focus();
  }
  function showQuickOpen() {
    if (!quickOpen) quickOpener = document.activeElement;
    quickOpen = true;
  }
  function hideQuickOpen(restoreFocus: boolean) {
    quickOpen = false;
    quickOpenQuery = "";
    quickOpenOwner = undefined;
    if (restoreFocus && quickOpener instanceof HTMLElement) quickOpener.focus();
  }

  // ---- config dialogs: on the project (and session) shown when they open.
  const project = () => app.send.project;
  const projectSession = () => app.send.projectSession;
  const openMcp = (server?: string) => void (project() && (mcp = { open: true, cwd: project()!, sessionId: projectSession(), server }));
  const openPlugins = () => void (project() && (plugins = { open: true, cwd: project()!, sessionId: projectSession() }));
  const openSkills = () => void (project() && (skillsDialog = { open: true, cwd: project()!, sessionId: projectSession() }));
  /** Shells list (GH-442) of session `sessionId`. */
  const openShells = (sessionId = projectSession()) => void (sessionId && (shellsDialog = { open: true, sessionId }));
  /** `/resume` (GH-100): shows the sidebar (the drawer below md) with the session search on this project's repository, then the typed text. */
  function openResume(arg?: string) {
    const p = project();
    if (!p) return;
    if (app.ui.wide(768)) app.ui.sidebar = true;
    else app.ui.drawer = true;
    const name = projectName(projectOf(p, app.conn.worktrees));
    resumeSearch = { text: resumeSearchText(name, arg), seq: (resumeSearch?.seq ?? 0) + 1 };
  }
  const openAddons = () => (addonsOpen = true);
  /** `/rename` (GH-1310): with a title it renames at once, alone it edits the name inline (tab from 768px, the sidebar row in the drawer below). */
  function renameSession(sessionId: string, arg?: string) {
    const title = arg?.trim().slice(0, 200);
    if (title) return app.actions.renamed(sessionId, title);
    if (app.ui.wide(768)) return app.actions.sessionAction("tab")(sessionId, "rename");
    app.ui.drawer = true;
    app.actions.sessionAction("list")(sessionId, "rename");
  }
  /** Every older page of the session loads first (a capped loop), so the transcript is whole. */
  async function fullView(sessionId: string) {
    for (let i = 0; i < 500 && app.conn.follows.views()[sessionId]?.older; i++) await app.conn.follows.loadOlder(sessionId);
    return app.conn.follows.views()[sessionId];
  }
  /** `/copy` puts the Markdown transcript on the clipboard; `/export` downloads it as a file. */
  async function transcriptCommand(sessionId: string, what: "copy" | "export") {
    const v = await fullView(sessionId);
    if (!v) return;
    const title = displayTitle(app.conn.titles[sessionId] ?? app.conn.list.find((x) => x.id === sessionId)?.title ?? "");
    const md = transcriptMarkdown(title, timeline(v));
    if (what === "copy") return app.ui.copyText(md, "transcript");
    const name = exportFileName(title, sessionId);
    downloadText(name, md, "text/markdown");
    setToast(t("app.main.exported", { name }));
  }
  /** `/share` turns OpenCode's share link on (copied, with an Open action) or off (`/unshare`). */
  async function shareSession(sessionId: string, on: boolean) {
    try {
      const r = await client().request<SessionShareResult>({ type: "session.share", sessionId, on });
      if (!on || !r.url) return setToast(t("app.share.stopped"));
      const url = r.url;
      const action = { label: t("app.share.open"), onClick: () => void window.open(url, "_blank", "noopener") };
      const shown = (key: "app.share.copied" | "app.share.link") => setToast({ message: t(key, { url }), action });
      if (!navigator.clipboard) return shown("app.share.link");
      navigator.clipboard.writeText(url).then(() => shown("app.share.copied"), () => shown("app.share.link"));
    } catch (e) {
      setToast(t("app.share.failed", { message: (e as Error).message }));
    }
  }
  /** `/fork`: a new session of the history before the prompt, opened with that prompt in its box; without a prompt, of the whole conversation. */
  async function forkSession(sessionId: string, promptId?: string) {
    const view = app.conn.views[sessionId];
    const draft = promptId && view ? promptDraft(view, promptId) : undefined;
    try {
      const r = await client().request<SessionForkResult>({ type: "session.fork", sessionId, ...(promptId && { messageId: promptId }) });
      if (draft) (saveDraft(r.session.id, draft.text), saveDraftImages(r.session.id, draft.images));
      app.conn.infos = { ...app.conn.infos, [r.session.id]: r.session };
      await app.conn.refreshList();
      app.ws.open(r.session.id);
    } catch (e) {
      setToast(t("app.fork.failed", { message: (e as Error).message }));
    }
  }
  /** A palette page by id (`/timeline`, `/fork`): the palette opens on it. */
  function openPalettePage(id: string) {
    paletteOpener = document.activeElement;
    palette = { start: id };
  }
  /** `/diff`: the Changes panel when panels exist, else the Changes viewer (the palette's Changes rows). */
  const showChanges = () => (app.panels.panelHost ? (app.panels.inSight("changes") ? undefined : app.panels.reveal("changes")) : app.panels.openViewer({ kind: "changes" }));
  const sessionRow = (sid: string | undefined) => (sid ? (app.conn.list.find((x) => x.id === sid) ?? app.conn.infos[sid]) : undefined);
  const engineFor = (sid: string | undefined) => {
    const s = sessionRow(sid);
    return s ? engineOf(s) : app.send.shownEngine;
  };
  /** `/usage`: the plan meter's popover; without a meter, why there is none. */
  function showUsage() {
    if (meterUsage && !app.popup && status() !== "unauthorized" && app.send.shownCaps.planMeter) usageSeq += 1;
    else setToast(t("app.slash.noUsage"));
  }
  /** The web app's own commands; `/model`, `/effort`, `/permissions`, `/plan`, `/agents` and `/context` act in the prompt box and do not get here. */
  function openSessionCommand(d: DialogName, arg: string | undefined, sessionId: string | undefined) {
    const sid = sessionId ?? projectSession();
    switch (d) {
      case "connect":
        return openSettingsGroup("engines");
      case "copy":
      case "export":
        return void (sid && transcriptCommand(sid, d));
      case "status": {
        const cwd = sid ? sessionCwd(sid, app.conn.list, app.conn.infos) : undefined;
        if (!sid || !cwd) return setToast(t("app.status.noSession"));
        statusDialog = { open: true, cwd, sessionId: sid };
        return;
      }
      case "share":
      case "unshare":
        return void (sid && shareSession(sid, d === "share"));
      case "timestamps":
        return setToast(t(toggleTimestamps() ? "app.slash.timestampsShown" : "app.slash.timestampsHidden"));
      case "fork": {
        const s = sessionRow(sid);
        return s && !capabilitiesOf(s).forkAt ? void forkSession(s.id) : openPalettePage("session.fork");
      }
      case "rewind":
        return openPalettePage("rewind");
      case "usage":
        return showUsage();
      case "config":
        return openSettingsGroup("engines", engineFor(sid));
      case "memory": {
        const cwd = (sid ? sessionCwd(sid, app.conn.list, app.conn.infos) : undefined) ?? project();
        if (cwd) memoryDialog = { open: true, cwd, sessionId: sid, engine: engineFor(sid) };
        return;
      }
      case "theme":
        return openSettingsGroup("appearance");
      case "rename":
        return void (sid && renameSession(sid, arg));
      case "timeline":
        return openPalettePage("session.timeline");
      case "thinking":
        return setToast(t(toggleThinking() === "show" ? "app.slash.thinkingShown" : "app.slash.thinkingHidden"));
      case "diff":
        return showChanges();
      case "open":
        return canQuickOpen ? showQuickOpen() : undefined;
      case "terminal":
        return app.term.toggleTerminal();
      default:
        return undefined;
    }
  }
  const openDialog = (d: DialogName, arg?: string, sessionId?: string) =>
    d === "mcp" ? openMcp() : d === "plugins" ? openPlugins() : d === "addons" ? openAddons() : d === "resume" ? openResume(arg) : d === "shells" ? openShells() : d === "skills" ? openSkills() : openSessionCommand(d, arg, sessionId);
  // The dialog lists the commands of its session (none on the new-session tab), plus the ones the web app handles itself.
  const dialogSession = $derived(skillsDialog?.sessionId ? app.conn.views[skillsDialog.sessionId] : undefined);
  /** The rows the web app runs itself in a session, as in its prompt box. */
  function slashRowsOf(sid: string | undefined): CommandRow[] {
    const s = sessionRow(sid);
    const view = sid ? app.conn.views[sid] : undefined;
    if (!s || !view) return [];
    const caps = capabilitiesOf(s);
    const model = view.model ?? s.model;
    const models = app.conn.modelsOf(engineOf(s), s.cwd);
    return slashRows({
      caps,
      models,
      model,
      modes: modesOf(s.permissionModes, model, models, caps),
      prompts: timeline(view).filter((i) => i.kind === "part" && i.part.type === "user_text").length,
      thinking: thinkingShown.current,
      timestamps: timestampsShown.current,
      view,
    });
  }
  const dialogRows = $derived(slashRowsOf(skillsDialog?.sessionId));
  const skillsCommands = $derived<SlashCommand[]>(dialogSession?.commands.length ? withDialogCommands(dialogSession.commands, dialogRows, app.asides.compactGateFor(skillsDialog!.sessionId!) !== "unsupported") : []);
  /** A command row was clicked: `/name ` goes into the prompt box, a command without arguments is sent (a dialog command opens its dialog). */
  function runCommand(r: ReturnType<typeof choose>) {
    if ("text" in r) return void (app.send.insert = r.text.trimEnd());
    const dialog = dialogOf(r.send, dialogSession?.commands, dialogRows);
    // These act in the prompt box: the command goes there, Enter runs it.
    if (dialog === "model" || dialog === "effort" || dialog === "permissions" || dialog === "plan" || dialog === "agents" || dialog === "context") return void (app.send.insert = r.send);
    if (dialog) return openDialog(dialog, dialogArg(r.send), skillsDialog?.sessionId);
    if (!skillsDialog?.sessionId) return;
    client()
      .request({ type: "session.prompt", sessionId: skillsDialog.sessionId, text: r.send, images: [] })
      .catch((e: Error) => setError(e.message));
  }
  const mcpRows = async (): Promise<PaletteItem[]> => {
    const cwd = project();
    if (!cwd || app.send.shownCaps.config?.mcpListStarts) return [];
    const r = await client().request<McpListResult>({ type: "mcp.list", cwd, ...(projectSession() && { sessionId: projectSession() }) });
    return paletteOrder(r.servers).map((x) => ({
      id: `mcp:${x.name}`,
      groupId: "mcp",
      group: t("app.cmd.mcp"),
      title: x.name,
      description: t("app.main.mcpDetails"),
      meta: `${statusIcon(x.status)} ${statusLabel(x.status)}`,
      searchOnly: true,
      run: () => openMcp(x.name),
    })) as PaletteItem[];
  };
  // Palette "New worktree...": the shown project's repository, when its main checkout is inside the roots.
  const gitProject = $derived(project() ? projectOf(project()!, app.conn.worktrees) : undefined);
  const canWorktree = $derived(!!gitProject && !!app.conn.worktrees[gitProject]?.some((w) => w.main && !w.outsideRoots));

  // ---- the command list (the palette rows and the shortcuts).
  const ownerOnScreen = $derived(!app.ws.paneRef || (app.split.splitShown && app.ws.split!.ids.includes(app.ws.currentId!)));
  // The file the Files editor shows (not a file tab), inside the owner's folder: the palette's "Open in tab".
  const filesTab = $derived(ed.current.tabs[ed.current.activePath ?? ""]);
  const activeFilesPath = $derived.by(() => {
    const pn = app.panels;
    const owner = pn.paneOwner;
    return pn.inSight("files") && filesTab && !filesTab.item && owner && inDir(filesTab.path, app.ws.cwdOfOwner(owner) ?? "\0") ? filesTab.path : undefined;
  });
  const changesShown = $derived(app.panels.inSight("changes"));
  const selectedChange = $derived(changesShown && changesNow.current.selected ? changesNow.current.selected : undefined);
  const revealCwd = $derived(app.panels.panelTarget?.cwd ?? app.send.shownCwd);
  const revealPath = $derived(activeFilesPath ?? selectedChange?.path ?? revealCwd);

  /** The slash rows of what is on screen: a palette row of a slash command shows when that command can run. */
  const shownRows = $derived.by((): CommandRow[] => {
    const { send, ws } = app;
    if (!send.draftShown) return ws.shown && ownerOnScreen ? slashRowsOf(ws.shown.id) : [];
    const caps = send.engineEntry?.capabilities;
    if (!send.project || !caps) return [];
    const models = app.conn.modelsOf(send.shownEngine!, send.shownCwd);
    return slashRows({ caps, models, model: send.draft.model, modes: send.draftModes, prompts: 0, thinking: thinkingShown.current, timestamps: timestampsShown.current });
  });
  const canRun = (d: DialogName) => shownRows.some((r) => r.dialog === d && !r.unavailable);

  const gitAsk = (pane: "changes" | "graph", ask: Parameters<typeof askPanel>[0]) => () => (app.panels.reveal(pane), askPanel(ask));
  const nextWaiting = () => {
    const id = app.alerts.nextWaitingId();
    app.ws.open(FOCUS_TAB);
    app.alerts.focusSel = id;
  };

  const commands = $derived.by(() => {
    // The keymap and the language are read by `appCommands` through globals: follow both.
    void specOf("palette.open");
    void loc.locale;
    const { ui, conn, ws, send, tabs: tb, panels: pn, term, docks, split, actions, alerts, paneTab } = app;
    const shown = ws.shown;
    const view = ws.view;
    const draftShown = send.draftShown;
    const paneRef = ws.paneRef;
    const activeId = ws.activeId;
    const lay = ws.lay;
    const layout = pn.layout;
    const strip = ws.strip;
    const splitShown = split.splitShown;
    const sp = ws.split;
    const openExternal = pn.openExternal;
    const lg = ws.lg;
    const focusSplitContent = (t: string) => split.focusSplitContent(t);
    // A Popup window mounts neither the palette nor the dialogs of the main window, but its keys run these commands.
    const main = !app.popup;
    const onScreen = shown && ownerOnScreen && !draftShown ? shown : undefined;
    const item = onScreen && conn.list.find((x) => x.id === onScreen.id);
    // `view` above is read first: compactGateFor reads the follow module's views, which are not reactive.
    const compacts = main && item?.transcript && [undefined, "background"].includes(app.asides.compactGateFor(item.id, item.state)) && !app.asides.compactingIds.has(item.id);
    // The context meter is gone while a request replaces the prompt box, and in a subagent view; the latter only the DOM knows, read as the palette opens.
    const meterRow = (id: string) => view?.state !== "needs_input" && (!palette || alerts.contextMeter(id)) ? () => void (alerts.openContextMeter(id) || setToast(t("app.slash.noUsage"))) : undefined;
    const usage = () => (send.shownCaps.planMeter ? (meterUsage ? () => openDialog("usage") : undefined) : onScreen && meterRow(onScreen.id));
    return appCommands({
      newScheduled: main ? () => app.scheduled.create() : undefined,
      renameSession: main && item?.transcript ? () => openDialog("rename", undefined, item.id) : undefined,
      quickCompact: compacts ? () => actions.sessionAction("tab")(item!.id, "quick-compact") : undefined,
      exportTranscript: onScreen && canRun("export") ? () => openDialog("export", undefined, onScreen.id) : undefined,
      popupSession: main && app.popups.supported && activeId && isSession(activeId) ? () => app.popups.open(activeId) : undefined,
      thinking: canRun("thinking") ? { shown: thinkingShown.current, toggle: () => openDialog("thinking") } : undefined,
      timestamps: canRun("timestamps") ? { shown: timestampsShown.current, toggle: () => openDialog("timestamps") } : undefined,
      openMemory: main && canRun("memory") ? () => openDialog("memory", undefined, onScreen?.id) : undefined,
      openStatus: main && onScreen && canRun("status") ? () => openDialog("status", undefined, onScreen.id) : undefined,
      openUsage: main && canRun("usage") ? usage() : undefined,
      forkSession: main && onScreen && !capabilitiesOf(onScreen).forkAt && canRun("fork") ? () => openDialog("fork", undefined, onScreen.id) : undefined,
      newWorktree: canWorktree ? () => (actions.creatingWt = gitProject) : undefined,
      askAside: shown && !paneRef && !draftShown ? () => (send.insert = "/btw ") : undefined,
      cleanUp: Object.values(conn.worktrees).some((l) => l.some((w) => !w.main)) || conn.list.some((x) => x.coordinatorId) ? () => (actions.cleanup = { kind: "all" }) : undefined,
      tabs: strip,
      openIds: ws.tabs,
      activeId,
      panels: pn.panelHost,
      dockSession: lg && shown && !paneRef && !draftShown ? (a) => docks.dockSession(shown.id, a) : undefined,
      splitRight: lg && canSplit(lay, activeId ?? "", "row") ? () => split.splitTab(activeId!, "row") : undefined,
      splitDown: lg && canSplit(lay, activeId ?? "", "col") ? () => split.splitTab(activeId!, "col") : undefined,
      splitNext: splitShown
        ? () => {
            const t = nextSplit(ws.split!, 1);
            split.focusSplit(t);
            focusSplitContent(t);
          }
        : undefined,
      splitPrev: splitShown
        ? () => {
            const t = nextSplit(ws.split!, -1);
            split.focusSplit(t);
            focusSplitContent(t);
          }
        : undefined,
      splitPrompt: splitShown && isPaneRef(activeId) && sp!.ids.some(isSession),
      joinSplits: sp ? () => split.joinSplits() : undefined,
      sessions: conn.list,
      session: draftShown
        ? { model: send.draft.model, effort: send.draft.effort, mode: send.draft.mode, modes: send.draftModes, capabilities: send.engineEntry?.capabilities, running: false, prompts: [], draft: true }
        : shown && ownerOnScreen
          ? {
              model: view?.model ?? shown.model,
              effort: view?.effort ?? shown.effort,
              mode: view?.permissionMode ?? shown.permissionMode,
              modes: modesOf(shown.permissionModes, view?.model ?? shown.model, conn.modelsOf(engineOf(shown), shown.cwd), capabilitiesOf(shown)),
              capabilities: capabilitiesOf(shown),
              running: view?.state === "running" || view?.state === "needs_input" || (view?.state === "idle" && !!view.working && !view.externalTurn && !!capabilitiesOf(shown).idleStop),
              prompts: timeline(view!).flatMap((i) => (i.kind === "part" && i.part.type === "user_text" && !((ws.isCoordinator(shown.id) || !!conn.list.find((x) => x.id === shown.id)?.assistant) && noticeMarker(i.part.text)) && !peerText(i.part.text) && !quickCompactOf(i.part.text) && !continuedOf(i.part.text) && foldedTag(i.part.text) !== "handoff" ? [{ id: i.part.id, text: promptPreview(i.part.text) }] : [])),
            }
          : undefined,
      runInBackground:
        shown && ownerOnScreen && !draftShown && view && foregroundShells(view, engineOf(shown) === "claude").length
          ? () => {
              // A second press while a move is pending would only get unknown_shell: the id stays until a failure.
              for (const c of foregroundShells(view, engineOf(shown) === "claude")) {
                if (movingShells.has(c.toolUseId)) continue;
                movingShells.add(c.toolUseId);
                client()
                  .request({ type: "session.backgroundShell", sessionId: shown.id, toolUseId: c.toolUseId })
                  .catch((e: Error) => (movingShells.delete(c.toolUseId), setError(e.message)));
              }
            }
          : undefined,
      models: send.shownEngine ? conn.modelsOf(send.shownEngine, send.shownCwd) : conn.models,
      canQuickOpen,
      newSession: () => send.newSession(),
      workspaces: app.workspaces.supported
        ? {
            items: [{ id: ALL, name: t("workspace.all") }, ...app.workspaces.list],
            current: app.workspaces.id,
            switchTo: (id: string) => {
              app.workspaces.switchTo(id);
              // The palette gives the focus back to the box of the pane left behind: it goes to the shown one, as at a tab switch.
              if (!touchPrimaryNow() && ws.activeId) ws.focusShownPrompt();
            },
            create: app.workspaces.ready ? () => (app.workspaces.editing = {}) : undefined,
            edit: app.workspaces.current && app.workspaces.ready ? () => (app.workspaces.editing = { id: app.workspaces.id }) : undefined,
          }
        : undefined,
      selectTab: (id) => ws.open(id),
      closeTab: (id) => void ws.close(id),
      // Only while a chip shows for the group (2 or more groups, or compact tabs), like the chip menu.
      closeGroup: tb.grouping !== "none" && activeId && tb.groupOfTab(activeId) && (tb.compact || new Set(strip.map(tb.groupOfTab).filter(Boolean)).size > 1) ? () => tb.requestCloseGroup(tb.groupOfTab(activeId), strip.filter((id) => tb.groupOfTab(id) === tb.groupOfTab(activeId))) : undefined,
      // Like the tab menu's items: only while something would close (not pinned ones).
      closeOthers: activeId && closeTargets(strip, ws.pinnedSet, activeId, "others").length && strip.includes(activeId) ? () => tb.tabCommand(activeId, "closeOthers") : undefined,
      closeRight: activeId && closeTargets(strip, ws.pinnedSet, activeId, "right").length && strip.includes(activeId) ? () => tb.tabCommand(activeId, "closeRight") : undefined,
      closeAll: closeTargets(strip, ws.pinnedSet, activeId ?? "", "all").length ? () => tb.tabCommand(activeId ?? strip[0]!, "closeAll") : undefined,
      tabCleanup: tb.cleanupInfo(),
      cleanUpTabs: (rule) => tb.cleanUp(rule),
      togglePin: activeId && activeId !== NEW_TAB && !isAppPage(activeId) && strip.includes(activeId) ? () => tb.togglePin(activeId) : undefined,
      pinned: !!activeId && ws.pinnedSet.has(activeId),
      quickOpen: showQuickOpen,
      openPath: () => (paneTab.pathDialog = { value: "" }),
      findInFiles: () => showFind(),
      replaceInFiles: () => showFind(true),
      // md: the sidebar breakpoint; below it the sidebar is a drawer.
      toggleSidebar: () => (ui.wide(768) ? (ui.sidebar = !ui.sidebar) : (ui.drawer = !ui.drawer)),
      // lg: the side panel breakpoint; below it the session and the files share one pane.
      toggleFileTree: () => pn.toggleFileTree(),
      toggleSidePanel: () => {
        if (pn.sideEmpty) return;
        pn.bottomMax = false;
        if (ui.wide(1024)) pn.panel = !pn.panel;
        else pn.setPane(pn.pane === "session" ? "files" : "session");
      },
      toggleTerminal: () => term.toggleTerminal(),
      // The pane that shows already: focus goes back to the prompt (VS Code's Explorer key does the same).
      showPane: (p) => {
        if (!pn.inDock(p)) return pn.reveal(p);
        if (pn.inSight(p)) return ws.focusShownPrompt();
        pn.reveal(p);
      },
      newTerminal: () => {
        if (term.termHome === "main") return term.showTerminal(true);
        if (pn.inSight("terminal")) return void (term.terminalTick += 1);
        term.askTerminal();
        // It may be the shown pane already, behind a maximized bottom panel: the shell takes the focus once it is in sight.
        if (pn.shows("terminal")) term.termFocusReq += 1;
        pn.reveal("terminal");
      },
      commitBox: (what) => (pn.reveal("changes"), askCommitBox(what)),
      // GH-722: the panel that owns the action takes the ask (panel-ask.ts). They show only in a git repository with panels (appCommands).
      rollback: gitAsk("changes", { kind: "rollback" }),
      newBranch: gitAsk("graph", { kind: "branch", action: "new" }),
      checkout: gitAsk("graph", { kind: "branch", action: "checkout" }),
      smartCheckout: gitAsk("graph", { kind: "branch", action: "checkoutSmart" }),
      stash: gitAsk("graph", { kind: "stash" }),
      merge: gitAsk("graph", { kind: "branch", action: "merge" }),
      rebase: gitAsk("graph", { kind: "branch", action: "rebase" }),
      annotate: activeFilesPath ? () => askPanel({ kind: "annotate", path: activeFilesPath }) : undefined,
      revealFile: openExternal && revealCwd && revealPath && openExternal.canOpen(revealCwd) ? () => openExternal.run(revealPath, "reveal", revealCwd) : undefined,
      addToPrompt: selectedChange && !selectedChange.deleted ? () => ((send.insert = fileMention(selectedChange.path, selectedChange.cwd)), pn.setPane("session")) : undefined,
      sendSelection: changesShown && changesNow.current.hasDiffSelection ? () => askPanel({ kind: "sendSelection" }) : undefined,
      accounts: send.shownCaps.account
        ? planProject
          ? { choices: accountChoices, active: switcherActive, project: true, switchTo: (id: string) => (id === GLOBAL_ROW ? planProject.onGlobal() : setProjectAccount(acct.project!, id)) }
          : { choices: accountChoices, active: conn.claudeAccount === "" && !conn.claudeEnvToken ? "cli" : conn.claudeAccount, switchTo: setGlobalAccount }
        : undefined,
      resetLayout: () => docks.resetPanes(),
      flipSide: () => saveLayout(flipSide(layout)),
      side: layout.side,
      canReopen: !!tb.reopen,
      reopenTab: () => tb.reopenClosed(),
      openShortcuts: () => (shortcutsOpen = true),
      isGit: pn.isGit,
      viewChanges: shown && !draftShown ? () => pn.openViewer({ kind: "changes" }) : undefined,
      viewPlan: shown && !draftShown && pn.latest ? () => pn.openViewer({ kind: "plan", plan: pn.latest! }) : undefined,
      showPlan: shown && !draftShown && pn.latest ? () => pn.showPlan() : undefined,
      showArtifacts: shown && !draftShown && pn.panelHasArtifacts ? () => pn.showArtifacts() : undefined,
      openFileTab: activeFilesPath ? () => paneTab.openFileTab(activeFilesPath) : undefined,
      homes: { artifacts: pn.panelHasArtifacts ? pn.homeOf("artifacts") : undefined, plan: pn.homeOf("plan"), files: pn.homeOf("files"), graph: pn.homeOf("graph"), terminal: term.termHome },
      canPopup: app.popups.supported,
      moveKind: (p, to) => void docks.move(p, to),
      focusPrompt: (id?: string) => {
        const s = !id && splitShown && isPaneRef(activeId) ? ws.split!.ids.find(isSession) : undefined;
        if (s) split.focusSplit(s);
        ws.focusShownPrompt(id ?? s);
      },
      setModel: (model) => (draftShown ? send.changeDraft({ ...send.draft, model }) : void send.configure({ type: "session.setModel", sessionId: shown!.id, model })),
      setEffort: (effort) => (draftShown ? (send.pick = { ...send.pick, effort, engine: send.draftEngine }) : void send.configure({ type: "session.setEffort", sessionId: shown!.id, effort })),
      setMode: (mode) => (draftShown ? (send.pick = { ...send.pick, mode }) : void send.configure({ type: "session.setPermissionMode", sessionId: shown!.id, mode: mode as PermissionMode })),
      rewind: (id) => ((send.rewindTo = id), pn.showSession()),
      forkAt: main && onScreen && capabilitiesOf(onScreen).forkAt ? (id) => void forkSession(onScreen.id, id) : undefined,
      jumpTo: main && onScreen ? (id) => ((send.revealHit = { sessionId: onScreen.id, hit: { messageId: id, role: "user", snippet: "" }, query: "" }), pn.showSession()) : undefined,
      stop: () => void client().request({ type: "session.interrupt", sessionId: shown!.id }).catch((e: Error) => setError(e.message)),
      openFocus: () => ws.open(FOCUS_TAB),
      openScheduled: () => ws.open(SCHEDULED_TAB),
      toggleAssistant: conn.assistantCwd && !app.popup ? () => app.bubble.toggle() : undefined,
      focusNotifications: alerts.cards.length ? () => (alerts.cardFocus += 1) : undefined,
      nextWaiting: alerts.waiting.length ? nextWaiting : undefined,
      toggleSignalOnly: () => saveSignalOnly(!loadSignalOnly()),
      toggleKeepAwake: alerts.awake.supported ? () => alerts.toggleScreen() : undefined,
      toggleComputerAwake: conn.computerAwake?.supported ? () => void alerts.setComputer(!conn.computerAwake!.on) : undefined,
      toggleChrome: conn.chromeOn === undefined ? undefined : () => void client().request({ type: "settings.set", patch: { chrome: { enabled: !conn.chromeOn } } }).catch((e: Error) => setError(e.message)),
      openSettings: () => ((settingsEngine = undefined), (settingsOpen = true)),
      checkUpdate: () => void conn.checkUpdate().then((r) => !r.latest && setToast(t("app.update.upToDate", { version: r.current })), (e) => setToast(checkError(e))),
      startGuide: () => app.guide.startGuide("palette"),
      resetKeyTips: () => (resetAllKeyTips(), setToast(t("app.main.tipsReset"))),
      openMcp: project() ? () => openMcp() : undefined,
      openSkills: project() ? openSkills : undefined,
      openShells: shown && !draftShown ? () => openShells(shown.id) : undefined,
      openPlugins: project() ? openPlugins : undefined,
      openAddons,
      newProject: main ? () => ((ui.drawer = false), (actions.openingProject = "new")) : undefined,
      cloneRepo: main ? () => ((ui.drawer = false), (actions.openingProject = "clone")) : undefined,
    });
  });

  // App shortcuts. Each has Ctrl, Cmd or Alt, so it also fires in the prompt box; an open dialog (quick open, palette) owns the keyboard.
  // A shortcut whose command does not apply now is left to the browser (e.g. Ctrl+P prints without a session).
  $effect(() => {
    if (status() === "unauthorized") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isImeKey(e) || document.querySelector('[aria-modal="true"]')) return;
      const isPalette = [specOf("palette.open"), specOf("palette.alt")].some((k) => k && matchesKey(k, e));
      const c = isPalette ? undefined : shortcutFor(commands, e);
      if (!isPalette && !c) return;
      e.preventDefault();
      if (c) markKeyUsed(c.id);
      if (c && "run" in c) return c.run();
      // Focus goes back there when the palette closes, like quick open.
      paletteOpener = document.activeElement;
      palette = { start: c?.id };
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Prefix key (tmux): runs in the capture phase, so the key after the prefix reaches no prompt box, terminal or other handler.
  $effect(() => {
    if (status() === "unauthorized") return;
    let armed: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const disarm = () => ((armed = undefined), (prefixOn = false));
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]') || isImeKey(e)) return armed !== undefined ? disarm() : undefined;
      const spec = specOf("leader");
      const r = leaderStep(armed, e, Date.now(), !!spec && matchesKey(spec, e));
      if (r.armedAt !== armed) {
        clearTimeout(timer);
        if (r.armedAt !== undefined) timer = setTimeout(disarm, LEADER_MS);
      }
      armed = r.armedAt;
      prefixOn = armed !== undefined;
      if (r.swallow) (e.preventDefault(), e.stopPropagation());
      if (!r.run) return;
      if (r.run === "palette.open") {
        paletteOpener = document.activeElement;
        return void (palette = {});
      }
      markKeyUsed(r.run);
      const c = commands.find((i) => i.id === r.run);
      if (c && "run" in c) c.run();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      clearTimeout(timer);
    };
  });

  return {
    get commands() {
      return commands;
    },
    get palette() {
      return palette;
    },
    set palette(v) {
      palette = v;
    },
    get paletteOpener() {
      return paletteOpener;
    },
    set paletteOpener(v) {
      paletteOpener = v;
    },
    get prefixOn() {
      return prefixOn;
    },
    get quickOpen() {
      return quickOpen;
    },
    set quickOpen(v) {
      quickOpen = v;
    },
    get quickOpenQuery() {
      return quickOpenQuery;
    },
    set quickOpenQuery(v) {
      quickOpenQuery = v;
    },
    get quickOpenOwner() {
      return quickOpenOwner;
    },
    set quickOpenOwner(v) {
      quickOpenOwner = v;
    },
    get canQuickOpen() {
      return canQuickOpen;
    },
    showQuickOpen,
    hideQuickOpen,
    get findOpen() {
      return findOpen;
    },
    set findOpen(v) {
      findOpen = v;
    },
    get findQuery() {
      return findQuery;
    },
    get findReplace() {
      return findReplace;
    },
    showFind,
    hideFind,
    grep,
    replaceFiles,
    undoReplace,
    get shortcutsOpen() {
      return shortcutsOpen;
    },
    set shortcutsOpen(v) {
      shortcutsOpen = v;
    },
    get shortcutsEdit() {
      return shortcutsEdit;
    },
    set shortcutsEdit(v) {
      shortcutsEdit = v;
    },
    closeShortcuts: () => ((shortcutsOpen = false), (shortcutsEdit = undefined)),
    get mcp() {
      return mcp;
    },
    set mcp(v) {
      mcp = v;
    },
    get skillsDialog() {
      return skillsDialog;
    },
    set skillsDialog(v) {
      skillsDialog = v;
    },
    get statusDialog() {
      return statusDialog;
    },
    set statusDialog(v) {
      statusDialog = v;
    },
    get shellsDialog() {
      return shellsDialog;
    },
    set shellsDialog(v) {
      shellsDialog = v;
    },
    get plugins() {
      return plugins;
    },
    set plugins(v) {
      plugins = v;
    },
    get settingsOpen() {
      return settingsOpen;
    },
    set settingsOpen(v) {
      settingsOpen = v;
    },
    get settingsEngine() {
      return settingsEngine;
    },
    set settingsEngine(v) {
      settingsEngine = v;
    },
    get memoryDialog() {
      return memoryDialog;
    },
    set memoryDialog(v) {
      memoryDialog = v;
    },
    get usageSeq() {
      return usageSeq;
    },
    get addonsOpen() {
      return addonsOpen;
    },
    set addonsOpen(v) {
      addonsOpen = v;
    },
    openSettingsGroup,
    openDialog,
    openMcp,
    openPlugins,
    openSkills,
    openShells,
    openResume,
    get skillsCommands() {
      return skillsCommands;
    },
    runCommand,
    mcpRows,
    get resumeSearch() {
      return resumeSearch;
    },
    get planProject() {
      return planProject;
    },
    get meterUsage() {
      return meterUsage;
    },
    get meterSwitcher() {
      return meterSwitcher;
    },
    get switcherActive() {
      return switcherActive;
    },
    setProjectAccount,
    noteStatus,
    get gitProject() {
      return gitProject;
    },
    get canWorktree() {
      return canWorktree;
    },
  };
}
