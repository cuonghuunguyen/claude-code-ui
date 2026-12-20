// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, timeline } from "./store.ts";
import { artifactPreviewable, artifactTitle, artifactSummary, claudeUrl, editFiles, filePath, isClaudeUrl, todoItems, todoSummary, toolSummary } from "./tools.ts";

const call = (id: string, tool: string, input: unknown = {}): Part => ({
  type: "tool_call",
  id,
  toolUseId: id,
  tool,
  input,
  status: "done",
});
const result = (id: string): Part => ({ type: "tool_result", id: `${id}:result`, toolUseId: id, output: "ok", isError: false });
const text = (id: string): Part => ({ type: "assistant_text", id, text: id, streaming: false });

const view = (parts: Part[]) => parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s", seq: i + 1, part }), emptySession());
const shape = (parts: Part[]) =>
  timeline(view(parts)).map((it) => (it.kind === "context" ? `context(${it.calls.map((c) => c.id).join(",")})` : it.part.id));

describe("timeline", () => {
  it("merges consecutive Read/Grep/Glob calls into one context group, skipping their results", () => {
    expect(shape([call("a", "Read"), call("b", "Grep"), result("a"), call("c", "Glob"), result("b"), result("c")])).toEqual([
      "context(a,b,c)",
    ]);
  });

  it("keeps a single context call and non-context calls as plain tool cards", () => {
    expect(shape([call("a", "Read"), result("a"), call("b", "Bash"), result("b"), call("c", "Read")])).toEqual(["a", "b", "c"]);
  });

  it("a non-context part ends the group", () => {
    expect(shape([call("a", "Read"), call("b", "Read"), text("t"), call("c", "Read"), call("d", "Glob")])).toEqual([
      "context(a,b)",
      "t",
      "context(c,d)",
    ]);
  });

  it("uses the tool_call replaced by a later status update", () => {
    const [item] = timeline(view([call("a", "Read"), call("b", "Read"), { ...(call("a", "Read") as object), status: "error" } as Part]));
    expect(item!.kind === "context" && item!.calls[0]!.status).toBe("error");
  });
});

describe("timeline with subagents", () => {
  const sub: Part = { type: "subagent", id: "s", toolUseId: "s", description: "Scan", status: "running", startedAt: 0 };
  const child = (p: Part): Part => ({ ...p, parentId: "s" });
  const parts = [sub, child(call("a", "Read")), child(call("b", "Read")), text("t"), child(text("u"))];

  it("top level leaves out child parts; a subagent's timeline has only its children, grouped the same way", () => {
    expect(shape(parts)).toEqual(["s", "t"]);
    expect(timeline(view(parts), "s").map((it) => (it.kind === "context" ? `context(${it.calls.length})` : it.part.id))).toEqual([
      "context(2)",
      "u",
    ]);
  });
});

describe("timeline hidden parts", () => {
  const thinking: Part = { type: "thinking", id: "k1", text: "plan", streaming: false };
  const permission: Part = { type: "permission_request", id: "p1", requestId: "p1", toolUseId: "r2", tool: "Read", input: {}, suggestions: [], settled: true };

  it("skips thinking and permission requests, so reads around them still form one context group", () => {
    expect(shape([call("r1", "Read"), thinking, permission, call("r2", "Read")])).toEqual(["context(r1,r2)"]);
  });
});

describe("timeline thinking", () => {
  const think = (id: string, text = "plan", streaming = false): Part => ({ type: "thinking", id, text, streaming });
  const items = (parts: Part[], state?: "running", parentId?: string) => timeline({ ...view(parts), ...(state && { state }) }, parentId, { thinking: true });
  const ids = (its: ReturnType<typeof items>) => its.map((it) => (it.kind === "context" ? "context" : it.part.id));
  const streamingOf = (its: ReturnType<typeof items>, id: string) => its.flatMap((it) => (it.kind === "part" && it.part.type === "thinking" && it.part.id === id ? [it.part.streaming] : []))[0];

  it("shows thinking items at their position only with opts.thinking; empty thinking is never an item", () => {
    const parts = [call("a", "Read"), think("k"), call("b", "Read")];
    expect(shape(parts)).toEqual(["context(a,b)"]);
    expect(ids(items(parts))).toEqual(["a", "k", "b"]);
    expect(ids(items([think("e", "  \n"), text("t")]))).toEqual(["t"]);
  });

  it("settles a streaming thinking item once a later item follows or the turn is not running", () => {
    expect(streamingOf(items([think("k", "x", true), text("t")], "running"), "k")).toBe(false);
    expect(streamingOf(items([think("k", "x", true)], "running"), "k")).toBe(true);
    expect(streamingOf(items([think("k", "x", true)]), "k")).toBe(false);
  });

  it("a subagent's timeline shows its thinking children with opts.thinking", () => {
    const sub: Part = { type: "subagent", id: "s", toolUseId: "s", description: "Scan", status: "running", startedAt: 0 };
    expect(ids(items([sub, { ...think("k"), parentId: "s" }, think("top")], undefined, "s"))).toEqual(["k"]);
  });
});

