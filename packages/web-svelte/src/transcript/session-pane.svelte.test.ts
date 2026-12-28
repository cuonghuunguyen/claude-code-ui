// @module-tag user-visible
// The session pane (App.tsx SessionPane): header, timeline rows, Thinking row, Esc stops the running turn, a pending prompt before its echo.
import { flushSync, mount, unmount } from "svelte";
import { ASSISTANT_NOTICE, ASSISTANT_ORIGIN, scheduledNoteHead, type Part, type SessionListItem } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SessionPane from "./session-pane.svelte";

const noop = () => {};
const view = (parts: Part[], state?: "running" | "idle"): SessionView => {
  const v = parts.reduce((s, part) => applyEvent(s, { type: "event", sessionId: "s1", seq: s.lastSeq + 1, part }), emptySession());
  return state ? { ...v, state } : v;
};
const session = { id: "s1", cwd: "/tmp/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] };
const defaults = {
  scrollKey: 0,
  onInserted: noop,
  connected: true,
  session,
  models: [],
  onModel: noop,
  onMode: noop,
  onEffort: noop,
  onUpload: async () => "",
  onPrompt: async () => {},
  onSearch: async () => [],
  onInterrupt: noop,
  onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }),
  onRewind: async () => {},
  onRespond: noop,
  onAnswer: noop,
};
let app: Record<string, unknown> | undefined;
let el: HTMLElement;
const show = async (over: Record<string, unknown>) => {
  app = mount(SessionPane, { target: el, props: { ...defaults, ...over } as never });
  flushSync();
  await Promise.resolve();
  flushSync();
};
const q = (sel: string) => el.querySelector<HTMLElement>(sel);
const turn: Part[] = [
  { type: "user_text", id: "u1", text: "hello there", images: [] },
  { type: "assistant_text", id: "a1", text: "hi", streaming: false },
];

beforeEach(() => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
  el = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  el.remove();
});

