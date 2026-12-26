// Pure data of the Settings dialog: the daemon-side sections (SECTIONS) and the overridden-row set. Copied from settings-dialog.tsx (never import a .tsx).
import type { ProjectOverrides, Settings, SettingsPatch, SettingsResult } from "@claude-ui/protocol";
import type { Key } from "@web/i18n.ts";

export type Category = "App" | "Sessions" | "Integrations" | "System";
export type Group = { id: string; title: string; category: Category };

export type Row = { sec: keyof Settings; key: string } & ({ kind: "switch" } | { kind: "number"; min: number; max: number } | { kind: "list" } | { kind: "text" } | { kind: "line"; placeholder?: string } | { kind: "select"; options: { value: string; label?: Key }[]; parse?: (v: string) => unknown });
/** One titled block of daemon rows; `advanced` rows go in the collapsed Advanced block at its end. */
export type DaemonSection = { id: string; title: Key; intro?: Key; rows: Row[]; advanced?: Row[] };

/** This browser's Web Push switch (App owns the subscription: it needs the daemon connection). */
export type PushUi = { on: boolean; supported: boolean; busy: boolean; error?: string; toggle: () => void };

/** The Settings save the sections call. `quiet`: a refusal throws and is not shown in the dialog banner. */
export type Save = (patch: SettingsPatch, field?: string, rethrow?: boolean, quiet?: boolean) => Promise<void>;
export type Daemon = SettingsResult["daemon"];

