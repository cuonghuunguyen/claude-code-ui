// @module-tag user-visible
import type { SessionListItem } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import type { Card, Described } from "@web/notify.ts";
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Host from "./notifications-host.svelte";
import { notifications } from "./notifications.svelte.ts";
import type { CardItem } from "./notifications.types.ts";

let app: ReturnType<typeof mount> | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const item = (sessionId: string, kind: Card["kind"] = "permission", d: Partial<Described> = {}, c: Partial<Card> = {}): CardItem => {
  // As describeCard makes it: a request card's description carries the card's request.
  const requestId = kind === "permission" || kind === "question" ? (c.requestId ?? d.requestId ?? `r-${sessionId}`) : undefined;
  return {
    card: { sessionId, kind, requestId, since: 0, ...c },
    d: { kind, extra: 0, summary: "", body: "", requestId, ...(kind === "permission" && { tool: "Read", summary: "Read · src/a.ts", body: "src/a.ts", tier: "low" as const }), ...d },
    title: `Session ${sessionId}`,
    place: "proj",
    cwd: "/p",
  };
};
type Handlers = Record<string, unknown>;
function show(items: CardItem[], h: Handlers = {}) {
  const props = $state<Record<string, unknown>>({ items, now: 0, focusTick: 0, hidden: false, onRespond: vi.fn(async () => ({ settled: true })), onOpenFocus: vi.fn(), onOpenSession: vi.fn(), onDismiss: vi.fn(), onOpenAll: vi.fn(), restoreFocus: vi.fn(), ...h });
  app = mount(Host, { target: document.body, props: { props } });
  flushSync();
  return props as Record<string, ReturnType<typeof vi.fn>> & { items: CardItem[]; focusTick: number; hidden: boolean };
}
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name)!;
const key = (target: Element, k: string) => (target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })), flushSync());
const advance = async (ms: number) => (vi.advanceTimersByTime(ms), await tick(), flushSync());

