// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ToolCall } from "@web/store.ts";
import Host from "./tool-card-host.svelte";

let apps: ReturnType<typeof mount>[] = [];
afterEach(() => {
  apps.forEach((a) => unmount(a));
  apps = [];
  document.body.innerHTML = "";
});
// The expand state outlives a remount (useExpanded): one id per test.
let n = 0;
beforeEach(() => n++);

type HostProps = Record<string, unknown>;
const render = (props: HostProps) => {
  const target = document.createElement("div");
  document.body.append(target);
  apps.push(mount(Host as never, { target, props } as never));
  flushSync();
  return target;
};
const call = (status: ToolCall["status"], tool = "Bash", input: unknown = { command: "echo hello", description: "Print hello" }): ToolCall => ({ type: "tool_call", id: `t${n}`, toolUseId: `t${n}`, tool, input, status });
const done = (tool: string, input: unknown): ToolCall => call("done", tool, input);
const result = (output: unknown, isError = false) => ({ type: "tool_result" as const, id: `t${n}:result`, toolUseId: `t${n}`, output, isError });
const card = (c: ToolCall, extra: HostProps = {}) => render({ kind: "card", call: c, ...extra });
const body = (c: ToolCall, r?: unknown, extra: HostProps = {}) => render({ kind: "body", call: c, result: r, ...extra });
const q = (el: ParentNode, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const trigger = (el: ParentNode) => el.querySelector<HTMLElement>("[aria-expanded]");

describe("ToolCard", () => {
  it("header shows tool name, one-line summary and status; body is collapsed", () => {
    const el = card(call("running"));
    expect(el.textContent).toContain("Bash");
    expect(el.textContent).toContain("echo hello");
    expect(el.textContent).toContain("Running");
    expect(q(el, "tool-card")!.getAttribute("data-status")).toBe("running");
    expect(el.textContent).not.toContain("Parameters");
    expect(q(el, "bash-command")).toBeNull();
    expect(trigger(el)!.getAttribute("aria-expanded")).toBe("false");
  });

  it("header says when the input is the user's edit from the permission panel", () => {
    expect(card(call("running")).textContent).not.toContain("edited by you");
    expect(card({ ...call("running"), editedByUser: true }).textContent).toContain("edited by you");
  });

  it.each([
    ["pending", "Pending"],
    ["done", "Completed"],
    ["error", "Error"],
    ["denied", "Denied"],
  ] as const)("status %s renders as %s", (status, label) => {
    expect(card(call(status)).textContent).toContain(label);
  });

  it("a click on the header expands the card; the state survives a remount", () => {
    const c = done("Grep", { pattern: "x" });
    const first = card(c);
    trigger(first)!.click();
    flushSync();
    expect(q(first, "search-pattern")).not.toBeNull();
    apps.forEach((a) => unmount(a));
    apps = [];
    const again = card(c);
    expect(trigger(again)!.getAttribute("aria-expanded")).toBe("true");
  });

  it("a card with a pending permission request is expanded and says it awaits approval", () => {
    const el = card({ ...done("Bash", { command: "rm -rf x" }), status: "running" }, { awaiting: true });
    expect(q(el, "bash-command")).not.toBeNull();
    expect(trigger(el)!.getAttribute("aria-expanded")).toBe("true");
    expect(el.textContent).toContain("Awaiting approval");
  });
});

describe("Bash card", () => {
  it("shows the command and ANSI-colored monospace output in one box, no inner box", () => {
    const el = body(done("Bash", { command: "ls --color" }), result("\x1b[34mdir\x1b[0m\nfile"));
    expect(q(el, "bash-command")!.textContent).toBe("$ ls --color");
    expect(el.querySelector<HTMLElement>('span[style*="color"]')!.textContent).toBe("dir");
    expect(el.textContent).toContain("file");
    expect(el.textContent).not.toContain("Parameters");
    expect(el.querySelector(".bg-muted\\/50")).toBeNull();
  });

  it("collapses output after 20 lines with an expand button; tail keeps the last lines", () => {
    const out = Array.from({ length: 25 }, (_, i) => `line${i + 1}`).join("\n");
    const el = body(done("Bash", { command: "seq 25" }), result(out));
    expect(el.textContent).toContain("line20");
    expect(el.textContent).not.toContain("line21");
    expect(el.textContent).toContain("Show all 25 lines");
    el.querySelector<HTMLElement>("button")!.click();
    flushSync();
    expect(el.textContent).toContain("line25");
    expect(el.textContent).toContain("Show less");
    const tail = body({ ...done("Bash", { command: "seq 25" }), id: `tail${n}` }, { ...result(out), id: `tail${n}:result` }, { tail: true });
    expect(tail.textContent).toContain("line25");
    expect(tail.textContent).toContain("line6");
    expect(tail.textContent).not.toMatch(/line5(?!\d)/);
  });

  it("an error shows in the error style, wrapped, without the tool_use_error tags", () => {
    const el = body(done("Grep", { pattern: "x" }), result("<tool_use_error>boom</tool_use_error>", true));
    expect(el.textContent).not.toContain("Show all");
    expect(el.textContent).toContain("boom");
    expect(el.textContent).not.toContain("tool_use_error");
    const pre = el.querySelector("pre.text-destructive")!;
    expect(pre.className).toContain("whitespace-pre-wrap");
    expect(pre.className).toContain("bg-destructive/10");
  });
});

describe("Read card", () => {
  it("header shows the file path and the line range read, while collapsed", () => {
    const el = card(done("Read", { file_path: "/w/a.ts", offset: 10, limit: 5 }));
    expect(el.textContent).toContain("a.ts");
    expect(el.textContent).toContain("lines 10–14");
    expect(q(el, "read-path")).toBeNull();
  });

  it("header shows the file name, then the directory relative to cwd; the full path in a tooltip", () => {
    const el = card(done("Read", { file_path: "/w/src/lib/a.ts" }), { cwd: "/w" });
    expect(trigger(el)!.getAttribute("title")).toBe("/w/src/lib/a.ts");
    expect(q(el, "file-name")!.textContent!.trim()).toBe("a.ts");
    // The directory, not the name, is cut when the row is narrow: right-to-left ellipsis.
    expect(q(el, "file-dir")!.className).toContain("[direction:rtl]");
    expect(q(el, "file-dir")!.querySelector("bdi")!.textContent).toBe("src/lib");
  });

  it("body shows the file path, range and content; the range comes from the result when the input has none", () => {
    const el = body(done("Read", { file_path: "/w/a.ts", limit: 2 }), result("1\ta\n2\tb"));
    expect(q(el, "read-path")).not.toBeNull();
    expect(el.textContent).toContain("lines 1–2");
    expect(el.textContent).toContain("2\tb");
    expect(card(done("Read", { file_path: "/w/a.ts" }), {}).textContent).not.toContain("lines");
    expect(render({ kind: "card", call: done("Read", { file_path: "/w/a.ts" }), result: result("     1\ta\n     2\tb\n     3\tc") }).textContent).toContain("lines 1–3");
  });

  it("shows the image of a Read, with no base64 JSON; a PDF only its caption", () => {
    const b64 = "iVBORw0KGgo".repeat(200);
    const read = (output: unknown) => body(done("Read", { file_path: "/w/a.png" }), { type: "tool_result", id: "r", toolUseId: "t1", output, isError: false });
    const img = read([{ type: "image", source: { type: "base64", media_type: "image/png", data: b64 } }]);
    expect(img.querySelector("img")!.getAttribute("src")).toBe(`data:image/png;base64,${b64}`);
    expect(img.textContent).toContain("image/png, 1.6 KB");
    expect(img.querySelector("pre")).toBeNull();
    const pdf = read([{ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }]);
    expect(pdf.textContent).toContain("application/pdf, 1.6 KB");
    expect(pdf.textContent).not.toContain(b64);
  });

  it("a failed Read shows the error message without the <tool_use_error> wrapper", () => {
    const el = body(done("Read", { file_path: "/p/pic.png" }), result("<tool_use_error>This tool cannot read binary files.</tool_use_error>", true));
    expect(el.textContent).toContain("This tool cannot read binary files.");
    expect(el.textContent).not.toContain("tool_use_error");
  });
});

describe("other tool bodies", () => {
  it.each(["Grep", "Glob"])("%s shows the pattern, scope and matches", (tool) => {
    const el = body(done(tool, { pattern: "foo.*", path: "/w/src" }), result("/w/src/a.ts\n/w/src/b.ts"));
    expect(q(el, "search-pattern")!.textContent).toContain("foo.*");
    expect(q(el, "search-pattern")!.textContent).toContain("/w/src");
    expect(el.textContent).toContain("/w/src/b.ts");
    expect(el.textContent).not.toContain("Parameters");
  });

  it("ExitPlanMode shows the plan, not the JSON parameters", () => {
    const el = body(done("ExitPlanMode", { plan: "# Plan\n\n- step **one**" }), result("ok"));
    expect(q(el, "plan")).not.toBeNull();
    expect(el.textContent).not.toContain("Parameters");
  });

  it("TodoWrite shows the list the call wrote", () => {
    const el = body(done("TodoWrite", { todos: [{ content: "A", status: "completed" }, { content: "B", status: "in_progress" }] }));
    const items = [...el.querySelectorAll<HTMLElement>('[data-testid="todo-card-item"]')];
    expect(items.map((i) => [i.dataset.status, i.textContent!.replace(/\s+/g, " ").trim()])).toEqual([
      ["completed", "Completed: A"],
      ["in_progress", "In progress: B"],
    ]);
  });

  it("falls back to the generic JSON card; a base64 block of a generic result becomes a note", () => {
    const el = body(done("WebFetch", { url: "https://x" }), result("page"));
    expect(el.textContent).toContain("Parameters");
    expect(el.textContent).toContain("Result");
    expect(card(done("WebFetch", { url: "https://x" })).textContent).not.toContain("Parameters");
    const b64 = "iVBORw0KGgo".repeat(200);
    const pdf = [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }];
    expect(body(done("mcp__x__shot", {}), { type: "tool_result", id: "r", toolUseId: "t1", output: pdf, isError: false }).textContent).not.toContain(b64);
  });

  it("an MCP screenshot shows in the generic card; an error result has no image", () => {
    const b64 = "iVBORw0KGgo".repeat(200);
    const shot = (output: unknown, isError = false) => body(done("mcp__claude-in-chrome__computer", { action: "screenshot" }), { type: "tool_result", id: "r", toolUseId: "t1", output, isError });
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: b64 } };
    const el = shot([{ type: "text", text: "Took screenshot" }, image]);
    expect(el.querySelectorAll("img")).toHaveLength(1);
    expect(q(el, "tool-media")).not.toBeNull();
    expect(shot([image], true).querySelector("img")).toBeNull();
  });
});

