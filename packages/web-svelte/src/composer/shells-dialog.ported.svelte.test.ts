// @module-tag user-visible
// Ported from packages/web/src/shells-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot } from "@/lib/test-root.svelte.ts";
import type { Part, ShellOutputResult } from "@claude-ui/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ShellsDialog from "./shells-dialog.svelte";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";

const bash = (id: string, input: object, status: "running" | "done" | "error" | "stopped", extra: object = {}): Part =>
  ({ type: "tool_call", id, toolUseId: id, tool: "Bash", input, status, shell: "background", ...extra }) as Part;
const view = (...parts: Part[]): SessionView => parts.reduce((v, part, i) => applyEvent(v, { type: "event", sessionId: "s", seq: i + 1, part }), emptySession());
const q = (t: string) => document.querySelector(`[data-testid="${t}"]`) as HTMLElement | null;
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());

let unmount = () => {};
beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

async function render(v: SessionView | undefined, p: { output?: (id: string) => Promise<ShellOutputResult>; kill?: (id: string) => Promise<unknown>; stopRun?: (id: string) => Promise<unknown>; showRun?: (id: string) => void; engine?: "claude" | "opencode" } = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const output = p.output ?? (async () => ({ output: "", truncated: false }));
  const kill = p.kill ?? (async () => ({}));
  const draw = (view: SessionView | undefined) => act(async () => root.render(ShellsDialog, { open: true, view: view, output: output, kill: kill, stopRun: p.stopRun, showRun: p.showRun, engine: p.engine, onClose: () => {} }));
  await draw(v);
  unmount = () => (root.unmount(), el.remove());
  return { draw };
}

it("a ! shell shows the card's output without a request; Kill sends its part id (GH-485)", async () => {
  const output = vi.fn(async () => ({ output: "x", truncated: false }));
  const kill = vi.fn(async () => ({}));
  const part: Part = { type: "bash", id: "b1", command: "sleep 99", stdout: "tick-1", stderr: "", status: "running", shell: "background" };
  await render(view(part), { output, kill });
  await click(q("shell-row"));
  expect(output).not.toHaveBeenCalled();
  expect(q("shell-output")?.textContent).toContain("tick-1");
  await click(q("shell-kill"));
  await click(q("shell-kill-confirm"));
  expect(kill).toHaveBeenCalledWith("b1");
});

// GH-1075: background inline runs in the same list.
const TOOL = "mcp__claude-ui__inline_task";
const inline = (id: string, prompt: string, status: "running" | "done" | "error", out?: object): Part[] => [
  { type: "tool_call", id, toolUseId: id, tool: TOOL, input: { prompt, ...(out ? {} : { run_in_background: true }) }, status } as Part,
  ...(out ? [{ type: "tool_result", id: `${id}:result`, toolUseId: id, output: JSON.stringify({ background: true, text: "", filesChanged: [], ...out }), isError: false } as Part] : []),
];

it.each([
  [undefined, "Claude"],
  ["opencode", "OpenCode"],
] as const)("a row click shows the run's card; Stop on a running run asks first, then stops by call id and says the engine (%s) will be told (GH-1099)", async (engine, name) => {
  const stopRun = vi.fn(async () => ({}));
  const showRun = vi.fn();
  const { draw } = await render(view(...inline("a", "Build the app", "done", { status: "running" })), { stopRun, showRun, engine });
  await click(q("inline-show"));
  expect(showRun).toHaveBeenCalledWith("a");
  await click(q("inline-stop"));
  expect(q("inline-stop-dialog")?.textContent).toContain(`${name} is told on your next message.`);
  await click(q("inline-stop-cancel"));
  expect(stopRun).not.toHaveBeenCalled();
  await click(q("inline-stop"));
  await click(q("inline-stop-confirm"));
  expect(stopRun).toHaveBeenCalledWith("a");
  await draw(view(...inline("a", "Build the app", "done", { status: "stopped" })));
  expect(q("inline-stop")).toBeNull();
  expect(q("inline-told")?.textContent).toBe(`${name} will be told on your next message.`);
});

