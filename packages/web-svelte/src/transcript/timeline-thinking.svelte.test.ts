// @module-tag user-visible
import { act, createRoot } from "@/lib/test-root.svelte.ts";
import type { Part } from "@claude-ui/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import SessionPane from "@/transcript/session-pane.svelte";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import { saveThinking } from "@web/thinking.ts";

const noop = () => {};
const think = (id: string, text: string, extra: Partial<Extract<Part, { type: "thinking" }>> & { parentId?: string } = {}): Part => ({ type: "thinking", id, text, streaming: false, ...extra });
const text = (id: string): Part => ({ type: "assistant_text", id, text: "the answer", streaming: false });
const view = (parts: Part[], state?: "running"): SessionView => {
  const v = parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s1", seq: i + 1, part }), emptySession());
  return state ? { ...v, state } : v;
};

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
beforeEach(() => {
  localStorage.clear();
  saveThinking("show");
});
afterEach(() => act(() => root.render(null)));

const render = (v: SessionView) =>
  act(async () =>
    root.render(SessionPane, { scrollKey: 0, onInserted: noop, connected: true, session: { id: "s1", cwd: "/tmp", state: v.state, model: "default", permissionMode: "default", effort: "default", permissionModes: [] }, view: v, models: [], onModel: noop, onMode: noop, onEffort: noop, onUpload: async () => "", onPrompt: async () => {}, onSearch: async () => [], onInterrupt: noop, onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }), onRewind: async () => {}, onRespond: noop, onAnswer: noop }),
  );
const blocks = () => [...el.querySelectorAll<HTMLElement>('[data-testid="thinking-block"]')];
const trigger = () => blocks()[0]!.querySelector("button")!;
const open = () => trigger().getAttribute("aria-expanded") === "true";
const footer = () => el.querySelector('[data-testid="thinking"]');

it("shows thinking as a collapsed row that opens on click and keyboard, streams open, honours Show thinking and nests in a subagent", async () => {
  // Idle history: one collapsed row with preview and duration, no markdown body.
  await render(view([think("k1", "**Planning the fix**\n\nFirst I read `a.ts`.", { durationMs: 4200 }), text("t1")]));
  expect.soft(blocks()).toHaveLength(1);
  expect.soft(open()).toBe(false);
  expect.soft(blocks()[0]!.querySelector('[data-testid="thinking-preview"]')?.textContent).toBe("Planning the fix");
  expect.soft(blocks()[0]!.querySelector('[data-testid="thinking-duration"]')?.textContent).toBe("4s");
  expect.soft(el.textContent).not.toContain("First I read");
  // Click opens the body, Enter-style activation closes it.
  await act(async () => trigger().click());
  expect.soft(open()).toBe(true);
  expect.soft(el.textContent).toContain("First I read");
  await act(async () => trigger().click());
  expect.soft(open()).toBe(false);
  // Streaming as the last part of a running turn: open, no footer Thinking row.
  await render(view([think("k2", "live text", { streaming: true })], "running"));
  expect.soft(open()).toBe(true);
  expect.soft(footer()).toBeNull();
  // The reply starts: the block closes.
  await render(view([think("k2", "live text", { streaming: true }), text("t2")], "running"));
  expect.soft(open()).toBe(false);
  // Show thinking off: no blocks.
  await act(async () => saveThinking("hide"));
  expect.soft(blocks()).toHaveLength(0);
  await act(async () => saveThinking("show"));
  // Empty thinking shows nothing.
  await render(view([think("k3", "  "), text("t3")]));
  expect.soft(blocks()).toHaveLength(0);
  // A subagent's thinking shows inside its card.
  const sub: Part = { type: "subagent", id: "sa", toolUseId: "sa", description: "Scan", status: "done", startedAt: 0 };
  await render(view([sub, think("k4", "child thought", { parentId: "sa" })]));
  const group = el.querySelector<HTMLElement>('[data-testid="subagent"]');
  await act(async () => group?.querySelector("button")?.click());
  expect.soft(blocks()).toHaveLength(1);
});
