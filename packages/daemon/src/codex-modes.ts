// The permission modes of a Codex session as Codex parameters (docs/spec.md "Codex engine"). Nothing else builds a policy.
// No mode uses `approvalPolicy: "never"`: Codex then refuses without an item, and the user would not see the refusal.
import type { PermissionMode } from "@claude-ui/protocol";

export const CODEX_MODES: PermissionMode[] = ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"];

/** `thread/start` and `thread/resume`: a resumed thread otherwise keeps the policy of its last turn, also full access. */
export const START_POLICY = { sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user" } as const;
/** `config` of `thread/start` and `thread/resume`: without the first, Codex asks no questions outside Plan mode; without the second, it starts no turn when a background subagent ends. */
export const THREAD_CONFIG = { "features.default_mode_request_user_input": true, "features.wake_on_agent_messages": true, suppress_unstable_features_warning: true } as const;

const WORKSPACE = { type: "workspaceWrite", writableRoots: [] as string[], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false } as const;
const READ_ONLY = { type: "readOnly", networkAccess: false } as const;

type Rules = { approvalPolicy: "untrusted" | "on-request"; sandboxPolicy: object; approvalsReviewer: "user" | "auto_review"; collaboration: "default" | "plan" };

function rulesOf(mode: PermissionMode): Rules {
  switch (mode) {
    case "default":
      return { approvalPolicy: "untrusted", sandboxPolicy: WORKSPACE, approvalsReviewer: "user", collaboration: "default" };
    case "acceptEdits":
      return { approvalPolicy: "on-request", sandboxPolicy: WORKSPACE, approvalsReviewer: "user", collaboration: "default" };
    case "plan":
      return { approvalPolicy: "on-request", sandboxPolicy: READ_ONLY, approvalsReviewer: "user", collaboration: "plan" };
    case "dontAsk":
      return { approvalPolicy: "on-request", sandboxPolicy: READ_ONLY, approvalsReviewer: "user", collaboration: "default" };
    case "auto":
      return { approvalPolicy: "on-request", sandboxPolicy: WORKSPACE, approvalsReviewer: "auto_review", collaboration: "default" };
    case "bypassPermissions":
      return { approvalPolicy: "on-request", sandboxPolicy: { type: "dangerFullAccess" }, approvalsReviewer: "user", collaboration: "default" };
    case "config":
      throw new Error(`Codex has no permission mode ${mode}`);
    default: {
      const unknown: never = mode;
      throw new Error(`Codex has no permission mode ${unknown}`);
    }
  }
}

/** The fields of `turn/start` that hold the mode. All of them, every turn: Codex keeps the value of the turn before for a missing one. */
export function policyOf(mode: PermissionMode, model: string, effort: string | null) {
  const { collaboration, ...rules } = rulesOf(mode);
  return { ...rules, model, collaborationMode: { mode: collaboration, settings: { model, reasoning_effort: effort, developer_instructions: null } } };
}

/** What the daemon does with a request of a turn that started in `turn` while the session is in `now`: the stricter of both. */
export function verdictOf(kind: "command" | "file" | "mcp", turn: PermissionMode, now: PermissionMode): "ask" | "decline" | "accept" {
  const either = (m: PermissionMode) => turn === m || now === m;
  if (either("dontAsk") || (kind === "file" && either("plan"))) return "decline";
  return kind === "mcp" && turn === "bypassPermissions" && now === "bypassPermissions" ? "accept" : "ask";
}

/** What a daemon tool does: `read` changes nothing, `act` does what the daemon lets a session do unasked, `ask` needs the user, `always` also in bypass. */
export type ToolClass = "read" | "act" | "ask" | "always";

/** What the daemon does with a call of one of its tools: Codex never asks for these. The stricter of both modes, as above. */
export function toolVerdict(cls: ToolClass, turn: PermissionMode, now: PermissionMode): "ask" | "decline" | "accept" {
  const one = (m: PermissionMode) => {
    if (cls === "read" || (m === "bypassPermissions" && cls !== "always")) return "accept";
    if (m === "dontAsk") return "decline";
    // A worker can write and a terminal is a shell: a read-only mode asks for both.
    return cls === "act" && (m === "default" || m === "acceptEdits" || m === "auto") ? "accept" : "ask";
  };
  const both = [one(turn), one(now)];
  return both.includes("decline") ? "decline" : both.includes("ask") ? "ask" : "accept";
}

/** How much a mode lets run unasked, by `rulesOf`. */
const WIDTH: Record<PermissionMode, number> = { default: 0, plan: 1, dontAsk: 1, acceptEdits: 2, auto: 3, bypassPermissions: 4, config: 0 };
const writes = (m: PermissionMode) => m !== "plan" && m !== "dontAsk";

/** `now` allows less than `before`: what was started in `before` must not go on. */
export const isStricter = (now: PermissionMode, before: PermissionMode) => WIDTH[now] < WIDTH[before] || (!writes(now) && writes(before));

/** The one of both that allows less: one that does not write comes first. */
export const stricterOf = (a: PermissionMode, b: PermissionMode): PermissionMode => (writes(a) !== writes(b) ? (writes(a) ? b : a) : WIDTH[b] < WIDTH[a] ? b : a);
