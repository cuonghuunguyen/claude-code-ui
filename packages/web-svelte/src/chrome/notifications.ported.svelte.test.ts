// @module-tag user-visible
// Ported from packages/web/src/notifications.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import type { ComponentProps } from "svelte";
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Described, Card } from "@web/notify.ts";
import NotificationStack from "./notifications.svelte";
import NotificationsHost from "./notifications-test-host.svelte";
import type { notifications } from "./notifications.svelte.ts";
import { type CardItem } from "./notifications.types.ts";
import { applyEvent, emptySession } from "@web/store.ts";

const el = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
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
const noop = () => {};
type Handlers = Partial<ComponentProps<typeof NotificationStack>>;
async function show(items: CardItem[], h: Handlers = {}) {
  const props = { items, now: 0, focusTick: 0, hidden: false, onRespond: vi.fn(async () => ({ settled: true })), onOpenFocus: vi.fn(), onOpenSession: vi.fn(), onDismiss: vi.fn(), onOpenAll: vi.fn(), restoreFocus: vi.fn(), ...h };
  root.render(NotificationStack, { ...props }); await settle();
  return props;
}
const q = (s: string) => el.querySelector<HTMLElement>(s)!;
const qa = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
const button = (name: string | RegExp, within: ParentNode = el) => [...within.querySelectorAll<HTMLElement>("button")].find((b) => (typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? "")))!;
const key = (target: Element, k: string, init: KeyboardEventInit = {}) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init })));

it("a request whose render has not landed yet still makes its card: the hook waits for the view to hold the part", async () => {
  const part = { type: "permission_request", id: "r1", requestId: "r1", toolUseId: "t", tool: "Bash", input: { command: "npm test" }, suggestions: [], settled: false } as never;
  const list = [{ id: "b", cwd: "/p", state: "idle", title: "B", lastActivity: 0, archived: false, transcript: true }] as never;
  let api!: ReturnType<typeof notifications>;
  const host = (views: Record<string, ReturnType<typeof emptySession>>) => root.render(NotificationsHost, { views, list, onApi: (a: typeof api) => (api = a) });
  host({ b: emptySession() }); await settle();
  await api.observe({ type: "event", sessionId: "b", seq: 1, part }, true); await settle();
  await vi.advanceTimersByTime(120); await settle();
  expect(q('[data-testid="n"]').textContent).toBe("0");
  const view = applyEvent(emptySession(), { type: "event", sessionId: "b", seq: 1, part });
  host({ b: view }); await settle();
  await vi.advanceTimersByTime(120); await settle();
  expect(q('[data-testid="n"]').textContent).toBe("1");
});

it("a card that leaves with the focused button inside it does not pause the next finished card's 8 s timer", async () => {
  const onDismiss = vi.fn();
  await show([item("b")], { onDismiss });
  button("Allow once")!.focus(); await settle();
  // Answered elsewhere: the card goes, no blur fires on a removed element.
  await show([], { onDismiss });
  await show([item("e", "finished", { body: "ok" })], { onDismiss });
  expect(q("section").contains(document.activeElement)).toBe(false);
  await vi.advanceTimersByTime(8500); await settle();
  expect(onDismiss).toHaveBeenCalledWith("e");
});

it("a card removed under the pointer does not keep the next finished card up: hover is read at the tick", async () => {
  const onDismiss = vi.fn();
  // jsdom has no :hover; the pointer is "over" the first card only while it exists.
  let over = true;
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, s: string) {
    return s === ":hover" ? over && !!this.querySelector("article") : matches.call(this, s);
  });
  await show([item("e", "finished", { body: "ok" })], { onDismiss });
  // The real pointer: it enters the card (React's enter and leave come from mouseover and mouseout), then the card goes under it.
  q("article").dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })); await settle();
  await show([], { onDismiss });
  over = false;
  await show([item("f", "finished", { body: "ok" })], { onDismiss });
  await vi.advanceTimersByTime(8500); await settle();
  expect(onDismiss).toHaveBeenCalledWith("f");
});

it("a focused Allow once does not carry over to the session's next request: focus goes to Open in Focus, never an answer button", async () => {
  const alpha = item("b", "permission", { requestId: "alpha", body: "alpha" });
  const beta = item("b", "permission", { requestId: "beta", body: "beta" });
  const h = await show([beta]);
  const first = button("Allow once")!;
  first.focus(); await settle();
  await show([alpha], { onRespond: h.onRespond });
  const now = button("Allow once")!;
  expect(now).not.toBe(first);
  expect(now.getAttribute("aria-label")).toContain("alpha");
  expect(document.activeElement).toBe(button("Open in Focus"));
  expect(document.activeElement?.textContent).not.toMatch(/Allow once|Deny/);
  expect(h.onRespond).not.toHaveBeenCalled();
});

