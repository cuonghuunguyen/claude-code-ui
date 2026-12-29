// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { ASIDE_COMMAND, QUICK_COMPACT_COMMAND, isQuickCompact, activeCommand, asideOf, choose, insertSlash, dialogArg, dialogOf, matchCommands, appRows, legacyRows, matchValue, unsupportedOf, unsupportedText, rowOf, sessionCwd, withDialogCommands, type AppRowsCtx } from "./commands.ts";
import { ALL_CAPABILITIES, APP_COMMAND_ALIASES, type AppCommandId, type AppCommands, type EngineCapabilities, type ModelInfo } from "@claude-ui/protocol";
import { CLAUDE_APP_COMMANDS, CODEX_APP_COMMANDS, OPENCODE2_APP_COMMANDS, OPENCODE_APP_COMMANDS } from "../../daemon/src/app-command-tables.ts";

const cmd = (name: string, argumentHint = "") => ({ name, description: `${name} desc`, argumentHint });
const all = [cmd("review", "<pr>"), cmd("compact"), cmd("code-review"), cmd("init")];

describe("matchCommands", () => {
  it("is closed unless the text is a slash followed by a name without spaces", () => {
    expect(matchCommands(all, "")).toBeUndefined();
    expect(matchCommands(all, "a/b")).toBeUndefined();
    expect(matchCommands(all, "see https://x.y/re")).toBeUndefined();
    expect(matchCommands(all, "/review 12")).toBeUndefined();
  });

  it("lists every command for a bare slash", () => {
    expect(matchCommands(all, "/")!.map((c) => c.name)).toEqual(["review", "compact", "code-review", "init"]);
  });

  it("puts prefix matches before substring matches, case-insensitive", () => {
    expect(matchCommands(all, "/RE")!.map((c) => c.name)).toEqual(["review", "code-review"]);
  });

  it("ranks an exact name match first, then prefix, then substring matches", () => {
    const list = [cmd("context7-mcp"), cmd("my-context"), cmd("context")];
    expect(matchCommands(list, "/context")!.map((c) => c.name)).toEqual(["context", "context7-mcp", "my-context"]);
  });

  it("ranks an exact alias match first", () => {
    const usage = { ...cmd("usage"), aliases: ["cost"] };
    expect(matchCommands([cmd("costly"), usage], "/cost")!.map((c) => c.name)).toEqual(["usage", "costly"]);
  });

  it("matches aliases by prefix", () => {
    const usage = { ...cmd("usage"), aliases: ["cost", "stats"] };
    expect(matchCommands([...all, usage], "/cos")!.map((c) => c.name)).toEqual(["usage"]);
  });
});

describe("choose", () => {
  it("sends a command without an argument hint right away", () => {
    expect(choose(cmd("compact"))).toEqual({ send: "/compact" });
  });

  it("puts a command with an argument hint in the prompt box for the arguments", () => {
    expect(choose(cmd("review", "<pr>"))).toEqual({ text: "/review " });
  });

  it("sends a command with an argument hint when its full name is typed, like Enter in Claude Code (/compact needs one Enter)", () => {
    expect(choose(cmd("compact", "<optional custom summarization instructions>"), "/compact")).toEqual({ send: "/compact" });
    expect(choose(cmd("compact", "<optional custom summarization instructions>"), "/comp")).toEqual({ text: "/compact " });
  });
});

describe("addon command rows (GH-516)", () => {
  it('an addon row with argumentHint leaves "/example:cmd " in the box', () => {
    expect(choose({ name: "example:cmd", description: "", argumentHint: "[text]" }, "/example:")).toEqual({ text: "/example:cmd " });
    expect(choose({ name: "example:plain", description: "", argumentHint: "" }, "/example:")).toEqual({ send: "/example:plain" });
  });
});

