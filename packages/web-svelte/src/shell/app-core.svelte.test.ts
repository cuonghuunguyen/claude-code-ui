// @module-tag user-visible
// The whole shell with a fake daemon: connect, session list, tabs, /clear, list versions (port of packages/web/src/app.test.tsx, tab-switch.test.tsx).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts, loadDraft, loadDraftImages, saveDraft, saveDraftImages } from "@web/drafts.ts";
import { emit, reconnect, renderApp, replies, resetFakeDaemon, sent, sessionsChanged, setStatus, settle, tabIds } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const ID = "11111111-2222-3333-4444-555555555555";
const B = "66666666-7777-8888-9999-000000000000";
const NEXT = "99999999-2222-3333-4444-555555555555";
const item = (id: string, cwd: string, title: string): SessionListItem => ({ id, cwd, state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });
const session = item(ID, "/p/demo", "Demo");
const second = item(B, "/p/other", "Beta");

let page: ReturnType<typeof renderApp>;
const q = <T extends Element = HTMLElement>(sel: string) => page.el.querySelector<T>(sel);
const mountPage = async (hash = `#${ID}`) => {
  location.hash = hash;
  page = renderApp();
  await settle();
};
const promptBox = () => [...page.el.querySelectorAll<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')].find((b) => !b.closest('[style*="display: none"]'))!;
const typeInto = async (box: HTMLTextAreaElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await settle(0);
};
const enter = async (box: HTMLTextAreaElement) => {
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await settle();
};

beforeEach(() => {
  resetFakeDaemon();
  clearDrafts();
  Object.assign(replies, {
    "session.list": { sessions: [session], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session },
    "models.list": { models: [] },
    "fs.list": { entries: [] },
    "fs.search": { paths: [] },
  });
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

describe("connect and open", () => {
  it("connects, lists the sessions in the sidebar, opens the hash session in a tab and subscribes to it", async () => {
    await mountPage();
    expect(q('[data-testid="connection-status"]')?.getAttribute("data-status")).toBe("connected");
    expect(tabIds(page.el)).toEqual([ID]);
    expect(q(`[data-testid="sidebar"] [data-session-id="${ID}"]`)).not.toBeNull();
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.subscribe", sessionId: ID }));
    expect(q(`[data-session-id="${ID}"] [data-testid="prompt-box"], [data-testid="session-area"] textarea[aria-label="Prompt"]`)).not.toBeNull();
  });

  it("a click on a sidebar row opens its tab and the hash; the tab's close button closes it; a reload keeps the tabs", async () => {
    replies["session.list"] = { sessions: [session, second], projects: ["/p/demo", "/p/other"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === B ? second : session });
    await mountPage();
    q(`[data-testid="sidebar"] [data-session-id="${B}"]`)!.click();
    await settle();
    expect(tabIds(page.el)).toEqual([ID, B]);
    expect(location.hash).toBe(`#${B}`);
    page.unmount();
    page = renderApp();
    await settle();
    expect(tabIds(page.el)).toEqual([ID, B]);
    q<HTMLElement>(`[data-tab-id="${B}"] [data-testid="tab-close"]`)!.click();
    await settle();
    expect(tabIds(page.el)).toEqual([ID]);
    expect(location.hash).toBe(`#${ID}`);
  });

  it("Unauthorized: the pairing form replaces the main area and the tabs", async () => {
    await mountPage();
    setStatus("unauthorized");
    await settle(100);
    expect(q('[data-testid="connection-status"]')?.getAttribute("data-status")).toBe("unauthorized");
    expect(q('[data-testid="tab-strip"]')).toBeNull();
    expect(q('[data-testid="session-area"]')).toBeNull();
  });

  it("a project removed by another client closes its open session tabs here", async () => {
    await mountPage();
    expect(q(`[data-tab-id="${ID}"]`)).not.toBeNull();
    replies["session.list"] = { sessions: [], projects: [] };
    sessionsChanged({ type: "sessions.changed" });
    await settle();
    expect(q(`[data-tab-id="${ID}"]`)).toBeNull();
    expect(page.el.textContent).not.toContain("no longer exists");
  });

  describe("the unsent message of a session the daemon no longer knows", { tags: ["regression"] }, () => {
    const IMAGE = "data:image/png;base64,AAAA";
    const newTab = () => q('[data-testid="new-session-tab"]')!;
    const newText = () => newTab().querySelector("textarea")!.value;
    const toast = () => q('[data-testid="toast"]');
    const button = (name: string) => [...toast()!.querySelectorAll("button")].find((b) => b.textContent!.trim() === name);
    /** The daemon restarts and has lost `ids`. */
    const lose = async (...ids: string[]) => {
      const left = [session, second].filter((s) => !ids.includes(s.id));
      replies["session.subscribe"] = (m: { sessionId: string }) => (ids.includes(m.sessionId) ? Promise.reject(Object.assign(new Error("no session"), { code: "unknown_session" })) : { logEpoch: "e2", session: left.find((s) => s.id === m.sessionId) });
      replies["session.list"] = { sessions: left, projects: ["/p/demo", "/p/other"] };
      reconnect();
      await settle();
      for (const id of ids) expect(q(`[data-tab-id="${id}"]`)).toBeNull();
    };
    const both = async (hash: string) => {
      replies["session.list"] = { sessions: [session, second], projects: ["/p/demo", "/p/other"] };
      replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === B ? second : session });
      localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, B]));
      await mountPage(hash);
    };

    it("moves with its images to the empty new-session box", async () => {
      saveDraft(ID, "keep me");
      saveDraftImages(ID, [IMAGE]);
      await mountPage();
      await lose(ID);
      expect(page.el.textContent).toContain("no longer exists");
      await vi.waitFor(() => expect(newText()).toBe("keep me"));
      expect(newTab().querySelector(`img[src="${IMAGE}"]`)).not.toBeNull();
      expect(toast()!.textContent).toContain("A session of demo no longer exists. Its unsent message is now in the new-session box.");
      expect([loadDraft(ID), loadDraftImages(ID)]).toEqual(["", []]);
    });

    it("of a background tab moves without leaving the shown session; the toast opens it in its project", async () => {
      saveDraft(B, "from beta");
      saveDraftImages(B, [IMAGE]);
      await both(`#${ID}`);
      await lose(B);
      expect(location.hash).toBe(`#${ID}`);
      expect(toast()!.textContent).toContain("A session of other no longer exists");
      button("Open")!.click();
      await settle();
      expect(newText()).toBe("from beta");
      expect(newTab().querySelector(`img[src="${IMAGE}"]`)).not.toBeNull();
      await enter(newTab().querySelector("textarea")!);
      expect(sent).toContainEqual(expect.objectContaining({ type: "session.create", cwd: "/p/other" }));
    });

    it("moves to an open, empty new-session tab, which takes its project", async () => {
      saveDraft(B, "from beta");
      saveDraftImages(B, [IMAGE]);
      await both(`#${ID}`);
      q('[data-testid="tab-new"]')!.click();
      await settle();
      expect(newText()).toBe("");
      await lose(B);
      expect(newText()).toBe("from beta");
      expect(newTab().querySelector(`img[src="${IMAGE}"]`)).not.toBeNull();
      await enter(newTab().querySelector("textarea")!);
      expect(sent).toContainEqual(expect.objectContaining({ type: "session.create", cwd: "/p/other" }));
    });

    it.each(["a text", "an image", "a shell command"])("stays under its key when the new-session box holds %s, which keeps its project", async (what) => {
      saveDraft(B, "from beta");
      if (what === "an image") saveDraftImages("new", [IMAGE]);
      await both(`#${ID}`);
      q('[data-testid="tab-new"]')!.click();
      await settle();
      const mine = what === "an image" ? "" : "mine";
      if (what === "a shell command") await typeInto(newTab().querySelector("textarea")!, "!");
      if (mine) await typeInto(newTab().querySelector("textarea")!, mine);
      await lose(B);
      expect(newText()).toBe(mine);
      expect(loadDraft(B)).toBe("from beta");
      expect(toast()!.textContent).toContain("A session of other no longer exists. Its unsent message was not moved");
      const writeText = vi.fn(async () => {});
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
      button("Copy")!.click();
      vi.unstubAllGlobals();
      expect(writeText).toHaveBeenCalledWith("from beta");
      await enter(newTab().querySelector("textarea")!);
      expect(sent).toContainEqual(expect.objectContaining({ type: "session.create", cwd: "/p/demo" }));
    });

    it("of two sessions: one moves, the other stays, each with its toast", async () => {
      saveDraft(ID, "from demo");
      saveDraft(B, "from beta");
      await both(`#${ID}`);
      await lose(ID, B);
      const moved = loadDraft("new");
      expect(["from demo", "from beta"]).toContain(moved);
      const [first, next] = moved === "from demo" ? ["demo", "other"] : ["other", "demo"];
      expect(loadDraft(moved === "from demo" ? B : ID)).toBe(moved === "from demo" ? "from beta" : "from demo");
      expect(toast()!.textContent).toContain(`A session of ${first} no longer exists`);
      toast()!.querySelector<HTMLElement>('[aria-label="Dismiss"]')!.click();
      await settle(400);
      expect(toast()!.textContent).toContain(`A session of ${next} no longer exists. Its unsent message was not moved`);
    });
  });

  it("the phone tab switcher is a popup that picks the tab", async () => {
    replies["session.list"] = { sessions: [session, second], projects: ["/p/demo", "/p/other"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === B ? second : session });
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, B]));
    await mountPage();
    q('[data-testid="tab-switcher"]')!.click();
    await settle();
    const options = [...document.querySelectorAll<HTMLElement>("[role=option]")];
    expect(options).toHaveLength(3);
    // bits-ui selects an item on pointerup, not on click.
    options[2]!.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, cancelable: true }));
    options[2]!.click();
    await settle();
    expect(location.hash).toBe(`#${B}`);
  });

  it("a tab shown again sends to its own session", async () => {
    replies["session.list"] = { sessions: [session, second], projects: ["/p/demo", "/p/other"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === B ? second : session });
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, B]));
    await mountPage();
    q<HTMLElement>(`[data-tab-id="${B}"] [role="tab"]`)!.click();
    await settle();
    q<HTMLElement>(`[data-tab-id="${ID}"] [role="tab"]`)!.click();
    await settle();
    q<HTMLElement>(`[data-tab-id="${B}"] [role="tab"]`)!.click();
    await settle();
    const box = promptBox();
    await typeInto(box, "hello");
    await enter(box);
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.prompt", sessionId: B, text: "hello" }));
  });
});

