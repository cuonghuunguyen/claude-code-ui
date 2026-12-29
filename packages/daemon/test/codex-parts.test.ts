// @module-tag user-visible
// Codex items as Parts (codex-parts.ts): the live events of the recordings and the same turns read back.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { CodexMapper, commandText, toEdit } from "../src/codex-parts.ts";

type Msg = { from: string; msg: { method?: string; params?: any } };
const recording = (name: string): Msg[] => readFileSync(new URL(`./fixtures/codex/rec-${name}.jsonl`, import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.msg);
const byId = (parts: Part[]) => new Map(parts.map((p) => [p.id, p]));

describe("Codex parts", () => {
  it.each(["shell", "edit", "deny", "mcp", "plan", "bg-shell", "compact"])("%s: the history gives the parts of the live run", (name) => {
    const live = new CodexMapper((text) => text);
    const parts: Part[] = [];
    const turns: { id: string; status: string; items: unknown[] }[] = [];
    for (const { from, msg } of recording(name)) {
      if (from === "client" && msg.method === "thread/compact/start") live.manualCompact = true;
      if (from === "server" && msg.method === "turn/started") turns.push({ id: `t${turns.length}`, status: "completed", items: [] });
      if (from !== "server" || !msg.method || msg.params?.item === undefined) {
        if (from === "server" && msg.method === "turn/completed") parts.push(...live.endTurn());
        else if (from === "server" && msg.method) parts.push(...live.event(msg.method, msg.params));
        continue;
      }
      if (msg.method === "item/completed") turns.at(-1)!.items.push(msg.params.item);
      parts.push(...live.event(msg.method, msg.params));
    }
    const stored = new CodexMapper((text) => text).history(turns);
    const shown = byId(parts);
    expect([...byId(stored).keys()].sort()).toEqual([...shown.keys()].sort());
    if (name === "compact") expect(stored.filter((p) => p.type === "compaction")).toMatchObject([{ trigger: "manual" }]);
    for (const p of stored) expect(shown.get(p.id)).toMatchObject(p.type === "tool_call" ? { tool: p.tool, input: p.input, status: p.status } : p.type === "user_text" ? { text: p.text } : p);
  });

  it("a review reads the same from the history: its own turn and prompt are not shown, the answer once", () => {
    const live = new CodexMapper((text) => text);
    const shown: Part[] = [];
    const items: { type: string }[] = [];
    for (const { from, msg } of recording("review")) {
      if (from !== "server" || !msg.method) continue;
      if (msg.method === "turn/completed") shown.push(...live.endTurn());
      else shown.push(...live.event(msg.method, msg.params));
      if (msg.method === "item/completed" && msg.params.item.type !== "userMessage") items.push(msg.params.item);
    }
    // Codex stores a turn for the id it runs the review in, listed first, with the prompt it made.
    const stored = new CodexMapper((text) => text).history([
      { id: "inner", rootTurnId: "review", status: "interrupted", completedAt: null, items: [{ type: "userMessage", id: "u", content: [{ type: "text", text: "Review the current code changes" }] }] },
      { id: "review", rootTurnId: "review", status: "completed", items },
    ]);
    expect(stored).toEqual(shown);
    expect(stored.map((p) => [p.type, "text" in p && p.text])).toEqual([["notice", "Review started"], ["assistant_text", "No findings."]]);
  });

  it("a review whose answer Codex did not repeat still shows what it found", () => {
    const parts = new CodexMapper((text) => text).history([{ id: "t", status: "completed", items: [{ type: "enteredReviewMode", id: "a", review: "x" }, { type: "exitedReviewMode", id: "b", review: "Two problems." }] }]);
    expect(parts.at(-1)).toMatchObject({ type: "assistant_text", text: "Two problems." });
  });

  it("unwraps the shell of a command and turns a diff into old and new text", () => {
    expect(commandText({ command: "/bin/zsh -lc 'echo '\\''a'\\'''" })).toBe("echo 'a'");
    expect(commandText({ command: `/bin/bash -lc "echo 'a' \\$x"` })).toBe("echo 'a' $x");
    // Codex's `commandActions` shortens a command: never the text.
    expect(commandText({ command: "/bin/zsh -lc 'cat a | tee b'", commandActions: [{ command: "cat a" }] } as never)).toBe("cat a | tee b");
    expect(commandText({ command: "/bin/zsh -lc 'cd /tmp && cat a'", commandActions: [{ command: "cat a" }] } as never)).toBe("cd /tmp && cat a");
    // Not exactly one quoted script of a shell: shown as it is.
    for (const raw of ["/bin/zsh -lc 'a' 'b'", "/bin/zsh -lc 'a'; rm b", `/bin/zsh -lc "a $(b)"`, "write_stdin --session-id 1 'x'"]) expect(commandText({ command: raw })).toBe(raw);
    // The diff of a moved file names the new path after the hunks.
    expect(toEdit("@@ -1 +1 @@\n-a\n+b\n\n\nMoved to: /p/new")).toEqual({ old_string: "a", new_string: "b" });
    expect(toEdit("--- a\n+++ b\n@@ -1,3 +1,3 @@\n same\n-old\n+new\n tail\n")).toEqual({ old_string: "same\nold\ntail", new_string: "same\nnew\ntail" });
  });

  it.each([{ type: "collabAgentToolCall", tool: "spawnAgent", prompt: "look" }, { type: "subAgentActivity", kind: "started" }])("a subagent's row has the name other engines give it: $type", (item) => {
    const parts = new CodexMapper((text) => text).history([{ id: "t", status: "completed", items: [{ id: "a", status: "completed", ...item }] }]);
    const { type: _, ...input } = item;
    expect(parts.find((p) => p.type === "tool_call")).toMatchObject({ tool: "Agent", input });
  });

  it("an added, deleted, updated and moved file each show as one call", () => {
    const parts = new CodexMapper((text) => text).history([
      {
        id: "t",
        status: "completed",
        items: [
          {
            type: "fileChange",
            id: "f",
            status: "completed",
            changes: [
              { path: "/p/a", kind: { type: "add" }, diff: "x\n" },
              { path: "/p/b", kind: { type: "delete" }, diff: "y\n" },
              { path: "/p/c", kind: { type: "update", move_path: "/p/d" }, diff: "@@ -1 +1 @@\n-1\n+2\n" },
            ],
          },
        ],
      },
    ]);
    expect(parts.filter((p) => p.type === "tool_call").map((p) => [p.id, p.tool, p.input])).toEqual([
      ["f", "Write", { file_path: "/p/a", content: "x\n" }],
      ["f:1", "Edit", { file_path: "/p/b", old_string: "y\n", new_string: "" }],
      ["f:2", "Edit", { file_path: "/p/d", old_string: "1", new_string: "2" }],
    ]);
    expect(parts.filter((p) => p.type === "tool_result").map((p) => p.output)).toEqual(["File created successfully at: /p/a", "Deleted /p/b", "Moved /p/c to /p/d"]);
  });

  it("a daemon tool's call has the name other engines give it; a tool of another group never looks like one", () => {
    const call = (id: string, namespace: string | null) => ({ type: "dynamicToolCall", id, namespace, tool: "worker_list", arguments: { a: 1 }, status: "completed", success: true, contentItems: [{ type: "inputText", text: "[]" }] });
    const parts = new CodexMapper((text) => text).history([{ id: "t", status: "completed", items: [call("a", "orchestration"), call("b", "other"), call("c", null)] }]);
    expect(parts.filter((p) => p.type === "tool_call").map((p) => p.tool)).toEqual(["mcp__orchestration__worker_list", "other/worker_list", "worker_list"]);
    expect(parts.slice(0, 2)).toMatchObject([{ input: { a: 1 }, status: "done" }, { type: "tool_result", output: "[]", isError: false }]);
  });

  it("shows an item it does not know, and an interrupted turn", () => {
    const parts = new CodexMapper((text) => text).history([{ id: "t", status: "interrupted", items: [{ type: "somethingNew", id: "n", detail: 1 }] }]);
    expect(parts).toEqual([
      expect.objectContaining({ type: "tool_call", tool: "somethingNew", input: { detail: 1 }, status: "done" }),
      expect.objectContaining({ type: "tool_result" }),
      { type: "turn_interrupted", id: "interrupted:t" },
    ]);
  });
});