describe("dialog commands", () => {
  it("/addons alone opens the addons dialog unless the CLI has /addons", () => {
    expect(dialogOf("/addons")).toBe("addons");
    expect(dialogOf("/addons x")).toBeUndefined();
    expect(dialogOf("/addons", [cmd("addons")])).toBeUndefined();
    expect(withDialogCommands([]).map((c) => c.name)).toContain("addons");
  });
  it("/resume, alone or with text, opens the session search; it wins over a CLI resume row", () => {
    expect(dialogOf("/resume")).toBe("resume");
    expect(dialogOf("/resume login bug")).toBe("resume");
    expect(dialogOf("/resume", [cmd("resume")])).toBe("resume");
    expect(dialogArg("/resume login  bug ")).toBe("login  bug");
    expect(dialogArg("/resume")).toBeUndefined();
    expect(withDialogCommands([cmd("resume")]).filter((c) => c.name === "resume")).toEqual([expect.objectContaining({ description: "Resume a previous session" })]);
  });

  it("/tasks and /bashes alone open the shells list, also when the CLI has a command of that name", () => {
    expect(dialogOf("/tasks")).toBe("shells");
    expect(dialogOf("/bashes", [cmd("tasks")])).toBe("shells");
    expect(dialogOf("/tasks", [cmd("tasks")])).toBe("shells");
    expect(dialogOf("/tasks x")).toBeUndefined();
    expect(withDialogCommands([cmd("tasks")]).filter((c) => c.name === "tasks")).toEqual([expect.objectContaining({ description: "List and manage background shells" })]);
  });

  it("/mcp alone opens the MCP servers dialog, with or without the CLI's own mcp row", () => {
    expect(dialogOf(" /mcp ")).toBe("mcp");
    expect(dialogOf("/mcp list")).toBeUndefined();
    expect(dialogOf("/mcpx")).toBeUndefined();
    const rows = withDialogCommands([cmd("mcp"), cmd("init")]);
    expect(rows.map((r) => [r.name, r.description])).toEqual([["init", "init desc"], ["mcp", "Configure Model Context Protocol servers"], ["skills", "List available skills"], ["plugins", "Install, enable, or disable plugins"], ["addons", "Install, enable, or disable addons"], ["tasks", "List and manage background shells"], ["resume", "Resume a previous session"], ["btw", ASIDE_COMMAND.description], ["quick-compact", QUICK_COMPACT_COMMAND.description]]);
    expect(matchCommands(rows, "/mc")!.map((c) => c.name)).toEqual(["mcp"]);
  });

  it("/plugin, /plugins and /marketplace alone open Manage Plugins unless the session has a command of that name", () => {
    expect(["/plugin", "/plugins", " /marketplace "].map((t) => dialogOf(t))).toEqual(["plugins", "plugins", "plugins"]);
    expect(dialogOf("/plugins install x")).toBeUndefined();
    expect(dialogOf("/plugin", [cmd("plugin")])).toBeUndefined();
    expect(dialogOf("/plugins", [cmd("plugin")])).toBe("plugins");
    expect(dialogOf("/mcp", [cmd("mcp")])).toBe("mcp");
    expect(withDialogCommands([cmd("quick-compact")]).filter((r) => r.name === "quick-compact")).toEqual([QUICK_COMPACT_COMMAND]);
    expect(withDialogCommands([cmd("compact")], [], false).map((r) => r.name)).not.toContain("quick-compact");
    expect([isQuickCompact(" /quick-compact "), isQuickCompact("/quick-compact now")]).toEqual([true, false]);
    expect(withDialogCommands([cmd("init")]).map((r) => r.name)).toEqual(["init", "mcp", "skills", "plugins", "addons", "tasks", "resume", "btw", "quick-compact"]);
    expect(withDialogCommands([cmd("plugins")]).filter((r) => r.name === "plugins").map((r) => r.description)).toEqual(["plugins desc"]);
    expect(matchCommands(withDialogCommands([]), "/market")!.map((c) => c.name)).toEqual(["plugins"]);
  });
});

