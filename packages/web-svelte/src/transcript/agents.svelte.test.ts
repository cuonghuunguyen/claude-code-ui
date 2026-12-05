// @module-tag user-visible
// Agents button, agent map and subagent top bar (GH-36), on a view built from events.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import type { AgentLinks } from "@web/workers.ts";
import Host from "./agents-host.svelte";

const NOW = 1_800_000_000_000;
const run = (id: string, description: string, status: "running" | "done" | "error" | "stopped", parentId?: string): Part => ({
  type: "subagent",
  id,
  toolUseId: id,
  description,
  status,
  startedAt: NOW - 65_000,
  ...(status === "running" ? {} : { endedAt: NOW }),
  ...(parentId ? { parentId } : {}),
});
const view = (parts: Part[]): SessionView => parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s1", seq: i + 1, part }), emptySession());
/** a1 "Outer" (running) starts a2 "Inner" (done); a3 "Other" is done. */
const three = () => view([run("a1", "Outer", "running"), run("a2", "Inner", "done", "a1"), run("a3", "Other", "done")]);
const NO_LINKS: AgentLinks = { workers: [], closed: [] };
const WORKERS: AgentLinks = {
  coordinator: undefined,
  workers: [
    { id: "w1", name: "alpha", title: "T alpha", state: "running" },
    { id: "w2", name: "beta", title: "T beta", state: "idle" },
  ],
  closed: [{ id: "w3", name: "gamma", title: "T gamma", state: "closed" }],
};

let app: Record<string, unknown> | undefined;
const handlers = () => ({ onOpen: vi.fn(), onOpenSession: vi.fn(), onStop: vi.fn() });
type P = Record<string, unknown>;
const render = (props: P) => {
  const state = $state({ links: NO_LINKS, ...handlers(), ...props } as never) as P;
  app = mount(Host, { target: document.body, props: state as never });
  flushSync();
  return state;
};
const one = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const click = (e: HTMLElement) => {
  e.click();
  flushSync();
};
const key = (target: Element, k: string) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  flushSync();
};
const nodes = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const openMap = async () => {
  click(one("agents-button")!);
  await wait();
  flushSync();
};

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

it("shows the Agents button only with a run, a worker or a coordinator, with the number of running runs", () => {
  const p = render({ view: view([]) });
  expect(one("agents-button")).toBeNull();
  p.view = view([run("a1", "Outer", "running")]);
  flushSync();
  expect(one("agents-button")!.getAttribute("aria-label")).toBe("Agents, 1 running");
  expect(one("agents-running")!.textContent).toBe("1");
  p.view = view([run("a1", "Outer", "done")]);
  flushSync();
  expect(one("agents-button")!.getAttribute("aria-label")).toBe("Agents");
  expect(one("agents-running")).toBeNull();
  p.view = view([]);
  p.links = WORKERS;
  flushSync();
  expect(one("agents-button")!.getAttribute("aria-label")).toBe("Agents, 1 running");
});

it("the agent map is a tree: session root, nested runs under their parent, status and duration in each name, updated live", async () => {
  const p = render({ view: three() });
  await openMap();
  expect(document.querySelector('[role="tree"]')).not.toBeNull();
  expect(nodes().map((n) => [n.getAttribute("aria-level"), n.getAttribute("aria-label")])).toEqual([
    ["1", "Session"],
    ["2", "Outer, Running, 1m 05s"],
    ["3", "Inner, Done, 1m 05s"],
    ["2", "Other, Done, 1m 05s"],
  ]);
  p.view = view([run("a1", "Outer", "error"), run("a2", "Inner", "done", "a1"), run("a3", "Other", "done")]);
  flushSync();
  expect(nodes()[1]!.getAttribute("aria-label")).toMatch(/^Outer, Failed/);
});

it("tree items carry aria-expanded, aria-posinset and aria-setsize; truncated names have a tooltip", async () => {
  render({ view: three() });
  await openMap();
  expect(nodes().map((n) => [n.getAttribute("aria-expanded"), n.getAttribute("aria-posinset"), n.getAttribute("aria-setsize")])).toEqual([
    ["true", "1", "1"],
    ["true", "1", "2"],
    [null, "1", "1"],
    [null, "2", "2"],
  ]);
  expect(nodes()[1]!.querySelector("[title]")!.getAttribute("title")).toBe("Outer");
});

it("keyboard: arrows move between nodes, Enter opens that run's view and closes the map; Esc closes the map", async () => {
  const p = render({ view: three() });
  await openMap();
  expect(document.activeElement).toBe(nodes()[0]);
  key(document.activeElement!, "ArrowDown");
  key(document.activeElement!, "ArrowDown");
  expect(document.activeElement).toBe(nodes()[2]);
  key(document.activeElement!, "ArrowLeft");
  expect(document.activeElement).toBe(nodes()[1]);
  const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  const outer = vi.fn();
  document.body.addEventListener("keydown", outer);
  document.activeElement!.dispatchEvent(esc);
  flushSync();
  // Handled in the tree: it does not reach the session's Esc, which would stop the turn.
  expect(outer).not.toHaveBeenCalled();
  await wait(50);
  expect(one("agent-map")).toBeNull();

  await openMap();
  key(document.activeElement!, "End");
  key(document.activeElement!, "Enter");
  expect(p.onOpen).toHaveBeenCalledWith("a3");
  await wait(50);
  expect(one("agent-map")).toBeNull();
  document.body.removeEventListener("keydown", outer);
});