describe("editFiles", () => {
  it("Edit: old_string -> new_string as whole lines, named by file path", () => {
    expect(editFiles("Edit", { file_path: "/p/a.ts", old_string: "b = 2", new_string: "b = 3" })).toEqual({
      oldFile: { name: "/p/a.ts", contents: "b = 2\n" },
      newFile: { name: "/p/a.ts", contents: "b = 3\n" },
    });
  });

  it("Edit deleting text keeps the new side empty", () => {
    expect(editFiles("Edit", { file_path: "/p/a.ts", old_string: "x", new_string: "" })?.newFile.contents).toBe("");
  });

  it("Write: empty -> content", () => {
    expect(editFiles("Write", { file_path: "/p/n.txt", content: "hi\n" })).toEqual({
      oldFile: { name: "/p/n.txt", contents: "" },
      newFile: { name: "/p/n.txt", contents: "hi\n" },
    });
  });

  it("undefined for other tools and for incomplete input (still streaming)", () => {
    expect(editFiles("Bash", { command: "ls" })).toBeUndefined();
    expect(editFiles("Edit", {})).toBeUndefined();
    expect(editFiles("Write", { file_path: "/p" })).toBeUndefined();
  });
});

describe("toolSummary", () => {
  it("picks the most telling input field as one line", () => {
    expect(toolSummary({ file_path: "/a/b.ts", limit: 3 })).toBe("/a/b.ts");
    expect(toolSummary({ description: "List files", command: "ls -la\nwc -l" })).toBe("ls -la");
    expect(toolSummary({ pattern: "foo", path: "src" })).toBe("foo");
    expect(toolSummary({ other: 1, name: "x" })).toBe("x");
    expect(toolSummary({})).toBe("");
    expect(toolSummary("raw")).toBe("");
  });
});

describe("filePath", () => {
  it("splits a path inside cwd into file name and relative directory", () => {
    expect(filePath("/w/src/lib/a.ts", "/w")).toEqual({ name: "a.ts", dir: "src/lib" });
    expect(filePath("/w/a.ts", "/w/")).toEqual({ name: "a.ts", dir: "" });
  });

  it("keeps the absolute directory for a path outside cwd, or without cwd", () => {
    expect(filePath("/etc/hosts", "/w")).toEqual({ name: "hosts", dir: "/etc" });
    expect(filePath("/wx/a.ts", "/w")).toEqual({ name: "a.ts", dir: "/wx" });
    expect(filePath("/a.ts", "")).toEqual({ name: "a.ts", dir: "/" });
  });

  it("a Windows path splits on either separator and matches cwd without case", () => {
    expect(filePath("C:\\w\\src\\lib\\a.ts", "C:\\w")).toEqual({ name: "a.ts", dir: "src\\lib" });
    expect(filePath("c:/w/src/a.ts", "C:\\w")).toEqual({ name: "a.ts", dir: "src" });
    expect(filePath("D:\\x\\a.ts", "C:\\w")).toEqual({ name: "a.ts", dir: "D:\\x" });
  });
});

describe("artifact tools", () => {
  const URL = "https://claude.ai/artifact/PoBGcADWcBidR9fyEttcXn";
  it("claudeUrl takes the first claude.ai artifact URL of a text, nothing else", () => {
    expect(claudeUrl(`Published ${URL}.`)).toBe(URL);
    expect(claudeUrl("see https://claude.ai/code/artifact/0a1b-2c")).toBe("https://claude.ai/code/artifact/0a1b-2c");
    expect(claudeUrl("https://evil.example/artifact/x javascript:alert(1)")).toBeUndefined();
    expect(claudeUrl("https://claude.ai.evil.com/artifact/x")).toBeUndefined();
    expect(claudeUrl(undefined)).toBeUndefined();
  });
  it("summary of a publish is the title, else the file name, never the directory", () => {
    expect(artifactSummary("Artifact", { file_path: "/tmp/s/scratch/a.html", title: "Hello" })).toBe("Hello");
    expect(artifactSummary("Artifact", { action: "publish", file_path: "C:\\tmp\\s\\a.html" })).toBe("a.html");
    expect(artifactSummary("Artifact", {})).toBe("");
  });
  it("summary of the other Artifact actions names the action and its target", () => {
    expect(artifactSummary("Artifact", { action: "read", url: URL })).toBe(`Read ${URL}`);
    expect(artifactSummary("Artifact", { action: "list" })).toBe("List");
    expect(artifactSummary("Artifact", { action: "quickstart", intent: "other" })).toBe("Quickstart: other");
  });
  it("summary of comments and data calls", () => {
    expect(artifactSummary("ArtifactComments", { action: "resolve", url: URL, thread_id: "t9" })).toBe(`Resolve ${URL}`);
    expect(artifactSummary("ArtifactData", { action: "get", collection: "votes", doc_id: "d1" })).toBe("Get votes/d1");
    expect(artifactSummary("ArtifactData", { action: "list", collection: "votes" })).toBe("List votes");
    expect(artifactSummary("ArtifactData", { action: "batch" })).toBe("Batch");
    expect(artifactSummary("ArtifactData", undefined)).toBe("");
  });
});

