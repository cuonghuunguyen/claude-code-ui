// @module-tag user-visible
// Ported from packages/web/src/tool-card.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, h, renderToStaticMarkup, textSnippet } from "@/lib/test-root.svelte.ts";
import { describe, expect, it } from "vitest";
import type { ToolCall } from "@web/store.ts";
import { ArtifactPreviewContext, ArtifactTabContext } from "@/lib/context.ts";
import ContextGroup from "./tool-card-context-group.svelte";
import CwdContext from "./tool-card.svelte";
import SubagentGroup from "./tool-card-subagent-group.svelte";
import ToolBody from "./tool-card-tool-body.svelte";
import ToolCard from "./tool-card.svelte";
import { ViewerContext } from "@/lib/context.ts";

const call = (status: ToolCall["status"], tool = "Bash"): ToolCall => ({
  type: "tool_call",
  id: "t1",
  toolUseId: "t1",
  tool,
  input: { command: "echo hello", description: "Print hello" },
  status,
});

const done = (tool: string, input: unknown): ToolCall => ({ type: "tool_call", id: "t1", toolUseId: "t1", tool, input, status: "done" });
const result = (output: unknown, isError = false) => ({
  type: "tool_result" as const,
  id: "t1:result",
  toolUseId: "t1",
  output,
  isError,
});

describe("Bash card", () => {
  

  it("collapses output after 20 lines with an expand button", () => {
    const out = Array.from({ length: 25 }, (_, i) => `line${i + 1}`).join("\n");
    const html = renderToStaticMarkup(h(ToolBody, { call: done("Bash", { command: "seq 25" }), result: result(out) }));
    expect(html).toContain("line20");
    expect(html).not.toContain("line21");
    expect(html).toContain("Show all 25 lines");
  });

  it("tail: the collapsed output keeps the last 20 lines (live shell output)", () => {
    const out = Array.from({ length: 25 }, (_, i) => `line${i + 1}`).join("\n");
    const html = renderToStaticMarkup(h(ToolBody, { call: done("Bash", { command: "seq 25" }), result: result(out), tail: true }));
    expect(html).toContain("line25");
    expect(html).toContain("line6");
    expect(html).not.toContain("line5<");
    expect(html).toContain("Show all 25 lines");
  });

  it("shows no expand button for short output, and errors in the error style, wrapped", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: done("Bash", { command: "false" }), result: result("boom", true) }));
    expect(html).not.toContain("Show all");
    expect(html).toContain("boom");
    expect(html).toContain("text-destructive");
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).not.toContain('whitespace-pre"');
  });
});

describe("Read card", () => {
  

  

  it("body shows the file path, range and content", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: done("Read", { file_path: "/w/a.ts", limit: 2 }), result: result("1\ta\n2\tb") }));
    expect(html).toContain('data-testid="read-path"');
    expect(html).toContain("lines 1–2");
    expect(html).toContain("2\tb");
  });

  it("takes the range from the result line numbers when the input has none", () => {
    const html = renderToStaticMarkup(h(ToolCard, { call: done("Read", { file_path: "/w/a.ts" }), result: result("     1\ta\n     2\tb\n     3\tc") }));
    expect(html).toContain("lines 1–3");
  });
});

describe("ExitPlanMode", () => {
  it("shows the plan as markdown, not the JSON parameters", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: done("ExitPlanMode", { plan: "# Plan\n\n- step **one**" }), result: result("ok") }));
    expect(html).toContain('data-testid="plan"');
    expect(html).toContain('data-streamdown="strong">one<');
    expect(html).not.toContain("Parameters");
  });
});

describe("other tools", () => {
  it("fall back to the generic JSON card", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: done("WebFetch", { url: "https://x" }), result: result("page") }));
    expect(html).toContain("Parameters");
    expect(html).toContain("Result");
    expect(renderToStaticMarkup(h(ToolCard, { call: done("WebFetch", { url: "https://x" }) }))).not.toContain("Parameters");
  });
});

