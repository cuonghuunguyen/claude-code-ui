// @module-tag user-visible
// The Assistant bubble of the whole shell (docs/spec.md "Assistant: bubble").
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Part, SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { emit, press, renderApp, replies, resetFakeDaemon, sent, settle, toast } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const A = "11111111-2222-3333-4444-555555555555";
const ASST = "aaaaaaaa-2222-3333-4444-555555555555";
const W = "wwwwwwww-2222-3333-4444-555555555555";
const item = (id: string, title: string, o: Partial<SessionListItem> = {}): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true, ...o });
const asst = () => item(ASST, "Helper", { cwd: "/cfg/assistant", assistant: true, lastActivity: 5 });
const bubble = () => document.querySelector<HTMLElement>('[data-testid="assistant-bubble"]');
// The bubble and its overlay are lazy chunks: settle waits for them.
const overlay = () => document.querySelector<HTMLElement>("[data-assistant-overlay]");

let page: ReturnType<typeof renderApp>;

// Compile the lazy chunks once, so the first test does not wait for the transform.
beforeAll(async () => void (await Promise.all([import("./shell-assistant-bubble.svelte"), import("./shell-assistant-overlay.svelte"), import("./assistant-bubble-lift.ts")])));

async function start(sessions: SessionListItem[], assistant: { cwd: string } | null = { cwd: "/cfg/assistant" }) {
  resetFakeDaemon();
  clearDrafts();
  localStorage.clear();
  Object.assign(replies, {
    "session.list": { sessions, projects: ["/p/demo"], ...(assistant && { assistant }) },
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: sessions.find((s) => s.id === m.sessionId) ?? item(m.sessionId, "x") }),
    "models.list": { models: [] },
    "git.repos": { repos: [] },
    "terminal.list": { terminals: [] },
  });
  location.hash = `#${A}`;
  page = renderApp();
  await settle(250);
}
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

