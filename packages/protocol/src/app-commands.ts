// App commands (CONTEXT.md "App command"): the slash commands claude-ui runs itself on every Engine. Which names and built-ins an Engine has is data of its adapter.

export type AppCommandId =
  | "model" | "effort" | "permissions" | "plan" | "usage" | "context" | "rename" | "export" | "copy" | "diff" | "status" | "theme" | "rewind" | "fork" | "config" | "memory"
  | "agents" | "sessions" | "connect" | "timeline" | "share" | "unshare" | "thinking" | "timestamps" | "open" | "terminal";

/** Why a built-in cannot run. `use:<name>`: another command does it. A web that does not know the code shows the general text. */
export type UnsupportedReason = "terminal" | "account" | "outOfScope" | "engineSettings" | `use:${string}`;

export type AppCommands = {
  /** Own name first, then the Engine's own aliases. An id without an entry is no App command of this Engine. */
  names: Partial<Record<AppCommandId, string[]>>;
  /** Built-ins of the Engine that cannot run here: never sent unless the session lists the name. */
  unsupported: Record<string, UnsupportedReason>;
  /** Commands the daemon runs itself: an alias of another Engine never takes one of these names. */
  reserved?: string[];
};

/** Every Engine's names per id: the aliases an Engine accepts besides its own. The order is the order of the rows. */
export const APP_COMMAND_ALIASES: Record<AppCommandId, string[]> = {
  model: ["model", "models", "mo"],
  effort: ["effort", "variants"],
  permissions: ["permissions", "allowed-tools"],
  plan: ["plan"],
  agents: ["agents", "agent"],
  sessions: ["sessions", "continue", "resume"],
  connect: ["connect", "login", "auth"],
  usage: ["usage", "cost", "stats"],
  context: ["context"],
  rename: ["rename", "name"],
  timeline: ["timeline"],
  rewind: ["rewind", "undo", "checkpoint"],
  fork: ["fork", "branch"],
  export: ["export"],
  copy: ["copy"],
  share: ["share"],
  unshare: ["unshare"],
  thinking: ["thinking", "toggle-thinking"],
  timestamps: ["timestamps", "toggle-timestamps"],
  status: ["status"],
  theme: ["theme", "themes"],
  config: ["config", "settings", "output-style"],
  memory: ["memory"],
  diff: ["diff"],
  open: ["open"],
  terminal: ["terminal"],
};
