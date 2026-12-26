// @module-tag user-visible
// GH-684: an OpenCode session offers its agents (build, plan, custom) in a chooser of their own, next to the permission chooser.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { ALL_CAPABILITIES, type EngineCapabilities } from "@claude-ui/protocol";
import { agentLabel, nextAgent } from "@web/toolbar-logic.ts";
import Toolbar from "./toolbar.svelte";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
Element.prototype.scrollIntoView ??= () => {};

const OPENCODE: EngineCapabilities = { ...ALL_CAPABILITIES, permissionModes: ["default", "acceptEdits", "bypassPermissions"], agents: true, effort: false };
const AGENTS = [{ name: "build" }, { name: "plan", description: "Plans, does not edit" }, { name: "review", description: "Reviews code" }];
let app: ReturnType<typeof mount> | undefined;
const stop = () => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
};
afterEach(stop);

const phone = (on: boolean) => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("40rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  return () => void (window.matchMedia = mm);
};
const tick = async () => {
  flushSync();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
};

function render(over: Record<string, unknown> = {}) {
  const props = {
    models: [{ value: "default", displayName: "Default (recommended)", description: "" }],
    caps: OPENCODE,
    model: "default",
    onModel: () => {},
    effort: "default",
    onEffort: () => {},
    mode: "default",
    modes: ["default", "acceptEdits"],
    onMode: () => {},
    agent: "plan",
    agentList: AGENTS,
    onAgent: () => {},
    onAttach: () => {},
    state: "idle",
    hasInput: false,
    onSend: () => {},
    onStop: () => {},
    onFocusLost: () => {},
    ...over,
  };
  app = mount(Toolbar, { target: document.body, props: props as never });
  flushSync();
  return (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
/** bits-ui selects on pointerup (a plain click does not). */
const pick = async (o: HTMLElement) => {
  o.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  o.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse" }));
  await tick();
};
const text = (e: Element) => e.textContent!.replace(/\s+/g, " ").trim();

it("nextAgent wraps around and starts at the first for an unknown agent", () => {
  expect(nextAgent(["build", "plan", "review"], "build")).toBe("plan");
  expect(nextAgent(["build", "plan", "review"], "review")).toBe("build");
  expect(nextAgent(["build", "plan"], "gone")).toBe("build");
  expect(nextAgent([], "build")).toBe("build");
  expect(agentLabel("review")).toBe("Review");
});

it("an Engine with agents shows the agent chooser before the permission chooser", () => {
  const q = render();
  const agent = q("agent-select")!;
  expect(agent.compareDocumentPosition(q("mode-select")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(agent.textContent).toContain("Plan");
  expect(agent.getAttribute("aria-label")).toBe("Plan, Agent (Shift+Tab)");
  expect(q("mode-select")!.getAttribute("aria-label")).not.toContain("Shift+Tab");
});

it("picking an agent calls onAgent; the options carry the agent's description", async () => {
  const onAgent = vi.fn();
  const q = render({ onAgent });
  q("agent-select")!.click();
  await tick();
  expect(options().map((o) => text(o))).toEqual(["Build", "Plan", "Review"]);
  expect(options().map((o) => o.getAttribute("title"))).toEqual([null, "Plans, does not edit", "Reviews code"]);
  await pick(options()[2]!);
  expect(onAgent).toHaveBeenCalledWith("review");
});

it("no agent chooser without the flag or without agents; the permission chooser keeps its shortcut then", () => {
  const a = render({ caps: { ...OPENCODE, agents: undefined } });
  expect(a("agent-select")).toBeNull();
  expect(a("mode-select")!.getAttribute("aria-label")).toContain("Shift+Tab");
  stop();
  const c = render({ caps: { ...OPENCODE, agents: undefined }, onAgent: undefined });
  expect(c("agent-select")).toBeNull();
});

it("GH-684: after a failed list the chooser adds a Retry entry that asks again", async () => {
  const onRetryAgents = vi.fn();
  const onAgent = vi.fn();
  const q = render({ agentList: [], agent: "plan", agentsFailed: true, onRetryAgents, onAgent });
  expect(q("agent-select")!.textContent).toContain("Plan");
  q("agent-select")!.click();
  await tick();
  expect(options().map((o) => text(o))).toEqual(["Plan", "Retry loading agents"]);
  await pick(options()[1]!);
  expect(onRetryAgents).toHaveBeenCalledTimes(1);
  expect(onAgent).not.toHaveBeenCalled();
});

it("the permission chooser of an OpenCode session offers no Plan mode", async () => {
  const q = render();
  q("mode-select")!.click();
  await tick();
  expect(options().map((o) => text(o))).toEqual(["Ask before edits", "Edit automatically"]);
});

it("phone: the settings chip reads Agent · Mode · Model and its popover starts with the agent chooser", async () => {
  const back = phone(true);
  try {
    const q = render();
    expect(q("agent-select")).toBeNull();
    const chip = q("session-settings")!;
    expect(text(chip)).toMatch(/^Plan · Ask · Default model/);
    expect(chip.getAttribute("aria-label")!.startsWith(text(chip))).toBe(true);
    expect(chip.getAttribute("aria-label")).toContain("agent Plan");
    chip.click();
    await tick();
    const popup = document.querySelector<HTMLElement>('[data-testid="session-settings-popup"]')!;
    expect(popup.querySelector<HTMLElement>("[data-testid]")!.getAttribute("data-testid")).toBe("agent-select");
  } finally {
    back();
  }
});

it("send button: idle with no input is disabled; with input it sends", () => {
  const onSend = vi.fn();
  const q = render({ onSend });
  expect((q("send") as HTMLButtonElement).disabled).toBe(true);
  stop();
  const q2 = render({ onSend, hasInput: true });
  q2("send")!.click();
  expect(onSend).toHaveBeenCalledTimes(1);
});

it("a slash command opens a chooser once: one that mounts again later does not open by itself (GH-1310)", async () => {
  const withEffort = { value: "a", displayName: "A", description: "", supportsEffort: true, supportedEffortLevels: ["low", "high"] };
  const plain = { value: "b", displayName: "B", description: "" };
  const props = $state<Record<string, unknown>>({
    models: [withEffort, plain],
    caps: { ...OPENCODE, effort: true },
    model: "a",
    onModel: () => {},
    effort: "default",
    onEffort: () => {},
    mode: "default",
    modes: ["default"],
    onMode: () => {},
    onAttach: () => {},
    state: "idle",
    hasInput: false,
    onSend: () => {},
    onStop: () => {},
    onFocusLost: () => {},
    openPicker: { which: "variants", seq: 1 },
  });
  app = mount(Toolbar, { target: document.body, props: props as never });
  await tick();
  const effort = () => document.querySelector<HTMLElement>('[data-testid="effort-select"]');
  // The request existed before this chooser mounted: it is not for it.
  expect(effort()!.getAttribute("aria-expanded")).not.toBe("true");
  props.openPicker = { which: "variants", seq: 2 };
  await tick();
  expect(effort()!.getAttribute("aria-expanded")).toBe("true");
  key(document.body, "Escape");
  await tick();
  // The model has no variants (the chooser unmounts), then has them again (it mounts again).
  props.model = "b";
  await tick();
  expect(effort()).toBeNull();
  props.model = "a";
  await tick();
  expect(effort()!.getAttribute("aria-expanded")).not.toBe("true");
});
function key(el: Element, k: string) {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
}

it.each([[1440, 3], [1440, 9], [390, 3]])("a choice the session does not take leaves each chooser at its value (width %d, %d models)", async (width, n) => {
  const back = phone(width < 640);
  try {
    const on = { onModel: vi.fn(), onMode: vi.fn(), onEffort: vi.fn(), onAgent: vi.fn() };
    const models = Array.from({ length: n }, (_, i) => ({ value: `m${i}`, displayName: `Model ${i}`, description: "", supportsEffort: true, supportedEffortLevels: ["low", "high"] }));
    const q = render({ caps: { ...OPENCODE, effort: true }, models, model: "m0", effort: "high", ...on });
    if (width < 640) (q("session-settings")!.click(), await tick());
    const ids = ["mode-select", "agent-select", "session-model", "effort-select"];
    const shown = () => ids.map((id) => text(q(id)!));
    const before = shown();
    for (const id of ids) {
      // Twice: the second pick of the same row is a choice again.
      for (let i = 0; i < 2; i++) {
        q(id)!.click();
        await vi.waitFor(() => expect(options().length).toBeGreaterThan(1));
        await pick(options().find((o) => o.getAttribute("aria-selected") !== "true")!);
        await vi.waitFor(() => expect(options()).toEqual([]));
      }
      expect(shown()).toEqual(before);
    }
    expect(Object.entries(on).map(([k, f]) => [k, f.mock.calls.length])).toEqual(Object.keys(on).map((k) => [k, 2]));
  } finally {
    back();
  }
});
