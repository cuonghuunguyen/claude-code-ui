// @module-tag user-visible
// Ported from packages/web/src/allow-and-retry.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import ToolCard from "@/transcript/tool-card.svelte";
import { AllowDeniedContext } from "@/lib/context.ts";
import type { ToolCall } from "@web/store.ts";

const call = (over: Partial<ToolCall> = {}): ToolCall =>
  ({ type: "tool_call", id: "t1", toolUseId: "t1", tool: "Bash", input: { command: "git push --force" }, status: "denied", denial: { by: "classifier", reason: "[Git Destructive]" }, ...over }) as ToolCall;

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(() => root.render(null)));

let lastHandler: unknown;
// `setup` runs once per mount (a context value is not reactive): a new handler needs a fresh mount.
const render = async (c: ToolCall, handler?: (id: string) => Promise<unknown>) => {
  if (handler !== lastHandler) await act(() => root.render(null));
  lastHandler = handler;
  await act(async () =>
    root.render(WithContext, { setup: () => AllowDeniedContext.set(handler), child: hx(ToolCard, { call: c }) }),
  );
};
const button = () => el.querySelector<HTMLButtonElement>('[data-testid="allow-and-retry"]');
const click = () => act(async () => void button()!.click());

it("shows Allow and retry only on a classifier-denied call, with a handler", async () => {
  const h = async () => {};
  await render(call(), h);
  expect(button()?.textContent).toBe("Allow and retry");
  await render(call({ denial: undefined }), h);
  expect(button()).toBeNull();
  await render(call({ status: "running" }), h);
  expect(button()).toBeNull();
  await render(call({ status: "error" }), h);
  expect(button()).toBeNull();
  await render(call());
  expect(button()).toBeNull();
});

it("a click sends the call's id, disables the button while the request runs, then waits for the daemon's allowed mark", async () => {
  let done!: () => void;
  const h = vi.fn(() => new Promise<void>((r) => (done = r)));
  await render(call(), h);
  await click();
  expect(h).toHaveBeenCalledWith("t1");
  expect(button()!.disabled).toBe(true);
  await done(); await settle();
  await render(call({ denial: { by: "classifier", reason: "[Git Destructive]", allowed: true } }), h);
  expect(button()!.textContent).toBe("Allowed once");
  expect(button()!.disabled).toBe(true);
});

it("a rejected request shows an alert and re-enables the button", async () => {
  await render(call(), async () => {
    throw new Error("no such call");
  });
  await click();
  expect(el.querySelector('[role="alert"]')?.textContent).toContain("no such call");
  expect(button()!.disabled).toBe(false);
});

it("the body names the auto mode and the reason", async () => {
  await render(call());
  expect(el.querySelector('[data-testid="auto-mode-denial"]')?.textContent).toBe("Denied by auto mode: [Git Destructive]");
  await render(call({ denial: { by: "classifier" } }));
  expect(el.querySelector('[data-testid="auto-mode-denial"]')?.textContent).toBe("Denied by auto mode");
  await render(call({ denial: undefined }));
  expect(el.querySelector('[data-testid="auto-mode-denial"]')).toBeNull();
});

it("the button is at least 44px high below md (touch class) and visibly focusable", async () => {
  await render(call(), async () => {});
  expect(button()!.className).toContain("max-md:min-h-11");
  expect(button()!.className).toContain("focus-visible:outline-2");
});

it("an OpenCode call auto mode allowed shows the note with the reason; a denied one without a handler has no Allow and retry (GH-1195)", async () => {
  await render(call({ status: "done", denial: undefined, approval: { by: "classifier", reason: "reads a project file" } }));
  expect(el.querySelector('[data-testid="auto-mode-approval"]')?.textContent).toBe("Allowed by auto mode: reads a project file");
  await render(call({ status: "done", denial: undefined, approval: { by: "classifier" } }));
  expect(el.querySelector('[data-testid="auto-mode-approval"]')?.textContent).toBe("Allowed by auto mode");
  await render(call({ approval: { by: "classifier", reason: "x" } }));
  expect(el.querySelector('[data-testid="auto-mode-approval"]')).toBeNull();
  expect(el.querySelector('[data-testid="auto-mode-denial"]')?.textContent).toBe("Denied by auto mode: [Git Destructive]");
  expect(button()).toBeNull();
});
