// Slash command picker logic: `/` at the start of an empty-argument prompt lists matching commands and skills.
import { APP_COMMAND_ALIASES, type AppCommandId, type AppCommands, type Effort, type EngineCapabilities, type ModelInfo, type PermissionMode, type SlashCommand, type UnsupportedReason } from "@claude-ui/protocol";
import { t, type Key } from "./i18n.ts";
import { EFFORT_LABEL, MODE_KEYS } from "./toolbar-options.ts";

export type CommandToken = { start: number; query: string; /** End of the whole word: a caret inside it leaves the rest of the word after the caret. */ end: number; lead: boolean };

/**
 * The `/word` that ends at the caret and starts the text or follows whitespace (like `@`); undefined when the picker is closed.
 * `lead`: the word is the whole prompt, so a picked row runs as a command; otherwise a picked row only replaces the token.
 */
export function activeCommand(text: string, caret: number): CommandToken | undefined {
  const m = /(?:^|\s)\/([^\s/]*)$/.exec(text.slice(0, caret));
  if (!m) return undefined;
  const start = caret - m[1]!.length - 1;
  const end = caret + /^\S*/.exec(text.slice(caret))![0].length;
  return { start, query: m[1]!, end, lead: start === 0 && !text.slice(end).trim() };
}

/** The text after choosing a command in the middle of a prompt: the token becomes `/name ` (one space) and the caret goes after it. */
export function insertSlash(text: string, t: CommandToken, name: string) {
  const token = `/${name} `;
  return { text: text.slice(0, t.start) + token + text.slice(t.end).replace(/^ /, ""), caret: t.start + token.length };
}

/** Matching commands for the `/name-prefix` at the caret; undefined when the picker is closed. */
export function matchCommands<T extends SlashCommand>(commands: T[], text: string, caret = text.length): T[] | undefined {
  const m = activeCommand(text, caret);
  if (!m) return undefined;
  const q = m.query.toLowerCase();
  const names = (c: T) => [c.name, ...(c.aliases ?? [])].map((n) => n.toLowerCase());
  // 0 exact, 1 prefix, 2 substring, 3 no match; Enter picks the first row, so an exact name wins.
  const rank = (c: T) =>
    names(c).includes(q) ? 0 : names(c).some((n) => n.startsWith(q)) ? 1 : c.name.toLowerCase().includes(q) ? 2 : 3;
  return commands
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r < 3)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.c);
}

/**
 * Choosing a command sends it, unless it takes arguments and was not typed in full: then the prompt box gets `/name ` to type them.
 * `typed`: the prompt box text; `/name` typed in full sends at once, as Enter does in Claude Code.
 */
export function choose<T extends SlashCommand>(c: T, typed = ""): { send: string } | { text: string } {
  const full = [c.name, ...(c.aliases ?? [])].some((n) => typed.toLowerCase() === `/${n.toLowerCase()}`);
  return c.argumentHint && !full ? { text: `/${c.name} ` } : { send: `/${c.name}` };
}

/** /btw (docs/spec.md "Aside"): the question after it ("" when none); undefined for any other text. Handled by the web app, never sent. */
export const asideOf = (text: string) => /^\/btw(?:\s+([\s\S]*))?$/.exec(text.trim())?.[1]?.trim() ?? (text.trim() === "/btw" ? "" : undefined);
/** The picker row of /btw. */
export const ASIDE_COMMAND: SlashCommand = { name: "btw", get description() { return t("app.slash.btw"); }, argumentHint: "<question>" };

/** /quick-compact (docs/spec.md "Quick compact"): typed alone it digests the session into a new one; handled by the web app, never sent. */
export const isQuickCompact = (text: string) => text.trim() === "/quick-compact";
/** The picker row of /quick-compact. */
export const QUICK_COMPACT_COMMAND: SlashCommand = { name: "quick-compact", get description() { return t("app.slash.quickCompact"); }, argumentHint: "" };

