// @module-tag user-visible
// @vitest-environment jsdom
// Discussion mode wiring in the App: Discuss on another reply asks to end the active Discussion first (End and start).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";

Element.prototype.scrollIntoView ??= () => {};
window.matchMedia = ((query: string) => ({
  matches: /min-width: (\d+)px/.test(query) ? 1440 >= +/min-width: (\d+)px/.exec(query)![1]! : false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

const A = "11111111-2222-3333-4444-555555555555";
const B = "66666666-7777-8888-9999-000000000000";
const item = (id: string, cwd: string): SessionListItem => ({ id, cwd, state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: id === A ? "Alpha" : "Beta", lastActivity: 0, archived: false, transcript: true });
const sessions = [item(A, "/p/a")];
const sent: { type: string; sessionId?: string; cwd?: string }[] = [];
let emit: (e: unknown) => void = () => {};
vi.mock("./client.ts", async (orig) => ({
  ...(await orig<typeof import("./client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onOpen?: () => void; onStatus?: (s: string) => void }) => {
    emit = (e) => opts.onEvents([e]);
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    const reply = (m: { type: string; sessionId?: string }) =>
      m.type === "session.list"
        ? { sessions, projects: ["/p/a", "/p/b"] }
        : m.type === "session.subscribe"
          ? { logEpoch: "e1", session: sessions.find((s) => s.id === m.sessionId) }
          : m.type === "models.list"
            ? { models: [] }
            : m.type === "mcp.list"
              ? { servers: [] }
              : m.type === "fs.list"
                ? { entries: [] }
                : {};
    return { request: async (m: { type: string }) => (sent.push(m), reply(m)), onFsChanged: () => () => {}, onTerminal: () => () => {}, close() {} };
  },
}));
const { App } = await import("./App.tsx");
const { resetDiscussions, setDiscussions } = await import("./discussions.ts");

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  localStorage.setItem("claude-ui.tabs", JSON.stringify([A]));
  location.hash = `#${A}`;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  sent.length = 0;
  await act(async () => root.render(<App />));
  await act(async () => {});
  // A finished turn with two replies' worth of parts: the turn-end reply is m2:0.
  const parts = [
    { type: "user_text", id: "u1", text: "go", images: [] },
    { type: "assistant_text", id: "m2:0", text: "The final reply", streaming: false },
    { type: "turn_result", id: "r1", durationMs: 1000, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 }, isError: false },
  ];
  await act(async () => emit({ type: "event", sessionId: A, seq: 1, part: { type: "session_state", id: "session_state", state: "idle" } }));
  for (const [i, part] of parts.entries()) await act(async () => emit({ type: "event", sessionId: A, seq: i + 2, part }));
});
afterEach(() => (act(() => root.unmount()), el.remove(), localStorage.clear(), resetDiscussions()));

const discuss = () => el.querySelector<HTMLElement>("[data-discuss-button]");

it("Discuss on a reply while another reply has the active Discussion asks first; End and start ends it, then opens the draft", async () => {
  setDiscussions({ byOwner: { [A]: [{ id: "d1", partId: "m1:0", at: 1, title: "Earlier reply", state: "active", points: [{ id: "p1", at: 1, sessionId: "x1", title: "q", status: "done", outcome: "o" }] }] } });
  await vi.waitFor(() => expect(discuss()).not.toBeNull(), { timeout: 5000 });
  await act(async () => discuss()!.click());
  const dialog = await vi.waitFor(() => document.querySelector('[data-testid="switch-discussion"]') ?? Promise.reject(new Error("no dialog")), { timeout: 5000 });
  expect(dialog.textContent).toContain("End the discussion on the other reply first?");
  // Nothing is sent and no draft opens before the answer.
  expect(sent.some((m) => m.type === "discussion.end")).toBe(false);
  expect(document.querySelector("[data-point-popup]")).toBeNull();
  await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "End and start")!.click());
  await vi.waitFor(() => expect(sent).toContainEqual(expect.objectContaining({ type: "discussion.end", sessionId: A, id: "d1" })), { timeout: 5000 });
  await vi.waitFor(() => expect(document.querySelector("[data-point-popup]")).not.toBeNull(), { timeout: 5000 });
  expect(document.querySelector('[data-testid="switch-discussion"]')).toBeNull();
});

it("the question typed in a draft popup is kept in the new draft after End and start", { tags: ["regression"] }, async () => {
  await vi.waitFor(() => expect(discuss()).not.toBeNull(), { timeout: 5000 });
  await act(async () => discuss()!.click());
  await vi.waitFor(() => expect(document.querySelector("[data-point-popup] textarea")).not.toBeNull(), { timeout: 5000 });
  const area = document.querySelector<HTMLTextAreaElement>("[data-point-popup] textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "my question");
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
  setDiscussions({ byOwner: { [A]: [{ id: "d1", partId: "m1:0", at: 1, title: "Earlier reply", state: "active", points: [{ id: "p1", at: 1, sessionId: "x1", title: "q", status: "done", outcome: "o" }] }] } });
  await act(async () => discuss()!.click());
  const dialog = await vi.waitFor(() => document.querySelector('[data-testid="switch-discussion"]') ?? Promise.reject(new Error("no dialog")), { timeout: 5000 });
  await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "End and start")!.click());
  await vi.waitFor(() => expect([...document.querySelectorAll<HTMLTextAreaElement>("[data-point-popup] textarea")].filter((t) => t.value === "my question")).toHaveLength(2), { timeout: 5000 });
});

it("Cancel on the question leaves everything as it was; with no active Discussion Discuss opens the draft at once", async () => {
  setDiscussions({ byOwner: { [A]: [{ id: "d1", partId: "m1:0", at: 1, title: "Earlier reply", state: "active", points: [{ id: "p1", at: 1, sessionId: "x1", title: "q", status: "done", outcome: "o" }] }] } });
  await vi.waitFor(() => expect(discuss()).not.toBeNull(), { timeout: 5000 });
  await act(async () => discuss()!.click());
  const dialog = await vi.waitFor(() => document.querySelector('[data-testid="switch-discussion"]') ?? Promise.reject(new Error("no dialog")), { timeout: 5000 });
  await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!.click());
  expect(document.querySelector('[data-testid="switch-discussion"]')).toBeNull();
  expect(sent.some((m) => m.type === "discussion.end")).toBe(false);
  resetDiscussions();
  await act(async () => void 0);
  await act(async () => discuss()!.click());
  await vi.waitFor(() => expect(document.querySelector("[data-point-popup]")).not.toBeNull(), { timeout: 5000 });
});
