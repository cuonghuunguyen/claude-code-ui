// @module-tag user-visible
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ToolError } from "../src/daemon-mcp.ts";
import { createInlineTask, INLINE_FILES_BUDGET_BYTES, INLINE_INSTRUCTIONS } from "../src/inline-task.ts";
import { INLINE_MAX_PER_SESSION, type InlineResult, type InlineSpec, type InlineTaskOutput } from "../src/inline-types.ts";

const RESULT: InlineResult = { status: "done", text: "found", model: "claude-haiku-4-5", turns: 2, tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, filesChanged: [], durationMs: 1 };
const cwd = realpathSync(mkdtempSync(join(tmpdir(), "inline-task-")));
writeFileSync(join(cwd, "a.ts"), "export const a = 1;\n");
mkdirSync(join(cwd, "sub"));
writeFileSync(join(cwd, "sub", "b.txt"), "bee");

type Call = { sessionId: string; spec: InlineSpec; signal: AbortSignal; toolUseId?: string; input: Record<string, unknown>; moved?: () => void; taskId?: string };
type Mine = { output?: (sessionId: string, id: string) => InlineTaskOutput | undefined; stop?: (sessionId: string, id: string) => { status: string; ended?: true } | undefined };
function make(over: Mine & { enabled?: () => boolean; run?: (c: Call) => Promise<InlineResult>; start?: (c: Call) => Promise<InlineResult> } = {}) {
  const calls: Call[] = [];
  const started: Call[] = [];
  const group = createInlineTask({
    enabled: over.enabled ?? (() => true),
    real: (p) => {
      try {
        return realpathSync(p);
      } catch {
        return p;
      }
    },
    run: async (sessionId, spec, signal, toolUseId, input, moved) => {
      const c = { sessionId, spec, signal, toolUseId, input, moved };
      calls.push(c);
      return over.run ? over.run(c) : RESULT;
    },
    start: (sessionId, spec, toolUseId, input, taskId) => {
      const c = { sessionId, spec, signal: new AbortController().signal, toolUseId, input, taskId };
      started.push(c);
      return over.start ? over.start(c) : Promise.resolve(RESULT);
    },
    output: over.output ?? (() => undefined),
    stop: over.stop ?? (() => undefined),
  });
  const tool = group.tools[0]!;
  const call = (args: Record<string, unknown>, ctx: { sessionId?: string; signal?: AbortSignal; toolUseId?: string } = {}) =>
    tool.run({ sessionId: ctx.sessionId ?? "s", cwd, signal: ctx.signal, toolUseId: ctx.toolUseId }, args);
  return { group, tool, calls, started, call };
}