/** The dialogs the web app opens itself: the App commands (`/sessions` opens `resume`) and the dialog commands. */
export type DialogName = "mcp" | "skills" | "plugins" | "addons" | "resume" | "shells" | Exclude<AppCommandId, "sessions">;

/**
 * A picker row the web app handles; `unavailable`: why it cannot run now (dimmed row, the reason shows on Enter). `args`: text after the name is passed on (`/rename <title>`).
 * `app`: an App command (CONTEXT.md), which wins over a session command of the same name; not under one of its `foreign` aliases.
 */
export type CommandRow = SlashCommand & { dialog: DialogName; app?: AppCommandId; always?: boolean; unavailable?: string; args?: true; foreign?: string[] };

/**
 * Commands the web app handles itself, like the VS Code extension: typed alone they open a dialog and are not sent.
 * `always`: also when the CLI has a command of that name (`/mcp`); the others only without one (the CLI's own command wins).
 */
export const DIALOG_COMMANDS: CommandRow[] = [
  { name: "mcp", aliases: ["mcps"], get description() { return t("app.slash.mcp"); }, argumentHint: "", dialog: "mcp", always: true },
  { name: "skills", aliases: ["help"], get description() { return t("app.slash.skills"); }, argumentHint: "", dialog: "skills" },
  { name: "plugins", aliases: ["plugin", "marketplace"], get description() { return t("app.slash.plugins"); }, argumentHint: "", dialog: "plugins" },
  { name: "addons", get description() { return t("app.slash.addons"); }, argumentHint: "", dialog: "addons" },
  { name: "tasks", aliases: ["bashes"], get description() { return t("app.slash.tasks"); }, argumentHint: "", dialog: "shells", always: true },
  { name: "resume", aliases: ["continue"], get description() { return t("app.slash.resume"); }, argumentHint: "", dialog: "resume", always: true },
];

/** What decides which OpenCode rows are available and how they read. */
export type OpenCodeRowsCtx = { variants: boolean; agents: boolean; share: boolean; prompts: number; empty: boolean; thinking: boolean; timestamps: boolean };

/** `session`: false in the New session tab. `variants`: the model has effort levels. `planMode`: plan is among the offered modes. `canUsage` / `canContext`: there is data to show. */
export type AppRowsCtx = OpenCodeRowsCtx & { session: boolean; planMode: boolean; canUsage: boolean; canContext: boolean; forkAt: boolean; forkSession: boolean; running: boolean };

const row = (name: string, dialog: DialogName, description: () => string, more: Partial<CommandRow> = {}): CommandRow => ({
  name,
  get description() { return description(); },
  argumentHint: "",
  dialog,
  ...more,
});
const un = (reason: string | undefined) => (reason ? { unavailable: reason } : {});
const text = (key: Key) => () => t(key);

