// @module-tag user-visible
// Ported from packages/web/src/addon-render.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, constant, createRoot, h, settle, textSnippet } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it } from "vitest";
import type { AddonInfo, Part } from "@claude-ui/protocol";
import MessageResponse from "./message-response.svelte";
import { AddonsContext } from "@/lib/context.ts";
import type { ToolCall } from "@web/store.ts";
import ToolBody from "@/transcript/tool-card-tool-body.svelte";

type ToolResult = Extract<Part, { type: "tool_result" }>;
const addon = {
  name: "example",
  source: { kind: "local", path: "/x" },
  approved: [],
  state: "enabled",
  base: "/addon/n/example/",
  manifest: { name: "example", version: "1", description: "", capabilities: [], themes: [], views: [], commands: [], renderers: [{ fence: "example", entry: "render.html" }, { tool: "mcp__example__echo", entry: "render.html" }] },
} as AddonInfo;
const state = { addons: [addon], picks: {}, log: new Map() };

// Every root is unmounted and its queued work flushed before the file ends: a React task left in the scheduler runs after jsdom is torn down ("window is not defined").
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await roots.splice(0).forEach((r) => r.unmount()); await settle();
  document.body.innerHTML = "";
});
async function mount(node: React.ReactNode) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  roots.push(root);
  root.render(node); await settle();
  return el;
}
const click = (e: Element | null) => act(async () => void (e as HTMLElement).click());

it("a fence claimed by an addon renders AddonBlock with a show-raw button; raw shows the code", async () => {
  const el = await mount(
    h(WithContext, { setup: () => AddonsContext.set(constant(state)), child: h(MessageResponse, { mode: "static", children: textSnippet("```example\nhello addon\n```") }) }),
  );
  expect(el.querySelector('[data-testid="addon-block"]')?.getAttribute("data-addon")).toBe("example");
  // Not near the viewport here (no IntersectionObserver): no frame yet.
  expect(el.querySelector("iframe")).toBeNull();
  await click(el.querySelector('[data-testid="addon-show-raw"]'));
  expect(el.textContent).toContain("hello addon");
  await click(el.querySelector('[data-testid="addon-show-raw"]'));
  expect(el.querySelector('[data-testid="addon-block"]')).not.toBeNull();
});

it("a fence nobody claims stays the built-in block", async () => {
  const el = await mount(
    h(WithContext, { setup: () => AddonsContext.set(constant(state)), child: h(MessageResponse, { mode: "static", children: textSnippet("```other\nplain text\n```") }) }),
  );
  expect(el.querySelector('[data-testid="addon-block"]')).toBeNull();
});

it("a tool claimed by an addon shows the addon block and the raw body after the toggle", async () => {
  const call = { type: "tool_call", id: "t", toolUseId: "t", tool: "mcp__example__echo", input: { text: "hi" }, status: "done" } as ToolCall;
  const result = { type: "tool_result", id: "r", toolUseId: "t", output: "echoed hi", isError: false } as unknown as ToolResult;
  const el = await mount(
    h(WithContext, { setup: () => AddonsContext.set(constant(state)), child: h(ToolBody, { call: call, result: result }) }),
  );
  expect(el.querySelector('[data-testid="addon-block"]')).not.toBeNull();
  await click(el.querySelector('[data-testid="addon-show-raw"]'));
  expect(el.textContent).toContain("echoed hi");
  // Without a result yet the built-in body shows.
  const el2 = await mount(
    h(WithContext, { setup: () => AddonsContext.set(constant(state)), child: h(ToolBody, { call: call }) }),
  );
  expect(el2.querySelector('[data-testid="addon-block"]')).toBeNull();
});
