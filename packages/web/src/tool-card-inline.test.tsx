// @module-tag user-visible
// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ToolCall } from "./store.ts";
import { StopRunContext } from "./run-card.tsx";
import { ToolCard } from "./tool-card.tsx";
import { BackgroundShellContext, InlineMoveContext, SessionEngineContext } from "./viewer-react.ts";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(() => root.render(<></>)));
// The expand state outlives a remount (useExpanded): one id per test.
let n = 0;
beforeEach(() => n++);

const TOOL = "mcp__claude-ui__inline_task";
const call = (status: ToolCall["status"], input: unknown = { prompt: "Find callers of foo\nsecond line", maxTurns: 10 }): ToolCall => ({ type: "tool_call", id: `toolu_${n}`, toolUseId: `toolu_${n}`, tool: TOOL, input, status });
const result = (output: unknown, isError = false) => ({ type: "tool_result" as const, id: `toolu_${n}:result`, toolUseId: `toolu_${n}`, output, isError });
const json = (over: object = {}) => JSON.stringify({ status: "done", text: "foo is called by **bar**", model: "claude-haiku-4-5", turns: 3, tokens: { input: 1000, output: 200, cacheRead: 800, cacheWrite: 0 }, filesChanged: ["src/a.ts"], durationMs: 900, ...over });
const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (node: Element | null) => act(async () => (node as HTMLElement).click());
const steps = <div data-testid="step">Grep foo</div>;

it("the inline_task tool renders the run card, not the plain tool card", async () => {
  await act(async () => root.render(<ToolCard call={call("running")} />));
  expect(q("run-card")).not.toBeNull();
  expect(q("tool-card")).toBeNull();
  expect(q("run-card")!.textContent).toContain("Inline task");
  expect(q("run-card")!.textContent).toContain("Find callers of foo");
  expect(q("run-card")!.textContent).not.toContain("second line");
  expect(q("run-card")!.getAttribute("data-status")).toBe("running");
});

it("other claude-ui tools keep the plain tool card", async () => {
  await act(async () => root.render(<ToolCard call={{ ...call("done"), tool: "mcp__claude-ui__terminal_list" }} />));
  expect(q("run-card")).toBeNull();
  expect(q("tool-card")).not.toBeNull();
});

it("live: shows the model of the input; no tokens or turns yet", async () => {
  await act(async () => root.render(<ToolCard call={call("running", { prompt: "x", model: "sonnet" })} />));
  expect(q("run-meta")!.textContent).toBe("sonnet");
});

it("done: meta from the result (model, turns of max, tokens); body shows the markdown result and the files", async () => {
  await act(async () => root.render(<ToolCard call={call("done")} result={result(json())} run={{ steps, stepCount: 1, hasParts: true }} />));
  expect(q("run-meta")!.textContent).toBe("claude-haiku-4-5 · 3/10 turns · 2.0k tokens");
  await click(q("run-card")!.querySelector("button"));
  expect(q("run-result")!.textContent).toContain("foo is called by");
  expect(q("run-files")!.textContent).toContain("src/a.ts");
  expect(q("run-steps-toggle")!.textContent).toContain("1 step");
  expect(q("step")).toBeNull();
  await click(q("run-steps-toggle"));
  expect(q("step")!.textContent).toBe("Grep foo");
});

it("a run that hit a limit shows a note about the partial result", async () => {
  await act(async () => root.render(<ToolCard call={call("done")} result={result(json({ status: "limit", limit: "turns" }))} awaiting />));
  expect(q("run-note")!.textContent).toBe("Stopped at the turn limit. The result is partial.");
  expect(q("run-card")!.getAttribute("data-status")).toBe("done");
});

it("a stopped run shows status stopped; an errored run shows its error", async () => {
  await act(async () => root.render(<ToolCard call={call("done")} result={result(json({ status: "stopped" }))} awaiting />));
  expect(q("run-card")!.getAttribute("data-status")).toBe("stopped");
  expect(q("run-note")!.textContent).toBe("Stopped. The result is partial.");
  await act(async () => root.render(<ToolCard call={call("done")} result={result(json({ status: "error", error: "CLI exited" }))} awaiting />));
  expect(q("run-card")!.getAttribute("data-status")).toBe("error");
  expect(q("run-note")!.textContent).toBe("The run failed: CLI exited");
});

it("a tool error text (not the result JSON) shows as an alert", async () => {
  await act(async () => root.render(<ToolCard call={call("error")} result={result("Inline task files must be inside the project", true)} awaiting />));
  expect(q("run-error")!.textContent).toContain("Inline task files must be inside the project");
});

it("no Stop button without a stop handler or after the run ended", async () => {
  await act(async () => root.render(<ToolCard call={call("running")} />));
  expect(q("run-stop")).toBeNull();
  await act(async () => root.render(<StopRunContext value={async () => {}}><ToolCard call={call("done")} result={result(json())} /></StopRunContext>));
  expect(q("run-stop")).toBeNull();
});

const placeholder = (over: object = {}) => JSON.stringify({ status: "running", background: true, id: `toolu_${n}`, title: "Find callers of foo", note: "Runs in the background.", ...over });

it("background (GH-1075): the placeholder result keeps the card running with a Background badge; the final result replaces it and the badge stays", async () => {
  await act(async () => root.render(<ToolCard call={call("done")} result={result(placeholder())} />));
  expect(q("run-card")!.getAttribute("data-status")).toBe("running");
  expect(q("run-background")!.textContent).toBe("Background");
  expect(q("run-error")).toBeNull();
  expect(q("run-meta")?.textContent ?? "").not.toContain("NaN");
  await act(async () => root.render(<ToolCard call={call("done")} result={result(json({ background: true }))} />));
  expect(q("run-card")!.getAttribute("data-status")).toBe("done");
  expect(q("run-background")!.textContent).toBe("Background");
  expect(q("run-meta")!.textContent).toBe("claude-haiku-4-5 · 3/10 turns · 2.0k tokens");
});