/** Each App command: its description, and why it cannot run now. */
const APP_ROWS: Record<AppCommandId, { description: (c: AppRowsCtx) => Key; unavailable?: (c: AppRowsCtx) => string | undefined; args?: true }> = {
  model: { description: () => "app.slash.models", args: true },
  effort: { description: () => "app.slash.variants", unavailable: (c) => (c.variants ? undefined : t("app.slash.noVariants")), args: true },
  permissions: { description: () => "app.slash.permissions", args: true },
  plan: { description: () => "app.slash.plan", unavailable: (c) => (c.planMode ? undefined : t("app.slash.noPlanMode")), args: true },
  agents: { description: () => "app.slash.agents", unavailable: (c) => (c.agents ? undefined : t("engine.unsupported")) },
  sessions: { description: () => "app.slash.sessions" },
  connect: { description: () => "app.slash.connect" },
  usage: { description: () => "app.slash.usage", unavailable: (c) => (c.canUsage ? undefined : t("app.slash.noUsage")) },
  context: { description: () => "app.slash.context", unavailable: (c) => (c.canContext ? undefined : t("app.slash.noContext")) },
  rename: { description: () => "app.slash.rename", args: true },
  timeline: { description: () => "app.slash.timeline", unavailable: (c) => noPrompts(c) },
  rewind: { description: () => "app.slash.rewind", unavailable: (c) => noPrompts(c) ?? (c.running ? t("app.slash.stopFirst") : undefined) },
  fork: { description: (c) => (c.forkAt ? "app.slash.fork" : "app.slash.forkSession"), unavailable: (c) => noPrompts(c) },
  export: { description: () => "app.slash.export", unavailable: (c) => emptySession(c) },
  copy: { description: () => "app.slash.copy", unavailable: (c) => emptySession(c) },
  share: { description: () => "app.slash.share", unavailable: (c) => (c.share ? undefined : t("engine.unsupported")) },
  unshare: { description: () => "app.slash.unshare", unavailable: (c) => (c.share ? undefined : t("engine.unsupported")) },
  thinking: { description: (c) => (c.thinking ? "app.slash.thinkingHide" : "app.slash.thinkingShow") },
  timestamps: { description: (c) => (c.timestamps ? "app.slash.timestampsHide" : "app.slash.timestampsShow") },
  status: { description: () => "app.slash.status" },
  theme: { description: () => "app.slash.themes" },
  config: { description: () => "app.slash.config" },
  memory: { description: () => "app.slash.memory" },
  diff: { description: () => "app.slash.diff" },
  open: { description: () => "app.slash.open" },
  terminal: { description: () => "app.slash.terminal" },
};
const noPrompts = (c: AppRowsCtx) => (c.prompts === 0 ? t("app.slash.noPrompts") : undefined);
const emptySession = (c: AppRowsCtx) => (c.empty ? t("app.slash.emptySession") : undefined);
/** They need no session: they work in the New session tab. */
const NO_SESSION: ReadonlySet<AppCommandId> = new Set(["model", "effort", "permissions", "plan", "usage", "config", "memory", "theme", "sessions"]);

/** The rows of the App commands an Engine has, under its own names; the other Engines' names are aliases, unless the Engine uses one for something else or the session has a command of that name. */
export function appRows(app: AppCommands, c: AppRowsCtx): CommandRow[] {
  return (Object.keys(APP_COMMAND_ALIASES) as AppCommandId[]).flatMap((id) => {
    const own = app.names[id];
    if (!own || (id === "fork" && !c.forkAt && !c.forkSession)) return [];
    const foreign = APP_COMMAND_ALIASES[id].filter((n) => !own.includes(n) && !Object.hasOwn(app.unsupported, n) && !app.reserved?.includes(n));
    const { description, unavailable, args } = APP_ROWS[id];
    const reason = !c.session && !NO_SESSION.has(id) ? t("app.slash.needsSession") : unavailable?.(c);
    return [row(own[0]!, id === "sessions" ? "resume" : id, () => t(description(c)), { app: id, always: true, aliases: [...own.slice(1), ...foreign], foreign, ...(args && { args }), ...un(reason) })];
  });
}

