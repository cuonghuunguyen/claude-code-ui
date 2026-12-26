// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { INLINE_TIMEOUT_MS, type ForkResult } from "../src/inline-types.ts";
import { createForkGroup, createForkGroups, FORK_GUIDANCE, FORK_GUIDANCE_CODEX, FORK_GUIDANCE_OPENCODE } from "../src/fork-guidance.ts";

describe("fork guidance group (GH-718)", () => {
  it("is a tool-less, Claude-only group that follows the setting", () => {
    let on = true;
    const g = createForkGroup(() => on);
    expect(g).toMatchObject({ id: "fork", engines: ["claude"], tools: [], instructions: FORK_GUIDANCE });
    expect(g.enabled()).toBe(true);
    on = false;
    expect(g.enabled()).toBe(false);
  });
  it("adds the OpenCode and Codex groups with the fork tool, following the same setting; the tool refuses a fork without a result and returns the status and text", async () => {
    let on = true;
    const run = vi.fn(async (): Promise<ForkResult> => ({ status: "done", text: "answer", filesChanged: ["a.ts"], durationMs: 1 }));
    const [claude, opencode, codex] = createForkGroups(() => on, run);
    expect(claude).toMatchObject({ id: "fork", engines: ["claude"], tools: [] });
    expect(opencode).toMatchObject({ engines: ["opencode"], instructions: FORK_GUIDANCE_OPENCODE });
    expect(opencode!.tools.map((t) => t.name)).toEqual(["fork"]);
    // Each names the engine's own way to a fresh subagent.
    expect(codex).toMatchObject({ engines: ["codex"], instructions: FORK_GUIDANCE_CODEX, tools: opencode!.tools });
    expect([FORK_GUIDANCE_OPENCODE, FORK_GUIDANCE_CODEX].map((g) => g.includes("task tool"))).toEqual([true, false]);
    expect(opencode!.tools[0]).toMatchObject({ permission: "allow" });
    expect(opencode!.timeoutMs).toBeGreaterThanOrEqual(INLINE_TIMEOUT_MS);
    on = false;
    expect(opencode!.enabled()).toBe(false);
    const ctl = new AbortController();
    const args = { description: "d", prompt: "p" };
    expect(await opencode!.tools[0]!.run({ sessionId: "ses_a", cwd: "/p", signal: ctl.signal, toolUseId: "c1" }, args)).toEqual({ status: "done", text: "answer", filesChanged: ["a.ts"] });
    expect(run).toHaveBeenCalledWith("ses_a", args, ctl.signal, args, "c1");
    run.mockResolvedValueOnce({ status: "error", error: "no message", text: "", filesChanged: [], durationMs: 1 });
    await expect(opencode!.tools[0]!.run({ sessionId: "ses_a", cwd: "/p" }, args)).rejects.toThrow("no message");
  });
});
