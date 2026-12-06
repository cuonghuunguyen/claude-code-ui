// @module-tag user-visible
// Ported from packages/web/src/signal-pane.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, collapse, createRoot, settle } from "@/lib/test-root.svelte.ts";
import type { Part } from "@claude-ui/protocol";
import { afterEach, expect, it } from "vitest";
import SessionPane from "@/transcript/session-pane.svelte";
import { saveSignalOnly } from "@web/signal.ts";
import { signalOnly } from "@/lib/runes/signal.svelte.ts";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";

const noop = () => {};
const call = (id: string, tool: string, status: "running" | "done" | "error" = "done"): Part => ({ type: "tool_call", id, toolUseId: id, tool, input: { command: "ls", file_path: "/p/a.ts" }, status });
const text = (id: string): Part => ({ type: "assistant_text", id, text: `answer ${id}`, streaming: false });
const permission = (toolUseId: string): Part => ({ type: "permission_request", id: `p-${toolUseId}`, requestId: `p-${toolUseId}`, toolUseId, tool: "Bash", input: { command: "rm x" }, suggestions: [], settled: false });
const view = (parts: Part[]): SessionView => parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s1", seq: i + 1, part }), emptySession());

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
let stopSetting: (() => void) | undefined;
let setting: ReturnType<typeof signalOnly> | undefined;
afterEach(async () => {
  await act(() => root.render(null));
  stopSetting?.();
  stopSetting = setting = undefined;
});

/** Reads the browser-wide setting like App does. */
const render = (v: SessionView) => {
  if (!setting) stopSetting = $effect.root(() => void (setting = signalOnly()));
  return act(async () =>
    root.render(SessionPane, {
      scrollKey: 0, onInserted: noop, connected: true, session: { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: [] }, view: v, models: [], onModel: noop, onMode: noop, onEffort: noop, onUpload: async () => "", onPrompt: async () => {}, onSearch: async () => [], onInterrupt: noop, onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }), onRewind: async () => {}, onRespond: noop, onAnswer: noop,
      get signalOnly() {
        return setting!.current;
      },
    }),
  );
};
const parts = [call("e1", "Edit"), call("e2", "Edit"), text("t1"), call("b1", "Bash", "error"), call("e3", "Edit")];
const folds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="signal-fold"]')];
const cards = () => el.querySelectorAll('[data-testid="tool-card"]');

it("with the setting on, tool runs fold into one line each, keeping text and errors, and clicking a fold shows its cards in place", async () => {
  localStorage.clear();
  await render(view(parts));
  expect(folds()).toHaveLength(0);
  expect(cards()).toHaveLength(4);
  await saveSignalOnly(true); await settle();
  expect(folds().map((f) => collapse(f.textContent))).toEqual(["2 tool calls · Edit 2", "1 tool call · Edit 1"]);
  // The error card and Claude's text stay expanded.
  expect(cards()).toHaveLength(1);
  expect(el.textContent).toContain("answer t1");
  folds()[0]!.querySelector("button")!.click(); await settle();
  expect(folds()[0]!.querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
  expect(cards()).toHaveLength(3);
  await saveSignalOnly(false); await settle();
  expect(folds()).toHaveLength(0);
});

it("applies to every session and survives a reload", async () => {
  localStorage.clear();
  saveSignalOnly(true);
  await render(view(parts));
  expect(folds()).toHaveLength(2);
  root.render(null); await settle();
  await render(view([call("x", "Read")]));
  expect(folds()).toHaveLength(1);
  saveSignalOnly(false);
});

it("a call waiting for a permission answer stays expanded in Signal only", async () => {
  localStorage.clear();
  saveSignalOnly(true);
  await render(view([call("x1", "Edit"), call("b2", "Bash", "running"), permission("b2")]));
  expect(folds().map((f) => collapse(f.textContent))).toEqual(["1 tool call · Edit 1"]);
  expect(cards()).toHaveLength(1);
  saveSignalOnly(false);
});
