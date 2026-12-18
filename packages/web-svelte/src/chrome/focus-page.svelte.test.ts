// @module-tag user-visible
import type { Part, SessionListItem } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import { loadDraft, saveDraft } from "@web/drafts.ts";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import FocusRow from "./focus-page-focus-row.svelte";
import Host from "./focus-page-host.svelte";

const item = (id: string, over: Partial<SessionListItem> = {}) => ({ id, cwd: `/work/${id}`, state: "needs_input", title: `Session ${id}`, lastActivity: 0, archived: false, transcript: true, ...over }) as SessionListItem;
const bash = (id: string, command: string, at: number): Part => ({ type: "permission_request", id, requestId: id, toolUseId: `tu-${id}`, tool: "Bash", input: { command }, suggestions: [], settled: false, at });
const question = (id: string, at: number, over: Partial<Part> = {}): Part => ({ type: "question", id, requestId: id, toolUseId: `tu-${id}`, questions: [{ question: "Keep the old route?", header: "Route", options: [{ label: "Keep", description: "stay" }, { label: "Drop", description: "remove" }], multiSelect: false }], settled: false, at, ...over }) as Part;
const call = (id: string, tool: string, status: "done" | "running" = "done"): Part => ({ type: "tool_call", id, toolUseId: id, tool, input: {}, status });
const view = (parts: Part[]): SessionView => parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s", seq: i + 1, part }), emptySession());

const NOW = Date.now();
type State = { list: SessionListItem[]; views: Record<string, SessionView | undefined>; unread: string[]; activity: Record<string, number> };
const base = (): State => ({
  list: [item("a"), item("b"), item("c", { state: "running", lastActivity: 5 })],
  views: {
    a: view([{ type: "user_text", id: "u", text: "[claude-ui from assistant] run the auth tests", images: [] }, call("t0", "Read"), call("t1", "Read"), bash("ra", "npm run test -- auth", NOW - 90_000)]),
    b: view([question("rb", NOW - 30_000)]),
    c: view([call("c1", "Edit", "running"), { type: "session_state", id: "st", state: "running" }]),
  },
  unread: [],
  activity: {},
});

const open = vi.fn<(id: string) => void>();
const cancelContinue = vi.fn<(id: string) => void>();
let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
});
/** The returned state is reactive: assigning to it updates the page like the daemon's events do. */
function render(initial: Partial<State> = base()) {
  const state = $state<State>({ list: [], views: {}, unread: [], activity: {}, ...initial });
  app = mount(Host, { target: document.body, props: { model: state, onOpenSession: open, onCancelContinue: cancelContinue } });
  flushSync();
  return state;
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="focus-row"]')];
const click = (el: HTMLElement) => (el.click(), flushSync());
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name)!;

describe("FocusPage", () => {
  it("lists the waiting requests oldest first with their wait time, then the working sessions; request rows have no action button", () => {
    render();
    expect(rows().map((r) => r.dataset.kind)).toEqual(["permission", "question"]);
    expect(rows()[0]!.textContent).toContain("Session a");
    expect(rows()[0]!.textContent).toContain("Allow or deny Bash · npm run test -- auth");
    expect(rows()[1]!.textContent).toContain("Answer: Keep the old route?");
    expect(document.querySelectorAll('[data-testid="focus-wait"]')).toHaveLength(2);
    expect(q("focus-subtitle")!.textContent).toBe("2 need you · 1 working");
    expect(q("focus-running-row")!.textContent).toContain("Session c");
    expect(q("focus-now")!.textContent).toBe("Edit");
    expect(q("focus-row-action")).toBeNull();
  });

  it("the detail shows the selected session and its signal-only context; Open session opens it", () => {
    render();
    expect(q("focus-title")!.textContent).toBe("Session a");
    expect(q("focus-context")!.textContent).toContain("run the auth tests");
    expect(q("focus-context")!.textContent).not.toContain("claude-ui from assistant"); // a prompt sent by an Assistant shows without its marker
    expect(q("focus-context")!.textContent).toContain("2 tool calls · Read 2");
    expect(q("focus-waiting")!.textContent).toMatch(/^\s*waiting (\d+m )?\d+s$/);
    click(button("Open session"));
    expect(open).toHaveBeenCalledWith("a");
    click(rows()[1]!);
    expect(q("focus-title")!.textContent).toBe("Session b");
  });

  it("nothing waiting: the empty state and the running list", () => {
    render({ list: [item("c", { state: "running" })], views: { c: base().views.c } });
    expect(q("focus-empty")!.textContent).toContain("Nothing needs you");
    expect(q("focus-next")).toBeNull();
    expect(document.body.textContent).toContain("Working · 1");
  });

  it("narrow screens: the queue first, a picked row shows its detail with Back to queue", () => {
    render();
    const queue = q("focus-queue")!;
    const detail = q("focus-detail")!;
    expect(queue.className).not.toContain("max-md:hidden");
    expect(detail.className).toContain("max-md:hidden");
    click(rows()[1]!);
    expect(queue.className).toContain("max-md:hidden");
    expect(detail.className).not.toContain("max-md:hidden");
    click(q("focus-back")!);
    expect(queue.className).not.toContain("max-md:hidden");
  });

  it("an answer given elsewhere (the session itself) shrinks the row to one line", () => {
    const state = render();
    state.views = { ...state.views, b: view([question("rb", NOW - 30_000), question("rb", NOW - 30_000, { settled: true, answers: { "Keep the old route?": "Drop" } })]) };
    flushSync();
    expect(q("focus-answered")!.textContent!.trim()).toBe("Answered: Drop");
    expect(rows().map((r) => r.dataset.kind)).toEqual(["permission"]);
  });

  it("error, finished and limit rows have one action button beside the row, not inside it", () => {
    const done = [{ type: "user_text", id: "u", text: "go", images: [] }, { type: "session_state", id: "st", state: "running" }] as Part[];
    const finished = view([...done, { type: "assistant_text", id: "r", text: "ok", streaming: false }, { type: "session_state", id: "st", state: "idle" }]);
    render({
      list: [item("e", { state: "error", lastActivity: NOW }), item("l", { state: "idle", lastActivity: NOW }), item("f", { state: "idle", lastActivity: NOW })],
      views: { e: view([...done, { type: "session_state", id: "st", state: "error" } as Part]), l: view([{ type: "auto_continue", id: "auto_continue", at: Date.now() + 60_000 }]), f: finished },
      unread: ["e", "f"],
    });
    const actions = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="focus-row-action"]')];
    expect(actions.map((b) => b.textContent!.trim())).toEqual(["Open session", "Cancel continue", "Open session"]);
    for (const b of actions) {
      expect(b.closest('[data-testid="focus-row"]')).toBeNull();
      expect(b.className).toContain("max-md:h-11");
    }
    open.mockClear();
    click(actions[0]!);
    expect(open).toHaveBeenCalledWith("e");
    click(actions[1]!);
    expect(cancelContinue).toHaveBeenCalledWith("l");
  });

  it("data-focus-opened is set when the page opens and cleared after 1200 ms", () => {
    vi.useFakeTimers();
    render();
    const page = () => q("focus-page")!;
    expect(page().hasAttribute("data-focus-opened")).toBe(true);
    vi.advanceTimersByTime(1199);
    flushSync();
    expect(page().hasAttribute("data-focus-opened")).toBe(true);
    vi.advanceTimersByTime(1);
    flushSync();
    expect(page().hasAttribute("data-focus-opened")).toBe(false);
  });
});