it.each([
  ["claude", "Claude"],
  ["opencode", "OpenCode"],
] as const)("background: Stop asks first; confirmed, it stops the run and says the session's engine (%s) is told on the next message (GH-1099)", async (engine, name) => {
  const stopped: string[] = [];
  const draw = (res: ReturnType<typeof result>) =>
    act(async () => root.render(<SessionEngineContext value={engine}><StopRunContext value={async (id) => void stopped.push(id)}><ToolCard call={call("done")} result={res} awaiting /></StopRunContext></SessionEngineContext>));
  await draw(result(placeholder()));
  await click(q("run-stop"));
  expect(stopped).toEqual([]);
  expect(document.querySelector('[data-testid="run-stop-dialog"]')?.textContent).toContain(`${name} is told on your next message.`);
  await click(document.querySelector('[data-testid="run-stop-confirm"]'));
  expect(stopped).toEqual([`toolu_${n}`]);
  await draw(result(json({ status: "stopped", background: true })));
  expect(q("run-card")!.getAttribute("data-status")).toBe("stopped");
  expect(q("run-told")!.textContent).toBe(`${name} will be told on your next message.`);
});

it("a foreground Stop does not ask", async () => {
  const stopped: string[] = [];
  await act(async () => root.render(<StopRunContext value={async (id) => void stopped.push(id)}><ToolCard call={call("running")} /></StopRunContext>));
  await click(q("run-stop"));
  expect(stopped).toEqual([`toolu_${n}`]);
});

it("background run that ended with the daemon: Stopped with a note", async () => {
  await act(async () => root.render(<ToolCard call={call("done")} result={result(JSON.stringify({ status: "stopped", background: true, orphan: true, text: "", filesChanged: [] }))} awaiting />));
  expect(q("run-card")!.getAttribute("data-status")).toBe("stopped");
  expect(q("run-note")!.textContent).toBe("The daemon stopped while this ran.");
});

it("background run that a session close or a /clear stopped: the note names the cause", async () => {
  for (const [reason, note] of [["closed", "The session was closed while this ran."], ["cleared", "The conversation was cleared while this ran."]] as const) {
    await act(async () => root.render(<ToolCard call={call("done")} result={result(JSON.stringify({ status: "stopped", background: true, orphan: true, reason, text: "", filesChanged: [] }))} awaiting />));
    expect(q("run-note")!.textContent).toBe(note);
  }
});

it("a restored Stopped background run keeps the Background badge (GH-1075)", async () => {
  await act(async () => root.render(<ToolCard call={call("done")} result={result(JSON.stringify({ status: "stopped", background: true, orphan: true, text: "", filesChanged: [] }))} />));
  expect(q("run-card")!.getAttribute("data-status")).toBe("stopped");
  expect(q("run-background")!.textContent).toBe("Background");
});

it("move to background (GH-1075): a running foreground run has the Run in background button; it moves the call; it is gone once the run is a background run or ended", async () => {
  const moved: string[] = [];
  const card = (c: ToolCall, r?: ReturnType<typeof result>) => (
    <BackgroundShellContext value={async (id) => void moved.push(id)}>
      <InlineMoveContext value>
        <ToolCard call={c} result={r} />
      </InlineMoveContext>
    </BackgroundShellContext>
  );
  await act(async () => root.render(card(call("running"))));
  expect(q("run-in-background")!.getAttribute("aria-label")).toBe("Run in background");
  await click(q("run-in-background"));
  expect(moved).toEqual([`toolu_${n}`]);
  // The placeholder came back: Background badge, no button.
  await act(async () => root.render(card(call("done"), result(placeholder()))));
  expect(q("run-background")).not.toBeNull();
  expect(q("run-in-background")).toBeNull();
  await act(async () => root.render(card(call("done"), result(json()))));
  expect(q("run-in-background")).toBeNull();
});

it("move to background: no button without the move handler, on a pending call, on an engine that cannot move, or for a call started in the background; a failed move shows its error", async () => {
  await act(async () => root.render(<ToolCard call={call("running")} />));
  expect(q("run-in-background")).toBeNull();
  await act(async () =>
    root.render(
      <BackgroundShellContext value={async () => Promise.reject(new Error("no foreground run"))}>
        <ToolCard call={call("pending")} />
      </BackgroundShellContext>,
    ),
  );
  expect(q("run-in-background")).toBeNull();
  // An engine that cannot move (OpenCode), and the call that started in the background (its placeholder is on the way): no button.
  await act(async () =>
    root.render(
      <BackgroundShellContext value={async () => {}}>
        <ToolCard call={call("running")} />
      </BackgroundShellContext>,
    ),
  );
  expect(q("run-in-background")).toBeNull();
  await act(async () =>
    root.render(
      <BackgroundShellContext value={async () => {}}>
        <InlineMoveContext value>
          <ToolCard call={call("running", { prompt: "p", run_in_background: true })} />
        </InlineMoveContext>
      </BackgroundShellContext>,
    ),
  );
  expect(q("run-in-background")).toBeNull();
  await act(async () =>
    root.render(
      <BackgroundShellContext value={async () => Promise.reject(new Error("no foreground run"))}>
        <InlineMoveContext value>
          <ToolCard call={call("running")} />
        </InlineMoveContext>
      </BackgroundShellContext>,
    ),
  );
  await click(q("run-in-background"));
  expect(q("run-in-background-error")!.textContent).toContain("no foreground run");
});
