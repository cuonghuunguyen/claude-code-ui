// @module-tag user-visible
// InlineTaskCard (GH-734) reads the call and its result JSON; ForkCard (GH-718) reads a subagent part.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { ToolCall } from "@web/store.ts";
import Host from "./run-card-cards-host.svelte";

let app: Record<string, unknown> | undefined;
let n = 0;
const render = (props: Record<string, unknown>) => {
  if (app) unmount(app);
  app = mount(Host, { target: document.body, props: props as never });
  flushSync();
};
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const call = (over: Partial<ToolCall> = {}): ToolCall => ({ type: "tool_call", id: `ic-${++n}`, toolUseId: `tu-${n}`, tool: "mcp__claude-ui__inline_task", input: { prompt: "Find foo\nmore", model: "haiku" }, status: "running", ...over }) as ToolCall;
const result = (call: ToolCall, out: unknown) => ({ type: "tool_result", id: `r-${n}`, toolUseId: call.toolUseId, output: JSON.stringify(out), isError: false }) as never;
const open = () => {
  document.querySelector<HTMLElement>('[data-testid="run-card"] button')!.click();
  flushSync();
};

it("an inline task shows the first prompt line, the model from the input and Stop through the run context while running", () => {
  const onStop = vi.fn();
  const c = call();
  render({ kind: "inline", inline: { call: c }, onStop });
  expect(q("run-card")!.getAttribute("data-status")).toBe("running");
  expect(q("run-card")!.textContent).toContain("Inline task");
  expect(q("run-card")!.textContent).toContain("Find foo");
  expect(q("run-meta")!.textContent).toBe("haiku");
  q("run-stop")!.click();
  expect(onStop).toHaveBeenCalledWith(c.toolUseId);
});

it("a finished inline task shows its result text, files and the limit note", () => {
  const c = call({ status: "done" });
  render({ kind: "inline", inline: { call: c, result: result(c, { status: "limit", limit: "turns", text: "partial answer", turns: 5, filesChanged: ["a.ts"] }) } });
  open();
  expect(q("run-result")!.textContent).toContain("partial answer");
  expect(q("run-note")!.textContent).toBeTruthy();
  expect(q("run-files")!.textContent).toContain("a.ts");
  expect(q("run-stop")).toBeNull();
});

it("a result that is not the run JSON shows as an error", () => {
  const c = call({ status: "error" });
  render({ kind: "inline", inline: { call: c, result: { type: "tool_result", id: "r", toolUseId: c.toolUseId, output: "boom", isError: true } as never } });
  open();
  expect(q("run-error")!.textContent!.trim()).toBe("boom");
});

it("the steps of an inline task are in the card when it has parts; a restored run without parts says they were not kept", () => {
  const c = call();
  render({ kind: "inline", inline: { call: c, awaiting: true }, steps: 2 });
  expect(q("step")).not.toBeNull();
  const done = call({ status: "done" });
  render({ kind: "inline", inline: { call: done, result: result(done, { status: "done", text: "x" }) }, steps: 0 });
  open();
  expect(q("run-steps-note")).not.toBeNull();
});

it("a fork card shows the description, the elapsed time and the result text once it has ended; Open and Stop work", () => {
  const onOpen = vi.fn();
  const onStop = vi.fn();
  const part = { type: "subagent", id: `f-${++n}`, toolUseId: "t", description: "Fork task", status: "done", startedAt: 1000, endedAt: 66_000, agentType: "fork" };
  render({ kind: "fork", fork: { part, text: "fork result", onOpen }, onStop });
  open();
  expect(q("run-card")!.textContent).toContain("Fork");
  expect(q("run-card")!.textContent).toContain("Fork task");
  expect(q("run-meta")!.textContent).toBe("1m 05s");
  expect(q("run-result")!.textContent).toContain("fork result");
  q("run-open")!.click();
  expect(onOpen).toHaveBeenCalledTimes(1);
  render({ kind: "fork", fork: { part: { ...part, id: `f-${++n}`, status: "running", endedAt: undefined }, text: "hidden while running" }, onStop });
  open();
  expect(q("run-result")).toBeNull();
  q("run-stop")!.click();
  expect(onStop).toHaveBeenCalledWith(`f-${n}`);
});