describe("FocusPage worker groups", () => {
  const nested = (): Partial<State> => ({
    list: [item("c", { state: "idle", coordinator: true }), item("w1", { coordinatorId: "c", workerName: "one" }), item("w2", { coordinatorId: "c", workerName: "two", state: "closed" })],
    views: { w1: view([bash("r1", "ls", NOW - 5000)]) },
    unread: ["w2"],
  });
  const toggle = () => q("focus-group-toggle")!;

  it("a worker's row nests under its coordinator's parent row; a closed worker's row is hidden", { tags: ["regression"] }, () => {
    render(nested());
    const group = q("focus-group")!;
    expect(group.querySelectorAll('[data-testid="focus-row"]')).toHaveLength(1);
    expect(group.textContent).toContain("1 worker");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("collapsing the group hides the worker rows, is kept in this browser and restored on remount", { tags: ["regression"] }, () => {
    render(nested());
    click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(rows()).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem("claude-ui.focusCollapsed")!)).toEqual(["c"]);
    unmount(app!);
    document.body.innerHTML = "";
    render(nested());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    click(toggle());
    expect(rows()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem("claude-ui.focusCollapsed")!)).toEqual([]);
  });

  it("a coordinator with its own row shows it with the chevron beside it, outside the row button", { tags: ["regression"] }, () => {
    const s = nested();
    s.list![0]!.state = "needs_input";
    s.views!.c = view([question("rc", NOW - 9000)]);
    render(s);
    expect(rows().map((r) => r.textContent!.includes("Session c"))).toEqual([true, false]);
    expect(toggle().closest('[data-testid="focus-row"]')).toBeNull();
  });
});

describe("FocusPage Next for you chip", () => {
  const withChip = (suggestion = true): Partial<State> => ({
    list: [item("f", { state: "idle", lastActivity: NOW })],
    views: { f: view([{ type: "user_text", id: "u", text: "go", images: [] }, { type: "session_state", id: "st", state: "running" }, { type: "assistant_text", id: "r", text: "Done.", streaming: false }, { type: "session_state", id: "st", state: "idle" }, ...(suggestion ? [{ type: "prompt_suggestion", id: "prompt_suggestion", text: "run the tests" } as Part] : [])]) },
    unread: ["f"],
  });
  const chip = () => q("focus-suggestion");

  it("a finished row shows the chip; a click saves the suggestion as the draft and opens the session", { tags: ["regression"] }, () => {
    open.mockClear();
    render(withChip());
    expect(chip()!.textContent!.trim()).toBe("Next for you: run the tests");
    expect(chip()!.closest('[data-testid="focus-row"]')).toBeNull();
    click(chip()!);
    expect(localStorage.getItem("claude-ui.draft.f")).toContain("run the tests");
    expect(open).toHaveBeenCalledWith("f");
  });

  it("with a draft the suggestion is appended after a blank line", { tags: ["regression"] }, () => {
    render(withChip());
    saveDraft("f", "fix the typo");
    click(chip()!);
    expect(loadDraft("f")).toBe("fix the typo\n\nrun the tests");
  });

  it("no chip without a suggestion", { tags: ["regression"] }, () => {
    render(withChip(false));
    expect(chip()).toBeNull();
  });
});

describe("FocusRow", () => {
  it("counts the waiting sessions and shows nothing at 0", () => {
    const props = $state({ count: 3, active: false, onOpen: () => {} });
    app = mount(FocusRow, { target: document.body, props });
    flushSync();
    expect(document.body.textContent!.replace(/\s+/g, "")).toBe("Focus3waiting");
    props.count = 0;
    props.active = true;
    flushSync();
    expect(document.body.textContent!.trim()).toBe("Focus");
    expect(document.querySelector("button")!.getAttribute("aria-current")).toBe("true");
  });
});
