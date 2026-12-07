// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { Part, ToolStatus } from "@claude-ui/protocol";
import { applyEvent, emptySession, withEdits, withPage, withSubscribe, type SessionView } from "./store.ts";
import { baseline, callStats, fileStats, sessionChanges } from "./changes.ts";

function view(parts: Part[]): SessionView {
  return parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s", seq: i + 1, part }), emptySession());
}
const call = (id: string, tool: string, input: object, status: ToolStatus = "done", parentId?: string): Part => ({
  type: "tool_call",
  id,
  toolUseId: id,
  tool,
  input,
  status,
  ...(parentId ? { parentId } : {}),
});
const result = (id: string, output: string, original?: string | null): Part => ({
  type: "tool_result",
  id: `${id}:result`,
  toolUseId: id,
  output,
  isError: false,
  ...(original !== undefined ? { original } : {}),
});
const edit = (file_path: string, old_string: string, new_string: string, replace_all?: boolean) => ({ file_path, old_string, new_string, replace_all });

describe("sessionChanges", () => {
  it("lists files of successful Edit/Write calls in first-change order, subagent calls included", () => {
    const s = view([
      call("e1", "Edit", edit("/p/b.ts", "x", "y")),
      call("r1", "Read", { file_path: "/p/c.ts" }),
      call("w1", "Write", { file_path: "/p/a.ts", content: "a\n" }, "done", "agent1"),
      call("e2", "Edit", edit("/p/b.ts", "y", "z")),
      call("e3", "Edit", edit("/p/d.ts", "x", "y"), "error"),
      call("e4", "Edit", edit("/p/e.ts", "x", "y"), "denied"),
      call("e5", "Edit", edit("/p/f.ts", "x", "y"), "running"),
    ]);
    expect(sessionChanges(s).map((c) => [c.path, c.calls.map((x) => x.id)])).toEqual([
      ["/p/b.ts", ["e1", "e2"]],
      ["/p/a.ts", ["w1"]],
    ]);
  });

  it("takes the original file from the daemon's tool_result", () => {
    const s = view([call("e1", "Edit", edit("/p/b.ts", "x", "y")), result("e1", "ok", "x\n"), call("w1", "Write", { file_path: "/p/n.ts", content: "" }), result("w1", "ok", null)]);
    expect(sessionChanges(s).map((c) => c.original)).toEqual(["x\n", null]);
  });

  it("ignores a later call's original: after a daemon restart the first new edit's original is the file after the earlier edits", () => {
    // e1 restored from the transcript (no original), e2 live after the restart: its original already contains e1.
    const c = sessionChanges(view([call("e1", "Edit", edit("/f", "a = 1", "a = 2")), call("e2", "Edit", edit("/f", "b = 1", "b = 2")), result("e2", "ok", "a = 2\nb = 1\n")]))[0]!;
    expect(c.original).toBeUndefined();
    const before = baseline("a = 2\nb = 2\n", c)!;
    expect(before).toBe("a = 1\nb = 1\n");
    expect(fileStats(before, "a = 2\nb = 2\n", "f")).toEqual({ added: 2, removed: 2 });
  });
});