describe("Edit card", () => {
  const edit = (input: unknown, status: ToolCall["status"] = "done"): ToolCall => ({ ...call(status, "Edit", input) });

  it("Edit body is a diff instead of the JSON parameters, until the input is complete", () => {
    const el = body(edit({ file_path: "/p/a.ts", old_string: "b = 2", new_string: "b = 3" }));
    expect(q(el, "edit-diff")).not.toBeNull();
    expect(el.textContent).not.toContain("Parameters");
    const pending = body(edit({}, "pending"));
    expect(q(pending, "edit-diff")).toBeNull();
    expect(pending.textContent).toContain("Parameters");
  });

  it("the result text shows only on error", () => {
    const input = { file_path: "/p/a.ts", old_string: "b = 2", new_string: "b = 3" };
    expect(body(edit(input), result("The file was updated")).textContent).not.toContain("was updated");
    expect(body(edit(input), result("String not found", true)).textContent).toContain("String not found");
  });

  it("collapsed header shows path and +/- line counts; none until the input is complete or for other tools", () => {
    const el = card(edit({ file_path: "/p/a.ts", old_string: "a\nb = 2", new_string: "a\nb = 3\nc" }));
    expect(el.textContent).toContain("/p/a.ts".split("/").pop());
    const stats = q(el, "diff-stats")!;
    expect(stats.querySelector(".text-success")!.textContent).toBe("+2");
    expect(stats.querySelector(".text-destructive")!.textContent).toBe("-1");
    expect(q(el, "edit-diff")).toBeNull();
    expect(q(card(edit({}, "pending")), "diff-stats")).toBeNull();
    expect(q(card(done("Bash", { command: "ls" })), "diff-stats")).toBeNull();
  });
});

