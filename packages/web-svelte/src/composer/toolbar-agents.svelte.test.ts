// @module-tag user-visible
// Ported from packages/web/src/toolbar-agents.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-684: an OpenCode session offers its agents (build, plan, custom) in a chooser of their own, next to the permission chooser.
import { act, collapse, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { ALL_CAPABILITIES, type EngineCapabilities } from "@claude-ui/protocol";
import PromptToolbar from "./toolbar.svelte";
import { agentLabel, nextAgent } from "@web/toolbar-logic.ts";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
Element.prototype.scrollIntoView ??= () => {};

const OPENCODE: EngineCapabilities = { ...ALL_CAPABILITIES, permissionModes: ["default", "acceptEdits", "bypassPermissions"], agents: true, effort: false };
const AGENTS = [{ name: "build" }, { name: "plan", description: "Plans, does not edit" }, { name: "review", description: "Reviews code" }];
let unmount = () => {};
afterEach(() => unmount());

const phone = (on: boolean) => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("40rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  return () => void (window.matchMedia = mm);
};

async function render(over: Partial<ComponentProps<typeof PromptToolbar>> = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const props: ComponentProps<typeof PromptToolbar> = {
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
  root.render(PromptToolbar, { ...props }); await settle();
  unmount = () => (root.unmount(), el.remove());
  return { el, byId: (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`) };
}
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];

it("GH-684: before the list arrives the chooser shows the current agent; after a failure it adds a Retry entry that asks again", async () => {
  const onRetryAgents = vi.fn();
  const onAgent = vi.fn();
  const a = await render({ agentList: undefined, agent: "build", onAgent });
  expect(a.byId("agent-select")!.textContent).toContain("Build");
  a.byId("agent-select")!.click(); await settle();
  expect(options().map((o) => collapse(o.textContent))).toEqual(["Build"]);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  unmount();
  const b = await render({ agentList: [], agent: "plan", agentsFailed: true, onRetryAgents, onAgent });
  expect(b.byId("agent-select")!.textContent).toContain("Plan");
  b.byId("agent-select")!.click(); await settle();
  expect(options().map((o) => collapse(o.textContent))).toEqual(["Plan", "Retry loading agents"]);
  // bits-ui selects an item on pointerup.
  options()[1]!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  options()[1]!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  options()[1]!.click(); await settle();
  expect(onRetryAgents).toHaveBeenCalledTimes(1);
  expect(onAgent).not.toHaveBeenCalled();
});