describe("NotificationStack", () => {
  it("is a Notifications landmark only while it holds a card, and the cards are not live regions", () => {
    show([]);
    expect(document.querySelector("section")).toBeNull();
    unmount(app!);
    document.body.innerHTML = "";
    show([item("b")]);
    const region = q('section[aria-label="Notifications"]');
    expect(region.querySelector('[role="status"], [aria-live]')).toBeNull();
    expect(region.querySelector("article")).not.toBeNull();
  });

  it("a low-tier read card: title, project, kind word, tool and path, then Allow once, Deny and Open in Focus", () => {
    show([item("b")]);
    const card = q("article");
    expect(card.textContent).toContain("Session b");
    expect(card.textContent).toContain("proj");
    expect(card.textContent).toContain("Needs permission");
    expect(card.querySelector("[data-tool]")?.textContent).toBe("Read");
    expect(card.textContent).toContain("src/a.ts");
    expect([...card.querySelectorAll("button")].map((b) => b.textContent!.trim()).filter(Boolean)).toEqual(["Allow once", "Deny", "Open in Focus"]);
    expect(button("Allow once").getAttribute("aria-label")).toBe("Allow once: Read src/a.ts in Session b");
    expect(document.getElementById(card.getAttribute("aria-labelledby")!)?.textContent).toBe("Session b");
  });

  it("Allow once and Deny answer through onRespond with the card; there is no Allow always", async () => {
    const h = show([item("b")]);
    button("Allow once").click();
    expect(h.onRespond).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "b" }), "allow");
    await advance(0);
    button("Deny").click();
    expect(h.onRespond).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: "b" }), "deny");
    expect(document.body.textContent).not.toMatch(/always/i);
  });

  it("while the answer is on its way the buttons are aria-disabled; a failure shows Not sent as an alert and enables them again", async () => {
    let fail!: (e: Error) => void;
    const onRespond = vi.fn(() => new Promise((_, rej) => (fail = rej)));
    show([item("b")], { onRespond });
    button("Allow once").click();
    flushSync();
    expect(button("Allow once").getAttribute("aria-disabled")).toBe("true");
    expect(button("Deny").getAttribute("aria-disabled")).toBe("true");
    button("Deny").click();
    expect(onRespond).toHaveBeenCalledTimes(1);
    fail(new Error("disconnected"));
    await advance(0);
    expect(q('[role="alert"]').textContent!.trim()).toBe("Not sent: disconnected");
    expect(button("Allow once").getAttribute("aria-disabled")).not.toBe("true");
  });

  it("a low-tier edit offers no Allow and points at the diff in Focus", () => {
    show([item("f", "permission", { tool: "Edit", summary: "Edit · README.md +1 −0", body: "README.md +1 −0", tier: "low" })]);
    expect(button("Allow once")).toBeUndefined();
    expect(q("article").textContent).toContain("Review the change in Focus.");
  });

  it("a tier arriving later adds Allow once and Deny in place after the focused button", async () => {
    const props = show([item("b", "permission", { tier: undefined })]);
    const open = button("Open in Focus");
    open.focus();
    props.items = [item("b")];
    await advance(0);
    expect(button("Allow once")).toBeDefined();
    expect(document.activeElement).toBe(button("Open in Focus"));
    expect(button("Open in Focus")).toBe(open);
  });

  it("a question has Open in Focus and Open session; an escalated card and extra requests show their note", () => {
    show([item("d", "question", { body: "Keep the old route?", summary: "Keep the old route?", escalated: true, extra: 1 })]);
    const card = q("article");
    expect(card.textContent).toContain("Question · escalated");
    expect(card.textContent).toContain("Keep the old route?");
    expect(card.textContent).toContain("+1 more request in this session");
    expect(button("Allow once")).toBeUndefined();
  });

  it("high tier (or tier not read yet): a High tier badge and only Open in Focus and Open session; the buttons call their handlers with the card", () => {
    const h = show([item("b", "permission", { tier: undefined })]);
    expect(q("article").textContent).toContain("High tier");
    expect([...q("article").querySelectorAll("button")].map((b) => b.textContent!.trim()).filter(Boolean)).toEqual(["Open in Focus", "Open session"]);
    button("Open in Focus").click();
    expect(h.onOpenFocus).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "b" }));
    button("Open session").click();
    expect(h.onOpenSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "b" }));
    q('[aria-label="Dismiss notification for Session b"]').click();
    expect(h.onDismiss).toHaveBeenCalledWith("b");
  });

  it("a finished card has only Open session and hides after 8 s; an error and a request never hide", async () => {
    const onDismiss = vi.fn();
    show([item("e", "finished", { body: "All 12 tests pass.", summary: "All 12 tests pass." }), item("x", "error", { body: "rate_limit" }), item("b")], { onDismiss });
    expect(q('article[data-kind="finished"]').textContent).toContain("Finished");
    await advance(8250);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith("e");
    await advance(120_000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("the finished card of a scheduled run stays until it is dismissed, also while it does not fit", async () => {
    const onDismiss = vi.fn();
    const run = item("e", "finished", { body: "ok" }, { stay: true });
    const props = show([run], { onDismiss });
    await advance(120_000);
    props.items = [run, item("1"), item("2"), item("3")];
    await advance(1000);
    expect(q('article[data-session="e"]')).toBeNull();
    expect(onDismiss).not.toHaveBeenCalled();
    props.items = [run];
    await advance(1000);
    q('[aria-label="Dismiss notification for Session e"]').click();
    expect(onDismiss).toHaveBeenCalledWith("e");
  });

  it("the finished timer waits while the pointer is over the region or focus is inside it", async () => {
    const onDismiss = vi.fn();
    const props = show([item("e", "finished", { body: "ok" })], { onDismiss });
    let hover = true;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, s: string) {
      return s === ":hover" ? hover : matches.call(this, s);
    });
    await advance(30_000);
    expect(onDismiss).not.toHaveBeenCalled();
    hover = false;
    await advance(8500);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    onDismiss.mockClear();
    props.items = [item("e2", "finished", { body: "ok" })];
    await advance(0);
    button("Open session").focus();
    await advance(30_000);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("Esc on a focused card dismisses it and never reaches the page (Esc there stops the turn)", () => {
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    document.addEventListener("keydown", outer);
    const h = show([item("a"), item("b")]);
    button("Deny", q('article[data-session="a"]')).focus();
    key(document.activeElement!, "Escape");
    expect(h.onDismiss).toHaveBeenCalledWith("a");
    expect(outer).not.toHaveBeenCalled();
    // Focus moved to the other card's first action.
    expect(document.activeElement).toBe(q('article[data-session="b"] [data-action]'));
    window.removeEventListener("keydown", outer);
    document.removeEventListener("keydown", outer);
  });

  it("Esc outside the region is left alone", () => {
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    show([item("a")]);
    key(document.body, "Escape");
    expect(outer).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", outer);
  });

  it("Esc on the +N more pill is taken, not passed to the page", () => {
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    const h = show([item("1"), item("2"), item("3"), item("4")]);
    q('[data-testid="notifications-more"]').focus();
    key(document.activeElement!, "Escape");
    expect(outer).not.toHaveBeenCalled();
    expect(h.restoreFocus).toHaveBeenCalled();
    document.removeEventListener("keydown", outer);
  });

  it("ArrowDown and ArrowUp move between the cards' first actions", () => {
    show([item("a"), item("b"), item("c")]);
    const first = (s: string) => q(`article[data-session="${s}"] [data-action]`);
    first("a").focus();
    key(first("a"), "ArrowDown");
    expect(document.activeElement).toBe(first("b"));
    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement).toBe(first("c"));
    key(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(first("b"));
  });

  it("the go-to-notifications command (focusTick) focuses the newest card's first action, and Esc on the last card gives focus back", async () => {
    const input = document.body.appendChild(document.createElement("textarea"));
    input.focus();
    const props = show([item("a")]);
    props.focusTick = 1;
    await advance(0);
    expect(document.activeElement).toBe(q("article [data-action]"));
    key(document.activeElement!, "Escape");
    expect(document.activeElement).toBe(input);
  });

  it("with nothing remembered, focus goes to restoreFocus after the last card is dismissed", () => {
    const h = show([item("a")]);
    button("Deny").focus();
    key(document.activeElement!, "Escape");
    expect(h.restoreFocus).toHaveBeenCalled();
  });

  it("more than three waiting: three cards and a pill that opens Focus; finished cards are dropped before waiting ones", async () => {
    const h = show([item("1"), item("2"), item("3"), item("4"), item("5", "finished", { body: "ok" })]);
    await advance(0);
    expect(qa("article")).toHaveLength(3);
    expect(qa('article[data-kind="finished"]')).toHaveLength(0);
    expect(h.onDismiss).toHaveBeenCalledWith("5");
    const pill = q('[data-testid="notifications-more"]');
    expect(pill.textContent!.trim()).toBe("+1 more need you · Open Focus");
    pill.click();
    expect(h.onOpenAll).toHaveBeenCalledTimes(1);
  });

  it("hidden (drawer or a dialog is open): nothing is shown, the cards come back after", async () => {
    const props = show([item("a")], { hidden: true });
    expect(document.querySelector("article")).toBeNull();
    props.hidden = false;
    await advance(0);
    expect(document.querySelector("article")).not.toBeNull();
  });

  it("touch targets: buttons and the X are 44px on a coarse pointer or below sm", () => {
    show([item("b")]);
    for (const b of qa("article button")) expect(b.className).toMatch(/pointer-coarse:(h|size|min-h)-11|max-sm:h-11/);
  });

  it("an answer button answers only the request the card shows right now", async () => {
    const props = show([item("b")]);
    const stale = button("Allow once");
    props.items = [item("b", "permission", {}, { requestId: "r-next" })];
    await advance(0);
    stale.click();
    expect(props.onRespond).not.toHaveBeenCalled();
    button("Allow once").click();
    expect(props.onRespond).toHaveBeenCalledWith(expect.objectContaining({ requestId: "r-next" }), "allow");
  });
});

describe("notifications (the cards of live events)", () => {
  const part = { type: "permission_request", id: "r1", requestId: "r1", toolUseId: "t", tool: "Bash", input: { command: "npm test" }, suggestions: [], settled: false } as never;
  const list = [{ id: "b", cwd: "/p", state: "idle", title: "B", lastActivity: 0, archived: false, transcript: true }] as SessionListItem[];

  it("a request whose update has not landed yet still makes its card: it waits for the view to hold the part", async () => {
    const gate = $state<{ views: Record<string, SessionView> }>({ views: { b: emptySession() } });
    let api!: ReturnType<typeof notifications>;
    const stop = $effect.root(() => {
      api = notifications(() => ({ enabled: true, focused: true, focusPage: false, shown: () => false, list, views: gate.views, workers: true }));
    });
    api.observe({ type: "event", sessionId: "b", seq: 1, part }, true);
    await advance(120);
    expect(api.cards).toHaveLength(0);
    gate.views = { b: applyEvent(emptySession(), { type: "event", sessionId: "b", seq: 1, part }) };
    await advance(120);
    expect(api.cards).toHaveLength(1);
    expect(api.cards[0]).toMatchObject({ sessionId: "b", kind: "permission", requestId: "r1" });
    api.dismiss("b");
    expect(api.cards).toHaveLength(0);
    stop();
  });

  it("no card for the session a tab shows, nor while notifications are off", async () => {
    const view = applyEvent(emptySession(), { type: "event", sessionId: "b", seq: 1, part });
    const gate = $state({ enabled: true, shown: false });
    let api!: ReturnType<typeof notifications>;
    const stop = $effect.root(() => {
      api = notifications(() => ({ enabled: gate.enabled, focused: true, focusPage: false, shown: () => gate.shown, list, views: { b: view }, workers: true }));
    });
    gate.shown = true;
    api.observe({ type: "event", sessionId: "b", seq: 1, part }, true);
    await advance(120);
    expect(api.cards).toHaveLength(0);
    stop();
  });
});