/** The rows of a daemon before App commands: OpenCode's session commands (the Engine with `providers`), else `/fork` for one that forks from a prompt. Not `always`: a server command of the same name or alias wins. */
export function legacyRows(caps: EngineCapabilities, c: OpenCodeRowsCtx): CommandRow[] {
  const prompts = c.prompts === 0 ? t("app.slash.noPrompts") : undefined;
  const empty = c.empty ? t("app.slash.emptySession") : undefined;
  const unsupported = t("engine.unsupported");
  const fork = row("fork", "fork", text("app.slash.fork"), un(prompts));
  if (!caps.providers) return caps.forkAt ? [fork] : [];
  return [
    row("models", "model", text("app.slash.models"), { aliases: ["mo", "model"] }),
    row("variants", "effort", text("app.slash.variants"), { aliases: ["effort"], ...un(c.variants ? undefined : t("app.slash.noVariants")) }),
    row("agents", "agents", text("app.slash.agents"), { aliases: ["agent"], ...un(c.agents ? undefined : unsupported) }),
    row("sessions", "resume", text("app.slash.sessions"), { aliases: ["continue"] }),
    row("connect", "connect", text("app.slash.connect")),
    row("rename", "rename", text("app.slash.rename"), { args: true }),
    row("timeline", "timeline", text("app.slash.timeline"), un(prompts)),
    fork,
    row("export", "export", text("app.slash.export"), un(empty)),
    row("copy", "copy", text("app.slash.copy"), un(empty)),
    row("share", "share", text("app.slash.share"), un(c.share ? undefined : unsupported)),
    row("unshare", "unshare", text("app.slash.unshare"), un(c.share ? undefined : unsupported)),
    row("thinking", "thinking", text(c.thinking ? "app.slash.thinkingHide" : "app.slash.thinkingShow"), { aliases: ["toggle-thinking"] }),
    row("timestamps", "timestamps", text(c.timestamps ? "app.slash.timestampsHide" : "app.slash.timestampsShow"), { aliases: ["toggle-timestamps"] }),
    row("status", "status", text("app.slash.status")),
    row("themes", "theme", text("app.slash.themes")),
    row("help", "skills", text("app.slash.help")),
    row("diff", "diff", text("app.slash.diff")),
    row("open", "open", text("app.slash.open")),
    row("terminal", "terminal", text("app.slash.terminal")),
  ];
}

/**
 * Why the built-in a prompt names cannot run here; undefined for any other text, and when the session lists the name (a custom command or a skill of that name is sent).
 * Also undefined while the session's list has not arrived: a loaded list is never empty (every Engine has commands of its own).
 */
export function unsupportedOf(prompt: string, commands: SlashCommand[], app: AppCommands | undefined): UnsupportedReason | undefined {
  const name = /^\/(\S+)/.exec(prompt.trim())?.[1];
  return name && app && commands.length && Object.hasOwn(app.unsupported, name) && !has(commands, name) ? app.unsupported[name] : undefined;
}

/** The message of a refused built-in. A code of a newer daemon shows the general text. */
export function unsupportedText(name: string, reason: UnsupportedReason): string {
  if (reason.startsWith("use:")) return t("app.slash.unsupported.use", { name, other: reason.slice(4) });
  const known = reason === "terminal" || reason === "account" || reason === "outOfScope" || reason === "engineSettings";
  return t(`app.slash.unsupported.${known ? reason : "general"}` as Key, { name });
}

/**
 * The value the argument of `/model`, `/effort` or `/permissions` means: an exact value, else an exact label, else the only one that starts with it or has it as a word.
 * Case does not count. Undefined when none or several match: the picker opens.
 */
export function matchValue(id: "model" | "effort" | "permissions", arg: string, o: { models: ModelInfo[]; efforts: Effort[]; modes: PermissionMode[] }): string | undefined {
  const options: { value: string; labels: string[] }[] =
    id === "model" ? o.models.map((m) => ({ value: m.value, labels: [m.displayName] }))
    : id === "effort" ? o.efforts.map((e) => ({ value: e, labels: [t(EFFORT_LABEL[e])] }))
    : o.modes.map((m) => ({ value: m, labels: [t(MODE_KEYS[m].label), t(MODE_KEYS[m].short)] }));
  const q = arg.trim().toLowerCase();
  if (!q) return undefined;
  const lower = (s: string) => s.toLowerCase();
  const exact = options.find((x) => lower(x.value) === q) ?? options.find((x) => x.labels.some((l) => lower(l) === q));
  if (exact) return exact.value;
  const near = options.filter((x) => [x.value, ...x.labels].map(lower).some((s) => s.startsWith(q) || s.split(/[^\p{L}\p{N}]+/u).includes(q)));
  return near.length === 1 ? near[0]!.value : undefined;
}