describe("ContextGroup", () => {
  const calls = [call("done", "Read"), { ...call("done", "Grep"), id: "t2" }, { ...call("done", "Read"), id: "t3" }];

  it("is one row: Explored and the read/search counts", () => {
    const html = renderToStaticMarkup(h(ContextGroup, { calls: calls, result: () => undefined }));
    expect(html).toContain("Explored");
    expect(html).toContain("2 reads, 1 search");
    expect(html).not.toContain("Error");
  });

  it("says Exploring while a call runs, and flags a failed call", () => {
    expect(renderToStaticMarkup(h(ContextGroup, { calls: [...calls, { ...call("running", "Glob"), id: "t4" }], result: () => undefined }))).toContain(
      "Exploring",
    );
    expect(renderToStaticMarkup(h(ContextGroup, { calls: [...calls, { ...call("error", "Glob"), id: "t4" }], result: () => undefined }))).toContain("Error");
  });
});

describe("ToolCard edits", () => {
  const edit = (tool: string, input: unknown): ToolCall => ({ type: "tool_call", id: "e", toolUseId: "e", tool, input, status: "done" });

  it("Edit body is a diff instead of the JSON parameters", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: edit("Edit", { file_path: "/p/a.ts", old_string: "b = 2", new_string: "b = 3" }) }));
    // @pierre/diffs is a lazy chunk and renders client-side: the card holds a box of the diff's size (1 line each side: 2 rows of 20px, 16px padding, 36px header) meanwhile.
    expect(html).toMatch(/data-testid="edit-diff"><div[^>]*data-testid="diff-skeleton"[^>]*style="height:92px"/);
    expect(html).not.toContain("Parameters");
  });

  it("an Edit body shows parameters until the input is complete", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: { ...edit("Edit", {}), status: "pending" } }));
    expect(html).not.toContain("edit-diff");
    expect(html).toContain("Parameters");
  });

  it("Edit body shows the result text only on error", () => {
    const input = { file_path: "/p/a.ts", old_string: "b = 2", new_string: "b = 3" };
    expect(renderToStaticMarkup(h(ToolBody, { call: edit("Edit", input), result: result("The file was updated") }))).not.toContain("was updated");
    expect(renderToStaticMarkup(h(ToolBody, { call: edit("Edit", input), result: result("String not found", true) }))).toContain("String not found");
  });

  it("collapsed Edit header shows path and +/- line counts", () => {
    const html = renderToStaticMarkup(
      h(ToolCard, { call: edit("Edit", { file_path: "/p/a.ts", old_string: "a\nb = 2", new_string: "a\nb = 3\nc" }) }),
    );
    expect(html).toContain("/p/a.ts");
    expect(html).toMatch(/data-testid="diff-stats"[^>]*><span[^>]*>\+2<\/span><span[^>]*>-1<\/span>/);
    // Theme tokens at 4.5:1 or more in light and dark; raw green-600 is 3.2:1 on white.
    expect(html).toMatch(/class="text-success">\+2</);
    expect(html).toMatch(/class="ml-1 text-destructive">-1</);
    expect(html).not.toContain("edit-diff");
  });

  it("no diff stats until the input is complete, and none for other tools", () => {
    expect(renderToStaticMarkup(h(ToolCard, { call: { ...edit("Edit", {}), status: "pending" } }))).not.toContain("diff-stats");
    expect(renderToStaticMarkup(h(ToolCard, { call: done("Bash", { command: "ls" }) }))).not.toContain("diff-stats");
  });
});