describe("/skills and /help", () => {
  it("open the Slash commands dialog alone, unless the CLI has a command of that name", () => {
    expect(dialogOf("/skills")).toBe("skills");
    expect(dialogOf(" /help ")).toBe("skills");
    expect(dialogOf("/skills x")).toBeUndefined();
    expect(dialogOf("/skills", [cmd("skills")])).toBeUndefined();
    expect(dialogOf("/help", [cmd("help")])).toBeUndefined();
    expect(dialogOf("/help", [cmd("skills")])).toBe("skills");
    expect(dialogOf("/mcp", [cmd("mcp")])).toBe("mcp");
  });
  it("the picker lists /skills with the extension's description unless the CLI has it", () => {
    expect(withDialogCommands([cmd("init")]).map((r) => [r.name, r.description])).toEqual([["init", "init desc"], ["mcp", "Configure Model Context Protocol servers"], ["skills", "List available skills"], ["plugins", "Install, enable, or disable plugins"], ["addons", "Install, enable, or disable addons"], ["tasks", "List and manage background shells"], ["resume", "Resume a previous session"], ["btw", ASIDE_COMMAND.description], ["quick-compact", QUICK_COMPACT_COMMAND.description]]);
    expect(withDialogCommands([cmd("skills")]).map((r) => r.description)).toEqual(["skills desc", "Configure Model Context Protocol servers", "Install, enable, or disable plugins", "Install, enable, or disable addons", "List and manage background shells", "Resume a previous session", ASIDE_COMMAND.description, QUICK_COMPACT_COMMAND.description]);
  });
});

describe("slash token at the caret", () => {
  it("is found at line start or after whitespace, anywhere in the text", () => {
    expect(activeCommand("fix it, then /rev", 17)).toEqual({ start: 13, query: "rev", end: 17, lead: false });
    expect(activeCommand("a\n/re", 5)).toEqual({ start: 2, query: "re", end: 5, lead: false });
    expect(activeCommand("/re", 3)).toEqual({ start: 0, query: "re", end: 3, lead: true });
  });
  it("is not found for a/b, a URL, or a token not under the caret", () => {
    expect(activeCommand("a/b", 3)).toBeUndefined();
    expect(activeCommand("see /re now", 11)).toBeUndefined();
    expect(activeCommand("/re now", 7)).toBeUndefined();
  });
  it("matches commands for a mid-message token only up to the caret", () => {
    expect(matchCommands(all, "please /re and more", 10)!.map((c) => c.name)).toEqual(["review", "code-review"]);
  });
  it("insertSlash replaces only the token with one space and puts the caret after it", () => {
    const t = activeCommand("do /re now", 6)!;
    expect(insertSlash("do /re now", t, "review")).toEqual({ text: "do /review now", caret: 11 });
    expect(insertSlash("do /re", activeCommand("do /re", 6)!, "review")).toEqual({ text: "do /review ", caret: 11 });
  });
  it("a caret inside the word replaces the whole word", () => {
    const text = "run /rv-skill now";
    const t = activeCommand(text, 7)!;
    expect(t).toMatchObject({ start: 4, query: "rv", end: 13, lead: false });
    expect(insertSlash(text, t, "rv-skill")).toEqual({ text: "run /rv-skill now", caret: 14 });
    expect(activeCommand("/re-x", 3)!.lead).toBe(true);
    expect(activeCommand("/re-x tail", 3)!.lead).toBe(false);
  });
});

describe("/btw", () => {
  it("asideOf gives the question, \"\" for a bare /btw, undefined for other text", () => {
    expect(asideOf("/btw why?")).toBe("why?");
    expect(asideOf("/btw")).toBe("");
    expect(asideOf("/btw   ")).toBe("");
    expect(asideOf("/btwx a")).toBeUndefined();
    expect(asideOf("hello /btw x")).toBeUndefined();
    expect(asideOf("/btw line 1\nline 2")).toBe("line 1\nline 2");
  });
  it("the picker lists /btw once, also when the CLI has a command of that name", () => {
    const rows = withDialogCommands([{ name: "btw", description: "cli", argumentHint: "" }]);
    expect(rows.filter((c) => c.name === "btw")).toEqual([ASIDE_COMMAND]);
    expect(choose(ASIDE_COMMAND)).toEqual({ text: "/btw " });
  });
});

const rowsCtx: AppRowsCtx = { variants: true, agents: true, share: true, prompts: 2, empty: false, thinking: true, timestamps: false, session: true, planMode: true, canUsage: true, canContext: true, forkAt: true, forkSession: true, running: false };