/** The folder of session `id` for `/status`: its list row, else its session info; undefined when neither is known. */
export const sessionCwd = (id: string, list: readonly { id: string; cwd: string }[], infos: Record<string, { cwd: string } | undefined>): string | undefined => list.find((x) => x.id === id)?.cwd ?? infos[id]?.cwd;

const namesOf = (c: SlashCommand) => [c.name, ...(c.aliases ?? [])];
const has = (commands: SlashCommand[], name: string) => commands.some((c) => namesOf(c).includes(name));
/** Another Engine's name for an App command gives way to the session's command of that name. */
const givesWay = (row: CommandRow, name: string, commands: SlashCommand[]) => !!row.foreign?.includes(name) && has(commands, name);

/**
 * `quickCompact`: false when the Engine has none. The picker's rows: the session's commands plus the dialog commands (a CLI row of the same name gives way to `always` ones) plus `extra` rows.
 * An App command row replaces every session command of its names and the dialog row of the same UI; another `extra` row gives way to a session command of the same name or alias.
 */
export const withDialogCommands = (commands: SlashCommand[], extra: CommandRow[] = [], quickCompact = true): (SlashCommand & { unavailable?: string })[] => {
  const app = extra.filter((x) => x.app).map((x) => ({ ...x, aliases: x.aliases?.filter((n) => !givesWay(x, n, commands)) }));
  const taken = new Set(app.flatMap(namesOf));
  return [
    ...commands.filter((c) => c.name !== ASIDE_COMMAND.name && c.name !== QUICK_COMPACT_COMMAND.name && !DIALOG_COMMANDS.some((d) => d.always && d.name === c.name) && !namesOf(c).some((n) => taken.has(n))),
    ...DIALOG_COMMANDS.filter((d) => (d.always || !has(commands, d.name)) && !extra.some((x) => x.name === d.name) && !app.some((x) => x.dialog === d.dialog)),
    ...app,
    ...extra.filter((d) => !d.app && !namesOf(d).some((n) => has(commands, n))),
    ASIDE_COMMAND,
    ...(quickCompact ? [QUICK_COMPACT_COMMAND] : []),
  ];
};

/** The row a prompt is for, when the web app handles it itself (see `dialogOf`). */
export function rowOf(text: string, commands: SlashCommand[] = [], extra: CommandRow[] = []): CommandRow | undefined {
  const m = /^\/(\S+)(\s+\S[\s\S]*)?$/.exec(text.trim());
  const name = m?.[1];
  if (!name) return undefined;
  const byName = (d: CommandRow) => namesOf(d).includes(name);
  const x = extra.find(byName);
  if (x) {
    if (givesWay(x, name, commands)) return undefined;
    const unused = !!m[2] && !x.args && x.dialog !== "resume";
    // An App command wins over the session's command, except for arguments it cannot take.
    if (x.app) return unused && has(commands, name) ? undefined : x;
    return unused || has(commands, name) ? undefined : x;
  }
  const d = DIALOG_COMMANDS.find(byName);
  if (!d || (m[2] && d.dialog !== "resume")) return undefined;
  return d.always || !has(commands, name) ? d : undefined;
}

/** The dialog a prompt opens instead of being sent: `/mcp`, `/tasks`, `/bashes` alone; `/resume` alone or with text; `/skills`, `/help`, `/plugins`, `/plugin`, `/marketplace` alone unless the CLI has a command of that name; `extra` rows alone, or with arguments (see `rowOf`). */
export const dialogOf = (text: string, commands: SlashCommand[] = [], extra: CommandRow[] = []): DialogName | undefined => rowOf(text, commands, extra)?.dialog;

/** The text after the command name (`/resume` and `/rename` take it); undefined without any. */
export const dialogArg = (text: string) => /^\/\S+\s+(\S[\s\S]*)$/.exec(text.trim())?.[1];
