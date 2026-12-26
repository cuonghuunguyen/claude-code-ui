// @module-tag user-visible
// Optimistic prompts (GH-133): the bubble, Thinking and skeletons show on Enter, before the daemon replies; the echo replaces them (port of packages/web/src/optimistic-send.test.tsx).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { emit, probed, renderApp, replies, resetFakeDaemon, sent, settle } from "./app-test-utils.svelte.ts";

vi.mock("@xterm/xterm", () => ({ Terminal: class { options = {}; cols = 80; rows = 24; loadAddon() {} open() {} focus() {} write() {} reset() {} onData() {} onResize() {} onSelectionChange() {} onScroll() {} attachCustomKeyEventHandler() {} dispose() {} } }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const NEW = "aaaaaaaa-2222-3333-4444-555555555555";
const OLD = "11111111-2222-3333-4444-555555555555";
const info = { id: NEW, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] };
const item = (id: string, title: string, transcript: boolean): SessionListItem => ({ ...info, id, title, lastActivity: 0, archived: false, transcript }) as SessionListItem;
const defer = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};

let page: ReturnType<typeof renderApp>;
const hiddenTab = "[hidden], [style*='display: none']";
const visible = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)].filter((n) => !n.closest(hiddenTab));
const one = <T extends Element = HTMLElement>(sel: string) => visible<T>(sel)[0];
const box = () => one<HTMLTextAreaElement>('textarea[aria-label="Prompt"], textarea[aria-label="First prompt"]')!;
async function type(text: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
  box().dispatchEvent(new Event("input", { bubbles: true }));
  await settle(0);
}
const enter = async () => {
  box().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
  await settle(0);
};
const mountPage = async (hash: string) => {
  location.hash = hash;
  page = renderApp();
  await settle();
};

beforeEach(() => {
  resetFakeDaemon();
  localStorage.clear();
  Object.assign(replies, {
    "session.list": { sessions: [], projects: ["/p/demo"] },
    "models.list": { models: [] },
    "session.defaultMode": { mode: "default" },
    "fs.list": { entries: [] },
    "fs.search": { paths: [] },
  });
});
afterEach(() => page.unmount());