describe("collapsed by default", () => {
  it.each([
    ["Read", { file_path: "/p/a.ts" }, "read-path"],
    ["Grep", { pattern: "x" }, "search-pattern"],
    ["WebFetch", { url: "https://x" }, "Parameters"],
  ])("%s card renders collapsed", (tool, input, body) => {
    const html = renderToStaticMarkup(h(ToolCard, { call: done(tool, input), result: result("out") }));
    expect(html).not.toContain(body);
    expect(html).toContain('aria-expanded="false"');
  });

  

  it("a context group holding the awaited call is expanded", () => {
    const html = renderToStaticMarkup(
      h(ContextGroup, { calls: [call("running", "Read"), { ...call("running", "Read"), id: "t2", toolUseId: "t2" }], result: () => undefined, awaiting: (c) => c.id === "t2" }),
    );
    expect(html).toMatch(/data-testid="context-group"/);
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(2);
  });
});

describe("Read of an image or PDF", () => {
  const b64 = "iVBORw0KGgo".repeat(200);
  const read = (output: unknown) =>
    renderToStaticMarkup(h(ToolBody, { call: done("Read", { file_path: "/w/a.png" }), result: { type: "tool_result", toolUseId: "t1", output, isError: false } as never }));

  it("shows the image, with no base64 JSON", () => {
    const html = read([{ type: "image", source: { type: "base64", media_type: "image/png", data: b64 } }]);
    expect(html).toContain(`<img src="data:image/png;base64,${b64}"`);
    expect(html).toContain("image/png, 1.6 KB");
    expect(html).not.toContain("&quot;data&quot;");
    expect(html).not.toContain("<pre");
  });

  it("shows a short notice for a PDF (and for any binary block in a generic card), not the base64", () => {
    const pdf = [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }];
    const html = read(pdf);
    expect(html).toContain("application/pdf, 1.6 KB");
    expect(html).not.toContain(b64);
    expect(renderToStaticMarkup(h(ToolBody, { call: done("mcp__x__shot", {}), result: { type: "tool_result", toolUseId: "t1", output: pdf, isError: false } as never }))).not.toContain(b64);
  });
});

describe("MCP tool result images (GH-514)", () => {
  const b64 = "iVBORw0KGgo".repeat(200);
  const card = (output: unknown, isError = false) =>
    renderToStaticMarkup(h(ToolBody, { call: done("mcp__claude-in-chrome__computer", { action: "screenshot" }), result: { type: "tool_result", toolUseId: "t1", output, isError } as never }));
  const text = { type: "text", text: "Took screenshot" };

  it("shows an MCP screenshot image in the generic card", () => {
    const html = card([text, { type: "image", source: { type: "base64", media_type: "image/png", data: b64 } }]);
    expect(html.split(`<img src="data:image/png;base64,${b64}"`)).toHaveLength(2);
    expect(html).toContain('data-testid="tool-media"');
    expect(html).toContain("image/png, 1.6 KB");
    expect(html).not.toContain("&quot;data&quot;");
  });

  it("an omitted MCP image shows the load placeholder, not an img", () => {
    const html = card([text, { type: "image", source: { type: "omitted", media_type: "image/png", bytes: 300000 } }]);
    expect(html).not.toContain("<img");
    expect(html).toContain('data-testid="tool-media"');
  });

  it("no image for an error result", () => {
    expect(card([{ type: "image", source: { type: "base64", media_type: "image/png", data: b64 } }], true)).not.toContain("<img");
  });
});

describe("failed Read card", () => {
  it("shows the error message without the <tool_use_error> wrapper", () => {
    const html = renderToStaticMarkup(
      h(ToolBody, { call: done("Read", { file_path: "/p/pic.png" }), result: result("<tool_use_error>This tool cannot read binary files.</tool_use_error>", true) }),
    );
    expect(html).toContain("This tool cannot read binary files.");
    expect(html).not.toContain("tool_use_error");
  });
});

