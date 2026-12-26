// Slash command picker logic: `/` at the start of an empty-argument prompt lists matching commands and skills.
import type { SlashCommand } from "@claude-ui/protocol";
import { t } from "./i18n.ts";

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

/** OpenCode session commands the web app runs itself (GH-1310). */
export type SessionCommand = "models" | "variants" | "agents" | "connect" | "rename" | "timeline" | "fork" | "export" | "copy" | "share" | "unshare" | "thinking" | "timestamps" | "status" | "themes" | "diff" | "open" | "terminal";

/** The dialogs the web app opens itself. */
export type DialogName = "mcp" | "skills" | "plugins" | "addons" | "resume" | "shells" | SessionCommand;

/** A picker row the web app handles; `unavailable`: why it cannot run now (dimmed row, the reason shows on Enter). `args`: text after the name is passed on (`/rename <title>`). */
export type CommandRow = SlashCommand & { dialog: DialogName; always?: boolean; unavailable?: string; args?: true };

/**
 * Commands the web app handles itself, like the VS Code extension: typed alone they open a dialog and are not sent.
 * `always`: also when the CLI has a command of that name (`/mcp`); the others only without one (the CLI's own command wins).
 */
export const DIALOG_COMMANDS: CommandRow[] = [
  { name: "mcp", aliases: ["mcps"], get description() { return t("app.slash.mcp"); }, argumentHint: "", dialog: "mcp", always: true },
  { name: "skills", get description() { return t("app.slash.skills"); }, argumentHint: "", dialog: "skills" },
  { name: "plugins", aliases: ["plugin", "marketplace"], get description() { return t("app.slash.plugins"); }, argumentHint: "", dialog: "plugins" },
  { name: "addons", get description() { return t("app.slash.addons"); }, argumentHint: "", dialog: "addons" },
  { name: "tasks", aliases: ["bashes"], get description() { return t("app.slash.tasks"); }, argumentHint: "", dialog: "shells", always: true },
  { name: "resume", get description() { return t("app.slash.resume"); }, argumentHint: "", dialog: "resume", always: true },
];

/** The row of `/plugins` for an Engine without that dialog: it gives the reason instead of the dialog. */
export const noPluginsRow = (): CommandRow => ({ ...DIALOG_COMMANDS.find((d) => d.dialog === "plugins")!, unavailable: t("engine.unsupported") });

/** What decides which OpenCode rows are available and how they read. */
export type OpenCodeRowsCtx = { variants: boolean; agents: boolean; share: boolean; prompts: number; empty: boolean; thinking: boolean; timestamps: boolean };

/** The OpenCode session rows (GH-1310). Not `always`: a server command of the same name or alias wins. */
export function openCodeCommands(c: OpenCodeRowsCtx): CommandRow[] {
  const row = (name: string, dialog: DialogName, description: () => string, more: Partial<CommandRow> = {}): CommandRow => ({
    name,
    get description() { return description(); },
    argumentHint: "",
    dialog,
    ...more,
  });
  const noPrompts = c.prompts === 0 ? t("app.slash.noPrompts") : undefined;
  const emptySession = c.empty ? t("app.slash.emptySession") : undefined;
  const unsupported = t("engine.unsupported");
  const un = (reason: string | undefined) => (reason ? { unavailable: reason } : {});
  return [
    row("models", "models", () => t("app.slash.models"), { aliases: ["mo", "model"] }),
    row("variants", "variants", () => t("app.slash.variants"), { aliases: ["effort"], ...un(c.variants ? undefined : t("app.slash.noVariants")) }),
    row("agents", "agents", () => t("app.slash.agents"), { aliases: ["agent"], ...un(c.agents ? undefined : unsupported) }),
    row("sessions", "resume", () => t("app.slash.sessions"), { aliases: ["continue"] }),
    row("connect", "connect", () => t("app.slash.connect")),
    row("rename", "rename", () => t("app.slash.rename"), { args: true }),
    row("timeline", "timeline", () => t("app.slash.timeline"), un(noPrompts)),
    row("fork", "fork", () => t("app.slash.fork"), un(noPrompts)),
    row("export", "export", () => t("app.slash.export"), un(emptySession)),
    row("copy", "copy", () => t("app.slash.copy"), un(emptySession)),
    row("share", "share", () => t("app.slash.share"), un(c.share ? undefined : unsupported)),
    row("unshare", "unshare", () => t("app.slash.unshare"), un(c.share ? undefined : unsupported)),
    row("thinking", "thinking", () => t(c.thinking ? "app.slash.thinkingHide" : "app.slash.thinkingShow"), { aliases: ["toggle-thinking"] }),
    row("timestamps", "timestamps", () => t(c.timestamps ? "app.slash.timestampsHide" : "app.slash.timestampsShow"), { aliases: ["toggle-timestamps"] }),
    row("status", "status", () => t("app.slash.status")),
    row("themes", "themes", () => t("app.slash.themes")),
    row("help", "skills", () => t("app.slash.help")),
    row("diff", "diff", () => t("app.slash.diff")),
    row("open", "open", () => t("app.slash.open")),
    row("terminal", "terminal", () => t("app.slash.terminal")),
  ];
}