it("the root node opens the session view", async () => {
  const p = render({ view: three(), current: "a1" });
  await openMap();
  expect(document.activeElement).toBe(nodes()[1]);
  expect(nodes()[1]!.getAttribute("aria-selected")).toBe("true");
  click(nodes()[0]!);
  expect(p.onOpen).toHaveBeenCalledWith(undefined);
});

it("the agent map lists workers after the runs under Workers with name and state; Closed (n) is collapsed and expands", async () => {
  render({ view: three(), links: WORKERS });
  await openMap();
  expect(nodes().map((n) => n.getAttribute("aria-label"))).toEqual(["Session", "Outer, Running, 1m 05s", "Inner, Done, 1m 05s", "Other, Done, 1m 05s", "Workers", "alpha, worker, Running", "beta, worker, Idle", "Closed (1)"]);
  expect(all("agent-worker")[0]!.querySelector(".animate-spin")).not.toBeNull();
  expect(all("agent-node")).toHaveLength(4);
  expect(one("agent-closed")!.getAttribute("aria-expanded")).toBe("false");
  click(one("agent-closed")!);
  expect(one("agent-closed")!.getAttribute("aria-expanded")).toBe("true");
  expect(all("agent-worker").map((w) => w.getAttribute("aria-label"))).toEqual(["alpha, worker, Running", "beta, worker, Idle", "gamma, worker, Closed"]);
  for (const row of [...all("agent-worker"), one("agent-closed")!, one("agent-workers")!]) expect(row.className).toContain("pointer-coarse:min-h-11");
});

it("a worker row opens its session and closes the map first; the coordinator row too", async () => {
  const p = render({ view: view([]), links: { ...WORKERS, coordinator: { id: "c1", title: "Demo" } } });
  await openMap();
  expect(nodes()[0]!.getAttribute("aria-label")).toBe("Coordinator: Demo");
  click(all("agent-worker")[1]!);
  expect(p.onOpenSession).not.toHaveBeenCalled();
  await wait(50);
  flushSync();
  expect(p.onOpenSession).toHaveBeenCalledWith("w2");
  expect(one("agent-map")).toBeNull();
});

it("reopening the map before it finished closing does not open the picked worker", async () => {
  const p = render({ view: view([]), links: WORKERS });
  await openMap();
  click(all("agent-worker")[1]!);
  click(one("agents-button")!);
  await wait(80);
  flushSync();
  expect(p.onOpenSession).not.toHaveBeenCalled();
});

it("worker state changes update the map without reload", async () => {
  const p = render({ view: view([]), links: WORKERS });
  await openMap();
  p.links = { workers: [{ id: "w1", name: "alpha", title: "T alpha", state: "needs_input" }, WORKERS.workers[1]!], closed: [] };
  flushSync();
  expect(all("agent-worker").map((w) => w.getAttribute("aria-label"))).toEqual(["alpha, worker, Needs input", "beta, worker, Idle"]);
  expect(one("agent-closed")).toBeNull();
});

it("top bar: parent / description, status, Back to the parent, Children list; the run of a child has no Children", async () => {
  const v = three();
  const p = render({ view: v, run: v.parts.get("a1"), current: "a1" });
  expect(one("subagent-title")!.textContent).toBe("Outer");
  expect(one("subagent-status")!.textContent).toMatch(/^Running/);
  expect(one("subagent-status")!.textContent).toContain("1m 05s");
  expect(one("subagent-back")!.getAttribute("aria-label")).toBe("Back to session");
  click(one("subagent-back")!);
  expect(p.onOpen).toHaveBeenCalledWith(undefined);
  click(one("subagent-children")!);
  await wait();
  flushSync();
  expect(all("subagent-child").map((c) => c.textContent)).toEqual([expect.stringContaining("Inner")]);
  click(all("subagent-child")[0]!);
  expect(p.onOpen).toHaveBeenLastCalledWith("a2");
  unmount(app!);
  document.body.innerHTML = "";
  render({ view: v, run: v.parts.get("a2"), current: "a2" });
  expect(one("subagent-children")).toBeNull();
  expect(one("subagent-back")!.getAttribute("aria-label")).toBe("Back to Outer");
});

it("a stopped run reads Stopped in the top bar", () => {
  const v = view([run("a1", "Outer", "stopped")]);
  render({ view: v, run: v.parts.get("a1") });
  expect(one("subagent-status")!.textContent).toMatch(/^Stopped/);
});

it("not-promptable notice: Back, Stop agent while running with pending state and error; hidden once ended", () => {
  const v = view([run("a1", "Outer", "running")]);
  const p = render({ view: v, run: v.parts.get("a1") });
  expect(one("not-promptable")!.textContent).toContain("Subagent runs cannot be prompted.");
  click(one("stop-agent")!);
  expect(p.onStop).toHaveBeenCalledWith("a1");
  p.stopping = true;
  flushSync();
  expect(one("stop-agent")!.hasAttribute("disabled")).toBe(true);
  p.stopping = false;
  p.error = "no running subagent run with that ID";
  flushSync();
  expect(one("stop-agent")!.hasAttribute("disabled")).toBe(false);
  expect(one("not-promptable")!.querySelector('[role="alert"]')!.textContent).toBe("no running subagent run with that ID");
  click(one("not-promptable-back")!);
  expect(p.onOpen).toHaveBeenCalledWith(undefined);
  const ended = view([run("a1", "Outer", "error")]);
  p.view = ended;
  p.run = ended.parts.get("a1");
  flushSync();
  expect(one("stop-agent")).toBeNull();
});