describe("first prompt", () => {
  it("the bubble, Thinking and skeletons show on Enter, before session.create replies", async () => {
    const create = defer<unknown>();
    replies["session.create"] = () => create.promise;
    await mountPage("#new");
    await type("hello");
    await enter();
    const card = one('[data-testid="starting-session"]')!;
    expect(card).toBeTruthy();
    expect(card.querySelector('[data-testid="user-message"][data-pending]')?.textContent).toContain("hello");
    expect(card.querySelector('[data-testid="thinking"]')).not.toBeNull();
    expect(card.querySelector('[data-testid="prompt-skeleton"]')).not.toBeNull();
    expect(one('[data-testid="titlebar"] [data-testid="title-skeleton"]')).toBeTruthy();
    expect(visible('[data-testid="new-session-tab"]')).toHaveLength(0);
  });

  // The side panel is the panels slice.
  it.todo("S4 panels: while the first prompt starts, the side panel shows once and stays mounted into the session");

  it("a pending prompt renders markdown like a sent one", async () => {
    replies["session.create"] = () => defer<unknown>().promise;
    await mountPage("#new");
    await type("**hi**");
    await enter();
    expect(one('[data-testid="user-message"][data-pending] [data-streamdown="strong"]')?.textContent).toBe("hi");
  });

  it("after the echo the session tab shows the prompt once, not pending, with no blank card in between", async () => {
    const create = defer<unknown>();
    const prompt = defer<unknown>();
    const subscribe = defer<unknown>();
    replies["session.create"] = () => create.promise;
    replies["session.prompt"] = () => prompt.promise;
    replies["session.subscribe"] = () => subscribe.promise;
    await mountPage("#new");
    await type("hello");
    await enter();
    // Created: listed (so subscribed) before the prompt is taken.
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    create.resolve({ session: info });
    await settle();
    expect(one(`[data-session-id="${NEW}"] [data-testid="title-skeleton"]`)).toBeTruthy();
    prompt.resolve({});
    await settle();
    // The tab switched; the subscribe reply is still outstanding.
    expect(visible('[data-testid="starting-session"]')).toHaveLength(0);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    // Not inside the "No session shown" hidden card (the tab strip card is `hidden` until a session is shown).
    expect(one('[data-testid="user-message"][data-pending]')!.closest(".hidden")).toBeNull();
    subscribe.resolve({ logEpoch: "e1", seq: 0, session: info, title: "New session" });
    await settle();
    emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } });
    emit({ type: "event", sessionId: NEW, seq: 2, part: { type: "session_state", id: "st", state: "running" } });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });

  it("a first message that the Engine runs as its own command (/compact) leaves no bubble and no Thinking", async () => {
    replies["session.create"] = { session: info, first: { taken: true, local: true } };
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    replies["session.commands"] = { commands: [] };
    await mountPage("#new");
    await type("/compact");
    await enter();
    await settle();
    emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "notice", id: "n1", level: "warning", text: "Nothing to compact yet" } });
    await settle();
    expect(document.body.textContent).toContain("Nothing to compact yet");
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
    expect(visible('[data-testid="thinking"]')).toHaveLength(0);
  });

  it("rejected: the new-session card comes back with the text and the error", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = () => Promise.reject(new Error("boom"));
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle();
    expect(visible('[data-testid="starting-session"]')).toHaveLength(0);
    expect(box().value).toBe("hello");
    expect(one('[data-testid="prompt-error"]')?.textContent).toContain("boom");
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
  });

  it("timeout: the error says the daemon did not answer, the text is back, the socket is checked, the retry makes no second Session", async () => {
    let calls = 0;
    // The first create never gets its reply; the daemon dedupes the repeat by its draft token and returns the same session.
    replies["session.create"] = () => (++calls === 1 ? Promise.reject(new Error("timed out")) : Promise.resolve({ session: info }));
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle();
    expect(one('[data-testid="prompt-error"]')?.textContent).toContain("The daemon did not answer");
    expect(box().value).toBe("hello");
    expect(probed).toHaveLength(1);
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await enter();
    await settle();
    const creates = sent.filter((m) => m.type === "session.create");
    expect(creates).toHaveLength(2);
    expect(creates[1]!.draft).toBeTruthy();
    expect(creates[1]!.draft).toBe(creates[0]!.draft);
    expect(sent.filter((m) => m.type === "session.prompt")).toHaveLength(1);
    expect(location.hash).toBe(`#${NEW}`);
  });

  it("a first send the daemon took but whose reply was lost opens its session after reconnect, without a resend", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = () => Promise.reject(new Error("disconnected"));
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle();
    expect(box().value).toBe("hello");
    // Another message in that session is not the lost one.
    emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "user_text", id: "u0", text: "from another tab", images: [] } });
    await settle();
    expect(location.hash).toBe("#new");
    // After the reconnect the follow loop resubscribes the session: its snapshot holds the message.
    emit({ type: "event", sessionId: NEW, seq: 2, part: { type: "user_text", id: "u1", text: "hello", images: [] } });
    await settle();
    expect(location.hash).toBe(`#${NEW}`);
    expect(visible('[data-testid="new-session-tab"]')).toHaveLength(0);
    expect(localStorage.getItem("claude-ui.draft.new") ?? "").toBe("");
    expect(sent.filter((m) => m.type === "session.prompt")).toHaveLength(1);
  });

  it("one request: the session tab opens on its reply with the bubble kept", async () => {
    replies["session.create"] = { session: info, first: { taken: true } };
    replies["session.subscribe"] = () => defer<unknown>().promise;
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle();
    expect(location.hash).toBe(`#${NEW}`);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    expect(sent.filter((m) => m.type.startsWith("session.set") || m.type === "session.prompt")).toHaveLength(0);
  });

  it.each([
    ["the draft is empty", undefined, ""],
    ["an edited text stays in the draft", "hello and more", "hello and more"],
  ])("the reply of the one request is lost: the session opens without a resend and %s", async (_, edit, draft) => {
    const found = defer<unknown>();
    replies["session.create"] = () => Promise.reject(new Error("disconnected"));
    replies["session.firstSend"] = () => found.promise;
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle();
    expect(box().value).toBe("hello");
    if (edit) await type(edit);
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    found.resolve({ session: info });
    await settle(100);
    expect(location.hash).toBe(`#${NEW}`);
    const creates = sent.filter((m) => m.type === "session.create");
    expect(creates).toHaveLength(1);
    expect(sent.find((m) => m.type === "session.firstSend")).toMatchObject({ cwd: "/p/demo", once: (creates[0]!.first as { once: string }).once });
    expect(localStorage.getItem("claude-ui.draft.new") ?? "").toContain(draft);
    if (!draft) expect(localStorage.getItem("claude-ui.draft.new") ?? "").toBe("");
  });

  // A pasted text goes as a block with an id that is random per send: the message is the same all the same.
  const PASTE = 'look at\n\n<pasted_content id="0000">\na\nb\nc\nd\ne\n</pasted_content id="0000">\n';
  const firstOf = (m: { [k: string]: unknown }) => (m.first ?? m) as { once: string; text: string };

  it.each([
    ["session.create", "timed out"],
    ["session.prompt", "disconnected"],
  ])("an unedited pasted text sent again after a lost %s reply keeps its once key and its exact text", { tags: ["regression"] }, async (lost, why) => {
    localStorage.setItem("claude-ui.draft.new", PASTE);
    replies["session.create"] = { session: info };
    replies[lost] = () => Promise.reject(new Error(why));
    replies["session.firstSend"] = () => defer<unknown>().promise;
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mountPage("#new");
    await enter();
    await settle();
    await enter();
    await settle();
    const [a, b] = sent.filter((m) => m.type === lost).map(firstOf);
    expect(b).toMatchObject({ once: a!.once, text: a!.text });
  });

  it.each(["session.create", "session.prompt"])("a lost %s reply with a pasted text: the session opens and the draft is empty", { tags: ["regression"] }, async (lost) => {
    localStorage.setItem("claude-ui.draft.new", PASTE);
    const found = defer<unknown>();
    replies["session.create"] = { session: info };
    replies[lost] = () => Promise.reject(new Error("disconnected"));
    replies["session.firstSend"] = () => found.promise;
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await mountPage("#new");
    await enter();
    await settle();
    const text = firstOf(sent.find((m) => m.type === lost)!).text;
    if (lost === "session.create") found.resolve({ session: info });
    else emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "user_text", id: "u1", text, images: [] } });
    await settle(150);
    expect(location.hash).toBe(`#${NEW}`);
    expect(localStorage.getItem("claude-ui.draft.new") ?? "").toBe("");
  });

  it("a send lost in another project neither opens the session of an earlier failed send nor drops the text", { tags: ["regression"] }, async () => {
    const projects = ["/p/demo", "/p/other"];
    replies["session.list"] = { sessions: [], projects };
    replies["session.create"] = { session: info, first: { error: { code: "set_failed", message: "boom" } } };
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mountPage("#new");
    await type("for A");
    await enter();
    replies["session.list"] = { sessions: [item(NEW, "A", false)], projects };
    await settle(100);
    // The user prompts that session elsewhere, then sends in the other project.
    emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "user_text", id: "u1", text: "for B", images: [] } });
    one<HTMLElement>('[data-testid="project-chip"]')!.click();
    await settle(100);
    const other = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((n) => n.textContent?.includes("/p/other"))!;
    for (const kind of ["pointerdown", "pointerup"]) other.dispatchEvent(new PointerEvent(kind, { bubbles: true }));
    other.click();
    await settle(100);
    await type("for B");
    replies["session.create"] = () => Promise.reject(new Error("disconnected"));
    replies["session.firstSend"] = {};
    await enter();
    await settle(50);
    // The earlier session's view changes after the lost send.
    emit({ type: "event", sessionId: NEW, seq: 2, part: { type: "session_state", id: "st", state: "running" } });
    await settle(150);
    expect(sent.filter((m) => m.type === "session.create").at(-1)).toMatchObject({ cwd: "/p/other" });
    expect(location.hash).toBe("#new");
    expect(box().value).toBe("for B");
  });

  it("a command edited after its reply was lost stays in the box: the session does not open over it", async () => {
    const found = defer<unknown>();
    replies["session.create"] = () => Promise.reject(new Error("disconnected"));
    replies["session.firstSend"] = () => found.promise;
    await mountPage("#new");
    const shell = () => one<HTMLTextAreaElement>('[data-testid="new-session-tab"] textarea')!;
    const put = async (v: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(shell(), v);
      shell().dispatchEvent(new Event("input", { bubbles: true }));
      await settle(0);
    };
    box().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "!" }));
    await settle(0);
    await put("ls");
    shell().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await settle();
    await put("ls -a");
    found.resolve({ session: info });
    await settle(150);
    expect(location.hash).toBe("#new");
    expect(shell().value).toBe("ls -a");
  });

  it("a first send reports its marks to the perf monitor while it is on", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["settings.get"] = { settings: { orchestration: {}, performance: { monitor: true } } };
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle(100);
    const reports = sent.filter((m) => m.type === "perf.client");
    expect(reports).toHaveLength(1);
    const marks = reports[0]!.marks as Record<string, number>;
    const order = ["firstSend.sent", "firstSend.info", "firstSend.taken", "firstSend.tab"].map((k) => marks[k]);
    expect(order.every((v) => typeof v === "number")).toBe(true);
    expect([...order].sort((a, b) => a! - b!)).toEqual(order);
  });

  it("a first send reports nothing while the perf monitor is off", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["settings.get"] = { settings: { orchestration: {}, performance: { monitor: false } } };
    await mountPage("#new");
    await type("hello");
    await enter();
    await settle(100);
    expect(sent.filter((m) => m.type === "perf.client")).toHaveLength(0);
  });
});