/** The folder of session `id` for `/status`: its list row, else its session info; undefined when neither is known. */
export const sessionCwd = (id: string, list: readonly { id: string; cwd: string }[], infos: Record<string, { cwd: string } | undefined>): string | undefined => list.find((x) => x.id === id)?.cwd ?? infos[id]?.cwd;

const has = (commands: SlashCommand[], name: string) => commands.some((c) => c.name === name || c.aliases?.includes(name));

/** `quickCompact`: false when the Engine has none. The picker's rows: the session's commands plus the dialog commands (a CLI row of the same name gives way to `always` ones) plus `extra` rows that a session command of the same name or alias beats. */
export const withDialogCommands = (commands: SlashCommand[], extra: CommandRow[] = [], quickCompact = true): (SlashCommand & { unavailable?: string })[] => [
  ...commands.filter((c) => c.name !== ASIDE_COMMAND.name && c.name !== QUICK_COMPACT_COMMAND.name && !DIALOG_COMMANDS.some((d) => d.always && d.name === c.name)),
  ...DIALOG_COMMANDS.filter((d) => (d.always || !has(commands, d.name)) && !extra.some((x) => x.name === d.name)),
  ...extra.filter((d) => !has(commands, d.name) && !(d.aliases ?? []).some((a) => has(commands, a))),
  ASIDE_COMMAND,
  ...(quickCompact ? [QUICK_COMPACT_COMMAND] : []),
];

/** The row a prompt is for, when the web app handles it itself (see `dialogOf`). */
export function rowOf(text: string, commands: SlashCommand[] = [], extra: CommandRow[] = []): CommandRow | undefined {
  const m = /^\/(\S+)(\s+\S[\s\S]*)?$/.exec(text.trim());
  const name = m?.[1];
  if (!name) return undefined;
  const byName = (d: CommandRow) => d.name === name || d.aliases?.includes(name);
  const x = extra.find(byName);
  if (x) return (m[2] && !x.args && x.dialog !== "resume") || has(commands, name) ? undefined : x;
  const d = DIALOG_COMMANDS.find((d) => byName(d) || (name === "help" && d.dialog === "skills"));
  if (!d || (m[2] && d.dialog !== "resume")) return undefined;
  return d.always || !has(commands, name) ? d : undefined;
}

/** The dialog a prompt opens instead of being sent: `/mcp`, `/tasks`, `/bashes` alone; `/resume` alone or with text; `/skills`, `/help`, `/plugins`, `/plugin`, `/marketplace` alone unless the CLI has a command of that name; OpenCode rows (`extra`) alone, `/rename` with a title. */
export const dialogOf = (text: string, commands: SlashCommand[] = [], extra: CommandRow[] = []): DialogName | undefined => rowOf(text, commands, extra)?.dialog;

/** The text after the command name (`/resume` and `/rename` take it); undefined without any. */
export const dialogArg = (text: string) => /^\/\S+\s+(\S[\s\S]*)$/.exec(text.trim())?.[1];
