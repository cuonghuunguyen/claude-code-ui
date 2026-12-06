// @module-tag user-visible
// Ported from packages/web/src/background-shell.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import ToolCard from "@/transcript/tool-card.svelte";
import { BackgroundShellContext } from "@/lib/context.ts";
import type { ToolCall } from "@web/store.ts";

const call = (over: Partial<ToolCall> = {}): ToolCall =>
  ({ type: "tool_call", id: "t1", toolUseId: "t1", tool: "Bash", input: { command: "sleep 60" }, status: "running", shell: "foreground", ...over }) as ToolCall;

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
let hadHandler: boolean | undefined;
afterEach(() => {
  hadHandler = undefined;
  return act(() => root.render(null));
});

// A context value is set once per mount (not reactive): the handler is called through `current`; whether one exists needs a fresh mount.
let current: ((id: string) => Promise<unknown>) | undefined;
const render = async (c: ToolCall, handler?: (id: string) => Promise<unknown>) => {
  current = handler;
  if (hadHandler !== !!handler) await act(() => root.render(null));
  hadHandler = !!handler;
  await act(async () =>
    root.render(WithContext, { setup: () => BackgroundShellContext.set(handler && ((id) => current!(id))), child: hx(ToolCard, { call: c }) }),
  );
};
const button = () => el.querySelector<HTMLButtonElement>('[data-testid="run-in-background"]');

it("Run in background shows only on a running Bash call the CLI runs in the foreground", async () => {
  const h = async () => {};
  await render(call(), h);
  expect(button()).not.toBeNull();
  for (const c of [
    call({ status: "done" }),
    call({ shell: "background" }),
    call({ shell: undefined, input: { command: "x", run_in_background: true } }),
    call({ shell: undefined }),
    call({ tool: "Read", input: { file_path: "/a" } }),
  ]) {
    await render(c, h);
    expect(button()).toBeNull();
  }
  await render(call());
  expect(button()).toBeNull();
});

it("Run in background sends the call's toolUseId and waits; a failed request shows its error and enables the button again", async () => {
  let fail!: (e: Error) => void;
  const handler = vi.fn(() => new Promise<unknown>((_, r) => (fail = r)));
  await render(call(), handler);
  button()!.click(); await settle();
  expect(handler).toHaveBeenCalledWith("t1");
  expect(button()!.disabled).toBe(true);
  await fail(new Error("no foreground Bash call with that ID runs")); await settle();
  expect(el.querySelector('[role="alert"]')!.textContent).toContain("no foreground Bash call with that ID runs");
  expect(button()!.disabled).toBe(false);
});

it("a failed move's error does not show once the call has ended", async () => {
  await render(call(), async () => Promise.reject(new Error("boom")));
  button()!.click(); await settle();
  expect(el.querySelector('[role="alert"]')).not.toBeNull();
  await render(call({ status: "done" }), async () => {});
  expect(el.querySelector('[role="alert"]')).toBeNull();
});

it("Run in background shows on a subagent's running foreground Bash call (GH-492)", { tags: ["regression"] }, async () => {
  const handler = vi.fn(async () => {});
  await render(call({ parentId: "agent1" }), handler);
  expect(button()).not.toBeNull();
  button()!.click(); await settle();
  expect(handler).toHaveBeenCalledWith("t1");
});