describe("baseline", () => {
  const changes = (parts: Part[]) => sessionChanges(view(parts))[0]!;

  it("is the daemon's original when known; null (created) is empty", () => {
    expect(baseline("y\n", changes([call("e1", "Edit", edit("/f", "x", "y")), result("e1", "ok", "x\n")]))).toBe("x\n");
    expect(baseline("new\n", changes([call("w1", "Write", { file_path: "/f", content: "new\n" }), result("w1", "ok", null)]))).toBe("");
  });

  it("undoes the edits backwards from the disk content without an original", () => {
    const c = changes([call("e1", "Edit", edit("/f", "b = 2", "b = 3")), call("e2", "Edit", edit("/f", "a = 1", "a = $&")), call("e3", "Edit", edit("/f", "q", "r", false))]);
    expect(baseline("a = $&\nb = 3\nr\n", c)).toBe("a = 1\nb = 2\nq\n");
  });

  it("is empty for a created file, undefined when undoing is ambiguous", () => {
    expect(baseline("n\n", changes([call("w1", "Write", { file_path: "/f", content: "n\n" }), result("w1", "File created successfully at: /f")]))).toBe("");
    expect(baseline("n\n", changes([call("w1", "Write", { file_path: "/f", content: "n\n" }), result("w1", "The file /f has been updated successfully.")]))).toBeUndefined();
    expect(baseline("y y\n", changes([call("e1", "Edit", edit("/f", "x", "y"))]))).toBeUndefined();
    expect(baseline("a\n", changes([call("e1", "Edit", edit("/f", "gone\n", ""))]))).toBeUndefined();
    expect(baseline("edited elsewhere\n", changes([call("e1", "Edit", edit("/f", "x", "y"))]))).toBeUndefined();
    // Overlapping matches: "ab" with b → aa is "aaa"; "aa" sits at 0 and 1, undoing at 0 would give "ba".
    expect(baseline("aaa", changes([call("e1", "Edit", edit("/f", "b", "aa"))]))).toBeUndefined();
    // A Write after the first call: the file before it is unknown.
    expect(baseline("n\n", changes([call("e1", "Edit", edit("/f", "x", "y")), call("w1", "Write", { file_path: "/f", content: "n\n" }), result("w1", "File created successfully at: /f")]))).toBeUndefined();
  });

  it("is undefined for a replace_all edit: the disk cannot tell the replaced text from the same text that was there before", () => {
    // File "y\nx\n", Edit x → y replace_all, disk "y\ny\n": undoing every y would give "x\nx\n", not the true "y\nx\n".
    expect(baseline("y\ny\n", changes([call("e1", "Edit", edit("/f", "x", "y", true))]))).toBeUndefined();
  });
});

describe("stats", () => {
  it("counts added and removed lines of the whole-file diff, or of the calls", () => {
    expect(fileStats("a\nb\n", "a\nc\nd\n", "f")).toEqual({ added: 2, removed: 1 });
    const c = sessionChanges(view([call("e1", "Edit", edit("/f", "x", "y\nz")), call("w1", "Write", { file_path: "/f", content: "1\n2\n" })]))[0]!;
    expect(callStats(c)).toEqual({ added: 4, removed: 1 });
  });
});

describe("textFailure", () => {
  it("counts UTF-8 bytes, not characters: a multi-byte file near 2 MiB limit triggers too_large", async () => {
    const { textFailure } = await import("./files.ts");
    // 2 MiB = 2,097,152 bytes. Chinese characters are 3 bytes each in UTF-8.
    // 699,051 characters * 3 bytes = 2,097,153 bytes (1 byte over limit)
    const tooLarge = "中".repeat(699_051);
    expect(textFailure(tooLarge)).toEqual({ text: expect.stringContaining("too large"), notice: true, hint: expect.any(String) });
    // Just under the limit: 699,050 * 3 = 2,097,150 bytes
    const ok = "中".repeat(699_050);
    expect(textFailure(ok)).toBeUndefined();
  });
});

describe("sessionChanges with aux", () => {
  it("lists edits from aux before loaded ones, without duplicates", () => {
    const loaded = view([call("e2", "Edit", { file_path: "/b.ts", old_string: "a", new_string: "b" }), result("e2", "ok")]);
    const aux = [
      { part: call("e1", "Edit", { file_path: "/a.ts", old_string: "a", new_string: "b" }), pos: 1 },
      { part: result("e1", "ok", "orig"), pos: 2 },
      { part: loaded.parts.get("e2")!, pos: 3 },
    ];
    const changes = sessionChanges({ ...loaded, older: { before: "u", pos: 5 }, aux });
    expect(changes.map((c) => c.path)).toEqual(["/a.ts", "/b.ts"]);
    expect(changes[0]!.original).toBe("orig");
  });
});

