// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { ASIDE_COMMAND, QUICK_COMPACT_COMMAND, isQuickCompact, activeCommand, asideOf, choose, insertSlash, dialogArg, dialogOf, matchCommands, noPluginsRow, openCodeCommands, rowOf, sessionCwd, withDialogCommands } from "./commands.ts";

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
    // An Engine without the dialog: one row with the reason, also for the other names.
    expect(withDialogCommands([], [noPluginsRow()]).filter((r) => r.name === "plugins")).toEqual([expect.objectContaining({ unavailable: "Not supported by this session's engine" })]);
    expect(rowOf("/marketplace", [], [noPluginsRow()])?.unavailable).toBeTruthy();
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

describe("OpenCode session rows (GH-1310)", () => {
  const ctx = { variants: true, agents: true, share: true, prompts: 2, empty: false, thinking: true, timestamps: false };
  const rows = openCodeCommands(ctx);

  it("/mo and /model open models, /effort variants, /continue resumes, /mcps opens MCP", () => {
    expect(["/mo", "/model", "/models"].map((t) => dialogOf(t, [], rows))).toEqual(["models", "models", "models"]);
    expect(dialogOf("/effort", [], rows)).toBe("variants");
    expect(dialogOf("/agent", [], rows)).toBe("agents");
    expect(dialogOf("/continue", [], rows)).toBe("resume");
    expect(dialogOf("/sessions login", [], rows)).toBe("resume");
    expect(dialogOf("/mcps", [], rows)).toBe("mcp");
    expect(dialogOf("/models", [])).toBeUndefined();
  });

  it("a row gives way to a server command of the same name or alias", () => {
    const server = [cmd("status"), { ...cmd("shown"), aliases: ["diff"] }];
    const status = openCodeCommands(ctx).concat({ name: "status", description: "", argumentHint: "", dialog: "status" });
    expect(withDialogCommands(server, status).filter((c) => c.name === "status")).toHaveLength(1);
    expect(withDialogCommands(server, status).some((c) => c.name === "diff")).toBe(false);
    expect(dialogOf("/status", [cmd("status")], status)).toBeUndefined();
    expect(dialogOf("/diff", server, rows)).toBeUndefined();
  });

  it("/rename takes its title; other rows with text are not commands", () => {
    expect(dialogOf("/rename New title", [], rows)).toBe("rename");
    expect(dialogArg("/rename New title")).toBe("New title");
    expect(dialogOf("/rename", [], rows)).toBe("rename");
    expect(dialogOf("/models x", [], rows)).toBeUndefined();
  });

  it("/variants is unavailable with a reason when the model has none; /thinking says Hide or Show", () => {
    expect(rowOf("/variants", [], rows)!.unavailable).toBeUndefined();
    expect(rowOf("/variants", [], openCodeCommands({ ...ctx, variants: false }))!.unavailable).toBe("This model has no reasoning variants");
    expect(rowOf("/timeline", [], openCodeCommands({ ...ctx, prompts: 0 }))!.unavailable).toBe("No messages in this session yet");
    expect(["/copy", "/export"].map((t) => rowOf(t, [], openCodeCommands({ ...ctx, empty: true }))!.unavailable)).toEqual(["This session has no messages yet", "This session has no messages yet"]);
    expect(["/share", "/unshare"].map((t) => rowOf(t, [], openCodeCommands({ ...ctx, share: false }))!.unavailable)).toEqual(["Not supported by this session's engine", "Not supported by this session's engine"]);
    expect(rowOf("/share", [], rows)!.unavailable).toBeUndefined();
    expect(rows.find((r) => r.name === "thinking")!.description).toBe("Hide thinking");
    expect(openCodeCommands({ ...ctx, thinking: false }).find((r) => r.name === "thinking")!.description).toBe("Show thinking");
  });
});

it("/status finds the folder of a session from the list, else from its info, else none (GH-1310)", () => {
  expect(sessionCwd("a", [{ id: "a", cwd: "/p" }], {})).toBe("/p");
  expect(sessionCwd("b", [{ id: "a", cwd: "/p" }], { b: { cwd: "/q" } })).toBe("/q");
  expect(sessionCwd("c", [], {})).toBeUndefined();
});