describe("artifact tool edge cases", () => {
  it.each([
    "https://claude.ai@evil.com/artifact/x",
    "https://evil.com@claude.ai/artifact/x",
    "HTTPS://claude.ai/artifact/x",
    "data:text/html,https://claude.ai/artifact/x",
    "https://claude.ai:443/artifact/x",
    "https://claude.ai/artifact/x\n",
    "https://claude.ai/artifact/x/",
    "https://claude.ai/artifact/x?a=1",
    "https://claude.ai/artifact/x#f",
    "javascript:alert(1)",
  ])("isClaudeUrl rejects %j", (u) => expect(isClaudeUrl(u)).toBe(false));
  it("isClaudeUrl accepts both artifact URL forms", () => {
    expect(isClaudeUrl("https://claude.ai/artifact/abc_-1")).toBe(true);
    expect(isClaudeUrl("https://claude.ai/code/artifact/0a1b-2c")).toBe(true);
  });
  it("a publish without title and file_path still gets a label", () => {
    expect(artifactSummary("Artifact", { file_paths: ["a.png", "b.png"], asset: true, url: "u" })).toBe("Artifact upload (2 files)");
    expect(artifactSummary("Artifact", { from_url: "u", asset_ids: ["x"] })).toBe("Artifact copy");
    expect(artifactSummary("Artifact", { type_url: "t" })).toBe("Artifact from type");
  });
  it("action names read as words", () => {
    expect(artifactSummary("ArtifactData", { action: "str_replace", collection: "c", doc_id: "d" })).toBe("Str replace c/d");
  });
});

describe("todoItems / todoSummary", () => {
  it("keeps well-formed items and counts the completed ones", () => {
    const items = todoItems({ todos: [{ content: "a", status: "completed" }, { content: "b", status: "in_progress" }, { content: 3, status: "pending" }, null, { content: "c", status: "x" }] });
    expect(items.map((i) => i.content)).toEqual(["a", "b"]);
    expect(todoSummary(items)).toBe("1 of 2 todos completed");
  });
  it("is empty while the input is not a list", () => {
    expect(todoItems({})).toEqual([]);
    expect(todoItems(null)).toEqual([]);
  });
});

describe("artifact preview", () => {
  const c = (input: unknown, status = "done", tool = "Artifact") => ({ tool, input, status }) as never;
  it("artifactPreviewable only for a done publish of an .html/.htm file", () => {
    expect(artifactPreviewable(c({ file_path: "/t/a.html" }))).toBe(true);
    expect(artifactPreviewable(c({ file_path: "/t/a.HTM" }))).toBe(true);
    expect(artifactPreviewable(c({ action: "publish", file_path: "/t/a.html" }))).toBe(true);
    for (const s of ["running", "error", "denied", "pending"]) expect(artifactPreviewable(c({ file_path: "/t/a.html" }, s)), s).toBe(false);
    expect(artifactPreviewable(c({ action: "read", file_path: "/t/a.html" }))).toBe(false);
    expect(artifactPreviewable(c({ asset: true, file_path: "/t/a.html" }))).toBe(false);
    expect(artifactPreviewable(c({ file_path: "/t/a.txt" }))).toBe(false);
    expect(artifactPreviewable(c({}))).toBe(false);
    expect(artifactPreviewable(c({ file_path: "/t/a.html" }, "done", "ArtifactData"))).toBe(false);
  });
});

describe("artifactTitle", () => {
  it("is the input title, else the file base name (Windows path too), else empty", () => {
    expect(artifactTitle({ input: { title: "Sales", file_path: "/t/a.html" } })).toBe("Sales");
    expect(artifactTitle({ input: { file_path: "/t/dir/a.html" } })).toBe("a.html");
    expect(artifactTitle({ input: { file_path: "C:\\t\\a.html" } })).toBe("a.html");
    expect(artifactTitle({ input: {} })).toBe("");
  });
});

