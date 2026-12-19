// @module-tag user-visible
// @vitest-environment jsdom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import Panel from "./assistant-watched-sessions.svelte";

const row = (id: string, over: Partial<SessionListItem> = {}): SessionListItem => ({ id, cwd: "/work/billing", title: `Title ${id}`, state: "idle", model: "m", permissionMode: "default", effort: "default", permissionModes: [], lastActivity: 0, archived: false, transcript: true, watchedBy: "as1", ...over });
let app: Record<string, unknown> | undefined;
const render = (sessions: SessionListItem[], onUnwatch = vi.fn(async () => ({}))) => {
  app = mount(Panel, { target: document.body, props: { sessions, stateOf: (s: SessionListItem) => s.state, onOpen: () => {}, onUnwatch } });
  flushSync();
  return onUnwatch;
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const tick = async () => {
  await new Promise((r) => setTimeout(r));
  flushSync();
};
const openPanel = async () => {
  q("assistant-watching")!.click();
  await tick();
};
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

it("lists each watched session with title, project and state; Unwatch sends that session", async () => {
  const onUnwatch = render([row("w1", { state: "running" }), row("w2")]);
  expect(q("assistant-watching")!.textContent).toContain("Watching 2");
  await openPanel();
  const rows = [...document.querySelectorAll('[data-testid="watched-session-row"]')];
  expect(rows.map((r) => r.getAttribute("data-session-id"))).toEqual(["w1", "w2"]);
  expect(rows[0]!.textContent).toContain("Title w1");
  expect(rows[0]!.textContent).toContain("billing");
  expect(rows[0]!.textContent).toContain("running");
  rows[0]!.querySelector<HTMLElement>('[data-testid="watched-session-unwatch"]')!.click();
  expect(onUnwatch).toHaveBeenCalledWith(["w1"]);
});

it("Unwatch all asks once more, then sends without ids", async () => {
  const onUnwatch = render([row("w1"), row("w2")]);
  await openPanel();
  q("watched-unwatch-all")!.click();
  await tick();
  expect(onUnwatch).not.toHaveBeenCalled();
  expect(q("watched-unwatch-all")!.textContent).toContain("Unwatch all 2?");
  q("watched-unwatch-all")!.click();
  expect(onUnwatch).toHaveBeenCalledWith(undefined);
});

it("renders nothing without watched sessions", () => {
  render([]);
  expect(q("assistant-watching")).toBeNull();
});