describe("/clear", () => {
  const holdNext = () => (replies["session.subscribe"] = (m: { sessionId: string }) => (m.sessionId === NEXT ? new Promise(() => {}) : { logEpoch: "e1", seq: 1, session }));

  it("a live session_cleared moves the open tab to the session the CLI goes on in; a replayed one does not", async () => {
    replies["session.subscribe"] = { logEpoch: "e1", seq: 1, session };
    localStorage.setItem("claude-ui.pinned-tabs", JSON.stringify([ID]));
    await mountPage();
    // Replayed (seq 1 <= the subscribe reply's seq): reopening the old session later must not jump away.
    emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_cleared", id: "c0", sessionId: NEXT } });
    await settle();
    expect(location.hash).toBe(`#${ID}`);
    sent.length = 0;
    emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_cleared", id: "c1", sessionId: NEXT } });
    await settle();
    expect(location.hash).toBe(`#${NEXT}`);
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.subscribe", sessionId: NEXT }));
    const tabs: string[] = JSON.parse(localStorage.getItem("claude-ui.tabs")!);
    expect([tabs.includes(NEXT), tabs.includes(ID)]).toEqual([true, false]);
    // The pin goes with the tab.
    expect(JSON.parse(localStorage.getItem("claude-ui.pinned-tabs")!)).toEqual([NEXT]);
    expect(q('[data-testid="raw-part"]')).toBeNull();
  });

  it("the tab keeps its prompt box (same element, same text) and shows the new session before its subscribe reply", async () => {
    holdNext();
    await mountPage();
    const box = promptBox();
    await typeInto(box, "draft");
    emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_cleared", id: "c1", sessionId: NEXT } });
    await settle();
    expect(location.hash).toBe(`#${NEXT}`);
    expect(promptBox()).toBe(box);
    expect(box.value).toBe("draft");
    expect(page.el.textContent).not.toContain("Open or create a session");
  });

  it("a prompt sent before the new session's subscribe reply goes to the new session", async () => {
    holdNext();
    await mountPage();
    await typeInto(promptBox(), "draft");
    emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_cleared", id: "c1", sessionId: NEXT } });
    await settle();
    sent.length = 0;
    await enter(promptBox());
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.prompt", sessionId: NEXT, text: "draft" }));
    expect(page.el.textContent).toContain("draft");
  });

  it("Enter while /clear runs queues the message: it shows at once and goes to the new session once session_cleared moves the tab", async () => {
    await mountPage();
    emit({ type: "event", sessionId: ID, seq: 1, part: { type: "user_text", id: "u1", text: "/clear", images: [] } });
    emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_state", id: "s1", state: "running" } });
    await settle();
    expect(page.el.textContent).toContain("Clearing the conversation…");
    await typeInto(promptBox(), "next");
    sent.length = 0;
    await enter(promptBox());
    expect(sent.some((m) => m.type === "session.prompt")).toBe(false);
    expect(promptBox().value).toBe("");
    expect(page.el.textContent).toContain("next");
    emit({ type: "event", sessionId: ID, seq: 3, part: { type: "rewind", id: "r1", userMessageId: "u1" } });
    await settle();
    expect(sent.some((m) => m.type === "session.prompt")).toBe(false);
    emit({ type: "event", sessionId: ID, seq: 4, part: { type: "session_cleared", id: "c1", sessionId: NEXT } });
    await settle();
    expect(sent.filter((m) => m.type === "session.prompt")).toEqual([expect.objectContaining({ sessionId: NEXT, text: "next" })]);
    emit({ type: "event", sessionId: ID, seq: 5, part: { type: "session_state", id: "s2", state: "idle" } });
    await settle();
    expect(page.el.textContent).not.toContain("Clearing the conversation…");
    expect(sent.filter((m) => m.type === "session.prompt")).toHaveLength(1);
  });

  it("a /clear that ends without session_cleared sends the queued message to the same session", async () => {
    await mountPage();
    emit({ type: "event", sessionId: ID, seq: 1, part: { type: "user_text", id: "u1", text: "/clear", images: [] } });
    emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_state", id: "s1", state: "running" } });
    await settle();
    await typeInto(promptBox(), "next");
    sent.length = 0;
    await enter(promptBox());
    expect(sent.some((m) => m.type === "session.prompt")).toBe(false);
    emit({ type: "event", sessionId: ID, seq: 3, part: { type: "session_state", id: "s2", state: "idle" } });
    await settle();
    expect(sent.filter((m) => m.type === "session.prompt")).toEqual([expect.objectContaining({ sessionId: ID, text: "next" })]);
  });
});