describe("sessionChanges incremental", () => {
  let seq = 0;
  const feed = (s: SessionView, part: Part, pos?: number) => applyEvent(s, { type: "event", sessionId: "s", seq: ++seq, part, ...(pos !== undefined ? { pos } : {}) });
  // A copied order has a fresh lineage: the full walk.
  const full = (s: SessionView) => sessionChanges({ ...s, order: [...s.order] });
  const same = (s: SessionView) => expect(sessionChanges(s)).toEqual(full(s));
  const text = (id: string, t = "x"): Part => ({ type: "assistant_text", id, text: t } as Part);

  it("equals the full walk after every kind of store change", () => {
    let s = emptySession();
    const steps: ((s: SessionView) => SessionView)[] = [
      (s) => feed(s, call("e1", "Edit", edit("/a", "x", "y"), "running")),
      (s) => feed(s, call("e1", "Edit", edit("/a", "x", "y"))),
      (s) => feed(s, text("t1")),
      (s) => feed(s, result("e1", "ok", "x\n")),
      (s) => feed(s, call("e2", "Edit", edit("/a", "y", "z"))),
      (s) => feed(s, text("t1", "more")),
      (s) => feed(s, call("w1", "Write", { file_path: "/b", content: "b" })),
      (s) => feed(s, { type: "user_message", id: "u2", text: "next" } as unknown as Part),
      (s) => feed(s, call("e3", "Edit", edit("/c", "x", "y"))),
      (s) => feed(s, { type: "rewind", id: "rw", userMessageId: "u2" } as Part),
      (s) => feed(s, call("e4", "Edit", edit("/d", "x", "y"))),
      (s) => feed(s, { type: "retract", id: "rt", partIds: ["e4"] } as Part),
    ];
    for (const step of steps) {
      s = step(s);
      same(s);
    }
    // Skipped reads: several events between two calls.
    sessionChanges(s);
    for (let i = 0; i < 5; i++) s = feed(s, i === 3 ? call(`b${i}`, "Edit", edit("/e", "x", "y")) : text(`b${i}`));
    same(s);
    expect(sessionChanges(s).map((c) => c.path)).toContain("/e");
  });

  it("follows paging, aux merges and snapshots", () => {
    let s = feed(emptySession(), call("e2", "Edit", edit("/b", "a", "b")));
    s = { ...s, older: { before: "c1", pos: 5 } };
    same(s);
    s = withEdits(s, "c1", [{ part: call("e1", "Edit", edit("/a", "a", "b")), pos: 1 }]);
    same(s);
    expect(sessionChanges(s).map((c) => c.path)).toEqual(["/a", "/b"]);
    // An aux edit loaded as a live part moves into the loaded order.
    s = feed(s, call("e1", "Edit", edit("/a", "a", "b")));
    same(s);
    s = feed(s, text("t"));
    same(s);
    s = withPage(s, "c1", { parts: [call("e0", "Edit", edit("/z", "a", "b"))], older: undefined } as never);
    same(s);
    expect(sessionChanges(s)[0]!.path).toBe("/z");
    const snap = withSubscribe(s, { logEpoch: "other", seq: 99, session: {}, snapshot: { heads: [], attentionSeq: 0, page: { parts: [call("n1", "Edit", edit("/n", "a", "b"))] }, aux: [] } } as never) as SessionView;
    same(snap);
    expect(sessionChanges(snap).map((c) => c.path)).toEqual(["/n"]);
  });

  it("views branching from one base give the full walk each", () => {
    const base = feed(emptySession(), text("t0"));
    const b1 = feed(feed(base, call("x", "Edit", edit("/x", "a", "b"))), text("y"));
    const b2 = feed(feed(base, call("z", "Edit", edit("/z", "a", "b"))), text("y"));
    expect(sessionChanges(b1).map((c) => c.path)).toEqual(["/x"]);
    expect(sessionChanges(b2).map((c) => c.path)).toEqual(["/z"]);
    expect(sessionChanges(b1).map((c) => c.path)).toEqual(["/x"]);
  });

  it("a streamed update of a non-edit part reads few parts and returns the same list", { tags: ["regression"] }, () => {
    let s = emptySession();
    for (let i = 0; i < 5000; i++) s = feed(s, i % 1700 === 0 ? call(`e${i}`, "Edit", edit(`/f${i}`, "a", "b")) : call(`r${i}`, "Read", { file_path: "/x" }));
    s = feed(s, text("stream", "a"));
    const before = sessionChanges(s);
    expect(before).toHaveLength(3);
    s = feed(s, text("stream", "ab"));
    const get = Map.prototype.get;
    let n = 0;
    Map.prototype.get = function (this: Map<unknown, unknown>, k: unknown) {
      n++;
      return get.call(this, k);
    };
    let after: unknown;
    try {
      after = sessionChanges(s);
    } finally {
      Map.prototype.get = get;
    }
    expect(after).toBe(before);
    expect(n).toBeLessThan(50);
  });
});
