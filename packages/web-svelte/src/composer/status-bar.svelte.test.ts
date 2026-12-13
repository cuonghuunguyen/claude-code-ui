// @module-tag user-visible
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { GitStatus, Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import StatusBar from "./status-bar.svelte";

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

let cleanup = () => {};
afterEach(() => cleanup());

async function render(p: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement("div"));
  const props = $state({ view: view(), ...p });
  const app = mount(StatusBar, { target, props: props as never });
  cleanup = () => (unmount(app), target.remove());
  await tick();
  await tick();
  const text = () => [...target.querySelectorAll("[data-field]")].map((f) => `${f.getAttribute("data-field")}=${f.textContent}`);
  return {
    el: target,
    text,
    rerender: async (n: Record<string, unknown>) => {
      Object.assign(props, n);
      await tick();
      await tick();
    },
  };
}

it("shows only branch, diff, In/Out/Cached and shells: no model, ctx, mode or plan field", async () => {
  const v = view(result("r1", 241_000, 453, 54_400_000, 100), bash("a", { command: "npm run dev", run_in_background: true }, "running"));
  const git: GitStatus = { branch: "main", added: 3, removed: 1 };
  const { text } = await render({ view: v, git: async () => git });
  expect(text()).toEqual(["branch=main", "diff=(+3,-1)", "in=In: 241.1k", "out=Out: 453", "cached=Cached: 54.4M", "shells=1 shell"]);
});

it("takes no row when no field has data (no git repo, no turn, no shells)", async () => {
  const { el } = await render({ git: async () => null });
  expect(el.querySelector('[data-testid="status-bar"]')).toBeNull();
});

it("shows the daemon's line counts as they are: a status with no added or removed lines reads (+0,-0)", async () => {
  const { text } = await render({ git: async (): Promise<GitStatus> => ({ branch: "main", added: 0, removed: 0 }) });
  expect(text()).toContain("diff=(+0,-0)");
});

it("refreshes git after each turn", async () => {
  const git = vi.fn(async (): Promise<GitStatus> => ({ branch: "main", added: git.mock.calls.length, removed: 0 }));
  const { text, rerender } = await render({ git, view: { ...view(), state: "running" } });
  expect(text()).toContain("diff=(+1,-0)");
  await rerender({ git, view: { ...view(), state: "idle" } });
  expect(text()).toContain("diff=(+2,-0)");
});

it("a new git function with the same state does not refetch (streaming re-renders)", async () => {
  const git = vi.fn(async (): Promise<GitStatus> => ({ branch: "main", added: 1, removed: 0 }));
  const { rerender } = await render({ git });
  await rerender({ git: async () => ({ branch: "main", added: 1, removed: 0 }) });
  expect(git).toHaveBeenCalledTimes(1);
});

it("click on shells calls onShells (no popover); the trigger keeps the visible text as accessible name (WCAG 2.5.3) and is at least 24px high (WCAG 2.5.8)", async () => {
  const v = view(bash("a", { command: "npm run dev", description: "Start dev server", run_in_background: true }, "running"));
  const onShells = vi.fn();
  const { el } = await render({ view: v, onShells });
  const triggers = [...el.querySelectorAll<HTMLElement>("button")];
  expect(triggers.length).toBe(1);
  expect(triggers[0]!.className).toContain("min-h-6");
  expect(triggers[0]!.hasAttribute("aria-label")).toBe(false);
  const t = el.querySelector('[data-field="shells"]')!;
  expect(document.getElementById(t.getAttribute("aria-describedby")!)?.textContent).toBe("Background shells, show list");
  flushSync(() => (t as HTMLElement).click());
  expect(onShells).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-testid="shells"]')).toBeNull();
});

// Below sm the status line is one row: branch, diff, shells. In / Out / Cached are in the context ring's breakdown.
const phone = (on: boolean) => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("40rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  return () => void (window.matchMedia = mm);
};
const fields = (el: HTMLElement) => [...el.querySelectorAll("[data-field]")].map((f) => (f as HTMLElement).dataset.field);
const GIT: GitStatus = { branch: "main", added: 3, removed: 1 };

it("phone: one non-wrapping row of branch, diff and shells, without In / Out / Cached", async () => {
  const back = phone(true);
  try {
    const v = view(result("r1", 100, 20, 1000), bash("a", { command: "npm run dev", run_in_background: true }, "running"));
    const { el } = await render({ view: v, git: async () => GIT });
    expect(fields(el)).toEqual(["branch", "diff", "shells"]);
    expect(el.querySelector('[data-testid="status-bar"]')!.className).toContain("max-sm:flex-nowrap");
    cleanup();
    // Token totals alone: nothing else to show, so no row at all.
    const bare = await render({ view: view(result("r1", 100, 20, 1000)) });
    expect(bare.el.querySelector('[data-testid="status-bar"]')).toBeNull();
  } finally {
    back();
  }
});

it("N shells counts a ! command moved to the background", async () => {
  const b = (id: string, shell?: "background"): Part => ({ type: "bash", id, command: "sleep 9", stdout: "", stderr: "", status: "running", ...(shell && { shell }) });
  const { text } = await render({ view: view(b("m", "background")), git: async () => null });
  expect(text()).toContain("shells=1 shell");
});

it("shows an addon status field with the text, and nothing else is needed for the row to show", async () => {
  const { el } = await render({ addonStatus: { example: "ready" } });
  expect(el.querySelector('[data-field="addon-example"]')!.textContent).toBe("ready");
  expect(el.querySelector('[data-testid="addon-status-example"]')!.getAttribute("title")).toBe("example: ready");
});

it("N tasks counts running shells and running background inline runs; a status phrase announces the count", async () => {
  const inline = (id: string, status: "running" | "done", out?: object): Part[] => [
    { type: "tool_call", id, toolUseId: id, tool: "mcp__claude-ui__inline_task", input: { prompt: "x", run_in_background: true }, status } as Part,
    ...(out ? [{ type: "tool_result", id: `${id}:result`, toolUseId: id, output: JSON.stringify({ background: true, text: "", filesChanged: [], ...out }), isError: false } as Part] : []),
  ];
  const v = view(bash("m", { command: "sleep 60" }, "running", "background"), ...inline("a", "done", { status: "running" }), ...inline("b", "done", { status: "done" }), ...inline("c", "running"));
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