describe("session list versions (GH-767)", () => {
  const listReqs = () => sent.filter((m) => m.type === "session.list") as { type: string; since?: string }[];
  const other: SessionListItem = { ...session, id: "other-1", cwd: "/p/other", title: "Other" };

  it("sends the version of the last list as since and merges the delta rows by ids", async () => {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"], version: "e:1" };
    await mountPage();
    const n = listReqs().length;
    replies["session.list"] = { delta: true, version: "e:2", ids: [ID, other.id], sessions: [other], projects: ["/p/demo", "/p/other"] };
    sessionsChanged({ type: "sessions.changed" });
    await settle();
    expect(listReqs()[n]!.since).toBe("e:1");
    expect(q('[data-cwd="/p/other"]')).not.toBeNull();
    // The next request names the new version; a delta that drops an id removes its row.
    replies["session.list"] = { delta: true, version: "e:3", ids: [ID], sessions: [], projects: ["/p/demo"] };
    sessionsChanged({ type: "sessions.changed" });
    await settle();
    expect(listReqs()[n + 1]!.since).toBe("e:2");
    expect(q('[data-cwd="/p/other"]')).toBeNull();
    expect(q(`[data-tab-id="${ID}"]`)).not.toBeNull();
  });

  it("asks for the whole list again when a delta names an id with no known row", async () => {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"], version: "e:1" };
    await mountPage();
    const n = listReqs().length;
    let calls = 0;
    replies["session.list"] = (m: { since?: string }) => (calls++, m.since ? { delta: true, version: "e:2", ids: [ID, "ghost"], sessions: [], projects: ["/p/demo"] } : { sessions: [session, other], projects: ["/p/demo", "/p/other"], version: "e:3" });
    sessionsChanged({ type: "sessions.changed" });
    await settle();
    expect(calls).toBe(2);
    expect(listReqs()[n]!.since).toBe("e:1");
    expect(listReqs()[n + 1]!.since).toBe("");
    expect(q('[data-cwd="/p/other"]')).not.toBeNull();
  });

  it("runs one list request at a time: triggers while one is in flight share one trailing request", async () => {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"], version: "e:1" };
    await mountPage();
    const n = listReqs().length;
    const gates: (() => void)[] = [];
    let inFlight = 0;
    let most = 0;
    replies["session.list"] = () => (++inFlight, (most = Math.max(most, inFlight)), new Promise((r) => gates.push(() => (inFlight--, r({ sessions: [session], projects: ["/p/demo"], version: "e:1" })))));
    for (let i = 0; i < 4; i++) sessionsChanged({ type: "sessions.changed" });
    await settle();
    expect(listReqs().length - n).toBe(1);
    gates.shift()!();
    await settle();
    expect(listReqs().length - n).toBe(2);
    gates.shift()!();
    await settle();
    expect(listReqs().length - n).toBe(2);
    expect(most).toBe(1);
  });
});
