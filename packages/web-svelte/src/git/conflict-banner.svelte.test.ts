// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { GitOperation } from "@claude-ui/protocol";
import type { connect } from "@web/client.ts";
import { forgetRemoteOps, remoteOpOf } from "@web/git-remote-ops.ts";
import ConflictBanner from "./conflict-banner.svelte";
import { click, q, render, settle } from "./dialogs-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => {
  view?.unmount();
  forgetRemoteOps();
});

async function setup(operation: GitOperation, reply: unknown = { written: { output: "", refs: "s2" } }) {
  const sent: Record<string, unknown>[] = [];
  const client = { request: vi.fn((m: Record<string, unknown>) => (sent.push(m), Promise.resolve(reply))) } as unknown as ReturnType<typeof connect>;
  const onOpen = vi.fn();
  const onResolve = vi.fn();
  view?.unmount();
  view = render(ConflictBanner, { client, cwd: "/p", operation, onOpen, onResolve });
  await settle();
  return { sent, onOpen, onResolve };
}

it("names the operation, lists the conflicted files (10, then +n more) and opens one", async () => {
  const files = Array.from({ length: 12 }, (_, i) => `d/f${i}.ts`);
  const m = await setup({ kind: "rebase", conflicted: files });
  expect(q("conflict-banner")!.getAttribute("role")).toBe("status");
  expect(q("conflict-title")!.textContent).toBe("Rebase in progress");
  expect(document.querySelectorAll("[data-testid=conflict-files] button")).toHaveLength(10);
  expect(q("conflict-files")!.textContent).toContain("+2 more");
  await click(document.querySelector<HTMLElement>("[data-testid=conflict-files] button"));
  expect(m.onOpen).toHaveBeenCalledWith("/p/d/f0.ts");
});

it("Resolve with Claude hands over the prompt with the files and sends nothing", async () => {
  const m = await setup({ kind: "merge", conflicted: ["a.ts", "b.ts"] });
  await click(q("conflict-resolve"));
  expect(m.sent).toEqual([]);
  const prompt = m.onResolve.mock.calls[0]![0] as string;
  expect(prompt).toContain("Resolve the merge conflicts in /p");
  expect(prompt).toContain("a.ts, b.ts");
  expect(prompt).toContain("Do not run git add, git commit or git merge --continue");
});

it("without conflicted files (every one resolved) there is no Resolve button", async () => {
  await setup({ kind: "rebase", conflicted: [] });
  expect(q("conflict-resolve")).toBeNull();
  expect(q("conflict-continue")!.textContent?.trim()).toBe("Continue");
});

it("Continue sends git.continue for the kind and shows the result line; a stop on conflicts says so", async () => {
  const m = await setup({ kind: "rebase", conflicted: ["a.ts"] }, { written: { output: "x", refs: "s2", operation: { kind: "rebase", conflicted: ["b.ts"] } } });
  await click(q("conflict-continue"));
  expect(m.sent).toEqual([{ type: "git.continue", cwd: "/p", kind: "rebase" }]);
  expect(remoteOpOf("/p").result).toEqual({ ok: true, text: "Stopped on conflicts: rebase", output: "x" });
});

it("Abort asks first; Cancel sends nothing, Confirm sends git.abort", async () => {
  const m = await setup({ kind: "cherry-pick", conflicted: ["a.ts"] });
  await click(q("conflict-abort"));
  expect(q("conflict-abort-dialog")!.textContent).toContain("Abort the cherry-pick?");
  await click(q("conflict-abort-cancel"));
  expect(m.sent).toEqual([]);
  await click(q("conflict-abort"));
  await click(q("conflict-abort-confirm"));
  expect(m.sent).toEqual([{ type: "git.abort", cwd: "/p", kind: "cherry-pick" }]);
  expect(remoteOpOf("/p").result?.text).toBe("Aborted the cherry-pick");
});

it("kind conflict: title Unmerged files, button Mark resolved, prompt without a continue clause", async () => {
  const m = await setup({ kind: "conflict", conflicted: ["a.ts"] });
  expect(q("conflict-title")!.textContent).toBe("Unmerged files");
  expect(q("conflict-continue")!.textContent?.trim()).toBe("Mark resolved");
  await click(q("conflict-resolve"));
  expect(m.onResolve.mock.calls[0]![0]).not.toContain("--continue");
  await click(q("conflict-continue"));
  expect(m.sent).toEqual([{ type: "git.continue", cwd: "/p", kind: "conflict" }]);
  expect(remoteOpOf("/p").result?.text).toBe("Marked resolved");
});