describe("OpenCode session rows of a daemon without App commands (GH-1310)", () => {
  const caps: EngineCapabilities = { ...ALL_CAPABILITIES, providers: true, forkAt: true };
  const rows = legacyRows(caps, rowsCtx);

  it("/mo and /model open models, /effort variants, /continue resumes, /mcps opens MCP", () => {
    expect(["/mo", "/model", "/models"].map((t) => dialogOf(t, [], rows))).toEqual(["model", "model", "model"]);
    expect(dialogOf("/effort", [], rows)).toBe("effort");
    expect(dialogOf("/agent", [], rows)).toBe("agents");
    expect(dialogOf("/continue", [], rows)).toBe("resume");
    expect(dialogOf("/sessions login", [], rows)).toBe("resume");
    expect(dialogOf("/mcps", [], rows)).toBe("mcp");
    expect(dialogOf("/themes", [], rows)).toBe("theme");
    expect(dialogOf("/help", [], rows)).toBe("skills");
    expect(dialogOf("/models", [])).toBeUndefined();
  });

  it("an Engine that forks from a prompt gets /fork only; one that does not, none", () => {
    expect(legacyRows({ ...ALL_CAPABILITIES, forkAt: true }, rowsCtx).map((r) => r.name)).toEqual(["fork"]);
    expect(legacyRows(ALL_CAPABILITIES, rowsCtx)).toEqual([]);
  });

  it("a row gives way to a server command of the same name or alias", () => {
    const server = [cmd("status"), { ...cmd("shown"), aliases: ["diff"] }];
    expect(withDialogCommands(server, rows).filter((c) => c.name === "status")).toEqual([server[0]]);
    expect(withDialogCommands(server, rows).some((c) => c.name === "diff")).toBe(false);
    expect(dialogOf("/status", [cmd("status")], rows)).toBeUndefined();
    expect(dialogOf("/diff", server, rows)).toBeUndefined();
  });

  it("/rename takes its title; other rows with text are not commands", () => {
    expect(dialogOf("/rename New title", [], rows)).toBe("rename");
    expect(dialogArg("/rename New title")).toBe("New title");
    expect(dialogOf("/rename", [], rows)).toBe("rename");
    expect(dialogOf("/models x", [], rows)).toBeUndefined();
  });

  it("/variants is unavailable with a reason when the model has none; /thinking says Hide or Show", () => {
    const of = (more: Partial<AppRowsCtx>) => legacyRows(caps, { ...rowsCtx, ...more });
    expect(rowOf("/variants", [], rows)!.unavailable).toBeUndefined();
    expect(rowOf("/variants", [], of({ variants: false }))!.unavailable).toBe("This model has no reasoning variants");
    expect(rowOf("/timeline", [], of({ prompts: 0 }))!.unavailable).toBe("No messages in this session yet");
    expect(["/copy", "/export"].map((t) => rowOf(t, [], of({ empty: true }))!.unavailable)).toEqual(["This session has no messages yet", "This session has no messages yet"]);
    expect(["/share", "/unshare"].map((t) => rowOf(t, [], of({ share: false }))!.unavailable)).toEqual(["Not supported by this session's engine", "Not supported by this session's engine"]);
    expect(rowOf("/share", [], rows)!.unavailable).toBeUndefined();
    expect(rows.find((r) => r.name === "thinking")!.description).toBe("Hide thinking");
    expect(of({ thinking: false }).find((r) => r.name === "thinking")!.description).toBe("Show thinking");
  });
});

const TABLES: [string, AppCommands][] = [["Claude", CLAUDE_APP_COMMANDS], ["Codex", CODEX_APP_COMMANDS], ["OpenCode 1", OPENCODE_APP_COMMANDS], ["OpenCode 2", OPENCODE2_APP_COMMANDS]];
const opened = (id: string) => (id === "sessions" ? "resume" : id);