describe("Artifact cards", () => {
  const URL = "https://claude.ai/artifact/PoBGcADWcBidR9fyEttcXn";
  const publish = { file_path: "/tmp/claude/scratchpad/page.html", title: "GH-101 test", description: "Says hello" };
  const open = (c: ToolCall, r?: ReturnType<typeof result>) => renderToStaticMarkup(h(ToolCard, { call: c, result: r, awaiting: true }));

  
  it("a publish body shows description, file path, the claude.ai link and the result text under it", () => {
    const html = open(done("Artifact", publish), result(`Published /tmp/scratchpad/page.html at ${URL} (Version 1, version id 1791409111-93a8) Icon: "test".

Live subscription: arming in the background.`));
    expect(html).toContain("Says hello");
    expect(html).toContain("/tmp/claude/scratchpad/page.html");
    expect(html).toMatch(new RegExp(`<a [^>]*href="${URL}"`));
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("text-primary");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("Parameters");
    expect(html).toContain("Live subscription: arming in the background.");
  });
  
  it("other actions show the result as plain lines", () => {
    const html = open(done("Artifact", { action: "list" }), result(`2 published artifacts\n- <b>x</b> — ${URL}`));
    expect(html).toContain("2 published artifacts");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("Parameters");
  });
  it("a done HTML publish body offers the preview; a failed or non-HTML one does not", () => {
    const withCtx = (c: ToolCall) =>
      renderToStaticMarkup(
        h(WithContext, { setup: () => ArtifactPreviewContext.set(async () => ({ url: "/artifact/x/a.html", size: 1, mtime: 1 })), child: h(ToolCard, { call: c, result: result("ok"), awaiting: true }) }),
      );
    const ok = withCtx(done("Artifact", publish));
    expect(ok).toContain("artifact-preview-toggle");
    expect(ok).toContain("/tmp/claude/scratchpad/page.html");
    expect(withCtx({ ...done("Artifact", publish), status: "error" })).not.toContain("artifact-preview-toggle");
    expect(withCtx(done("Artifact", { ...publish, file_path: "/tmp/a.txt" }))).not.toContain("artifact-preview-toggle");
    expect(open(done("Artifact", publish), result("ok"))).not.toContain("artifact-preview-toggle");
  });
  it("Open in tab shows only for a done previewable publish with ArtifactTabContext", () => {
    const withTab = (c: ToolCall) =>
      renderToStaticMarkup(
        h(WithContext, { setup: () => ArtifactTabContext.set(() => {}), child: h(WithContext, { setup: () => ArtifactPreviewContext.set(async () => ({ url: "/artifact/x/a.html", size: 1, mtime: 1 })), child: h(ToolCard, { call: c, result: result("ok"), awaiting: true }) }) }),
      );
    const ok = withTab(done("Artifact", publish));
    expect(ok).toContain("Open in tab");
    expect(ok).toMatch(/min-h-11[^"]*md:min-h-0|md:min-h-0[^"]*min-h-11/);
    expect(withTab({ ...done("Artifact", publish), status: "error" })).not.toContain("Open in tab");
    expect(withTab(done("Artifact", { ...publish, file_path: "/tmp/a.txt" }))).not.toContain("Open in tab");
    expect(open(done("Artifact", publish), result("ok"))).not.toContain("Open in tab");
  });
  
  it("comments: read shows result as plain text, reply shows the reply text, resolve names the thread", () => {
    const read = open(done("ArtifactComments", { action: "read", url: URL }), result("No comment threads on this artifact yet. Viewers add them from the artifact page (comment mode). <i>x</i> **b**"));
    expect(read).toContain("No comment threads");
    expect(read).toContain("whitespace-pre-wrap");
    expect(read).not.toContain("text-primary");
    expect(read).toContain("&lt;i&gt;x&lt;/i&gt; **b**");
    expect(read).not.toContain("Parameters");
    const reply = open(done("ArtifactComments", { action: "reply", url: URL, thread_id: "t9", text: "Done <b>**ok**</b>" }), result("Replied"));
    expect(reply).toContain("t9");
    expect(reply).toContain("Done &lt;b&gt;**ok**&lt;/b&gt;");
    const call = done("ArtifactComments", { action: "resolve", url: URL, thread_id: "t9" });
    const ok = open(call, result("Resolved thread t9."));
    expect(ok).toContain("Resolved thread t9");
    const guidance = "This thread is NOT activated for Claude: ask the user to send it to Claude.";
    const refused = open(call, result(guidance));
    expect(refused).toContain("NOT activated");
    expect(refused).not.toContain("Resolved thread t9");
    const pending = open({ ...call, status: "running" });
    expect(pending).toContain("Resolving thread t9");
    expect(pending).not.toContain("Resolved thread");
  });
  it("data: summary in the row, input data and result as JSON", () => {
    const c = done("ArtifactData", { action: "set", url: URL, collection: "votes", doc_id: "d1", data: { n: 1 } });
    expect(renderToStaticMarkup(h(ToolCard, { call: c }))).toContain("Set votes/d1");
    const html = open(c, result('{"n":1,"version":2}'));
    expect(html).toContain("&quot;n&quot;");
    expect(html).toContain("version");
  });
  it("data results are cut to 20 lines with a show-all button", () => {
    const html = open(done("ArtifactData", { action: "list", collection: "votes" }), result(Array.from({ length: 50 }, (_, i) => `line${i}`).join("\n")));
    expect(html).toContain("line19");
    expect(html).not.toContain("line20");
    expect(html).toContain("Show all 50 lines");
  });
});

