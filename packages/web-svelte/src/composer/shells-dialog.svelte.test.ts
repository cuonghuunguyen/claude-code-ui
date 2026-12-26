// @module-tag user-visible
import { mount, unmount } from "svelte";
import type { Part, ShellOutputResult } from "@claude-ui/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import ShellsDialog from "./shells-dialog.svelte";
import { click, q, settle } from "./dialog-test-utils.ts";

const bash = (id: string, input: object, status: "running" | "done" | "error" | "stopped", extra: object = {}): Part =>
  ({ type: "tool_call", id, toolUseId: id, tool: "Bash", input, status, shell: "background", ...extra }) as Part;
const view = (...parts: Part[]): SessionView => parts.reduce((v, part, i) => applyEvent(v, { type: "event", sessionId: "s", seq: i + 1, part }), emptySession());
const trim = (s: string | null | undefined) => (s ?? "").trim();

let app: ReturnType<typeof mount> | undefined;
const unmountApp = () => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
};
beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
afterEach(() => {
  unmountApp();
  vi.useRealTimers();
});

const holder = $state.raw<{ view: SessionView | undefined }>({ view: undefined });

async function render(v: SessionView | undefined, p: { output?: (id: string) => Promise<ShellOutputResult>; kill?: (id: string) => Promise<unknown>; stopRun?: (id: string) => Promise<unknown>; showRun?: (id: string) => void; engine?: "claude" | "opencode" | "codex" } = {}) {
  const output = p.output ?? (async () => ({ output: "", truncated: false }));
  const kill = p.kill ?? (async () => ({}));
  const state = $state({ view: v });
  state.view = v;
  app = mount(ShellsDialog, {
    target: document.body,
    props: {
      open: true,
      output,
      kill,
      stopRun: p.stopRun,
      showRun: p.showRun,
      engine: p.engine,
      onClose: () => {},
      get view() {
        return state.view;
      },
    },
  });
  await settle();
  return {
    draw: async (next: SessionView | undefined) => {
      state.view = next;
      await settle();
    },
  };
}

it("lists each shell with command, description, status, exit code and run time; empty state without shells", async () => {
  const v = view(
    bash("a", { command: "npm run dev", description: "Start dev server" }, "running", { startedAt: Date.now() - 65_000 }),
    bash("b", { command: "sh -c 'exit 3'" }, "error", { startedAt: 1000, endedAt: 6000, exitCode: 3 }),
    bash("c", { command: "ping localhost" }, "stopped"),
    bash("d", { command: "echo hi" }, "done", { startedAt: 1000, endedAt: 2000, exitCode: 0 }),
  );
  await render(v);
  const rows = [...document.querySelectorAll('[data-testid="shell-row"]')];
  expect(rows.map((r) => r.getAttribute("data-status"))).toEqual(["running", "done", "stopped", "error"]);
  expect(rows[0]!.textContent).toContain("Start dev server");
  expect(rows[0]!.textContent).toContain("npm run dev");
  expect(rows[0]!.textContent).toContain("Running");
  expect(rows[0]!.textContent).toContain("1m 05s");
  expect(rows[1]!.textContent).toContain("Completed · exit 0");
  expect(rows[2]!.textContent).toContain("Killed");
  expect(rows[3]!.textContent).toContain("Failed · exit 3");
  expect(rows[3]!.textContent).toContain("5s");
  expect(q("shells-empty")).toBeNull();
  unmountApp();
  await render(view());
  expect(trim(q("shells-empty")?.textContent)).toBe("No background tasks in this session.");
});

it("opening a shell shows its output with the Bash card rendering and polls while it runs; one final read when it ends", async () => {
  const running = view(bash("a", { command: "ping localhost" }, "running", { startedAt: 1000 }));
  let n = 0;
  const output = vi.fn(async () => ({ output: `line ${++n}\n`, truncated: false }));
  const { draw } = await render(running, { output });
  await click(q("shell-row"));
  expect(q("shell-output")?.textContent).toContain("$ ping localhost");
  expect(q("shell-output")?.textContent).toContain("line 1");
  expect(q("shell-meta")?.textContent).toContain("Running");
  const first = output.mock.calls.length;
  vi.advanceTimersByTime(1000);
  await settle();
  expect(output.mock.calls.length).toBe(first + 1);
  expect(q("shell-output")?.textContent).toContain("line 2");
  await draw(view(bash("a", { command: "ping localhost" }, "done", { startedAt: 1000, endedAt: 5000, exitCode: 0 })));
  const ended = output.mock.calls.length;
  expect(ended).toBe(first + 2);
  expect(q("shell-meta")?.textContent).toContain("Completed · exit code 0");
  vi.advanceTimersByTime(3000);
  await settle();
  expect(output.mock.calls.length).toBe(ended);
});

it("Kill asks first, then sends the call's toolUseId; a failed kill shows its error", async () => {
  const kill = vi.fn(async () => {
    throw new Error("stop failed");
  });
  await render(view(bash("a", { command: "ping localhost" }, "running")), { kill });
  await click(q("shell-row"));
  await click(q("shell-kill"));
  expect(q("shell-kill-dialog")).not.toBeNull();
  await click(q("shell-kill-cancel"));
  expect(kill).not.toHaveBeenCalled();
  await click(q("shell-kill"));
  await click(q("shell-kill-confirm"));
  expect(kill).toHaveBeenCalledWith("a");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not kill: stop failed");
  expect(trim(q("shell-kill")?.textContent)).toBe("Kill");
  expect(q("shell-told")).toBeNull();
});

