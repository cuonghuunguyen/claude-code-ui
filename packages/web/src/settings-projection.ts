// One mapping of the daemon's settings to the app's derived settings, for both settings.get (connect, reconnect) and settings_changed.
import { DEFAULT_ENGINE, type ClaudeAccountInfo, type Engine, type PermissionMode, type Settings, type SettingsResult, type Workspace } from "@claude-ui/protocol";
import { setApp } from "./app-icon.ts";
import { setBack } from "./back-marks.ts";
import { setDiscussions } from "./discussions.ts";
import { setLabels } from "./labels.ts";
import { setCommitGenerator } from "./commit-generator.ts";
import { customEditor, type EditorInfo } from "./open-external-menu.ts";

export type SettingsChangedMessage = { settings: Settings; claudeAccounts?: ClaudeAccountInfo[] };

export type SettingsView = {
  lastEngine: Engine;
  /** Settings projects.overrides: Project overrides by Side id, then cwd; none on an older daemon. */
  projectOverrides?: Settings["projects"]["overrides"];
  /** Settings projects.lastUsed: the last Engine, model and effort per Project, by Side id, then cwd; none on an older daemon. */
  projectLastUsed?: Settings["projects"]["lastUsed"];
  /** Settings workspaces.list; undefined: an older daemon. */
  workspaces?: Workspace[];
  sessionsMode?: PermissionMode;
  coldCacheCompact?: Settings["sessions"]["coldCacheCompact"];
  workerNotices: boolean;
  ignoreSubmodules: boolean;
  chromeOn?: boolean;
  visualizeOn: boolean;
  /** Settings › Performance monitor: the app reports its first-send marks (perf.client) only while on. */
  perfMonitor: boolean;
  /** Settings `codex` as one value to compare: another binary, or on and off; undefined: an older daemon. */
  codexSetup?: string;
  claudeAccount: string;
  claudeAccounts: ClaudeAccountInfo[];
  /** Settings › Notifications › desktop. */
  desktop: boolean;
  // Daemon facts: only settings.get carries them; settings_changed keeps the previous value.
  desktopForcedOff: boolean;
  claudeEnvToken: boolean;
  /** The daemon takes a per-Project overrides patch (settings.project); false: an older daemon, which only takes the whole map. */
  projectPatch: boolean;
  /** undefined: the daemon reports no keep-awake (side, older daemon). */
  keepAwakeSupported?: boolean;
  computerAwake?: { on: boolean; supported: boolean };
  /** The editors the daemon found, without its "custom" entry; undefined: none listed. */
  detectedEditors?: EditorInfo[];
  /** detectedEditors plus the custom editor of the settings. */
  appEditors?: EditorInfo[];
};

type Facts = Pick<SettingsView, "desktopForcedOff" | "claudeEnvToken" | "projectPatch" | "keepAwakeSupported" | "detectedEditors">;
const NO_FACTS: Facts = { desktopForcedOff: false, claudeEnvToken: false, projectPatch: false };

function project(s: Settings, accounts: ClaudeAccountInfo[] | undefined, f: Facts): SettingsView {
  return {
    lastEngine: s.sessions?.engine ?? DEFAULT_ENGINE,
    projectOverrides: s.projects?.overrides,
    projectLastUsed: s.projects?.lastUsed,
    workspaces: s.workspaces?.list,
    sessionsMode: s.sessions?.defaultMode,
    coldCacheCompact: s.sessions?.coldCacheCompact,
    workerNotices: s.orchestration.workerNotifications !== false,
    ignoreSubmodules: s.git?.ignoreSubmodules === true,
    chromeOn: s.chrome?.enabled,
    visualizeOn: s.chat?.visualize === true,
    perfMonitor: s.performance?.monitor === true,
    codexSetup: s.codex && JSON.stringify(s.codex),
    claudeAccount: s.claude?.account ?? "",
    claudeAccounts: accounts ?? [],
    desktop: s.notifications?.desktop === true,
    desktopForcedOff: f.desktopForcedOff,
    claudeEnvToken: f.claudeEnvToken,
    projectPatch: f.projectPatch,
    keepAwakeSupported: f.keepAwakeSupported,
    detectedEditors: f.detectedEditors,
    computerAwake: s.power && f.keepAwakeSupported !== undefined ? { on: s.power.keepAwake, supported: f.keepAwakeSupported } : undefined,
    appEditors: f.detectedEditors && [...f.detectedEditors, ...customEditor(s.editor)],
  };
}

export function fromSettingsGet(r: SettingsResult): SettingsView {
  const d = r.daemon;
  return project(r.settings, r.claudeAccounts, {
    desktopForcedOff: !!d?.desktopForcedOff,
    claudeEnvToken: !!d?.claudeEnvToken,
    projectPatch: r.projectPatch === true,
    keepAwakeSupported: d?.keepAwake?.supported,
    detectedEditors: d?.editors?.filter((e) => e.id !== "custom"),
  });
}

export function applySettingsChanged(prev: SettingsView | undefined, m: SettingsChangedMessage): SettingsView {
  return project(m.settings, m.claudeAccounts, prev ?? NO_FACTS);
}

/** Module stores: labels, back marks (settings.get is `first`: no reminder card, a reconnect must not replay them), app name and icon. */
export function publishSettings(s: Settings, source: "get" | "changed") {
  setLabels(s.labels);
  setCommitGenerator(s);
  setBack(s.back, source === "get");
  setDiscussions(s.discussion);
  setApp(s.app);
}