describe("later prompts", () => {
  const open = async () => {
    replies["session.list"] = { sessions: [item(OLD, "Demo", true)], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: { ...info, id: OLD }, title: "Demo" };
    await mountPage(`#${OLD}`);
  };

  it("the bubble shows on Enter with the Thinking row, and once after the echo", async () => {
    const prompt = defer<unknown>();
    replies["session.prompt"] = () => prompt.promise;
    await open();
    await type("again");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    expect(one('[data-testid="thinking"]')).toBeTruthy();
    emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "user_text", id: "u1", text: "again", images: [] } });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
    prompt.resolve({});
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
  });

  it("a running session with a retry shows the retry line instead of Thinking; when it clears Thinking is back (GH-683)", async () => {
    await open();
    const part = async (seq: number, p: object) => (emit({ type: "event", sessionId: OLD, seq, part: p }), await settle(0));
    await part(1, { type: "session_state", id: "session_state", state: "running" });
    expect(one('[data-testid="thinking"]')).toBeTruthy();
    expect(one('[data-testid="retry-status"]')).toBeFalsy();
    await part(2, { type: "model_retry", id: "model_retry", retry: { attempt: 2, message: "Rate limit reached for m1", next: Date.now() + 30_000 } });
    expect(one('[data-testid="retry-status"]')?.textContent).toContain("Rate limit reached for m1");
    expect(one('[data-testid="retry-countdown"]')?.textContent).toMatch(/^Retrying in \d+s · attempt 2$/);
    expect(one('[data-testid="thinking"]')).toBeFalsy();
    await part(3, { type: "model_retry", id: "model_retry", retry: null });
    expect(one('[data-testid="retry-status"]')).toBeFalsy();
    expect(one('[data-testid="thinking"]')).toBeTruthy();
  });

  it("a prompt the Engine ran as its own command (reply local) leaves no bubble: nothing echoes it and no turn ends", async () => {
    const prompt = defer<unknown>();
    replies["session.prompt"] = () => prompt.promise;
    await open();
    await type("/undo");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    prompt.resolve({ local: true });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
  });

  it("/undo: the reply's draft (the undone prompt) goes back into the prompt box, as the rewind button does", async () => {
    const prompt = defer<unknown>();
    replies["session.prompt"] = () => prompt.promise;
    await open();
    await type("/undo");
    await enter();
    expect(box().value).toBe("");
    prompt.resolve({ local: true, draft: { text: "the undone prompt", images: [] } });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
    expect(box().value).toBe("the undone prompt");
  });

  // The dialog commands open their dialog from the commands slice.
  it.todo("S9 commands: a dialog command (/mcp) sends nothing and shows no bubble");

  it("a slash command whose turn ends without an echo leaves no pending bubble", async () => {
    replies["session.prompt"] = () => new Promise(() => {});
    await open();
    await type("/cost");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "session_state", id: "st", state: "running" } });
    emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "assistant_text", id: "a1", text: "Total cost: $0", streaming: false } });
    await settle();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    emit({ type: "event", sessionId: OLD, seq: 3, part: { type: "turn_result", id: "r1", durationMs: 1, usage: {}, isError: false } });
    emit({ type: "event", sessionId: OLD, seq: 4, part: { type: "session_state", id: "st", state: "idle" } });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
  });

  it("rejected: the bubble goes and the text is back in the box", async () => {
    replies["session.prompt"] = () => Promise.reject(new Error("nope"));
    await open();
    await type("again");
    await enter();
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
    expect(box().value).toBe("again");
  });

  it("cold-cache: the link drops while the daemon compacts for the prompt: the bubble stays, the text is not given back, nothing is sent twice", { tags: ["regression"] }, async () => {
    replies["session.prompt"] = async () => {
      emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "quick_compact", id: "quick_compact", running: true } });
      await settle();
      throw new Error("disconnected");
    };
    await open();
    await type("after the pause");
    await enter();
    await settle();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    expect(box().value).toBe("");
    expect(one('[data-testid="prompt-error"]')).toBeUndefined();
    expect(sent.filter((m) => m.type === "session.prompt")).toHaveLength(1);
  });

  it("cold-cache check: the link drops with no compact running: the bubble goes and the text is back, as for any prompt", { tags: ["regression"] }, async () => {
    replies["session.prompt"] = () => Promise.reject(new Error("disconnected"));
    await open();
    await type("after the pause");
    await enter();
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
    expect(box().value).toBe("after the pause");
  });

  it("cold-cache check: a resend of the same text after a dropped link carries the first send's once key; other text a new one", { tags: ["regression"] }, async () => {
    let n = 0;
    replies["session.prompt"] = () => (++n === 1 ? Promise.reject(new Error("disconnected")) : Promise.resolve({}));
    await open();
    await type("after the pause");
    await enter();
    await settle();
    expect(box().value).toBe("after the pause");
    await enter();
    await settle();
    await type("other");
    await enter();
    await settle();
    const p = sent.filter((m) => m.type === "session.prompt");
    expect(p).toHaveLength(3);
    expect(p[0]!.once).toEqual(expect.any(String));
    expect(p[1]!.once).toBe(p[0]!.once);
    expect(p[2]!.once).not.toBe(p[0]!.once);
  });

  it("cold-cache check: a resend deduped after the first send finished leaves no pending bubble", { tags: ["regression"] }, async () => {
    let n = 0;
    replies["session.prompt"] = () => (++n === 1 ? Promise.reject(new Error("disconnected")) : Promise.resolve({}));
    await open();
    await type("after the pause");
    await enter();
    await settle();
    emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "user_text", id: "u1", text: "after the pause", images: [] } });
    emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "session_state", id: "st", state: "running" } });
    emit({ type: "event", sessionId: OLD, seq: 3, part: { type: "turn_result", id: "r1", durationMs: 1, usage: {}, isError: false } });
    emit({ type: "event", sessionId: OLD, seq: 4, part: { type: "session_state", id: "st", state: "idle" } });
    await settle();
    await enter();
    await settle();
    const p = sent.filter((m) => m.type === "session.prompt");
    expect(p[1]!.once).toBe(p[0]!.once);
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });

  it("cold-cache: a deliberate repeat after a drop during the compact gets a new once key", { tags: ["regression"] }, async () => {
    let n = 0;
    replies["session.prompt"] = async () => {
      if (++n > 1) return {};
      emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "quick_compact", id: "quick_compact", running: true } });
      await settle();
      throw new Error("disconnected");
    };
    await open();
    await type("continue");
    await enter();
    await settle();
    emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "quick_compact", id: "quick_compact", running: false } });
    emit({ type: "event", sessionId: OLD, seq: 3, part: { type: "user_text", id: "u1", text: "continue", images: [] } });
    emit({ type: "event", sessionId: OLD, seq: 4, part: { type: "session_state", id: "st", state: "running" } });
    emit({ type: "event", sessionId: OLD, seq: 5, part: { type: "turn_result", id: "r1", durationMs: 1, usage: {}, isError: false } });
    emit({ type: "event", sessionId: OLD, seq: 6, part: { type: "session_state", id: "st", state: "idle" } });
    await settle();
    await type("continue");
    await enter();
    await settle();
    const p = sent.filter((m) => m.type === "session.prompt");
    expect(p).toHaveLength(2);
    expect(p[1]!.once).not.toBe(p[0]!.once);
  });

  /** A cold prompt whose link drops before the client sees the compact; then the reconnected view shows it compacting. */
  const dropThenCompacting = async (text: string, resend: () => Promise<unknown>) => {
    let n = 0;
    replies["session.prompt"] = () => (++n === 1 ? Promise.reject(new Error("disconnected")) : resend());
    replies["session.enqueue"] = { itemId: "q1" };
    await open();
    await type(text);
    await enter();
    await settle();
    emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "quick_compact", id: "quick_compact", running: true } });
    await settle();
  };
  const sends = () => sent.filter((m) => m.type === "session.prompt" || m.type === "session.enqueue");

  it("cold-cache check: a resend while the session shows compacting reuses the once key and does not enqueue; the same text once more is queued", { tags: ["regression"] }, async () => {
    await dropThenCompacting("continue", () => new Promise(() => {}));
    await enter();
    await settle();
    expect(sends().map((m) => m.type)).toEqual(["session.prompt", "session.prompt"]);
    expect(sends()[1]!.once).toBe(sends()[0]!.once);
    // Deliberate: the resend above is still waiting for the compact.
    await type("continue");
    await enter();
    await settle();
    expect(sends().map((m) => m.type)).toEqual(["session.prompt", "session.prompt", "session.enqueue"]);
  });

  it("cold-cache check: after another message was queued, a later send of the dropped text gets a new once key", { tags: ["regression"] }, async () => {
    await dropThenCompacting("continue", () => Promise.resolve({}));
    await type("other");
    await enter();
    await settle();
    emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "quick_compact", id: "quick_compact", running: false } });
    await settle();
    await type("continue");
    await enter();
    await settle();
    expect(sends().map((m) => m.type)).toEqual(["session.prompt", "session.enqueue", "session.prompt"]);
    expect(sends()[2]!.once).not.toBe(sends()[0]!.once);
  });

  it("the same text sent twice shows two bubbles until both echoes arrive", async () => {
    replies["session.prompt"] = () => new Promise(() => {});
    await open();
    await type("same");
    await enter();
    await type("same");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(2);
    emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "user_text", id: "u1", text: "same", images: [] } });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(2);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "user_text", id: "u2", text: "same", images: [] } });
    await settle();
    expect(visible('[data-testid="user-message"]')).toHaveLength(2);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });
});