describe("inline_task group", () => {
  it("is the inline group with one allow-tool named inline_task; enabled is read at each call", () => {
    let on = true;
    const { group, tool } = make({ enabled: () => on });
    expect(group.id).toBe("inline");
    expect(group.tools.map((t) => t.name)).toEqual(["inline_task", "inline_task_output", "inline_task_stop"]);
    expect(tool.permission).toBe("allow");
    // Always in the first prompt: behind tool search the agents rarely found it.
    expect(tool.alwaysLoad).toBe(true);
    expect(group.enabled()).toBe(true);
    on = false;
    expect(group.enabled()).toBe(false);
    expect(group.timeoutMs).toBe(600_000 + 60_000);
  });

  it("instructions carry the when-to-use rules and the scenarios (at most 1500 chars)", () => {
    expect(INLINE_INSTRUCTIONS.length).toBeLessThanOrEqual(1500);
    expect(INLINE_INSTRUCTIONS).toMatch(/run_in_background.*notice.*do not poll.*inline_task_output.*inline_task_stop/s);
    expect(INLINE_INSTRUCTIONS).toMatch(/inline_task/);
    expect(INLINE_INSTRUCTIONS).toMatch(/is a filter/);
    expect(INLINE_INSTRUCTIONS).toMatch(/before Agent/);
    expect(INLINE_INSTRUCTIONS).toMatch(/Keep for yourself or a subagent/);
    expect(INLINE_INSTRUCTIONS).toMatch(/Act directly when 1-2 tool calls/);
    for (const e of ["Test, typecheck, lint, build", "Playwright UI steps", "Big log", "Edit whose exact content"]) expect(INLINE_INSTRUCTIONS).toContain(e);
  });

  it("returns the runner's result as is, with the default tools, no turn limit and the call's id", async () => {
    const { call, calls } = make();
    const ctrl = new AbortController();
    const r = await call({ prompt: "Find the usages of foo\nand list them" }, { toolUseId: "toolu_1", signal: ctrl.signal });
    expect(r).toEqual(RESULT);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.spec).toEqual({ text: "Find the usages of foo\nand list them", title: "Find the usages of foo", tools: ["Read", "Grep", "Glob"], mcp: [], model: undefined });
    expect(calls[0]!.toolUseId).toBe("toolu_1");
    expect(calls[0]!.signal.aborted).toBe(false);
    ctrl.abort();
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(calls[0]!.input).toEqual({ prompt: "Find the usages of foo\nand list them" });
  });

  it("passes tools, mcp, model, maxTurns from the input; the title is cut at 60 chars", async () => {
    const { call, calls } = make();
    await call({ prompt: "x".repeat(100), tools: ["Bash", "Write"], mcp: ["playwright", "mcp__git__log"], model: "sonnet", maxTurns: 3 });
    expect(calls[0]!.spec).toMatchObject({ tools: ["Bash", "Write"], mcp: ["playwright", "mcp__git__log"], model: "sonnet", maxTurns: 3 });
    expect(calls[0]!.spec.title).toBe("x".repeat(60));
  });

  describe("input schema", () => {
    const schema = z.object(make().tool.shape);
    const bad = (v: Record<string, unknown>) => expect(schema.safeParse(v).success).toBe(false);
    it("checks every field", () => {
      expect(schema.safeParse({ prompt: "p" }).success).toBe(true);
      bad({});
      bad({ prompt: "" });
      bad({ prompt: "x".repeat(20_001) });
      expect(schema.safeParse({ prompt: "x".repeat(20_000) }).success).toBe(true);
      bad({ prompt: "p", tools: ["Agent"] });
      bad({ prompt: "p", maxTurns: 0 });
      bad({ prompt: "p", maxTurns: 31 });
      bad({ prompt: "p", maxTurns: 1.5 });
      expect(schema.safeParse({ prompt: "p", maxTurns: 30 }).success).toBe(true);
      bad({ prompt: "p", files: Array.from({ length: 21 }, (_, i) => `f${i}`) });
      bad({ prompt: "p", mcp: Array.from({ length: 11 }, (_, i) => `s${i}`) });
      bad({ prompt: "p", model: "m".repeat(101) });
    });
  });

  describe("files", () => {
    it("appends each file as <file path>, relative or absolute inside the folder", async () => {
      const { call, calls } = make();
      await call({ prompt: "Review", files: ["a.ts", join(cwd, "sub", "b.txt")] });
      expect(calls[0]!.spec.text).toBe(`Review\n\n<file path="a.ts">\nexport const a = 1;\n\n</file>\n<file path="sub/b.txt">\nbee\n</file>`);
    });
    it("refuses a path outside the folder, also through ../ and a symlink", async () => {
      const { call, calls } = make();
      const outside = realpathSync(mkdtempSync(join(tmpdir(), "inline-out-")));
      writeFileSync(join(outside, "secret"), "s");
      symlinkSync(join(outside, "secret"), join(cwd, "link"));
      await expect(call({ prompt: "p", files: [join(outside, "secret")] })).rejects.toThrow(ToolError);
      await expect(call({ prompt: "p", files: ["../x"] })).rejects.toThrow(/outside/);
      await expect(call({ prompt: "p", files: ["link"] })).rejects.toThrow(/outside/);
      expect(calls).toHaveLength(0);
    });
    it("refuses a missing file, a directory, a binary file", async () => {
      const { call } = make();
      writeFileSync(join(cwd, "bin.dat"), Buffer.from([1, 0, 2]));
      await expect(call({ prompt: "p", files: ["nope.ts"] })).rejects.toThrow(/nope\.ts/);
      await expect(call({ prompt: "p", files: ["sub"] })).rejects.toThrow(/not a file/);
      await expect(call({ prompt: "p", files: ["bin.dat"] })).rejects.toThrow(/binary/);
    });
    // Regression: a file over 64 KB (256 KB together) was a tool error; 2 of 104 calls failed that way.
    it("runs with a file over the budget (a binary one is not read): the prompt names its path and size, the run gets Read and Grep; no tools added when every file fits", async () => {
      const { call, calls } = make();
      writeFileSync(join(cwd, "huge.log"), "x".repeat(INLINE_FILES_BUDGET_BYTES + 1));
      await call({ prompt: "p", files: ["a.ts", "huge.log"] });
      const spec = calls[0]!.spec;
      expect(spec.text).toContain('<file path="a.ts">');
      expect(spec.text).toContain('<file path="huge.log" size="244 KB" not-included>Too large to include: read it with Grep or Read.</file>');
      expect(spec.text).not.toContain("xxxx");
      expect(spec.tools).toEqual(["Read", "Grep", "Glob"]);
      await call({ prompt: "p", files: ["huge.log"], tools: ["Bash"] });
      expect(calls[1]!.spec.tools).toEqual(["Bash", "Read", "Grep"]);
      const bin = Buffer.alloc(INLINE_FILES_BUDGET_BYTES + 1, 1);
      bin[5] = 0;
      writeFileSync(join(cwd, "huge.bin"), bin);
      await call({ prompt: "p", files: ["huge.bin"] });
      expect(calls[2]!.spec.text).toContain("not-included");
      await call({ prompt: "p", files: ["a.ts"], tools: ["Bash"] });
      expect(calls[3]!.spec.tools).toEqual(["Bash"]);
    });
    it("appends files in order while they fit, leaves out the first that does not and every later one that does not", { tags: ["regression"] }, async () => {
      const { call, calls } = make();
      writeFileSync(join(cwd, "half.txt"), "h".repeat(INLINE_FILES_BUDGET_BYTES / 2 + 1));
      await call({ prompt: "p", files: ["half.txt", "half.txt", "a.ts"] });
      const t = calls[0]!.spec.text;
      expect(t).toContain('<file path="half.txt">');
      expect(t).toContain('<file path="half.txt" size="122 KB" not-included>');
      expect(t).toContain('<file path="a.ts">');
    });
  });

  describe("grants", () => {
    it("refuses the claude-ui and orchestration servers (a server or one of their tools)", async () => {
      const { call, calls } = make();
      for (const mcp of ["claude-ui", "orchestration", "mcp__claude-ui__inline_task", "mcp__orchestration__worker_start"])
        await expect(call({ prompt: "p", mcp: [mcp] })).rejects.toThrow(/recursion|cannot be granted/i);
      expect(calls).toHaveLength(0);
    });
    it("refuses a malformed mcp entry", async () => {
      const { call } = make();
      await expect(call({ prompt: "p", mcp: ["mcp__x"] })).rejects.toThrow(ToolError);
    });
  });

  describe("concurrency", () => {
    it("allows 3 running runs per session; the 4th is a ToolError; a finished run frees a slot; sessions count apart", async () => {
      const gates: (() => void)[] = [];
      const { call } = make({ run: () => new Promise((r) => gates.push(() => r(RESULT))) });
      const first = Array.from({ length: INLINE_MAX_PER_SESSION }, () => call({ prompt: "p" }));
      await expect(call({ prompt: "p" })).rejects.toThrow(/3/);
      void call({ prompt: "p" }, { sessionId: "other" });
      gates.shift()!();
      await first[0];
      const again = call({ prompt: "p" });
      expect(gates.length).toBeGreaterThan(0);
      for (const g of gates.splice(0)) g();
      await Promise.all([...first, again]);
    });
    it("background (GH-1075): returns the placeholder at once while the run goes on; its slot frees at run end; foreground and background count together", async () => {
      const gates: (() => void)[] = [];
      const wait = () => new Promise<InlineResult>((r) => gates.push(() => r(RESULT)));
      const { call, started, calls } = make({ run: wait, start: wait });
      const bg = await call({ prompt: "Run the tests\nall of them", run_in_background: true }, { toolUseId: "toolu_bg" });
      expect(bg).toEqual({ status: "running", background: true, id: "toolu_bg", title: "Run the tests", note: expect.stringMatching(/notice/) });
      expect(started.map((c) => c.toolUseId)).toEqual(["toolu_bg"]);
      expect(calls).toEqual([]);
      const fg = [call({ prompt: "p" }), call({ prompt: "p" })];
      await expect(call({ prompt: "p", run_in_background: true })).rejects.toThrow(/3/);
      gates.shift()!(); // the background run ends
      await vi.waitFor(async () => expect(await call({ prompt: "p", run_in_background: true }, { toolUseId: "toolu_2" })).toMatchObject({ status: "running" }));
      for (const g of gates.splice(0)) g();
      await Promise.all(fg);
    });
    it("background without a call id (OpenCode): the placeholder carries a daemon task id and the engine gets the same id", async () => {
      const { call, started } = make();
      const bg = (await call({ prompt: "Run the tests", run_in_background: true })) as { id: string };
      expect(bg.id).toMatch(/^inl_[0-9a-f]{12}$/);
      expect(started[0]!.taskId).toBe(bg.id);
      expect(started[0]!.toolUseId).toBeUndefined();
      // Claude: the task id is the call id.
      const c = (await call({ prompt: "p", run_in_background: true }, { toolUseId: "toolu_x" })) as { id: string };
      expect([c.id, started[1]!.taskId]).toEqual(["toolu_x", "toolu_x"]);
    });
    it("background: an engine refusal is the call's tool error and takes no slot", async () => {
      const { call } = make({
        start: () => {
          throw new ToolError("Background inline tasks are not available in OpenCode sessions yet.");
        },
      });
      for (let i = 0; i < 4; i++) await expect(call({ prompt: "p", run_in_background: true })).rejects.toThrow(/OpenCode/);
    });
    it("move to background (GH-1075): the engine's `moved` returns the placeholder while the run goes on; the slot frees at run end; the call's end no longer stops the run", async () => {
      const ends: ((r: InlineResult) => void)[] = [];
      const { call, calls } = make({ run: () => new Promise((r) => ends.push(r)) });
      const ctrl = new AbortController();
      const first = call({ prompt: "Run the tests\nall", mcp: [] }, { toolUseId: "toolu_fg", signal: ctrl.signal });
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      let settled = false;
      void first.then(() => (settled = true));
      await Promise.resolve();
      expect(settled).toBe(false);
      calls[0]!.moved!();
      expect(await first).toEqual({ status: "running", background: true, id: "toolu_fg", title: "Run the tests", note: expect.stringMatching(/notice/) });
      ctrl.abort(); // the call returned: its signal ends
      expect(calls[0]!.signal.aborted).toBe(false);
      const more = [call({ prompt: "p" }), call({ prompt: "p" })];
      await expect(call({ prompt: "p" })).rejects.toThrow(/3/); // the moved run still holds its slot
      ends[0]!(RESULT); // the moved run ends
      await new Promise((r) => setTimeout(r, 0));
      const next = call({ prompt: "p" }); // the slot is free again
      await vi.waitFor(() => expect(calls).toHaveLength(4));
      for (const e of ends.slice(1)) e(RESULT);
      await Promise.all([...more, next]);
    });
    it("a foreground call aborted before any move stops the run through its own signal; a late `moved` call is ignored", async () => {
      const { call, calls } = make({ run: (c) => new Promise((_, rej) => c.signal.addEventListener("abort", () => rej(new Error("stopped")))) });
      const ctrl = new AbortController();
      const p = call({ prompt: "p" }, { signal: ctrl.signal });
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      ctrl.abort();
      await expect(p).rejects.toThrow("stopped");
      expect(calls[0]!.signal.aborted).toBe(true);
      const done = make();
      expect(await done.call({ prompt: "p" })).toEqual(RESULT);
      done.calls[0]!.moved!(); // late: nothing happens
      expect(await done.call({ prompt: "p" })).toEqual(RESULT); // the slot is free and the group works on
    });
    it("a run that throws frees its slot", async () => {
      const { call } = make({ run: () => Promise.reject(new Error("boom")) });
      for (let i = 0; i < 5; i++) await expect(call({ prompt: "p" })).rejects.toThrow("boom");
    });
  });
});