describe("ContextGroup", () => {
  const calls = () => [{ ...call("done", "Read"), id: "c1" }, { ...call("done", "Grep"), id: "c2" }, { ...call("done", "Read"), id: "c3" }];

  it("is one row: Explored and the read/search counts; Exploring while a call runs; flags a failed call", () => {
    const el = render({ kind: "context", calls: calls() });
    expect(el.textContent).toContain("Explored");
    expect(el.textContent).toContain("2 reads, 1 search");
    expect(el.textContent).not.toContain("Error");
    expect(render({ kind: "context", calls: [...calls(), { ...call("running", "Glob"), id: "c4" }] }).textContent).toContain("Exploring");
    expect(render({ kind: "context", calls: [...calls(), { ...call("error", "Glob"), id: "c4" }] }).textContent).toContain("Error");
  });

  it("is expanded when it holds the awaited call", () => {
    const cs = [{ ...call("running", "Read"), id: "w1" }, { ...call("running", "Read"), id: "w2" }];
    const el = render({ kind: "context", calls: cs, awaitingId: "w2" });
    expect(q(el, "context-group")).not.toBeNull();
    expect(trigger(el)!.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("SubagentGroup and SignalFold", () => {
  const sub = (status: ToolCall["status"]) => ({ type: "subagent", id: `s${n}`, toolUseId: "s", description: "Inspect value.ts", status, startedAt: 0 }) as never;

  it.each([
    ["pending", "Pending"],
    ["running", "Running"],
    ["done", "Completed"],
  ] as const)("shows description and status; mounted %s it is collapsed", (status, label) => {
    const el = render({ kind: "subagent", part: sub(status) });
    expect(el.textContent).toContain("Inspect value.ts");
    expect(el.textContent).toContain(label);
    expect(q(el, "child-part")).toBeNull();
  });

  it("is expanded while a child call waits for a permission answer", () => {
    expect(q(render({ kind: "subagent", part: sub("running"), awaiting: true }), "child-part")).not.toBeNull();
  });

  it("the fold row shows its cards on click", () => {
    const el = render({ kind: "fold", call: call("done", "Read"), calls: [call("done", "Read")] });
    expect(q(el, "signal-fold")).not.toBeNull();
    expect(q(el, "child-part")).toBeNull();
    trigger(el)!.click();
    flushSync();
    expect(q(el, "child-part")).not.toBeNull();
  });
});

describe("Artifact cards", () => {
  const URL = "https://claude.ai/artifact/PoBGcADWcBidR9fyEttcXn";
  const publish = { file_path: "/tmp/claude/scratchpad/page.html", title: "GH-101 test", description: "Says hello" };
  const open = (c: ToolCall, r?: unknown) => card(c, { result: r, awaiting: true });

  it("a publish row shows the title, not the scratchpad path", () => {
    const el = card(done("Artifact", publish));
    expect(el.textContent).toContain("GH-101 test");
    expect(el.textContent).not.toContain("scratchpad");
  });

  it("a publish body shows description, file path, the claude.ai link and the result text", () => {
    const el = open(done("Artifact", publish), result(`Published at ${URL} (Version 1).\n\nLive subscription: arming in the background.`));
    expect(el.textContent).toContain("Says hello");
    expect(el.textContent).toContain("/tmp/claude/scratchpad/page.html");
    const a = el.querySelector<HTMLAnchorElement>("a")!;
    expect(a.getAttribute("href")).toBe(URL);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(el.textContent).toContain("Live subscription: arming in the background.");
  });

  it("only claude.ai URLs become links; an error shows the text and no link", () => {
    expect(open(done("Artifact", { action: "read", url: "javascript:alert(1)" }), result("ok")).querySelector("a")).toBeNull();
    expect(open(done("Artifact", { action: "read", url: "https://evil.example/artifact/x" }), result("ok")).querySelector("a")).toBeNull();
    const el = open({ ...done("Artifact", publish), status: "error" }, result(`<tool_use_error>File not found ${URL}</tool_use_error>`, true));
    expect(el.textContent).toContain("File not found");
    expect(el.querySelector("a")).toBeNull();
  });

  it("other actions show the result as plain text, never as HTML", () => {
    const el = open(done("Artifact", { action: "list" }), result(`2 published artifacts\n- <b>x</b> — ${URL}`));
    expect(el.textContent).toContain("2 published artifacts");
    expect(el.textContent).toContain("<b>x</b>");
    expect(el.querySelector("b")).toBeNull();
  });

  it("a streaming call with empty input does not crash", () => {
    expect(card({ ...done("Artifact", {}), status: "pending" }).textContent).toContain("Artifact");
  });

  it("comments: reply shows the reply text, resolve names the thread and only a result that says so confirms it", () => {
    const reply = open(done("ArtifactComments", { action: "reply", url: URL, thread_id: "t9", text: "Done <b>**ok**</b>" }), result("Replied"));
    expect(reply.textContent).toContain("t9");
    expect(reply.textContent).toContain("Done <b>**ok**</b>");
    const c = done("ArtifactComments", { action: "resolve", url: URL, thread_id: "t9" });
    expect(open(c, result("Resolved thread t9.")).textContent).toContain("Resolved thread t9");
    const refused = open(c, result("This thread is NOT activated for Claude: ask the user to send it to Claude."));
    expect(refused.textContent).toContain("NOT activated");
    expect(refused.textContent).not.toContain("Resolved thread t9");
    const pending = open({ ...c, status: "running" });
    expect(pending.textContent).toContain("Resolving thread t9");
  });

  it("data: summary in the row, input data and result as JSON; long results cut to 20 lines", () => {
    const c = done("ArtifactData", { action: "set", url: URL, collection: "votes", doc_id: "d1", data: { n: 1 } });
    expect(card(c).textContent).toContain("Set votes/d1");
    const el = open(c, result('{"n":1,"version":2}'));
    expect(el.textContent).toContain('"n"');
    expect(el.textContent).toContain("version");
    const long = open(done("ArtifactData", { action: "list", collection: "votes" }), result(Array.from({ length: 50 }, (_, i) => `line${i}`).join("\n")));
    expect(long.textContent).toContain("line19");
    expect(long.textContent).not.toContain("line20");
    expect(long.textContent).toContain("Show all 50 lines");
  });
});

describe("popup viewer button", () => {
  const make = (tool: string, input: unknown): ToolCall => call("done", tool, input);
  const html = (c: ToolCall, withViewer = true) => card(c, { cwd: "/w", viewer: withViewer ? () => {} : undefined });

  it("no open button without a viewer", () => {
    expect(q(html(make("Read", { file_path: "/w/src/a.ts" }), false), "viewer-open")).toBeNull();
  });

  it("a Read, Edit and ExitPlanMode card get an open button named after its content; Bash none", () => {
    expect(q(html(make("Read", { file_path: "/w/src/a.ts" })), "viewer-open")!.getAttribute("aria-label")).toBe("Open a.ts in file dialog");
    expect(q(html(make("Edit", { file_path: "/w/src/a.ts", old_string: "a", new_string: "b" })), "viewer-open")!.getAttribute("aria-label")).toBe("Open diff of a.ts (+1 -1) in viewer dialog");
    expect(q(html(make("ExitPlanMode", { plan: "# P" })), "viewer-open")!.getAttribute("aria-label")).toBe("Open plan in viewer dialog");
    expect(q(html(make("Bash", { command: "ls" })), "viewer-open")).toBeNull();
  });

  it("the open button calls the viewer with the card's target", () => {
    const seen: unknown[] = [];
    const el = card(make("Read", { file_path: "/w/src/a.ts" }), { cwd: "/w", viewer: (t: unknown) => seen.push(t) });
    q(el, "viewer-open")!.click();
    expect(seen).toEqual([{ kind: "file", path: "/w/src/a.ts" }]);
  });
});

describe("terminal tools (GH-709)", () => {
  const out = (value: unknown, isError = false) => ({ type: "tool_result", id: "r1", toolUseId: "t1", output: typeof value === "string" ? value : JSON.stringify(value), isError });
  const run = () => done("mcp__claude-ui__terminal_run", { terminal: "t-id", command: "echo gh709-$((6*7))" });

  it("header of a run shows the terminal's title from the result and the command", () => {
    expect(card(run(), { result: out({ title: "Terminal 1", output: "gh709-42\n", quiet: true, truncated: false, redacted: 0 }) }).textContent).toContain("Terminal 1 $ echo gh709-$((6*7))");
    // No result yet: the input's terminal reference.
    expect(card(run()).textContent).toContain("t-id $ echo gh709-");
  });

  it("body of a run shows the command and the output; notes say redacted, cut, still running, exited", () => {
    const el = body(run(), out({ title: "Terminal 1", output: "gh709-42\n", quiet: false, truncated: true, redacted: 2, exited: 1 }));
    expect(q(el, "terminal-command")).not.toBeNull();
    expect(el.textContent).toContain("gh709-42");
    expect(el.textContent).toContain("2 secret(s) hidden");
    expect(el.textContent).toContain("Output cut to the last part");
    expect(el.textContent).toContain("Still printing");
    expect(el.textContent).toContain("exited with code 1");
  });

  it("body of a read shows the text; of a list one line per terminal, or that none is open; an error falls back to the generic body", () => {
    expect(body(done("mcp__claude-ui__terminal_read", { terminal: "Terminal 1" }), out({ title: "Terminal 1", text: "line one\nline two", lines: 2, truncated: false, redacted: 0 })).textContent).toContain("line two");
    const list = done("mcp__claude-ui__terminal_list", {});
    expect(body(list, out([{ terminal: "a", title: "Terminal 1", cwd: ".", running: true }])).textContent).toContain("Terminal 1");
    expect(body(list, out([])).textContent).toContain("No terminal is open in this project");
    const failed = body(run(), out("No terminal x: none is open.", true));
    expect(q(failed, "terminal-result")).toBeNull();
    expect(failed.textContent).toContain("No terminal x");
  });

  it("body of an open shows the new terminal's title and folder, of a close its title (GH-1328)", () => {
    const open = done("mcp__claude-ui__terminal_open", { cwd: "packages/web" });
    const el = body(open, out({ terminal: "id1", title: "Terminal 2", cwd: "packages/web" }));
    expect(q(el, "terminal-result")).not.toBeNull();
    expect(el.textContent).toContain("Terminal 2");
    expect(el.textContent).toContain("packages/web");
    expect(body(done("mcp__claude-ui__terminal_close", { terminal: "Terminal 2" }), out({ closed: "id1", title: "Terminal 2" })).textContent).toContain("Terminal 2");
  });
});