describe("popup viewer button", () => {
  const make = (tool: string, input: unknown): ToolCall => ({ type: "tool_call", id: "t1", toolUseId: "t1", tool, input, status: "done" });
  const html = (c: ToolCall, withViewer = true) => {
    const card = (
      h(CwdContext, { value: "/w", /* TODO(codemod): children of <CwdContext>: <ToolCard call={c} /> */ })
    );
    return renderToStaticMarkup(withViewer ? h(ViewerContext /* TODO(codemod): React component */, { value: () => {}, children: textSnippet(card) }) : card);
  };

  

  it("a Read, Edit and ExitPlanMode card get an open button named after its content", () => {
    expect(html(make("Read", { file_path: "/w/src/a.ts" }))).toContain('aria-label="Open a.ts in file dialog"');
    expect(html(make("Edit", { file_path: "/w/src/a.ts", old_string: "a", new_string: "b" }))).toContain('aria-label="Open diff of a.ts (+1 -1) in popup"');
    expect(html(make("ExitPlanMode", { plan: "# P" }))).toContain('aria-label="Open plan in popup"');
    expect(html(make("Bash", { command: "ls" }))).not.toContain('data-testid="viewer-open"');
  });
});

describe("terminal tools (GH-709)", () => {
  const result = (value: unknown, isError = false) => ({ type: "tool_result", id: "r1", toolUseId: "t1", output: typeof value === "string" ? value : JSON.stringify(value), isError }) as never;
  const run = done("mcp__claude-ui__terminal_run", { terminal: "t-id", command: "echo gh709-$((6*7))" });

  

  

  it("body of a read shows the text; of a list one line per terminal, or that none is open", () => {
    const read = done("mcp__claude-ui__terminal_read", { terminal: "Terminal 1" });
    expect(renderToStaticMarkup(h(ToolBody, { call: read, result: result({ title: "Terminal 1", text: "line one\nline two", lines: 2, truncated: false, redacted: 0 }) }))).toContain("line two");
    const list = done("mcp__claude-ui__terminal_list", {});
    const html = renderToStaticMarkup(h(ToolBody, { call: list, result: result([{ terminal: "a", title: "Terminal 1", cwd: ".", running: true }]) }));
    expect(html).toContain("Terminal 1");
    expect(renderToStaticMarkup(h(ToolBody, { call: list, result: result([]) }))).toContain("No terminal is open in this project");
  });

  it("a tool error falls back to the generic body", () => {
    const html = renderToStaticMarkup(h(ToolBody, { call: run, result: result("No terminal x: none is open.", true) }));
    expect(html).not.toContain('data-testid="terminal-result"');
    expect(html).toContain("No terminal x");
  });
});