describe("SessionPane", () => {
  it("shows where the session is, the turn and Copy response under a finished turn", async () => {
    await show({ view: view(turn) });
    expect(q('[data-testid="session-project"]')!.textContent).toBe("demo");
    expect(q('[data-testid="user-message"]')!.textContent).toContain("hello there");
    expect(q('[data-testid="assistant-text"]')!.textContent).toContain("hi");
    expect(el.textContent).toContain("Copy response");
    expect(q('[data-testid="thinking"]')).toBeNull();
  });

  it("shows the worktree place and the state of an errored session in the header", async () => {
    await show({ view: { ...view(turn), state: "error" }, place: "demo · wt" });
    expect(q('[data-testid="session-project"]')!.textContent).toBe("demo · wt");
    expect(q('[data-testid="session-state"]')!.textContent).toBe("error");
  });

  it("shows the Thinking row while the turn runs and Esc stops it once", async () => {
    const onInterrupt = vi.fn();
    await show({ view: view(turn.slice(0, 1), "running"), onInterrupt });
    expect(q('[data-testid="thinking"]')).toBeTruthy();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onInterrupt).toHaveBeenCalledTimes(1);
  });

  it("does not stop an idle session on Esc", async () => {
    const onInterrupt = vi.fn();
    await show({ view: view(turn), onInterrupt });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it("an inactive split does not stop its turn on Esc", async () => {
    const onInterrupt = vi.fn();
    await show({ view: view(turn.slice(0, 1), "running"), onInterrupt, active: false });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it("shows a sent prompt as a pending bubble with the Thinking row before its echo", async () => {
    await show({ view: view([]), pending: [{ key: "p1", text: "typed", images: [], baseline: 0, sentAt: Date.now() }] });
    const bubble = q('[data-testid="user-message"][data-pending]')!;
    expect(bubble.textContent).toContain("typed");
    expect(q('[data-testid="thinking"]')).toBeTruthy();
  });

  it("shows the Syncing status after 300 ms of catch-up and removes it when the catch-up ended (GH-1192)", async () => {
    vi.useFakeTimers();
    try {
      await show({ view: view(turn), syncing: true });
      expect(q('[role="status"]')).toBeTruthy(); // the live region is always there
      expect(q('[data-testid="session-syncing"]')).toBeNull(); // a short catch-up shows nothing
      vi.advanceTimersByTime(300);
      flushSync();
      expect(q('[data-testid="session-syncing"]')!.textContent).toContain("Syncing");
      unmount(app!);
      app = undefined;
      await show({ view: view(turn), syncing: false });
      vi.advanceTimersByTime(1000);
      flushSync();
      expect(q('[data-testid="session-syncing"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("a scheduled prompt shows without its note, under the task's name", async () => {
    const text = `check the build\n\n${scheduledNoteHead("Nightly")} This run started on a schedule and no user is present.`;
    await show({ view: view([{ type: "user_text", id: "u1", text, images: [] }]) });
    const bubble = q('[data-testid="user-message"]')!;
    expect(bubble.textContent).toContain("check the build");
    expect(bubble.textContent).not.toContain("claude-ui scheduled run");
    expect(q('[data-testid="scheduled-origin"]')!.textContent).toContain("Scheduled task · Nightly");
  });

  describe("Assistant origin", () => {
    const fromAssistantTurn: Part[] = [
      { type: "user_text", id: "u1", text: `${ASSISTANT_ORIGIN}run the tests`, images: [] },
      { type: "assistant_text", id: "a1", text: "ok", streaming: false },
    ];

    it("a prompt from an Assistant shows without its marker, under a \"from Assistant\" caption; the header names the Assistant", async () => {
      await show({ view: view(fromAssistantTurn), assistantOrigin: true });
      const bubble = q('[data-testid="user-message"]')!;
      expect(bubble.textContent).toContain("run the tests");
      expect(bubble.textContent).not.toContain("claude-ui from assistant");
      expect(q('[data-testid="assistant-origin"]')!.textContent).toContain("from Assistant");
      expect(q('[data-testid="assistant-origin-badge"]')!.textContent).toContain("Assistant");
    });

    it("a normal prompt has no caption and no chip", async () => {
      await show({ view: view(turn) });
      expect(q('[data-testid="assistant-origin"]')).toBeNull();
      expect(q('[data-testid="assistant-origin-badge"]')).toBeNull();
    });

    it("an Assistant session shows the requests of its watched sessions above the prompt box; the user answers there", async () => {
      const onRespond = vi.fn();
      const req = { type: "permission_request", id: "p1", requestId: "req-1", toolUseId: "tu1", tool: "Bash", input: { command: "npm test" }, suggestions: [], settled: false, at: 1 } as never;
      const list = [{ id: "w1", cwd: "/tmp/demo", title: "Fix login", state: "needs_input", lastActivity: 0, archived: false, transcript: true, watchedBy: "s1" } as SessionListItem];
      await show({ view: view(turn), onRespond, watched: { waiting: [{ sessionId: "w1", part: req, since: 1 }], list, onOpenSession: noop, sessions: list, stateOf: (x: SessionListItem) => x.state, onUnwatch: async () => {} } });
      const strip = q('[data-testid="assistant-watched-requests"]')!;
      expect(strip.querySelector('[data-testid="assistant-watched-heading"]')!.textContent).toContain("Waiting for you in watched sessions (1)");
      expect(strip.textContent).toContain("Fix login");
      const allow = [...strip.querySelectorAll("button")].find((b) => /^allow once$/i.test(b.textContent?.trim() ?? ""));
      expect(allow).toBeTruthy();
      allow!.click();
      expect(onRespond).toHaveBeenCalledWith("req-1", expect.objectContaining({ decision: "allow" }));
    });

    it("an Assistant notice is a chip whose hidden label says Assistant, an orchestration notice keeps its own", async () => {
      const notice = (id: string, text: string): Part => ({ type: "user_text", id, text, images: [] });
      await show({ coordinator: true, view: view([notice("n1", `${ASSISTANT_NOTICE} 2 events. Call session_wait.`), notice("n2", "[claude-ui orchestration notice] worker done")]) });
      const chips = [...document.querySelectorAll('[data-testid="orchestration-notice"] .sr-only')].map((e) => e.textContent?.trim());
      expect(chips).toEqual(["Assistant notice:", "Orchestration notice:"]);
    });

    it("a watched session shows the Watched chip; its popover names the Assistant and Unwatch sends", async () => {
      const onUnwatch = vi.fn(async () => {});
      await show({ view: view(turn), watchedBy: { assistantTitle: "Helper", onOpenAssistant: noop, onUnwatch } });
      q('[data-testid="assistant-watched-badge"]')!.click();
      await new Promise((r) => setTimeout(r));
      flushSync();
      expect(document.body.textContent).toContain("Watched by Helper");
      document.querySelector<HTMLElement>('[data-testid="assistant-watched-unwatch"]')!.click();
      expect(onUnwatch).toHaveBeenCalledTimes(1);
    });

    it("no strip without watched requests", async () => {
      await show({ view: view(turn), watched: { waiting: [], list: [], onOpenSession: noop, sessions: [], stateOf: (x: SessionListItem) => x.state, onUnwatch: async () => {} } });
      expect(q('[data-testid="assistant-watched-requests"]')).toBeNull();
    });
  });
});