describe("assistant bubble", () => {
  describe("with an Assistant session", () => {
    beforeEach(() => start([item(A, "Alpha"), asst()]));

    it("opens the latest Assistant session over the shown session; the active tab stays", async () => {
      expect(bubble()).not.toBeNull();
      expect(overlay()).toBeNull();
      bubble()!.click();
      await settle(250);
      expect(overlay()?.getAttribute("data-aside-id")).toBe(ASST);
      expect(location.hash).toBe(`#${A}`);
      expect(sent.some((m) => m.type === "session.subscribe" && m.sessionId === ASST)).toBe(true);
      expect(bubble()!.getAttribute("aria-expanded")).toBe("true");
    });

    it("focus moves into the overlay on open, so Esc closes it at once; closing returns the focus to the bubble", { tags: ["regression"] }, async () => {
      bubble()!.focus();
      bubble()!.click();
      await settle(400);
      expect(overlay()!.contains(document.activeElement)).toBe(true);
      await press({ key: "Escape" }, document.activeElement!);
      expect(overlay()).toBeNull();
      expect(document.activeElement).toBe(bubble());
    });

    it("Esc closes the idle overlay; Open as tab opens it as a tab and closes the overlay", async () => {
      bubble()!.click();
      await settle(250);
      await press({ key: "Escape" }, overlay()!);
      expect(overlay()).toBeNull();
      bubble()!.click();
      await settle(250);
      document.querySelector<HTMLElement>('[data-testid="assistant-bubble-open-tab"]')!.click();
      await settle(250);
      expect(overlay()).toBeNull();
      expect(location.hash).toBe(`#${ASST}`);
    });

    it("the Assistant opened as a tab closes like any session tab", { tags: ["regression"] }, async () => {
      bubble()!.click();
      await settle(250);
      document.querySelector<HTMLElement>('[data-testid="assistant-bubble-open-tab"]')!.click();
      await settle(250);
      const strip = () => [...document.querySelectorAll<HTMLElement>('[data-testid="tab-strip"] [data-testid="tab"]')].map((t) => t.dataset.tabId);
      expect(strip()).toContain(ASST);
      document.querySelector<HTMLElement>(`[data-testid="tab-strip"] [data-tab-id="${ASST}"] [data-testid="tab-close"]`)!.click();
      await settle(250);
      expect(strip()).not.toContain(ASST);
      expect(location.hash).not.toBe(`#${ASST}`);
    });

    it("Ctrl+Alt+A toggles the overlay; the setting hides the bubble but the shortcut still opens it", async () => {
      await press({ key: "a", code: "KeyA", ctrlKey: true, altKey: true });
      await settle(250);
      expect(overlay()).not.toBeNull();
      await press({ key: "a", code: "KeyA", ctrlKey: true, altKey: true });
      expect(overlay()).toBeNull();
      localStorage.setItem("claude-ui.assistant-bubble", JSON.stringify({ hidden: true }));
      window.dispatchEvent(new Event("assistant-bubble-change"));
      await settle(250);
      expect(bubble()).toBeNull();
      await press({ key: "a", code: "KeyA", ctrlKey: true, altKey: true });
      await settle(250);
      expect(overlay()).not.toBeNull();
    });
  });

  it("a look into a scheduled run leaves the bubble on the user's own Assistant session", async () => {
    await start([item(A, "Alpha"), asst(), item(W, "Morning check", { cwd: "/cfg/assistant", assistant: true, scheduledTaskId: "t1", lastActivity: 9 })]);
    for (const id of [W, A]) {
      location.hash = `#${id}`;
      await settle(250);
    }
    bubble()!.click();
    await settle(250);
    expect(overlay()?.getAttribute("data-aside-id")).toBe(ASST);
  });

  it("the badge shows a watched session's request", async () => {
    await start([item(A, "Alpha"), asst(), item(W, "Watched", { watchedBy: ASST })]);
    expect(bubble()!.getAttribute("aria-label")).toBe("Assistant");
    // The watched session has a view once followed.
    await settle(250);
    emit({ type: "event", sessionId: W, seq: 2, part: { type: "permission_request", id: "p1", requestId: "p1", toolUseId: "tu", tool: "Read", input: { file_path: "/p/demo/a.ts" }, suggestions: [], settled: false, at: Date.now() } as Part });
    await settle(250);
    expect(bubble()!.getAttribute("aria-label")).toContain("1 need attention");
  });

  it("New conversation starts an Assistant session inside the overlay, not the New session panel", { tags: ["regression"] }, async () => {
    await start([item(A, "Alpha")]);
    const NEW = "bbbbbbbb-2222-3333-4444-555555555555";
    const created = item(NEW, "New session", { cwd: "/cfg/assistant", assistant: true, lastActivity: 9 });
    replies["session.create"] = { session: created };
    bubble()!.click();
    await settle(250);
    expect(document.querySelector('[data-testid="assistant-bubble-empty"]')).not.toBeNull();
    // The new session is listed by the time the list is refreshed.
    replies["session.list"] = { sessions: [item(A, "Alpha"), created], projects: ["/p/demo"], assistant: { cwd: "/cfg/assistant" } };
    document.querySelector<HTMLElement>('[data-testid="assistant-bubble-empty"] button')!.click();
    await settle(400);
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.create", cwd: "/cfg/assistant" }));
    expect(overlay()?.getAttribute("data-aside-id")).toBe(NEW);
    expect(overlay()!.contains(document.activeElement)).toBe(true);
    expect(document.querySelector('[data-testid="new-session"]')).toBeNull();
    expect(location.hash).toBe(`#${A}`);
    // The header's New conversation starts another one the same way.
    const NEXT = "cccccccc-2222-3333-4444-555555555555";
    const next = item(NEXT, "New session", { cwd: "/cfg/assistant", assistant: true, lastActivity: 10 });
    replies["session.create"] = { session: next };
    replies["session.list"] = { sessions: [item(A, "Alpha"), created, next], projects: ["/p/demo"], assistant: { cwd: "/cfg/assistant" } };
    document.querySelector<HTMLElement>('[data-testid="assistant-bubble-new"]')!.click();
    await settle(400);
    expect(overlay()?.getAttribute("data-aside-id")).toBe(NEXT);
    expect(location.hash).toBe(`#${A}`);
  });

  it("/clear in the overlay works: the overlay follows session_cleared to the new session and keeps the prompt box", { tags: ["regression"] }, async () => {
    const NEXT = "dddddddd-2222-3333-4444-555555555555";
    await start([item(A, "Alpha"), asst()]);
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", seq: 1, session: m.sessionId === NEXT ? item(NEXT, "New session", { cwd: "/cfg/assistant", assistant: true }) : asst() });
    bubble()!.click();
    await settle(400);
    const box = () => overlay()!.querySelector<HTMLTextAreaElement>("textarea")!;
    const el = box();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, "/clear");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await settle(0);
    sent.length = 0;
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle(250);
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.prompt", sessionId: ASST, text: "/clear" }));
    expect(toast(document.body)).toBeNull();
    // The daemon lists the session the CLI goes on in.
    replies["session.list"] = { sessions: [item(A, "Alpha"), asst(), item(NEXT, "New session", { cwd: "/cfg/assistant", assistant: true, lastActivity: 9 })], projects: ["/p/demo"], assistant: { cwd: "/cfg/assistant" } };
    emit({ type: "event", sessionId: ASST, seq: 2, part: { type: "session_cleared", id: "c1", sessionId: NEXT } });
    await settle(400);
    expect(overlay()?.getAttribute("data-aside-id")).toBe(NEXT);
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.subscribe", sessionId: NEXT }));
    expect(location.hash).toBe(`#${A}`);
    expect(JSON.parse(localStorage.getItem("claude-ui.assistant-bubble")!).target).toBe(NEXT);
    expect(box()).toBe(el);
  });

  it("the empty state takes the focus on open", { tags: ["regression"] }, async () => {
    await start([item(A, "Alpha")]);
    bubble()!.click();
    await settle(400);
    expect(overlay()!.contains(document.activeElement)).toBe(true);
  });

  it("is not shown without an Assistant folder", async () => {
    await start([item(A, "Alpha")], null);
    expect(bubble()).toBeNull();
  });
});