it.each([[undefined, "Claude"], ["codex", "Codex"]] as const)("Kill says that the session's engine (%s) is told", async (engine, name) => {
  const kill = vi.fn(async () => ({}));
  const { draw } = await render(view(bash("a", { command: "ping localhost" }, "running")), { kill, engine });
  await click(q("shell-row"));
  await click(q("shell-kill"));
  expect(q("shell-kill-dialog")?.textContent).toContain(`${name} gets notified.`);
  await click(q("shell-kill-confirm"));
  expect(kill).toHaveBeenCalledWith("a");
  expect(q("shell-told")).toBeNull();
  await draw(view(bash("a", { command: "ping localhost" }, "stopped")));
  expect(trim(q("shell-told")?.textContent)).toBe(`${name} will be told on your next message.`);
});

it("a finished shell has no Kill button; output not available shows an error", async () => {
  const output = async () => {
    throw new Error("Output is not available");
  };
  await render(view(bash("a", { command: "echo hi" }, "done", { exitCode: 0 })), { output });
  await click(q("shell-row"));
  expect(q("shell-kill")).toBeNull();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Output not available: Output is not available");
  expect(q("shell-output")).toBeNull();
});

it("a ! shell shows the card's output without a request; Kill sends its part id", async () => {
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

it("a shell whose output was cut shows the truncation note above the kept last lines", async () => {
  const output = async () => ({ output: "39999\n40000\n", truncated: true });
  await render(view(bash("a", { command: "seq 1 40000" }, "running", { startedAt: 1000 })), { output });
  await click(q("shell-row"));
  expect(q("shell-output")?.textContent).toContain("Showing the last 30,000 characters.");
  expect(q("shell-output")?.textContent).toContain("40000");
});

const TOOL = "mcp__claude-ui__inline_task";
const inline = (id: string, prompt: string, status: "running" | "done" | "error", out?: object): Part[] => [
  { type: "tool_call", id, toolUseId: id, tool: TOOL, input: { prompt, ...(out ? {} : { run_in_background: true }) }, status } as Part,
  ...(out ? [{ type: "tool_result", id: `${id}:result`, toolUseId: id, output: JSON.stringify({ background: true, text: "", filesChanged: [], ...out }), isError: false } as Part] : []),
];

it("lists background inline runs in an Inline tasks section after the shells: running first, status, meta and run time; a foreground run is not listed", async () => {
  const tokens = { input: 1000, output: 200, cacheRead: 800, cacheWrite: 0 };
  const v = view(
    bash("sh", { command: "npm run dev" }, "running"),
    ...inline("a", "Run the full suite\nsecond line", "done", { status: "done", model: "haiku", turns: 3, tokens, durationMs: 65_000 }),
    ...inline("b", "Build the app", "done", { status: "running" }),
    ...inline("c", "Start of a run", "running"),
    ...inline("d", "Limit run", "done", { status: "limit", limit: "turns" }),
    ...inline("e", "Stopped run", "done", { status: "stopped" }),
    { type: "tool_call", id: "f", toolUseId: "f", tool: TOOL, input: { prompt: "Foreground" }, status: "done" } as Part,
    { type: "tool_result", id: "f:result", toolUseId: "f", output: JSON.stringify({ status: "done", text: "x", filesChanged: [] }), isError: false } as Part,
  );
  await render(v);
  expect(document.querySelectorAll('[data-testid="shell-row"]')).toHaveLength(1);
  const rows = [...document.querySelectorAll('[data-testid="inline-row"]')];
  expect(rows.map((r) => r.getAttribute("data-status"))).toEqual(["running", "running", "stopped", "limit", "done"]);
  expect(rows.map((r) => trim(r.querySelector("[data-testid='inline-title']")!.textContent))).toEqual(["Start of a run", "Build the app", "Stopped run", "Limit run", "Run the full suite"]);
  const done = rows[4]!.textContent!;
  expect(done).toContain("Completed");
  expect(done).toContain("haiku · 3 turns · 2.0k tokens");
  expect(done).toContain("1m 05s");
  expect(done).not.toContain("second line");
  expect(rows[3]!.textContent).toContain("Limit");
  expect(rows[2]!.textContent).toContain("Stopped");
  expect(q("shells-empty")).toBeNull();
});

it("shows the Inline tasks section alone, and the empty state only when no shell and no inline run", async () => {
  await render(view(...inline("a", "Only inline", "running")));
  expect(document.querySelectorAll('[data-testid="shell-row"]')).toHaveLength(0);
  expect(document.querySelectorAll('[data-testid="inline-row"]')).toHaveLength(1);
  expect(q("shells-empty")).toBeNull();
});

it.each([
  [undefined, "Claude"],
  ["opencode", "OpenCode"],
] as const)("a row click shows the run's card; Stop on a running run asks first, then stops by call id and says the engine (%s) will be told", async (engine, name) => {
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
  expect(trim(q("inline-told")?.textContent)).toBe(`${name} will be told on your next message.`);
});

it("a failed stop shows its error", async () => {
  const stopRun = vi.fn(async () => {
    throw new Error("gone");
  });
  await render(view(...inline("a", "Build the app", "done", { status: "running" })), { stopRun });
  await click(q("inline-stop"));
  await click(q("inline-stop-confirm"));
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not stop: gone");
});
