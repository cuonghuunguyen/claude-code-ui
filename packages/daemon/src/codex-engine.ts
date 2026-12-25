// The Codex Engine (docs/spec.md "Codex engine"): experimental. A session is an empty thread of the app-server; it cannot run a prompt yet.
import { capabilitiesFromSupport, type Effort, type PermissionMode, type SupportTable } from "@claude-ui/protocol";
import { gap, type Engine, type EngineSession } from "./engine.ts";
import { DeniedRetryError } from "./denied-retry.ts";
import type { Session, SessionSettings } from "./session.ts";
import type { CodexServer } from "./codex-server.ts";

const LATER = "Not in this version of claude-ui yet.";
const later = { gap: LATER };

export const CODEX_SUPPORT: SupportTable = {
  shell: later, permissions: later, questions: later, interrupt: later, subagents: later, inlineTask: later, forkRun: later, rewind: later, steering: later, effort: later,
  aside: later, contextUsage: later, planMeter: later, slashCommands: later, quickCompactInPlace: later,
  deniedRetry: { gap: "Codex only tells its reviewer about the user's approval; the reviewer can deny the call again." },
  backgroundSubagents: { gap: "Codex starts no turn of the parent when a background subagent ends." },
  fileRewind: { gap: "Codex's revert changes the conversation only; it does not restore files." },
  agents: { gap: "Codex has no primary agents to run a session as." },
  account: { gap: "Codex has one login per CODEX_HOME; there is no account switch." },
  providers: { gap: "Codex signs in through its own account; claude-ui offers no provider sign-in for it." },
  quickCompactKeepsTasks: { gap: "thread/revert restarts the thread and ends its background commands." },
  share: { gap: "Codex has no share link for a session." },
};
const MODES: PermissionMode[] = ["default"];
export const CODEX_CAPABILITIES = capabilitiesFromSupport(CODEX_SUPPORT, { permissionModes: MODES });
export const CODEX_NO_PROMPT = "Codex sessions cannot run prompts in this version of claude-ui yet.";

/** A value this Engine has no choice of yet: only the default is accepted. */
const only = (value: string, what: string) => {
  if (value !== "default") throw new Error(`${what} ${value} is not available for a Codex session`);
};

class CodexSession implements EngineSession {
  staleLogin = false;
  constructor(private readonly server: CodexServer) {}

  begin() {}
  settings = (): SessionSettings => ({ model: "default", permissionMode: "default", effort: "default" });
  subscribed() {}
  beforeStateEvent() {}
  idle() {}
  bashCwdPinned = () => false;
  prompt = (): string => {
    throw new Error(CODEX_NO_PROMPT);
  };
  localDraft = async () => undefined;
  setModel = async (model: string) => only(model, "Model");
  setPermissionMode = async (mode: PermissionMode) => only(mode, "Permission mode");
  setEffort = async (effort: Effort) => only(effort, "Effort");
  setAgent = async () => gap(CODEX_SUPPORT, "agents");
  refreshAgents = async () => gap(CODEX_SUPPORT, "agents");
  interrupt = async () => {};
  inlineTask = async () => gap(CODEX_SUPPORT, "inlineTask");
  forkRun = async () => gap(CODEX_SUPPORT, "forkRun");
  stopSubagent = async () => gap(CODEX_SUPPORT, "subagents");
  backgroundShell = async () => gap(CODEX_SUPPORT, "shell");
  allowDenied = (): string | undefined => {
    throw new DeniedRetryError("unsupported", (CODEX_SUPPORT.deniedRetry as { gap: string }).gap);
  };
  alwaysAllowDenied = async () => this.allowDenied();
  stopShell = async () => gap(CODEX_SUPPORT, "shell");
  shellOutput = async () => gap(CODEX_SUPPORT, "shell");
  previewRewind = async () => gap(CODEX_SUPPORT, "rewind");
  rewind = async () => gap(CODEX_SUPPORT, "rewind");
  sync = async () => {};
  close = async () => {};
  activity = () => ({ received: 0, at: 0, progress: 0 });
  live = () => this.server.running();
  reloadPlugins = async () => undefined;
  restartQuery() {}
  releaseQuery = () => false;
  externalTurnRunning = () => false;
  untitled = () => true;
  bash = () => gap(CODEX_SUPPORT, "shell");
  bashRunning = () => false;
  working = () => false;
  takesQueued = () => true;
  compactBlock = () => LATER;
  quickCompacting = () => false;
  compactInPlace = async () => gap(CODEX_SUPPORT, "quickCompactInPlace");
}

export const createCodexEngine = (server: CodexServer): Engine => ({
  name: "codex",
  support: CODEX_SUPPORT,
  capabilities: CODEX_CAPABILITIES,
  permissionModes: () => [...MODES],
  open: (_session: Session) => new CodexSession(server),
});