describe.each(TABLES)("App commands of %s", (_engine, app) => {
  const rows = appRows(app, rowsCtx);
  const listed = withDialogCommands([], rows);

  it("opens the UI of every command typed alone under each of the Engine's names, and takes no name the aliases do not list", () => {
    for (const [id, names] of Object.entries(app.names))
      for (const n of names) {
        expect(APP_COMMAND_ALIASES[id as AppCommandId], `${id} ${n}`).toContain(n);
        expect(dialogOf(`/${n}`, [], rows), `/${n}`).toBe(opened(id));
      }
    expect(rows.map((r) => r.app)).toEqual(Object.keys(APP_COMMAND_ALIASES).filter((id) => id in app.names));
  });

  it("lists one row per UI under the Engine's own name", () => {
    expect(rows.map((r) => r.name)).toEqual(rows.map((r) => app.names[r.app!]![0]));
    const names = listed.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("accepts the other Engines' names, except its unsupported and reserved ones", () => {
    for (const [id, all] of Object.entries(APP_COMMAND_ALIASES))
      for (const n of all) {
        const taken = !!app.names[id as AppCommandId] && !(n in app.unsupported) && !app.reserved?.includes(n);
        expect(rows.some((r) => r.app === id && (r.name === n || r.aliases?.includes(n))), `${id} ${n}`).toBe(taken);
      }
  });

  it("wins over a custom command of the same name, which the list drops", () => {
    const own = app.names.model![0]!;
    expect(dialogOf(`/${own}`, [cmd(own)], rows)).toBe("model");
    expect(withDialogCommands([cmd(own)], rows).filter((r) => r.name === own).map((r) => r.description)).toEqual(["Choose the model"]);
  });
});

describe("App commands", () => {
  const claude = appRows(CLAUDE_APP_COMMANDS, rowsCtx);
  const opencode = appRows(OPENCODE_APP_COMMANDS, rowsCtx);

  it("/undo is rewind in Claude, and stays the daemon's command in OpenCode", () => {
    expect(dialogOf("/undo", [cmd("undo")], claude)).toBe("rewind");
    expect(dialogOf("/undo", [cmd("undo")], opencode)).toBeUndefined();
    expect(withDialogCommands([cmd("undo")], opencode).map((r) => r.name)).toContain("undo");
  });

  it("a session command wins over another Engine's name; own names and own aliases stay the app's", () => {
    const custom = [cmd("branch"), { ...cmd("tokens"), aliases: ["cost"] }, cmd("model"), cmd("continue")];
    expect(["/branch", "/cost", "/model", "/name x"].map((t) => dialogOf(t, [...custom, cmd("name")], opencode))).toEqual([undefined, undefined, undefined, undefined]);
    const listed = withDialogCommands(custom, opencode);
    expect(listed.map((r) => r.name)).toEqual(expect.arrayContaining(["branch", "tokens", "model", "fork", "usage", "models"]));
    expect(matchCommands(listed, "/branch")![0]!.name).toBe("branch");
    expect(["/branch", "/continue"].map((t) => dialogOf(t, custom.slice(1), opencode))).toEqual(["fork", "resume"]);
    // Claude's own `/cost` and `/branch`.
    expect(["/cost", "/branch"].map((t) => dialogOf(t, custom, claude))).toEqual(["usage", "fork"]);
  });

  it("a command that takes no argument is sent with its arguments when the session lists it, else opens its UI", () => {
    expect(rowOf("/config theme=x", [cmd("config")], claude)).toBeUndefined();
    expect(rowOf("/config theme=x", [], claude)!.dialog).toBe("config");
    expect(["/model opus", "/effort high", "/permissions plan", "/plan do X", "/rename New"].map((t) => dialogOf(t, [cmd("model"), cmd("rename")], claude))).toEqual(["model", "effort", "permissions", "plan", "rename"]);
  });

  it("unsupportedOf refuses a built-in the session does not list; custom commands and unknown names are sent", () => {
    const loaded = [cmd("compact")];
    expect(unsupportedOf("/vim", loaded, CODEX_APP_COMMANDS)).toBe("terminal");
    expect(unsupportedOf(" /add-dir ../x ", loaded, CLAUDE_APP_COMMANDS)).toBe("outOfScope");
    expect(unsupportedOf("/stats", loaded, OPENCODE2_APP_COMMANDS)).toBe("use:usage");
    expect(dialogOf("/stats", [], appRows(OPENCODE2_APP_COMMANDS, rowsCtx))).toBeUndefined();
    expect(unsupportedOf("/vim", [cmd("vim")], CODEX_APP_COMMANDS)).toBeUndefined();
    expect(unsupportedOf("/vim", [{ ...cmd("editor"), aliases: ["vim"] }], CODEX_APP_COMMANDS)).toBeUndefined();
    expect(["/init", "/constructor", "see /vim", "/vim"].map((t, i) => unsupportedOf(t, loaded, i === 3 ? undefined : CODEX_APP_COMMANDS))).toEqual([undefined, undefined, undefined, undefined]);
    // Not loaded yet: the name may be a custom command.
    expect(unsupportedOf("/vim", [], CLAUDE_APP_COMMANDS)).toBeUndefined();
  });

  it("the reason names the command and what to do instead", () => {
    expect(unsupportedText("vim", "terminal")).toContain("/vim");
    expect(unsupportedText("side", "use:btw")).toContain("/btw");
    expect(unsupportedText("x", "later" as never)).toContain("/x");
  });

  it("in the New session tab the commands that need no session work; the others say they need one", () => {
    const rows = appRows(OPENCODE_APP_COMMANDS, { ...rowsCtx, session: false, prompts: 0, empty: true });
    const free = ["model", "effort", "permissions", "plan", "usage", "config", "memory", "theme", "sessions"];
    for (const r of rows) expect(r.unavailable, r.name).toBe(free.includes(r.app!) ? undefined : "Needs a session: send a message first");
  });

  it("/rewind waits for a stopped turn, /plan needs a plan mode, /usage and /context need data", () => {
    const of = (more: Partial<AppRowsCtx>, text: string) => rowOf(text, [], appRows(CLAUDE_APP_COMMANDS, { ...rowsCtx, ...more }))!.unavailable;
    expect(of({ running: true }, "/rewind")).toBe("Stop the turn first");
    expect(of({ prompts: 0 }, "/rewind")).toBe("No messages in this session yet");
    expect(of({ planMode: false }, "/plan")).toContain("/agents");
    expect(of({ canUsage: false }, "/usage")).toContain("/usage");
    expect(of({ canContext: false }, "/context")).toContain("/context");
  });

  it("/fork is offered with either fork, and not at all without one", () => {
    const names = (more: Partial<AppRowsCtx>) => appRows(CLAUDE_APP_COMMANDS, { ...rowsCtx, ...more }).map((r) => r.name);
    expect(names({ forkAt: false })).toContain("fork");
    expect(names({ forkSession: false })).toContain("fork");
    expect(names({ forkAt: false, forkSession: false })).not.toContain("fork");
  });

  it("one row in the list for resume and sessions", () => {
    const names = withDialogCommands([], opencode).map((r) => r.name);
    expect(names.filter((n) => n === "resume" || n === "sessions")).toEqual(["sessions"]);
    expect(dialogOf("/resume bug", [], opencode)).toBe("resume");
    expect(dialogOf("/continue", [])).toBe("resume");
  });
});

describe("matchValue", () => {
  const model = (value: string, displayName: string): ModelInfo => ({ value, displayName, description: "" });
  const options = { models: [model("default", "Default (recommended)"), model("opus", "Opus 4.9"), model("claude-sonnet-5", "Sonnet 5"), model("claude-sonnet-4-6", "Sonnet 4.6")], efforts: ["default", "low", "medium", "high"] as const, modes: ["default", "acceptEdits", "plan"] as const };
  const of = (id: "model" | "effort" | "permissions", arg: string) => matchValue(id, arg, { models: options.models, efforts: [...options.efforts], modes: [...options.modes] });

  it("finds a value, a label, a unique prefix or a unique word, whatever the case", () => {
    expect([of("model", "opus"), of("model", "OPUS 4.9"), of("model", "op"), of("model", "recommended")]).toEqual(["opus", "opus", "opus", "default"]);
    expect([of("effort", "High"), of("effort", "med")]).toEqual(["high", "medium"]);
    expect([of("permissions", "acceptEdits"), of("permissions", "Plan mode"), of("permissions", "accept")]).toEqual(["acceptEdits", "plan", "acceptEdits"]);
  });

  it("gives nothing when the text is ambiguous or unknown", () => {
    expect([of("model", "sonnet"), of("model", "nonsense"), of("model", ""), of("effort", "max")]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

it("/status finds the folder of a session from the list, else from its info, else none (GH-1310)", () => {
  expect(sessionCwd("a", [{ id: "a", cwd: "/p" }], {})).toBe("/p");
  expect(sessionCwd("b", [{ id: "a", cwd: "/p" }], { b: { cwd: "/q" } })).toBe("/q");
  expect(sessionCwd("c", [], {})).toBeUndefined();
});