describe("inline_task_output and inline_task_stop (GH-1075)", () => {
  const RUNNING: InlineTaskOutput = { status: "running", title: "Run the tests", model: "claude-haiku-4-5", turns: 2, tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, durationMs: 1200, steps: ["Bash: npm test"] };
  const tool = (g: ReturnType<typeof make>, name: string) => g.group.tools.find((t) => t.name === name)!;
  const ctx = (sessionId: string) => ({ sessionId, cwd });

  it("are deferred allow tools (not always loaded); the input is the task id", () => {
    const g = make();
    for (const n of ["inline_task_output", "inline_task_stop"]) {
      expect(tool(g, n).permission).toBe("allow");
      expect(tool(g, n).alwaysLoad).not.toBe(true);
      expect(Object.keys(tool(g, n).shape)).toEqual(["id"]);
    }
  });

  it("output returns the run's progress for the calling session's id; nothing is read from another session", async () => {
    const seen: [string, string][] = [];
    const g = make({ output: (s, id) => (seen.push([s, id]), s === "mine" && id === "toolu_a" ? RUNNING : undefined) });
    expect(await tool(g, "inline_task_output").run(ctx("mine"), { id: "toolu_a" })).toEqual(RUNNING);
    // Same id asked from another session: the id is not known there.
    await expect(tool(g, "inline_task_output").run(ctx("other"), { id: "toolu_a" })).rejects.toThrow(new ToolError("No inline task toolu_a in this session."));
    expect(seen).toEqual([["mine", "toolu_a"], ["other", "toolu_a"]]);
  });

  it("stop returns the status; an ended run says it already ended; an unknown id is a tool error", async () => {
    const g = make({ stop: (s, id) => (s !== "mine" ? undefined : id === "toolu_a" ? { status: "stopped" } : id === "toolu_done" ? { status: "done", ended: true } : undefined) });
    expect(await tool(g, "inline_task_stop").run(ctx("mine"), { id: "toolu_a" })).toEqual({ status: "stopped" });
    expect(await tool(g, "inline_task_stop").run(ctx("mine"), { id: "toolu_done" })).toEqual({ status: "done", note: expect.stringMatching(/already ended/) });
    await expect(tool(g, "inline_task_stop").run(ctx("mine"), { id: "nope" })).rejects.toThrow("No inline task nope in this session.");
    await expect(tool(g, "inline_task_stop").run(ctx("other"), { id: "toolu_a" })).rejects.toThrow(ToolError);
  });
});
