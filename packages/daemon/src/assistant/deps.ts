// Everything an Assistant tool may reach of the daemon (docs/spec.md "Assistant"). Built once in server.ts; the slice files
// (observe.ts, drive.ts, ...) read only what they need, so a test fakes only that.
import type { Effort, Engine, ListResult, ModelInfo, PermissionMode, ProjectOverrides, ServerMessage, SettingsPatch, SettingsResult, Worktree } from "@claude-ui/protocol";
import type { Session } from "../session.ts";
import type { Sessions } from "../sessions.ts";
import type { SessionSettingsStore } from "../session-settings.ts";
import type { createSettings } from "../settings.ts";
import type { Projects } from "../projects.ts";
import type { Catalogues } from "../engine-catalogue.ts";
import type { CreateWorktreeOptions } from "../git.ts";
import type { createConfig } from "../config.ts";
import type { createPlugins } from "../plugins.ts";
import type { createAddons } from "../addons.ts";
import type { Sides } from "../sides.ts";
import type { PlanTracker } from "../plan-usage.ts";
import type { listSessions } from "@anthropic-ai/claude-agent-sdk";
import type { LogBuffer } from "../log-buffer.ts";
import type { Scheduler } from "../scheduler.ts";
import type { SideSchedules } from "../side-schedules.ts";

export type AssistantDeps = {
  /** `<config dir>/assistant`: the cwd of every Assistant session. */
  assistantDir: string;
  /** createDaemonMcp: the live session's cwd. */
  session: (id: string) => { cwd: string } | undefined;
  /** Live sessions of this daemon. */
  sessions: Pick<Sessions, "get" | "values">;
  /** Finds a live or restorable session. */
  find: (id: string, background?: boolean) => Promise<Session | undefined>;
  locate: (id: string) => Promise<{ cwd: string; live?: Session } | undefined>;
  /** The session list as `session.list` replies. */
  list: () => Promise<ListResult>;
  /** The link fields a fork of `parent` takes over (schedule-lineage.ts). */
  inheritSchedule?: (parent: string) => { fromScheduled?: true };
  /** sessions.json: the Assistant, origin and watch links. */
  links: SessionSettingsStore;
  appSettings: ReturnType<typeof createSettings>;
  projects: Projects;
  /** Sends the settings to every client (after the Assistant changed a Project's access). */
  broadcastSettings: () => void;
  worktreesOf: (cwd: string) => Promise<Worktree[] | undefined>;
  /** The canonical path when inside the allowed roots (or the Assistant folder). */
  allowed: (path: unknown) => string | undefined;
  real: (path: string) => string | undefined;
  /** The label of the Side a path belongs to; undefined for this daemon's own. */
  sideOf: (path: string) => string | undefined;
  broadcast: (m: ServerMessage) => void;
  /** Connected clients (browser tabs, apps) that a broadcast reaches. */
  clients: () => number;
  /** The Claude account of the Assistant's sessions, as configuration says (no turn is run): `kind` default | CLI login | token account. */
  claudeAccount: () => { kind: "default" | "cli" | "token"; name?: string; /** A Claude token is set in the daemon environment. */ envToken: boolean; /** A CLI login is stored on this computer. */ cliLogin: boolean };
  /** Sends a prompt to a session (Steering while it runs); resolves to an error. */
  sendPrompt: (s: Session, text: string, images?: string[], stillWanted?: () => boolean) => Promise<{ code: string; message: string } | undefined>;
  /** Cancels a scheduled automatic continue of the session (a user's send or rewind does). */
  cancelContinue: (id: string) => void;
  /** A new session in `cwd`; the caller links it afterwards (session_start: once its first prompt is taken). */
  createSession: (cwd: string, initial: { model?: string; permissionMode?: PermissionMode; effort?: Effort }, engine?: Engine) => Promise<Session>;
  /** Scheduled tasks; built after the Assistant, so read at each call. */
  scheduler: () => Pick<Scheduler, "list" | "create" | "update" | "remove" | "runNow" | "history">;
  /** The model list (value, resolvedModel, auto mode support). */
  models: () => ModelInfo[];
  catalogues: Catalogues;
  /** The access key (docs/spec.md "Assistant: access") of Assistant session `id`: its engine and model's provider, as far as known now; undefined = unknown (fail closed). */
  providerKey: (id: string) => string | undefined;
  /** Learns the key of an OpenCode `default` model (asks the Engine for its default model of the Assistant folder); `providerKey` answers it afterwards. */
  resolveProvider: (id: string) => Promise<string | undefined>;
  deleteSessionById: (id: string, force?: boolean) => Promise<{ code: string; message: string } | undefined>;
  createIn: (cwd: string, o?: Pick<CreateWorktreeOptions, "name" | "branch" | "base" | "checkout" | "onCreated">) => Promise<{ path: string; branch?: string }>;
  removeIn: (cwd: string, path: string, o: { expectSafe?: boolean; deleteBranch?: boolean }) => Promise<unknown>;
  /** `settings.set` as the settings area runs it (validation and every follow-up); resolves to the error. Never from a browser on the daemon machine: `editor` is refused. */
  settingsWrite: (patch: SettingsPatch) => { code: string; message: string } | undefined;
  /** `settings.project` for the local Side: one Project's overrides (null removes them); resolves to the error. */
  projectSettingsWrite: (cwd: string, overrides: ProjectOverrides | null) => { code: string; message: string } | undefined;
  /** The settings as a client gets them: with whether a Jira token is saved and the Claude token accounts (names, never tokens). */
  settingsReply: () => SettingsResult;
  addons?: ReturnType<typeof createAddons>;
  plugins: ReturnType<typeof createPlugins>;
  config: ReturnType<typeof createConfig>;
  sides?: Sides;
  /** The Scheduled tasks of the connected Sides (side-schedules.ts); built after the Assistant, so read at each call. */
  sideSchedules?: () => Pick<SideSchedules, "list" | "refuse" | "ownerOf"> | undefined;
  /** The plan usage tracker of the account a session in `cwd` runs on. */
  plans: (cwd: string) => Pick<PlanTracker, "refresh" | "rateLimit" | "current">;
  buildInfo?: { version?: string; stale(): string | undefined };
  /** The transcript scan (content search input). */
  transcripts: () => ReturnType<typeof listSessions>;
  /** The transcript file of session `id` whose transcript says cwd `cwd`. */
  transcriptFileOf: (id: string, cwd: string) => string;
  /** The daemon's last console lines (debug slice: logs_read, feedback_draft). */
  logs: Pick<LogBuffer, "lines">;
  /** Every secret this daemon holds (token, Jira and account tokens): never shown, whatever a log line says. */
  secretValues: () => string[];
};
