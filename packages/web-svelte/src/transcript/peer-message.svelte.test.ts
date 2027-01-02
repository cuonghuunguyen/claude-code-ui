// @module-tag user-visible
// Peer messages (docs/spec.md "Peer links"): their own row with a link to the other session, not a user prompt.
import { flushSync, mount, unmount } from "svelte";
import { PEER_LINK, peerMessageText, type Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Host from "./peer-message-host.svelte";

const noop = () => {};
const session = { id: "s1", cwd: "/tmp/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] };
const view = (parts: Part[]): SessionView => parts.reduce((s, part) => applyEvent(s, { type: "event", sessionId: "s1", seq: s.lastSeq + 1, part }), emptySession());
const open = vi.fn();
const source = { open, title: (id: string) => (id === "sa" ? "Build the API" : undefined) };
let app: Record<string, unknown> | undefined;
let el: HTMLElement;
const show = async (parts: Part[]) => {
  const props = { scrollKey: 0, onInserted: noop, connected: true, session, view: view(parts), models: [], onModel: noop, onMode: noop, onEffort: noop, onUpload: async () => "", onPrompt: async () => {}, onSearch: async () => [], onInterrupt: noop, onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }), onRewind: async () => {}, onRespond: noop, onAnswer: noop, source };
  app = mount(Host, { target: el, props: props as never });
  flushSync();
  await Promise.resolve();
  flushSync();
};
const all = (id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const row = (direction: string) => el.querySelector<HTMLElement>(`[data-testid="peer-message"][data-direction="${direction}"]`)!;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
  el = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  el.remove();
  open.mockClear();
});

const send = (id: string, output: unknown, isError = false, text = "schema is ready"): Part[] => [
  { type: "tool_call", id, toolUseId: id, tool: "mcp__orchestration__peer_send", input: { to: "b", text }, status: isError ? "error" : "done" },
  { type: "tool_result", id: `${id}:result`, toolUseId: id, output: typeof output === "string" ? output : JSON.stringify(output), isError },
];

it("shows a received message and the peer link as their own rows, with no Copy or Rewind, and opens the sender", async () => {
  await show([
    { type: "user_text", id: "u1", text: peerMessageText({ from: "sa", name: "a", wake: true, waits: false, text: "the schema changed" }), images: [] },
    { type: "user_text", id: "u2", text: `${PEER_LINK} Your coordinator linked you with other workers. Topic: API\n- a: the API. Write to it when: the schema changes.`, images: [] },
  ]);
  expect(row("from").textContent).toContain("Message from worker a");
  expect(row("from").textContent).toContain("the schema changed");
  expect(row("from").textContent).not.toContain("claude-ui peer message");
  expect(row("link").textContent).toContain("Peer link");
  expect(row("link").textContent).toContain("Topic: API");
  expect(all("user-message")).toHaveLength(0);
  expect(el.textContent).not.toContain("Copy");
  expect(el.querySelector('[aria-label*="Rewind"], [title*="Rewind"]')).toBeNull();
  const link = row("from").querySelector<HTMLButtonElement>('[data-testid="peer-session-link"]')!;
  expect(link.title).toBe("Build the API");
  link.click();
  expect(open).toHaveBeenCalledWith("sa");
});

it("shows a sent message with what happened to it, the reply, and a link to the receiver", async () => {
  await show([
    ...send("t1", { to: "b", sessionId: "sb", delivered: "wake" }),
    ...send("t2", { to: "b", sessionId: "sb", delivered: "waiting", note: "2 workers run" }),
    ...send("t3", { to: "b", sessionId: "sb", delivered: "running turn", reply: "use version 2" }),
    ...send("t4", { to: "b", sessionId: "sb", delivered: "running turn", timedOut: true }),
  ]);
  const rows = all("peer-message");
  expect(rows.map((r) => r.dataset.direction)).toEqual(["to", "to", "to", "to"]);
  expect(rows[0]!.textContent).toContain("Message to worker b");
  expect(rows[0]!.textContent).toContain("schema is ready");
  expect(all("peer-status").map((s) => s.textContent!.trim())).toEqual(["Woke it", "Waits for a free place", "Got a reply", "No reply in 10 minutes"]);
  expect(rows[2]!.textContent).toContain("use version 2");
  rows[0]!.querySelector<HTMLButtonElement>('[data-testid="peer-session-link"]')!.click();
  expect(open).toHaveBeenCalledWith("sb");
});

it("shows why a message was refused, without a link", async () => {
  await show(send("t1", "b was stopped by the user or its coordinator and is not woken. Report to your coordinator.", true));
  expect(row("to").querySelector('[data-testid="peer-status"]')!.textContent).toContain("was stopped by the user");
  expect(row("to").querySelector('[data-testid="peer-session-link"]')).toBeNull();
});

it("folds a long message behind Show more", async () => {
  await show(send("t1", { to: "b", sessionId: "sb", delivered: "running turn" }, false, "line\n\n".repeat(10)));
  const more = row("to").querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  expect(more.textContent).toContain("Show more");
  more.click();
  flushSync();
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(more.textContent).toContain("Show less");
});