describe("terminal tools (GH-709)", () => {
  it("terminalTool names only the claude-ui terminal tools", async () => {
    const { terminalTool } = await import("./tools.ts");
    expect(terminalTool("mcp__claude-ui__terminal_run")).toBe("terminal_run");
    expect(terminalTool("mcp__claude-ui__terminal_list")).toBe("terminal_list");
    expect(terminalTool("mcp__other__terminal_run")).toBeUndefined();
    expect(terminalTool("mcp__claude-ui__inline_task")).toBeUndefined();
  });
  it("terminalResult reads the JSON of a string or text-block output, else undefined", async () => {
    const { terminalResult } = await import("./tools.ts");
    expect(terminalResult('{"a":1}')).toEqual({ a: 1 });
    expect(terminalResult([{ type: "text", text: "[1," }, { type: "text", text: "2]" }])).toEqual([1, 2]);
    expect(terminalResult("No terminal x")).toBeUndefined();
    expect(terminalResult("3")).toBeUndefined();
  });
  it("terminalSummary: run is `<title> $ <command>`, read the title, list nothing", async () => {
    const { terminalSummary } = await import("./tools.ts");
    expect(terminalSummary("terminal_run", { terminal: "a", command: "ls\nmore" }, '{"title":"Terminal 2"}')).toBe("Terminal 2 $ ls");
    expect(terminalSummary("terminal_read", { terminal: "Terminal 1" })).toBe("Terminal 1");
    expect(terminalSummary("terminal_list", {})).toBe("");
  });
  it("terminal_open and terminal_close show the terminal's title (GH-1328)", async () => {
    const { terminalSummary, terminalTool } = await import("./tools.ts");
    expect(terminalTool("mcp__claude-ui__terminal_open")).toBe("terminal_open");
    expect(terminalTool("mcp__claude-ui__terminal_close")).toBe("terminal_close");
    expect(terminalSummary("terminal_open", { title: "Dev" })).toBe("Dev");
    expect(terminalSummary("terminal_open", {}, '{"terminal":"x","title":"Terminal 3","cwd":"."}')).toBe("Terminal 3");
    expect(terminalSummary("terminal_close", { terminal: "Dev" })).toBe("Dev");
  });
});

describe("inline task helpers (GH-734)", () => {
  const ok = { status: "done", text: "found it", model: "haiku", turns: 3, tokens: { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0 }, filesChanged: ["a.ts"], durationMs: 1500 };

  it("inlineTaskTool matches only the claude-ui inline_task tool", async () => {
    const { inlineTaskTool } = await import("./tools.ts");
    expect(inlineTaskTool("mcp__claude-ui__inline_task")).toBe(true);
    expect(inlineTaskTool("mcp__other__inline_task")).toBe(false);
    expect(inlineTaskTool("Task")).toBe(false);
  });

  it("inlineTaskResult reads the JSON of a string or text-block output", async () => {
    const { inlineTaskResult } = await import("./tools.ts");
    expect(inlineTaskResult(JSON.stringify(ok))).toEqual(ok);
    expect(inlineTaskResult([{ type: "text", text: JSON.stringify(ok) }])).toEqual(ok);
  });

  it("inlineTaskResult keeps the denied status with its denied steps and last steps", { tags: ["regression"] }, async () => {
    const { inlineTaskResult } = await import("./tools.ts");
    const r = inlineTaskResult(JSON.stringify({ status: "denied", error: "The user denied Bash: rm.", denied: ["Bash: rm", 3], steps: ["Bash: ls (failed)"], text: "", filesChanged: [] }))!;
    expect(r).toMatchObject({ status: "denied", denied: ["Bash: rm"], steps: ["Bash: ls (failed)"] });
    expect(inlineTaskResult(JSON.stringify({ status: "done", denied: [], text: "x" }))!.denied).toBeUndefined();
  });

  it("inlineTaskResult drops what is not a result: error text, no status, bad fields", async () => {
    const { inlineTaskResult } = await import("./tools.ts");
    expect(inlineTaskResult("Inline task files must be inside the project")).toBeUndefined();
    expect(inlineTaskResult(undefined)).toBeUndefined();
    expect(inlineTaskResult('{"text":"x"}')).toBeUndefined();
    expect(inlineTaskResult('{"status":"weird"}')).toBeUndefined();
    const r = inlineTaskResult(JSON.stringify({ status: "limit", limit: "turns", text: 5, turns: "x", tokens: { input: "a" }, filesChanged: [1, "b"] }))!;
    expect(r).toMatchObject({ status: "limit", limit: "turns", text: "", filesChanged: ["b"] });
    expect(r.turns).toBeUndefined();
    expect(r.tokens).toBeUndefined();
  });

  it("inlineTaskSummary is the first line of the prompt, empty while the input streams in", async () => {
    const { inlineTaskSummary } = await import("./tools.ts");
    expect(inlineTaskSummary({ prompt: "Find the caller of foo\nmore detail", tools: ["Read"] })).toBe("Find the caller of foo");
    expect(inlineTaskSummary({})).toBe("");
    expect(inlineTaskSummary(undefined)).toBe("");
  });
});
