// @module-tag user-visible
// Ported from packages/web/src/status-bar.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { GitStatus, Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import StatusBar from "./status-bar.svelte";
import { backgroundShells, backgroundTasks, foregroundShells, tokens, totals } from "@web/status-totals.ts";

function view(...parts: Part[]): SessionView {
  return parts.reduce((v, part, i) => applyEvent(v, { type: "event", sessionId: "s", seq: i + 1, part }), emptySession());
}
const result = (id: string, inputTokens: number, outputTokens: number, cacheReadTokens: number, cacheCreationTokens = 0): Part => ({
  type: "turn_result",
  id,
  durationMs: 1,
  isError: false,
  usage: { inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens },
});
const bash = (id: string, input: object, status: "running" | "done", shell?: "foreground" | "background"): Part => ({ type: "tool_call", id, toolUseId: id, tool: "Bash", input, status, shell });

it("formats tokens with k and M", () => {
  expect([453, 1000, 241_100, 54_400_000, 1_000_000].map(tokens)).toEqual(["453", "1.0k", "241.1k", "54.4M", "1.0M"]);
});

it("also keeps uncached input, cache writes and the known cost for the context breakdown (OpenCode Context tab)", () => {
  const paid = (id: string, costUsd?: number): Part => ({ ...(result(id, 100, 20, 1000, 50) as Extract<Part, { type: "turn_result" }>), costUsd });
  expect(totals(view(paid("r1", 0.1), paid("r2", 0.025)))).toEqual({ input: 300, output: 40, cached: 2000, uncached: 200, cacheWrite: 100, cost: 0.125 });
  // No turn with a known cost (restored after a daemon restart): no cost.
  expect(totals(view(paid("r1")))!.cost).toBeUndefined();
  expect(totals(view(paid("r1")))!.costPartial).toBeUndefined();
  // Some turns without a cost: the sum is marked partial.
  expect(totals(view(paid("r1", 0.1), paid("r2")))).toMatchObject({ cost: 0.1, costPartial: true });
});

it("backgroundShells counts moved Bash calls; foregroundShells lists running foreground tasks only", () => {
  const v = view(
    bash("a", { command: "npm run dev", run_in_background: true }, "running"),
    bash("b", { command: "ls", run_in_background: true }, "done"),
    bash("m", { command: "sleep 60" }, "running", "background"),
    bash("f", { command: "sleep 60" }, "running", "foreground"),
    bash("g", { command: "sleep 60" }, "done", "foreground"),
    bash("c", { command: "sleep 5" }, "running"),
  );
  expect(backgroundShells(v).map((c) => c.id)).toEqual(["a", "m"]);
  expect(foregroundShells(v).map((c) => c.id)).toEqual(["f"]);
});

it("foregroundShells also lists a running foreground inline task (GH-1075 move to background), not a background one", () => {
  const inline = (id: string, status: "running" | "done", input: object = { prompt: "p" }): Part => ({ type: "tool_call", id, toolUseId: id, tool: "mcp__claude-ui__inline_task", input, status });
  const v = view(inline("i1", "running"), inline("i2", "done"), inline("i3", "running", { prompt: "p", run_in_background: true }), bash("f", { command: "sleep 60" }, "running", "foreground"));
  expect(foregroundShells(v).map((c) => c.id)).toEqual(["i1", "f"]);
  // An engine that cannot move an inline task (OpenCode): not listed.
  expect(foregroundShells(v, false).map((c) => c.id)).toEqual(["f"]);
});

let unmount = () => {};
afterEach(() => unmount());

type Props = ComponentProps<typeof StatusBar>;
async function render(p: Partial<Props>) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const props: Props = { view: view(), ...p };
  root.render(StatusBar, { ...props }); await settle();
  unmount = () => (root.unmount(), el.remove());
  const text = () => [...el.querySelectorAll("[data-field]")].map((f) => `${f.getAttribute("data-field")}=${f.textContent}`);
  return { el, text, rerender: (n: Partial<Props>) => act(async () => root.render(StatusBar, { ...props, ...n })) };
}

