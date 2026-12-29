// The App command names and unsupported built-ins of each Engine adapter (`EngineCapabilities.appCommands`). Pure data: the web's tests read the same tables.
import type { AppCommandId, AppCommands, UnsupportedReason } from "@claude-ui/protocol";

const rows = (reason: UnsupportedReason, names: string) => Object.fromEntries(names.split(" ").map((n) => [n, reason]));
const own = (...ids: AppCommandId[]) => Object.fromEntries(ids.map((id) => [id, [id]])) as Partial<Record<AppCommandId, string[]>>;

/** Claude Code and Codex: the same ids, each under its own name. */
const SHARED = own("model", "effort", "permissions", "plan", "usage", "context", "rename", "export", "copy", "diff", "status", "theme", "rewind", "fork", "config", "memory", "timeline", "thinking", "timestamps");

export const CLAUDE_APP_COMMANDS: AppCommands = {
  names: {
    ...SHARED,
    permissions: ["permissions", "allowed-tools"],
    usage: ["usage", "cost", "stats"],
    rename: ["rename", "name"],
    rewind: ["rewind", "undo", "checkpoint"],
    fork: ["fork", "branch"],
    config: ["config", "settings", "output-style"],
    thinking: ["thinking", "toggle-thinking"],
    timestamps: ["timestamps", "toggle-timestamps"],
  },
  unsupported: {
    ...rows("terminal", "vim statusline ide terminal-setup keybindings tui scroll-speed exit quit stickers radio buddy powerup voice background bg stop cd desktop app mobile android ios teleport feedback bug release-notes install-github-app install-slack-app web-setup chrome sandbox session remote-env workflows advisor subtask artifacts schedule ultrareview"),
    ...rows("outOfScope", "hooks add-dir"),
    ...rows("account", "login logout upgrade extra-usage passes rate-limit-options privacy-settings setup-bedrock setup-vertex"),
    ...rows("engineSettings", "remote-control rc"),
  },
};

export const CODEX_APP_COMMANDS: AppCommands = {
  names: { ...SHARED, thinking: ["thinking", "toggle-thinking"], timestamps: ["timestamps", "toggle-timestamps"] },
  unsupported: {
    ...rows("terminal", "vim keymap statusline title pet pets raw ide mention debug-config rollout quit exit feedback warnings cd pwd cwd daemon experimental presets daybreak persistent voice app apps worktree import recap rc remote setup-default-sandbox test-approval debug-m-drop debug-m-update agents subagents dot archive delete"),
    ...rows("outOfScope", "hooks memories approve"),
    ...rows("account", "logout"),
    ...rows("use:btw", "side"),
    ...rows("use:tasks", "ps stop clean"),
  },
};

const OPENCODE_NAMES: AppCommands["names"] = {
  ...SHARED,
  model: ["models", "mo"],
  effort: ["variants"],
  theme: ["themes"],
  agents: ["agents", "agent"],
  sessions: ["sessions", "continue", "resume"],
  thinking: ["thinking", "toggle-thinking"],
  timestamps: ["timestamps", "toggle-timestamps"],
  ...own("connect", "share", "unshare", "open", "terminal"),
};
/** `/undo` and `/redo` are the daemon's commands (LOCAL_COMMANDS of the OpenCode adapters). */
const OPENCODE_RESERVED = ["undo", "redo"];

export const OPENCODE_APP_COMMANDS: AppCommands = {
  names: OPENCODE_NAMES,
  unsupported: rows("terminal", "exit quit q editor debug warp move workspaces org orgs switch-org"),
  reserved: OPENCODE_RESERVED,
};

export const OPENCODE2_APP_COMMANDS: AppCommands = {
  names: { ...OPENCODE_NAMES, config: ["settings", "config"], connect: ["connect", "login", "auth"] },
  unsupported: { ...rows("terminal", "exit quit q editor debug highlights update pair web restart reload cd worktrees find"), ...rows("use:usage", "stats") },
  reserved: OPENCODE_RESERVED,
};