const SESSION_MODE_OPTIONS: { value: string; label: Key }[] = [
  { value: "default", label: "settings.workerMode.default" },
  { value: "acceptEdits", label: "settings.workerMode.acceptEdits" },
  { value: "plan", label: "settings.workerMode.plan" },
  { value: "auto", label: "settings.workerMode.auto" },
];
const COLD_CACHE_OPTIONS: { value: string; label: Key }[] = [
  { value: "ask", label: "settings.coldCache.ask" },
  { value: "always", label: "settings.coldCache.always" },
  { value: "never", label: "settings.coldCache.never" },
];
export const SECTIONS = {
  sessions: { id: "sessions", title: "settings.section.sessions", rows: [{ sec: "sessions", key: "defaultMode", kind: "select", options: SESSION_MODE_OPTIONS }, { sec: "sessions", key: "coldCacheCompact", kind: "select", options: COLD_CACHE_OPTIONS }] },
  features: {
    id: "features",
    title: "settings.section.features",
    rows: [
      { sec: "chat", key: "visualize", kind: "switch" },
      { sec: "focus", key: "nextForYou", kind: "switch" },
      { sec: "fork", key: "enabled", kind: "switch" },
      { sec: "terminalAccess", key: "enabled", kind: "switch" },
      { sec: "inlineTask", key: "enabled", kind: "switch" },
      { sec: "inlineTask", key: "model", kind: "line" },
      { sec: "inlineTask", key: "openCodeModel", kind: "line" },
      { sec: "inlineTask", key: "codexModel", kind: "line" },
    ],
  },
  usage: { id: "usageLimit", title: "settings.section.usageLimit", rows: [{ sec: "usageLimit", key: "autoContinue", kind: "switch" }] },
  orchestration: {
    id: "orchestration",
    title: "settings.section.orchestration",
    rows: [
      { sec: "orchestration", key: "enabled", kind: "switch" },
      { sec: "orchestration", key: "workerCap", kind: "number", min: 1, max: 20 },
      { sec: "orchestration", key: "closeFinished", kind: "switch" },
      { sec: "orchestration", key: "workerMode", kind: "select", options: [{ value: "coordinator", label: "settings.workerMode.coordinator" }, ...SESSION_MODE_OPTIONS] },
      { sec: "orchestration", key: "workerNotifications", kind: "switch" },
    ],
  },
  launcher: {
    id: "launcher",
    title: "settings.section.launcher",
    intro: "settings.launcher.intro",
    rows: [
      { sec: "launcher", key: "port", kind: "number", min: 1, max: 65535 },
      { sec: "launcher", key: "roots", kind: "list" },
      { sec: "launcher", key: "open", kind: "switch" },
      { sec: "launcher", key: "tailscale", kind: "switch" },
      { sec: "launcher", key: "lan", kind: "switch" },
      { sec: "launcher", key: "allowBypass", kind: "switch" },
      { sec: "launcher", key: "updateCheck", kind: "switch" },
      { sec: "launcher", key: "osNotify", kind: "switch" },
    ],
  },
  chrome: { id: "chrome", title: "settings.section.chrome", rows: [{ sec: "chrome", key: "enabled", kind: "switch" }] },
  repositories: {
    id: "git",
    title: "settings.section.git",
    intro: "settings.git.intro",
    rows: [{ sec: "git", key: "autoRepositoryDetection", kind: "select", options: ["true", "false", "subFolders", "openEditors"].map((value) => ({ value })), parse: (v) => (v === "true" ? true : v === "false" ? false : v) }],
    advanced: [
      { sec: "git", key: "repositoryScanIgnoredFolders", kind: "list" },
      { sec: "git", key: "scanRepositories", kind: "list" },
      { sec: "git", key: "ignoredRepositories", kind: "list" },
      { sec: "git", key: "detectSubmodules", kind: "switch" },
      { sec: "git", key: "ignoreSubmodules", kind: "switch" },
    ],
  },
  commitMessage: {
    id: "commitMessage",
    title: "settings.section.commitMessage",
    rows: [
      { sec: "git", key: "commitMessageEngine", kind: "select", options: [{ value: "claude", label: "settings.git.engine.claude" }, { value: "opencode", label: "settings.git.engine.opencode" }, { value: "codex", label: "settings.git.engine.codex" }] },
      { sec: "git", key: "commitMessageModel", kind: "line", placeholder: "haiku" },
      { sec: "git", key: "commitMessageOpenCodeModel", kind: "line", placeholder: "provider/model" },
      { sec: "git", key: "commitMessageCodexModel", kind: "line" },
      { sec: "git", key: "commitMessageInstruction", kind: "text" },
      { sec: "git", key: "commitMessageWarm", kind: "switch" },
    ],
  },
  openCodeAutoMode: {
    id: "openCodeAutoMode",
    title: "settings.section.openCodeAutoMode",
    intro: "settings.openCodeAutoMode.intro",
    rows: [
      { sec: "opencode", key: "autoUnsure", kind: "select", options: [{ value: "ask", label: "settings.openCodeAutoMode.unsure.ask" }, { value: "block", label: "settings.openCodeAutoMode.unsure.block" }] },
      { sec: "opencode", key: "autoAllow", kind: "list" },
      { sec: "opencode", key: "autoBlock", kind: "list" },
      { sec: "opencode", key: "autoEnvironment", kind: "list" },
      { sec: "opencode", key: "autoReplaceDefaults", kind: "switch" },
      { sec: "opencode", key: "autoModeLog", kind: "switch" },
      { sec: "opencode", key: "autoModeLogMaxMB", kind: "number", min: 1, max: 1000 },
    ],
    advanced: [
      { sec: "opencode", key: "autoSkipPermissions", kind: "list" },
      { sec: "opencode", key: "autoOnlyPermissions", kind: "list" },
    ],
  },
  history: {
    id: "history",
    title: "settings.section.history",
    rows: [
      { sec: "history", key: "enabled", kind: "switch" },
      { sec: "history", key: "exclude", kind: "list" },
    ],
  },
  performance: { id: "performance", title: "settings.section.performance", rows: [{ sec: "performance", key: "monitor", kind: "switch" }] },
} satisfies Record<string, DaemonSection>;

/** The global rows (`section.key`) the Project overrides; a string is overridden when it is not empty, as the daemon reads it. */
export function overriddenRows(o: ProjectOverrides): Set<string> {
  const rows = new Set<string>();
  if (o.mode !== undefined) rows.add("sessions.defaultMode");
  if (o.inlineTask?.model) rows.add("inlineTask.model");
  if (o.inlineTask?.openCodeModel) rows.add("inlineTask.openCodeModel");
  if (o.inlineTask?.codexModel) rows.add("inlineTask.codexModel");
  if (o.history?.enabled !== undefined) rows.add("history.enabled");
  if (o.commitMessage?.engine) rows.add("git.commitMessageEngine");
  if (o.commitMessage?.model) rows.add("git.commitMessageModel");
  if (o.commitMessage?.openCodeModel) rows.add("git.commitMessageOpenCodeModel");
  if (o.commitMessage?.codexModel) rows.add("git.commitMessageCodexModel");
  return rows;
}