it("totals add aux turn results of the unloaded region", () => {
  const v = { ...view(result("r2", 10, 5, 2000)), older: { before: "u2", pos: 9 }, aux: [{ part: result("r1", 100, 20, 1000, 50), pos: 3 }] };
  expect(totals(v)).toMatchObject({ input: 160, output: 25, cached: 3000 });
});

// GH-166: below sm the status line is one row: branch, diff, shells. In / Out / Cached are in the context ring's breakdown.
const phone = (on: boolean) => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("40rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  return () => void (window.matchMedia = mm);
};
async function mountBar(v: SessionView, git?: () => Promise<GitStatus | null>) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(StatusBar, { view: v, git: git }); await settle();
  await act(async () => {});
  return { el, done: () => (root.unmount(), el.remove()) };
}
const fields = (el: HTMLElement) => [...el.querySelectorAll("[data-field]")].map((f) => (f as HTMLElement).dataset.field);
const GIT: GitStatus = { branch: "main", added: 3, removed: 1 };

it("GH-166: phone: one non-wrapping row of branch, diff and shells, without In / Out / Cached", async () => {
  const back = phone(true);
  try {
    const v = view(result("r1", 100, 20, 1000), bash("a", { command: "npm run dev", run_in_background: true }, "running"));
    const { el, done } = await mountBar(v, async () => GIT);
    expect(fields(el)).toEqual(["branch", "diff", "shells"]);
    expect(el.querySelector('[data-testid="status-bar"]')!.className).toContain("max-sm:flex-nowrap");
    done();
    // Token totals alone: nothing else to show, so no row at all.
    const bare = await mountBar(view(result("r1", 100, 20, 1000)));
    expect(bare.el.querySelector('[data-testid="status-bar"]')).toBeNull();
    bare.done();
  } finally {
    back();
  }
});

it("N shells counts a ! command moved to the background; foregroundShells lists a running ! command (GH-485)", async () => {
  const b = (id: string, shell?: "background"): Part => ({ type: "bash", id, command: "sleep 9", stdout: "", stderr: "", status: "running", ...(shell && { shell }) });
  expect(backgroundShells(view(b("m", "background"), b("f"))).map((c) => c.id)).toEqual(["m"]);
  expect(foregroundShells(view(b("m", "background"), b("f"))).map((c) => c.id)).toEqual(["f"]);
  const { text } = await render({ view: view(b("m", "background")), git: async () => null });
  expect(text()).toContain("shells=1 shell");
});

it("N tasks counts running shells and running background inline runs; a status phrase announces the count (GH-1075)", async () => {
  const inline = (id: string, status: "running" | "done", out?: object): Part[] => [
    { type: "tool_call", id, toolUseId: id, tool: "mcp__claude-ui__inline_task", input: { prompt: "x", run_in_background: true }, status } as Part,
    ...(out ? [{ type: "tool_result", id: `${id}:result`, toolUseId: id, output: JSON.stringify({ background: true, text: "", filesChanged: [], ...out }), isError: false } as Part] : []),
  ];
  const v = view(bash("m", { command: "sleep 60" }, "running", "background"), ...inline("a", "done", { status: "running" }), ...inline("b", "done", { status: "done" }), ...inline("c", "running"));
  expect(backgroundTasks(v)).toBe(3);
  const { el, text, rerender } = await render({ view: v, git: async () => null, onShells: () => {} });
  expect(text()).toContain("shells=3 tasks");
  const status = el.querySelector('[role="status"]')!;
  expect(status.getAttribute("aria-atomic")).toBe("true");
  expect(status.textContent).toBe("3 background tasks running");
  expect(document.getElementById(el.querySelector('[data-field="shells"]')!.getAttribute("aria-describedby")!)?.textContent).toBe("Background tasks, show list");
  // Only shells run: the field keeps its shell wording.
  await rerender({ view: view(bash("m", { command: "sleep 60" }, "running", "background")) });
  expect(text()).toContain("shells=1 shell");
  expect(el.querySelector('[role="status"]')).toBeNull();
});