it("focus that left the cards on its own is not pulled back into a card when another card arrives, and Finished timers resume", async () => {
  const h = await show([item("a")]);
  button("Deny")!.focus(); await settle();
  button("Deny")!.blur(); await settle();
  expect(document.activeElement).toBe(document.body);
  await show([item("a"), item("b", "finished")], { onDismiss: h.onDismiss });
  expect(document.activeElement).toBe(document.body);
  expect(el.contains(document.activeElement)).toBe(false);
  await vi.advanceTimersByTime(9000); await settle();
  expect(h.onDismiss).toHaveBeenCalledWith("b");
});

it("a finished card that does not fit is not announced either: only what shows is said", async () => {
  const perm = (id: string) => ({ type: "permission_request", id, requestId: id, toolUseId: `t-${id}`, tool: "Read", input: { file_path: "a" }, suggestions: [], settled: false }) as never;
  const said: string[] = [];
  async function run(waiting: string[]) {
    said.length = 0;
    const ids = [...waiting, "4"];
    const list = ids.map((id: string) => ({ id, cwd: "/p", state: "idle", title: id, lastActivity: 0, archived: false, transcript: true })) as never;
    const views = Object.fromEntries(ids.map((id: string) => [id, waiting.includes(id) ? applyEvent(emptySession(), { type: "event", sessionId: id, seq: 1, part: perm(`r${id}`) }) : emptySession()]));
    let api!: ReturnType<typeof notifications>;
    // A fresh host per run (React keyed it by the waiting ids).
    root.render(null);
    root.render(NotificationsHost, { views, list, onCard: (c: Card) => said.push(`${c.sessionId}:${c.kind}`), onApi: (a: typeof api) => (api = a) }); await settle();
    for (const id of waiting) { await api.observe({ type: "event", sessionId: id, seq: 1, part: perm(`r${id}`) }, true); await settle(); }
    await vi.advanceTimersByTime(10); await settle();
    const state = (s: string) => ({ type: "session_state", id: "st", state: s }) as never;
    await api.observe({ type: "event", sessionId: "4", seq: 2, part: state("running") }, true); await settle();
    await api.observe({ type: "event", sessionId: "4", seq: 3, part: state("idle") }, true); await settle();
    await vi.advanceTimersByTime(1600); await settle();
  }
  // Three waiting cards fill the stack: the finished card is dropped, so it is not said.
  await run(["1", "2", "3"]);
  expect(said).toEqual(["1:permission", "2:permission", "3:permission"]);
  // With room for it, it is said.
  await run(["1", "2"]);
  expect(said).toEqual(["1:permission", "2:permission", "4:finished"]);
});

it.each([
  ["notify", {}, "e:finished:stay"],
  ["silent", {}, ""],
  // The usage limit stopped the run: it failed.
  ["silent", { limitStop: {} }, "e:finished"],
  // It continues later: not the end of the run.
  ["silent", { limitStop: {}, continueAt: 9 }, ""],
  ["notify", { limitStop: {}, continueAt: 9 }, "e:finished"],
] as const)("the end of a scheduled run, %s with %j, makes the card `%s`; work that goes on removes one that stays", async (run, view, card) => {
  const list = [{ id: "e", cwd: "/p", state: "idle", title: "E", lastActivity: 0, archived: false, transcript: true }] as never;
  let api!: ReturnType<typeof notifications>;
  root.render(NotificationsHost, { views: { e: { ...emptySession(), ...view } }, list, onApi: (a: typeof api) => (api = a) }); await settle();
  const state = (seq: number, state: string, o = {}) => api.observe({ type: "event", sessionId: "e", seq, part: { type: "session_state", id: "st", state, ...o } as never }, true);
  state(1, "running");
  state(2, "idle", { run });
  await vi.advanceTimersByTime(1600); await settle();
  expect(api.cards.map((c) => `${c.sessionId}:${c.kind}${c.stay ? ":stay" : ""}`).join()).toBe(card);
  if (!card.endsWith("stay")) return;
  state(3, "running"); await settle();
  expect(api.cards).toEqual([]);
});
